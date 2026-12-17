# honeybeeAI ML & Modal GPU Pipeline

Custom QLoRA fine-tuning and scale-to-zero OpenAI-compatible SSE inference for **honeybeeAI** (`Qwen/Qwen2.5-3B-Instruct`), budgeted to fit comfortably inside Modal's **$1 starter credit**.

## Architecture & Budget

| Component | File | GPU / Scaling | Estimated Cost |
| :--- | :--- | :--- | :--- |
| Curated ChatML Dataset | `ml/dataset/honeybee_train.jsonl` | Local CPU | `$0.00` |
| Strict Dataset Validator | `ml/dataset/validate_dataset.py` | Local CPU | `$0.00` |
| QLoRA Trainer (`r=16`, 4-bit NF4) | `ml/modal/train_lora.py` | Modal `L4` (`~$0.000206/sec`) | `~$0.05 – $0.12` per 3-epoch run |
| Serverless OpenAI SSE Endpoint | `ml/modal/serve_honeybee.py` | Modal `T4` (`~$0.000150/sec`), `min_containers=0`, `scaledown_window=60` | `$0.00` idle; `~$0.001` per turn |

## 1. Validate the Training Dataset Locally

```bash
python ml/dataset/validate_dataset.py
```

Verifies:
- Valid UTF-8 JSONL with >= 30 ChatML examples (ships with **44 examples** across `lyric`, `proof`, `beginner_youtube`, `crossover`, and multi-turn `redirect`)
- Paired `<think>...</think>` reasoning traces followed by final answers
- **Zero fenced code blocks** in every Proof Mode / `beginner_youtube` example

## 2. Configure Modal CLI & Inference Secret

```bash
pip install modal
modal setup
modal secret create honeybee-inference-secret INFERENCE_API_KEY="replace_with_strong_random_bearer_token"
```

## 3. Run QLoRA Fine-Tuning on Modal

```bash
modal run ml/modal/train_lora.py --epochs 3 --lr 2e-4
```

This trains 4-bit NF4 QLoRA (`r=16`, `lora_alpha=32`) on `Qwen/Qwen2.5-3B-Instruct`, saves the LoRA adapter to `/models/honeybee-qwen-3b-lora`, merges fp16/bf16 weights to `/models/honeybee-qwen-3b-merged` inside Modal Volume `honeybee-models`, and commits the volume cleanly.

## 4. Deploy the Scale-to-Zero Inference Server

```bash
modal deploy ml/modal/serve_honeybee.py
```

Modal outputs your HTTPS ASGI URL (e.g. `https://<workspace>--honeybee-inference-honeybeeinferenceservice-fastapi-app.modal.run`). Configure Next.js `.env.local` / Vercel env vars:

```env
INFERENCE_BASE_URL=https://<your-modal-endpoint>.modal.run/v1
INFERENCE_MODEL=honeybee-qwen-3b
INFERENCE_API_KEY=<same-token-from-honeybee-inference-secret>
```

### Local Fallback (Zero Modal Spend During Dev)

Point `INFERENCE_BASE_URL` to local Ollama (`http://localhost:11434/v1`, `INFERENCE_MODEL=qwen2.5:3b`, `INFERENCE_API_KEY=`) — `src/lib/ai/client.ts` works identically against any OpenAI-compatible SSE stream.