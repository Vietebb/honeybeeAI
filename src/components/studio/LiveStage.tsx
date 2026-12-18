"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpenCheck,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Sigma,
  Youtube,
} from "lucide-react";
import type { MusicTrackResult } from "@/lib/music/olivia-tracks";
import { cn } from "@/lib/utils";
import { MathMarkdown } from "./MathMarkdown";
import type { HoneybeeMode, RagCitation, RoomMessage } from "./types";
import { formatTrackTime } from "./useMusicPlayer";

interface StarterPrompt {
  mode: HoneybeeMode;
  tag: string;
  prompt: string;
}

const STARTER_PROMPTS: StarterPrompt[] = [
  {
    mode: "lyric",
    tag: "OR3 · Track 3 · Honeybee",
    prompt:
      "Break down 'Honeybee' and the two-half arc of Olivia Rodrigo's 'you seem pretty sad for a girl so in love'",
  },
  {
    mode: "lyric",
    tag: "OR3 · Robert Smith Feature",
    prompt:
      "Why does 'What's Wrong With Me?' on Olivia's new album feature Robert Smith of The Cure?",
  },
  {
    mode: "proof",
    tag: "Number Theory · Induction",
    prompt:
      "What is the sum of k consecutive odd natural numbers starting from 1? Prove it without code.",
  },
  {
    mode: "proof",
    tag: "LeetCode · Two Pointers",
    prompt:
      "Prove why the greedy two-pointer move in Container With Most Water never misses the optimal pair (no code).",
  },
];

interface LiveStageProps {
  mode: HoneybeeMode;
  isVisible?: boolean;
  messages: RoomMessage[];
  isHydrating: boolean;
  loadError: string | null;
  wakingMessage: string | null;
  streamError: string | null;
  canRetry: boolean;
  suggestedTracks?: MusicTrackResult[];
  activeTrack?: MusicTrackResult | null;
  isTrackPlaying?: boolean;
  trackProgress?: { currentTime: number; duration: number };
  onToggleTrack?: (track: MusicTrackResult) => void;
  onOpenMusicDrawer?: () => void;
  onSelectStarter: (prompt: string, mode: HoneybeeMode) => void;
  onRetryHydrate: () => void;
  onRetryRun: () => void;
  onDismissError: () => void;
}

function ThinkingTape({
  thinkingText,
  isStreaming,
  mode,
}: {
  thinkingText: string;
  isStreaming: boolean;
  mode: HoneybeeMode;
}) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const isExpanded = userExpanded ?? isStreaming;

  if (!thinkingText && !isStreaming) return null;

  return (
    <div
      className={cn(
        "mb-3 rounded-md border border-hairline bg-canvas/50",
        mode === "proof" ? "border-l-2 border-l-proof" : "border-l-2 border-l-lyric"
      )}
    >
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setUserExpanded((prev) => !(prev ?? isStreaming))}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-xs text-ink-secondary transition-colors hover:text-ink-primary"
      >
        <span className="flex items-center gap-2">
          {isExpanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
          <span className="uppercase tracking-wider">Thinking Trace</span>
          {isStreaming && (
            <span className="inline-block h-1.5 w-1.5 animate-studio-pulse rounded-full bg-lyric" />
          )}
        </span>
        <span className="tabular-nums text-[11px] text-ink-muted">
          {thinkingText.length} chars
        </span>
      </button>

      {isExpanded && (
        <div className="border-t border-hairline px-3 py-2.5">
          <MathMarkdown
            content={thinkingText || (isStreaming ? "Opening reasoning tape..." : "")}
            mode={mode}
            variant="thinking"
          />
        </div>
      )}
    </div>
  );
}

