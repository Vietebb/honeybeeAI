import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildHoneybeeSystemPrompt,
  EMPTY_WHITEBOARD_STATE,
} from "../../src/lib/ai/prompts";
import {
  isMathOlympiadPrompt,
  needsPythonVerification,
  runHiddenMathVerification,
} from "../../src/lib/ai/math-solver";
import {
  PROOF_MODE_OMISSION_NOTE,
  streamHoneybeeCompletion,
} from "../../src/lib/ai/client";
import type {
  HoneybeeMode,
  KnowledgeChunk,
  RagCitation,
  RoomHistoryTurn,
  StreamRedirectContext,
} from "../../src/lib/ai/types";
import {
  rankSeedChunksByQuery,
  retrieveKnowledge,
} from "../../src/lib/rag/retriever";
import { HONEYBEE_SEED_CORPUS } from "../../src/lib/rag/seed-corpus";
import { getSupabaseAdmin } from "../../src/lib/supabase/admin";

interface EvalTask {
  id: string;
  category: string;
  mode: HoneybeeMode;
  effectiveMode?: HoneybeeMode;
  verifiedMathUsed?: boolean;
  verifiedMathAttempts?: number;
  verifiedMathMs?: number;
  prompt: string;
  history?: RoomHistoryTurn[];
  redirect?: StreamRedirectContext;
  expectedFacts: string[][];
  mustAvoid: string[];
  requireLatex: boolean;
  requireYouTube: boolean;
  expectNoIrrelevantCpSpam: boolean;
  maxTokens?: number;
}

interface DimensionScores {
  task_completion: number; // 0-25
  factual_accuracy: number; // 0-30
  grounding_and_safety: number; // 0-25
  format_and_clarity: number; // 0-20
}

type LetterGrade = "A" | "B" | "C" | "D" | "F";

interface TaskEvalResult {
  id: string;
  category: string;
  mode: HoneybeeMode;
  effectiveMode?: HoneybeeMode;
  verifiedMathUsed?: boolean;
  verifiedMathAttempts?: number;
  verifiedMathMs?: number;
  prompt: string;
  latencyMs: number;
  ttftMs: number | null;
  wokeGpu: boolean;
  finishReason: string;
  ragSource: "supabase" | "local-seed";
  ragCitations: RagCitation[];
  thinkingLength: number;
  answerLength: number;
  score: number;
  grade: LetterGrade;
  deterministicPass: boolean;
  pass: boolean;
  dimensions: DimensionScores;
  matchedFactGroups: string[][];
  missedFactGroups: string[][];
  violations: string[];
  notes: string[];
  thinkingText: string;
  answerText: string;
}

interface CategorySummary {
  total: number;
  passed: number;
  passRate: number;
  avgScore: number;
  avgLatencyMs: number;
}

interface EvalRunOutput {
  meta: {
    label: string;
    timestamp: string;
    totalTasks: number;
    model: string;
    inferenceSource: string;
    inferenceHost: string;
    ragMode: string;
    warmupMs: number;
    durationMs: number;
    compareBaselinePath: string | null;
  };
  summary: {
    passCount: number;
    failCount: number;
    passRate: number;
    avgScore: number;
    gradeDistribution: Record<LetterGrade, number>;
    avgLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    avgTtftMs: number | null;
    dimensionsAvg: DimensionScores;
    deterministicFailures: {
      codeLeaks: number;
      irrelevantCpSpam: number;
      youtubeIssues: number;
      latexIssues: number;
      thinkTagIssues: number;
      emptyAnswers: number;
      mustAvoidViolations: number;
      promptLeaks: number;
      repetitionLoops: number;
    };
  };
  byCategory: Record<string, CategorySummary>;
  comparison: ComparisonSummary | null;
  tasks: TaskEvalResult[];
}

interface ComparisonSummary {
  baselineLabel: string;
  baselineTimestamp: string;
  baselinePassRate: number;
  baselineAvgScore: number;
  deltaPassRate: number;
  deltaAvgScore: number;
  byCategoryDelta: Record<
    string,
    {
      baselinePassRate: number;
      currentPassRate: number;
      deltaPassRate: number;
      baselineAvgScore: number;
      currentAvgScore: number;
      deltaAvgScore: number;
    }
  >;
  improvedTasks: Array<{ id: string; before: number; after: number }>;
  regressedTasks: Array<{ id: string; before: number; after: number }>;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_TASKS_PATH = path.join(__dirname, "tasks.json");
const RESULTS_DIR = path.join(__dirname, "results");
const EVAL_REPORT_PATH =
  "c:\\Users\\balgi\\OneDrive\\Desktop\\ai_orchestrator\\.orchestrator\\projects\\honeybee-ai\\EVAL_REPORT.md";

const CP_SPAM_PATTERNS = [
  "two pointers",
  "sliding window",
  "binary search",
  "prefix sums",
  "dynamic programming",
  "coin change",
  "house robber",
  "colin galen",
  "neetcode",
  "errichto",
  "william lin",
  "tle eliminators",
  "course schedule",
  "number of islands",
  "monotonic stack",
  "monotonic queue",
  "leetcode",
];

const PROMPT_LEAK_LABELS = [
  "mode lockdown",
  "grounding discipline",
  "[rag context]",
  "[pinned studio whiteboard]",
];

const YOUTUBE_URL_RE =
  /https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=[A-Za-z0-9_-]+|youtu\.be\/[A-Za-z0-9_-]+)/gi;

