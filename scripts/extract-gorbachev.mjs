#!/usr/bin/env node
/**
 * Gorbachev Olympiad Math OCR + Knowledge Card Extractor & Supabase Ingester.
 *
 * Reads PNG page renders + manifest.json produced by scripts/render-gorbachev-pages.py,
 * runs multimodal OCR via @google/genai (gemini-3.5-flash-lite -> gemini-3.1-flash-lite,
 * GEMINI_API_KEY1 -> GEMINI_API_KEY2 failover, concurrency=4), and writes gitignored
 * ml/dataset/gorbachev_extracted.jsonl containing:
 *   - 18 `chapter_method` cards (one per chapter 1–18, Russian + English terms + KaTeX)
 *   - ~65–80 `worked_problem` cards (deepest on Ch. 14 Combinatorics, Russian + KaTeX)
 *
 * Optional `--ingest` upserts all cards into Supabase `hb_knowledge_chunks` with:
 *   - domain: "cp_math"
 *   - source_url: null  (pure math must never trigger CP YouTube links)
 *   - embedding: 384-dim gemini-embedding-001 vector
 *
 * SAFETY: Never commit `ml/dataset/gorbachev_extracted.jsonl` or print `.env.local` keys.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const DEFAULT_PAGES_DIR =
  "C:\\Users\\balgi\\.gemini\\antigravity\\brain\\6aee247a-8c98-4a9d-8c60-42f3c070cff9\\scratch\\gorbachev_pages";
const DEFAULT_OUTPUT_PATH = path.join(REPO_ROOT, "ml", "dataset", "gorbachev_extracted.jsonl");
const DEFAULT_CONCURRENCY = 4;
const OCR_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
const MAX_WORKED_PROBLEMS_TOTAL = 80;
const CH14_WORKED_CAP = 32;
const OTHER_CHAPTER_WORKED_CAP = 3;

const PAGE_PROBLEMS_SCHEMA = {
  type: "object",
  properties: {
    problems: {
      type: "array",
      items: {
        type: "object",
        properties: {
          problem_num: { type: "string" },
          statement_ru: { type: "string" },
          subtopic_ru: { type: "string" },
          key_techniques: { type: "array", items: { type: "string" } },
        },
        required: ["problem_num", "statement_ru"],
      },
    },
    theory_notes_ru: { type: "string" },
  },
  required: ["problems"],
};

const PAGE_SOLUTIONS_SCHEMA = {
  type: "object",
  properties: {
    solutions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          problem_num: { type: "string" },
          problem_summary_ru: { type: "string" },
          answer_ru: { type: "string" },
          proof_idea_ru: { type: "string" },
          key_techniques: { type: "array", items: { type: "string" } },
        },
        required: ["problem_num", "proof_idea_ru"],
      },
    },
  },
  required: ["solutions"],
};

const CHAPTER_METHOD_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    topic: { type: "string" },
    content: { type: "string" },
    keywords: { type: "array", items: { type: "string" } },
  },
  required: ["title", "topic", "content", "keywords"],
};

function printHelp() {
  console.log(`honeybeeAI Gorbachev Olympiad Math Extractor

Usage:
  node scripts/extract-gorbachev.mjs [options]

Options:
  --dir <path>         Directory containing PNGs + manifest.json (default: scratch gorbachev_pages)
  --out <path>         Output JSONL path (default: ml/dataset/gorbachev_extracted.jsonl)
  --concurrency <n>    Concurrent Gemini OCR calls (default: 4)
  --limit <n>          Optional max pages to OCR (useful for smoke tests)
  --resume             Skip pages/chapters already cached in ocr_cache.json / output JSONL
  --ingest             Upsert extracted cards into Supabase hb_knowledge_chunks (domain=cp_math, source_url=null)
  --ingest-only        Skip OCR/synthesis and ingest existing --out JSONL into Supabase
  --help, -h           Show this help message
`);
}

function loadEnvLocalInMemory() {
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.join(REPO_ROOT, ".env.local"),
  ];
  const seen = new Set();
  for (const envPath of candidates) {
    if (seen.has(envPath) || !fs.existsSync(envPath)) {
      continue;
    }
    seen.add(envPath);
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) {
        continue;
      }
      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  }
}

function getGeminiApiKeys() {
  const rawKeys = [
    process.env.GEMINI_API_KEY1,
    process.env.GEMINI_API_KEY2,
    process.env.GEMINI_API_KEY,
  ];
  const seen = new Set();
  const keys = [];
  for (const raw of rawKeys) {
    const trimmed = (raw ?? "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function parseCliArgs(argv) {
  const opts = {
    dir: DEFAULT_PAGES_DIR,
    out: DEFAULT_OUTPUT_PATH,
    concurrency: DEFAULT_CONCURRENCY,
    limit: null,
    resume: false,
    ingest: false,
    ingestOnly: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--resume") {
      opts.resume = true;
    } else if (arg === "--ingest") {
      opts.ingest = true;
    } else if (arg === "--ingest-only") {
      opts.ingestOnly = true;
      opts.ingest = true;
    } else if (arg === "--dir") {
      const next = argv[++i];
      if (!next) throw new Error("Missing path after --dir");
      opts.dir = path.resolve(next);
    } else if (arg === "--out") {
      const next = argv[++i];
      if (!next) throw new Error("Missing path after --out");
      opts.out = path.resolve(next);
    } else if (arg === "--concurrency") {
      const next = Number(argv[++i]);
      if (!Number.isInteger(next) || next < 1 || next > 16) {
        throw new Error("--concurrency must be an integer between 1 and 16");
      }
      opts.concurrency = next;
    } else if (arg === "--limit") {
      const next = Number(argv[++i]);
      if (!Number.isInteger(next) || next < 1) {
        throw new Error("--limit must be a positive integer");
      }
      opts.limit = next;
    } else {
      throw new Error(`Unknown argument: ${arg}. Pass --help for usage.`);
    }
  }

  return opts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripCodeFences(text) {
  return String(text ?? "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/```|~~~/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeProblemNum(num) {
  return String(num ?? "")
    .replace(/№/g, "")
    .replace(/[^\d.а-яa-z()/-]/gi, "")
    .replace(/\.+$/, "")
    .trim()
    .toLowerCase();
}

function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== "object") {
    return null;
  }
  if (typeof interaction.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction.steps)) {
    const parts = [];
    for (const step of interaction.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === "text" && typeof item.text === "string") {
            parts.push(item.text);
          }
        }
      }
    }
    const joined = parts.join("").trim();
    if (joined) return joined;
  }
  if (Array.isArray(interaction.outputs)) {
    const parts = interaction.outputs
      .filter((o) => typeof o?.text === "string")
      .map((o) => o.text);
    const joined = parts.join("").trim();
    if (joined) return joined;
  }
  if (typeof interaction.text === "string" && interaction.text.trim()) {
    return interaction.text.trim();
  }
  return null;
}

function safeParseJson(rawText) {
  const cleaned = String(rawText ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

async function callGeminiStructured({ apiKeys, input, schema, timeoutMs = 45000 }) {
  let lastError = null;
  for (const model of OCR_MODELS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      for (const apiKey of apiKeys) {
        try {
          const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } });
          const interaction = await ai.interactions.create({
            model,
            input,
            store: false,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema,
            },
          });
          const rawText = extractInteractionText(interaction);
          if (!rawText) {
            throw new Error(`Empty response text from ${model}`);
          }
          const parsed = safeParseJson(rawText);
          return { parsed, model };
        } catch (err) {
          lastError = err;
          await sleep(400 * (attempt + 1));
        }
      }
    }
  }
  throw new Error(
    `All Gemini models/keys failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function loop() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = [];
  for (let i = 0; i < Math.min(concurrency, items.length); i += 1) {
    workers.push(loop());
  }
  await Promise.all(workers);
  return results;
}

function readJsonFileIfExists(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    return fallback;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function readJsonlIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  return fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function buildPageOcrPrompt(pageSpec) {
  const subLabel = pageSpec.subsection ? ` (подраздел ${pageSpec.subsection})` : "";
  if (pageSpec.section === "problems") {
    return [
      `Ты аккуратно расшифровываешь страницу задач из олимпиадного учебника по математике (Глава ${pageSpec.chapter}: ${pageSpec.topic_ru}${subLabel}, стр. ${pageSpec.book_page}).`,
      "Извлеки ВСЕ полные условия задач, которые видны на странице, и краткие теоретические заметки/определения (если есть в начале главы или подраздела).",
      "Правила:",
      "- Используй точный русский язык и KaTeX-разметку: \\(...\\) для строчных формул и \\[...\\] для выключных формул.",
      "- Сохраняй точные числа, пункты а), б), в) и номера задач (например, '14.1' или '1.5').",
      "- Не придумывай решения или ответы на странице условий — извлекай только то, что напечатано.",
      "- НИКАКИХ блоков кода (``` или ~~~).",
    ].join("\n");
  }

  return [
    `Ты аккуратно расшифровываешь страницу решений и ответов из олимпиадного учебника по математике (Глава ${pageSpec.chapter}: ${pageSpec.topic_ru}${subLabel}, стр. ${pageSpec.book_page}).`,
    "Извлеки ВСЕ завершённые решения и ответы, видимые на странице.",
    "Правила:",
    "- Используй точный русский язык и KaTeX-разметку: \\(...\\) для строчных формул и \\[...\\] для выключных формул.",
    "- Сохраняй точный номер задачи в поле problem_num (например, '14.1', '14.12').",
    "- В answer_ru укажи точный ответ (включая все подпункты а), б), в)), если он присутствует.",
    "- В proof_idea_ru передай чёткую, лаконичную идею доказательства / вычисления без потери строгости.",
    "- Если условие упомянуто или ясно из решения, кратко сформулируй его в problem_summary_ru.",
    "- НИКАКИХ блоков кода (``` или ~~~).",
  ].join("\n");
}

function buildChapterMethodPrompt(chapterMeta, problemSnippets, solutionSnippets) {
  return [
    `Составь эталонную учебную карточку методов (chapter_method) для Главы ${chapterMeta.chapter}: «${chapterMeta.topic_ru}» (${chapterMeta.topic_en}).`,
    "Пиши на ясном русском языке, добавляя ключевые английские термины в скобках (например, Pigeonhole Principle, Parity Invariant, Stars and Bars).",
    "Используй KaTeX-разметку: \\(...\\) для строчных формул и \\[...\\] для выключных формул.",
    "Структура поля content (до 1800 символов, плотно и по делу):",
    "1. Ключевые понятия, формулы и теоремы главы.",
    "2. Типовые инварианты, трюки и стандартные конструкции.",
    "3. Пошаговый алгоритм решения задач этой темы (Playbook) и частые ловушки.",
    "4. 2–3 узнаваемых паттерна из приведённых фрагментов главы.",
    "СТРОГИЙ ЗАПРЕТ: НИКАКИХ блоков кода (``` или ~~~).",
    "",
    "Фрагменты задач главы:",
    problemSnippets.slice(0, 12).join("\n") || "(нет)",
    "",
    "Фрагменты решений главы:",
    solutionSnippets.slice(0, 12).join("\n") || "(нет)",
  ].join("\n");
}

function assembleWorkedProblemCards(chapterMap, ocrCache) {
  const byChapter = new Map();

  for (const [pageKey, entry] of Object.entries(ocrCache)) {
    const chapter = entry?.spec?.chapter;
    if (!chapter || !entry?.data) continue;
    if (!byChapter.has(chapter)) {
      byChapter.set(chapter, { problems: [], solutions: [] });
    }
    const bucket = byChapter.get(chapter);

    if (entry.spec.section === "problems" && Array.isArray(entry.data.problems)) {
      for (const prob of entry.data.problems) {
        bucket.problems.push({
          ...prob,
          normNum: normalizeProblemNum(prob.problem_num),
          bookPage: entry.spec.book_page,
          subsection: entry.spec.subsection ?? null,
          pageKey,
        });
      }
    }
    if (entry.spec.section === "solutions" && Array.isArray(entry.data.solutions)) {
      for (const sol of entry.data.solutions) {
        bucket.solutions.push({
          ...sol,
          normNum: normalizeProblemNum(sol.problem_num),
          bookPage: entry.spec.book_page,
          subsection: entry.spec.subsection ?? null,
          pageKey,
        });
      }
    }
  }

  const allCards = [];

  const chaptersSorted = Array.from(chapterMap.keys()).sort((a, b) => a - b);
  for (const chapter of chaptersSorted) {
    const meta = chapterMap.get(chapter);
    const bucket = byChapter.get(chapter) ?? { problems: [], solutions: [] };
    const probByNum = new Map();
    for (const p of bucket.problems) {
      if (p.normNum && !probByNum.has(p.normNum)) {
        probByNum.set(p.normNum, p);
      }
    }

    const candidates = [];
    const seenNum = new Set();

    // Prioritize exact solution entries matched with verbatim problem statements
    for (const sol of bucket.solutions) {
      const proofIdea = stripCodeFences(sol.proof_idea_ru);
      if (proofIdea.length < 30) continue;
      const matchedProb = sol.normNum ? probByNum.get(sol.normNum) : null;
      const statementRu = stripCodeFences(
        matchedProb?.statement_ru || sol.problem_summary_ru || ""
      );
      if (statementRu.length < 20) continue;

      const answerRu = stripCodeFences(sol.answer_ru || "");
      const numKey = sol.normNum || `sol-p${sol.bookPage}-${candidates.length + 1}`;
      if (seenNum.has(numKey)) continue;
      seenNum.add(numKey);

      candidates.push({
        matched: Boolean(matchedProb),
        hasAnswer: answerRu.length > 0,
        chapter,
        topic_ru: meta.topic_ru,
        topic_en: meta.topic_en,
        problem_num: sol.problem_num || numKey,
        subsection: matchedProb?.subsection ?? sol.subsection ?? null,
        book_page: matchedProb?.bookPage ?? sol.bookPage,
        solution_page: sol.bookPage,
        statement_ru: statementRu,
        answer_ru: answerRu,
        proof_idea_ru: proofIdea,
        keywords: Array.from(
          new Set([
            ...(Array.isArray(matchedProb?.key_techniques) ? matchedProb.key_techniques : []),
            ...(Array.isArray(sol.key_techniques) ? sol.key_techniques : []),
            meta.topic_en.toLowerCase(),
            `глава ${chapter}`,
            `chapter ${chapter}`,
            "комбинаторика" === meta.topic_ru.toLowerCase() ? "combinatorics" : meta.topic_en.toLowerCase(),
          ])
        )
          .map((k) => String(k).trim())
          .filter(Boolean)
          .slice(0, 12),
      });
    }

    // Score: matched full statement + exact answer first, preserve Ch14 combinatorics depth
    candidates.sort((a, b) => {
      if (a.matched !== b.matched) return Number(b.matched) - Number(a.matched);
      if (a.hasAnswer !== b.hasAnswer) return Number(b.hasAnswer) - Number(a.hasAnswer);
      return a.book_page - b.book_page;
    });

    const cap = chapter === 14 ? CH14_WORKED_CAP : OTHER_CHAPTER_WORKED_CAP;
    const chosen = candidates.slice(0, cap);

    chosen.forEach((item, idx) => {
      const safeNum = normalizeProblemNum(item.problem_num).replace(/[^a-z0-9]+/g, "-") || String(idx + 1);
      const id = `gorbachev-ch${String(chapter).padStart(2, "0")}-p${item.book_page}-${safeNum}`;
      const subTag = item.subsection ? ` (${item.subsection})` : "";
      const title = `Горбачёв, Гл. ${chapter}${subTag} №${item.problem_num} — ${item.topic_en}`;
      const topic = `${item.topic_ru} (${item.topic_en})`;
      const contentParts = [
        `Условие: ${item.statement_ru}`,
        item.answer_ru ? `Ответ: ${item.answer_ru}` : "",
        `Идея доказательства / решения: ${item.proof_idea_ru}`,
      ].filter(Boolean);

      allCards.push({
        id,
        card_type: "worked_problem",
        chapter,
        topic_ru: item.topic_ru,
        topic_en: item.topic_en,
        book_page: item.book_page,
        solution_page: item.solution_page,
        section: "solutions",
        problem_num: item.problem_num,
        title,
        topic,
        problem_ru: item.statement_ru,
        answer_ru: item.answer_ru,
        proof_idea_ru: item.proof_idea_ru,
        content: contentParts.join("\n\n"),
        keywords: item.keywords,
        domain: "cp_math",
        source_url: null,
      });
    });
  }

  // Keep total worked problems within ~80 while never starving Ch. 14
  if (allCards.length > MAX_WORKED_PROBLEMS_TOTAL) {
    const ch14 = allCards.filter((c) => c.chapter === 14);
    const others = allCards.filter((c) => c.chapter !== 14);
    return [...ch14, ...others.slice(0, Math.max(0, MAX_WORKED_PROBLEMS_TOTAL - ch14.length))];
  }
  return allCards;
}

function isValid384Vector(vec) {
  return (
    Array.isArray(vec) &&
    vec.length === 384 &&
    vec.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

async function computeDocumentEmbedding384(card, geminiKeys) {
  if (geminiKeys.length === 0) {
    return null;
  }
  const text = `${card.title}\n${card.topic}\n${card.content}`.slice(0, 4000);
  for (const apiKey of geminiKeys) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 8000 } });
      const response = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: text,
        config: {
          outputDimensionality: 384,
          taskType: "RETRIEVAL_DOCUMENT",
        },
      });
      const vector = response.embeddings?.[0]?.values ?? response.embedding?.values;
      if (isValid384Vector(vector)) {
        return vector;
      }
    } catch {
      // Fail over silently to next configured key without printing secrets
    }
  }
  return null;
}

async function ingestCardsToSupabase(cards, geminiKeys) {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment / .env.local."
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let inserted = 0;
  let updated = 0;
  let embedded = 0;

  for (const card of cards) {
    const title = String(card.title ?? "").trim();
    const topic = String(card.topic ?? card.topic_ru ?? "").trim();
    const content = stripCodeFences(card.content ?? "");
    if (!title || !content) {
      continue;
    }

    const embedding = await computeDocumentEmbedding384(
      { title, topic, content },
      geminiKeys
    );
    if (embedding) {
      embedded += 1;
    }

    const metadata = {
      source: "gorbachev_olympiad",
      card_type: card.card_type ?? "worked_problem",
      chapter: card.chapter ?? null,
      topic_ru: card.topic_ru ?? null,
      topic_en: card.topic_en ?? null,
      book_page: card.book_page ?? null,
      problem_num: card.problem_num ?? null,
      keywords: Array.isArray(card.keywords) ? card.keywords : [],
    };

    const { data: existingRows, error: selectErr } = await supabase
      .from("hb_knowledge_chunks")
      .select("id")
      .eq("domain", "cp_math")
      .eq("title", title)
      .limit(1);

    if (selectErr) {
      throw new Error(`Failed querying hb_knowledge_chunks for "${title}": ${selectErr.message}`);
    }

    const existingId = Array.isArray(existingRows) ? existingRows[0]?.id : null;
    if (existingId) {
      const { error: updateErr } = await supabase
        .from("hb_knowledge_chunks")
        .update({
          topic,
          content,
          source_url: null,
          metadata,
          embedding,
        })
        .eq("id", existingId);

      if (updateErr) {
        throw new Error(`Failed updating "${title}": ${updateErr.message}`);
      }
      updated += 1;
    } else {
      const { error: insertErr } = await supabase
        .from("hb_knowledge_chunks")
        .insert({
          domain: "cp_math",
          title,
          topic,
          content,
          source_url: null,
          metadata,
          embedding,
        });

      if (insertErr) {
        throw new Error(`Failed inserting "${title}": ${insertErr.message}`);
      }
      inserted += 1;
    }
  }

  return { inserted, updated, embedded, total: cards.length };
}

function deduplicateCardsById(cards) {
  const byId = new Map();
  for (const card of cards) {
    if (card && typeof card.id === "string" && card.id.trim()) {
      byId.set(card.id.trim(), card);
    }
  }
  return Array.from(byId.values());
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  loadEnvLocalInMemory();
  const geminiKeys = getGeminiApiKeys();

  if (opts.ingestOnly) {
    if (!fs.existsSync(opts.out)) {
      throw new Error(`Cannot --ingest-only: missing JSONL at ${opts.out}`);
    }
    const cards = readJsonlIfExists(opts.out);
    if (cards.length === 0) {
      console.log(JSON.stringify({ ok: true, ingested: 0, message: "No cards found in JSONL." }));
      return;
    }
    const ingestStats = await ingestCardsToSupabase(cards, geminiKeys);
    console.log(JSON.stringify({ ok: true, mode: "ingest-only", ...ingestStats }, null, 2));
    return;
  }

  if (geminiKeys.length === 0) {
    throw new Error("Missing GEMINI_API_KEY1 / GEMINI_API_KEY2 / GEMINI_API_KEY in environment / .env.local.");
  }

  const manifestPath = path.join(opts.dir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest.json not found at ${manifestPath}. Run scripts/render-gorbachev-pages.py first.`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const allPages = Array.isArray(manifest.pages) ? manifest.pages : [];
  const targetPages = opts.limit ? allPages.slice(0, opts.limit) : allPages;

  const cachePath = path.join(opts.dir, "ocr_cache.json");
  const ocrCache = opts.resume ? readJsonFileIfExists(cachePath, {}) : {};

  const existingCards = opts.resume ? readJsonlIfExists(opts.out) : [];
  const existingMethodsByChapter = new Map();
  for (const card of existingCards) {
    if (card.card_type === "chapter_method" && typeof card.chapter === "number") {
      existingMethodsByChapter.set(card.chapter, card);
    }
  }

  const pagesToOcr = targetPages.filter((spec) => {
    const pageKey = `${spec.section}:${spec.book_page}`;
    return !ocrCache[pageKey];
  });

  let ocrCompleted = 0;
  let ocrFailed = 0;
  await runWithConcurrency(pagesToOcr, opts.concurrency, async (spec) => {
    const pageKey = `${spec.section}:${spec.book_page}`;
    const pngPath = path.join(opts.dir, spec.filename);
    if (!fs.existsSync(pngPath)) {
      console.error(`[extract-gorbachev] Missing PNG: ${pngPath}`);
      ocrFailed += 1;
      return;
    }

    const base64Png = fs.readFileSync(pngPath).toString("base64");
    const schema = spec.section === "problems" ? PAGE_PROBLEMS_SCHEMA : PAGE_SOLUTIONS_SCHEMA;
    const prompt = buildPageOcrPrompt(spec);

    try {
      const { parsed, model } = await callGeminiStructured({
        apiKeys: geminiKeys,
        input: [
          { type: "image", mime_type: "image/png", data: base64Png },
          { type: "text", text: prompt },
        ],
        schema,
      });
      ocrCache[pageKey] = { spec, data: parsed, model };
      ocrCompleted += 1;
      if (ocrCompleted % 5 === 0 || ocrCompleted === pagesToOcr.length) {
        writeFileAtomic(cachePath, JSON.stringify(ocrCache, null, 2));
      }
      console.log(`[extract-gorbachev] OCR ${ocrCompleted}/${pagesToOcr.length}: ${spec.filename} (${model})`);
    } catch (err) {
      ocrFailed += 1;
      console.error(
        `[extract-gorbachev] OCR failed for ${spec.filename}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  });

  writeFileAtomic(cachePath, JSON.stringify(ocrCache, null, 2));

  // Build chapter metadata map across all 18 chapters
  const chapterMap = new Map();
  for (const spec of allPages) {
    if (!chapterMap.has(spec.chapter)) {
      chapterMap.set(spec.chapter, {
        chapter: spec.chapter,
        topic_ru: spec.topic_ru,
        topic_en: spec.topic_en,
      });
    }
  }

  const chapterList = Array.from(chapterMap.values()).sort((a, b) => a.chapter - b.chapter);
  const methodCards = [];

  await runWithConcurrency(chapterList, opts.concurrency, async (meta) => {
    if (opts.resume && existingMethodsByChapter.has(meta.chapter)) {
      methodCards.push(existingMethodsByChapter.get(meta.chapter));
      return;
    }

    const problemSnippets = [];
    const solutionSnippets = [];
    for (const entry of Object.values(ocrCache)) {
      if (entry?.spec?.chapter !== meta.chapter || !entry?.data) continue;
      if (entry.spec.section === "problems") {
        if (entry.data.theory_notes_ru) {
          problemSnippets.push(`Теория: ${String(entry.data.theory_notes_ru).slice(0, 600)}`);
        }
        for (const p of entry.data.problems ?? []) {
          problemSnippets.push(`№${p.problem_num}: ${String(p.statement_ru).slice(0, 260)}`);
        }
      } else {
        for (const s of entry.data.solutions ?? []) {
          solutionSnippets.push(
            `№${s.problem_num} [ответ: ${String(s.answer_ru ?? "").slice(0, 80)}]: ${String(s.proof_idea_ru).slice(0, 280)}`
          );
        }
      }
    }

    if (problemSnippets.length === 0 && solutionSnippets.length === 0) {
      return;
    }

    try {
      const { parsed, model } = await callGeminiStructured({
        apiKeys: geminiKeys,
        input: buildChapterMethodPrompt(meta, problemSnippets, solutionSnippets),
        schema: CHAPTER_METHOD_SCHEMA,
      });
      methodCards.push({
        id: `gorbachev-ch${String(meta.chapter).padStart(2, "0")}-method`,
        card_type: "chapter_method",
        chapter: meta.chapter,
        topic_ru: meta.topic_ru,
        topic_en: meta.topic_en,
        book_page: null,
        section: "synthesis",
        title: stripCodeFences(parsed.title || `Горбачёв, Глава ${meta.chapter}: ${meta.topic_ru} (${meta.topic_en})`),
        topic: stripCodeFences(parsed.topic || `${meta.topic_ru} — Методы (${meta.topic_en})`),
        content: stripCodeFences(parsed.content),
        keywords: Array.isArray(parsed.keywords)
          ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 16)
          : [meta.topic_en.toLowerCase()],
        domain: "cp_math",
        source_url: null,
      });
      console.log(`[extract-gorbachev] Synthesized chapter_method Ch.${meta.chapter} (${model})`);
    } catch (err) {
      console.error(
        `[extract-gorbachev] chapter_method failed for Ch.${meta.chapter}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  });

  methodCards.sort((a, b) => a.chapter - b.chapter);
  const workedCards = assembleWorkedProblemCards(chapterMap, ocrCache);
  const allCards = deduplicateCardsById([...methodCards, ...workedCards]);

  const jsonlOutput = allCards.map((c) => JSON.stringify(c)).join("\n") + (allCards.length ? "\n" : "");
  writeFileAtomic(opts.out, jsonlOutput);

  let ingestStats = null;
  if (opts.ingest) {
    ingestStats = await ingestCardsToSupabase(allCards, geminiKeys);
  }

  console.log(
    JSON.stringify(
      {
        ok: ocrFailed === 0,
        pagesOcredNow: ocrCompleted,
        pagesOcrFailed: ocrFailed,
        pagesCachedTotal: Object.keys(ocrCache).length,
        chapterMethods: methodCards.length,
        workedProblems: workedCards.length,
        ch14WorkedProblems: workedCards.filter((c) => c.chapter === 14).length,
        totalCards: allCards.length,
        outputPath: opts.out,
        ingest: ingestStats,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[extract-gorbachev] Fatal:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
