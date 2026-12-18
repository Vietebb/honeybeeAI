#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const VALID_DOMAINS = new Set(["olivia_lyric", "cp_math"]);
const SUPPORTED_EXTS = new Set([".json", ".jsonl", ".md", ".txt"]);
const MAX_CHUNK_CHARS = 2400;

const KEYWORD_STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about",
  "your", "have", "were", "was", "are", "not", "but", "what", "when",
  "where", "which", "while", "will", "would", "could", "should", "they",
  "their", "them", "then", "than", "also", "just", "over", "under", "like",
  "song", "track", "notes", "part",
]);

function printHelp() {
  console.log(`honeybeeAI Personal Notes Ingest CLI

Usage:
  node scripts/ingest-notes.mjs --file <path> [options]
  node scripts/ingest-notes.mjs --dir <path> [options]
  npm run ingest:notes -- --file notes/or3-vault.md --era "you seem pretty sad for a girl so in love (2026)"

Options:
  --file <path>              Path to a .json, .jsonl, .md, or .txt note file (repeatable)
  --dir <path>               Directory to scan recursively for .json, .jsonl, .md, .txt files
  --domain <domain>          Knowledge domain: olivia_lyric (default) | cp_math
  --era <string>             Optional era label attached to chunk metadata.era
  --dry-run                  Parse and chunk inputs without writing to Supabase or calling APIs
  --help, -h                 Show this help message and exit
`);
}

function loadEnvLocalInMemory() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) {
    return;
  }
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

function parseCliArgs(argv) {
  const files = [];
  const dirs = [];
  let domain = "olivia_lyric";
  let era = null;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--file") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing path after --file");
      }
      files.push(next);
      i += 1;
    } else if (arg === "--dir") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("Missing path after --dir");
      }
      dirs.push(next);
      i += 1;
    } else if (arg === "--domain") {
      const next = argv[i + 1];
      if (!next || !VALID_DOMAINS.has(next)) {
        throw new Error(
          `Invalid --domain value "${next ?? ""}". Must be "olivia_lyric" or "cp_math".`
        );
      }
      domain = next;
      i += 1;
    } else if (arg === "--era") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("Missing value after --era");
      }
      era = next.trim();
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}. Run with --help for usage.`);
    }
  }

  return { files, dirs, domain, era, dryRun, help };
}

function collectFilesFromDir(dirPath) {
  const resolved = path.resolve(process.cwd(), dirPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Directory not found: ${dirPath}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${dirPath}`);
  }
  const collected = [];
  const entries = fs.readdirSync(resolved, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(resolved, entry.name);
    if (entry.isDirectory()) {
      collected.push(...collectFilesFromDir(full));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) {
        collected.push(full);
      }
    }
  }
  return collected;
}

function splitLongParagraph(paragraph, maxLen) {
  if (paragraph.length <= maxLen) {
    return [paragraph];
  }
  const pieces = [];
  let remaining = paragraph.trim();
  while (remaining.length > maxLen) {
    let splitIdx = remaining.lastIndexOf("\n", maxLen);
    if (splitIdx < Math.floor(maxLen * 0.4)) {
      splitIdx = remaining.lastIndexOf(". ", maxLen);
      if (splitIdx >= Math.floor(maxLen * 0.4)) {
        splitIdx += 1;
      }
    }
    if (splitIdx < Math.floor(maxLen * 0.4)) {
      splitIdx = remaining.lastIndexOf(" ", maxLen);
    }
    if (splitIdx <= 0) {
      splitIdx = maxLen;
    }
    pieces.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) {
    pieces.push(remaining);
  }
  return pieces;
}

