"use client";

import type { FormEvent } from "react";
import { ArrowUp, Play, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { getActiveQueueItems } from "./studioState";
import type { HoneybeeMode, QueueItemDTO } from "./types";

interface QueuePanelProps {
  roomMode: HoneybeeMode;
  queue: QueueItemDTO[];
  isRunning: boolean;
  promptDraft: string;
  promptModeOverride: HoneybeeMode | null;
  isQueuePending: boolean;
  isRunPending: boolean;
  upvotingId: string | null;
  queueError: string | null;
  onChangePromptDraft: (value: string) => void;
  onChangePromptMode: (mode: HoneybeeMode | null) => void;
  onSubmitPrompt: () => Promise<void>;
  onToggleUpvote: (queueItemId: string) => Promise<void>;
  onRunNext: (queueItemId?: string) => Promise<void>;
}

export function QueuePanel({
  roomMode,
  queue,
  isRunning,
  promptDraft,
  promptModeOverride,
  isQueuePending,
  isRunPending,
  upvotingId,
  queueError,
  onChangePromptDraft,
  onChangePromptMode,
  onSubmitPrompt,
  onToggleUpvote,
  onRunNext,
}: QueuePanelProps) {
  const activeItems = getActiveQueueItems(queue);
  const queuedItems = activeItems.filter((item) => item.status === "queued");
  const effectiveMode = promptModeOverride ?? roomMode;
  const trimmedLength = promptDraft.trim().length;
  const rawLength = promptDraft.length;
  const isOverLimit = trimmedLength > 500;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (trimmedLength === 0 || isOverLimit || isQueuePending) return;
    await onSubmitPrompt();
  }

  return (
    <aside
      aria-label="Prompt Queue and Composer"
      className="flex h-full flex-col rounded-xl border border-hairline bg-surface"
    >
      {/* Queue Header + Run Next */}
      <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-3">
        <div>
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
            Upvotable Queue
          </h2>
          <p className="font-mono text-[11px] tabular-nums text-ink-muted">
            {queuedItems.length} waiting
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onRunNext(queuedItems[0]?.id)}
          disabled={isRunning || isRunPending || queuedItems.length === 0}
          className={cn(
            "inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold text-canvas transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
            roomMode === "proof"
              ? "bg-proof hover:bg-proof/90"
              : "bg-lyric hover:bg-lyric/90"
          )}
        >
          <Play className="h-3.5 w-3.5 fill-current" />
          <span>{isRunning || isRunPending ? "On Air" : "Run Next"}</span>
        </button>
      </div>

      {/* Queue List */}
      <div className="studio-scrollbar flex-1 divide-y divide-hairline overflow-y-auto">
        {activeItems.length === 0 ? (
          <div className="p-4 text-xs leading-relaxed text-ink-secondary">
            The queue is open. Add a Lyric or Proof question below, or click a starter prompt on the stage.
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

      {/* Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-hairline bg-surface p-3.5"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <label
            htmlFor="queue-prompt-composer"
            className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary"
          >
            Queue Prompt
          </label>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangePromptMode(
                  effectiveMode === "lyric" ? "proof" : "lyric"
                )
              }
              className={cn(
                "min-h-[44px] min-w-[44px] rounded px-2.5 font-mono text-[10px] font-semibold uppercase transition-colors",
                effectiveMode === "proof"
                  ? "bg-proof/15 text-proof hover:bg-proof/25"
                  : "bg-lyric/15 text-lyric hover:bg-lyric/25"
              )}
              title="Toggle mode for this prompt"
            >
              {effectiveMode === "proof" ? "Proof" : "Lyric"}
            </button>
            <span
              className={cn(
                "font-mono text-[11px] tabular-nums",
                isOverLimit ? "text-danger" : "text-ink-muted"
              )}
            >
              {rawLength}/500
            </span>
          </div>
        </div>

        <textarea
          id="queue-prompt-composer"
          rows={3}
          value={promptDraft}
          onChange={(e) => onChangePromptDraft(e.target.value)}
          placeholder={
            effectiveMode === "proof"
              ? "Ask for mathematical intuition, invariants, or beginner videos..."
              : "Ask about SOUR / GUTS lyrics, bridges, or storytelling..."
          }
          className="w-full resize-none rounded-md border border-hairline bg-elevated p-2.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
        />

        {queueError && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {queueError}
          </p>
        )}

        <button
          type="submit"
          disabled={isQueuePending || trimmedLength === 0 || isOverLimit}
          className={cn(
            "mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md px-4 text-xs font-semibold text-canvas transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
            effectiveMode === "proof"
              ? "bg-proof hover:bg-proof/90"
              : "bg-lyric hover:bg-lyric/90"
          )}
        >
          <Plus className="h-4 w-4" />
          <span>{isQueuePending ? "Adding to Queue..." : "Add to Queue"}</span>
        </button>
      </form>
    </aside>
  );
}