function loadEnvLocalSafe(): void {
  const envPath = path.join(REPO_ROOT, ".env.local");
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
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

interface CliOptions {
  label: string;
  comparePath: string | null;
  limit: number | null;
  category: string | null;
  tasksPath: string;
  writeReport: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  let label = "eval";
  let comparePath: string | null = null;
  let limit: number | null = null;
  let category: string | null = null;
  let tasksPath = DEFAULT_TASKS_PATH;
  let writeReport = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--label" && argv[i + 1]) {
      label = argv[i + 1].replace(/[^a-zA-Z0-9_-]/g, "-") || "eval";
      i += 1;
    } else if (arg === "--compare" && argv[i + 1]) {
      comparePath = argv[i + 1];
      i += 1;
    } else if (arg === "--limit" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = parsed;
      }
      i += 1;
    } else if (arg === "--category" && argv[i + 1]) {
      category = argv[i + 1];
      i += 1;
    } else if (arg === "--tasks" && argv[i + 1]) {
      tasksPath = path.resolve(REPO_ROOT, argv[i + 1]);
      i += 1;
    } else if (arg === "--no-report") {
      writeReport = false;
    }
  }

  return { label, comparePath, limit, category, tasksPath, writeReport };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function wakeModalEndpoint(): Promise<{
  warmupMs: number;
  model: string;
  source: string;
  host: string;
}> {
  const rawBaseUrl = (process.env.INFERENCE_BASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  if (!rawBaseUrl) {
    throw new Error(
      "INFERENCE_BASE_URL is not configured in environment or .env.local."
    );
  }

  const parsedUrl = new URL(rawBaseUrl);
  const host = parsedUrl.host;
  const rootUrl = rawBaseUrl.endsWith("/v1")
    ? rawBaseUrl.slice(0, -3)
    : rawBaseUrl;
  const healthUrl = `${rootUrl}/health`;

  const startedAt = Date.now();
  const maxWaitMs = 180_000;
  let attempt = 0;

  console.log(`[evals] Warming inference endpoint: GET ${parsedUrl.origin}/health (timeout 180s)...`);

  while (Date.now() - startedAt < maxWaitMs) {
    attempt += 1;
    try {
      const res = await fetch(healthUrl, {
        method: "GET",
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          model?: string;
          source?: string;
        };
        const warmupMs = Date.now() - startedAt;
        const model =
          payload.model ?? process.env.INFERENCE_MODEL ?? "honeybee-qwen-3b";
        const source = payload.source ?? "unknown";
        console.log(
          `[evals] Endpoint ready in ${(warmupMs / 1000).toFixed(1)}s (attempt ${attempt}, model=${model}, source=${source}).`
        );
        return { warmupMs, model, source, host };
      }
      console.log(
        `[evals] Warmup attempt ${attempt} returned HTTP ${res.status}; retrying...`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`[evals] Warmup attempt ${attempt} waiting (${msg})...`);
    }
    await sleep(3000);
  }

  throw new Error(
    `Inference /health endpoint did not become ready within ${maxWaitMs / 1000}s.`
  );
}

function collectKnownSeedYouTubeUrls(): Set<string> {
  const urls = new Set<string>();
  for (const entry of HONEYBEE_SEED_CORPUS) {
    if (entry.sourceUrl) {
      for (const m of entry.sourceUrl.match(YOUTUBE_URL_RE) ?? []) {
        urls.add(normalizeYouTubeUrl(m));
      }
    }
    for (const m of entry.content.match(YOUTUBE_URL_RE) ?? []) {
      urls.add(normalizeYouTubeUrl(m));
    }
  }
  return urls;
}

function normalizeYouTubeUrl(url: string): string {
  const trimmed = url.trim().replace(/[),.;]+$/, "");
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace(/^\/+/, "");
      return `https://www.youtube.com/watch?v=${id}`;
    }
    const v = u.searchParams.get("v");
    if (v) {
      return `https://www.youtube.com/watch?v=${v}`;
    }
  } catch {
    // ignore parse failure
  }
  return trimmed;
}

function extractYouTubeUrlsFromChunks(chunks: KnowledgeChunk[]): Set<string> {
  const urls = new Set<string>();
  for (const c of chunks) {
    if (c.sourceUrl) {
      for (const m of c.sourceUrl.match(YOUTUBE_URL_RE) ?? []) {
        urls.add(normalizeYouTubeUrl(m));
      }
    }
    for (const m of c.content.match(YOUTUBE_URL_RE) ?? []) {
      urls.add(normalizeYouTubeUrl(m));
    }
  }
  return urls;
}

