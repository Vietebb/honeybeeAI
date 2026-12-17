"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ListOrdered, Pin, Radio } from "lucide-react";
import {
  subscribeToRoomChannel,
  type RoomChannelSubscription,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { CreateRoomModal } from "./CreateRoomModal";
import { HandleAuthModal } from "./HandleAuthModal";
import { LiveStage } from "./LiveStage";
import { QueuePanel } from "./QueuePanel";
import { RedirectDock } from "./RedirectDock";
import { StudioHeader } from "./StudioHeader";
import {
  createSseBufferParser,
  initialStudioState,
  studioReducer,
} from "./studioState";
import type {
  HoneybeeMode,
  QueueItemDTO,
  RoomSnapshot,
  RunDoneEvent,
  RunErrorEvent,
  RunRedirectedEvent,
  RunStartedEvent,
  RunWakingEvent,
  SessionUser,
  TokenDeltaEvent,
} from "./types";
import { WhiteboardRail } from "./WhiteboardRail";

interface StudioShellProps {
  slug: string;
}

type MobileTab = "stage" | "queue" | "board";
type TabletRightTab = "queue" | "board";

export function StudioShell({ slug }: StudioShellProps) {
  const [state, dispatch] = useReducer(studioReducer, initialStudioState);

  const [mobileTab, setMobileTab] = useState<MobileTab>("stage");
  const [tabletTab, setTabletTab] = useState<TabletRightTab>("queue");

  // Preserved user drafts
  const [promptDraft, setPromptDraft] = useState("");
  const [promptModeOverride, setPromptModeOverride] =
    useState<HoneybeeMode | null>(null);
  const [steerDraft, setSteerDraft] = useState("");

  // Pending & inline error states
  const [isModePending, setIsModePending] = useState(false);
  const [isQueuePending, setIsQueuePending] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [upvotingId, setUpvotingId] = useState<string | null>(null);
  const [isRunPending, setIsRunPending] = useState(false);
  const [isRedirectPending, setIsRedirectPending] = useState(false);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const [isHandoffPending, setIsHandoffPending] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);

  // Modals
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isCreateRoomOpen, setIsCreateRoomOpen] = useState(false);

  const clientIdRef = useRef<string>("");
  const viewerHandleRef = useRef<string | null>(null);
  viewerHandleRef.current = state.viewer?.handle ?? null;
  const activeStreamingMessageIdRef = useRef<string | null>(null);
  activeStreamingMessageIdRef.current =
    state.messages.find((m) => m.status === "streaming")?.id ?? null;
  const channelRef = useRef<RoomChannelSubscription | null>(null);
  const sseActiveRef = useRef(false);
  const sseAbortRef = useRef<AbortController | null>(null);
  const runPendingRef = useRef(false);
  const runTokenRef = useRef(0);

  const hydrateRoom = useCallback(
    async (silent = false) => {
      if (!silent) {
        dispatch({ type: "HYDRATE_START" });
      }
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(slug)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(
            res.status === 404
              ? `Room "/${slug}" was not found.`
              : (data.error ?? "Failed to load studio room.")
          );
        }
        const snapshot = (await res.json()) as RoomSnapshot;
        if (silent && sseActiveRef.current) {
          dispatch({ type: "QUEUE_SYNC", payload: { queue: snapshot.queue } });
          return;
        }
        dispatch({ type: "HYDRATE_SUCCESS", payload: snapshot });
      } catch (err) {
        if (!silent) {
          dispatch({
            type: "HYDRATE_ERROR",
            error:
              err instanceof Error
                ? err.message
                : "Unable to connect to honeybeeAI studio.",
          });
        }
      }
    },
    [slug]
  );

  const refreshQueueOnly = useCallback(async () => {
    const token = runTokenRef.current;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(slug)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const snapshot = (await res.json()) as RoomSnapshot;
      if (sseActiveRef.current && runTokenRef.current === token) {
        dispatch({ type: "QUEUE_SYNC", payload: { queue: snapshot.queue } });
      }
    } catch {
      // Non-fatal background queue sync; terminal run event or next sync reconciles.
    }
  }, [slug]);

  useEffect(() => {
    void hydrateRoom(false);
  }, [hydrateRoom]);

  useEffect(() => {
    if (!clientIdRef.current) {
      clientIdRef.current =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `hb_${Math.random().toString(36).slice(2, 12)}`;
    }

    const sub = subscribeToRoomChannel(slug, {
      clientId: clientIdRef.current,
      handle: viewerHandleRef.current,
      onPresenceCount: (count) =>
        dispatch({ type: "SET_PRESENCE_COUNT", count }),
      onRunStarted: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "RUN_STARTED", payload });
      },
      onRunWaking: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "RUN_WAKING", payload });
      },
      onTokenThink: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "TOKEN_THINK", payload });
      },
      onTokenAnswer: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "TOKEN_ANSWER", payload });
      },
      onRunRedirected: (payload) => {
        dispatch({ type: "RUN_REDIRECTED", payload });
      },
      onRunDone: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "RUN_DONE", payload });
      },
      onRunError: (payload) => {
        if (sseActiveRef.current) return;
        dispatch({ type: "RUN_ERROR", payload });
      },
      onQueueUpdated: (payload) => {
        if (payload.queue || payload.item || payload.queueItemId) {
          dispatch({ type: "QUEUE_SYNC", payload });
        } else if (sseActiveRef.current) {
          void refreshQueueOnly();
        } else {
          void hydrateRoom(true);
        }
      },
      onModeChanged: (payload) => {
        dispatch({ type: "MODE_CHANGED", mode: payload.mode });
      },
      onWhiteboardUpdated: (payload) => {
        dispatch({ type: "WHITEBOARD_UPDATED", whiteboard: payload.whiteboard });
      },
      onDriverChanged: (payload) => {
        dispatch({ type: "DRIVER_CHANGED", payload });
      },
    });

    channelRef.current = sub;
    return () => {
      sub.unsubscribe();
      channelRef.current = null;
    };
  }, [slug, hydrateRoom, refreshQueueOnly]);

  useEffect(() => {
    channelRef.current?.updateHandle(state.viewer?.handle ?? null);
  }, [state.viewer]);

  const openAuthPrompt = useCallback((notice: string) => {
    setAuthNotice(notice);
    setIsAuthOpen(true);
  }, []);

  const handleSwitchMode = useCallback(
    async (nextMode: HoneybeeMode) => {
      if (!state.room || state.room.mode === nextMode || isModePending) return;
      setIsModePending(true);
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(slug)}/mode`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: nextMode }),
          }
        );
        if (res.status === 401) {
          openAuthPrompt(
            "Claim a studio handle to switch between Lyric Mode and Proof Mode."
          );
          return;
        }
        if (res.ok) {
          dispatch({ type: "MODE_CHANGED", mode: nextMode });
        }
      } finally {
        setIsModePending(false);
      }
    },
    [state.room, isModePending, slug, openAuthPrompt]
  );

  const handleSubmitPrompt = useCallback(async () => {
    const trimmed = promptDraft.trim();
    if (!trimmed || trimmed.length > 500 || isQueuePending) return;

    setIsQueuePending(true);
    setQueueError(null);
    try {
      const modeToSend = promptModeOverride ?? state.room?.mode ?? "lyric";
      const res = await fetch(
        `/api/rooms/${encodeURIComponent(slug)}/queue`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: trimmed, mode: modeToSend }),
        }
      );

      if (res.status === 401) {
        openAuthPrompt(
          "Claim a handle to add your prompt to the live queue — your draft is preserved."
        );
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        item?: QueueItemDTO;
        error?: string;
      };

      if (!res.ok || !data.item) {
        setQueueError(data.error ?? "Unable to add prompt to queue.");
        return;
      }

      dispatch({ type: "QUEUE_UPSERT", item: data.item });
      setPromptDraft("");
      setPromptModeOverride(null);
    } catch {
      setQueueError(
        "Network error submitting prompt. Your draft is safe — try again."
      );
    } finally {
      setIsQueuePending(false);
    }
  }, [
    promptDraft,
    promptModeOverride,
    state.room?.mode,
    isQueuePending,
    slug,
    openAuthPrompt,
  ]);

  const handleToggleUpvote = useCallback(
    async (queueItemId: string) => {
      if (upvotingId) return;
      setUpvotingId(queueItemId);
      setQueueError(null);
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(slug)}/upvote`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ queueItemId }),
          }
        );

        if (res.status === 401) {
          openAuthPrompt("Claim a handle to upvote queued prompts.");
          return;
        }

        const data = (await res.json().catch(() => ({}))) as {
          queueItemId?: string;
          upvoted?: boolean;
          upvoteCount?: number;
          error?: string;
        };

        if (!res.ok || typeof data.upvoteCount !== "number") {
          setQueueError(data.error ?? "Unable to update upvote.");
          return;
        }

        dispatch({
          type: "QUEUE_UPVOTE_RESULT",
          queueItemId: data.queueItemId ?? queueItemId,
          upvoted: Boolean(data.upvoted),
          upvoteCount: data.upvoteCount,
        });
      } catch {
        setQueueError("Network error updating upvote.");
      } finally {
        setUpvotingId(null);
      }
    },
    [upvotingId, slug, openAuthPrompt]
  );

  const handleRunNext = useCallback(
    async (
      queueItemId?: string,
      options?: { ignoreConflict?: boolean; force?: boolean }
    ) => {
      if (runPendingRef.current && !options?.force) return;

      runPendingRef.current = true;
      const myToken = ++runTokenRef.current;
      setIsRunPending(true);
      dispatch({ type: "CLEAR_STREAM_ERROR" });

      sseAbortRef.current?.abort();
      const abortController = new AbortController();
      sseAbortRef.current = abortController;
      sseActiveRef.current = true;

      let receivedTerminalEvent = false;
      let activeStreamRunId = "";

      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(slug)}/run`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(queueItemId ? { queueItemId } : {}),
            signal: abortController.signal,
          }
        );

        if (runTokenRef.current !== myToken) return;

        if (res.status === 401) {
          openAuthPrompt("Claim a handle to start the live room runner.");
          return;
        }

        if (res.status === 409 && options?.ignoreConflict) {
          return;
        }

        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          if (runTokenRef.current !== myToken) return;
          dispatch({
            type: "RUN_ERROR",
            payload: {
              runId: activeStreamRunId,
              messageId: null,
              error: data.error ?? "Unable to start studio run.",
            },
          });
          return;
        }

        setMobileTab("stage");

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const parser = createSseBufferParser();

        const handleSseEvents = (
          events: ReturnType<typeof parser.feed>
        ) => {
          if (runTokenRef.current !== myToken) return;
          for (const evt of events) {
            if (!evt.data || typeof evt.data !== "object") continue;
            switch (evt.event) {
              case "run:started": {
                const payload = evt.data as RunStartedEvent;
                activeStreamRunId = payload.runId;
                dispatch({
                  type: "RUN_STARTED",
                  payload,
                });
                break;
              }
              case "run:waking":
                dispatch({
                  type: "RUN_WAKING",
                  payload: evt.data as RunWakingEvent,
                });
                break;
              case "token:think":
                dispatch({
                  type: "TOKEN_THINK",
                  payload: evt.data as TokenDeltaEvent,
                });
                break;
              case "token:answer":
                dispatch({
                  type: "TOKEN_ANSWER",
                  payload: evt.data as TokenDeltaEvent,
                });
                break;
              case "run:redirected":
                receivedTerminalEvent = true;
                dispatch({
                  type: "RUN_REDIRECTED",
                  payload: evt.data as RunRedirectedEvent,
                });
                break;
              case "run:done":
                receivedTerminalEvent = true;
                dispatch({
                  type: "RUN_DONE",
                  payload: evt.data as RunDoneEvent,
                });
                break;
              case "run:error":
                receivedTerminalEvent = true;
                dispatch({
                  type: "RUN_ERROR",
                  payload: evt.data as RunErrorEvent,
                });
                break;
              default:
                break;
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done || runTokenRef.current !== myToken) break;
          const chunk = decoder.decode(value, { stream: true });
          handleSseEvents(parser.feed(chunk));
        }

        if (runTokenRef.current === myToken) {
          handleSseEvents(parser.flush());
        }
      } catch (err) {
        if (
          runTokenRef.current === myToken &&
          (err as Error)?.name !== "AbortError"
        ) {
          dispatch({
            type: "RUN_ERROR",
            payload: {
              runId: activeStreamRunId,
              messageId: null,
              error:
                err instanceof Error
                  ? err.message
                  : "Live stream interrupted. Click Retry to resume.",
            },
          });
        }
      } finally {
        if (runTokenRef.current === myToken) {
          sseActiveRef.current = false;
          runPendingRef.current = false;
          setIsRunPending(false);
          if (sseAbortRef.current === abortController) {
            sseAbortRef.current = null;
          }
          if (!receivedTerminalEvent) {
            void hydrateRoom(true);
          }
        }
      }
    },
    [slug, openAuthPrompt, hydrateRoom]
  );

  const handleSubmitRedirect = useCallback(
    async (steerText: string) => {
      const cleaned = steerText.trim();
      if (!cleaned || cleaned.length > 500 || isRedirectPending) return;

      setIsRedirectPending(true);
      setRedirectError(null);
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(slug)}/redirect`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              steer: cleaned,
              ...(state.room?.activeRunId
                ? { targetRunId: state.room.activeRunId }
                : {}),
            }),
          }
        );

        if (res.status === 401) {
          openAuthPrompt(
            "Claim a handle to redirect the stream — your steer prompt is preserved."
          );
          return;
        }

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          redirectedRunId?: string | null;
          redirectMessageId?: string;
          nextQueueItemId?: string;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          setRedirectError(
            data.error ?? "Unable to redirect active stream right now."
          );
          return;
        }

        if (cleaned === steerDraft.trim()) {
          setSteerDraft("");
        }

        sseAbortRef.current?.abort();
        sseActiveRef.current = false;

        if (data.redirectMessageId) {
          dispatch({
            type: "RUN_REDIRECTED",
            payload: {
              runId: data.redirectedRunId ?? state.room?.activeRunId ?? "",
              messageId: activeStreamingMessageIdRef.current ?? "",
              redirectMessageId: data.redirectMessageId,
              byHandle: viewerHandleRef.current ?? "driver",
              steer: cleaned,
              nextQueueItemId: data.nextQueueItemId ?? "",
            },
          });
        }

        if (data.nextQueueItemId) {
          void handleRunNext(data.nextQueueItemId, {
            ignoreConflict: true,
            force: true,
          });
        }
      } catch {
        setRedirectError(
          "Network error redirecting stream. Your steer text is preserved."
        );
      } finally {
        setIsRedirectPending(false);
      }
    },
    [
      isRedirectPending,
      slug,
      state.room?.activeRunId,
      steerDraft,
      openAuthPrompt,
      handleRunNext,
    ]
  );

  const handleHandoffMic = useCallback(
    async (targetHandle?: string): Promise<boolean> => {
      if (isHandoffPending) return false;
      setIsHandoffPending(true);
      setHandoffError(null);
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(slug)}/handoff`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(targetHandle ? { targetHandle } : {}),
          }
        );

        if (res.status === 401) {
          openAuthPrompt("Claim a handle to take or pass the studio mic.");
          return false;
        }

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          activeDriverId?: string | null;
          activeDriverHandle?: string | null;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          setHandoffError(data.error ?? "Unable to update mic ownership.");
          return false;
        }

        dispatch({
          type: "DRIVER_CHANGED",
          payload: {
            activeDriverId: data.activeDriverId ?? null,
            activeDriverHandle: data.activeDriverHandle ?? null,
          },
        });
        return true;
      } catch {
        setHandoffError("Network error updating studio mic.");
        return false;
      } finally {
        setIsHandoffPending(false);
      }
    },
    [isHandoffPending, slug, openAuthPrompt]
  );

  const handleSelectStarter = useCallback(
    (prompt: string, mode: HoneybeeMode) => {
      setPromptDraft(prompt);
      setPromptModeOverride(mode);
      setQueueError(null);
      setMobileTab("queue");
      setTabletTab("queue");
    },
    []
  );

  const isStreaming =
    Boolean(state.room?.activeRunId) ||
    state.messages.some((m) => m.status === "streaming");

  const hasQueuedToRetry =
    Boolean(state.lastFailedQueueItemId) ||
    state.queue.some((q) => q.status === "queued");

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink-primary md:h-screen md:overflow-hidden">
      <StudioHeader
        room={state.room}
        viewer={state.viewer}
        presenceCount={state.presenceCount}
        wakingMessage={state.wakingMessage}
        isModePending={isModePending}
        onSwitchMode={handleSwitchMode}
        onOpenAuth={() => {
          setAuthNotice(null);
          setIsAuthOpen(true);
        }}
        onOpenCreateRoom={() => setIsCreateRoomOpen(true)}
      />

      {/* Responsive 3-Zone Studio Grid */}
      <div className="mx-auto flex w-full max-w-[1600px] min-h-0 flex-1 flex-col p-3 pb-20 sm:p-4 md:grid md:h-[calc(100vh-68px)] md:grid-cols-[minmax(0,1fr)_300px] md:grid-rows-[minmax(0,1fr)] md:gap-4 md:overflow-hidden md:pb-4 xl:grid-cols-[260px_minmax(0,1fr)_320px]">
        {/* Left Zone (Desktop xl): Whiteboard & Mic Rail */}
        <div className="hidden min-h-0 overflow-hidden xl:block">
          <WhiteboardRail
            room={state.room}
            viewer={state.viewer}
            isHandoffPending={isHandoffPending}
            handoffError={handoffError}
            onHandoffMic={handleHandoffMic}
          />
        </div>

        {/* Center Zone: Live Stage + Redirect Dock */}
        <section
          aria-label="Live Stage and Redirect Dock"
          className={cn(
            "min-h-0 min-w-0 flex-col overflow-hidden rounded-xl",
            mobileTab === "stage" ? "flex flex-1" : "hidden md:flex"
          )}
        >
          <LiveStage
            mode={state.room?.mode ?? "lyric"}
            messages={state.messages}
            isHydrating={state.isHydrating}
            loadError={state.loadError}
            wakingMessage={state.wakingMessage}
            streamError={state.streamError}
            canRetry={hasQueuedToRetry}
            onSelectStarter={handleSelectStarter}
            onRetryHydrate={() => void hydrateRoom(false)}
            onRetryRun={() => {
              const targetId =
                state.lastFailedQueueItemId ??
                state.queue.find((q) => q.status === "queued")?.id;
              void handleRunNext(targetId);
            }}
            onDismissError={() => dispatch({ type: "CLEAR_STREAM_ERROR" })}
          />
          <div className="shrink-0">
            <RedirectDock
              mode={state.room?.mode ?? "lyric"}
              isStreaming={isStreaming}
              steerDraft={steerDraft}
              isRedirectPending={isRedirectPending}
              redirectError={redirectError}
              onChangeSteerDraft={setSteerDraft}
              onSubmitRedirect={handleSubmitRedirect}
            />
          </div>
        </section>

        {/* Right Zone (Desktop xl shows Queue directly; Tablet md toggles Queue / Board; Mobile uses bottom tabs) */}
        <div
          className={cn(
            "min-h-0 flex-col overflow-hidden",
            mobileTab === "queue" || mobileTab === "board"
              ? "flex flex-1"
              : "hidden md:flex"
          )}
        >
          {/* Tablet Switcher (md only, hidden on mobile and xl) */}
          <div className="mb-2 hidden grid-cols-2 gap-1 rounded-md border border-hairline bg-surface p-1 md:grid xl:hidden">
            <button
              type="button"
              onClick={() => setTabletTab("queue")}
              className={cn(
                "min-h-[44px] rounded px-2 text-xs font-semibold transition-colors",
                tabletTab === "queue"
                  ? "bg-elevated text-ink-primary"
                  : "text-ink-secondary hover:text-ink-primary"
              )}
            >
              Queue
            </button>
            <button
              type="button"
              onClick={() => setTabletTab("board")}
              className={cn(
                "min-h-[44px] rounded px-2 text-xs font-semibold transition-colors",
                tabletTab === "board"
                  ? "bg-elevated text-ink-primary"
                  : "text-ink-secondary hover:text-ink-primary"
              )}
            >
              Board & Mic
            </button>
          </div>

          {/* Queue Panel */}
          <div
            className={cn(
              "min-h-0 flex-1",
              mobileTab === "queue" ? "block" : "hidden",
              tabletTab === "queue" ? "md:block" : "md:hidden",
              "xl:block"
            )}
          >
            <QueuePanel
              roomMode={state.room?.mode ?? "lyric"}
              queue={state.queue}
              isRunning={isStreaming}
              promptDraft={promptDraft}
              promptModeOverride={promptModeOverride}
              isQueuePending={isQueuePending}
              isRunPending={isRunPending}
              upvotingId={upvotingId}
              queueError={queueError}
              onChangePromptDraft={setPromptDraft}
              onChangePromptMode={setPromptModeOverride}
              onSubmitPrompt={handleSubmitPrompt}
              onToggleUpvote={handleToggleUpvote}
              onRunNext={(id) => handleRunNext(id)}
            />
          </div>

          {/* Whiteboard Panel (Mobile 'board' tab & Tablet 'board' tab) */}
          <div
            className={cn(
              "min-h-0 flex-1 xl:hidden",
              mobileTab === "board" ? "block" : "hidden",
              tabletTab === "board" ? "md:block" : "md:hidden"
            )}
          >
            <WhiteboardRail
              room={state.room}
              viewer={state.viewer}
              isHandoffPending={isHandoffPending}
              handoffError={handoffError}
              onHandoffMic={handleHandoffMic}
            />
          </div>
        </div>
      </div>

      {/* Mobile Bottom View Switcher (390px) */}
      <nav
        aria-label="Mobile Studio Views"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-hairline bg-surface md:hidden"
      >
        <button
          type="button"
          onClick={() => setMobileTab("stage")}
          aria-current={mobileTab === "stage" ? "page" : undefined}
          className={cn(
            "flex min-h-[52px] items-center justify-center gap-1.5 text-xs font-semibold transition-colors",
            mobileTab === "stage"
              ? "border-t-2 border-lyric text-lyric"
              : "text-ink-secondary"
          )}
        >
          <Radio className="h-4 w-4" />
          <span>Stage</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab("queue")}
          aria-current={mobileTab === "queue" ? "page" : undefined}
          className={cn(
            "flex min-h-[52px] items-center justify-center gap-1.5 text-xs font-semibold transition-colors",
            mobileTab === "queue"
              ? "border-t-2 border-lyric text-lyric"
              : "text-ink-secondary"
          )}
        >
          <ListOrdered className="h-4 w-4" />
          <span>Queue</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileTab("board")}
          aria-current={mobileTab === "board" ? "page" : undefined}
          className={cn(
            "flex min-h-[52px] items-center justify-center gap-1.5 text-xs font-semibold transition-colors",
            mobileTab === "board"
              ? "border-t-2 border-proof text-proof"
              : "text-ink-secondary"
          )}
        >
          <Pin className="h-4 w-4" />
          <span>Board</span>
        </button>
      </nav>

      {/* Modals */}
      <HandleAuthModal
        isOpen={isAuthOpen}
        viewer={state.viewer}
        notice={authNotice}
        onClose={() => setIsAuthOpen(false)}
        onAuthenticated={(user: SessionUser) =>
          dispatch({ type: "SET_VIEWER", viewer: user })
        }
        onSignedOut={() => dispatch({ type: "SET_VIEWER", viewer: null })}
      />

      <CreateRoomModal
        isOpen={isCreateRoomOpen}
        defaultMode={state.room?.mode ?? "lyric"}
        onClose={() => setIsCreateRoomOpen(false)}
        onRequireAuth={(notice) => openAuthPrompt(notice)}
      />
    </div>
  );
}