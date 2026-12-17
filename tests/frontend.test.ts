import { describe, expect, it } from "vitest";
import {
  createSseBufferParser,
  formatRedirectDivider,
  getActiveQueueItems,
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

    expect(isValidRoomSlug("dp-guts-night")).toBe(true);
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
        mode: "proof",
        authorHandle: "tester",
        prompt: "Prove two pointers invariant",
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
        mode: "proof",
        authorHandle: "tester",
        prompt: "Prove two pointers invariant",
      },
    });
    expect(state.messages).toHaveLength(2);

    state = studioReducer(state, {
      type: "TOKEN_THINK",
      payload: { runId: "run-1", messageId: "msg-a1", delta: "Check monotonicity. " },
    });
    state = studioReducer(state, {
      type: "TOKEN_ANSWER",
      payload: { runId: "run-1", messageId: "msg-a1", delta: "Move the shorter wall." },
    });

    const assistantMsg = state.messages.find((m) => m.id === "msg-a1");
    expect(assistantMsg?.thinkingText).toBe("Check monotonicity. ");
    expect(assistantMsg?.answerText).toBe("Move the shorter wall.");

    state = studioReducer(state, {
      type: "RUN_DONE",
      payload: {
        runId: "run-1",
        messageId: "msg-a1",
        whiteboard: {
          topic: "Two Pointers",
          invariants: ["Shorter boundary limits area"],
          lyricMotifs: [],
          rollingSummary: "Proved two pointers invariant",
          citations: [],
        },
        citations: [],
      },
    });
    expect(state.room?.activeRunId).toBeNull();
    expect(state.room?.whiteboard.invariants).toEqual([
      "Shorter boundary limits area",
    ]);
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
        mode: "proof",
        authorHandle: "tester",
        prompt: "Explain binary search",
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