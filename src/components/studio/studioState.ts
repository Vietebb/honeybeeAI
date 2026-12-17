import type {
  DriverChangedEvent,
  HoneybeeMode,
  QueueItemDTO,
  QueueUpdatedEvent,
  RoomDetail,
  RoomMessage,
  RoomSnapshot,
  RunDoneEvent,
  RunErrorEvent,
  RunRedirectedEvent,
  RunStartedEvent,
  RunWakingEvent,
  SessionUser,
  TokenDeltaEvent,
  WhiteboardState,
} from "./types";

export interface ParsedSseEvent {
  event: string;
  data: unknown;
}

export function createSseBufferParser() {
  let buffer = "";

  function parseBlock(block: string): ParsedSseEvent | null {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return null;
    const rawData = dataLines.join("\n");
    try {
      return { event: eventName, data: JSON.parse(rawData) };
    } catch {
      return { event: eventName, data: rawData };
    }
  }

  return {
    feed(chunk: string): ParsedSseEvent[] {
      buffer += chunk;
      const events: ParsedSseEvent[] = [];
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        const parsed = parseBlock(part);
        if (parsed) events.push(parsed);
      }
      return events;
    },
    flush(): ParsedSseEvent[] {
      if (!buffer.trim()) {
        buffer = "";
        return [];
      }
      const parsed = parseBlock(buffer);
      buffer = "";
      return parsed ? [parsed] : [];
    },
  };
}

