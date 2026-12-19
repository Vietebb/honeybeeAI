import { GoogleGenAI } from "@google/genai";
import type { ChatCompletionMessage } from "./types";

const DEFAULT_MODEL = "honeybee-qwen-7b";
const GEMINI_MATH_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
] as const;
const GEMINI_MATH_TIMEOUT_MS = 15_000;
const MAX_MATH_CODE_BYTES = 10 * 1024;
const MIN_TIMEOUT_SEC = 0.2;
const MAX_TIMEOUT_SEC = 5.0;
const DEFAULT_EXEC_TIMEOUT_SEC = 4.0;
const DEFAULT_LLM_TIMEOUT_MS = 30_000;
const MAX_REPAIR_ERROR_CHARS = 1200;

export interface MathExecResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  error: string | null;
  elapsedMs: number;
}

export interface HiddenMathResult {
  verifiedOutput: string;
  elapsedMs: number;
  attempts: number;
}

export interface HiddenMathOptions {
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  timeoutSec?: number;
  signal?: AbortSignal;
}

const MUSIC_EXCLUSION_RE =
  /(?:olivia|rodrigo|оливи|родриго|\bsour\b|\bguts\b|\bspilled\b|honeybee|cigarette\s+smoke|drivers\s+license|vampire|good\s+4\s+u|deja\s+vu|traitor|making\s+the\s+bed|dan\s+nigro|robert\s+smith|\blyrics?\b|\bsongs?\b|\btracks?\b|\balbums?\b|\bchorus\b|\bbridge\b|\bverse\b|\bchords?\b|\bmelod(?:y|ies)\b|песн|альбом|лирик|текст\s+песн|куплет|припев|бридж|аккорд|мелоди|трек|музык)/i;

const STRONG_MATH_OVERRIDE_RE =
  /(?:combinatorics|pigeonhole|diophantine|polynomial|inequalit(?:y|ies)|permutation|combination|induction|invariant|monovariant|modulo|remainder|divisibility|integer\s+solutions?|prove\s+(?:that|why)|\d+-digit|комбинатор|дирихле|диофант|диафант|многочлен|неравенств|перестанов|сочетани|размещени|индукци|инвариант|остат(?:ок|ки|ке)|делимост|целых\s+числ|докажи(?:те)?|двузнач|тр[её]хзнач|четыр[её]хзнач|пятизнач|шестизнач)/i;

const ENGLISH_MATH_OLYMPIAD_RE =
  /\b(?:combinatorics|olympiad|pigeonhole|invariant|parity|monovariant|diophantine|polynomial|inequalit(?:y|ies)|probability|divisible|divisibility|remainder|modulo|mod|gcd|lcm|prime|primes|factorial|binomial|permutation|permutations|combination|combinations|arrangements?|bijection|double\s+counting|induction|contradiction|extremal|handshaking|am-gm|cauchy-schwarz|fermat|euler|totient|quadratic|sequence|recurrence|generating\s+function|graph\s+theory|chromatic|bipartite|planar|spanning\s+tree|winning\s+strategy|nim|integer\s+solutions?|natural\s+numbers?|prove\s+that|prove\s+why|show\s+that|find\s+all|how\s+many\s+(?:ways|numbers|integers|digits|subsets|permutations|combinations|pairs|triples|sequences|strings|divisors|solutions|paths|colorings|tilings|\d+-digit)|\d+-digit\s+numbers?|sum\s+of\s+(?:all\s+|the\s+|first\s+)?(?:digits|divisors|roots|squares|cubes|odd|even|consecutive|natural|\d+-digit)|math(?:ematics|ematical)?\s+proof|two\s+pointers|sliding\s+window|binary\s+search|dynamic\s+programming|prefix\s+sum|segment\s+tree|fenwick|dijkstra|knapsack|coin\s+change|codeforces|leetcode|big-?o|complexity)\b|\\(?:sum|binom|frac|forall|exists|equiv|prod|choose)\b/i;

