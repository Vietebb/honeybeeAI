import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createSseBufferParser,
  formatCountdownMmSs,
  formatRedirectDivider,
  getActiveQueueItems,
  getRemainingMicSeconds,
  initialStudioState,
  isValidHandle,
  isValidRoomSlug,
  sortQueueItems,
  studioReducer,
} from "@/components/studio/studioState";
import type { QueueItemDTO, RoomSnapshot } from "@/components/studio/types";
import {
  getSupabaseBrowserClient,
  subscribeToRoomChannel,
} from "@/lib/supabase/client";

function makeQueueItem(
  overrides: Partial<QueueItemDTO> & { id: string }
): QueueItemDTO {
  return {
    roomId: "room-1",
    authorHandle: "olivia_fan",
    prompt: "Explain bridge harmony",
    mode: "lyric",
    source: "web",
    status: "queued",
    upvoteCount: 0,
    hasUpvoted: false,
    createdAt: "2026-12-17T18:00:00.000Z",
    ...overrides,
  };
}

function makeSnapshot(): RoomSnapshot {
  return {
    room: {
      id: "room-1",
      slug: "main-stage",
      title: "Main Stage",
      mode: "lyric",
      activeDriverId: null,
      activeDriverHandle: null,
      activeDriverExpiresAt: null,
      activeRunId: null,
      whiteboard: {
        topic: "SOUR Tracklist",
        invariants: [],
        lyricMotifs: ["red lights"],
        rollingSummary: "Initial room state",
        citations: [],
      },
      isPublic: true,
      createdAt: "2026-12-17T18:00:00.000Z",
      updatedAt: "2026-12-17T18:00:00.000Z",
    },
    messages: [],
    queue: [
      makeQueueItem({
        id: "q-low",
        upvoteCount: 1,
        createdAt: "2026-12-17T18:00:01.000Z",
      }),
      makeQueueItem({
        id: "q-high",
        upvoteCount: 5,
        createdAt: "2026-12-17T18:00:05.000Z",
      }),
    ],
    viewer: {
      id: "user-1",
      handle: "tester",
      createdAt: "2026-12-17T18:00:00.000Z",
    },
  };
}

describe("createSseBufferParser", () => {
  it("parses split SSE chunks, comments, and flushes trailing block", () => {
    const parser = createSseBufferParser();

    const first = parser.feed(
      ': keepalive\n\nevent: run:waking\ndata: {"runId":"r1","message":"Waking'
    );
    expect(first).toEqual([]);

    const second = parser.feed(
      ' GPU"}\n\nevent: token:think\ndata: {"runId":"r1","messageId":"m1","delta":"step 1"}\n\n'
    );
    expect(second).toEqual([
      { event: "run:waking", data: { runId: "r1", message: "Waking GPU" } },
      {
        event: "token:think",
        data: { runId: "r1", messageId: "m1", delta: "step 1" },
      },
    ]);

    const third = parser.feed(
      'event: token:answer\ndata: {"runId":"r1","messageId":"m1","delta":"hello"}'
    );
    expect(third).toEqual([]);
    expect(parser.flush()).toEqual([
      {
        event: "token:answer",
        data: { runId: "r1", messageId: "m1", delta: "hello" },
      },
    ]);
  });
});

describe("queue sorting and active filtering", () => {
  it("sorts running first, then highest upvotes, then oldest FIFO", () => {
    const items: QueueItemDTO[] = [
      makeQueueItem({
        id: "late-2votes",
        upvoteCount: 2,
        createdAt: "2026-12-17T18:02:00.000Z",
      }),
      makeQueueItem({
        id: "early-2votes",
        upvoteCount: 2,
        createdAt: "2026-12-17T18:01:00.000Z",
      }),
      makeQueueItem({
        id: "top-5votes",
        upvoteCount: 5,
        createdAt: "2026-12-17T18:03:00.000Z",
      }),
      makeQueueItem({
        id: "running-0votes",
        status: "running",
        upvoteCount: 0,
        createdAt: "2026-12-17T18:04:00.000Z",
      }),
      makeQueueItem({
        id: "done-10votes",
        status: "done",
        upvoteCount: 10,
        createdAt: "2026-12-17T18:00:00.000Z",
      }),
    ];

    expect(sortQueueItems(items).map((i) => i.id)).toEqual([
      "running-0votes",
      "done-10votes",
      "top-5votes",
      "early-2votes",
      "late-2votes",
    ]);

    expect(getActiveQueueItems(items).map((i) => i.id)).toEqual([
      "running-0votes",
      "top-5votes",
      "early-2votes",
      "late-2votes",
    ]);
  });
});

