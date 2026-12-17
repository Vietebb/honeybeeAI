"use client";

import type { FormEvent } from "react";
import { CornerDownRight, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HoneybeeMode } from "./types";

const QUICK_STEERS = [
  {
    label: "Simpler intuition",
    steer: "Simpler intuition without sacrificing the core invariant",
  },
  {
    label: "Beginner YouTube video",
    steer: "Point me to a beginner YouTube tutorial for this exact technique",
  },
  {
    label: "Olivia crossover",
    steer: "Connect this idea with a clever Olivia Rodrigo lyric crossover",
  },
];

interface RedirectDockProps {
  mode: HoneybeeMode;
  isStreaming: boolean;
  steerDraft: string;
  isRedirectPending: boolean;
  redirectError: string | null;
  onChangeSteerDraft: (value: string) => void;
  onSubmitRedirect: (steerText: string) => Promise<void>;
}

export function RedirectDock({
  mode,
  isStreaming,
  steerDraft,
  isRedirectPending,
  redirectError,
  onChangeSteerDraft,
  onSubmitRedirect,
}: RedirectDockProps) {
  if (!isStreaming) {
    return null;
  }

  const trimmed = steerDraft.trim();
  const isOverLimit = trimmed.length > 500;

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed || isOverLimit || isRedirectPending) return;
    await onSubmitRedirect(trimmed);
  }

  return (
    <section
      aria-label="Mid-stream Redirect Dock"
      className="border-t border-hairline bg-surface p-3 sm:p-4"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CornerDownRight
            className={cn(
              "h-4 w-4",
              mode === "proof" ? "text-proof" : "text-lyric"
            )}
          />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-primary">
            Mid-Stream Redirect
          </span>
        </div>
        <span className="font-mono text-[11px] text-ink-secondary">
          Aborts current stream & pivots live
        </span>
      </div>

      {/* Quick Steer Chips */}
      <div className="mb-2.5 flex flex-wrap gap-2">
        {QUICK_STEERS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={isRedirectPending}
            onClick={() => void onSubmitRedirect(preset.steer)}
            className="min-h-[44px] rounded-md border border-hairline bg-elevated px-3 text-xs font-medium text-ink-primary transition-colors duration-150 hover:border-lyric/70 disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Custom Steer Input */}
      <form onSubmit={handleFormSubmit} className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="redirect-steer-input">
          Custom redirect instruction
        </label>
        <input
          id="redirect-steer-input"
          type="text"
          value={steerDraft}
          onChange={(e) => onChangeSteerDraft(e.target.value)}
          placeholder="Steer honeybeeAI mid-thought (e.g. prove the greedy choice)..."
          maxLength={540}
          className="min-h-[44px] min-w-0 flex-1 rounded-md border border-hairline bg-elevated px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
        />
        <button
          type="submit"
          disabled={isRedirectPending || !trimmed || isOverLimit}
          className={cn(
            "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md px-4 text-xs font-semibold text-canvas transition-colors duration-150 disabled:opacity-50",
            mode === "proof"
              ? "bg-proof hover:bg-proof/90"
              : "bg-lyric hover:bg-lyric/90"
          )}
        >
          <Send className="h-3.5 w-3.5" />
          <span>{isRedirectPending ? "Redirecting..." : "Redirect"}</span>
        </button>
      </form>

      {redirectError && (
        <p role="alert" className="mt-2 text-xs text-danger">
          {redirectError}
        </p>
      )}
    </section>
  );
}