import { buildHoneybeeSystemPrompt, buildRoomMessages, EMPTY_WHITEBOARD_STATE } from "./prompts";
import type {
  ChatCompletionMessage,
  CompletionResult,
  InferenceHealthResult,
  StreamCallbacks,
  StreamTurnInput,
} from "./types";

export const PROOF_MODE_OMISSION_NOTE =
  "[Proof Mode Guard: Code block omitted — focusing strictly on mathematical structure and invariants.]";

const OPEN_THINK_TAG = "<think>";
const CLOSE_THINK_TAG = "</think>";
const DEFAULT_MODEL = "honeybee-qwen-7b";
const DEFAULT_WAKING_MS = 2500;

export class InferenceConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InferenceConfigError";
  }
}

export class InferenceRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "InferenceRequestError";
    this.status = status;
  }
}

export interface ThinkStreamEvent {
  type: "think" | "answer";
  delta: string;
}

export interface ThinkStreamHandlers {
  onThink?: (delta: string) => void;
  onAnswer?: (delta: string) => void;
}

function findTrailingPrefixLength(text: string, targetTag: string): number {
  const maxCheck = Math.min(text.length, targetTag.length - 1);
  for (let len = maxCheck; len >= 1; len -= 1) {
    if (text.endsWith(targetTag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

/**
 * Chunk-safe state machine that splits `<think>...</think>` reasoning from
 * final answer tokens across arbitrary SSE chunk boundaries.
 */
export class ThinkStreamParser {
  private phase: "initial" | "thinking" | "answer" = "initial";
  private buffer = "";
  private trimmedLeadingAnswerWhitespace = false;
  private readonly handlers: ThinkStreamHandlers;

  constructor(handlers: ThinkStreamHandlers = {}) {
    this.handlers = handlers;
  }

  private emit(
    events: ThinkStreamEvent[],
    type: "think" | "answer",
    delta: string
  ): void {
    if (!delta) {
      return;
    }
    events.push({ type, delta });
    if (type === "think") {
      this.handlers.onThink?.(delta);
    } else {
      this.handlers.onAnswer?.(delta);
    }
  }

  push(chunk: string): ThinkStreamEvent[] {
    const events: ThinkStreamEvent[] = [];
    if (!chunk) {
      return events;
    }
    this.buffer += chunk;

    while (this.buffer.length > 0) {
      if (this.phase === "initial") {
        const trimmedStart = this.buffer.replace(/^\s+/, "");
        if (trimmedStart.length === 0) {
          if (this.buffer.length > 32) {
            this.phase = "answer";
            this.trimmedLeadingAnswerWhitespace = true;
            this.emit(events, "answer", this.buffer);
            this.buffer = "";
          }
          break;
        }

        if (trimmedStart.startsWith(OPEN_THINK_TAG)) {
          this.buffer = trimmedStart.slice(OPEN_THINK_TAG.length);
          this.phase = "thinking";
          continue;
        }

        if (OPEN_THINK_TAG.startsWith(trimmedStart)) {
          break;
        }

        this.phase = "answer";
        this.trimmedLeadingAnswerWhitespace = true;
        this.emit(events, "answer", this.buffer);
        this.buffer = "";
        break;
      }

      if (this.phase === "thinking") {
        const closeIdx = this.buffer.indexOf(CLOSE_THINK_TAG);
        if (closeIdx !== -1) {
          if (closeIdx > 0) {
            this.emit(events, "think", this.buffer.slice(0, closeIdx));
          }
          this.buffer = this.buffer.slice(closeIdx + CLOSE_THINK_TAG.length);
          this.phase = "answer";
          this.trimmedLeadingAnswerWhitespace = false;
          continue;
        }

        const holdLen = findTrailingPrefixLength(this.buffer, CLOSE_THINK_TAG);
        const safeLen = this.buffer.length - holdLen;
        if (safeLen > 0) {
          this.emit(events, "think", this.buffer.slice(0, safeLen));
          this.buffer = this.buffer.slice(safeLen);
        }
        break;
      }

      if (!this.trimmedLeadingAnswerWhitespace) {
        this.buffer = this.buffer.replace(/^\s+/, "");
        if (this.buffer.length === 0) {
          break;
        }
        this.trimmedLeadingAnswerWhitespace = true;
      }

      this.emit(events, "answer", this.buffer);
      this.buffer = "";
      break;
    }

    return events;
  }

  flush(): ThinkStreamEvent[] {
    const events: ThinkStreamEvent[] = [];
    if (!this.buffer) {
      return events;
    }

    if (this.phase === "thinking") {
      this.emit(events, "think", this.buffer);
    } else if (this.phase === "answer") {
      const text = this.trimmedLeadingAnswerWhitespace
        ? this.buffer
        : this.buffer.replace(/^\s+/, "");
      this.emit(events, "answer", text);
    } else {
      const trimmedStart = this.buffer.replace(/^\s+/, "");
      if (trimmedStart.length > 0) {
        this.emit(events, "answer", this.buffer);
      }
    }

    this.buffer = "";
    return events;
  }
}

/**
 * Streaming Proof Mode fence filter so fenced code blocks never leak token-by-token
 * before final sanitization runs.
 */
export class ProofModeStreamFilter {
  private buffer = "";
  private inFence = false;
  private fenceChar: "`" | "~" = "`";
  private fenceLen = 3;

  private findFenceStart(
    text: string
  ): { index: number; char: "`" | "~"; len: number } | null {
    const match = /(`{3,}|~{3,})/.exec(text);
    if (!match || match.index === undefined) {
      return null;
    }
    const token = match[1];
    return {
      index: match.index,
      char: token[0] === "~" ? "~" : "`",
      len: token.length,
    };
  }

  private trailingPotentialFenceHold(text: string): number {
    let count = 0;
    const last = text[text.length - 1];
    if (last !== "`" && last !== "~") {
      return 0;
    }
    for (let i = text.length - 1; i >= 0; i -= 1) {
      if (text[i] === last) {
        count += 1;
      } else {
        break;
      }
    }
    return count;
  }

  push(chunk: string): string {
    if (!chunk) {
      return "";
    }
    this.buffer += chunk;
    let out = "";

    while (this.buffer.length > 0) {
      if (!this.inFence) {
        const start = this.findFenceStart(this.buffer);
        if (start) {
          out += this.buffer.slice(0, start.index);
          this.inFence = true;
          this.fenceChar = start.char;
          this.fenceLen = start.len;
          out += `\n\n${PROOF_MODE_OMISSION_NOTE}\n\n`;
          this.buffer = this.buffer.slice(start.index + start.len);
          continue;
        }

        const hold = this.trailingPotentialFenceHold(this.buffer);
        const safeLen = this.buffer.length - hold;
        if (safeLen > 0) {
          out += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
        }
        break;
      }

      const closeRegex = new RegExp(
        `${this.fenceChar}{${this.fenceLen},}[ \\t]*(?:\\r?\\n)?`
      );
      const closeMatch = closeRegex.exec(this.buffer);
      if (closeMatch && closeMatch.index !== undefined) {
        this.inFence = false;
        this.buffer = this.buffer.slice(
          closeMatch.index + closeMatch[0].length
        );
        continue;
      }

      const keepLen = Math.min(this.buffer.length, this.fenceLen);
      this.buffer = this.buffer.slice(this.buffer.length - keepLen);
      break;
    }

    return out;
  }

  flush(): string {
    if (this.inFence) {
      this.buffer = "";
      return "";
    }
    const remaining = this.buffer;
    this.buffer = "";
    return remaining;
  }
}

/**
 * Strips any closed or unclosed fenced code blocks from Proof Mode output,
 * preserving inline math/Big-O backticks (`O(n log n)`).
 */
export function sanitizeProofModeText(text: string): string {
  if (!text) {
    return "";
  }

  let cleaned = text.replace(/(`{3,})[\s\S]*?\1/g, `\n\n${PROOF_MODE_OMISSION_NOTE}\n\n`);
  cleaned = cleaned.replace(/(~{3,})[\s\S]*?\1/g, `\n\n${PROOF_MODE_OMISSION_NOTE}\n\n`);
  cleaned = cleaned.replace(/(`{3,}|~{3,})[\s\S]*$/g, `\n\n${PROOF_MODE_OMISSION_NOTE}\n\n`);

  const escapedNote = PROOF_MODE_OMISSION_NOTE.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
  cleaned = cleaned.replace(
    new RegExp(`(${escapedNote})(?:\\s*${escapedNote})+`, "g"),
    "$1"
  );

  return cleaned.replace(/\n{3,}/g, "\n\n").trim();
}

interface InferenceConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  provider: string;
}

function resolveProvider(rawBaseUrl: string): string {
  if (!rawBaseUrl) {
    return "unconfigured";
  }
  const override = (process.env.INFERENCE_PROVIDER ?? "").trim();
  if (override) {
    return override;
  }
  try {
    const parsed = new URL(rawBaseUrl);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("modal.run")) {
      return "modal";
    }
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      parsed.port === "11434"
    ) {
      return "ollama";
    }
    if (host.includes("openai.com")) {
      return "openai";
    }
    return "openai-compatible";
  } catch {
    return "openai-compatible";
  }
}

function getInferenceConfig(): InferenceConfig {
  const rawBaseUrl = (process.env.INFERENCE_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const model = (process.env.INFERENCE_MODEL ?? "").trim() || DEFAULT_MODEL;
  const apiKey = (process.env.INFERENCE_API_KEY ?? "").trim();
  return {
    baseUrl: rawBaseUrl,
    model,
    apiKey,
    provider: resolveProvider(rawBaseUrl),
  };
}

function buildV1Endpoint(baseUrl: string, suffix: string): string {
  const cleanSuffix = suffix.startsWith("/") ? suffix : `/${suffix}`;
  if (baseUrl.endsWith("/v1")) {
    return `${baseUrl}${cleanSuffix}`;
  }
  return `${baseUrl}/v1${cleanSuffix}`;
}

function buildRootHealthEndpoint(baseUrl: string): string {
  const root = baseUrl.endsWith("/v1") ? baseUrl.slice(0, -3) : baseUrl;
  return `${root}/health`;
}

function buildMessagesFromInput(input: StreamTurnInput): ChatCompletionMessage[] {
  if (input.messages && input.messages.length > 0) {
    const hasSystem = input.messages[0]?.role === "system";
    if (hasSystem || !input.systemPrompt) {
      return input.messages;
    }
    return [{ role: "system", content: input.systemPrompt }, ...input.messages];
  }

  const systemPrompt =
    input.systemPrompt ??
    buildHoneybeeSystemPrompt(
      input.mode,
      input.ragChunks ?? [],
      input.whiteboard ?? EMPTY_WHITEBOARD_STATE
    );

  return buildRoomMessages({
    systemPrompt,
    history: input.history,
    prompt: input.prompt,
    authorHandle: input.authorHandle,
    redirect: input.redirect,
  });
}

function isAbortLikeError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  if (err instanceof Error && err.name === "AbortError") {
    return true;
  }
  return false;
}

export async function streamHoneybeeCompletion(
  input: StreamTurnInput,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<CompletionResult> {
  const config = getInferenceConfig();

  if (signal?.aborted) {
    return {
      thinkingText: "",
      answerText: "",
      aborted: true,
      wokeGpu: false,
      model: config.model,
      finishReason: "abort",
    };
  }

  if (!config.baseUrl) {
    const err = new InferenceConfigError(
      "INFERENCE_BASE_URL is not configured. Point it to your Modal /v1 endpoint or local Ollama /v1."
    );
    await callbacks.onError?.(err);
    throw err;
  }

  const messages = buildMessagesFromInput(input);
  const chatUrl = buildV1Endpoint(config.baseUrl, "/chat/completions");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const wakingTimeoutMs = input.wakingTimeoutMs ?? DEFAULT_WAKING_MS;
  let wokeGpu = false;
  let receivedFirstToken = false;
  let wakingTimer: ReturnType<typeof setTimeout> | null = null;

  const clearWakingTimer = (): void => {
    if (wakingTimer !== null) {
      clearTimeout(wakingTimer);
      wakingTimer = null;
    }
  };

  if (wakingTimeoutMs > 0) {
    wakingTimer = setTimeout(() => {
      if (!receivedFirstToken && !signal?.aborted) {
        wokeGpu = true;
        void Promise.resolve(callbacks.onWaking?.()).catch(() => {});
      }
    }, wakingTimeoutMs);
  }

  let thinkingText = "";
  let rawAnswerText = "";
  let finishReason: CompletionResult["finishReason"] = "stop";
  let responseModel = config.model;

  const parser = new ThinkStreamParser();
  const proofFilter =
    input.mode === "proof" ? new ProofModeStreamFilter() : null;

  const emitParserEvents = async (
    events: ThinkStreamEvent[]
  ): Promise<void> => {
    for (const ev of events) {
      if (!receivedFirstToken) {
        receivedFirstToken = true;
        clearWakingTimer();
      }
      if (ev.type === "think") {
        thinkingText += ev.delta;
        await callbacks.onThinkToken?.(ev.delta);
      } else {
        rawAnswerText += ev.delta;
        const outwardDelta = proofFilter
          ? proofFilter.push(ev.delta)
          : ev.delta;
        if (outwardDelta) {
          await callbacks.onAnswerToken?.(outwardDelta);
        }
      }
    }
  };

  const flushParsers = async (): Promise<void> => {
    const tailEvents = parser.flush();
    await emitParserEvents(tailEvents);
    if (proofFilter) {
      const tailProof = proofFilter.flush();
      if (tailProof) {
        await callbacks.onAnswerToken?.(tailProof);
      }
    }
  };

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const onSignalAbort = (): void => {
    clearWakingTimer();
    if (reader) {
      void reader.cancel("aborted").catch(() => {});
    }
  };

  if (signal) {
    signal.addEventListener("abort", onSignalAbort, { once: true });
  }

  try {
    const response = await fetch(chatUrl, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: config.model,
        messages,
        stream: true,
        temperature:
          input.temperature ?? (input.mode === "proof" ? 0.3 : 0.85),
        top_p: input.topP ?? (input.mode === "proof" ? 0.85 : 0.92),
        repetition_penalty:
          input.repetitionPenalty ?? (input.mode === "proof" ? 1.05 : 1.15),
        max_tokens: input.maxTokens ?? (input.mode === "proof" ? 1200 : 1400),
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new InferenceRequestError(
        `Inference server responded ${response.status}: ${bodyText.slice(0, 240) || response.statusText}`,
        response.status
      );
    }

    if (!response.body) {
      const json = (await response.json()) as {
        model?: string;
        choices?: Array<{
          message?: { content?: string; reasoning_content?: string };
          finish_reason?: string;
        }>;
      };
      responseModel = json.model ?? config.model;
      const choice = json.choices?.[0];
      if (choice?.message?.reasoning_content) {
        receivedFirstToken = true;
        clearWakingTimer();
        thinkingText += choice.message.reasoning_content;
        await callbacks.onThinkToken?.(choice.message.reasoning_content);
      }
      if (choice?.message?.content) {
        await emitParserEvents(parser.push(choice.message.content));
      }
      await flushParsers();
      const answerText =
        input.mode === "proof"
          ? sanitizeProofModeText(rawAnswerText)
          : rawAnswerText.trim();
      const result: CompletionResult = {
        thinkingText: thinkingText.trim(),
        answerText,
        aborted: false,
        wokeGpu,
        model: responseModel,
        finishReason:
          choice?.finish_reason === "length" ? "length" : "stop",
      };
      await callbacks.onComplete?.(result);
      return result;
    }

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    let lineBuffer = "";
    let streamDone = false;

    while (!streamDone) {
      if (signal?.aborted) {
        finishReason = "abort";
        break;
      }

      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(":")) {
          continue;
        }
        if (!line.startsWith("data:")) {
          continue;
        }
        const payloadStr = line.slice(5).trim();
        if (payloadStr === "[DONE]") {
          streamDone = true;
          break;
        }

        let payload: {
          model?: string;
          choices?: Array<{
            delta?: { content?: string; reasoning_content?: string };
            finish_reason?: string | null;
          }>;
        };
        try {
          payload = JSON.parse(payloadStr);
        } catch {
          continue;
        }

        if (payload.model) {
          responseModel = payload.model;
        }
        const choice = payload.choices?.[0];
        if (!choice) {
          continue;
        }

        if (choice.finish_reason === "length") {
          finishReason = "length";
        }

        const reasoningDelta = choice.delta?.reasoning_content;
        if (reasoningDelta) {
          if (!receivedFirstToken) {
            receivedFirstToken = true;
            clearWakingTimer();
          }
          thinkingText += reasoningDelta;
          await callbacks.onThinkToken?.(reasoningDelta);
        }

        const contentDelta = choice.delta?.content;
        if (contentDelta) {
          await emitParserEvents(parser.push(contentDelta));
        }
      }
    }

    const remainingDecoded = decoder.decode();
    if (remainingDecoded && !signal?.aborted) {
      lineBuffer += remainingDecoded;
      const tailLine = lineBuffer.trim();
      if (tailLine.startsWith("data:")) {
        const tailPayload = tailLine.slice(5).trim();
        if (tailPayload && tailPayload !== "[DONE]") {
          try {
            const parsed = JSON.parse(tailPayload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const contentDelta = parsed.choices?.[0]?.delta?.content;
            if (contentDelta) {
              await emitParserEvents(parser.push(contentDelta));
            }
          } catch {
            // Ignore malformed trailing SSE fragment
          }
        }
      }
    }

    await flushParsers();

    const aborted = Boolean(signal?.aborted);
    if (aborted) {
      finishReason = "abort";
    }

    const answerText =
      input.mode === "proof"
        ? sanitizeProofModeText(rawAnswerText)
        : rawAnswerText.trim();

    const result: CompletionResult = {
      thinkingText: thinkingText.trim(),
      answerText,
      aborted,
      wokeGpu,
      model: responseModel,
      finishReason,
    };

    if (!aborted) {
      await callbacks.onComplete?.(result);
    }

    return result;
  } catch (err) {
    if (isAbortLikeError(err, signal)) {
      await flushParsers();
      const answerText =
        input.mode === "proof"
          ? sanitizeProofModeText(rawAnswerText)
          : rawAnswerText.trim();
      return {
        thinkingText: thinkingText.trim(),
        answerText,
        aborted: true,
        wokeGpu,
        model: responseModel,
        finishReason: "abort",
      };
    }

    const errorObj = err instanceof Error ? err : new Error(String(err));
    await callbacks.onError?.(errorObj);
    throw errorObj;
  } finally {
    clearWakingTimer();
    if (signal) {
      signal.removeEventListener("abort", onSignalAbort);
    }
    if (reader) {
      try {
        reader.releaseLock();
      } catch {
        // Reader may already be released or cancelled
      }
    }
  }
}

export async function checkInferenceHealth(): Promise<InferenceHealthResult> {
  const config = getInferenceConfig();
  if (!config.baseUrl) {
    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      error: "INFERENCE_BASE_URL is not configured",
    };
  }

  const headers: Record<string, string> = {};
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const startedAt = Date.now();
  const modelsUrl = buildV1Endpoint(config.baseUrl, "/models");

  try {
    const res = await fetch(modelsUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      return {
        ok: true,
        provider: config.provider,
        model: config.model,
        error: null,
        baseUrl: config.baseUrl,
        latencyMs: Date.now() - startedAt,
      };
    }

    if (res.status === 404) {
      const healthRes = await fetch(buildRootHealthEndpoint(config.baseUrl), {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (healthRes.ok) {
        return {
          ok: true,
          provider: config.provider,
          model: config.model,
          error: null,
          baseUrl: config.baseUrl,
          latencyMs: Date.now() - startedAt,
        };
      }
    }

    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      error: `Inference health probe returned HTTP ${res.status}`,
      baseUrl: config.baseUrl,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      error: err instanceof Error ? err.message : String(err),
      baseUrl: config.baseUrl,
      latencyMs: Date.now() - startedAt,
    };
  }
}