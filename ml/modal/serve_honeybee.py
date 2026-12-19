"""
Modal scale-to-zero OpenAI-compatible inference server for honeybeeAI.

Budget Guardrails:
  - scaledown_window=60 (auto-scales to zero after 60s of idle time)
  - min_containers=0 (zero idle GPU spend)
  - L4 GPU for Qwen2.5-7B-Instruct QLoRA serving

Deploy:
  modal secret create honeybee-inference-secret INFERENCE_API_KEY=<strong-token>
  modal deploy ml/modal/serve_honeybee.py
"""

import ast
import asyncio
import builtins
import hmac
import io
import json
import multiprocessing
import os
import queue
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import modal

APP_NAME = "honeybee-inference"
MODEL_ID = "honeybee-qwen-7b"
BASE_MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"
VOLUME_NAME = "honeybee-models"
SECRET_NAME = "honeybee-inference-secret"
MERGED_DIR = "/models/honeybee-qwen-7b-merged"
ADAPTER_DIR = "/models/honeybee-qwen-7b-lora"

app = modal.App(APP_NAME)
model_volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)

MAX_MATH_CODE_BYTES = 10 * 1024
MAX_MATH_OUTPUT_CHARS = 4000
MIN_MATH_TIMEOUT_SEC = 0.2
MAX_MATH_TIMEOUT_SEC = 5.0

ALLOWED_MATH_MODULES = frozenset({
    "math",
    "itertools",
    "collections",
    "fractions",
    "functools",
    "sympy",
    "decimal",
    "statistics",
})

ALLOWED_SYMPY_SUBMODULES = frozenset({
    "ntheory",
    "combinatorics",
    "functions",
    "matrices",
    "polys",
    "solvers",
    "series",
    "calculus",
    "geometry",
    "core",
    "sets",
    "abc",
    "logic",
})

BLOCKED_AST_NAMES = frozenset({
    "eval",
    "exec",
    "compile",
    "open",
    "input",
    "__import__",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "breakpoint",
    "exit",
    "quit",
    "help",
    "dir",
    "type",
})

BLOCKED_ATTR_NAMES = frozenset({
    "eval",
    "exec",
    "compile",
    "os",
    "sys",
    "subprocess",
    "socket",
    "shutil",
    "pathlib",
    "ctypes",
    "builtins",
    "importlib",
    "inspect",
    "signal",
    "threading",
    "multiprocessing",
    "mro",
    "subclasses",
    "gi_frame",
    "cr_frame",
    "f_globals",
    "f_builtins",
    "f_locals",
    "tb_frame",
    "func_globals",
    "func_builtins",
})

BLOCKED_AST_NODE_TYPES = (
    ast.Global,
    ast.Nonlocal,
    ast.AsyncFunctionDef,
    ast.Await,
    ast.Yield,
    ast.YieldFrom,
    ast.ClassDef,
    ast.AsyncFor,
    ast.AsyncWith,
    ast.With,
)


def _is_allowed_module_path(module_name: str) -> bool:
    if not module_name:
        return False
    parts = module_name.split(".")
    if any(not p or p.startswith("_") for p in parts):
        return False
    root = parts[0]
    if root not in ALLOWED_MATH_MODULES:
        return False
    if len(parts) == 1:
        return True
    if root == "sympy":
        return parts[1] in ALLOWED_SYMPY_SUBMODULES
    return False


def _validate_math_ast(code: str) -> Optional[str]:
    encoded_len = len(code.encode("utf-8"))
    if encoded_len == 0 or not code.strip():
        return "Code must not be empty"
    if encoded_len > MAX_MATH_CODE_BYTES:
        return f"Code exceeds maximum allowed size of {MAX_MATH_CODE_BYTES} bytes"

    try:
        tree = ast.parse(code, filename="<math_sandbox>", mode="exec")
    except SyntaxError as exc:
        return f"SyntaxError at line {exc.lineno}: {exc.msg}"

    for node in ast.walk(tree):
        if isinstance(node, BLOCKED_AST_NODE_TYPES):
            return f"Disallowed syntax construct: {type(node).__name__}"

        if isinstance(node, ast.Import):
            for alias in node.names:
                if not _is_allowed_module_path(alias.name):
                    return f"Disallowed import module: {alias.name}"

        elif isinstance(node, ast.ImportFrom):
            if node.level != 0 or not node.module:
                return "Relative or empty from-imports are disallowed"
            if not _is_allowed_module_path(node.module):
                return f"Disallowed import module: {node.module}"
            for alias in node.names:
                if alias.name == "*":
                    return f"Wildcard import 'from {node.module} import *' is disallowed"
                if alias.name.startswith("_"):
                    return f"Importing private symbol '{alias.name}' is disallowed"

        elif isinstance(node, ast.Attribute):
            if node.attr.startswith("__"):
                return f"Disallowed dunder attribute access: {node.attr}"
            if node.attr in BLOCKED_ATTR_NAMES:
                return f"Disallowed attribute access: {node.attr}"

        elif isinstance(node, ast.Name):
            if node.id in BLOCKED_AST_NAMES:
                return f"Disallowed name reference: {node.id}"
            if node.id.startswith("__") and node.id != "__name__":
                return f"Disallowed dunder name reference: {node.id}"

    return None


