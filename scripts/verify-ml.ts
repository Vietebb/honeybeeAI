import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ThinkStreamParser } from "../src/lib/ai/client";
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

  const chunks = ["<th", "ink>Check ", "OR3 tracklist", "</th", "ink>\n\nFinal ", "answer"];
  for (const chunk of chunks) {
    parser.push(chunk);
  }
  parser.flush();

  assert.equal(thinkOut, "Check OR3 tracklist");
  assert.equal(answerOut, "Final answer");

  // 2. Verify pure Olivia Rodrigo & music seed corpus integrity
  const lyricEntries = HONEYBEE_SEED_CORPUS.filter((e) => e.domain === "olivia_lyric");
  const cpEntries = HONEYBEE_SEED_CORPUS.filter((e) => e.domain === "cp_math");
  assert.equal(cpEntries.length, 0, "Seed corpus must contain 0 cp_math entries");
  assert.ok(lyricEntries.length >= 45, "Seed corpus must have >= 45 olivia_lyric entries");
  assert.equal(HONEYBEE_SEED_CORPUS.length, lyricEntries.length);

  // 3. Verify RAG seeding + retrieval fallback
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
    domain: "olivia_lyric",
    query: "Honeybee you seem pretty sad for a girl so in love",
    matchCount: 3,
  });
  assert.equal(rpcCalls, 1);
  assert.ok(retrieved.length >= 1, "Must retrieve matching OR3 chunks");
  assert.ok(
    retrieved.every((r) => r.domain === "olivia_lyric"),
    "Retrieved chunks must all be olivia_lyric"
  );
  assert.ok(
    retrieved.some((c) => c.title.includes("Honeybee")),
    "Must retrieve Honeybee chunk"
  );

  // 4. Verify pure music prompt & redirect construction
  const sysPrompt = buildHoneybeeSystemPrompt("lyric", retrieved, EMPTY_WHITEBOARD_STATE);
  assert.ok(sysPrompt.includes("LYRIC MODE"));
  assert.ok(sysPrompt.includes("Honeybee"));
  assert.ok(sysPrompt.includes("you seem pretty sad for a girl so in love"));
  assert.ok(!sysPrompt.includes("PROOF MODE"));
  assert.ok(!sysPrompt.includes("ABSOLUTE ZERO-CODE RULE"));
  assert.ok(!sysPrompt.includes("VERIFIED ANSWER ORACLE"));

  const redirectMsg = buildRedirectUserInstruction("More emotional depth", "@alex");
  assert.ok(redirectMsg.includes("@alex"));
  assert.ok(!redirectMsg.includes("@@alex"));

  const messages = buildRoomMessages({
    systemPrompt: sysPrompt,
    history: [
      { role: "user", authorHandle: "maya", answerText: "Tell me about Honeybee" },
      { role: "assistant", authorHandle: "honeybeeAI", answerText: "<think>hidden</think>Honeybee is my favorite." },
    ],
    prompt: "Go deeper into the bridge",
    authorHandle: "alex",
    redirect: { steer: "More emotional depth", byHandle: "alex" },
  });
  assert.equal(messages[0]?.role, "system");
  assert.ok(!messages[2]?.content.includes("<think>"));
  assert.equal(messages[messages.length - 1]?.role, "user");

  console.log(
    JSON.stringify(
      {
        ok: true,
        seedCorpusCount: HONEYBEE_SEED_CORPUS.length,
        cpMathCount: cpEntries.length,
        retrievedCount: retrieved.length,
        parserCheck: "pass",
        musicPromptCheck: "pass",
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
