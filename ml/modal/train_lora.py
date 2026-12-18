"""
Modal QLoRA fine-tuning pipeline for honeybeeAI (Qwen/Qwen2.5-7B-Instruct).

Usage:
  modal run ml/modal/train_lora.py
  modal run ml/modal/train_lora.py --epochs 3 --lr 1.5e-4
"""

from __future__ import annotations

import inspect
from pathlib import Path

import modal

APP_NAME = "honeybee-qlora-trainer"
BASE_MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"
VOLUME_NAME = "honeybee-models"
ADAPTER_DIR = "/models/honeybee-qwen-7b-lora"
MERGED_DIR = "/models/honeybee-qwen-7b-merged"
REMOTE_DATASET_PATH = "/workspace/honeybee_train.jsonl"
LOCAL_DATASET_PATH = Path(__file__).resolve().parent.parent / "dataset" / "honeybee_train.jsonl"
LOCAL_PRIVATE_DATASET_PATH = (
    Path(__file__).resolve().parent.parent / "dataset" / "honeybee_local_train.jsonl"
)
SELECTED_DATASET_PATH = (
    LOCAL_PRIVATE_DATASET_PATH
    if LOCAL_PRIVATE_DATASET_PATH.exists()
    else LOCAL_DATASET_PATH
)

app = modal.App(APP_NAME)
model_volume = modal.Volume.from_name(VOLUME_NAME, create_if_missing=True)

image = modal.Image.debian_slim(python_version="3.11").pip_install(
    "torch>=2.4.0",
    "transformers>=4.46.0,<4.53.0",
    "peft>=0.13.0",
    "trl>=0.14.0",
    "bitsandbytes>=0.44.0",
    "accelerate>=1.0.0",
    "datasets>=3.0.0",
    "huggingface_hub>=0.26.0",
)

if SELECTED_DATASET_PATH.exists():
    image = image.add_local_file(
        str(SELECTED_DATASET_PATH),
        remote_path=REMOTE_DATASET_PATH,
        copy=True,
    )


def _build_sft_config(
    SFTConfig,
    *,
    output_dir: str,
    epochs: int,
    learning_rate: float,
    max_steps: int,
    use_bf16: bool,
):
    sig_params = inspect.signature(SFTConfig.__init__).parameters
    kwargs = {
        "output_dir": output_dir,
        "per_device_train_batch_size": 2,
        "gradient_accumulation_steps": 4,
        "learning_rate": learning_rate,
        "num_train_epochs": epochs,
        "max_steps": max_steps,
        "warmup_ratio": 0.05,
        "lr_scheduler_type": "cosine",
        "optim": "paged_adamw_8bit",
        "logging_steps": 5,
        "save_strategy": "no",
        "bf16": use_bf16,
        "fp16": not use_bf16,
        "report_to": "none",
        "gradient_checkpointing": True,
    }
    if "dataset_text_field" in sig_params:
        kwargs["dataset_text_field"] = "text"
    if "max_length" in sig_params:
        kwargs["max_length"] = 2048
    elif "max_seq_length" in sig_params:
        kwargs["max_seq_length"] = 2048
    if "packing" in sig_params:
        kwargs["packing"] = False
    if "gradient_checkpointing_kwargs" in sig_params:
        kwargs["gradient_checkpointing_kwargs"] = {"use_reentrant": False}
    return SFTConfig(**kwargs)


