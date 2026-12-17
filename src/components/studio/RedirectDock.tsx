"use client";

import type { FormEvent, KeyboardEvent } from "react";
import { CornerDownRight, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HoneybeeMode } from "./types";

const QUICK_STEERS = [
  {
    label: "Simpler intuition",
    steer: "Simpler intuition without sacrificing the core invariant",
  },
  {
    label: "Show example",
    steer: "Walk through a concrete step-by-step example",
  },
  {
    label: "Shorten",
    steer: "Give me the short, high-signal takeaway",
  },
];

interface RedirectDockProps {
  mode: HoneybeeMode;
  isStreaming: boolean;
  promptDraft: string;
  promptModeOverride: HoneybeeMode | null;
  isSendPending: boolean;
  promptError: string | null;
  steerDraft: string;
  isRedirectPending: boolean;
  redirectError: string | null;
  onChangePromptDraft: (value: string) => void;
  onChangePromptMode: (mode: HoneybeeMode | null) => void;
  onSendPrompt: () => Promise<void>;
  onChangeSteerDraft: (value: string) => void;
  onSubmitRedirect: (steerText: string) => Promise<void>;
}

export function RedirectDock({
  mode,
  isStreaming,
  promptDraft,
  promptModeOverride,
  isSendPending,
  promptError,
  steerDraft,
  isRedirectPending,
  redirectError,
  onChangePromptDraft,
  onChangePromptMode,
  onSendPrompt,
  onChangeSteerDraft,
  onSubmitRedirect,
}: RedirectDockProps) {
  const effectiveMode = promptModeOverride ?? mode;
  const trimmedPrompt = promptDraft.trim();
  const isPromptOverLimit = trimmedPrompt.length > 500;

  const trimmedSteer = steerDraft.trim();
  const isSteerOverLimit = trimmedSteer.length > 500;

  async function handlePromptSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmedPrompt || isPromptOverLimit || isSendPending) return;
    await onSendPrompt();
  }

  function handlePromptKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!trimmedPrompt || isPromptOverLimit || isSendPending) return;
      void onSendPrompt();
    }
  }

  async function handleRedirectSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmedSteer || isSteerOverLimit || isRedirectPending) return;
    await onSubmitRedirect(trimmedSteer);
  }

  if (!isStreaming) {
    return (
      <section
        aria-label="Prompt Composer"
        className="rounded-b-xl border-x border-b border-hairline bg-surface p-3 sm:p-4"
      >
        <form onSubmit={handlePromptSubmit} className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="sr-only" htmlFor="stage-prompt-composer">
              Ask honeybeeAI
            </label>
            <textarea
              id="stage-prompt-composer"
              rows={2}
              value={promptDraft}
              onChange={(e) => onChangePromptDraft(e.target.value)}
              onKeyDown={handlePromptKeyDown}
              placeholder={
                effectiveMode === "proof"
                  ? "Ask for mathematical intuition, invariants, or proofs without code (Enter to send)..."
                  : "Ask about Olivia Rodrigo's new album, SOUR, or GUTS (Enter to send)..."
              }
              className="min-h-[52px] w-full min-w-0 flex-1 resize-none rounded-md border border-hairline bg-elevated px-3 py-2.5 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
            />

            <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onChangePromptMode(
                      effectiveMode === "lyric" ? "proof" : "lyric"
                    )
                  }
                  aria-label={`Prompt mode: ${effectiveMode === "proof" ? "Proof" : "Lyric"}. Click to switch.`}
                  className={cn(
                    "min-h-[44px] min-w-[44px] rounded-md border px-2.5 font-mono text-[11px] font-semibold uppercase transition-colors",
                    effectiveMode === "proof"
                      ? "border-proof/40 bg-proof/15 text-proof hover:bg-proof/25"
                      : "border-lyric/40 bg-lyric/15 text-lyric hover:bg-lyric/25"
                  )}
                >
                  {effectiveMode === "proof" ? "Proof" : "Lyric"}
                </button>
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    isPromptOverLimit ? "text-danger" : "text-ink-muted"
                  )}
                >
                  {trimmedPrompt.length}/500
                </span>
              </div>

              <button
                type="submit"
                disabled={isSendPending || !trimmedPrompt || isPromptOverLimit}
                className={cn(
                  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md px-4 text-xs font-semibold text-canvas transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
                  effectiveMode === "proof"
                    ? "bg-proof hover:bg-proof/90"
                    : "bg-lyric hover:bg-lyric/90"
                )}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isSendPending ? "Sending..." : "Send"}</span>
              </button>
            </div>
          </div>

          {promptError && (
            <p role="alert" className="text-xs text-danger">
              {promptError}
            </p>
          )}
        </form>
      </section>
    );
  }

  return (
    <section
      aria-label="Mid-stream Redirect Dock"
      className="rounded-b-xl border-x border-b border-hairline bg-surface p-3 sm:p-4"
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
          Aborts current stream &amp; pivots live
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
      <form
        onSubmit={handleRedirectSubmit}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <label className="sr-only" htmlFor="redirect-steer-input">
          Custom redirect instruction
        </label>
        <input
          id="redirect-steer-input"
          type="text"
          value={steerDraft}
          onChange={(e) => onChangeSteerDraft(e.target.value)}
          placeholder="Steer honeybeeAI mid-thought (Enter to redirect)..."
          maxLength={540}
          className="min-h-[44px] min-w-0 flex-1 rounded-md border border-hairline bg-elevated px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
        />
        <button
          type="submit"
          disabled={isRedirectPending || !trimmedSteer || isSteerOverLimit}
          className={cn(
            "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-md px-4 text-xs font-semibold text-canvas transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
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