describe("formatRedirectDivider and input validators", () => {
  it("formats redirect dividers cleanly with normalized handle", () => {
    expect(formatRedirectDivider("@balgi", "  Simpler intuition  ")).toBe(
      '↳ Redirected by @balgi: "Simpler intuition"'
    );
    expect(formatRedirectDivider("alice_99", "Beginner YouTube video")).toBe(
      '↳ Redirected by @alice_99: "Beginner YouTube video"'
    );
  });

  it("validates handles and room slugs per contract regex", () => {
    expect(isValidHandle("olivia_1")).toBe(true);
    expect(isValidHandle("a")).toBe(false);
    expect(isValidHandle("bad-handle")).toBe(false);

    expect(isValidRoomSlug("guts-listening-night")).toBe(true);
    expect(isValidRoomSlug("X")).toBe(false);
    expect(isValidRoomSlug("Bad_Slug")).toBe(false);
  });
});

describe("studioReducer", () => {
  it("handles full streaming lifecycle from hydration to completion", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });

    expect(state.isHydrating).toBe(false);
    expect(state.queue.map((q) => q.id)).toEqual(["q-high", "q-low"]);

    state = studioReducer(state, {
      type: "RUN_WAKING",
      payload: {
        runId: "run-1",
        message: "Waking honeybeeAI GPU worker on Modal...",
      },
    });
    expect(state.wakingMessage).toBe(
      "Waking honeybeeAI GPU worker on Modal..."
    );

    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-1",
        queueItemId: "q-high",
        messageId: "msg-a1",
        userMessageId: "msg-u1",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Break down the Honeybee bridge",
      },
    });
    expect(state.room?.activeRunId).toBe("run-1");
    expect(state.wakingMessage).toBeNull();
    expect(state.messages).toHaveLength(2);

    // Idempotent duplicate RUN_STARTED should not duplicate messages
    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-1",
        queueItemId: "q-high",
        messageId: "msg-a1",
        userMessageId: "msg-u1",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Break down the Honeybee bridge",
      },
    });
    expect(state.messages).toHaveLength(2);

    state = studioReducer(state, {
      type: "TOKEN_THINK",
      payload: { runId: "run-1", messageId: "msg-a1", delta: "Check two-half arc. " },
    });
    state = studioReducer(state, {
      type: "TOKEN_ANSWER",
      payload: { runId: "run-1", messageId: "msg-a1", delta: "Notice the bittersweet tempo lift." },
    });

    const assistantMsg = state.messages.find((m) => m.id === "msg-a1");
    expect(assistantMsg?.thinkingText).toBe("Check two-half arc. ");
    expect(assistantMsg?.answerText).toBe("Notice the bittersweet tempo lift.");

    state = studioReducer(state, {
      type: "RUN_DONE",
      payload: {
        runId: "run-1",
        messageId: "msg-a1",
        whiteboard: {
          topic: "Honeybee Songwriting",
          invariants: [],
          lyricMotifs: ["bittersweet tempo lift"],
          rollingSummary: "Analyzed Honeybee two-half shift",
          citations: [],
        },
        citations: [],
      },
    });
    expect(state.room?.activeRunId).toBeNull();
    expect(state.room?.whiteboard.topic).toBe("Honeybee Songwriting");
    expect(state.queue.find((q) => q.id === "q-high")?.status).toBe("done");
  });

  it("handles mid-stream redirect divider and upvote re-ranking", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });

    state = studioReducer(state, {
      type: "QUEUE_UPVOTE_RESULT",
      queueItemId: "q-low",
      upvoted: true,
      upvoteCount: 9,
    });
    expect(state.queue.map((q) => q.id)).toEqual(["q-low", "q-high"]);

    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-2",
        queueItemId: "q-low",
        messageId: "msg-a2",
        userMessageId: "msg-u2",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Analyze GUTS",
      },
    });

    state = studioReducer(state, {
      type: "RUN_REDIRECTED",
      payload: {
        runId: "run-2",
        messageId: "msg-a2",
        redirectMessageId: "msg-red-1",
        byHandle: "maya",
        steer: "Simpler intuition",
        nextQueueItemId: "q-steer-1",
      },
    });

    expect(state.room?.activeRunId).toBeNull();
    expect(state.messages.find((m) => m.id === "msg-a2")?.status).toBe(
      "redirected"
    );
    const divider = state.messages.find((m) => m.id === "msg-red-1");
    expect(divider?.role).toBe("redirect");
    expect(divider?.answerText).toBe(
      '↳ Redirected by @maya: "Simpler intuition"'
    );
  });

  it("captures run errors and lastFailedQueueItemId for retry", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });
    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-3",
        queueItemId: "q-high",
        messageId: "msg-a3",
        userMessageId: "msg-u3",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Compare drivers license and deja vu",
      },
    });
    state = studioReducer(state, {
      type: "RUN_ERROR",
      payload: {
        runId: "run-3",
        messageId: "msg-a3",
        error: "Modal worker timed out",
      },
    });

    expect(state.streamError).toBe("Modal worker timed out");
    expect(state.lastFailedQueueItemId).toBe("q-high");
    expect(state.room?.activeRunId).toBeNull();
  });

  it("ignores stale RUN_DONE and RUN_ERROR when activeRunId belongs to a newer steered run", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });

    // Enqueue a steered follow-up item and start the newer run
    state = studioReducer(state, {
      type: "QUEUE_UPSERT",
      item: makeQueueItem({
        id: "q-steer-new",
        prompt: "Simpler intuition",
        status: "queued",
      }),
    });

    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-new",
        queueItemId: "q-steer-new",
        messageId: "msg-a-new",
        userMessageId: "msg-u-new",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Simpler intuition",
      },
    });

    const stateBeforeStaleDone = state;

    // Late RUN_DONE from an aborted older run must be ignored completely
    const afterStaleDone = studioReducer(stateBeforeStaleDone, {
      type: "RUN_DONE",
      payload: {
        runId: "run-old",
        messageId: "msg-a-old",
        whiteboard: {
          topic: "Stale Topic",
          invariants: ["stale"],
          lyricMotifs: ["stale motif"],
          rollingSummary: "Stale summary",
          citations: [],
        },
        citations: [],
      },
    });

    expect(afterStaleDone).toBe(stateBeforeStaleDone);
    expect(afterStaleDone.room?.activeRunId).toBe("run-new");
    expect(afterStaleDone.room?.whiteboard.topic).toBe("SOUR Tracklist");
    expect(
      afterStaleDone.messages.find((m) => m.id === "msg-a-new")?.status
    ).toBe("streaming");
    expect(
      afterStaleDone.queue.find((q) => q.id === "q-steer-new")?.status
    ).toBe("running");

    // Late RUN_ERROR from an aborted older run must also be ignored
    const afterStaleError = studioReducer(afterStaleDone, {
      type: "RUN_ERROR",
      payload: {
        runId: "run-old",
        messageId: "msg-a-old",
        error: "Aborted stale stream",
      },
    });

    expect(afterStaleError).toBe(afterStaleDone);
    expect(afterStaleError.room?.activeRunId).toBe("run-new");
    expect(afterStaleError.streamError).toBeNull();
    expect(afterStaleError.lastFailedQueueItemId).toBeNull();
    expect(
      afterStaleError.queue.find((q) => q.id === "q-steer-new")?.status
    ).toBe("running");
  });

  it("preserves redirect continuation transitions across redirect divider, steered run start, and late old-run events", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });

    // 1. Original run starts and streams partial text
    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-orig",
        queueItemId: "q-high",
        messageId: "msg-orig",
        userMessageId: "msg-u-orig",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Break down vampire bridge",
      },
    });
    state = studioReducer(state, {
      type: "TOKEN_ANSWER",
      payload: {
        runId: "run-orig",
        messageId: "msg-orig",
        delta: "Starting with the tempo shift...",
      },
    });

    // 2. Same-browser redirect marks original message redirected and inserts divider
    state = studioReducer(state, {
      type: "RUN_REDIRECTED",
      payload: {
        runId: "run-orig",
        messageId: "msg-orig",
        redirectMessageId: "msg-red-1",
        byHandle: "tester",
        steer: "Focus on piano voicings",
        nextQueueItemId: "q-steer-1",
      },
    });

    expect(state.room?.activeRunId).toBeNull();
    expect(state.messages.find((m) => m.id === "msg-orig")?.status).toBe(
      "redirected"
    );
    expect(state.queue.find((q) => q.id === "q-high")?.status).toBe(
      "redirected"
    );

    // 3. Steered continuation enqueued and immediately launched
    state = studioReducer(state, {
      type: "QUEUE_UPSERT",
      item: makeQueueItem({
        id: "q-steer-1",
        prompt: "Focus on piano voicings",
        status: "queued",
      }),
    });
    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-steered",
        queueItemId: "q-steer-1",
        messageId: "msg-steered",
        userMessageId: "msg-u-steered",
        mode: "lyric",
        authorHandle: "tester",
        prompt: "Focus on piano voicings",
      },
    });

    expect(state.room?.activeRunId).toBe("run-steered");
    expect(state.queue.find((q) => q.id === "q-steer-1")?.status).toBe(
      "running"
    );

    // 4. Late duplicate RUN_REDIRECTED from Realtime for run-orig must not clobber run-steered
    state = studioReducer(state, {
      type: "RUN_REDIRECTED",
      payload: {
        runId: "run-orig",
        messageId: "msg-orig",
        redirectMessageId: "msg-red-1",
        byHandle: "tester",
        steer: "Focus on piano voicings",
        nextQueueItemId: "q-steer-1",
      },
    });

    expect(state.room?.activeRunId).toBe("run-steered");
    expect(state.queue.find((q) => q.id === "q-steer-1")?.status).toBe(
      "running"
    );
    expect(
      state.messages.filter((m) => m.id === "msg-red-1")
    ).toHaveLength(1);

    // 5. Steered run completes cleanly
    state = studioReducer(state, {
      type: "TOKEN_ANSWER",
      payload: {
        runId: "run-steered",
        messageId: "msg-steered",
        delta: "The F major to A7 turn lifts the chorus.",
      },
    });
    state = studioReducer(state, {
      type: "RUN_DONE",
      payload: {
        runId: "run-steered",
        messageId: "msg-steered",
        whiteboard: {
          topic: "vampire Piano Voicings",
          invariants: [],
          lyricMotifs: ["F -> A7 lift"],
          rollingSummary: "Analyzed piano voicings after steer",
          citations: [],
        },
        citations: [],
      },
    });

    expect(state.room?.activeRunId).toBeNull();
    expect(state.messages.find((m) => m.id === "msg-orig")?.status).toBe(
      "redirected"
    );
    expect(state.messages.find((m) => m.id === "msg-steered")?.status).toBe(
      "completed"
    );
    expect(state.queue.find((q) => q.id === "q-steer-1")?.status).toBe("done");
  });

  it("never clobbers a richer streaming or just-completed message on stale HYDRATE_SUCCESS", () => {
    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: makeSnapshot(),
    });

    // 1. Start a live run and accumulate streaming thinking + answer tokens
    state = studioReducer(state, {
      type: "RUN_STARTED",
      payload: {
        runId: "run-live-1",
        queueItemId: "q-high",
        messageId: "msg-a-live",
        userMessageId: "msg-u-live",
        mode: "proof",
        authorHandle: "tester",
        prompt: "Prove two-pointer monotonicity",
      },
    });
    state = studioReducer(state, {
      type: "TOKEN_THINK",
      payload: {
        runId: "run-live-1",
        messageId: "msg-a-live",
        delta: "Compare left and right heights carefully.",
      },
    });
    state = studioReducer(state, {
      type: "TOKEN_ANSWER",
      payload: {
        runId: "run-live-1",
        messageId: "msg-a-live",
        delta: "Advancing the taller wall can never improve the limiting height.",
      },
    });

    // 2. Stale mid-stream DB snapshot arrives with empty streaming assistant row
    const staleMidStreamSnapshot: RoomSnapshot = {
      ...makeSnapshot(),
      room: {
        ...makeSnapshot().room,
        activeRunId: "run-live-1",
        mode: "proof",
      },
      messages: [
        {
          id: "msg-u-live",
          roomId: "room-1",
          queueItemId: "q-high",
          authorHandle: "tester",
          role: "user",
          mode: "proof",
          thinkingText: null,
          answerText: "Prove two-pointer monotonicity",
          status: "completed",
          ragCitations: [],
          createdAt: "2026-12-17T18:01:00.000Z",
          updatedAt: "2026-12-17T18:01:00.000Z",
        },
        {
          id: "msg-a-live",
          roomId: "room-1",
          queueItemId: "q-high",
          authorHandle: "honeybeeAI",
          role: "assistant",
          mode: "proof",
          thinkingText: "",
          answerText: "",
          status: "streaming",
          ragCitations: [],
          createdAt: "2026-12-17T18:01:01.000Z",
          updatedAt: "2026-12-17T18:01:01.000Z",
        },
      ],
    };

    state = studioReducer(state, {
      type: "HYDRATE_SUCCESS",
      payload: staleMidStreamSnapshot,
    });

    const streamingAssistant = state.messages.find(
      (m) => m.id === "msg-a-live"
    );
    expect(streamingAssistant?.status).toBe("streaming");
    expect(streamingAssistant?.thinkingText).toBe(
      "Compare left and right heights carefully."
    );
    expect(streamingAssistant?.answerText).toBe(
      "Advancing the taller wall can never improve the limiting height."
    );

    // 3. Local SSE stream completes with citations
    state = studioReducer(state, {
      type: "RUN_DONE",
      payload: {
        runId: "run-live-1",
        messageId: "msg-a-live",
        whiteboard: {
          topic: "Two Pointers",
          invariants: ["Shorter wall bounds area"],
          lyricMotifs: [],
          rollingSummary: "Proved greedy two-pointer elimination",
          citations: [],
        },
        citations: [
          {
            id: "cit-1",
            domain: "cp_math",
            title: "Two Pointers Invariant",
            topic: "Greedy",
            sourceUrl: "https://www.youtube.com/watch?v=example",
            similarity: 0.92,
          },
        ],
      },
    });

    // 4. Stale DB snapshot taken before persistence arrives right after RUN_DONE
    state = studioReducer(state, {
      type: "HYDRATE_SUCCESS",
      payload: staleMidStreamSnapshot,
    });

    const completedAssistant = state.messages.find(
      (m) => m.id === "msg-a-live"
    );
    expect(completedAssistant?.status).toBe("completed");
    expect(completedAssistant?.thinkingText).toBe(
      "Compare left and right heights carefully."
    );
    expect(completedAssistant?.answerText).toBe(
      "Advancing the taller wall can never improve the limiting height."
    );
    expect(completedAssistant?.ragCitations).toHaveLength(1);
    expect(state.room?.activeRunId).toBeNull();

    // 5. Navigating to a different room replaces messages cleanly
    const otherRoomSnapshot: RoomSnapshot = {
      ...makeSnapshot(),
      room: {
        ...makeSnapshot().room,
        id: "room-2",
        slug: "other-stage",
        title: "Other Stage",
      },
      messages: [],
    };
    const otherRoomState = studioReducer(state, {
      type: "HYDRATE_SUCCESS",
      payload: otherRoomSnapshot,
    });
    expect(otherRoomState.room?.id).toBe("room-2");
    expect(otherRoomState.messages).toEqual([]);
  });
});

