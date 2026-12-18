"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ListOrdered, Music2, Pause, Play, Radio, X } from "lucide-react";
import {
  detectMentionedOliviaTracks,
  type MusicTrackResult,
} from "@/lib/music/olivia-tracks";
import {
  subscribeToRoomChannel,
  type RoomChannelSubscription,
} from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { CreateRoomModal } from "./CreateRoomModal";
import { HandleAuthModal } from "./HandleAuthModal";
import { LiveStage } from "./LiveStage";
import { MusicPreviewDrawer } from "./MusicPreviewDrawer";
import { QueuePanel } from "./QueuePanel";
import { RedirectDock } from "./RedirectDock";
import { StudioHeader } from "./StudioHeader";
import { formatTrackTime, useMusicPlayer } from "./useMusicPlayer";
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

interface StudioShellProps {
  slug: string;
  telegramBotUsername?: string | null;
}

type MobileTab = "stage" | "queue";

export function StudioShell({
  slug,
  telegramBotUsername,
}: StudioShellProps) {
  const [state, dispatch] = useReducer(studioReducer, initialStudioState);

  const [mobileTab, setMobileTab] = useState<MobileTab>("stage");

  // Preserved user drafts
  const [promptDraft, setPromptDraft] = useState("");
  const [promptModeOverride, setPromptModeOverride] =
    useState<HoneybeeMode | null>(null);
  const [railQueueDraft, setRailQueueDraft] = useState("");
  const [steerDraft, setSteerDraft] = useState("");

  // Pending & inline error states
  const [isModePending, setIsModePending] = useState(false);
  const [isSendPending, setIsSendPending] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [isRailQueuePending, setIsRailQueuePending] = useState(false);
  const [railQueueError, setRailQueueError] = useState<string | null>(null);
  const [upvotingId, setUpvotingId] = useState<string | null>(null);
  const [isRunPending, setIsRunPending] = useState(false);
  const [isRedirectPending, setIsRedirectPending] = useState(false);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const [isHandoffPending, setIsHandoffPending] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);

  // Modals & Music Drawer
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isCreateRoomOpen, setIsCreateRoomOpen] = useState(false);
  const [isMusicDrawerOpen, setIsMusicDrawerOpen] = useState(false);
  const [suggestedTracks, setSuggestedTracks] = useState<MusicTrackResult[]>([]);

  const musicPlayer = useMusicPlayer();
  const trackLookupCacheRef = useRef<Map<string, MusicTrackResult | null>>(
    new Map()
  );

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

  const handleToggleUpvote = useCallback(
    async (queueItemId: string) => {
      if (upvotingId) return;
      setUpvotingId(queueItemId);
      setRailQueueError(null);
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
          setRailQueueError(data.error ?? "Unable to update upvote.");
          return;
        }

        dispatch({
          type: "QUEUE_UPVOTE_RESULT",
          queueItemId: data.queueItemId ?? queueItemId,
          upvoted: Boolean(data.upvoted),
          upvoteCount: data.upvoteCount,
        });
      } catch {
        setRailQueueError("Network error updating upvote.");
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

  const handleSendPrompt = useCallback(
    async (customPrompt?: string, customMode?: HoneybeeMode) => {
      const raw = customPrompt ?? promptDraft;
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > 1200 || isSendPending) return;

      const modeToSend =
        customMode ?? promptModeOverride ?? state.room?.mode ?? "lyric";

      if (customPrompt !== undefined) {
        setPromptDraft(customPrompt);
        setPromptModeOverride(customMode ?? null);
      }

      setIsSendPending(true);
      setPromptError(null);
      setRailQueueError(null);
      try {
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
            "Claim a handle to send your prompt to the live studio — your draft is preserved."
          );
          return;
        }

        const data = (await res.json().catch(() => ({}))) as {
          item?: QueueItemDTO;
          error?: string;
        };

        if (!res.ok || !data.item) {
          setPromptError(data.error ?? "Unable to send prompt.");
          return;
        }

        dispatch({ type: "QUEUE_UPSERT", item: data.item });
        setPromptDraft("");
        setPromptModeOverride(null);

        // Auto-run immediately when room is IDLE; leave queued if a run just started concurrently
        const roomIdle = !state.room?.activeRunId && !runPendingRef.current;
        if (roomIdle) {
          await handleRunNext(data.item.id, { ignoreConflict: true });
        }
      } catch {
        setPromptError(
          "Network error sending prompt. Your draft is safe — try again."
        );
      } finally {
        setIsSendPending(false);
      }
    },
    [
      promptDraft,
      promptModeOverride,
      state.room?.mode,
      state.room?.activeRunId,
      isSendPending,
      slug,
      openAuthPrompt,
      handleRunNext,
    ]
  );

  const handleQueueOnly = useCallback(async () => {
    const trimmed = railQueueDraft.trim();
    if (!trimmed || trimmed.length > 1200 || isRailQueuePending) return;

    setIsRailQueuePending(true);
    setRailQueueError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(slug)}/queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: trimmed,
          mode: state.room?.mode ?? "lyric",
        }),
      });

      if (res.status === 401) {
        openAuthPrompt(
          "Claim a handle to queue a follow-up prompt — your draft is preserved."
        );
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        item?: QueueItemDTO;
        error?: string;
      };

      if (!res.ok || !data.item) {
        setRailQueueError(data.error ?? "Unable to add prompt to queue.");
        return;
      }

      dispatch({ type: "QUEUE_UPSERT", item: data.item });
      setRailQueueDraft("");
    } catch {
      setRailQueueError(
        "Network error queueing prompt. Your draft is safe — try again."
      );
    } finally {
      setIsRailQueuePending(false);
    }
  }, [
    railQueueDraft,
    isRailQueuePending,
    slug,
    state.room?.mode,
    openAuthPrompt,
  ]);

  const handleSubmitRedirect = useCallback(
    async (steerText: string) => {
      const cleaned = steerText.trim();
      if (!cleaned || cleaned.length > 600 || isRedirectPending) return;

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
          openAuthPrompt("Claim a handle to take, release, or pass the studio mic.");
          return false;
        }

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          activeDriverId?: string | null;
          activeDriverHandle?: string | null;
          activeDriverExpiresAt?: string | null;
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
            activeDriverExpiresAt: data.activeDriverExpiresAt ?? null,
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
      setMobileTab("stage");
      void handleSendPrompt(prompt, mode);
    },
    [handleSendPrompt]
  );

  const roomMode: HoneybeeMode = state.room?.mode ?? "lyric";
  const latestCompletedAssistant =
    [...state.messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.status === "completed") ?? null;
  const latestAssistantId = latestCompletedAssistant?.id ?? null;
  const latestAssistantMode = latestCompletedAssistant?.mode ?? null;
  const latestAssistantAnswer = latestCompletedAssistant?.answerText ?? "";
  const latestAssistantCitations = latestCompletedAssistant?.ragCitations;

  useEffect(() => {
    if (
      roomMode !== "lyric" ||
      !latestAssistantId ||
      latestAssistantMode !== "lyric"
    ) {
      setSuggestedTracks([]);
      return;
    }

    const detectedTitles = detectMentionedOliviaTracks(
      latestAssistantAnswer,
      latestAssistantCitations
    );

    if (detectedTitles.length === 0) {
      setSuggestedTracks([]);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    async function resolveDetectedTracks() {
      const resolvedList: MusicTrackResult[] = [];
      const seenIds = new Set<number>();

      await Promise.all(
        detectedTitles.map(async (title) => {
          const cacheKey = title.trim().toLowerCase();
          if (trackLookupCacheRef.current.has(cacheKey)) {
            const cached = trackLookupCacheRef.current.get(cacheKey);
            if (cached && cached.previewUrl && !seenIds.has(cached.trackId)) {
              seenIds.add(cached.trackId);
              resolvedList.push(cached);
            }
            return;
          }

          try {
            const res = await fetch(
              `/api/music/search?track=${encodeURIComponent(title)}`,
              { signal: controller.signal }
            );
            if (!res.ok) return;
            const data = (await res.json().catch(() => ({}))) as {
              track?: MusicTrackResult | null;
              tracks?: MusicTrackResult[];
            };
            const match =
              data.track ??
              data.tracks?.find((t) => Boolean(t.previewUrl)) ??
              null;
            trackLookupCacheRef.current.set(cacheKey, match);
            if (match && match.previewUrl && !seenIds.has(match.trackId)) {
              seenIds.add(match.trackId);
              resolvedList.push(match);
            }
          } catch {
            // Aborted or transient network failure; skip without breaking stage
          }
        })
      );

      if (!cancelled) {
        const orderMap = new Map(
          detectedTitles.map((title, idx) => [title.toLowerCase(), idx])
        );
        resolvedList.sort((a, b) => {
          const idxA = orderMap.get(a.song.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
          const idxB = orderMap.get(b.song.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
          return idxA - idxB;
        });
        setSuggestedTracks(resolvedList);
      }
    }

    void resolveDetectedTracks();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    roomMode,
    latestAssistantId,
    latestAssistantMode,
    latestAssistantAnswer,
    latestAssistantCitations,
  ]);

  const isStreaming =
    Boolean(state.room?.activeRunId) ||
    state.messages.some((m) => m.status === "streaming");

  const hasQueuedToRetry =
    Boolean(state.lastFailedQueueItemId) ||
    state.queue.some((q) => q.status === "queued");

  const activeDuration =
    musicPlayer.duration > 0 ? musicPlayer.duration : 30;
  const activeProgressPct = Math.max(
    0,
    Math.min(100, (musicPlayer.currentTime / activeDuration) * 100)
  );

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas text-ink-primary md:h-screen">
      <StudioHeader
        room={state.room}
        viewer={state.viewer}
        presenceCount={state.presenceCount}
        wakingMessage={state.wakingMessage}
        telegramBotUsername={telegramBotUsername}
        isModePending={isModePending}
        activeTrack={musicPlayer.activeTrack}
        isTrackPlaying={musicPlayer.isPlaying}
        onSwitchMode={handleSwitchMode}
        onOpenAuth={() => {
          setAuthNotice(null);
          setIsAuthOpen(true);
        }}
        onOpenCreateRoom={() => setIsCreateRoomOpen(true)}
        onOpenMusicDrawer={() => setIsMusicDrawerOpen(true)}
      />

      {/* Streamlined 2-Column Studio Grid */}
      <div className="mx-auto flex w-full max-w-[1600px] min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4 md:grid md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-[minmax(0,1fr)] md:gap-4">
        {/* Left/Main Column: Live Stage + Stationary Bottom Composer / Redirect Dock */}
        <section
          aria-label="Live Stage and Composer"
          className={cn(
            "min-h-0 min-w-0 flex-col overflow-hidden rounded-xl",
            mobileTab === "stage" ? "flex flex-1" : "hidden md:flex"
          )}
        >
          <LiveStage
            mode={roomMode}
            isVisible={mobileTab === "stage"}
            messages={state.messages}
            isHydrating={state.isHydrating}
            loadError={state.loadError}
            wakingMessage={state.wakingMessage}
            streamError={state.streamError}
            canRetry={hasQueuedToRetry}
            suggestedTracks={suggestedTracks}
            activeTrack={musicPlayer.activeTrack}
            isTrackPlaying={musicPlayer.isPlaying}
            trackProgress={{
              currentTime: musicPlayer.currentTime,
              duration: musicPlayer.duration,
            }}
            onToggleTrack={musicPlayer.togglePlay}
            onOpenMusicDrawer={() => setIsMusicDrawerOpen(true)}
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
            {musicPlayer.activeTrack && (
              <div
                aria-label="Now Playing"
                className="flex items-center justify-between gap-2 border-x border-b border-lyric/40 bg-elevated px-3 py-1.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      musicPlayer.activeTrack &&
                      musicPlayer.togglePlay(musicPlayer.activeTrack)
                    }
                    aria-label={
                      musicPlayer.isPlaying
                        ? `Pause ${musicPlayer.activeTrack.song}`
                        : `Play ${musicPlayer.activeTrack.song}`
                    }
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md bg-lyric text-canvas transition-colors hover:bg-lyric/90"
                  >
                    {musicPlayer.isPlaying ? (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-primary">
                        <Music2
                          className="h-3.5 w-3.5 shrink-0 text-lyric"
                          aria-hidden="true"
                        />
                        <span className="overflow-hidden text-ellipsis whitespace-nowrap">
                          {musicPlayer.activeTrack.song}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-lyric">
                        {formatTrackTime(musicPlayer.currentTime)} /{" "}
                        {formatTrackTime(activeDuration)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface">
                      <div
                        className="h-full rounded-full bg-lyric transition-[width] duration-150"
                        style={{ width: `${activeProgressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsMusicDrawerOpen(true)}
                    className="inline-flex min-h-[44px] items-center rounded-md border border-hairline bg-surface px-2.5 text-xs font-medium text-ink-primary transition-colors hover:border-lyric/60 hover:text-lyric"
                  >
                    Open Library
                  </button>
                  <button
                    type="button"
                    onClick={musicPlayer.stop}
                    aria-label="Close Now Playing bar"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface hover:text-ink-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
            <RedirectDock
              mode={state.room?.mode ?? "lyric"}
              isStreaming={isStreaming}
              promptDraft={promptDraft}
              promptModeOverride={promptModeOverride}
              isSendPending={isSendPending}
              promptError={promptError}
              queueError={railQueueError}
              steerDraft={steerDraft}
              isRedirectPending={isRedirectPending}
              redirectError={redirectError}
              onChangePromptDraft={setPromptDraft}
              onChangePromptMode={setPromptModeOverride}
              onSendPrompt={() => handleSendPrompt()}
              onChangeSteerDraft={setSteerDraft}
              onSubmitRedirect={handleSubmitRedirect}
            />
          </div>
        </section>

        {/* Right Column: Studio Mic + 3:00 Timer + Topic + Upvotable Queue */}
        <div
          className={cn(
            "min-h-0 min-w-0 flex-col overflow-hidden",
            mobileTab === "queue" ? "flex flex-1" : "hidden md:flex"
          )}
        >
          <QueuePanel
            room={state.room}
            viewer={state.viewer}
            roomMode={state.room?.mode ?? "lyric"}
            queue={state.queue}
            isRunning={isStreaming}
            isHandoffPending={isHandoffPending}
            handoffError={handoffError}
            queueDraft={railQueueDraft}
            isQueuePending={isRailQueuePending}
            isRunPending={isRunPending}
            upvotingId={upvotingId}
            queueError={railQueueError}
            onHandoffMic={handleHandoffMic}
            onChangeQueueDraft={setRailQueueDraft}
            onSubmitQueueItem={handleQueueOnly}
            onToggleUpvote={handleToggleUpvote}
            onRunNext={(id) => handleRunNext(id)}
          />
        </div>
      </div>

      {/* Mobile 2-Tab Bottom Nav (390px) */}
      <nav
        aria-label="Mobile Studio Views"
        className="shrink-0 z-40 grid grid-cols-2 border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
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
          <span>Mic &amp; Queue</span>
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

      <MusicPreviewDrawer
        isOpen={isMusicDrawerOpen}
        onClose={() => setIsMusicDrawerOpen(false)}
        activeTrack={musicPlayer.activeTrack}
        isPlaying={musicPlayer.isPlaying}
        currentTime={musicPlayer.currentTime}
        duration={musicPlayer.duration}
        audioError={musicPlayer.audioError}
        onToggleTrack={musicPlayer.togglePlay}
        onSeek={musicPlayer.seek}
        onStop={musicPlayer.stop}
      />
    </div>
  );
}