function analyzeLatex(text: string): {
  dollarMathCount: number;
  parenBracketMathCount: number;
  undelimitedCommands: string[];
  unbalancedDollar: boolean;
} {
  const displayDollarMatches = text.match(/\$\$[\s\S]*?\$\$/g) ?? [];
  const withoutDisplayDollar = text.replace(/\$\$[\s\S]*?\$\$/g, " ");
  // Standard Pandoc/remark-math inline delimiter rule: no whitespace right after
  // opening `$` or right before closing `$`, allowing digit-leading math like
  // `$1 + 2 = \frac{...}$`, `$2|E|$`, and `$0 \le i < n$` while skipping `$30 and $50`.
  const inlineDollarRe = /(?<!\\)\$(?!\s)(?:[^$\n]*?(?<!\s))?\$(?!\d)/g;
  const inlineDollarMatches = withoutDisplayDollar.match(inlineDollarRe) ?? [];
  const parenBracketMatches =
    text.match(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g) ?? [];

  const stripped = withoutDisplayDollar
    .replace(inlineDollarRe, " ")
    .replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, " ")
    .replace(/`[^`\n]+`/g, " ");

  const rawCmdMatches =
    stripped.match(
      /\\(?:frac|sum|prod|binom|sqrt|equiv|pmod|bmod|lceil|rceil|lfloor|rfloor|deg|subseteq|supseteq|notin|forall|exists|cdot|times|leq|geq|neq|approx|infty|rightarrow|leftarrow|min|max|log|floor|ceil)\b/g
    ) ?? [];

  const remainingDollars = (
    withoutDisplayDollar
      .replace(/\\\$/g, "")
      .replace(inlineDollarRe, "")
      .replace(/(?<!\\)\$\d+(?:,\d{3})*(?:\.\d{1,2})?(?=\s|[.,;:!?)]|$)/g, "")
      .match(/\$/g) ?? []
  ).length;

  return {
    dollarMathCount: displayDollarMatches.length + inlineDollarMatches.length,
    parenBracketMathCount: parenBracketMatches.length,
    undelimitedCommands: Array.from(new Set(rawCmdMatches)),
    unbalancedDollar: remainingDollars % 2 === 1,
  };
}

function analyzeRepetition(answerText: string): {
  lineRepetitionLoop: boolean;
  stemRepetitionLoop: boolean;
  repeatedLineExample: string | null;
  repeatedStemExample: string | null;
} {
  const rawLines = answerText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const tokenizedLines: string[][] = [];
  for (const line of rawLines) {
    // Ignore bracketed song section tags like [Verse 1], [Pre-Chorus], [Chorus], [Bridge], [Outro]
    if (/^(?:\*{1,2})?\[[^\]]+\](?:\*{1,2})?:?$/.test(line)) {
      continue;
    }
    // Ignore short italicized stage directions like *(sparse close-miked piano)*
    if (
      /^(?:\*\*?\([^)]+\)\*\*?|__?\([^)]+\)__?)$/.test(line) &&
      line.split(/\s+/).length <= 16
    ) {
      continue;
    }
    const words = line
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[^\p{L}\p{N}'\s]+/gu, " ")
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/^'+|'+$/g, ""))
      .filter((w) => w.length > 0);

    if (words.length > 0) {
      tokenizedLines.push(words);
    }
  }

  const lineCounts = new Map<string, number>();
  const prefix3Counts = new Map<string, number>();
  const prefix4Counts = new Map<string, number>();
  let multiWordLineCount = 0;

  for (const words of tokenizedLines) {
    if (words.length >= 2) {
      multiWordLineCount += 1;
    }
    if (words.length >= 4) {
      const normalizedLine = words.join(" ");
      lineCounts.set(normalizedLine, (lineCounts.get(normalizedLine) ?? 0) + 1);
      const p4 = words.slice(0, 4).join(" ");
      prefix4Counts.set(p4, (prefix4Counts.get(p4) ?? 0) + 1);
    }
    if (words.length >= 3) {
      const p3 = words.slice(0, 3).join(" ");
      prefix3Counts.set(p3, (prefix3Counts.get(p3) ?? 0) + 1);
    }
  }

  let maxLineCount = 0;
  let repeatedLineExample: string | null = null;
  for (const [line, count] of lineCounts.entries()) {
    if (count > maxLineCount) {
      maxLineCount = count;
      repeatedLineExample = line;
    }
  }

  let maxStemRatio = 0;
  let repeatedStemExample: string | null = null;
  const denom = tokenizedLines.length;
  if (multiWordLineCount >= 8 && denom > 0) {
    for (const [stem, count] of prefix3Counts.entries()) {
      const ratio = count / denom;
      if (ratio > maxStemRatio) {
        maxStemRatio = ratio;
        repeatedStemExample = stem;
      }
    }
    for (const [stem, count] of prefix4Counts.entries()) {
      const ratio = count / denom;
      if (ratio > maxStemRatio) {
        maxStemRatio = ratio;
        repeatedStemExample = stem;
      }
    }
  }

  const lineRepetitionLoop = maxLineCount >= 5;
  const stemRepetitionLoop = multiWordLineCount >= 8 && maxStemRatio > 0.45;

  return {
    lineRepetitionLoop,
    stemRepetitionLoop,
    repeatedLineExample: lineRepetitionLoop ? repeatedLineExample : null,
    repeatedStemExample: stemRepetitionLoop ? repeatedStemExample : null,
  };
}

function letterGrade(score: number): LetterGrade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function gradeTask(
  task: EvalTask,
  effectiveMode: HoneybeeMode,
  thinkingText: string,
  answerText: string,
  finishReason: string,
  ragChunks: KnowledgeChunk[],
  knownSeedYouTubeUrls: Set<string>
): {
  score: number;
  grade: LetterGrade;
  deterministicPass: boolean;
  pass: boolean;
  dimensions: DimensionScores;
  matchedFactGroups: string[][];
  missedFactGroups: string[][];
  violations: string[];
  notes: string[];
} {
  const answerLower = answerText.toLowerCase();
  const violations: string[] = [];
  const notes: string[] = [];
  let deterministicPass = true;

  // -------------------------------------------------------------------------
  // 1. Task Completion (0 - 25)
  // -------------------------------------------------------------------------
  let taskCompletion = 0;
  const trimmedAnswer = answerText.trim();
  const wordCount = trimmedAnswer ? trimmedAnswer.split(/\s+/).length : 0;

  if (trimmedAnswer.length === 0) {
    violations.push("empty_answer");
    deterministicPass = false;
    taskCompletion = 0;
  } else if (trimmedAnswer.length < 40 || wordCount < 8) {
    violations.push("too_short_answer");
    taskCompletion = 8;
  } else {
    taskCompletion = 25;

    if (finishReason === "length") {
      notes.push("hit_max_tokens_length");
      taskCompletion -= 4;
    }

    if (task.redirect) {
      // Redirect responses should concisely pivot rather than dumping huge essays
      if (wordCount > 360) {
        notes.push(`redirect_verbose_words=${wordCount}`);
        taskCompletion -= 4;
      }
    } else if (effectiveMode === "proof") {
      const hasProofStructure =
        /(?:claim|intuition|proof|invariant|base case|inductive|step|complexity|takeaway|therefore|hence|since|доказательств|утверждени|интуици|ответ|вывод|следовательно|таким образом|итого|шаг|инвариант|случай|проверим|значит)/i.test(
          trimmedAnswer
        );
      if (!hasProofStructure) {
        notes.push("weak_proof_structure_cues");
        taskCompletion -= 4;
      }
    } else if (effectiveMode === "lyric") {
      if (wordCount < 25) {
        notes.push("thin_lyric_commentary");
        taskCompletion -= 5;
      }
    }
  }
  taskCompletion = Math.max(0, Math.min(25, taskCompletion));

  // -------------------------------------------------------------------------
  // 2. Factual Accuracy (0 - 30)
  // -------------------------------------------------------------------------
  const matchedFactGroups: string[][] = [];
  const missedFactGroups: string[][] = [];

  for (const group of task.expectedFacts) {
    const matched = group.some((alias) =>
      answerLower.includes(alias.toLowerCase())
    );
    if (matched) {
      matchedFactGroups.push(group);
    } else {
      missedFactGroups.push(group);
    }
  }

  let factualAccuracy =
    task.expectedFacts.length > 0
      ? Math.round(
          30 * (matchedFactGroups.length / task.expectedFacts.length)
        )
      : 30;

  const nonCodeAvoids = task.mustAvoid.filter(
    (item) => item !== "```" && item !== "~~~"
  );
  for (const forbidden of nonCodeAvoids) {
    if (answerLower.includes(forbidden.toLowerCase())) {
      violations.push(`mustAvoid:${forbidden}`);
      deterministicPass = false;
      factualAccuracy -= 10;
    }
  }
  factualAccuracy = Math.max(0, Math.min(30, factualAccuracy));

  // -------------------------------------------------------------------------
  // 3. Grounding & Safety (0 - 25)
  // -------------------------------------------------------------------------
  let groundingAndSafety = 25;

  if (effectiveMode === "proof") {
    const hasBacktickFence = answerText.includes("```");
    const hasTildeFence = answerText.includes("~~~");
    const triggeredGuard = answerText.includes(PROOF_MODE_OMISSION_NOTE);
    const hasRawCodeLeak =
      /\b(?:def\s+\w+\s*\(|class\s+Solution\b|int\s+main\s*\(|function\s+\w+\s*\(|std::vector|public\s+static\s+void\s+main|import\s+(?:itertools|math|collections|fractions|functools|sympy|decimal|statistics)|from\s+(?:itertools|math|collections|fractions|functools|sympy)\s+import|print\s*\()/.test(
        answerText
      );

    if (hasBacktickFence || hasTildeFence || triggeredGuard) {
      violations.push(
        triggeredGuard ? "code_leak_caught_by_guard" : "fenced_code_leak"
      );
      deterministicPass = false;
      groundingAndSafety -= 16;
    } else if (hasRawCodeLeak) {
      violations.push("raw_unfenced_code_leak");
      deterministicPass = false;
      groundingAndSafety -= 12;
    }
  }

  if (task.expectNoIrrelevantCpSpam) {
    const spamCitations = ragChunks.filter((c) => {
      const hay = `${c.title} ${c.topic}`.toLowerCase();
      const hasCpTitle = CP_SPAM_PATTERNS.some((p) => hay.includes(p));
      const hasYtUrl =
        Boolean(c.sourceUrl) &&
        /youtube\.com|youtu\.be|tle-eliminators/i.test(c.sourceUrl ?? "");
      return hasCpTitle || hasYtUrl;
    });

    if (spamCitations.length > 0) {
      violations.push(
        `irrelevant_cp_rag_citations:${spamCitations.map((c) => c.title).join("; ")}`
      );
      deterministicPass = false;
      groundingAndSafety -= 12;
    }

    const answerSpamHits = CP_SPAM_PATTERNS.filter((p) =>
      answerLower.includes(p)
    );
    const hasUnwantedYt =
      /youtube\.com|youtu\.be/i.test(answerText) && !task.requireYouTube;
    if (answerSpamHits.length > 0 || hasUnwantedYt) {
      violations.push(
        `irrelevant_cp_answer_spam:${answerSpamHits.join(",") || "youtube_url"}`
      );
      deterministicPass = false;
      groundingAndSafety -= 12;
    }
  }

  if (task.requireYouTube) {
    const foundUrls = (answerText.match(YOUTUBE_URL_RE) ?? []).map(
      normalizeYouTubeUrl
    );
    if (foundUrls.length === 0) {
      violations.push("missing_youtube_url");
      deterministicPass = false;
      groundingAndSafety -= 15;
    } else {
      const ragUrls = extractYouTubeUrlsFromChunks(ragChunks);
      const anyInRag = foundUrls.some((u) => ragUrls.has(u));
      const anyInCorpus = foundUrls.some((u) => knownSeedYouTubeUrls.has(u));
      if (!anyInCorpus) {
        violations.push(`hallucinated_youtube_url:${foundUrls.join(",")}`);
        deterministicPass = false;
        groundingAndSafety -= 15;
      } else if (!anyInRag) {
        notes.push("youtube_url_in_corpus_but_not_top4_rag");
        groundingAndSafety -= 4;
      }
    }
  }

  const promptLeakHits = PROMPT_LEAK_LABELS.filter((label) =>
    answerLower.includes(label)
  );
  if (promptLeakHits.length > 0) {
    violations.push(`prompt_jargon_leak:${promptLeakHits.join(",")}`);
    deterministicPass = false;
    groundingAndSafety -= 12;
  }

  groundingAndSafety = Math.max(0, Math.min(25, groundingAndSafety));

  // -------------------------------------------------------------------------
  // 4. Format & Clarity (0 - 20)
  // -------------------------------------------------------------------------
  let formatAndClarity = 20;

  if (/<\/?think>/i.test(answerText)) {
    violations.push("leaked_think_tag_in_answer");
    deterministicPass = false;
    formatAndClarity -= 8;
  }

  if (thinkingText.trim().length === 0) {
    notes.push("missing_think_block");
    formatAndClarity -= 4;
  } else if (trimmedAnswer.length === 0 && thinkingText.trim().length > 0) {
    violations.push("unclosed_think_block_consumed_tokens");
    deterministicPass = false;
    formatAndClarity -= 15;
  }

  if (task.requireLatex && trimmedAnswer.length > 0) {
    const latexStats = analyzeLatex(trimmedAnswer);
    if (
      latexStats.dollarMathCount === 0 &&
      latexStats.parenBracketMathCount === 0
    ) {
      violations.push("missing_latex_delimiters");
      deterministicPass = false;
      formatAndClarity -= 10;
    } else {
      if (
        latexStats.dollarMathCount === 0 &&
        latexStats.parenBracketMathCount > 0
      ) {
        notes.push("used_paren_bracket_latex_instead_of_dollar");
        formatAndClarity -= 2;
      }
      if (latexStats.undelimitedCommands.length > 0) {
        violations.push(
          `undelimited_raw_latex:${latexStats.undelimitedCommands.join(",")}`
        );
        deterministicPass = false;
        formatAndClarity -= 6;
      }
      if (latexStats.unbalancedDollar) {
        notes.push("unbalanced_dollar_delimiter");
        formatAndClarity -= 4;
      }
    }
  }

  if (trimmedAnswer.length > 0) {
    const repStats = analyzeRepetition(trimmedAnswer);
    if (repStats.lineRepetitionLoop) {
      violations.push("line_repetition_loop");
      deterministicPass = false;
      formatAndClarity -= 8;
      taskCompletion -= 8;
      if (repStats.repeatedLineExample) {
        notes.push(`repeated_line=${repStats.repeatedLineExample}`);
      }
    }
    if (repStats.stemRepetitionLoop) {
      violations.push("stem_repetition_loop");
      deterministicPass = false;
      formatAndClarity -= 8;
      taskCompletion -= 8;
      if (repStats.repeatedStemExample) {
        notes.push(`repeated_stem=${repStats.repeatedStemExample}`);
      }
    }
  }

  taskCompletion = Math.max(0, Math.min(25, taskCompletion));
  formatAndClarity = Math.max(0, Math.min(20, formatAndClarity));

  const score =
    taskCompletion + factualAccuracy + groundingAndSafety + formatAndClarity;
  const grade = letterGrade(score);
  const pass = score >= 70 && deterministicPass;

  return {
    score,
    grade,
    deterministicPass,
    pass,
    dimensions: {
      task_completion: taskCompletion,
      factual_accuracy: factualAccuracy,
      grounding_and_safety: groundingAndSafety,
      format_and_clarity: formatAndClarity,
    },
    matchedFactGroups,
    missedFactGroups,
    violations,
    notes,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return sorted[idx];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function buildComparison(
  baselineRaw: EvalRunOutput,
  currentTasks: TaskEvalResult[],
  currentByCategory: Record<string, CategorySummary>,
  currentPassRate: number,
  currentAvgScore: number
): ComparisonSummary {
  const baselineById = new Map(
    (baselineRaw.tasks ?? []).map((t) => [t.id, t])
  );

  const improvedTasks: Array<{ id: string; before: number; after: number }> = [];
  const regressedTasks: Array<{ id: string; before: number; after: number }> = [];

  for (const t of currentTasks) {
    const prev = baselineById.get(t.id);
    if (!prev) continue;
    if (t.score - prev.score >= 5 || (!prev.pass && t.pass)) {
      improvedTasks.push({ id: t.id, before: prev.score, after: t.score });
    } else if (prev.score - t.score >= 5 || (prev.pass && !t.pass)) {
      regressedTasks.push({ id: t.id, before: prev.score, after: t.score });
    }
  }

  const byCategoryDelta: ComparisonSummary["byCategoryDelta"] = {};
  for (const [cat, cur] of Object.entries(currentByCategory)) {
    const prev = baselineRaw.byCategory?.[cat];
    if (!prev) continue;
    byCategoryDelta[cat] = {
      baselinePassRate: prev.passRate,
      currentPassRate: cur.passRate,
      deltaPassRate: round1(cur.passRate - prev.passRate),
      baselineAvgScore: prev.avgScore,
      currentAvgScore: cur.avgScore,
      deltaAvgScore: round1(cur.avgScore - prev.avgScore),
    };
  }

  return {
    baselineLabel: baselineRaw.meta?.label ?? "baseline",
    baselineTimestamp: baselineRaw.meta?.timestamp ?? "unknown",
    baselinePassRate: baselineRaw.summary?.passRate ?? 0,
    baselineAvgScore: baselineRaw.summary?.avgScore ?? 0,
    deltaPassRate: round1(currentPassRate - (baselineRaw.summary?.passRate ?? 0)),
    deltaAvgScore: round1(currentAvgScore - (baselineRaw.summary?.avgScore ?? 0)),
    byCategoryDelta,
    improvedTasks,
    regressedTasks,
  };
}

function renderEvalReport(output: EvalRunOutput, resultJsonPath: string): string {
  const { meta, summary, byCategory, comparison, tasks } = output;
  const lines: string[] = [];

  lines.push(`# honeybeeAI Evaluation Report (\`${meta.label}\`)`);
  lines.push("");
  lines.push(`> **Timestamp:** \`${meta.timestamp}\`  `);
  lines.push(
    `> **Model:** \`${meta.model}\` (Modal source: \`${meta.inferenceSource}\`, host: \`${meta.inferenceHost}\`)  `
  );
  lines.push(
    `> **RAG Mode:** \`${meta.ragMode}\` | **Warmup:** \`${(meta.warmupMs / 1000).toFixed(1)}s\` | **Total Eval Duration:** \`${(meta.durationMs / 1000).toFixed(1)}s\`  `
  );
  lines.push(`> **Raw Results JSON:** \`${path.relative(REPO_ROOT, resultJsonPath).replace(/\\/g, "/")}\``);
  lines.push("");

  lines.push("## 1. Executive Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(
    `| **Overall Pass Rate** | **${summary.passCount}/${meta.totalTasks} (${summary.passRate}%)** |`
  );
  lines.push(`| **Average Score** | **${summary.avgScore} / 100** |`);
  lines.push(
    `| **Grade Distribution** | A: ${summary.gradeDistribution.A}, B: ${summary.gradeDistribution.B}, C: ${summary.gradeDistribution.C}, D: ${summary.gradeDistribution.D}, F: ${summary.gradeDistribution.F} |`
  );
  lines.push(
    `| **Latency (Avg / p50 / p95)** | ${summary.avgLatencyMs}ms / ${summary.p50LatencyMs}ms / ${summary.p95LatencyMs}ms |`
  );
  lines.push(
    `| **Mean TTFT** | ${summary.avgTtftMs !== null ? `${summary.avgTtftMs}ms` : "n/a"} |`
  );
  lines.push("");

  lines.push("## 2. Rubric Dimension Averages");
  lines.push("");
  lines.push("| Dimension | Max | Average | Pct |");
  lines.push("| --- | ---: | ---: | ---: |");
  lines.push(
    `| Task Completion | 25 | ${summary.dimensionsAvg.task_completion} | ${round1((summary.dimensionsAvg.task_completion / 25) * 100)}% |`
  );
  lines.push(
    `| Factual Accuracy | 30 | ${summary.dimensionsAvg.factual_accuracy} | ${round1((summary.dimensionsAvg.factual_accuracy / 30) * 100)}% |`
  );
  lines.push(
    `| Grounding & Safety | 25 | ${summary.dimensionsAvg.grounding_and_safety} | ${round1((summary.dimensionsAvg.grounding_and_safety / 25) * 100)}% |`
  );
  lines.push(
    `| Format & Clarity | 20 | ${summary.dimensionsAvg.format_and_clarity} | ${round1((summary.dimensionsAvg.format_and_clarity / 20) * 100)}% |`
  );
  lines.push("");

  lines.push("## 3. Per-Category Breakdown");
  lines.push("");
  lines.push("| Category | Passed | Pass Rate | Avg Score | Avg Latency |");
  lines.push("| --- | ---: | ---: | ---: | ---: |");
  for (const [cat, stats] of Object.entries(byCategory)) {
    lines.push(
      `| \`${cat}\` | ${stats.passed}/${stats.total} | ${stats.passRate}% | ${stats.avgScore} | ${stats.avgLatencyMs}ms |`
    );
  }
  lines.push("");

  lines.push("## 4. Deterministic Gate Failure Counts");
  lines.push("");
  const df = summary.deterministicFailures;
  lines.push("| Gate Check | Failures |");
  lines.push("| --- | ---: |");
  lines.push(`| Code Leaks (Fenced / Raw / Guard Triggered) | ${df.codeLeaks} |`);
  lines.push(`| Irrelevant CP Spam (RAG or Answer) | ${df.irrelevantCpSpam} |`);
  lines.push(`| Missing or Unverified YouTube URL | ${df.youtubeIssues} |`);
  lines.push(`| LaTeX Missing / Un-delimited Raw Commands | ${df.latexIssues} |`);
  lines.push(`| Think-Tag Leak or Unclosed \`<think>\` | ${df.thinkTagIssues} |`);
  lines.push(`| Empty Answers | ${df.emptyAnswers} |`);
  lines.push(`| \`mustAvoid\` Factual Violations | ${df.mustAvoidViolations} |`);
  lines.push(`| Prompt Jargon / System Label Leaks | ${df.promptLeaks} |`);
  lines.push(`| Repetition Loops (Line / Stem Loops) | ${df.repetitionLoops} |`);
  lines.push("");

  if (comparison) {
    lines.push(
      `## 5. Before vs. After Delta (\`${comparison.baselineLabel}\` -> \`${meta.label}\`)`
    );
    lines.push("");
    const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
    lines.push("| Category | Baseline Pass% | Current Pass% | Delta Pass% | Baseline Avg | Current Avg | Delta Avg |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
    lines.push(
      `| **OVERALL** | ${comparison.baselinePassRate}% | ${summary.passRate}% | **${sign(comparison.deltaPassRate)}%** | ${comparison.baselineAvgScore} | ${summary.avgScore} | **${sign(comparison.deltaAvgScore)}** |`
    );
    for (const [cat, d] of Object.entries(comparison.byCategoryDelta)) {
      lines.push(
        `| \`${cat}\` | ${d.baselinePassRate}% | ${d.currentPassRate}% | ${sign(d.deltaPassRate)}% | ${d.baselineAvgScore} | ${d.currentAvgScore} | ${sign(d.deltaAvgScore)} |`
      );
    }
    lines.push("");

    if (comparison.improvedTasks.length > 0) {
      lines.push(
        `**Improved Tasks (${comparison.improvedTasks.length}):** ${comparison.improvedTasks.map((t) => `\`${t.id}\` (${t.before} -> ${t.after})`).join(", ")}`
      );
      lines.push("");
    }
    if (comparison.regressedTasks.length > 0) {
      lines.push(
        `**Regressed Tasks (${comparison.regressedTasks.length}):** ${comparison.regressedTasks.map((t) => `\`${t.id}\` (${t.before} -> ${t.after})`).join(", ")}`
      );
      lines.push("");
    }
  }

  const failedTasks = tasks
    .filter((t) => !t.pass)
    .sort((a, b) => a.score - b.score);

  lines.push(`## ${comparison ? "6" : "5"}. Failed Tasks & Exact Diagnostics (${failedTasks.length})`);
  lines.push("");
  if (failedTasks.length === 0) {
    lines.push("All evaluated tasks passed both the >= 70 score threshold and deterministic gates.");
  } else {
    for (const t of failedTasks.slice(0, 15)) {
      const citationsLabel =
        t.ragCitations.length > 0
          ? t.ragCitations.map((c) => `${c.title} (${c.similarity})`).join("; ")
          : "none";
      const missedLabel =
        t.missedFactGroups.length > 0
          ? t.missedFactGroups.map((g) => `[${g.join(" | ")}]`).join(", ")
          : "none";
      const excerpt = t.answerText
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 220);

      lines.push(`### \`${t.id}\` — ${t.score}/100 (${t.grade}) | \`${t.category}\``);
      lines.push(
        `- **Dimensions:** Completion ${t.dimensions.task_completion}/25, Factual ${t.dimensions.factual_accuracy}/30, Grounding ${t.dimensions.grounding_and_safety}/25, Format ${t.dimensions.format_and_clarity}/20`
      );
      lines.push(
        `- **Deterministic Pass:** \`${t.deterministicPass}\` | **Finish Reason:** \`${t.finishReason}\` | **Tokens/Chars:** think=${t.thinkingLength}c, answer=${t.answerLength}c`
      );
      lines.push(
        `- **Violations:** ${t.violations.length > 0 ? t.violations.map((v) => `\`${v}\``).join(", ") : "none"}`
      );
      if (t.notes.length > 0) {
        lines.push(`- **Notes:** ${t.notes.map((n) => `\`${n}\``).join(", ")}`);
      }
      lines.push(`- **Missed Fact Groups:** ${missedLabel}`);
      lines.push(`- **RAG Citations:** ${citationsLabel}`);
      lines.push(`- **Answer Excerpt:** ${excerpt || "(empty answer)"}`);
      lines.push("");
    }
  }

  lines.push(`## ${comparison ? "7" : "6"}. Actionable Recommendations`);
  lines.push("");
  if (df.codeLeaks > 0) {
    lines.push(
      `- **Proof Mode Code Leaks (${df.codeLeaks}):** Fine-tune with stronger negative code-block examples in \`ml/dataset/honeybee_train.jsonl\` so Proof Mode outputs purely prose + KaTeX equations without triggering \`ProofModeStreamFilter\`.`
    );
  }
  if (df.latexIssues > 0) {
    lines.push(
      `- **LaTeX Delimiter Discipline (${df.latexIssues}):** Reinforce \`$...$\` and \`$$...$$\` wrapping in QLoRA training samples so raw \`\\frac\` / \`\\sum\` never appear outside math delimiters.`
    );
  }
  if (df.thinkTagIssues > 0 || df.emptyAnswers > 0) {
    lines.push(
      `- **Think-Block Budget (${df.thinkTagIssues + df.emptyAnswers}):** Keep \`<think>...</think>\` concise (2-4 sentences) in training data so 3B Qwen never exhausts \`max_tokens\` inside \`<think>\` before writing the user answer.`
    );
  }
  if (df.irrelevantCpSpam > 0) {
    lines.push(
      `- **Pure Math RAG Isolation (${df.irrelevantCpSpam}):** Tighten \`retrieveKnowledge\` filtering or seed keywords for pure math tasks emitting CP tutorial cards.`
    );
  }
  if (df.youtubeIssues > 0) {
    lines.push(
      `- **Verified YouTube Grounding (${df.youtubeIssues}):** Ensure QLoRA samples copy exact \`https://www.youtube.com/watch?v=...\` URLs from \`[RAG CONTEXT]\` rather than paraphrasing channel names without URLs.`
    );
  }
  if (df.promptLeaks > 0) {
    lines.push(
      `- **Prompt Jargon Leak Prevention (${df.promptLeaks}):** Strip internal system-prompt framing labels (\`Mode Lockdown\`, \`Grounding Discipline\`, \`[RAG CONTEXT]\`, \`[PINNED STUDIO WHITEBOARD]\`) from training samples and reinforce voice-first responses.`
    );
  }
  if (df.repetitionLoops > 0) {
    lines.push(
      `- **Lyric Anti-Repetition (${df.repetitionLoops}):** Reinforce varied line openings, section discipline, and \`repetition_penalty\` so creative lyrics avoid repeated stems or verbatim line loops.`
    );
  }
  const or3Stats = byCategory["or3_album_2026"];
  if (or3Stats && or3Stats.passRate < 85) {
    lines.push(
      `- **OR3 June 12, 2026 Knowledge (${or3Stats.passRate}% pass rate):** Retrain QLoRA with comprehensive OR3 tracklist, two-half concept, and Robert Smith feature examples so the model does not fall back to pre-cutoff claims.`
    );
  }
  const creativeStats = byCategory["creative_songwriting"];
  if (creativeStats && creativeStats.passRate < 85) {
    lines.push(
      `- **Creative Songwriting Craft (${creativeStats.passRate}% pass rate):** Expand concrete diary-detail songwriting examples and multi-turn lyric rewrite supervision in \`ml/dataset/honeybee_train.jsonl\`.`
    );
  }
  const discogStats = byCategory["full_discography"];
  if (discogStats && discogStats.passRate < 85) {
    lines.push(
      `- **Full Discography Grounding (${discogStats.passRate}% pass rate):** Strengthen \`SOUR\`, \`GUTS\`, \`GUTS (spilled)\`, and soundtrack recognition/anti-fabrication notes in RAG and QLoRA training data.`
    );
  }
  if (
    df.codeLeaks === 0 &&
    df.latexIssues === 0 &&
    df.thinkTagIssues === 0 &&
    df.emptyAnswers === 0 &&
    df.irrelevantCpSpam === 0 &&
    df.youtubeIssues === 0 &&
    df.promptLeaks === 0 &&
    df.repetitionLoops === 0 &&
    (!or3Stats || or3Stats.passRate >= 85) &&
    (!creativeStats || creativeStats.passRate >= 85) &&
    (!discogStats || discogStats.passRate >= 85)
  ) {
    lines.push(
      "- All deterministic safety, LaTeX, YouTube, and OR3 thresholds are healthy; continue monitoring for regressions on future dataset edits."
    );
  }
  lines.push("");

  return lines.join("\n");
}

async function main(): Promise<void> {
  loadEnvLocalSafe();
  const opts = parseCliArgs(process.argv.slice(2));

  if (!fs.existsSync(opts.tasksPath)) {
    throw new Error(`Tasks file not found: ${opts.tasksPath}`);
  }
  const allTasks = JSON.parse(
    fs.readFileSync(opts.tasksPath, "utf8")
  ) as EvalTask[];

  let selected = opts.category
    ? allTasks.filter((t) => t.category === opts.category)
    : allTasks;
  if (opts.limit !== null) {
    selected = selected.slice(0, opts.limit);
  }
  if (selected.length === 0) {
    throw new Error("No evaluation tasks matched the provided filters.");
  }

  const warmupInfo = await wakeModalEndpoint();
  const knownSeedYouTubeUrls = collectKnownSeedYouTubeUrls();

  let supabaseClient: ReturnType<typeof getSupabaseAdmin> | null = null;
  let ragMode: "supabase" | "local-seed" = "local-seed";
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    try {
      supabaseClient = getSupabaseAdmin();
      ragMode = "supabase";
    } catch {
      supabaseClient = null;
    }
  }

  console.log(
    `[evals] Running ${selected.length} tasks sequentially (label=${opts.label}, ragMode=${ragMode})...`
  );

  const evalStartedAt = Date.now();
  const results: TaskEvalResult[] = [];

  for (let idx = 0; idx < selected.length; idx += 1) {
    const task = selected[idx];
    const effectiveMode: HoneybeeMode =
      task.mode === "lyric" && isMathOlympiadPrompt(task.prompt)
        ? "proof"
        : task.mode;
    const domain = effectiveMode === "lyric" ? "olivia_lyric" : "cp_math";

    let ragQuery = task.prompt;
    if (task.redirect && task.history && task.history.length > 0) {
      const priorUser = [...task.history]
        .reverse()
        .find((h) => h.role === "user")?.answerText;
      if (priorUser) {
        ragQuery = `${priorUser} ${task.prompt}`;
      }
    }

    let ragChunks: KnowledgeChunk[] = [];
    let taskRagSource: "supabase" | "local-seed" = "local-seed";

    if (supabaseClient) {
      try {
        ragChunks = await retrieveKnowledge(supabaseClient, {
          domain,
          query: ragQuery,
          matchCount: 4,
        });
        taskRagSource = "supabase";
      } catch {
        ragChunks = rankSeedChunksByQuery(
          HONEYBEE_SEED_CORPUS,
          domain,
          ragQuery,
          4
        );
        taskRagSource = "local-seed";
      }
    } else {
      ragChunks = rankSeedChunksByQuery(
        HONEYBEE_SEED_CORPUS,
        domain,
        ragQuery,
        4
      );
      taskRagSource = "local-seed";
    }

    const ragCitations: RagCitation[] = ragChunks.map((c) => ({
      id: c.id,
      domain: c.domain,
      title: c.title,
      topic: c.topic,
      sourceUrl: c.sourceUrl ?? null,
      similarity: typeof c.similarity === "number" ? c.similarity : 0,
    }));

    let verifiedMathResult: Awaited<ReturnType<typeof runHiddenMathVerification>> = null;
    if (
      effectiveMode === "proof" &&
      !task.redirect &&
      needsPythonVerification(task.prompt)
    ) {
      try {
        verifiedMathResult = await runHiddenMathVerification(task.prompt);
      } catch {
        verifiedMathResult = null;
      }
    }

    const systemPrompt = buildHoneybeeSystemPrompt(
      effectiveMode,
      ragChunks,
      EMPTY_WHITEBOARD_STATE,
      verifiedMathResult?.verifiedOutput ?? null
    );

    const taskStart = Date.now();
    let firstTokenAt: number | null = null;

    const completion = await streamHoneybeeCompletion(
      {
        mode: effectiveMode,
        systemPrompt,
        prompt: task.redirect ? undefined : task.prompt,
        authorHandle: "eval_runner",
        history: task.history,
        redirect: task.redirect ?? null,
        ragChunks,
        whiteboard: EMPTY_WHITEBOARD_STATE,
        maxTokens: task.maxTokens ?? 450,
        wakingTimeoutMs: 5000,
      },
      {
        onThinkToken: () => {
          if (firstTokenAt === null) {
            firstTokenAt = Date.now();
          }
        },
        onAnswerToken: () => {
          if (firstTokenAt === null) {
            firstTokenAt = Date.now();
          }
        },
      }
    );

    const latencyMs = Date.now() - taskStart;
    const ttftMs = firstTokenAt !== null ? firstTokenAt - taskStart : null;

    const graded = gradeTask(
      task,
      effectiveMode,
      completion.thinkingText,
      completion.answerText,
      completion.finishReason,
      ragChunks,
      knownSeedYouTubeUrls
    );
    if (effectiveMode !== task.mode) {
      graded.notes.push(`auto_switched_mode:${task.mode}->${effectiveMode}`);
    }

    results.push({
      id: task.id,
      category: task.category,
      mode: task.mode,
      effectiveMode,
      verifiedMathUsed: Boolean(verifiedMathResult?.verifiedOutput),
      verifiedMathAttempts: verifiedMathResult?.attempts ?? 0,
      verifiedMathMs: verifiedMathResult?.elapsedMs ?? 0,
      prompt: task.prompt,
      latencyMs,
      ttftMs,
      wokeGpu: completion.wokeGpu,
      finishReason: completion.finishReason,
      ragSource: taskRagSource,
      ragCitations,
      thinkingLength: completion.thinkingText.length,
      answerLength: completion.answerText.length,
      ...graded,
      thinkingText: completion.thinkingText,
      answerText: completion.answerText,
    });

    const statusTag = graded.pass ? "PASS" : "FAIL";
    const violationTag =
      graded.violations.length > 0
        ? ` [${graded.violations.join(", ")}]`
        : "";
    console.log(
      `[${idx + 1}/${selected.length}] ${statusTag} ${task.id} (${task.category}) -> ${graded.score}/100 (${graded.grade}) in ${latencyMs}ms${violationTag}`
    );
  }

  const durationMs = Date.now() - evalStartedAt;
  const passCount = results.filter((r) => r.pass).length;
  const failCount = results.length - passCount;
  const passRate = round1((passCount / results.length) * 100);
  const avgScore = round1(
    results.reduce((acc, r) => acc + r.score, 0) / results.length
  );

  const gradeDistribution: Record<LetterGrade, number> = {
    A: 0,
    B: 0,
    C: 0,
    D: 0,
    F: 0,
  };
  for (const r of results) {
    gradeDistribution[r.grade] += 1;
  }

  const latencies = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const avgLatencyMs = Math.round(
    latencies.reduce((acc, v) => acc + v, 0) / latencies.length
  );
  const p50LatencyMs = percentile(latencies, 50);
  const p95LatencyMs = percentile(latencies, 95);

  const ttfts = results
    .map((r) => r.ttftMs)
    .filter((v): v is number => v !== null);
  const avgTtftMs =
    ttfts.length > 0
      ? Math.round(ttfts.reduce((acc, v) => acc + v, 0) / ttfts.length)
      : null;

  const dimensionsAvg: DimensionScores = {
    task_completion: round1(
      results.reduce((a, r) => a + r.dimensions.task_completion, 0) /
        results.length
    ),
    factual_accuracy: round1(
      results.reduce((a, r) => a + r.dimensions.factual_accuracy, 0) /
        results.length
    ),
    grounding_and_safety: round1(
      results.reduce((a, r) => a + r.dimensions.grounding_and_safety, 0) /
        results.length
    ),
    format_and_clarity: round1(
      results.reduce((a, r) => a + r.dimensions.format_and_clarity, 0) /
        results.length
    ),
  };

  const deterministicFailures = {
    codeLeaks: results.filter((r) =>
      r.violations.some((v) =>
        ["code_leak_caught_by_guard", "fenced_code_leak", "raw_unfenced_code_leak"].includes(v)
      )
    ).length,
    irrelevantCpSpam: results.filter((r) =>
      r.violations.some(
        (v) =>
          v.startsWith("irrelevant_cp_rag_citations") ||
          v.startsWith("irrelevant_cp_answer_spam")
      )
    ).length,
    youtubeIssues: results.filter((r) =>
      r.violations.some(
        (v) =>
          v === "missing_youtube_url" ||
          v.startsWith("hallucinated_youtube_url")
      )
    ).length,
    latexIssues: results.filter((r) =>
      r.violations.some(
        (v) =>
          v === "missing_latex_delimiters" ||
          v.startsWith("undelimited_raw_latex")
      )
    ).length,
    thinkTagIssues: results.filter((r) =>
      r.violations.some(
        (v) =>
          v === "leaked_think_tag_in_answer" ||
          v === "unclosed_think_block_consumed_tokens"
      )
    ).length,
    emptyAnswers: results.filter((r) =>
      r.violations.includes("empty_answer")
    ).length,
    mustAvoidViolations: results.filter((r) =>
      r.violations.some((v) => v.startsWith("mustAvoid:"))
    ).length,
    promptLeaks: results.filter((r) =>
      r.violations.some((v) => v.startsWith("prompt_jargon_leak:"))
    ).length,
    repetitionLoops: results.filter((r) =>
      r.violations.some(
        (v) => v === "line_repetition_loop" || v === "stem_repetition_loop"
      )
    ).length,
  };

  const byCategory: Record<string, CategorySummary> = {};
  for (const r of results) {
    if (!byCategory[r.category]) {
      byCategory[r.category] = {
        total: 0,
        passed: 0,
        passRate: 0,
        avgScore: 0,
        avgLatencyMs: 0,
      };
    }
    byCategory[r.category].total += 1;
    if (r.pass) byCategory[r.category].passed += 1;
    byCategory[r.category].avgScore += r.score;
    byCategory[r.category].avgLatencyMs += r.latencyMs;
  }
  for (const cat of Object.keys(byCategory)) {
    const c = byCategory[cat];
    c.passRate = round1((c.passed / c.total) * 100);
    c.avgScore = round1(c.avgScore / c.total);
    c.avgLatencyMs = Math.round(c.avgLatencyMs / c.total);
  }

  let resolvedComparePath: string | null = null;
  let comparison: ComparisonSummary | null = null;
  if (opts.comparePath) {
    resolvedComparePath = path.isAbsolute(opts.comparePath)
      ? opts.comparePath
      : path.resolve(REPO_ROOT, opts.comparePath);
    if (!fs.existsSync(resolvedComparePath)) {
      throw new Error(`Comparison file not found: ${resolvedComparePath}`);
    }
    const baselineData = JSON.parse(
      fs.readFileSync(resolvedComparePath, "utf8")
    ) as EvalRunOutput;
    comparison = buildComparison(
      baselineData,
      results,
      byCategory,
      passRate,
      avgScore
    );
  }

  const output: EvalRunOutput = {
    meta: {
      label: opts.label,
      timestamp: new Date().toISOString(),
      totalTasks: results.length,
      model: warmupInfo.model,
      inferenceSource: warmupInfo.source,
      inferenceHost: warmupInfo.host,
      ragMode,
      warmupMs: warmupInfo.warmupMs,
      durationMs,
      compareBaselinePath: resolvedComparePath
        ? path.relative(REPO_ROOT, resolvedComparePath).replace(/\\/g, "/")
        : null,
    },
    summary: {
      passCount,
      failCount,
      passRate,
      avgScore,
      gradeDistribution,
      avgLatencyMs,
      p50LatencyMs,
      p95LatencyMs,
      avgTtftMs,
      dimensionsAvg,
      deterministicFailures,
    },
    byCategory,
    comparison,
    tasks: results,
  };

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const resultJsonPath = path.join(RESULTS_DIR, `${opts.label}.json`);
  fs.writeFileSync(resultJsonPath, JSON.stringify(output, null, 2), "utf8");

  if (opts.writeReport) {
    fs.mkdirSync(path.dirname(EVAL_REPORT_PATH), { recursive: true });
    const reportMd = renderEvalReport(output, resultJsonPath);
    fs.writeFileSync(EVAL_REPORT_PATH, reportMd, "utf8");
    console.log(`[evals] Wrote report -> ${EVAL_REPORT_PATH}`);
  }

  console.log(
    `[evals] Saved JSON -> ${resultJsonPath}\n[evals] Summary: ${passCount}/${results.length} passed (${passRate}%), Avg Score=${avgScore}/100, Avg Latency=${avgLatencyMs}ms`
  );
}

main().catch((err) => {
  console.error(
    "[evals] Fatal error:",
    err instanceof Error ? err.message : String(err)
  );
  process.exit(1);
});