describe("supabase browser client fallback", () => {
  it("returns null client and safe no-op channel subscription outside browser/env", () => {
    expect(getSupabaseBrowserClient()).toBeNull();
    const sub = subscribeToRoomChannel("main-stage", {
      clientId: "test-client",
      handle: null,
    });
    expect(() => sub.updateHandle("alice")).not.toThrow();
    expect(() => sub.unsubscribe()).not.toThrow();
  });
});

describe("mic lease countdown and DRIVER_CHANGED / HYDRATE_SUCCESS", () => {
  it("preserves activeDriverExpiresAt across HYDRATE_SUCCESS and DRIVER_CHANGED", () => {
    const expiresAt = "2026-12-18T12:03:00.000Z";
    const snapshot = makeSnapshot();
    snapshot.room.activeDriverId = "user-2";
    snapshot.room.activeDriverHandle = "maya";
    snapshot.room.activeDriverExpiresAt = expiresAt;

    let state = studioReducer(initialStudioState, {
      type: "HYDRATE_SUCCESS",
      payload: snapshot,
    });
    expect(state.room?.activeDriverHandle).toBe("maya");
    expect(state.room?.activeDriverExpiresAt).toBe(expiresAt);

    const nextExpiresAt = "2026-12-18T12:06:00.000Z";
    state = studioReducer(state, {
      type: "DRIVER_CHANGED",
      payload: {
        activeDriverId: "user-1",
        activeDriverHandle: "tester",
        activeDriverExpiresAt: nextExpiresAt,
      },
    });
    expect(state.room?.activeDriverId).toBe("user-1");
    expect(state.room?.activeDriverHandle).toBe("tester");
    expect(state.room?.activeDriverExpiresAt).toBe(nextExpiresAt);

    state = studioReducer(state, {
      type: "DRIVER_CHANGED",
      payload: {
        activeDriverId: null,
        activeDriverHandle: null,
        activeDriverExpiresAt: null,
      },
    });
    expect(state.room?.activeDriverHandle).toBeNull();
    expect(state.room?.activeDriverExpiresAt).toBeNull();
  });

  it("computes and formats 3-minute mic countdown cleanly", () => {
    const nowMs = Date.parse("2026-12-18T12:00:00.000Z");
    expect(
      formatCountdownMmSs(
        getRemainingMicSeconds("2026-12-18T12:03:00.000Z", nowMs)
      )
    ).toBe("3:00");
    expect(
      formatCountdownMmSs(
        getRemainingMicSeconds("2026-12-18T12:01:05.000Z", nowMs)
      )
    ).toBe("1:05");
    expect(
      getRemainingMicSeconds("2026-12-18T11:59:59.000Z", nowMs)
    ).toBe(0);
  });
});