@app.function(
    image=image,
    gpu="L4",
    memory=32768,
    timeout=2400,
    volumes={"/models": model_volume},
)
def train_qlora(
    epochs: int = 3,
    learning_rate: float = 1.5e-4,
    max_steps: int = -1,
    skip_merge: bool = False,
) -> dict:
    import gc
    import json
    import torch
    from datasets import Dataset
    from peft import (
        LoraConfig,
        PeftModel,
        get_peft_model,
        prepare_model_for_kbit_training,
    )
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
    from trl import SFTConfig, SFTTrainer

    dataset_path = Path(REMOTE_DATASET_PATH)
    if not dataset_path.exists():
        raise FileNotFoundError(f"Missing dataset at {REMOTE_DATASET_PATH}")

    raw_rows = [
        json.loads(line)
        for line in dataset_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    if len(raw_rows) < 30:
        raise ValueError(f"Dataset must have at least 30 rows; found {len(raw_rows)}")

    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL_ID, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "right"

    formatted_texts = [
        {
            "text": tokenizer.apply_chat_template(
                row["messages"],
                tokenize=False,
                add_generation_prompt=False,
            )
        }
        for row in raw_rows
    ]
    train_dataset = Dataset.from_list(formatted_texts)

    use_bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    compute_dtype = torch.bfloat16 if use_bf16 else torch.float16

    bnb_config = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=compute_dtype,
        bnb_4bit_use_double_quant=True,
    )

    model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL_ID,
        quantization_config=bnb_config,
        device_map="auto",
        trust_remote_code=True,
    )
    model = prepare_model_for_kbit_training(
        model,
        use_gradient_checkpointing=True,
        gradient_checkpointing_kwargs={"use_reentrant": False},
    )
    model.config.use_cache = False

    peft_config = LoraConfig(
        r=16,
        lora_alpha=32,
        lora_dropout=0.05,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
    )

    model = get_peft_model(model, peft_config)
    model.enable_input_require_grads()
    model.print_trainable_parameters()

    sft_config = _build_sft_config(
        SFTConfig,
        output_dir="/tmp/honeybee-checkpoints",
        epochs=epochs,
        learning_rate=learning_rate,
        max_steps=max_steps,
        use_bf16=use_bf16,
    )

    trainer_sig = inspect.signature(SFTTrainer.__init__).parameters
    trainer_kwargs = {
        "model": model,
        "train_dataset": train_dataset,
        "args": sft_config,
    }
    if "processing_class" in trainer_sig:
        trainer_kwargs["processing_class"] = tokenizer
    else:
        trainer_kwargs["tokenizer"] = tokenizer

    trainer = SFTTrainer(**trainer_kwargs)
    train_result = trainer.train()

    Path(ADAPTER_DIR).mkdir(parents=True, exist_ok=True)
    trainer.model.save_pretrained(ADAPTER_DIR)
    tokenizer.save_pretrained(ADAPTER_DIR)

    merged_saved = False
    if not skip_merge:
        del trainer
        del model
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        base_fp16 = AutoModelForCausalLM.from_pretrained(
            BASE_MODEL_ID,
            torch_dtype=torch.bfloat16 if use_bf16 else torch.float16,
            device_map="cpu",
            low_cpu_mem_usage=True,
            trust_remote_code=True,
        )
        peft_loaded = PeftModel.from_pretrained(
            base_fp16,
            ADAPTER_DIR,
            device_map="cpu",
        )
        merged_model = peft_loaded.merge_and_unload()

        Path(MERGED_DIR).mkdir(parents=True, exist_ok=True)
        merged_model.save_pretrained(MERGED_DIR, safe_serialization=True)
        tokenizer.save_pretrained(MERGED_DIR)
        merged_saved = True

        del merged_model
        del peft_loaded
        del base_fp16
        gc.collect()

    model_volume.commit()

    return {
        "base_model": BASE_MODEL_ID,
        "examples": len(raw_rows),
        "epochs": epochs,
        "train_loss": float(train_result.training_loss),
        "adapter_dir": ADAPTER_DIR,
        "merged_dir": MERGED_DIR if merged_saved else None,
    }


@app.local_entrypoint()
def main(
    epochs: int = 3,
    lr: float = 1.5e-4,
    max_steps: int = -1,
    skip_merge: bool = False,
) -> None:
    print(f"Launching honeybeeAI QLoRA training on Modal (L4, {epochs} epochs, dataset={SELECTED_DATASET_PATH.name})...")
    metrics = train_qlora.remote(
        epochs=epochs,
        learning_rate=lr,
        max_steps=max_steps,
        skip_merge=skip_merge,
    )
    print("Training complete:")
    print(metrics)