class _CappedStringIO(io.TextIOBase):
    def __init__(self, limit: int) -> None:
        super().__init__()
        self._limit = limit
        self._chunks: List[str] = []
        self._len = 0
        self.truncated = False

    def write(self, s: str) -> int:
        if not s:
            return 0
        remaining = self._limit - self._len
        if remaining <= 0:
            self.truncated = True
            return len(s)
        piece = s[:remaining]
        self._chunks.append(piece)
        self._len += len(piece)
        if len(s) > remaining:
            self.truncated = True
        return len(s)

    def getvalue(self) -> str:
        return "".join(self._chunks)


def _execute_math_worker(code: str, result_queue: Any) -> None:
    real_import = builtins.__import__
    preloaded: Dict[str, Any] = {}
    import_targets = [
        m for m in ALLOWED_MATH_MODULES if m != "sympy" or "sympy" in code
    ]
    for mod_name in import_targets:
        try:
            preloaded[mod_name] = real_import(mod_name, None, None, (), 0)
        except Exception:
            if mod_name == "sympy":
                continue
            raise

    def _safe_import(
        name: str,
        globals_: Optional[Dict[str, Any]] = None,
        locals_: Optional[Dict[str, Any]] = None,
        fromlist: Any = (),
        level: int = 0,
    ) -> Any:
        if level != 0 or not _is_allowed_module_path(name):
            raise ImportError(f"Module '{name}' is not allowed in math sandbox")
        if fromlist:
            for item in fromlist:
                if item == "*" or str(item).startswith("_"):
                    raise ImportError(
                        f"Importing '{item}' from '{name}' is not allowed"
                    )
        root = name.split(".")[0]
        if root not in preloaded:
            raise ImportError(f"Module '{name}' is unavailable")
        if name == root:
            return preloaded[root]
        return real_import(name, globals_, locals_, fromlist, 0)

    safe_builtins: Dict[str, Any] = {
        "__import__": _safe_import,
        "abs": builtins.abs,
        "all": builtins.all,
        "any": builtins.any,
        "bin": builtins.bin,
        "bool": builtins.bool,
        "chr": builtins.chr,
        "complex": builtins.complex,
        "dict": builtins.dict,
        "divmod": builtins.divmod,
        "enumerate": builtins.enumerate,
        "filter": builtins.filter,
        "float": builtins.float,
        "format": builtins.format,
        "frozenset": builtins.frozenset,
        "hex": builtins.hex,
        "int": builtins.int,
        "isinstance": builtins.isinstance,
        "len": builtins.len,
        "list": builtins.list,
        "map": builtins.map,
        "max": builtins.max,
        "min": builtins.min,
        "oct": builtins.oct,
        "ord": builtins.ord,
        "pow": builtins.pow,
        "print": builtins.print,
        "range": builtins.range,
        "repr": builtins.repr,
        "reversed": builtins.reversed,
        "round": builtins.round,
        "set": builtins.set,
        "sorted": builtins.sorted,
        "str": builtins.str,
        "sum": builtins.sum,
        "tuple": builtins.tuple,
        "zip": builtins.zip,
        "Exception": builtins.Exception,
        "ValueError": builtins.ValueError,
        "ZeroDivisionError": builtins.ZeroDivisionError,
        "ArithmeticError": builtins.ArithmeticError,
        "IndexError": builtins.IndexError,
        "KeyError": builtins.KeyError,
        "TypeError": builtins.TypeError,
        "True": True,
        "False": False,
        "None": None,
    }

    stdout_buf = _CappedStringIO(MAX_MATH_OUTPUT_CHARS)
    stderr_buf = _CappedStringIO(MAX_MATH_OUTPUT_CHARS)
    old_stdout = sys.stdout
    old_stderr = sys.stderr
    sys.stdout = stdout_buf
    sys.stderr = stderr_buf

    try:
        compiled = compile(code, "<math_sandbox>", "exec")
        sandbox_globals: Dict[str, Any] = {
            "__builtins__": safe_builtins,
            "__name__": "__main__",
        }
        exec(compiled, sandbox_globals)
        result_queue.put(
            {
                "ok": True,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "error": None,
            }
        )
    except BaseException as exc:
        result_queue.put(
            {
                "ok": False,
                "stdout": stdout_buf.getvalue(),
                "stderr": stderr_buf.getvalue(),
                "error": f"{type(exc).__name__}: {exc}",
            }
        )
    finally:
        sys.stdout = old_stdout
        sys.stderr = old_stderr