function chunkParagraphs(rawText, maxLen = MAX_CHUNK_CHARS) {
  const normalized = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= maxLen) {
    return [normalized];
  }

  const rawParagraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => splitLongParagraph(p, maxLen));

  const chunks = [];
  let current = "";
  for (const para of rawParagraphs) {
    if (!current) {
      current = para;
    } else if (current.length + 2 + para.length <= maxLen) {
      current = `${current}\n\n${para}`;
    } else {
      chunks.push(current);
      current = para;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

const OLIVIA_ERA_MAP = new Map([
  // SOUR (2021)
  ["brutal", "SOUR (2021)"],
  ["traitor", "SOUR (2021)"],
  ["drivers license", "SOUR (2021)"],
  ["1 step forward 3 steps back", "SOUR (2021)"],
  ["deja vu", "SOUR (2021)"],
  ["good 4 u", "SOUR (2021)"],
  ["enough for you", "SOUR (2021)"],
  ["happier", "SOUR (2021)"],
  ["jealousy jealousy", "SOUR (2021)"],
  ["favorite crime", "SOUR (2021)"],
  ["hope ur ok", "SOUR (2021)"],
  // GUTS (2023)
  ["all american bitch", "GUTS (2023)"],
  ["bad idea right", "GUTS (2023)"],
  ["vampire", "GUTS (2023)"],
  ["lacy", "GUTS (2023)"],
  ["ballad of a homeschooled girl", "GUTS (2023)"],
  ["making the bed", "GUTS (2023)"],
  ["logical", "GUTS (2023)"],
  ["get him back", "GUTS (2023)"],
  ["love is embarrassing", "GUTS (2023)"],
  ["the grudge", "GUTS (2023)"],
  ["pretty isnt pretty", "GUTS (2023)"],
  ["teenage dream", "GUTS (2023)"],
  // GUTS (spilled) (2024)
  ["obsessed", "GUTS (spilled) (2024)"],
  ["girl ive always been", "GUTS (spilled) (2024)"],
  ["scared of my guitar", "GUTS (spilled) (2024)"],
  ["stranger", "GUTS (spilled) (2024)"],
  ["so american", "GUTS (spilled) (2024)"],
  // you seem pretty sad for a girl so in love (2026)
  ["drop dead", "you seem pretty sad for a girl so in love (2026)"],
  ["stupid song", "you seem pretty sad for a girl so in love (2026)"],
  ["honeybee", "you seem pretty sad for a girl so in love (2026)"],
  ["maggots for brains", "you seem pretty sad for a girl so in love (2026)"],
  ["u me 3", "you seem pretty sad for a girl so in love (2026)"],
  ["my way", "you seem pretty sad for a girl so in love (2026)"],
  ["purple", "you seem pretty sad for a girl so in love (2026)"],
  ["the cure", "you seem pretty sad for a girl so in love (2026)"],
  ["begged", "you seem pretty sad for a girl so in love (2026)"],
  ["whats wrong with me", "you seem pretty sad for a girl so in love (2026)"],
  ["less", "you seem pretty sad for a girl so in love (2026)"],
  ["expectations", "you seem pretty sad for a girl so in love (2026)"],
  ["cigarette smoke", "you seem pretty sad for a girl so in love (2026)"],
  // Singles / Soundtracks / Catalog
  ["all i want", "Olivia Rodrigo Catalog"],
  ["the rose song", "Olivia Rodrigo Catalog"],
  ["cant catch me now", "Olivia Rodrigo Catalog"],
  ["take me home 4 christmas", "Olivia Rodrigo Catalog"],
  ["serena joy", "Olivia Rodrigo Catalog"],
]);

function normalizeTextHomoglyphs(raw) {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u0435/g, "e")
    .replace(/\u205f/g, " ");
}

function normalizePhraseText(text) {
  return text
    .toLowerCase()
    .replace(/[\u2019'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function inferOliviaEra(songTitle, overrideEra) {
  if (overrideEra && overrideEra.trim()) {
    return overrideEra.trim();
  }
  const stripped = songTitle
    .replace(/\s*\(feat\..*?\)\s*/gi, " ")
    .replace(/\s+ft\..*$/gi, "")
    .replace(/\s*\(part\s+\d+\/\d+\)\s*$/gi, "")
    .trim();
  const key = normalizePhraseText(stripped);
  return OLIVIA_ERA_MAP.get(key) ?? "Olivia Rodrigo Catalog";
}

function splitMarkdownSections(normalized) {
  const lines = normalized.split("\n");
  const sections = [];
  let currentTitle = null;
  let currentBody = [];
  let isLyricsHeader = false;

  const flush = () => {
    const bodyText = currentBody.join("\n").trim();
    if (currentTitle && bodyText) {
      sections.push({
        title: currentTitle,
        body: bodyText,
        isLyricsHeader,
      });
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const h1Match = trimmed.match(/^#\s+(.+)$/);
    if (h1Match) {
      flush();
      currentTitle = h1Match[1].trim();
      currentBody = [];
      isLyricsHeader = false;
      continue;
    }

    const lyricsHeaderMatch =
      !trimmed.startsWith("[") && trimmed.match(/^(.+?)\s+lyrics:\s*$/i);
    if (lyricsHeaderMatch) {
      flush();
      currentTitle = lyricsHeaderMatch[1].trim();
      currentBody = [];
      isLyricsHeader = true;
      continue;
    }

    currentBody.push(line);
  }

  flush();
  return sections;
}

function cleanFilenameTitle(filePath) {
  const base = path.basename(filePath, path.extname(filePath));
  return base.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim() || "Untitled Note";
}

function extractDistinctiveLyricPhrases(content, maxPhrases = 18) {
  const lyricLines = content
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^\[[^\]]+\]$/.test(l));

  if (lyricLines.length === 0) {
    return [];
  }

  const step = Math.max(1, Math.floor(lyricLines.length / maxPhrases));
  const candidates = [];
  const seen = new Set();

  for (let i = 0; i < lyricLines.length && candidates.length < maxPhrases * 2; i += step) {
    const norm = normalizePhraseText(lyricLines[i]);
    const words = norm.split(" ").filter(Boolean);
    if (words.length >= 4) {
      const meaningfulCount = words.slice(0, 5).filter((w) => w.length >= 3 && !KEYWORD_STOP_WORDS.has(w)).length;
      if (meaningfulCount >= 2) {
        const phrase = words.slice(0, Math.min(5, words.length)).join(" ");
        if (!seen.has(phrase)) {
          seen.add(phrase);
          candidates.push(phrase);
        }
      }
    } else if (words.length >= 3) {
      const allDistinctive = words.every((w) => w.length >= 3 && !KEYWORD_STOP_WORDS.has(w));
      if (allDistinctive) {
        const phrase = words.join(" ");
        if (!seen.has(phrase)) {
          seen.add(phrase);
          candidates.push(phrase);
        }
      }
    }
  }

  // Always check first line and an interior chorus/bridge line if missed by step
  for (const idx of [0, Math.floor(lyricLines.length / 2), lyricLines.length - 1]) {
    const line = lyricLines[idx];
    if (!line) continue;
    const words = normalizePhraseText(line).split(" ").filter(Boolean);
    if (words.length >= 4) {
      const phrase = words.slice(0, Math.min(5, words.length)).join(" ");
      if (!seen.has(phrase)) {
        seen.add(phrase);
        candidates.unshift(phrase);
      }
    }
  }

  return candidates.slice(0, maxPhrases);
}

function extractLyricKeywords(songTitle, era, content) {
  const set = new Set();
  const baseTitle = songTitle.replace(/\s*\(Part\s+\d+\/\d+\)$/i, "").trim().toLowerCase();
  if (baseTitle) {
    set.add(baseTitle);
  }
  const normalizedTitle = normalizePhraseText(baseTitle);
  if (normalizedTitle && normalizedTitle !== baseTitle) {
    set.add(normalizedTitle);
  }
  if (era) {
    set.add(era.toLowerCase());
  }
  for (const tok of normalizedTitle.split(" ")) {
    if (tok.length >= 3 && !KEYWORD_STOP_WORDS.has(tok)) {
      set.add(tok);
    }
  }
  for (const phrase of extractDistinctiveLyricPhrases(content, 16)) {
    set.add(phrase);
  }
  return Array.from(set).slice(0, 28);
}

function extractKeywords(title, topic, era, content) {
  const set = new Set();
  const baseTitle = title.replace(/\s*\(Part\s+\d+\/\d+\)$/i, "").trim().toLowerCase();
  if (baseTitle) {
    set.add(baseTitle);
  }
  if (era) {
    set.add(era.toLowerCase());
  }
  const combined = `${title} ${topic} ${content.slice(0, 400)}`.toLowerCase();
  const tokens = combined.replace(/[^a-z0-9\s/-]+/g, " ").split(/\s+/);
  for (const tok of tokens) {
    if (tok.length >= 3 && !KEYWORD_STOP_WORDS.has(tok)) {
      set.add(tok);
    }
    if (set.size >= 14) {
      break;
    }
  }
  return Array.from(set);
}

function normalizeJsonEntry(raw, defaults, sourceFile, idx) {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Invalid entry object at ${sourceFile}#${idx + 1}`);
  }
  const domain = raw.domain ?? defaults.domain;
  if (!VALID_DOMAINS.has(domain)) {
    throw new Error(
      `Invalid domain "${domain}" in ${sourceFile}#${idx + 1}. Must be "olivia_lyric" or "cp_math".`
    );
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const content = typeof raw.content === "string" ? raw.content.trim() : "";
  if (!title || !content) {
    throw new Error(`Missing required "title" or "content" in ${sourceFile}#${idx + 1}`);
  }
  const topic =
    typeof raw.topic === "string" && raw.topic.trim() ? raw.topic.trim() : title;
  const sourceUrl =
    typeof raw.sourceUrl === "string" && raw.sourceUrl.trim()
      ? raw.sourceUrl.trim()
      : typeof raw.source_url === "string" && raw.source_url.trim()
        ? raw.source_url.trim()
        : null;

  const rawMeta =
    raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
      ? { ...raw.metadata }
      : {};
  if (defaults.era && !rawMeta.era) {
    rawMeta.era = defaults.era;
  }
  if (!Array.isArray(rawMeta.keywords) || rawMeta.keywords.length === 0) {
    rawMeta.keywords = extractKeywords(title, topic, rawMeta.era ?? null, content);
  }

  return {
    domain,
    title,
    topic,
    content,
    sourceUrl,
    metadata: rawMeta,
  };
}

function parseNoteFile(filePath, defaults) {
  const ext = path.extname(filePath).toLowerCase();
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");

  if (ext === ".json") {
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.entries)
        ? parsed.entries
        : Array.isArray(parsed?.chunks)
          ? parsed.chunks
          : [parsed];
    return items.map((item, idx) => normalizeJsonEntry(item, defaults, filePath, idx));
  }

  if (ext === ".jsonl") {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines.map((line, idx) =>
      normalizeJsonEntry(JSON.parse(line), defaults, filePath, idx)
    );
  }

  if (ext === ".md" || ext === ".txt") {
    const normalized = normalizeTextHomoglyphs(raw).trim();
    if (!normalized) {
      return [];
    }

    const sections = splitMarkdownSections(normalized);
    if (defaults.domain === "olivia_lyric" && sections.length > 0) {
      const entries = [];
      for (const section of sections) {
        const songTitle = section.title.trim();
        const resolvedEra = inferOliviaEra(songTitle, defaults.era);
        const topic = `${songTitle} — Full Lyrics & Notes`;
        const chunks = chunkParagraphs(section.body, MAX_CHUNK_CHARS);
        chunks.forEach((chunkText, idx) => {
          const title =
            chunks.length > 1
              ? `${songTitle} (Part ${idx + 1}/${chunks.length})`
              : songTitle;
          const metadata = {
            source: "personal_lyrics",
            songTitle,
            era: resolvedEra,
            keywords: extractLyricKeywords(songTitle, resolvedEra, chunkText),
          };
          entries.push({
            domain: defaults.domain,
            title,
            topic,
            content: chunkText,
            sourceUrl: null,
            metadata,
          });
        });
      }
      return entries;
    }

    if (sections.length > 1) {
      const entries = [];
      for (const section of sections) {
        const baseTitle = section.title.trim();
        const subMatch = section.body.match(/^##\s+(.+)$/m);
        const baseTopic = subMatch ? subMatch[1].trim() : baseTitle;
        const chunks = chunkParagraphs(section.body, MAX_CHUNK_CHARS);
        chunks.forEach((chunkText, idx) => {
          const title =
            chunks.length > 1
              ? `${baseTitle} (Part ${idx + 1}/${chunks.length})`
              : baseTitle;
          const metadata = {
            ...(defaults.era ? { era: defaults.era } : {}),
            keywords: extractKeywords(title, baseTopic, defaults.era, chunkText),
          };
          entries.push({
            domain: defaults.domain,
            title,
            topic: baseTopic,
            content: chunkText,
            sourceUrl: null,
            metadata,
          });
        });
      }
      return entries;
    }

    const headingMatch = normalized.match(/^#\s+(.+)$/m);
    const baseTitle = headingMatch ? headingMatch[1].trim() : cleanFilenameTitle(filePath);
    const subMatch = normalized.match(/^##\s+(.+)$/m);
    const baseTopic = subMatch ? subMatch[1].trim() : baseTitle;

    const bodyWithoutH1 = headingMatch
      ? normalized.replace(/^#\s+[^\n]+\n?/m, "").trim() || normalized
      : normalized;

    const chunks = chunkParagraphs(bodyWithoutH1, MAX_CHUNK_CHARS);
    return chunks.map((chunkText, idx) => {
      const title =
        chunks.length > 1 ? `${baseTitle} (Part ${idx + 1}/${chunks.length})` : baseTitle;
      const metadata = {
        ...(defaults.era ? { era: defaults.era } : {}),
        keywords: extractKeywords(title, baseTopic, defaults.era, chunkText),
      };
      return {
        domain: defaults.domain,
        title,
        topic: baseTopic,
        content: chunkText,
        sourceUrl: null,
        metadata,
      };
    });
  }

  throw new Error(`Unsupported file extension "${ext}" for ${filePath}`);
}

function getGeminiApiKeys() {
  const candidates = [
    process.env.GEMINI_API_KEY1,
    process.env.GEMINI_API_KEY2,
    process.env.GEMINI_API_KEY,
  ];
  const seen = new Set();
  const keys = [];
  for (const k of candidates) {
    const trimmed = (k ?? "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function isValid384Vector(vec) {
  return (
    Array.isArray(vec) &&
    vec.length === 384 &&
    vec.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

async function computeDocumentEmbedding384(entry, geminiKeys) {
  if (geminiKeys.length === 0) {
    return null;
  }
  const text = `${entry.title}\n${entry.topic}\n${entry.content}`.slice(0, 4000);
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
      // Fail over cleanly to next configured key without printing credentials
    }
  }
  return null;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  loadEnvLocalInMemory();

  const resolvedFiles = new Set();
  for (const f of opts.files) {
    const abs = path.resolve(process.cwd(), f);
    if (!fs.existsSync(abs)) {
      throw new Error(`Input file not found: ${f}`);
    }
    resolvedFiles.add(abs);
  }
  for (const d of opts.dirs) {
    for (const f of collectFilesFromDir(d)) {
      resolvedFiles.add(f);
    }
  }

  if (resolvedFiles.size === 0) {
    printHelp();
    throw new Error("No input files specified. Pass --file <path> or --dir <path>.");
  }

  const allEntries = [];
  for (const filePath of Array.from(resolvedFiles).sort()) {
    const parsed = parseNoteFile(filePath, { domain: opts.domain, era: opts.era });
    allEntries.push(...parsed);
  }

  if (allEntries.length === 0) {
    console.log("[ingest-notes] No non-empty note chunks found.");
    return;
  }

  if (opts.dryRun) {
    console.log(
      `[ingest-notes] Dry run: ${allEntries.length} chunk(s) parsed from ${resolvedFiles.size} file(s).`
    );
    for (const [idx, e] of allEntries.entries()) {
      console.log(
        `  [${idx + 1}] domain=${e.domain} | title="${e.title}" | chars=${e.content.length} | era="${e.metadata.era ?? "-"}"`
      );
    }
    return;
  }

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
  const geminiKeys = getGeminiApiKeys();

  let inserted = 0;
  let updated = 0;
  let embedded = 0;

  for (const entry of allEntries) {
    const embedding = await computeDocumentEmbedding384(entry, geminiKeys);
    if (embedding) {
      embedded += 1;
    }

    const { data: existingRows, error: selectErr } = await supabase
      .from("hb_knowledge_chunks")
      .select("id")
      .eq("domain", entry.domain)
      .eq("title", entry.title)
      .limit(1);

    if (selectErr) {
      throw new Error(
        `Failed querying hb_knowledge_chunks for "${entry.title}": ${selectErr.message}`
      );
    }

    const existingId = Array.isArray(existingRows) ? existingRows[0]?.id : null;
    if (existingId) {
      const { error: updateErr } = await supabase
        .from("hb_knowledge_chunks")
        .update({
          topic: entry.topic,
          content: entry.content,
          source_url: entry.sourceUrl,
          metadata: entry.metadata,
          embedding,
        })
        .eq("id", existingId);

      if (updateErr) {
        throw new Error(
          `Failed updating "${entry.title}": ${updateErr.message}`
        );
      }
      updated += 1;
    } else {
      const { error: insertErr } = await supabase
        .from("hb_knowledge_chunks")
        .insert({
          domain: entry.domain,
          title: entry.title,
          topic: entry.topic,
          content: entry.content,
          source_url: entry.sourceUrl,
          metadata: entry.metadata,
          embedding,
        });

      if (insertErr) {
        throw new Error(
          `Failed inserting "${entry.title}": ${insertErr.message}`
        );
      }
      inserted += 1;
    }
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        filesProcessed: resolvedFiles.size,
        chunksTotal: allEntries.length,
        inserted,
        updated,
        embedded,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(
    "[ingest-notes] Error:",
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
