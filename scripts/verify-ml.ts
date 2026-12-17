import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ProofModeStreamFilter,
  PROOF_MODE_OMISSION_NOTE,
  ThinkStreamParser,
  sanitizeProofModeText,
} from "../src/lib/ai/client";
import {
  buildHoneybeeSystemPrompt,
  buildRedirectUserInstruction,
  buildRoomMessages,
  EMPTY_WHITEBOARD_STATE,
} from "../src/lib/ai/prompts";
import { HONEYBEE_SEED_CORPUS } from "../src/lib/rag/seed-corpus";
import { ensureKnowledgeSeeded, retrieveKnowledge } from "../src/lib/rag/retriever";

async function main(): Promise<void> {
  // 1. Verify chunk-split <think>...</think> parser
  let thinkOut = "";
  let answerOut = "";
  const parser = new ThinkStreamParser({
    onThink: (d) => {
      thinkOut += d;
    },
    onAnswer: (d) => {
      answerOut += d;
    },
  });

  const chunks = ["<th", "ink>Check ", "a < b", "</th", "ink>\n\nFinal ", "answer"];
  for (const chunk of chunks) {
    parser.push(chunk);
  }
  parser.flush();

  assert.equal(thinkOut, "Check a < b");
  assert.equal(answerOut, "Final answer");

  // 2. Verify Proof Mode code-block sanitization & streaming filter
  const leaked =
    "Invariant: `l <= r`.\n```python\ndef solve(nums):\n    return sum(nums)\n```\nComplexity: `O(n)`.";
  const sanitized = sanitizeProofModeText(leaked);
  assert.ok(!sanitized.includes("```"), "Sanitized Proof Mode text must have zero backtick fences");
  assert.ok(sanitized.includes(PROOF_MODE_OMISSION_NOTE));
  assert.ok(sanitized.includes("`l <= r`"));
  assert.ok(sanitized.includes("`O(n)`"));

  const filter = new ProofModeStreamFilter();
  let streamedProof = "";
  for (const piece of ["Step 1 ``", "`cpp\nint x=0;\n``", "` Done `O(1)`."]) {
    streamedProof += filter.push(piece);
  }
  streamedProof += filter.flush();
  assert.ok(!streamedProof.includes("```"));
  assert.ok(!streamedProof.includes("int x=0"));
  assert.ok(streamedProof.includes("`O(1)`"));

  // 3. Verify seed corpus integrity
  const lyricEntries = HONEYBEE_SEED_CORPUS.filter((e) => e.domain === "olivia_lyric");
  const cpEntries = HONEYBEE_SEED_CORPUS.filter((e) => e.domain === "cp_math");
  assert.ok(HONEYBEE_SEED_CORPUS.length >= 16, "Seed corpus must have >= 16 entries");
  assert.ok(lyricEntries.length >= 8, "Seed corpus must have >= 8 olivia_lyric entries");
  assert.ok(cpEntries.length >= 8, "Seed corpus must have >= 8 cp_math entries");

  for (const entry of cpEntries) {
    assert.ok(!entry.content.includes("```"), `CP seed '${entry.title}' must not contain code fences`);
    assert.ok(
      entry.sourceUrl && entry.sourceUrl.startsWith("https://"),
      `CP seed '${entry.title}' must include a verified HTTPS tutorial URL`
    );
  }

  // 4. Verify RAG seeding + retrieval fallback
  const storedRows: Array<Record<string, unknown>> = [];
  let rpcCalls = 0;

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, "hb_knowledge_chunks");
      return {
        select() {
          return {
            eq(_col: string, val: string) {
              return {
                limit: async () => ({
                  data: storedRows.filter((r) => r.domain === val),
                  error: null,
                }),
              };
            },
            then(resolve: (val: { data: unknown[]; error: null }) => void) {
              resolve({ data: storedRows, error: null });
            },
          };
        },
        async insert(rows: Array<Record<string, unknown>>) {
          for (const r of rows) {
            storedRows.push({ id: `row-${storedRows.length + 1}`, ...r });
          }
          return { error: null };
        },
      };
    },
    async rpc(fnName: string, params: Record<string, unknown>) {
      assert.equal(fnName, "hb_match_knowledge_chunks");
      rpcCalls += 1;
      assert.equal(params.p_query_embedding, null);
      return { data: [], error: null };
    },
  } as unknown as SupabaseClient;

  await ensureKnowledgeSeeded(mockSupabase);
  assert.equal(storedRows.length, HONEYBEE_SEED_CORPUS.length);

  const retrieved = await retrieveKnowledge(mockSupabase, {
    domain: "cp_math",
    query: "binary search monotone predicate beginner youtube",
    matchCount: 3,
  });
  assert.equal(rpcCalls, 1);
  assert.equal(retrieved.length, 2);
  assert.ok(
    retrieved.every((r) => /binary/i.test(r.title + " " + r.topic)),
    "Binary search query must only return genuine Binary Search chunks"
  );
  assert.ok(
    retrieved.some((c) => c.sourceUrl?.includes("youtube.com/watch")),
    "Retrieved CP chunks must surface verified YouTube URLs"
  );

  const pureMathRetrieved = await retrieveKnowledge(mockSupabase, {
    domain: "cp_math",
    query: "Prove why the sum of k consecutive odd natural numbers starting from 1 equals k^2",
    matchCount: 4,
  });
  assert.equal(pureMathRetrieved.length, 1);
  assert.ok(
    pureMathRetrieved[0]?.title.includes("Mathematical Induction & Sum of Consecutive Odd Numbers"),
    "Pure-math odd-sum query must return only Mathematical Induction"
  );
  assert.ok(
    !pureMathRetrieved.some((c) => c.sourceUrl?.includes("youtube.com")),
    "Pure-math odd-sum query must have zero CP YouTube spam"
  );

  // 5. Verify prompt & redirect construction
  const sysPrompt = buildHoneybeeSystemPrompt("proof", retrieved, EMPTY_WHITEBOARD_STATE);
  assert.ok(sysPrompt.includes("ABSOLUTE ZERO-CODE RULE"));
  assert.ok(sysPrompt.includes("https://www.youtube.com/watch?v="));

  const redirectMsg = buildRedirectUserInstruction("Beginner YouTube video", "@alex");
  assert.ok(redirectMsg.includes("@alex"));
  assert.ok(!redirectMsg.includes("@@alex"));

  const messages = buildRoomMessages({
    systemPrompt: sysPrompt,
    history: [
      { role: "user", authorHandle: "maya", answerText: "Explain binary search" },
      { role: "assistant", authorHandle: "honeybeeAI", answerText: "<think>hidden</think>Use P(lo)!=P(hi)." },
    ],
    prompt: "Actually keep it super intuitive",
    authorHandle: "alex",
    redirect: { steer: "Beginner YouTube video", byHandle: "alex" },
  });
  assert.equal(messages[0]?.role, "system");
  assert.ok(!messages[2]?.content.includes("<think>"));
  assert.equal(messages[messages.length - 1]?.role, "user");

  console.log(
    JSON.stringify(
      {
        ok: true,
        seedCorpusCount: HONEYBEE_SEED_CORPUS.length,
        retrievedCount: retrieved.length,
        parserCheck: "pass",
        proofSanitizerCheck: "pass",
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("verify-ml failed:", err);
  process.exit(1);
});