// Note: JS \b does not match Cyrillic word boundaries; match stems/phrases directly.
const RUSSIAN_MATH_OLYMPIAD_RE =
  /(?:комбинатор|олимпиад|принцип\s+дирихле|дирихле|инвариант|полуинвариант|ч[её]тност|раскраск|граф[ауоые]?(?:$|[^а-яё])|игр[аыуе]\s+с\s+числ|выигрышн\w*\s+стратег|делимост|делитс|остат(?:ок|ки|ка|ков|ке)|диофант|диафант|в\s+целых\s+числ|натуральн\w*\s+числ|целых\s+числ|прост(?:ое|ых|ым|ые)\s+числ|неравенств|многочлен|последовательн|вероятност|факториал|перестанов|сочетани|размещени|бином|индукци|докаж(?:и|ите|ать)|сколькими\s+способами|сколько\s+(?:существует|различных|двузнач|тр[её]хзнач|четыр[её]хзнач|пятизнач|шестизнач|чисел|натуральных|способов|подмножеств|перестановок|сочетаний|размещений|вариантов|делител|корн|решени|пар|троек|слов|путей|цифр|нулей)|(?:дву|тр[её]х|четыр[её]х|пяти|шести)значн\w*\s+чис|сумм[ауеы]\s+(?:всех|цифр|чисел|ряда|последовательност|первых|квадрат|кубов|неч[её]т|ч[её]т|делител)|найди(?:те)?\s+(?:все|наибольш|наименьш|сумм|количеств|остат|числ|значени|вероятн|корн|число)|вычисли(?:те)?|реши(?:те)?\s+(?:в\s+целых|уравнени|систем)|цифр[аыуе]?(?:$|[^а-яё])|математическ|теорем[аыуе]|лемм[аыуе])/i;

const ENGLISH_COMPUTATION_RE =
  /\b(?:how\s+many|count|sum\s+of|digits?|remainder|find\s+the\s+(?:number|value|sum|count|minimum|maximum|probability|remainder|largest|smallest|answer)|find\s+all|compute|calculate|evaluate|probability|divisible|integer\s+solutions?|permutations?|combinations?|arrangements?|\d+-digit|modulo|mod|largest|smallest|minimum\s+value|maximum\s+value|exact\s+value|last\s+digit|trailing\s+zeros?|how\s+much)\b/i;

const RUSSIAN_COMPUTATION_RE =
  /(?:сколько|сколькими|количеств|сумм|цифр|остат|делит|делим|найдит|найди|вычисл|вероятн|перестанов|сочетани|размещени|комбинатор|в\s+целых\s+числ|(?:дву|тр[её]х|четыр[её]х|пяти|шести)знач|наибольш|наименьш|числ[аоуе]|чисел|число\s+способов|вариантов|делител)/i;

const PYTHON_EXEC_SYSTEM_PROMPT = [
  "You are a silent olympiad math computation engine.",
  "Write ONLY a single short Python script inside ```python ... ``` that computes the exact answer(s) using brute force, DP, or symbolic math.",
  "Allowed imports ONLY: math, itertools, collections, fractions, functools, sympy, decimal, statistics.",
  "STRICT RULES:",
  "- Output ONLY one ```python ... ``` block and ZERO prose before or after it.",
  "- Print ONLY concise labeled lines (example: a) 10\\nb) 120\\nc) 54).",
  "- Never use open, eval, exec, compile, input, os, sys, class, with, yield, async, getattr, or wildcard imports (`from x import *`).",
  "- Keep brute force fast so it finishes in under 2 seconds.",
  "OLYMPIAD PITFALLS TO AVOID:",
  "- Inclusive bounds: \"from A to B\" / \"от A до B\" means `range(A, B + 1)`.",
  "- Digit multiplicity: use `collections.Counter(s).values()` (\"exactly k identical digits\" -> `k in Counter(s).values()`).",
  "- Variable digit lengths: handle lengths safely (`all(s[i] < s[i+1] for i in range(len(s)-1))`), never hardcode `s[2]`.",
].join("\n");

const NON_PYTHON_FENCE_LANGS = new Set([
  "json",
  "javascript",
  "js",
  "typescript",
  "ts",
  "tsx",
  "jsx",
  "cpp",
  "c++",
  "c",
  "java",
  "go",
  "rust",
  "sql",
  "bash",
  "sh",
  "shell",
  "powershell",
  "yaml",
  "yml",
  "xml",
  "html",
  "css",
  "markdown",
  "md",
  "latex",
  "tex",
  "text",
  "txt",
]);

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function buildV1Endpoint(baseUrl: string, suffix: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  const cleanSuffix = suffix.startsWith("/") ? suffix : `/${suffix}`;
  if (cleanBase.endsWith("/v1")) {
    return `${cleanBase}${cleanSuffix}`;
  }
  return `${cleanBase}/v1${cleanSuffix}`;
}

function buildLinkedAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort("timeout");
  }, timeoutMs);

  const onExternalAbort = (): void => {
    controller.abort(externalSignal?.reason ?? "aborted");
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason ?? "aborted");
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

/**
 * Detects Russian or English math / olympiad / CP proof prompts while excluding
 * Olivia Rodrigo music, lyric, and songwriting questions.
 */