def execute_sandboxed_python(code: str, timeout_sec: float = 3.0) -> Dict[str, Any]:
    started = time.perf_counter()
    validation_error = _validate_math_ast(code)
    if validation_error is not None:
        return {
            "ok": False,
            "stdout": "",
            "stderr": "",
            "error": validation_error,
            "elapsed_ms": int((time.perf_counter() - started) * 1000),
        }

    clamped_timeout = min(max(float(timeout_sec), MIN_MATH_TIMEOUT_SEC), MAX_MATH_TIMEOUT_SEC)
    ctx = multiprocessing.get_context("spawn")
    result_queue = ctx.Queue(maxsize=1)
    proc = ctx.Process(target=_execute_math_worker, args=(code, result_queue), daemon=True)

    try:
        proc.start()
        proc.join(clamped_timeout)
        if proc.is_alive():
            proc.terminate()
            proc.join(0.5)
            if proc.is_alive():
                proc.kill()
                proc.join(0.5)
            return {
                "ok": False,
                "stdout": "",
                "stderr": "",
                "error": f"Execution timed out after {clamped_timeout:.1f}s",
                "elapsed_ms": int((time.perf_counter() - started) * 1000),
            }

        try:
            payload = result_queue.get(timeout=0.5)
        except queue.Empty:
            return {
                "ok": False,
                "stdout": "",
                "stderr": "",
                "error": f"Worker exited without result (exitcode={proc.exitcode})",
                "elapsed_ms": int((time.perf_counter() - started) * 1000),
            }

        return {
            "ok": bool(payload.get("ok", False)),
            "stdout": str(payload.get("stdout", ""))[:MAX_MATH_OUTPUT_CHARS],
            "stderr": str(payload.get("stderr", ""))[:MAX_MATH_OUTPUT_CHARS],
            "error": payload.get("error"),
            "elapsed_ms": int((time.perf_counter() - started) * 1000),
        }
    finally:
        try:
            result_queue.close()
        except Exception:
            pass
        try:
            proc.close()
        except Exception:
            pass


image = modal.Image.debian_slim(python_version="3.11").pip_install(
    "fastapi[standard]>=0.115.0",
    "pydantic>=2.9.0",
    "torch>=2.4.0",
    "transformers>=4.46.0,<4.53.0",
    "peft>=0.13.0",
    "accelerate>=1.0.0",
    "huggingface_hub>=0.26.0",
    "sympy>=1.13.0",
)


