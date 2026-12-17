import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkInferenceHealth,
  InferenceConfigError,
  InferenceRequestError,
  PROOF_MODE_OMISSION_NOTE,
  ProofModeStreamFilter,
  sanitizeProofModeText,
  streamHoneybeeCompletion,
  ThinkStreamParser,
} from "@/lib/ai/client";
import {
  buildHoneybeeSystemPrompt,
  buildRedirectUserInstruction,
  buildRoomMessages,
  EMPTY_WHITEBOARD_STATE,
} from "@/lib/ai/prompts";
import { ensureKnowledgeSeeded, rankSeedChunksByQuery, retrieveKnowledge } from "@/lib/rag/retriever";
import { HONEYBEE_SEED_CORPUS } from "@/lib/rag/seed-corpus";

function createSseStream(chunks: string[], delayMs = 0): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        if (delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe("ThinkStreamParser", () => {
  it("splits <think> and </think> accurately across arbitrary chunk boundaries", () => {
    let thinking = "";
    let answer = "";
    const parser = new ThinkStreamParser({
      onThink: (d) => {
        thinking += d;
      },
      onAnswer: (d) => {
        answer += d;
      },
    });

    const parts = [
      "  \n<t",
      "hink>",
      "Step 1: compare a < b ",
      "and </t",
      "h",
      "ink>\n\n",
      "The invariant holds.",
    ];
    for (const part of parts) {
      parser.push(part);
    }
    parser.flush();

    expect(thinking).toBe("Step 1: compare a < b and ");
    expect(answer).toBe("The invariant holds.");
  });

  it("streams directly to answer when no <think> tag is emitted", () => {
    let thinking = "";
    let answer = "";
    const parser = new ThinkStreamParser({
      onThink: (d) => {
        thinking += d;
      },
      onAnswer: (d) => {
        answer += d;
      },
    });

    parser.push("Direct response ");
    parser.push("without tags.");
    parser.flush();

    expect(thinking).toBe("");
    expect(answer).toBe("Direct response without tags.");
  });

  it("preserves partial <think> content on early stream abort flush", () => {
    let thinking = "";
    let answer = "";
    const parser = new ThinkStreamParser({
      onThink: (d) => {
        thinking += d;
      },
      onAnswer: (d) => {
        answer += d;
      },
    });

    parser.push("<think>Checking monotonic</t");
    parser.flush();

    expect(thinking).toBe("Checking monotonic</t");
    expect(answer).toBe("");
  });
});

describe("Proof Mode Zero-Code Guard", () => {
  it("strips closed, tilde, and unclosed fenced code blocks while keeping inline Big-O backticks", () => {
    const raw = [
      "Maintain `l <= r` in `O(n)` time.",
      "```python",
      "def two_sum(a, t):",
      "    return [0, 1]",
      "```",
      "Also avoid tilde blocks:",
      "~~~cpp",
      "int main() { return 0; }",
      "~~~",
      "And truncated fences:",
      "```ts",
      "const leaked = true;",
    ].join("\n");

    const cleaned = sanitizeProofModeText(raw);
    expect(cleaned).not.toContain("```");
    expect(cleaned).not.toContain("~~~");
    expect(cleaned).not.toContain("def two_sum");
    expect(cleaned).not.toContain("int main");
    expect(cleaned).not.toContain("const leaked");
    expect(cleaned).toContain("`l <= r`");
    expect(cleaned).toContain("`O(n)`");
    expect(cleaned).toContain(PROOF_MODE_OMISSION_NOTE);
  });

  it("blocks split-chunk code fences live via ProofModeStreamFilter", () => {
    const filter = new ProofModeStreamFilter();
    const chunks = [
      "Proof sketch: `O(n log n)`.\n``",
      "`python\nfor x in arr:\n  pass\n``",
      "`\nTherefore invariant holds.",
    ];

    let out = "";
    for (const c of chunks) {
      out += filter.push(c);
    }
    out += filter.flush();

    expect(out).not.toContain("```");
    expect(out).not.toContain("for x in arr");
    expect(out).toContain("`O(n log n)`");
    expect(out).toContain("Therefore invariant holds.");
    expect(out).toContain(PROOF_MODE_OMISSION_NOTE);

    const inlineFilter = new ProofModeStreamFilter();
    let inlineOut = "";
    for (const piece of ["Step 1 ``", "`cpp\nint x=0;\n``", "` Done `O(1)`."]) {
      inlineOut += inlineFilter.push(piece);
    }
    inlineOut += inlineFilter.flush();
    expect(inlineOut).not.toContain("```");
    expect(inlineOut).not.toContain("int x=0");
    expect(inlineOut).toContain("Done `O(1)`.");
  });
});

describe("Prompts & Redirect Builder", () => {
  it("builds Lyric Mode and Proof Mode system prompts with whiteboard and RAG context", () => {
    const cpChunk = HONEYBEE_SEED_CORPUS.find((c) => c.domain === "cp_math")!;
    const proofPrompt = buildHoneybeeSystemPrompt(
      "proof",
      [
        {
          id: "chunk-1",
          domain: cpChunk.domain,
          title: cpChunk.title,
          topic: cpChunk.topic,
          content: cpChunk.content,
          sourceUrl: cpChunk.sourceUrl,
          metadata: cpChunk.metadata,
          similarity: 0.91,
        },
      ],
      {
        topic: "Two Pointers",
        invariants: ["l <= i* < j* <= r"],
        lyricMotifs: [],
        rollingSummary: "Checked sorted array elimination.",
        citations: [],
      }
    );

    expect(proofPrompt).toContain("ABSOLUTE ZERO-CODE RULE");
    expect(proofPrompt).toContain("$...$");
    expect(proofPrompt).toContain("$$...$$");
    expect(proofPrompt).toContain("inline in Markdown ([Title](url))");
    expect(proofPrompt).toContain("l <= i* < j* <= r");
    expect(proofPrompt).toContain(cpChunk.sourceUrl!);

    const lyricPrompt = buildHoneybeeSystemPrompt("lyric", [], EMPTY_WHITEBOARD_STATE);
    expect(lyricPrompt).toContain("LYRIC MODE");
    expect(lyricPrompt).toContain("SOUR (2021)");
    expect(lyricPrompt).toContain("GUTS (2023)");
    expect(lyricPrompt).toContain("you seem pretty sad for a girl so in love");
    expect(lyricPrompt).toContain("NEVER fabricate");
  });

  it("formats redirect instructions and strips <think> blocks from rolling history", () => {
    const steer = buildRedirectUserInstruction("Simpler intuition", "@sam");
    expect(steer).toContain("@sam");
    expect(steer).not.toContain("@@sam");
    expect(steer).toContain("Simpler intuition");
    expect(steer).toContain("Acknowledge the redirect in one brief clause and NEVER stop there");

    const msgs = buildRoomMessages({
      systemPrompt: "sys",
      history: [
        { role: "user", authorHandle: "maya", answerText: "Explain DP" },
        { role: "assistant", authorHandle: "honeybeeAI", answerText: "<think>private</think>DP uses DAG states." },
      ],
      prompt: "Keep going",
      authorHandle: "sam",
      redirect: { steer: "Beginner YouTube video", byHandle: "sam" },
    });

    expect(msgs[0]).toEqual({ role: "system", content: "sys" });
    expect(msgs[2]?.role).toBe("assistant");
    expect(msgs[2]?.content).toBe("DP uses DAG states.");
    expect(msgs[3]?.role).toBe("user");
    expect(msgs[3]?.content).toContain("Beginner YouTube video");
  });
});

describe("streamHoneybeeCompletion & checkInferenceHealth", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("throws InferenceConfigError when INFERENCE_BASE_URL is missing", async () => {
    delete process.env.INFERENCE_BASE_URL;
    const onError = vi.fn();

    await expect(
      streamHoneybeeCompletion(
        { mode: "lyric", prompt: "Tell me about SOUR" },
        { onError }
      )
    ).rejects.toThrow(InferenceConfigError);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("streams OpenAI SSE chunks, splits <think>, and strips Proof Mode fences", async () => {
    process.env.INFERENCE_BASE_URL = "https://honeybee.modal.run/v1";
    process.env.INFERENCE_MODEL = "honeybee-qwen-3b";
    process.env.INFERENCE_API_KEY = "test-secret";

    const sseLines = [
      'data: {"model":"honeybee-qwen-3b","choices":[{"delta":{"content":"<thi"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"nk>Check invariant</th"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"ink>\\nUse `O(n)` two pointers.\\n```python\\ncode()\\n```"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
      "data: [DONE]\n\n",
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(createSseStream(sseLines), {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      )
    );

    let streamedThink = "";
    let streamedAnswer = "";
    const onWaking = vi.fn();

    const result = await streamHoneybeeCompletion(
      {
        mode: "proof",
        prompt: "Explain Two Sum II",
        wakingTimeoutMs: 2500,
      },
      {
        onWaking,
        onThinkToken: (d) => {
          streamedThink += d;
        },
        onAnswerToken: (d) => {
          streamedAnswer += d;
        },
      }
    );

    expect(onWaking).not.toHaveBeenCalled();
    expect(streamedThink).toBe("Check invariant");
    expect(streamedAnswer).not.toContain("```");
    expect(streamedAnswer).not.toContain("code()");
    expect(result.thinkingText).toBe("Check invariant");
    expect(result.answerText).toContain("`O(n)`");
    expect(result.answerText).not.toContain("```");
    expect(result.aborted).toBe(false);
    expect(result.wokeGpu).toBe(false);
  });

  it("fires onWaking once when cold-start latency exceeds wakingTimeoutMs", async () => {
    process.env.INFERENCE_BASE_URL = "https://honeybee.modal.run/v1";
    const sseLines = [
      'data: {"choices":[{"delta":{"content":"<think>Booted</think>Ready!"}}]}\n\n',
      "data: [DONE]\n\n",
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(createSseStream(sseLines, 45), {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      )
    );

    const onWaking = vi.fn();
    const result = await streamHoneybeeCompletion(
      { mode: "lyric", prompt: "Hey", wakingTimeoutMs: 15 },
      { onWaking }
    );

    expect(onWaking).toHaveBeenCalledTimes(1);
    expect(result.wokeGpu).toBe(true);
    expect(result.answerText).toBe("Ready!");
  });

  it("aborts cleanly mid-stream via AbortSignal and preserves partial trace", async () => {
    process.env.INFERENCE_BASE_URL = "https://honeybee.modal.run/v1";
    const controller = new AbortController();

    const encoder = new TextEncoder();
    const slowStream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"<think>Thinking step 1</think>Partial answer"}}]}\n\n')
        );
        setTimeout(() => {
          controller.abort("redirect");
        }, 25);
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(slowStream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        })
      )
    );

    const onError = vi.fn();
    const result = await streamHoneybeeCompletion(
      { mode: "proof", prompt: "Long proof", wakingTimeoutMs: 5000 },
      { onError },
      controller.signal
    );

    expect(result.aborted).toBe(true);
    expect(result.finishReason).toBe("abort");
    expect(result.thinkingText).toBe("Thinking step 1");
    expect(result.answerText).toBe("Partial answer");
    expect(onError).not.toHaveBeenCalled();
  });

  it("throws InferenceRequestError on HTTP 500 and reports checkInferenceHealth cleanly", async () => {
    process.env.INFERENCE_BASE_URL = "https://honeybee.modal.run/v1";
    process.env.INFERENCE_MODEL = "honeybee-qwen-3b";

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("GPU crashed", { status: 500 }))
    );

    await expect(
      streamHoneybeeCompletion({ mode: "lyric", prompt: "Test" }, {})
    ).rejects.toThrow(InferenceRequestError);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }))
    );
    const healthy = await checkInferenceHealth();
    expect(healthy.ok).toBe(true);
    expect(healthy.provider).toBe("modal");
    expect(healthy.model).toBe("honeybee-qwen-3b");

    delete process.env.INFERENCE_BASE_URL;
    const unconfigured = await checkInferenceHealth();
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.provider).toBe("unconfigured");
  });
});