function CitationStrip({
  citations,
  mode,
}: {
  citations: RagCitation[];
  mode: HoneybeeMode;
}) {
  if (!citations || citations.length === 0) return null;

  const isProof = mode === "proof";

  return (
    <section
      aria-label={`Sources used (${citations.length})`}
      className={cn(
        "mt-4 rounded-xl border p-3 sm:p-3.5",
        isProof
          ? "border-proof/45 bg-proof/10"
          : "border-lyric/45 bg-lyric/10"
      )}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <BookOpenCheck
          className={cn("h-3.5 w-3.5 shrink-0", isProof ? "text-proof" : "text-lyric")}
          aria-hidden="true"
        />
        <p
          className={cn(
            "font-mono text-[11px] font-semibold uppercase tracking-wider",
            isProof ? "text-proof" : "text-lyric"
          )}
        >
          SOURCES USED ({citations.length})
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {citations.map((cit) => {
          const isYouTube =
            cit.sourceUrl?.includes("youtube.com") ||
            cit.sourceUrl?.includes("youtu.be");
          const isMath = cit.domain === "cp_math";

          if (cit.sourceUrl) {
            return (
              <a
                key={cit.id}
                href={cit.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "flex min-h-[44px] items-start justify-between gap-2 rounded-md border bg-elevated px-3 py-2 text-xs transition-colors duration-150",
                  isProof
                    ? "border-proof/35 hover:border-proof"
                    : "border-lyric/35 hover:border-lyric"
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-medium text-ink-primary break-words">
                    {isYouTube ? (
                      <Youtube className="h-3.5 w-3.5 shrink-0 text-proof" />
                    ) : isMath ? (
                      <Sigma className="h-3.5 w-3.5 shrink-0 text-proof" />
                    ) : (
                      <Music2 className="h-3.5 w-3.5 shrink-0 text-lyric" />
                    )}
                    <span>{cit.title}</span>
                  </span>
                  <span className="mt-0.5 block font-mono text-[10px] text-ink-secondary">
                    {isYouTube ? "Beginner YouTube Tutorial · " : ""}
                    {cit.topic}
                  </span>
                </span>
                <ExternalLink
                  className={cn(
                    "mt-0.5 h-3.5 w-3.5 shrink-0",
                    isProof ? "text-proof" : "text-lyric"
                  )}
                  aria-hidden="true"
                />
              </a>
            );
          }

          return (
            <div
              key={cit.id}
              className={cn(
                "flex min-h-[44px] items-start gap-2 rounded-md border bg-elevated px-3 py-2 text-xs",
                isProof ? "border-proof/30" : "border-lyric/30"
              )}
            >
              {isMath ? (
                <Sigma className="mt-0.5 h-3.5 w-3.5 shrink-0 text-proof" />
              ) : (
                <Music2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lyric" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink-primary break-words">
                  {cit.title}
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-ink-secondary">
                  {cit.topic}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SuggestedListenCard({
  suggestedTracks,
  activeTrack,
  isTrackPlaying,
  trackProgress,
  onToggleTrack,
  onOpenMusicDrawer,
}: {
  suggestedTracks: MusicTrackResult[];
  activeTrack?: MusicTrackResult | null;
  isTrackPlaying: boolean;
  trackProgress?: { currentTime: number; duration: number };
  onToggleTrack?: (track: MusicTrackResult) => void;
  onOpenMusicDrawer?: () => void;
}) {
  const primary = suggestedTracks[0];
  if (!primary) return null;

  const isPrimaryActive = activeTrack?.trackId === primary.trackId;
  const isPrimaryPlaying = isPrimaryActive && isTrackPlaying;
  const duration =
    trackProgress && trackProgress.duration > 0 ? trackProgress.duration : 30;
  const currentTime =
    isPrimaryActive && trackProgress
      ? Math.min(trackProgress.currentTime, duration)
      : 0;
  const progressPct = Math.max(0, Math.min(100, (currentTime / duration) * 100));

  return (
    <section
      aria-label={`Suggested 30-second preview: ${primary.song}`}
      className="card-song-glow mt-4 rounded-xl border p-3.5 sm:p-4"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Music2 className="h-3.5 w-3.5 shrink-0 text-lyric" aria-hidden="true" />
          <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-lyric">
            HIT PLAY · APPLE MUSIC 30S PREVIEW
          </p>
        </div>
        {onOpenMusicDrawer && (
          <button
            type="button"
            onClick={onOpenMusicDrawer}
            className="inline-flex min-h-[44px] items-center rounded-md px-2 text-xs font-medium text-ink-secondary transition-colors hover:text-lyric"
          >
            Browse Library
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {primary.artworkUrl ? (
            <img
              src={primary.artworkUrl}
              alt={`${primary.song} cover artwork`}
              width={48}
              height={48}
              className="h-12 w-12 shrink-0 rounded-md border border-lyric/40 object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-lyric/40 bg-surface text-lyric"
            >
              <Music2 className="h-5 w-5" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="overflow-hidden text-ellipsis whitespace-nowrap font-serif text-base font-semibold text-ink-primary">
              {primary.song}
            </p>
            <p className="mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-ink-secondary">
              {primary.album ? `${primary.artist} · ${primary.album}` : primary.artist}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!primary.previewUrl}
          onClick={() => onToggleTrack?.(primary)}
          aria-label={
            isPrimaryPlaying
              ? `Pause ${primary.song}`
              : `Hit Play for 30s preview of ${primary.song}`
          }
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-md bg-lyric px-4 text-xs font-semibold text-canvas shadow-sm transition-colors duration-150 hover:bg-lyric/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPrimaryPlaying ? (
            <>
              <span
                aria-hidden="true"
                className="inline-flex h-3 items-end gap-[2px]"
              >
                <span
                  className="animate-eq-bar h-full w-[2.5px] rounded-full bg-canvas"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="animate-eq-bar h-full w-[2.5px] rounded-full bg-canvas"
                  style={{ animationDelay: "180ms" }}
                />
                <span
                  className="animate-eq-bar h-full w-[2.5px] rounded-full bg-canvas"
                  style={{ animationDelay: "340ms" }}
                />
              </span>
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Hit Play</span>
            </>
          )}
        </button>
      </div>

      {isPrimaryActive && (
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full bg-lyric transition-[width] duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-lyric">
            {formatTrackTime(currentTime)} / {formatTrackTime(duration)}
          </span>
        </div>
      )}

      {suggestedTracks.length > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-lyric/25 pt-2.5">
          {suggestedTracks.slice(1).map((track) => {
            const isSecActive = activeTrack?.trackId === track.trackId;
            const isSecPlaying = isSecActive && isTrackPlaying;
            return (
              <button
                key={track.trackId}
                type="button"
                disabled={!track.previewUrl}
                onClick={() => onToggleTrack?.(track)}
                className={cn(
                  "inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150 disabled:opacity-50",
                  isSecActive
                    ? "border-lyric bg-lyric/20 text-lyric"
                    : "border-lyric/35 bg-surface/80 text-ink-primary hover:border-lyric hover:text-lyric"
                )}
              >
                {isSecPlaying ? (
                  <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
                )}
                <span>Also in this take: {track.song}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function LiveStage({
  mode,
  isVisible = true,
  messages,
  isHydrating,
  loadError,
  wakingMessage,
  streamError,
  canRetry,
  suggestedTracks = [],
  activeTrack = null,
  isTrackPlaying = false,
  trackProgress,
  onToggleTrack,
  onOpenMusicDrawer,
  onSelectStarter,
  onRetryHydrate,
  onRetryRun,
  onDismissError,
}: LiveStageProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevMessageCountRef = useRef(messages.length);
  const wasHydratingRef = useRef(isHydrating);
  const wasVisibleRef = useRef(isVisible);

  const lastMessage = messages[messages.length - 1];
  const lastMessageProgress = lastMessage
    ? `${lastMessage.id}:${lastMessage.status}:${lastMessage.thinkingText?.length ?? 0}:${lastMessage.answerText.length}`
    : "empty";
  const lastCompletedAssistantId =
    [...messages]
      .reverse()
      .find((m) => m.role === "assistant" && m.status === "completed")?.id ??
    null;
  const hasSuggestedListen =
    mode === "lyric" &&
    Boolean(lastCompletedAssistantId) &&
    suggestedTracks.length > 0;

  useEffect(() => {
    const hydrationFinished = wasHydratingRef.current && !isHydrating;
    const becameVisible = !wasVisibleRef.current && isVisible;
    const messageAdded = messages.length > prevMessageCountRef.current;

    prevMessageCountRef.current = messages.length;
    wasHydratingRef.current = isHydrating;
    wasVisibleRef.current = isVisible;

    if (hydrationFinished || becameVisible || messageAdded || wakingMessage) {
      isNearBottomRef.current = true;
    }

    const container = scrollContainerRef.current;
    if (!container) return;

    if (!isHydrating && isVisible && isNearBottomRef.current) {
      container.scrollTop = container.scrollHeight;
      const rafId = requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop =
            scrollContainerRef.current.scrollHeight;
        }
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [
    messages.length,
    wakingMessage,
    lastMessageProgress,
    isHydrating,
    isVisible,
  ]);

  return (
    <main
      id="main-stage"
      aria-label="Live Thinking and Answer Stage"
      className={cn(
        "flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-xl border bg-surface transition-shadow duration-300",
        hasSuggestedListen
          ? "stage-song-glow border-lyric/60"
          : "border-hairline"
      )}
    >
      {/* GPU Waking Banner */}
      {wakingMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 border-b border-lyric/30 bg-lyric/10 px-4 py-3 text-xs text-lyric"
        >
          <Cpu className="h-4 w-4 shrink-0 animate-studio-pulse" />
          <div className="min-w-0 flex-1">
            <p className="font-mono font-semibold">{wakingMessage}</p>
            <p className="mt-0.5 text-ink-secondary">
              Scale-to-zero container is spinning up; tokens stream automatically once warm.
            </p>
          </div>
        </div>
      )}

      {/* Load or Stream Error Banner */}
      {(loadError || streamError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-danger/40 bg-danger/10 px-4 py-3 text-xs text-danger"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="break-words text-ink-primary">
              {loadError ?? streamError}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadError ? onRetryHydrate : onRetryRun}
              disabled={!loadError && !canRetry}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-danger/50 bg-elevated px-3 text-xs font-semibold text-ink-primary hover:border-danger disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5 text-danger" />
              <span>Retry</span>
            </button>
            {!loadError && (
              <button
                type="button"
                onClick={onDismissError}
                className="min-h-[44px] rounded-md px-2.5 text-xs text-ink-secondary hover:text-ink-primary"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Stage Body */}
      <div
        ref={scrollContainerRef}
        onScroll={() => {
          const el = scrollContainerRef.current;
          if (!el) return;
          const distanceFromBottom =
            el.scrollHeight - el.scrollTop - el.clientHeight;
          isNearBottomRef.current = distanceFromBottom < 120;
        }}
        className="studio-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6"
      >
        {isHydrating ? (
          <div className="space-y-4" aria-label="Loading room">
            <div className="h-6 w-48 animate-pulse rounded bg-elevated" />
            <div className="h-24 w-full animate-pulse rounded-md bg-elevated" />
            <div className="h-32 w-full animate-pulse rounded-md bg-elevated" />
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col justify-center py-4 sm:py-8">
            <span
              className={cn(
                "mb-3 inline-flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider",
                mode === "proof"
                  ? "border-proof/40 bg-proof/10 text-proof"
                  : "border-lyric/40 bg-lyric/10 text-lyric"
              )}
            >
              {mode === "proof"
                ? "Proof Mode · Zero-Code Math Intuition"
                : "Lyric Mode · Olivia Rodrigo Studio Notes"}
            </span>
            <h2 className="font-serif text-2xl font-medium tracking-tight text-ink-primary sm:text-3xl">
              The tape is rolling. Send a prompt to watch honeybeeAI think live.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
              Every spectator sees the live{" "}
              <span className="font-mono text-xs text-ink-primary">
                &lt;think&gt;
              </span>{" "}
              reasoning stream, grounded citations, and mid-stream redirects together.
            </p>

            {/* Empty State Starter Prompt Chips */}
            <div className="mt-6">
              <p className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                Starter Prompts
              </p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.prompt}
                    type="button"
                    onClick={() => onSelectStarter(item.prompt, item.mode)}
                    className="flex min-h-[60px] flex-col items-start justify-between gap-2 rounded-md border border-hairline bg-elevated p-3 text-left transition-colors duration-150 hover:border-border-strong"
                  >
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider",
                        item.mode === "proof"
                          ? "bg-proof/15 text-proof"
                          : "bg-lyric/15 text-lyric"
                      )}
                    >
                      {item.tag}
                    </span>
                    <span className="text-xs leading-relaxed text-ink-primary">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {messages.map((msg) => {
              if (msg.role === "redirect") {
                return (
                  <div
                    key={msg.id}
                    className="flex items-center gap-3 py-1"
                    role="separator"
                  >
                    <div className="h-px flex-1 bg-lyric/30" />
                    <span className="rounded-md border border-lyric/40 bg-lyric/10 px-3 py-1 font-mono text-xs text-lyric break-words">
                      {msg.answerText}
                    </span>
                    <div className="h-px flex-1 bg-lyric/30" />
                  </div>
                );
              }

              if (msg.role === "user") {
                return (
                  <article
                    key={msg.id}
                    className="border-b border-hairline pb-4"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-ink-primary">
                        @{msg.authorHandle}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                          msg.mode === "proof"
                            ? "bg-proof/15 text-proof"
                            : "bg-lyric/15 text-lyric"
                        )}
                      >
                        {msg.mode === "proof" ? "Proof" : "Lyric"}
                      </span>
                    </div>
                    <p className="font-serif text-lg font-medium leading-snug text-ink-primary break-words">
                      {msg.answerText}
                    </p>
                  </article>
                );
              }

              const isStreamingMsg = msg.status === "streaming";

              return (
                <article
                  key={msg.id}
                  className="border-b border-hairline pb-6 last:border-b-0"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "font-serif text-sm font-semibold",
                          msg.mode === "proof" ? "text-proof" : "text-lyric"
                        )}
                      >
                        honeybeeAI
                      </span>
                      <span className="font-mono text-[11px] uppercase text-ink-muted">
                        {msg.mode === "proof" ? "Proof Mode" : "Lyric Mode"}
                      </span>
                    </div>
                    {msg.status === "redirected" && (
                      <span className="font-mono text-[11px] text-lyric">
                        pivoted mid-stream
                      </span>
                    )}
                    {isStreamingMsg && (
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-lyric">
                        <span className="h-1.5 w-1.5 animate-studio-pulse rounded-full bg-lyric" />
                        streaming
                      </span>
                    )}
                  </div>

                  <ThinkingTape
                    thinkingText={msg.thinkingText ?? ""}
                    isStreaming={isStreamingMsg && !msg.answerText}
                    mode={msg.mode}
                  />

                  {wakingMessage &&
                  isStreamingMsg &&
                  !msg.thinkingText &&
                  !msg.answerText ? (
                    <div className="space-y-2 py-2" aria-hidden="true">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-elevated" />
                      <div className="h-4 w-1/2 animate-pulse rounded bg-elevated" />
                    </div>
                  ) : (
                    <MathMarkdown
                      content={msg.answerText}
                      mode={msg.mode}
                      variant="answer"
                    />
                  )}

                  {isStreamingMsg && (
                    <span
                      aria-hidden="true"
                      className="ml-0.5 inline-block h-4 w-1.5 animate-studio-pulse bg-lyric align-middle"
                    />
                  )}

                  <CitationStrip
                    citations={msg.ragCitations}
                    mode={msg.mode}
                  />

                  {msg.id === lastCompletedAssistantId && hasSuggestedListen && (
                    <SuggestedListenCard
                      suggestedTracks={suggestedTracks}
                      activeTrack={activeTrack}
                      isTrackPlaying={isTrackPlaying}
                      trackProgress={trackProgress}
                      onToggleTrack={onToggleTrack}
                      onOpenMusicDrawer={onOpenMusicDrawer}
                    />
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