describe("v7 pure Olivia Rodrigo & music UI invariants", () => {
  it("contains zero Proof Mode / math UI references across studio UI components and layout", () => {
    const studioDir = path.resolve(process.cwd(), "src/components/studio");
    const uiFiles = fs
      .readdirSync(studioDir)
      .filter((name) => name.endsWith(".tsx"));
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/layout.tsx"),
      "utf8"
    );

    expect(uiFiles.length).toBeGreaterThan(0);
    for (const fileName of uiFiles) {
      const source = fs.readFileSync(path.join(studioDir, fileName), "utf8");
      expect(source).not.toContain("Proof Mode");
      expect(source).not.toContain("Proof Invariants");
      expect(source).not.toContain("PROOF INVARIANTS");
      expect(source).not.toContain("Lyric Motifs");
      expect(source).not.toContain("olivia_math");
      expect(source).not.toContain("rehypeKatex");
      expect(source).not.toContain("remarkMath");
      expect(source).not.toContain("Number Theory");
      expect(source).not.toContain("Container With Most Water");
    }

    expect(layoutSrc).toContain("Olivia Rodrigo & Music Multiplayer AI Studio");
    expect(layoutSrc).not.toContain("Proof Mode");
    expect(layoutSrc).not.toContain("katex");
  });

  it("removes Proof Mode toggles from StudioHeader and CreateRoomModal and renders music-only UI copy", () => {
    const headerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioHeader.tsx"),
      "utf8"
    );
    const createRoomSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/CreateRoomModal.tsx"),
      "utf8"
    );
    const liveStageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/LiveStage.tsx"),
      "utf8"
    );
    const redirectDockSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/RedirectDock.tsx"),
      "utf8"
    );
    const queuePanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/QueuePanel.tsx"),
      "utf8"
    );
    const whiteboardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/WhiteboardRail.tsx"),
      "utf8"
    );

    expect(headerSrc).not.toContain("Lyric Mode");
    expect(headerSrc).not.toContain("Proof Mode");
    expect(headerSrc).toContain("Listen");
    expect(headerSrc).toContain("Telegram Bot");
    expect(headerSrc).toContain("Rooms");

    expect(createRoomSrc).not.toContain("Starting Mode");
    expect(createRoomSrc).not.toContain("Proof Mode");
    expect(createRoomSrc).toContain('mode: "lyric"');

    expect(liveStageSrc).toContain("SOUR");
    expect(liveStageSrc).toContain("GUTS");
    expect(liveStageSrc).toContain("you seem pretty sad for a girl so in love");
    expect(liveStageSrc).not.toContain("Zero-Code Math Intuition");

    expect(redirectDockSrc).toContain("More emotional depth");
    expect(redirectDockSrc).toContain("Write a bridge");
    expect(redirectDockSrc).toContain("Compare eras");
    expect(redirectDockSrc).toContain("Shorten");
    expect(redirectDockSrc).toContain("Make it punchier");

    expect(queuePanelSrc).toContain(
      "Ask about a song, lyric, album, or write a verse..."
    );

    expect(whiteboardSrc).toContain("CURRENT TOPIC");
    expect(whiteboardSrc).toContain("ROLLING MEMORY");
    expect(whiteboardSrc).not.toContain("PROOF INVARIANTS");
  });
});