export function isMathOlympiadPrompt(prompt: string): boolean {
  const clean = prompt.trim();
  if (!clean) {
    return false;
  }

  if (MUSIC_EXCLUSION_RE.test(clean) && !STRONG_MATH_OVERRIDE_RE.test(clean)) {
    return false;
  }

  return (
    ENGLISH_MATH_OLYMPIAD_RE.test(clean) ||
    RUSSIAN_MATH_OLYMPIAD_RE.test(clean)
  );
}

/**
 * Detects concrete counting, enumeration, digit, remainder, divisibility,
 * probability, Diophantine, or exact-value problems suitable for silent verification.
 */
export function needsPythonVerification(prompt: string): boolean {
  const clean = prompt.trim();
  if (!clean || !isMathOlympiadPrompt(clean)) {
    return false;
  }

  return (
    ENGLISH_COMPUTATION_RE.test(clean) ||
    RUSSIAN_COMPUTATION_RE.test(clean)
  );
}

function extractFenceFromText(text: string): string | null {
  const pyMatch = /```(?:python|py)[ \t]*\r?\n([\s\S]*?)```/i.exec(text);
  let candidate: string | null = pyMatch?.[1] ?? null;

  if (candidate === null) {
    const genericRegex = /```([a-z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)```/gi;
    let match: RegExpExecArray | null;
    while ((match = genericRegex.exec(text)) !== null) {
      const lang = (match[1] ?? "").trim().toLowerCase();
      if (lang && NON_PYTHON_FENCE_LANGS.has(lang)) {
        continue;
      }
      candidate = match[2] ?? null;
      break;
    }
  }

  if (candidate === null) {
    return null;
  }

  const trimmed = candidate.trim();
  if (!trimmed) {
    return null;
  }
  if (getUtf8ByteLength(trimmed) > MAX_MATH_CODE_BYTES) {
    return null;
  }
  return trimmed;
}

/**
 * Extracts a single fenced Python snippet from a model response.
 * Strips `<think>...</think>` blocks first and falls back to the raw text
 * only when no valid fenced block exists outside thinking tags.
 * Returns null if no valid Python/generic fenced block exists, if it is empty,
 * or if it exceeds the 10KB execution cap.
 */
export function extractPythonCode(raw: string): string | null {
  if (!raw || typeof raw !== "string") {
    return null;
  }

  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const outsideThink = extractFenceFromText(stripped);
  if (outsideThink !== null) {
    return outsideThink;
  }

  return extractFenceFromText(raw);
}

function getLocalGeminiApiKeys(): string[] {
  const candidates = [
    process.env.GEMINI_API_KEY1,
    process.env.GEMINI_API_KEY2,
    process.env.GEMINI_API_KEY,
  ];
  const seen = new Set<string>();
  const keys: string[] = [];

  for (const raw of candidates) {
    const trimmed = (raw ?? "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }

  return keys;
}

function extractGeminiInteractionText(interaction: unknown): string | null {
  if (!interaction || typeof interaction !== "object") {
    return null;
  }

  const record = interaction as Record<string, unknown>;

  if (typeof record.output_text === "string" && record.output_text.trim()) {
    return record.output_text.trim();
  }

  if (Array.isArray(record.steps)) {
    const parts: string[] = [];
    for (const step of record.steps) {
      if (!step || typeof step !== "object") {
        continue;
      }
      const stepRec = step as Record<string, unknown>;
      if (stepRec.type === "model_output" && Array.isArray(stepRec.content)) {
        for (const item of stepRec.content) {
          if (
            item &&
            typeof item === "object" &&
            (item as Record<string, unknown>).type === "text" &&
            typeof (item as Record<string, unknown>).text === "string"
          ) {
            parts.push((item as Record<string, unknown>).text as string);
          }
        }
      }
    }
    const joined = parts.join("").trim();
    if (joined) {
      return joined;
    }
  }

  if (Array.isArray(record.outputs)) {
    const parts: string[] = [];
    for (const out of record.outputs) {
      if (
        out &&
        typeof out === "object" &&
        typeof (out as Record<string, unknown>).text === "string"
      ) {
        parts.push((out as Record<string, unknown>).text as string);
      }
    }
    const joined = parts.join("").trim();
    if (joined) {
      return joined;
    }
  }

  if (typeof record.text === "string" && record.text.trim()) {
    return record.text.trim();
  }

  return null;
}

function buildGeminiPromptText(messages: ChatCompletionMessage[]): string {
  return messages
    .map((m) =>
      m.role === "assistant" ? `Previous attempt:\n${m.content}` : m.content
    )
    .join("\n\n");
}

async function awaitWithAbortSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal
): Promise<T> {
  if (signal.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new Error(String(signal.reason ?? "aborted"));
  }

  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error(String(signal.reason ?? "aborted"))
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([promise, abortPromise]);
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

async function callGeminiForPythonScript(params: {
  messages: ChatCompletionMessage[];
  signal?: AbortSignal;
}): Promise<string | null> {
  const apiKeys = getLocalGeminiApiKeys();
  if (apiKeys.length === 0 || params.signal?.aborted) {
    return null;
  }

  const promptText = buildGeminiPromptText(params.messages);

  for (const model of GEMINI_MATH_MODELS) {
    for (const apiKey of apiKeys) {
      if (params.signal?.aborted) {
        return null;
      }

      const { signal, cleanup } = buildLinkedAbortSignal(
        GEMINI_MATH_TIMEOUT_MS,
        params.signal
      );

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { timeout: GEMINI_MATH_TIMEOUT_MS },
        });
        const interaction = await awaitWithAbortSignal(
          ai.interactions.create({
            model,
            input: promptText,
            store: false,
          }),
          signal
        );

        const rawText = extractGeminiInteractionText(interaction);
        if (rawText) {
          return rawText;
        }
      } catch {
        if (params.signal?.aborted) {
          return null;
        }
        // Fail over to next API key or fallback model.
      } finally {
        cleanup();
      }
    }
  }

  return null;
}

