import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.HONEYBEE_SESSION_SECRET = "test-honeybee-session-secret-0123456789abcdef";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-honeybee-telegram-secret-0123456789abcdef";

const mockRagChunks = [
  {
    id: "chunk-1",
    domain: "cp_math" as const,
    title: "Two Pointers Invariant",
    topic: "Two Pointers",
    content: "Maintain a monotonic window invariant so each pointer advances at most n times.",
    sourceUrl: "https://www.youtube.com/watch?v=example1",
    similarity: 0.92,
  },
];

vi.mock("@/lib/rag/retriever", () => ({
  ensureKnowledgeSeeded: vi.fn(async () => {}),
  retrieveKnowledge: vi.fn(async () => mockRagChunks),
}));

vi.mock("@/lib/ai/prompts", () => ({
  buildHoneybeeSystemPrompt: vi.fn(() => "SYSTEM PROMPT"),
  buildRedirectUserInstruction: vi.fn((steer: string, handle: string) => `@${handle}: ${steer}`),
}));

vi.mock("@/lib/ai/client", () => ({
  sanitizeProofModeText: vi.fn((text: string) =>
    text.replace(/```[\s\S]*?```/g, "[code omitted — proof intuition only]")
  ),
  streamHoneybeeCompletion: vi.fn(async (_input, callbacks, signal?: AbortSignal) => {
    callbacks.onThinkToken?.("Checking invariant... ");
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    callbacks.onAnswerToken?.("Two pointers preserve monotonicity.\n```py\nprint(1)\n```");
    return {
      thinkingText: "Checking invariant...",
      answerText: "Two pointers preserve monotonicity.\n```py\nprint(1)\n```",
    };
  }),
  checkInferenceHealth: vi.fn(async () => ({
    ok: true,
    provider: "mock",
    model: "honeybee-qwen-3b",
    error: null,
  })),
}));

import {
  clearSessionCookie,
  getSessionUser,
  requireSessionUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth/session";
import {
  CreateRoomSchema,
  EnqueuePromptSchema,
  HandoffMicSchema,
  RedirectRunSchema,
  SessionLoginSchema,
  SwitchModeSchema,
  TelegramWebhookSchema,
  UpvoteSchema,
} from "@/lib/validators/honeybee";
import { parseTelegramCommand, verifyTelegramSecret } from "@/lib/telegram/bot";
import {
  abortActiveRoomRun,
  buildWhiteboardUpdate,
  getActiveRunsMap,
  RoomRunnerError,
  runRoomTurn,
} from "@/lib/rooms/runner";
import * as adminModule from "@/lib/supabase/admin";
import { NextResponse } from "next/server";

describe("SQL Migration Invariants", () => {
  it("contains strictly hb_* tables, pgvector, RLS, triggers, and zero bubble/auth.users edits", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261217100001_honeybee_schema.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toMatch(/CREATE EXTENSION IF NOT EXISTS vector;/i);
    for (const table of [
      "hb_users",
      "hb_rooms",
      "hb_queue_items",
      "hb_queue_upvotes",
      "hb_messages",
      "hb_knowledge_chunks",
    ]) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
    expect(sql).toContain("'main-stage'");
    expect(sql).toContain("hb_toggle_queue_upvote");
    expect(sql).toContain("hb_match_knowledge_chunks");
    expect(sql).not.toMatch(/\bDROP\b|\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bauth\.users\b/i);
  });
});