@app.cls(
    image=image,
    gpu="L4",
    memory=24576,
    scaledown_window=60,
    min_containers=0,
    timeout=300,
    volumes={"/models": model_volume},
    secrets=[modal.Secret.from_name(SECRET_NAME)],
)
class HoneybeeInferenceService:
    @modal.enter()
    def load_model(self) -> None:
        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer

        model_volume.reload()
        self.generate_lock = threading.Lock()

        dtype = (
            torch.bfloat16
            if torch.cuda.is_available() and torch.cuda.is_bf16_supported()
            else torch.float16
        )

        merged_path = Path(MERGED_DIR)
        adapter_path = Path(ADAPTER_DIR)

        if merged_path.exists() and (merged_path / "config.json").exists():
            source_path = str(merged_path)
            self.model_source = "merged-qlora"
            self.tokenizer = AutoTokenizer.from_pretrained(source_path, trust_remote_code=True)
            self.model = AutoModelForCausalLM.from_pretrained(
                source_path,
                torch_dtype=dtype,
                device_map="auto",
                trust_remote_code=True,
            )
        elif adapter_path.exists() and (adapter_path / "adapter_config.json").exists():
            self.model_source = "lora-adapter"
            self.tokenizer = AutoTokenizer.from_pretrained(str(adapter_path), trust_remote_code=True)
            base = AutoModelForCausalLM.from_pretrained(
                BASE_MODEL_ID,
                torch_dtype=dtype,
                device_map="auto",
                trust_remote_code=True,
            )
            self.model = PeftModel.from_pretrained(base, str(adapter_path)).merge_and_unload()
        else:
            self.model_source = "base-fallback"
            self.tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL_ID, trust_remote_code=True)
            self.model = AutoModelForCausalLM.from_pretrained(
                BASE_MODEL_ID,
                torch_dtype=dtype,
                device_map="auto",
                trust_remote_code=True,
            )

        if self.tokenizer.pad_token is None:
            self.tokenizer.pad_token = self.tokenizer.eos_token
        self.model.eval()

    def _verify_bearer(self, auth_header: Optional[str]) -> bool:
        expected = os.environ.get("INFERENCE_API_KEY", "").strip()
        if not expected:
            return False
        if not auth_header or not auth_header.startswith("Bearer "):
            return False
        provided = auth_header[7:].strip()
        return hmac.compare_digest(provided, expected)

    @modal.asgi_app()
    def fastapi_app(self):
        from fastapi import FastAPI, Header, HTTPException, Request
        from fastapi.responses import JSONResponse, StreamingResponse
        from pydantic import BaseModel, Field
        from transformers import StoppingCriteria, StoppingCriteriaList, TextIteratorStreamer

        web_app = FastAPI(title="honeybeeAI Inference API", version="1.0.0")

        class ChatMessage(BaseModel):
            role: str
            content: str

        class ChatCompletionRequest(BaseModel):
            model: str = MODEL_ID
            messages: List[ChatMessage]
            stream: bool = True
            temperature: float = Field(default=0.6, ge=0.0, le=1.5)
            top_p: float = Field(default=0.92, gt=0.0, le=1.0)
            repetition_penalty: float = Field(default=1.12, ge=1.0, le=2.0)
            max_tokens: int = Field(default=1024, ge=1, le=2048)

        class MathExecuteRequest(BaseModel):
            code: str
            timeout_sec: float = Field(default=3.0, ge=0.1, le=30.0)

        class CancelOnDisconnectCriteria(StoppingCriteria):
            def __init__(self, cancel_event: threading.Event) -> None:
                self.cancel_event = cancel_event

            def __call__(self, input_ids, scores, **kwargs) -> bool:
                return self.cancel_event.is_set()

        def require_auth(authorization: Optional[str]) -> None:
            if not self._verify_bearer(authorization):
                raise HTTPException(status_code=401, detail="Invalid or missing Bearer token")

        def build_inputs(messages: List[ChatMessage]) -> Dict[str, Any]:
            chat_dicts = [{"role": m.role, "content": m.content} for m in messages]
            rendered = self.tokenizer.apply_chat_template(
                chat_dicts,
                tokenize=False,
                add_generation_prompt=True,
            )
            encoded = self.tokenizer(rendered, return_tensors="pt")
            return {k: v.to(self.model.device) for k, v in encoded.items()}

        @web_app.get("/health")
        async def health() -> Dict[str, Any]:
            return {
                "ok": True,
                "model": MODEL_ID,
                "source": self.model_source,
                "scaledown_window": 60,
                "min_containers": 0,
            }

        @web_app.get("/v1/models")
        async def list_models(authorization: Optional[str] = Header(default=None)):
            require_auth(authorization)
            return {
                "object": "list",
                "data": [
                    {
                        "id": MODEL_ID,
                        "object": "model",
                        "owned_by": "honeybeeAI",
                        "source": self.model_source,
                    }
                ],
            }

        @web_app.post("/v1/math/execute")
        async def math_execute(
            body: MathExecuteRequest,
            authorization: Optional[str] = Header(default=None),
        ):
            require_auth(authorization)
            if not body.code or not body.code.strip():
                raise HTTPException(status_code=400, detail="code must not be empty")
            if len(body.code.encode("utf-8")) > MAX_MATH_CODE_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail=f"code exceeds maximum size of {MAX_MATH_CODE_BYTES} bytes",
                )
            clamped_timeout = min(
                max(float(body.timeout_sec), MIN_MATH_TIMEOUT_SEC),
                MAX_MATH_TIMEOUT_SEC,
            )
            result = await asyncio.to_thread(
                execute_sandboxed_python,
                body.code,
                clamped_timeout,
            )
            return JSONResponse(result)

        @web_app.post("/v1/chat/completions")
        async def chat_completions(
            body: ChatCompletionRequest,
            request: Request,
            authorization: Optional[str] = Header(default=None),
        ):
            require_auth(authorization)
            if not body.messages:
                raise HTTPException(status_code=400, detail="messages must not be empty")

            completion_id = f"chatcmpl-{uuid.uuid4().hex[:16]}"
            created_ts = int(time.time())
            inputs = build_inputs(body.messages)
            do_sample = body.temperature > 0.05

            if not body.stream:
                non_stream_kwargs: Dict[str, Any] = {
                    **inputs,
                    "max_new_tokens": body.max_tokens,
                    "do_sample": do_sample,
                    "repetition_penalty": body.repetition_penalty,
                    "pad_token_id": self.tokenizer.pad_token_id,
                    "eos_token_id": self.tokenizer.eos_token_id,
                }
                if do_sample:
                    non_stream_kwargs["temperature"] = body.temperature
                    non_stream_kwargs["top_p"] = body.top_p

                with self.generate_lock:
                    output_ids = self.model.generate(**non_stream_kwargs)
                prompt_len = inputs["input_ids"].shape[1]
                generated_ids = output_ids[0][prompt_len:]
                text = self.tokenizer.decode(generated_ids, skip_special_tokens=True)
                return JSONResponse(
                    {
                        "id": completion_id,
                        "object": "chat.completion",
                        "created": created_ts,
                        "model": MODEL_ID,
                        "choices": [
                            {
                                "index": 0,
                                "message": {"role": "assistant", "content": text},
                                "finish_reason": "stop",
                            }
                        ],
                    }
                )

            streamer = TextIteratorStreamer(
                self.tokenizer,
                skip_prompt=True,
                skip_special_tokens=True,
            )
            cancel_event = threading.Event()
            stopping_criteria = StoppingCriteriaList(
                [CancelOnDisconnectCriteria(cancel_event)]
            )

            gen_kwargs: Dict[str, Any] = {
                **inputs,
                "streamer": streamer,
                "max_new_tokens": body.max_tokens,
                "do_sample": do_sample,
                "repetition_penalty": body.repetition_penalty,
                "pad_token_id": self.tokenizer.pad_token_id,
                "eos_token_id": self.tokenizer.eos_token_id,
                "stopping_criteria": stopping_criteria,
            }
            if do_sample:
                gen_kwargs["temperature"] = body.temperature
                gen_kwargs["top_p"] = body.top_p

            def run_generation() -> None:
                with self.generate_lock:
                    try:
                        self.model.generate(**gen_kwargs)
                    finally:
                        streamer.end()

            worker = threading.Thread(target=run_generation, daemon=True)
            worker.start()

            async def event_stream():
                try:
                    for token in streamer:
                        if await request.is_disconnected():
                            cancel_event.set()
                            break
                        if not token:
                            continue
                        chunk = {
                            "id": completion_id,
                            "object": "chat.completion.chunk",
                            "created": created_ts,
                            "model": MODEL_ID,
                            "choices": [
                                {
                                    "index": 0,
                                    "delta": {"content": token},
                                    "finish_reason": None,
                                }
                            ],
                        }
                        yield f"data: {json.dumps(chunk)}\n\n"

                    if not cancel_event.is_set():
                        end_chunk = {
                            "id": completion_id,
                            "object": "chat.completion.chunk",
                            "created": created_ts,
                            "model": MODEL_ID,
                            "choices": [
                                {
                                    "index": 0,
                                    "delta": {},
                                    "finish_reason": "stop",
                                }
                            ],
                        }
                        yield f"data: {json.dumps(end_chunk)}\n\n"
                        yield "data: [DONE]\n\n"
                finally:
                    cancel_event.set()

            return StreamingResponse(
                event_stream(),
                media_type="text/event-stream",
                headers={
                    "Cache-Control": "no-cache",
                    "Connection": "keep-alive",
                    "X-Accel-Buffering": "no",
                },
            )

        return web_app