/**
 * Executes AST-allowlisted Python inside the Modal sandbox endpoint (`POST /v1/math/execute`).
 */
export async function executeModalPython(
  code: string,
  timeoutSec = DEFAULT_EXEC_TIMEOUT_SEC,
  opts: {
    fetchImpl?: typeof fetch;
    baseUrl?: string;
    apiKey?: string;
    signal?: AbortSignal;
  } = {}
): Promise<MathExecResult> {
  const startedAt = Date.now();
  const rawBaseUrl = (opts.baseUrl ?? process.env.INFERENCE_BASE_URL ?? "").trim();
  const apiKey = (opts.apiKey ?? process.env.INFERENCE_API_KEY ?? "").trim();
  const fetchImpl = opts.fetchImpl ?? fetch;

  if (!rawBaseUrl) {
    return {
      ok: false,
      stdout: "",
      stderr: "",
      error: "INFERENCE_BASE_URL is not configured",
      elapsedMs: 0,
    };
  }

  const trimmedCode = code.trim();
  if (!trimmedCode || getUtf8ByteLength(trimmedCode) > MAX_MATH_CODE_BYTES) {
    return {
      ok: false,
      stdout: "",
      stderr: "",
      error: "Invalid or oversized Python payload",
      elapsedMs: 0,
    };
  }

  const clampedTimeout = Math.min(
    Math.max(Number.isFinite(timeoutSec) ? timeoutSec : DEFAULT_EXEC_TIMEOUT_SEC, MIN_TIMEOUT_SEC),
    MAX_TIMEOUT_SEC
  );
  const endpoint = buildV1Endpoint(rawBaseUrl, "/math/execute");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const { signal, cleanup } = buildLinkedAbortSignal(
    Math.max(15_000, Math.ceil(clampedTimeout * 1000) + 12_000),
    opts.signal
  );

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        code: trimmedCode,
        timeout_sec: clampedTimeout,
      }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return {
        ok: false,
        stdout: "",
        stderr: "",
        error: `Math sandbox HTTP ${response.status}: ${text.slice(0, 240) || response.statusText}`,
        elapsedMs: Date.now() - startedAt,
      };
    }

    const payload = (await response.json()) as {
      ok?: unknown;
      stdout?: unknown;
      stderr?: unknown;
      error?: unknown;
      elapsed_ms?: unknown;
    };

    const elapsedMs =
      typeof payload.elapsed_ms === "number" && Number.isFinite(payload.elapsed_ms)
        ? payload.elapsed_ms
        : Date.now() - startedAt;

    return {
      ok: Boolean(payload.ok),
      stdout: typeof payload.stdout === "string" ? payload.stdout : "",
      stderr: typeof payload.stderr === "string" ? payload.stderr : "",
      error: typeof payload.error === "string" ? payload.error : null,
      elapsedMs,
    };
  } catch (err) {
    return {
      ok: false,
      stdout: "",
      stderr: "",
      error: err instanceof Error ? err.message : String(err),
      elapsedMs: Date.now() - startedAt,
    };
  } finally {
    cleanup();
  }
}

