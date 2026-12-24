# honeybeeAI

A multiplayer AI studio built around Olivia Rodrigo's discography and music discussion. Multiple people can join the same room, watch responses stream live, pass the mic, upvote queued prompts, redirect an answer mid-stream, and play 30-second Apple Music previews of mentioned tracks.

**Live:** [honeybee-ai-ten.vercel.app](https://honeybee-ai-ten.vercel.app)

## How It Works

- **Shared live rooms** — built on Next.js 15 App Router and Supabase Realtime. One person holds the studio mic at a time (with a turn timer and handoff), while spectators can queue and upvote the next prompt or steer the current stream.
- **Custom fine-tuned model** — `Qwen2.5-7B-Instruct` fine-tuned with QLoRA on Modal L4 (`ml/modal/train_lora.py`) and served behind a scale-to-zero OpenAI-compatible endpoint (`ml/modal/serve_honeybee.py`, `min_containers=0`).
- **RAG & moderation** — Supabase `pgvector` stores 384-dim Gemini embeddings over song notes and catalog metadata, with a lexical fallback for verbatim lyric lookups. Incoming prompts run through a Gemini guardrail before hitting the GPU.
- **Apple Music 30s previews** — server-side iTunes Search API proxy (`/api/music/search`) paired with track detection on assistant replies so mentioning a song surfaces a quick 30-second play card, alongside a browsable library drawer.
- **Telegram bot** — webhook integration (`/api/telegram/webhook`) lets users send prompts into the live studio directly from Telegram.

## Stack

- **Web:** Next.js 15 (App Router, TypeScript), Tailwind CSS
- **Data & Realtime:** Supabase (PostgreSQL, `pgvector`, Realtime)
- **ML & Inference:** Modal (L4 GPU, QLoRA), `@google/genai` (embeddings & moderation)
- **Testing:** Vitest

## Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in your Supabase, inference endpoint, Gemini, and optional Telegram credentials.
3. Apply the SQL migrations in `supabase/migrations/` to your Supabase project.
4. Start the dev server:
   ```bash
   npm run dev
   ```

Verification commands:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