describe("RAG Seed Corpus & Retriever", () => {
  it("contains rich Olivia SOUR/GUTS/OR3 2026 and zero-code CP/pure-math chunks", () => {
    expect(HONEYBEE_SEED_CORPUS.length).toBeGreaterThanOrEqual(34);
    const olivia = HONEYBEE_SEED_CORPUS.filter((c) => c.domain === "olivia_lyric");
    const cp = HONEYBEE_SEED_CORPUS.filter((c) => c.domain === "cp_math");
    expect(olivia.length).toBeGreaterThanOrEqual(20);
    expect(cp.length).toBeGreaterThanOrEqual(14);

    for (const chunk of cp) {
      expect(chunk.content).not.toContain("```");
      expect(chunk.sourceUrl).toMatch(
        /^https:\/\/(www\.)?(youtube\.com|tle-eliminators\.com|en\.wikipedia\.org|cp-algorithms\.com)\//
      );
    }

    const corpusText = olivia.map((c) => `${c.title} ${c.content}`).join("\n");
    expect(corpusText).toContain("you seem pretty sad for a girl so in love");
    expect(corpusText).toContain("Robert Smith");
    expect(corpusText).toContain("Honeybee");
    expect(corpusText).toContain("Cigarette Smoke");
  });

  it("seeds idempotently and ranks relevant chunks on $0 FTS fallback", async () => {
    const dbRows: Array<Record<string, unknown>> = [];
    let insertCallCount = 0;

    const mockAdmin = {
      from() {
        return {
          select() {
            return {
              eq(_col: string, domain: string) {
                return {
                  limit: async () => ({
                    data: dbRows.filter((r) => r.domain === domain),
                    error: null,
                  }),
                };
              },
              then(resolve: (res: { data: unknown[]; error: null }) => void) {
                resolve({ data: dbRows, error: null });
              },
            };
          },
          async insert(rows: Array<Record<string, unknown>>) {
            insertCallCount += 1;
            for (const row of rows) {
              dbRows.push({ id: `db-${dbRows.length + 1}`, ...row });
            }
            return { error: null };
          },
        };
      },
      async rpc(_fn: string, params: Record<string, unknown>) {
        expect(params.p_query_embedding).toBeNull();
        return { data: [], error: null };
      },
    } as unknown as SupabaseClient;

    await ensureKnowledgeSeeded(mockAdmin);
    await ensureKnowledgeSeeded(mockAdmin);

    expect(insertCallCount).toBe(1);
    expect(dbRows.length).toBe(HONEYBEE_SEED_CORPUS.length);
    expect(dbRows.length).toBeGreaterThanOrEqual(34);

    const cpMatches = await retrieveKnowledge(mockAdmin, {
      domain: "cp_math",
      query: "dynamic programming coin change beginner youtube",
      matchCount: 3,
    });

    expect(cpMatches.length).toBe(3);
    expect(cpMatches[0]?.domain).toBe("cp_math");
    expect(cpMatches.some((m) => m.sourceUrl?.includes("youtube.com"))).toBe(true);

    const rankedOlivia = rankSeedChunksByQuery(
      HONEYBEE_SEED_CORPUS,
      "olivia_lyric",
      "vampire tempo crescendo guts",
      2
    );
    expect(rankedOlivia[0]?.title.toLowerCase()).toContain("vampire");

    const honeybeeMatches = await retrieveKnowledge(mockAdmin, {
      domain: "olivia_lyric",
      query: "honeybee",
      matchCount: 2,
    });
    expect(honeybeeMatches.length).toBeGreaterThanOrEqual(1);
    expect(honeybeeMatches[0]?.title.toLowerCase()).toContain("honeybee");

    const robertSmithMatches = await retrieveKnowledge(mockAdmin, {
      domain: "olivia_lyric",
      query: "What's Wrong With Me Robert Smith The Cure",
      matchCount: 3,
    });
    expect(robertSmithMatches.length).toBeGreaterThanOrEqual(1);
    expect(
      robertSmithMatches.some((m) => m.content.includes("Robert Smith"))
    ).toBe(true);

    const twoPointersMatches = await retrieveKnowledge(mockAdmin, {
      domain: "cp_math",
      query: "two pointers",
      matchCount: 2,
    });
    expect(twoPointersMatches[0]?.title.toLowerCase()).toContain("two pointers");

    const slidingWindowMatches = await retrieveKnowledge(mockAdmin, {
      domain: "cp_math",
      query: "sliding window beginner youtube",
      matchCount: 2,
    });
    expect(slidingWindowMatches[0]?.title.toLowerCase()).toContain("sliding window");
  });

  it("enforces strict RAG threshold: drops unrelated noise and keeps pure odd-sum induction clean", async () => {
    const emptyQuantum = rankSeedChunksByQuery(
      HONEYBEE_SEED_CORPUS,
      "cp_math",
      "explain how quantum gravity curves spacetime",
      4
    );
    expect(emptyQuantum).toEqual([]);

    const emptyTwoIntegers = rankSeedChunksByQuery(
      HONEYBEE_SEED_CORPUS,
      "cp_math",
      "sum of two integers",
      4
    );
    expect(emptyTwoIntegers).toEqual([]);

    const emptyBlank = rankSeedChunksByQuery(HONEYBEE_SEED_CORPUS, "olivia_lyric", "   ", 4);
    expect(emptyBlank).toEqual([]);

    const oddSumMatches = rankSeedChunksByQuery(
      HONEYBEE_SEED_CORPUS,
      "cp_math",
      "sum of k consecutive odd natural numbers starting from 1",
      4
    );
    expect(oddSumMatches.length).toBe(1);
    expect(oddSumMatches[0]?.title).toContain("Sum of Consecutive Odd Numbers");
    expect(oddSumMatches.some((m) => /dynamic programming|binary search/i.test(m.title))).toBe(false);

    const noisyRpcAdmin = {
      from() {
        return {
          select: async () => ({
            data: HONEYBEE_SEED_CORPUS.map((e, i) => ({
              id: `row-${i}`,
              domain: e.domain,
              title: e.title,
            })),
            error: null,
          }),
        };
      },
      async rpc(_fn: string, params: Record<string, unknown>) {
        const q = String(params.p_query_text ?? "").toLowerCase();
        const isOddQuery = q.includes("odd");
        return {
          data: [
            {
              id: "odd-1",
              domain: "cp_math",
              title: "Mathematical Induction & Sum of Consecutive Odd Numbers",
              topic: "Induction, Telescoping & Odd Sums",
              content: "Sum of first k consecutive odd numbers equals k^2.",
              source_url: "https://en.wikipedia.org/wiki/Mathematical_induction",
              metadata: { keywords: ["odd numbers", "consecutive odd", "induction"] },
              similarity: isOddQuery ? 0.72 : 0.6,
            },
            {
              id: "dp-noise",
              domain: "cp_math",
              title: "Dynamic Programming Foundations — DAG States & Recurrence Transitions",
              topic: "Dynamic Programming",
              content: "DP subproblems form a DAG.",
              source_url: "https://www.youtube.com/watch?v=OzuHsOzuzIE",
              metadata: { keywords: ["dynamic programming", "dp", "youtube"] },
              similarity: 0.0,
            },
            {
              id: "prefix-noise",
              domain: "cp_math",
              title: "Prefix Sums & Algebraic Cancellation — Subarray Sum Equals K",
              topic: "Prefix Sums",
              content: "Prefix sum P[r] - P[l].",
              source_url: "https://www.youtube.com/watch?v=fFVZt-6sgyo",
              metadata: { keywords: ["prefix sum"] },
              similarity: 0.25,
            },
          ],
          error: null,
        };
      },
    } as unknown as SupabaseClient;

    const filteredRpc = await retrieveKnowledge(noisyRpcAdmin, {
      domain: "cp_math",
      query: "sum of k consecutive odd natural numbers starting from 1",
      matchCount: 4,
    });
    expect(filteredRpc.length).toBe(1);
    expect(filteredRpc[0]?.id).toBe("odd-1");

    const unmatchedRpc = await retrieveKnowledge(noisyRpcAdmin, {
      domain: "cp_math",
      query: "sum of two integers",
      matchCount: 4,
    });
    expect(unmatchedRpc).toEqual([]);
  });

  it("blocks RPC lexical bypass so pure-math proofs drop Prefix Sums, Two Pointers, Binary Search, and Coin Change noise", async () => {
    const mathInduction = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Mathematical Induction & Sum of Consecutive Odd Numbers")
    )!;
    const prefixSums = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Prefix Sums & Algebraic Cancellation")
    )!;
    const twoPointers = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Two Pointers — Monotonic Elimination")
    )!;
    const binarySearch = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Binary Search & Search on Answer")
    )!;
    const coinChange = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Coin Change & Counting vs. Optimization DP")
    )!;
    const modularArithmetic = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Modular Arithmetic & Parity Invariants")
    )!;
    const pigeonhole = HONEYBEE_SEED_CORPUS.find((c) =>
      c.title.includes("Pigeonhole Principle & Extremal Arguments")
    )!;

    const rpcBypassAdmin = {
      from() {
        return {
          select: async () => ({
            data: HONEYBEE_SEED_CORPUS.map((e, i) => ({
              id: `seed-${i}`,
              domain: e.domain,
              title: e.title,
            })),
            error: null,
          }),
        };
      },
      async rpc(_fn: string, params: Record<string, unknown>) {
        const q = String(params.p_query_text ?? "").toLowerCase();

        if (q.includes("consecutive odd")) {
          return {
            data: [
              {
                id: "math-odd",
                domain: mathInduction.domain,
                title: mathInduction.title,
                topic: mathInduction.topic,
                content: mathInduction.content,
                source_url: mathInduction.sourceUrl,
                metadata: mathInduction.metadata,
                similarity: 0.69,
              },
              {
                id: "cp-prefix",
                domain: prefixSums.domain,
                title: prefixSums.title,
                topic: prefixSums.topic,
                content: prefixSums.content,
                source_url: prefixSums.sourceUrl,
                metadata: prefixSums.metadata,
                similarity: 0.31,
              },
              {
                id: "cp-two-ptr",
                domain: twoPointers.domain,
                title: twoPointers.title,
                topic: twoPointers.topic,
                content: twoPointers.content,
                source_url: twoPointers.sourceUrl,
                metadata: twoPointers.metadata,
                similarity: 0.35,
              },
            ],
            error: null,
          };
        }

        if (q.includes("modular arithmetic")) {
          return {
            data: [
              {
                id: "math-mod",
                domain: modularArithmetic.domain,
                title: modularArithmetic.title,
                topic: modularArithmetic.topic,
                content: modularArithmetic.content,
                source_url: modularArithmetic.sourceUrl,
                metadata: modularArithmetic.metadata,
                similarity: 0.66,
              },
              {
                id: "cp-bs",
                domain: binarySearch.domain,
                title: binarySearch.title,
                topic: binarySearch.topic,
                content: binarySearch.content,
                source_url: binarySearch.sourceUrl,
                metadata: binarySearch.metadata,
                similarity: 0.36,
              },
              {
                id: "cp-coin",
                domain: coinChange.domain,
                title: coinChange.title,
                topic: coinChange.topic,
                content: coinChange.content,
                source_url: coinChange.sourceUrl,
                metadata: coinChange.metadata,
                similarity: 0.29,
              },
            ],
            error: null,
          };
        }

        return {
          data: [
            {
              id: "math-pigeonhole",
              domain: pigeonhole.domain,
              title: pigeonhole.title,
              topic: pigeonhole.topic,
              content: pigeonhole.content,
              source_url: pigeonhole.sourceUrl,
              metadata: pigeonhole.metadata,
              similarity: 0.68,
            },
            {
              id: "cp-bs",
              domain: binarySearch.domain,
              title: binarySearch.title,
              topic: binarySearch.topic,
              content: binarySearch.content,
              source_url: binarySearch.sourceUrl,
              metadata: binarySearch.metadata,
              similarity: 0.34,
            },
            {
              id: "cp-coin",
              domain: coinChange.domain,
              title: coinChange.title,
              topic: coinChange.topic,
              content: coinChange.content,
              source_url: coinChange.sourceUrl,
              metadata: coinChange.metadata,
              similarity: 0.27,
            },
          ],
          error: null,
        };
      },
    } as unknown as SupabaseClient;

    const oddProofChunks = await retrieveKnowledge(rpcBypassAdmin, {
      domain: "cp_math",
      query: "Prove the sum of the first k consecutive odd natural numbers starting from 1 equals k^2",
      matchCount: 4,
    });
    expect(oddProofChunks).toHaveLength(1);
    expect(oddProofChunks[0]?.title).toContain("Mathematical Induction");
    expect(oddProofChunks.some((c) => c.sourceUrl?.includes("youtube.com"))).toBe(false);

    const modParityChunks = await retrieveKnowledge(rpcBypassAdmin, {
      domain: "cp_math",
      query: "Modular arithmetic parity invariant replace a b with abs(a-b)",
      matchCount: 4,
    });
    expect(modParityChunks).toHaveLength(1);
    expect(modParityChunks[0]?.title).toContain("Modular Arithmetic");
    expect(modParityChunks.some((c) => /Binary Search|Coin Change/i.test(c.title))).toBe(false);

    const pigeonholeChunks = await retrieveKnowledge(rpcBypassAdmin, {
      domain: "cp_math",
      query: "Pigeonhole Principle n+1 integers same remainder mod n",
      matchCount: 4,
    });
    expect(pigeonholeChunks).toHaveLength(1);
    expect(pigeonholeChunks[0]?.title).toContain("Pigeonhole Principle");
    expect(pigeonholeChunks.some((c) => /Binary Search|Coin Change/i.test(c.title))).toBe(false);
  });
});