async function callModelForPythonScript(params: {
  chatUrl: string;
  apiKey: string;
  model: string;
  messages: ChatCompletionMessage[];
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}): Promise<string | null> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const { signal, cleanup } = buildLinkedAbortSignal(
    DEFAULT_LLM_TIMEOUT_MS,
    params.signal
  );

  try {
    const response = await params.fetchImpl(params.chatUrl, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        stream: false,
        temperature: 0.1,
        max_tokens: 650,
      }),
    });

    if (!response.ok) {
      return null;
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    return typeof content === "string" && content.trim().length > 0
      ? content
      : null;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

/**
 * Silently asks Gemini (primary when configured without an injected fetchImpl)
 * or honeybee-qwen-7b (fallback) to write a short computation script, runs it
 * inside the sandboxed Modal endpoint, performs 1 self-repair retry on
 * failure/empty stdout, and returns ONLY the verified stdout output (never code).
 */
export async function runHiddenMathVerification(
  prompt: string,
  opts: HiddenMathOptions = {}
): Promise<HiddenMathResult | null> {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt || opts.signal?.aborted) {
    return null;
  }

  const rawBaseUrl = (opts.baseUrl ?? process.env.INFERENCE_BASE_URL ?? "").trim();
  if (!rawBaseUrl) {
    return null;
  }

  const apiKey = (opts.apiKey ?? process.env.INFERENCE_API_KEY ?? "").trim();
  const model = (opts.model ?? process.env.INFERENCE_MODEL ?? "").trim() || DEFAULT_MODEL;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutSec = opts.timeoutSec ?? DEFAULT_EXEC_TIMEOUT_SEC;
  const chatUrl = buildV1Endpoint(rawBaseUrl, "/chat/completions");
  const useGeminiPrimary = !opts.fetchImpl && getLocalGeminiApiKeys().length > 0;

  const startedAt = Date.now();
  const messages: ChatCompletionMessage[] = [
    { role: "system", content: PYTHON_EXEC_SYSTEM_PROMPT },
    {
      role: "user",
      content: `Problem:\n${cleanPrompt}\n\nOutput ONLY the Python script inside \`\`\`python ... \`\`\` printing concise labeled exact answers.`,
    },
  ];

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (opts.signal?.aborted) {
      return null;
    }

    let rawResponse: string | null = null;
    let code: string | null = null;

    if (useGeminiPrimary) {
      const geminiResponse = await callGeminiForPythonScript({
        messages,
        signal: opts.signal,
      });
      if (opts.signal?.aborted) {
        return null;
      }
      if (geminiResponse) {
        const geminiCode = extractPythonCode(geminiResponse);
        if (geminiCode) {
          rawResponse = geminiResponse;
          code = geminiCode;
        }
      }
    }

    if (!code) {
      const modalResponse = await callModelForPythonScript({
        chatUrl,
        apiKey,
        model,
        messages,
        fetchImpl,
        signal: opts.signal,
      });
      if (!modalResponse) {
        return null;
      }
      rawResponse = modalResponse;
      code = extractPythonCode(modalResponse);
    }

    if (!code) {
      if (attempt === 1) {
        messages.push({ role: "assistant", content: rawResponse ?? "" });
        messages.push({
          role: "user",
          content:
            "Error: No valid fenced ```python ... ``` code block was found (or it exceeded 10KB). Return ONLY a single valid Python script inside ```python ... ```.",
        });
        continue;
      }
      return null;
    }

    const execResult = await executeModalPython(code, timeoutSec, {
      fetchImpl,
      baseUrl: rawBaseUrl,
      apiKey,
      signal: opts.signal,
    });

    const cleanStdout = execResult.stdout.trim();
    if (execResult.ok && cleanStdout.length > 0) {
      return {
        verifiedOutput: cleanStdout,
        elapsedMs: Date.now() - startedAt,
        attempts: attempt,
      };
    }

    if (attempt === 1) {
      const errorDetail = (
        execResult.error ||
        execResult.stderr ||
        "Script exited cleanly but printed empty stdout."
      )
        .slice(0, MAX_REPAIR_ERROR_CHARS)
        .trim();

      messages.push({
        role: "assistant",
        content: rawResponse ?? `\`\`\`python\n${code}\n\`\`\``,
      });
      messages.push({
        role: "user",
        content: `Execution failed with error:\n${errorDetail}\n\nFix the script and output ONLY the corrected \`\`\`python ... \`\`\` block using only allowed modules (math, itertools, collections, fractions, functools, sympy, decimal, statistics).`,
      });
      continue;
    }
  }

  return null;
}