describe("Session HMAC Auth", () => {
  const sampleUser = {
    id: "11111111-1111-4111-8111-111111111111",
    handle: "olivia_dev",
    createdAt: "2026-12-17T00:00:00.000Z",
  };

  it("signs and verifies valid tokens and rejects tampered or malformed tokens", () => {
    const token = signSessionToken(sampleUser);
    expect(verifySessionToken(token)).toEqual(sampleUser);

    const [payload, sig] = token.split(".");
    const flippedSig = `${sig.slice(0, -1)}${sig.endsWith("a") ? "b" : "a"}`;
    expect(verifySessionToken(`${payload}.${flippedSig}`)).toBeNull();
    expect(verifySessionToken(`${payload}.${sig}extra`)).toBeNull();
    expect(verifySessionToken("invalid.token.extra")).toBeNull();
    expect(verifySessionToken(null)).toBeNull();
  });

  it("sets/clears HttpOnly cookies and returns 401 for unauthenticated requests", async () => {
    const res = NextResponse.json({ ok: true });
    setSessionCookie(res, sampleUser);
    const cookieVal = res.cookies.get(SESSION_COOKIE_NAME)?.value;
    expect(cookieVal).toBeTruthy();

    const authedReq = new Request("http://localhost:3000/api/rooms/main-stage/queue", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${cookieVal}` },
    });
    expect(await getSessionUser(authedReq)).toEqual(sampleUser);
    const authResult = await requireSessionUser(authedReq);
    expect(authResult.user).toEqual(sampleUser);

    const guestReq = new Request("http://localhost:3000/api/rooms/main-stage/queue");
    const guestAuth = await requireSessionUser(guestReq);
    expect(guestAuth.errorResponse?.status).toBe(401);

    clearSessionCookie(res);
    expect(res.cookies.get(SESSION_COOKIE_NAME)?.value).toBe("");
  });
});

describe("Zod Request Validators", () => {
  it("enforces handle, room, mode, prompt 1..500, redirect, upvote, handoff, and telegram schemas", () => {
    expect(SessionLoginSchema.safeParse({ handle: "valid_user_1" }).success).toBe(true);
    expect(SessionLoginSchema.safeParse({ handle: "a" }).success).toBe(false);
    expect(SessionLoginSchema.safeParse({ handle: "bad handle!" }).success).toBe(false);

    expect(
      CreateRoomSchema.safeParse({ title: "GUTS Study Room", slug: "guts-study", mode: "lyric" })
        .success
    ).toBe(true);
    expect(CreateRoomSchema.safeParse({ title: "", slug: "BAD_SLUG" }).success).toBe(false);

    expect(SwitchModeSchema.safeParse({ mode: "proof" }).success).toBe(true);
    expect(SwitchModeSchema.safeParse({ mode: "code" }).success).toBe(false);

    expect(EnqueuePromptSchema.safeParse({ prompt: "  " }).success).toBe(false);
    expect(EnqueuePromptSchema.safeParse({ prompt: "x".repeat(501) }).success).toBe(false);
    expect(EnqueuePromptSchema.safeParse({ prompt: "Explain sliding window" }).success).toBe(true);

    expect(RedirectRunSchema.safeParse({ steer: "Simpler intuition" }).success).toBe(true);
    expect(RedirectRunSchema.safeParse({ steer: "" }).success).toBe(false);

    expect(
      UpvoteSchema.safeParse({ queueItemId: "22222222-2222-4222-8222-222222222222" }).success
    ).toBe(true);
    expect(UpvoteSchema.safeParse({ queueItemId: "not-a-uuid" }).success).toBe(false);

    expect(HandoffMicSchema.safeParse({}).success).toBe(true);
    expect(HandoffMicSchema.safeParse({ targetHandle: "alice_99" }).success).toBe(true);

    expect(
      TelegramWebhookSchema.safeParse({
        update_id: 123,
        message: {
          message_id: 1,
          chat: { id: 999, type: "private" },
          from: { id: 555, username: "honey_tg" },
          text: "/ask Explain prefix sums",
        },
      }).success
    ).toBe(true);
  });
});

describe("Telegram Bot Security & Command Parsing", () => {
  it("verifies webhook secret with timingSafeEqual", () => {
    expect(verifyTelegramSecret(process.env.TELEGRAM_WEBHOOK_SECRET)).toBe(true);
    expect(verifyTelegramSecret("wrong-secret-same-length-00000000000000000000")).toBe(false);
    expect(verifyTelegramSecret("short")).toBe(false);
    expect(verifyTelegramSecret(null)).toBe(false);
  });

  it("parses /ask, /mode, /status, /room, /help, and plain text", () => {
    expect(parseTelegramCommand("/ask@honeybeeAI_bot Explain binary search")).toEqual({
      type: "ask",
      prompt: "Explain binary search",
    });
    expect(parseTelegramCommand("/mode lyric")).toEqual({
      type: "mode",
      mode: "lyric",
      rawArg: "lyric",
    });
    expect(parseTelegramCommand("/mode proof")).toEqual({
      type: "mode",
      mode: "proof",
      rawArg: "proof",
    });
    expect(parseTelegramCommand("/mode invalid")).toEqual({
      type: "mode",
      mode: null,
      rawArg: "invalid",
    });
    expect(parseTelegramCommand("/status")).toEqual({ type: "status" });
    expect(parseTelegramCommand("/room main-stage")).toEqual({
      type: "room",
      slug: "main-stage",
      rawArg: "main-stage",
    });
    expect(parseTelegramCommand("/help")).toEqual({ type: "help" });
    expect(parseTelegramCommand("Why is Vampire structured like that?")).toEqual({
      type: "ask",
      prompt: "Why is Vampire structured like that?",
    });
  });
});

describe("API Route 401 Enforcement", () => {
  it("rejects unauthenticated requests across all protected routes and telegram webhook", async () => {
    const ctx = { params: Promise.resolve({ slug: "main-stage" }) };

    const { POST: createRoom } = await import("@/app/api/rooms/route");
    const r1 = await createRoom(
      new Request("http://localhost:3000/api/rooms", {
        method: "POST",
        body: JSON.stringify({ title: "Test" }),
      })
    );
    expect(r1.status).toBe(401);

    const { PATCH: switchMode } = await import("@/app/api/rooms/[slug]/mode/route");
    const r2 = await switchMode(
      new Request("http://localhost:3000/api/rooms/main-stage/mode", {
        method: "PATCH",
        body: JSON.stringify({ mode: "proof" }),
      }),
      ctx
    );
    expect(r2.status).toBe(401);

    const { POST: enqueue } = await import("@/app/api/rooms/[slug]/queue/route");
    const r3 = await enqueue(
      new Request("http://localhost:3000/api/rooms/main-stage/queue", {
        method: "POST",
        body: JSON.stringify({ prompt: "Hello" }),
      }),
      ctx
    );
    expect(r3.status).toBe(401);

    const { POST: upvote } = await import("@/app/api/rooms/[slug]/upvote/route");
    const r4 = await upvote(
      new Request("http://localhost:3000/api/rooms/main-stage/upvote", {
        method: "POST",
        body: JSON.stringify({ queueItemId: "22222222-2222-4222-8222-222222222222" }),
      }),
      ctx
    );
    expect(r4.status).toBe(401);

    const { POST: run } = await import("@/app/api/rooms/[slug]/run/route");
    const r5 = await run(
      new Request("http://localhost:3000/api/rooms/main-stage/run", { method: "POST" }),
      ctx
    );
    expect(r5.status).toBe(401);

    const { POST: redirect } = await import("@/app/api/rooms/[slug]/redirect/route");
    const r6 = await redirect(
      new Request("http://localhost:3000/api/rooms/main-stage/redirect", {
        method: "POST",
        body: JSON.stringify({ steer: "Simpler" }),
      }),
      ctx
    );
    expect(r6.status).toBe(401);

    const { POST: handoff } = await import("@/app/api/rooms/[slug]/handoff/route");
    const r7 = await handoff(
      new Request("http://localhost:3000/api/rooms/main-stage/handoff", { method: "POST" }),
      ctx
    );
    expect(r7.status).toBe(401);

    const { POST: telegram } = await import("@/app/api/telegram/webhook/route");
    const r8 = await telegram(
      new Request("http://localhost:3000/api/telegram/webhook", {
        method: "POST",
        headers: { "x-telegram-bot-api-secret-token": "invalid" },
        body: JSON.stringify({ update_id: 1 }),
      })
    );
    expect(r8.status).toBe(401);
  });
});

describe("Room Runner, Whiteboard, Proof Sanitizer & Redirect Abort", () => {
  beforeEach(() => {
    getActiveRunsMap().clear();
    vi.restoreAllMocks();
  });

  it("updates whiteboard invariants in proof mode without mutating previous state", () => {
    const initial = {
      topic: "Main Stage",
      invariants: [],
      lyricMotifs: [],
      rollingSummary: "Ready.",
      citations: [],
    };
    const next = buildWhiteboardUpdate({
      current: initial,
      mode: "proof",
      prompt: "Explain why sliding window runs in O(n) time",
      answer: "- Invariant: window sum stays <= k.\n- Complexity: O(n) amortized pointer moves.",
      citations: [
        {
          id: "c1",
          domain: "cp_math",
          title: "Sliding Window Guide",
          topic: "Sliding Window",
          sourceUrl: "https://www.youtube.com/watch?v=abc",
          similarity: 0.9,
        },
      ],
    });
    expect(initial.invariants).toEqual([]);
    expect(next.invariants.length).toBeGreaterThan(0);
    expect(next.citations).toHaveLength(1);
    expect(next.topic).toContain("sliding window");
  });

  it("runs a queued Proof Mode turn, sanitizes code blocks, and rejects concurrent 409 runs", async () => {
    const roomState = {
      id: "room-1",
      slug: "main-stage",
      title: "Main Stage",
      mode: "proof" as const,
      active_driver_id: null,
      active_run_id: null as string | null,
      whiteboard_json: {
        topic: "Main Stage",
        invariants: [],
        lyricMotifs: [],
        rollingSummary: "Ready",
        citations: [],
      },
      is_public: true,
      created_by: null,
      created_at: "2026-12-17T00:00:00Z",
      updated_at: "2026-12-17T00:00:00Z",
    };

    const queueItem = {
      id: "q-1",
      room_id: "room-1",
      author_id: "u-1",
      prompt: "Explain two pointers invariant",
      mode: "proof" as const,
      source: "web" as const,
      status: "queued" as const,
      upvote_count: 3,
      created_at: "2026-12-17T00:00:00Z",
    };

    let msgSeq = 0;
    const fakeSupabase = {
      from: (table: string) => {
        const state: Record<string, unknown> = { filters: {} as Record<string, unknown> };
        const builder = {
          select: () => builder,
          insert: (payload: Record<string, unknown>) => {
            state.insertPayload = payload;
            return builder;
          },
          update: (payload: Record<string, unknown>) => {
            state.updatePayload = payload;
            return builder;
          },
          eq: (col: string, val: unknown) => {
            (state.filters as Record<string, unknown>)[col] = val;
            return builder;
          },
          is: (col: string, val: unknown) => {
            (state.filters as Record<string, unknown>)[`is:${col}`] = val;
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          maybeSingle: async () => {
            if (table === "hb_rooms") {
              if (state.updatePayload) {
                const upd = state.updatePayload as Record<string, unknown>;
                if ((state.filters as Record<string, unknown>)["is:active_run_id"] === null) {
                  if (roomState.active_run_id !== null) {
                    return { data: null, error: null };
                  }
                  roomState.active_run_id = upd.active_run_id as string;
                  return { data: { ...roomState }, error: null };
                }
                Object.assign(roomState, upd);
                return { data: { ...roomState }, error: null };
              }
              return { data: { ...roomState }, error: null };
            }
            if (table === "hb_queue_items") {
              if (state.updatePayload) {
                queueItem.status = (state.updatePayload as { status: typeof queueItem.status }).status;
                return { data: { ...queueItem }, error: null };
              }
              return { data: { ...queueItem }, error: null };
            }
            if (table === "hb_users") {
              return { data: { id: "u-1", handle: "olivia_dev" }, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (table === "hb_messages") {
              msgSeq += 1;
              return {
                data: { id: `msg-${msgSeq}`, ...(state.insertPayload as object) },
                error: null,
              };
            }
            if (table === "hb_queue_items") {
              return {
                data: { id: "q-next", ...(state.insertPayload as object) },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          then: (resolve: (v: { data: unknown[]; error: null }) => void) => {
            if (table === "hb_rooms" && state.updatePayload) {
              const upd = state.updatePayload as Record<string, unknown>;
              if (
                !("active_run_id" in (state.filters as Record<string, unknown>)) ||
                (state.filters as Record<string, unknown>).active_run_id === roomState.active_run_id
              ) {
                Object.assign(roomState, upd);
              }
            }
            resolve({ data: [], error: null });
          },
        };
        return builder;
      },
    };

    vi.spyOn(adminModule, "getSupabaseAdmin").mockReturnValue(
      fakeSupabase as unknown as ReturnType<typeof adminModule.getSupabaseAdmin>
    );
    vi.spyOn(adminModule, "broadcastRoomEvent").mockResolvedValue(undefined);

    const events: string[] = [];
    const result = await runRoomTurn({
      slug: "main-stage",
      emit: (event) => events.push(event),
    });

    expect(events).toContain("run:started");
    expect(events).toContain("token:think");
    expect(events).toContain("token:answer");
    expect(events).toContain("run:done");
    expect(result.answerText).not.toContain("```");
    expect(result.answerText).toContain("[code omitted");
    expect(roomState.active_run_id).toBeNull();

    // Concurrent lock check
    roomState.active_run_id = "existing-run";
    await expect(runRoomTurn({ slug: "main-stage" })).rejects.toThrow(RoomRunnerError);

    // Abort & redirect check
    const controller = new AbortController();
    getActiveRunsMap().set("room-1", {
      runId: "existing-run",
      roomId: "room-1",
      slug: "main-stage",
      queueItemId: "q-1",
      messageId: "msg-2",
      controller,
      startedAt: Date.now(),
    });
    const redirectRes = await abortActiveRoomRun({
      slug: "main-stage",
      userId: "u-1",
      byHandle: "olivia_dev",
      steer: "Simpler intuition please",
    });
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBe("redirect");
    expect(redirectRes.redirectedRunId).toBe("existing-run");
    expect(redirectRes.nextQueueItemId).toBe("q-next");
    expect(roomState.active_run_id).toBeNull();
  });
});