describe("v3 prompt limits, 422 alerts, and Telegram bot link wiring", () => {
  it("enforces 1200-char prompt limit and 600-char steer limit across RedirectDock, QueuePanel, and StudioShell", () => {
    const redirectDockSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/RedirectDock.tsx"),
      "utf8"
    );
    const queuePanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/QueuePanel.tsx"),
      "utf8"
    );
    const studioShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioShell.tsx"),
      "utf8"
    );

    expect(redirectDockSrc).toContain("> 1200");
    expect(redirectDockSrc).toContain("/1200");
    expect(redirectDockSrc).toContain("> 600");
    expect(redirectDockSrc).toContain("/600");
    expect(redirectDockSrc).toContain("queueError");
    expect(redirectDockSrc).toContain('role="alert"');
    expect(redirectDockSrc).not.toContain("> 500");
    expect(redirectDockSrc).not.toContain("/500");

    expect(queuePanelSrc).toContain("> 1200");
    expect(queuePanelSrc).toContain("/1200");
    expect(queuePanelSrc).toContain('role="alert"');
    expect(queuePanelSrc).not.toContain("> 500");
    expect(queuePanelSrc).not.toContain("/500");

    expect(studioShellSrc).toContain("trimmed.length > 1200");
    expect(studioShellSrc).toContain("cleaned.length > 600");
    expect(studioShellSrc).toContain("queueError={railQueueError}");
    expect(studioShellSrc).not.toContain("> 500");
  });

  it("wires public TELEGRAM_BOT_USERNAME from server pages into StudioHeader https://t.me/ links without leaking secrets", () => {
    const homeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/page.tsx"),
      "utf8"
    );
    const roomSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/room/[slug]/page.tsx"),
      "utf8"
    );
    const headerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioHeader.tsx"),
      "utf8"
    );

    for (const pageSrc of [homeSrc, roomSrc]) {
      expect(pageSrc).toContain("TELEGRAM_BOT_USERNAME");
      expect(pageSrc).toContain("telegramBotUsername={telegramBotUsername}");
      expect(pageSrc).not.toContain("TELEGRAM_BOT_TOKEN");
      expect(pageSrc).not.toContain("TELEGRAM_WEBHOOK_SECRET");
    }

    expect(headerSrc).toContain("telegramBotUsername");
    expect(headerSrc).toContain("https://t.me/${cleanBot}");
    expect(headerSrc).toContain("Telegram Bot");
    expect(headerSrc).toContain('role="menuitem"');
  });
});

