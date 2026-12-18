"use client";

import type { FormEvent } from "react";
import { ArrowUp, Play, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { getActiveQueueItems } from "./studioState";
import type { HoneybeeMode, QueueItemDTO, RoomDetail, SessionUser } from "./types";
import { StudioMicTopicCard } from "./WhiteboardRail";

interface QueuePanelProps {
  room: RoomDetail | null;
  viewer: SessionUser | null;
  roomMode: HoneybeeMode;
  queue: QueueItemDTO[];
  isRunning: boolean;
  isHandoffPending: boolean;
  handoffError: string | null;
  queueDraft: string;
  isQueuePending: boolean;
  isRunPending: boolean;
  upvotingId: string | null;
  queueError: string | null;
  onHandoffMic: (targetHandle?: string) => Promise<boolean>;
  onChangeQueueDraft: (value: string) => void;
  onSubmitQueueItem: () => Promise<void>;
  onToggleUpvote: (queueItemId: string) => Promise<void>;
  onRunNext: (queueItemId?: string) => Promise<void>;
}

export function QueuePanel({
  room,
  viewer,
  roomMode,
  queue,
  isRunning,
  isHandoffPending,
  handoffError,
  queueDraft,
  isQueuePending,
  isRunPending,
  upvotingId,
  queueError,
  onHandoffMic,
  onChangeQueueDraft,
  onSubmitQueueItem,
  onToggleUpvote,
  onRunNext,
}: QueuePanelProps) {
  const activeItems = getActiveQueueItems(queue);
  const queuedItems = activeItems.filter((item) => item.status === "queued");
  const rawLength = queueDraft.length;
  const trimmedLength = queueDraft.trim().length;
  const isOverLimit = trimmedLength > 1200;

  async function handleInlineQueueSubmit(e: FormEvent) {
    e.preventDefault();
    if (trimmedLength === 0 || isOverLimit || isQueuePending) return;
    await onSubmitQueueItem();
  }

  return (
    <aside
      aria-label="Studio Mic and Upvotable Queue"
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-hairline bg-surface"
    >
      {/* Top: Studio Mic + 3:00 Timer + 1-line Current Topic */}
      <StudioMicTopicCard
        room={room}
        viewer={viewer}
        isHandoffPending={isHandoffPending}
        handoffError={handoffError}
        onHandoffMic={onHandoffMic}
      />

      {/* Queue Header + Run Next (when waiting items exist) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
        <div>
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
            Upvotable Queue
          </h2>
          <p className="font-mono text-[11px] tabular-nums text-ink-muted">
            {queuedItems.length} waiting
          </p>
        </div>

        {queuedItems.length > 0 && (
          <button
            type="button"
            onClick={() => void onRunNext(queuedItems[0]?.id)}
            disabled={isRunning || isRunPending}
            className={cn(
              "inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-canvas transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
              roomMode === "proof"
                ? "bg-proof hover:bg-proof/90"
                : "bg-lyric hover:bg-lyric/90"
            )}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{isRunning || isRunPending ? "On Air" : "Run Next"}</span>
          </button>
        )}
      </div>

      {/* Queue List */}
      <div className="studio-scrollbar min-h-0 flex-1 divide-y divide-hairline overflow-y-auto">
        {activeItems.length === 0 ? (
          <div className="p-4 text-xs leading-relaxed text-ink-secondary">
            Queue is clear. Send from the main stage below, or queue a follow-up here while honeybeeAI is on air.
          </div>
        ) : (
          activeItems.map((item, idx) => {
            const isItemRunning = item.status === "running";
            return (
              <div
                key={item.id}
                className={cn(
                  "flex items-start gap-2.5 px-3 py-3",
                  isItemRunning && "bg-elevated/70"
                )}
              >
                <button
                  type="button"
                  aria-pressed={item.hasUpvoted}
                  aria-label={`Upvote prompt by @${item.authorHandle} (${item.upvoteCount} votes)`}
                  disabled={isItemRunning || upvotingId === item.id}
                  onClick={() => void onToggleUpvote(item.id)}
                  className={cn(
                    "flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center justify-center rounded-md border px-1.5 font-mono text-xs tabular-nums transition-colors duration-150 disabled:opacity-60",
                    item.hasUpvoted
                      ? "border-lyric bg-lyric/15 text-lyric"
                      : "border-hairline bg-elevated text-ink-secondary hover:border-border-strong hover:text-ink-primary"
                  )}
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                  <span>{item.upvoteCount}</span>
                </button>

                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] text-ink-muted">
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-ink-primary">
                      @{item.authorHandle}
                    </span>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-mono text-[10px] uppercase",
                        item.mode === "proof"
                          ? "bg-proof/15 text-proof"
                          : "bg-lyric/15 text-lyric"
                      )}
                    >
                      {item.mode}
                    </span>
                    <span className="rounded border border-hairline px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-secondary">
                      {item.source}
                    </span>
                    {isItemRunning && (
                      <span className="rounded bg-lyric/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-lyric">
                        Running
                      </span>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-ink-primary break-words">
                    {item.prompt}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Compact Inline Queue Bar (supports Enter while another turn is ON AIR) */}
      <form
        onSubmit={handleInlineQueueSubmit}
        className="shrink-0 border-t border-hairline bg-surface p-3"
      >
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="rail-queue-input">
            Add to queue next
          </label>
          <input
            id="rail-queue-input"
            type="text"
            value={queueDraft}
            onChange={(e) => onChangeQueueDraft(e.target.value)}
            placeholder="Add to queue next..."
            maxLength={1260}
            className="min-h-[44px] min-w-0 flex-1 rounded-md border border-hairline bg-elevated px-3 text-xs text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none focus-visible:ring-2 focus-visible:ring-lyric"
          />
          <button
            type="submit"
            disabled={isQueuePending || trimmedLength === 0 || isOverLimit}
            aria-label="Add to queue"
            className={cn(
              "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-md border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lyric disabled:cursor-not-allowed disabled:opacity-50",
              roomMode === "proof"
                ? "border-proof/40 bg-proof/15 text-proof hover:bg-proof/25"
                : "border-lyric/40 bg-lyric/15 text-lyric hover:bg-lyric/25"
            )}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isQueuePending ? "..." : "Queue"}</span>
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-ink-muted">
            Enter to queue
          </span>
          <span
            className={cn(
              "font-mono text-[11px] tabular-nums",
              isOverLimit ? "text-danger" : "text-ink-muted"
            )}
          >
            {rawLength}/1200
          </span>
        </div>

        {(isOverLimit || queueError) && (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            {isOverLimit
              ? `Prompt is ${trimmedLength}/1200 characters.`
              : queueError}
          </p>
        )}
      </form>
    </aside>
  );
}
