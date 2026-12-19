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

import hmac
import json
import os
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

image = modal.Image.debian_slim(python_version="3.11").pip_install(
    "fastapi[standard]>=0.115.0",
    "pydantic>=2.9.0",
    "torch>=2.4.0",
    "transformers>=4.46.0,<4.53.0",
    "peft>=0.13.0",
    "accelerate>=1.0.0",
    "huggingface_hub>=0.26.0",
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

        web_app = FastAPI(title="honeybeeAI Inference API", version="2.0.0")

        class ChatMessage(BaseModel):
            role: str
            content: str

        class ChatCompletionRequest(BaseModel):
            model: str = MODEL_ID
            messages: List[ChatMessage]
            stream: bool = True
            temperature: float = Field(default=0.85, ge=0.0, le=1.5)
            top_p: float = Field(default=0.92, gt=0.0, le=1.0)
            repetition_penalty: float = Field(default=1.15, ge=1.0, le=2.0)
            max_tokens: int = Field(default=1400, ge=1, le=2048)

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