describe("v4 mobile scroll-to-bottom and bounded 100dvh viewport", () => {
  it("locks StudioShell mobile viewport to h-[100dvh] overflow-hidden, flows mobile nav as shrink-0, and passes isVisible to LiveStage", () => {
    const studioShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioShell.tsx"),
      "utf8"
    );

    expect(studioShellSrc).toContain(
      "flex h-[100dvh] flex-col overflow-hidden bg-canvas text-ink-primary md:h-screen"
    );
    expect(studioShellSrc).toContain(
      "mx-auto flex w-full max-w-[1600px] min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4 md:grid md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-[minmax(0,1fr)] md:gap-4"
    );
    expect(studioShellSrc).not.toContain("pb-20");
    expect(studioShellSrc).not.toContain("md:h-[calc(100vh-68px)]");
    expect(studioShellSrc).not.toContain("fixed inset-x-0 bottom-0");
    expect(studioShellSrc).toContain(
      "shrink-0 z-40 grid grid-cols-2 border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    );
    expect(studioShellSrc).toContain('isVisible={mobileTab === "stage"}');
    expect(studioShellSrc).toContain(
      'mobileTab === "queue" ? "flex flex-1" : "hidden md:flex"'
    );
  });

  it("auto-scrolls LiveStage on hydration/visibility transitions using requestAnimationFrame and keeps QueuePanel scrollable", () => {
    const liveStageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/LiveStage.tsx"),
      "utf8"
    );
    const queuePanelSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/QueuePanel.tsx"),
      "utf8"
    );

    expect(liveStageSrc).toContain("isVisible?: boolean;");
    expect(liveStageSrc).toContain("isVisible = true");
    expect(liveStageSrc).toContain("wasHydratingRef");
    expect(liveStageSrc).toContain("wasVisibleRef");
    expect(liveStageSrc).toContain("requestAnimationFrame");
    expect(liveStageSrc).toContain("cancelAnimationFrame");
    expect(liveStageSrc).toContain("isHydrating");
    expect(liveStageSrc).toContain("isVisible");

    expect(queuePanelSrc).toContain("min-h-0 flex-1");
    expect(queuePanelSrc).toContain("overflow-y-auto");
  });
});