export function sortQueueItems(items: QueueItemDTO[]): QueueItemDTO[] {
  return [...items].sort((a, b) => {
    if (a.status === "running" && b.status !== "running") return -1;
    if (b.status === "running" && a.status !== "running") return 1;
    if (b.upvoteCount !== a.upvoteCount) {
      return b.upvoteCount - a.upvoteCount;
    }
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
}

export function getActiveQueueItems(items: QueueItemDTO[]): QueueItemDTO[] {
  return sortQueueItems(
    items.filter((item) => item.status === "queued" || item.status === "running")
  );
}

export function formatRedirectDivider(byHandle: string, steer: string): string {
  const cleanHandle = byHandle.replace(/^@+/, "");
  return `↳ Redirected by @${cleanHandle}: "${steer.trim()}"`;
}

export function isValidHandle(handle: string): boolean {
  return /^[a-zA-Z0-9_]{2,24}$/.test(handle.trim());
}

export function isValidRoomSlug(slug: string): boolean {
  return /^[a-z0-9-]{2,48}$/.test(slug.trim());
}

export function getRemainingMicSeconds(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now()
): number {
  if (!expiresAt) return 0;
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return 0;
  return Math.max(0, Math.ceil((expiresMs - nowMs) / 1000));
}

export function formatCountdownMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export interface StudioState {
  room: RoomDetail | null;
  messages: RoomMessage[];
  queue: QueueItemDTO[];
  viewer: SessionUser | null;
  presenceCount: number;
  wakingMessage: string | null;
  streamError: string | null;
  lastFailedQueueItemId: string | null;
  isHydrating: boolean;
  loadError: string | null;
}

export const initialStudioState: StudioState = {
  room: null,
  messages: [],
  queue: [],
  viewer: null,
  presenceCount: 1,
  wakingMessage: null,
  streamError: null,
  lastFailedQueueItemId: null,
  isHydrating: true,
  loadError: null,
};

export type StudioAction =
  | { type: "HYDRATE_START" }
  | { type: "HYDRATE_SUCCESS"; payload: RoomSnapshot }
  | { type: "HYDRATE_ERROR"; error: string }
  | { type: "SET_VIEWER"; viewer: SessionUser | null }
  | { type: "SET_PRESENCE_COUNT"; count: number }
  | { type: "MODE_CHANGED"; mode: HoneybeeMode }
  | { type: "DRIVER_CHANGED"; payload: DriverChangedEvent }
  | { type: "WHITEBOARD_UPDATED"; whiteboard: WhiteboardState }
  | { type: "QUEUE_UPSERT"; item: QueueItemDTO }
  | { type: "QUEUE_SYNC"; payload: QueueUpdatedEvent }
  | {
      type: "QUEUE_UPVOTE_RESULT";
      queueItemId: string;
      upvoted: boolean;
      upvoteCount: number;
    }
  | { type: "RUN_STARTED"; payload: RunStartedEvent }
  | { type: "RUN_WAKING"; payload: RunWakingEvent }
  | { type: "TOKEN_THINK"; payload: TokenDeltaEvent }
  | { type: "TOKEN_ANSWER"; payload: TokenDeltaEvent }
  | { type: "RUN_REDIRECTED"; payload: RunRedirectedEvent }
  | { type: "RUN_DONE"; payload: RunDoneEvent }
  | { type: "RUN_ERROR"; payload: RunErrorEvent }
  | { type: "CLEAR_STREAM_ERROR" };

function isTerminalMessageStatus(status: RoomMessage["status"]): boolean {
  return status === "completed" || status === "redirected" || status === "error";
}

function mergeHydratedMessages(
  existing: RoomMessage[],
  incoming: RoomMessage[],
  roomId: string
): { messages: RoomMessage[]; preservedTerminalOverStaleStreaming: boolean } {
  const existingById = new Map(existing.map((m) => [m.id, m]));
  const incomingIds = new Set<string>();
  let preservedTerminalOverStaleStreaming = false;

  const merged = incoming.map((remote) => {
    incomingIds.add(remote.id);
    const local = existingById.get(remote.id);
    if (!local) return remote;

    const localThinking = local.thinkingText ?? "";
    const remoteThinking = remote.thinkingText ?? "";
    const localAnswer = local.answerText ?? "";
    const remoteAnswer = remote.answerText ?? "";

    const localAheadStatus =
      isTerminalMessageStatus(local.status) && remote.status === "streaming";
    const localRicherThinking = localThinking.length > remoteThinking.length;
    const localRicherAnswer = localAnswer.length > remoteAnswer.length;
    const localRicherCitations =
      local.ragCitations.length > remote.ragCitations.length;

    if (localAheadStatus) {
      preservedTerminalOverStaleStreaming = true;
    }

    if (
      !localAheadStatus &&
      !localRicherThinking &&
      !localRicherAnswer &&
      !localRicherCitations
    ) {
      return remote;
    }

    return {
      ...remote,
      thinkingText: localRicherThinking
        ? local.thinkingText
        : remote.thinkingText,
      answerText: localRicherAnswer ? local.answerText : remote.answerText,
      status: localAheadStatus ? local.status : remote.status,
      ragCitations: localRicherCitations
        ? local.ragCitations
        : remote.ragCitations,
      updatedAt: localAheadStatus ? local.updatedAt : remote.updatedAt,
    };
  });

  // Preserve local messages for the same room that haven't appeared in a stale snapshot yet
  for (const local of existing) {
    if (local.roomId === roomId && !incomingIds.has(local.id)) {
      merged.push(local);
    }
  }

  return { messages: merged, preservedTerminalOverStaleStreaming };
}

export function studioReducer(
  state: StudioState,
  action: StudioAction
): StudioState {
  switch (action.type) {
    case "HYDRATE_START":
      return { ...state, isHydrating: true, loadError: null };

    case "HYDRATE_SUCCESS": {
      const { room, messages, queue, viewer } = action.payload;
      const isSameRoom = !state.room || state.room.id === room.id;

      if (!isSameRoom) {
        return {
          ...state,
          room,
          messages,
          queue: sortQueueItems(queue),
          viewer,
          isHydrating: false,
          loadError: null,
        };
      }

      const {
        messages: mergedMessages,
        preservedTerminalOverStaleStreaming,
      } = mergeHydratedMessages(state.messages, messages, room.id);

      const hasActiveStreamingMessage = mergedMessages.some(
        (m) => m.status === "streaming"
      );
      const nextRoom: RoomDetail =
        preservedTerminalOverStaleStreaming &&
        !hasActiveStreamingMessage &&
        state.room?.activeRunId === null
          ? { ...room, activeRunId: null }
          : room;

      return {
        ...state,
        room: nextRoom,
        messages: mergedMessages,
        queue: sortQueueItems(queue),
        viewer,
        isHydrating: false,
        loadError: null,
      };
    }

    case "HYDRATE_ERROR":
      return {
        ...state,
        isHydrating: false,
        loadError: action.error,
      };

    case "SET_VIEWER":
      return { ...state, viewer: action.viewer };

    case "SET_PRESENCE_COUNT":
      return { ...state, presenceCount: Math.max(1, action.count) };

    case "MODE_CHANGED":
      if (!state.room) return state;
      return {
        ...state,
        room: { ...state.room, mode: action.mode },
      };

    case "DRIVER_CHANGED":
      if (!state.room) return state;
      return {
        ...state,
        room: {
          ...state.room,
          activeDriverId: action.payload.activeDriverId,
          activeDriverHandle: action.payload.activeDriverHandle,
          activeDriverExpiresAt: action.payload.activeDriverExpiresAt ?? null,
        },
      };

    case "WHITEBOARD_UPDATED":
      if (!state.room) return state;
      return {
        ...state,
        room: { ...state.room, whiteboard: action.whiteboard },
      };

    case "QUEUE_UPSERT": {
      const exists = state.queue.some((item) => item.id === action.item.id);
      const next = exists
        ? state.queue.map((item) =>
            item.id === action.item.id ? action.item : item
          )
        : [...state.queue, action.item];
      return { ...state, queue: sortQueueItems(next) };
    }

    case "QUEUE_SYNC": {
      const { queue, item, queueItemId, upvoteCount } = action.payload;
      if (Array.isArray(queue)) {
        return { ...state, queue: sortQueueItems(queue) };
      }
      if (item) {
        const exists = state.queue.some((q) => q.id === item.id);
        const next = exists
          ? state.queue.map((q) =>
              q.id === item.id ? { ...item, hasUpvoted: q.hasUpvoted } : q
            )
          : [...state.queue, item];
        return { ...state, queue: sortQueueItems(next) };
      }
      if (queueItemId && typeof upvoteCount === "number") {
        return {
          ...state,
          queue: sortQueueItems(
            state.queue.map((q) =>
              q.id === queueItemId ? { ...q, upvoteCount } : q
            )
          ),
        };
      }
      return state;
    }

    case "QUEUE_UPVOTE_RESULT":
      return {
        ...state,
        queue: sortQueueItems(
          state.queue.map((q) =>
            q.id === action.queueItemId
              ? {
                  ...q,
                  hasUpvoted: action.upvoted,
                  upvoteCount: action.upvoteCount,
                }
              : q
          )
        ),
      };

    case "RUN_STARTED": {
      const {
        runId,
        queueItemId,
        messageId,
        userMessageId,
        mode,
        authorHandle,
        prompt,
      } = action.payload;
      const roomId = state.room?.id ?? "";
      const nowIso = new Date().toISOString();
      const nextMessages = [...state.messages];

      if (
        userMessageId &&
        !nextMessages.some((m) => m.id === userMessageId)
      ) {
        nextMessages.push({
          id: userMessageId,
          roomId,
          queueItemId,
          authorHandle,
          role: "user",
          mode,
          thinkingText: null,
          answerText: prompt,
          status: "completed",
          ragCitations: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      if (!nextMessages.some((m) => m.id === messageId)) {
        nextMessages.push({
          id: messageId,
          roomId,
          queueItemId,
          authorHandle: "honeybeeAI",
          role: "assistant",
          mode,
          thinkingText: "",
          answerText: "",
          status: "streaming",
          ragCitations: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      return {
        ...state,
        room: state.room
          ? { ...state.room, activeRunId: runId, mode }
          : state.room,
        messages: nextMessages,
        queue: sortQueueItems(
          state.queue.map((q) =>
            q.id === queueItemId ? { ...q, status: "running" } : q
          )
        ),
        wakingMessage: null,
        streamError: null,
        lastFailedQueueItemId: null,
      };
    }

    case "RUN_WAKING":
      return {
        ...state,
        wakingMessage:
          action.payload.message || "Waking honeybeeAI GPU worker on Modal...",
      };

    case "TOKEN_THINK": {
      const { messageId, delta } = action.payload;
      if (!delta) return state;
      return {
        ...state,
        wakingMessage: null,
        messages: state.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                thinkingText: (m.thinkingText ?? "") + delta,
                status: "streaming",
              }
            : m
        ),
      };
    }

    case "TOKEN_ANSWER": {
      const { messageId, delta } = action.payload;
      if (!delta) return state;
      return {
        ...state,
        wakingMessage: null,
        messages: state.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                answerText: m.answerText + delta,
                status: "streaming",
              }
            : m
        ),
      };
    }

    case "RUN_REDIRECTED": {
      const { runId, messageId, redirectMessageId, byHandle, steer } =
        action.payload;
      const roomId = state.room?.id ?? "";
      const nowIso = new Date().toISOString();
      const isMatchingActiveRun =
        !state.room?.activeRunId || runId === state.room.activeRunId;

      const updatedMessages = state.messages.map((m) =>
        m.id === messageId ? { ...m, status: "redirected" as const } : m
      );

      if (!updatedMessages.some((m) => m.id === redirectMessageId)) {
        updatedMessages.push({
          id: redirectMessageId,
          roomId,
          queueItemId: null,
          authorHandle: byHandle,
          role: "redirect",
          mode: state.room?.mode ?? "lyric",
          thinkingText: null,
          answerText: formatRedirectDivider(byHandle, steer),
          status: "completed",
          ragCitations: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      return {
        ...state,
        room:
          state.room && isMatchingActiveRun
            ? { ...state.room, activeRunId: null }
            : state.room,
        messages: updatedMessages,
        queue: isMatchingActiveRun
          ? state.queue.map((q) =>
              q.status === "running" ? { ...q, status: "redirected" } : q
            )
          : state.queue,
        wakingMessage: isMatchingActiveRun ? null : state.wakingMessage,
      };
    }

    case "RUN_DONE": {
      const { runId, messageId, whiteboard, citations } = action.payload;
      if (state.room?.activeRunId && runId !== state.room.activeRunId) {
        return state;
      }
      return {
        ...state,
        room: state.room
          ? {
              ...state.room,
              activeRunId: null,
              whiteboard,
            }
          : state.room,
        messages: state.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                status: "completed",
                ragCitations: citations,
              }
            : m
        ),
        queue: state.queue.map((q) =>
          q.status === "running" ? { ...q, status: "done" } : q
        ),
        wakingMessage: null,
        streamError: null,
      };
    }

    case "RUN_ERROR": {
      const { runId, messageId, error } = action.payload;
      if (state.room?.activeRunId && runId !== state.room.activeRunId) {
        return state;
      }
      const runningItem = state.queue.find((q) => q.status === "running");
      return {
        ...state,
        room: state.room ? { ...state.room, activeRunId: null } : state.room,
        messages: messageId
          ? state.messages.map((m) =>
              m.id === messageId ? { ...m, status: "error" } : m
            )
          : state.messages,
        queue: state.queue.map((q) =>
          q.status === "running" ? { ...q, status: "failed" } : q
        ),
        wakingMessage: null,
        streamError: error,
        lastFailedQueueItemId: runningItem?.id ?? null,
      };
    }

    case "CLEAR_STREAM_ERROR":
      return {
        ...state,
        streamError: null,
        lastFailedQueueItemId: null,
      };

    default:
      return state;
  }
}