describe("v5 Apple Music 30s preview player and reactive Studio Glow", () => {
  it("defines honeybee-song-glow, stage-song-glow, card-song-glow, and animate-eq-bar in globals.css", () => {
    const cssSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8"
    );

    expect(cssSrc).toContain("@keyframes honeybee-song-glow");
    expect(cssSrc).toContain(".stage-song-glow");
    expect(cssSrc).toContain(".card-song-glow");
    expect(cssSrc).toContain(".animate-eq-bar");
    expect(cssSrc).toContain("rgba(226, 164, 59");
  });

  it("implements single-audio useMusicPlayer hook and accessible MusicPreviewDrawer with curated chips", () => {
    const hookSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/useMusicPlayer.ts"),
      "utf8"
    );
    const drawerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/MusicPreviewDrawer.tsx"),
      "utf8"
    );

    expect(hookSrc).toContain("export function useMusicPlayer");
    expect(hookSrc).toContain("new Audio()");
    expect(hookSrc).toContain("timeupdate");
    expect(hookSrc).toContain("loadedmetadata");

    expect(drawerSrc).toContain('role="dialog"');
    expect(drawerSrc).toContain('aria-modal="true"');
    expect(drawerSrc).toContain("Search Olivia Rodrigo songs...");
    expect(drawerSrc).toContain("browse=1&oliviaOnly=1");
    expect(drawerSrc).toContain("q=Olivia+Rodrigo+SOUR&oliviaOnly=1");
    expect(drawerSrc).toContain("q=Olivia+Rodrigo+GUTS&oliviaOnly=1");
    expect(drawerSrc).toContain("q=Olivia+Rodrigo+so+american&oliviaOnly=1");
    expect(drawerSrc).toContain("Top Hits");
    expect(drawerSrc).toContain("All-American");
    expect(drawerSrc).toContain("animate-eq-bar");
  });

  it("wires Listen button in StudioHeader, reactive Suggested Listen Card in LiveStage, and Now Playing bar in StudioShell", () => {
    const headerSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioHeader.tsx"),
      "utf8"
    );
    const liveStageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/LiveStage.tsx"),
      "utf8"
    );
    const studioShellSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/studio/StudioShell.tsx"),
      "utf8"
    );

    expect(headerSrc).toContain("onOpenMusicDrawer");
    expect(headerSrc).toContain("Listen");
    expect(headerSrc).toContain("Telegram Bot");

    expect(liveStageSrc).toContain("stage-song-glow border-lyric/60");
    expect(liveStageSrc).toContain("card-song-glow");
    expect(liveStageSrc).toContain("HIT PLAY · APPLE MUSIC 30S PREVIEW");
    expect(liveStageSrc).toContain("Hit Play");
    expect(liveStageSrc).toContain("suggestedTracks");

    expect(studioShellSrc).toContain("useMusicPlayer");
    expect(studioShellSrc).toContain("detectMentionedOliviaTracks");
    expect(studioShellSrc).toContain("/api/music/search?track=");
    expect(studioShellSrc).toContain("MusicPreviewDrawer");
    expect(studioShellSrc).toContain("Open Library");
  });
});