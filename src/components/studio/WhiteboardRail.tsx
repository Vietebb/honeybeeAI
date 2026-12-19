"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRightLeft, Clock, Mic, MicOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCountdownMmSs, getRemainingMicSeconds } from "./studioState";
import type { RoomDetail, SessionUser } from "./types";

interface StudioMicTopicCardProps {
  room: RoomDetail | null;
  viewer: SessionUser | null;
  isHandoffPending: boolean;
  handoffError: string | null;
  onHandoffMic: (targetHandle?: string) => Promise<boolean>;
}

export function StudioMicTopicCard({
  room,
  viewer,
  isHandoffPending,
  handoffError,
  onHandoffMic,
}: StudioMicTopicCardProps) {
  const [targetHandle, setTargetHandle] = useState("");
  const [showPassForm, setShowPassForm] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const rawDriverHandle = room?.activeDriverHandle ?? null;
  const expiresAt = room?.activeDriverExpiresAt ?? null;

  useEffect(() => {
    setNowMs(Date.now());
    if (!rawDriverHandle || !expiresAt) {
      return;
    }
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [rawDriverHandle, expiresAt]);

  const remainingSec = getRemainingMicSeconds(expiresAt, nowMs);
  const isLeaseExpired = Boolean(rawDriverHandle && expiresAt && remainingSec <= 0);
  const effectiveDriverHandle = isLeaseExpired ? null : rawDriverHandle;

  const isViewerDriver =
    Boolean(viewer) &&
    Boolean(effectiveDriverHandle) &&
    viewer?.handle.toLowerCase() === effectiveDriverHandle?.toLowerCase();

  const topic = room?.whiteboard?.topic?.trim() ?? "";
  const rollingSummary = room?.whiteboard?.rollingSummary?.trim() ?? "";

  async function handleClaimMic() {
    await onHandoffMic();
  }

  async function handleReleaseMic() {
    setShowPassForm(false);
    setTargetHandle("");
    await onHandoffMic();
  }

  async function handlePassSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = targetHandle.trim().replace(/^@+/, "");
    if (!cleaned) return;
    const ok = await onHandoffMic(cleaned);
    if (ok) {
      setTargetHandle("");
      setShowPassForm(false);
    }
  }

  return (
    <div className="border-b border-hairline">
      {/* Studio Mic + 3:00 Lease Countdown */}
      <div className="p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mic className="h-4 w-4 shrink-0 text-lyric" aria-hidden="true" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
              Studio Mic
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {effectiveDriverHandle && expiresAt && (
              <span
                aria-label="Mic lease time remaining"
                className="inline-flex items-center gap-1 rounded-md border border-hairline bg-elevated px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink-primary"
              >
                <Clock className="h-3 w-3 text-lyric" aria-hidden="true" />
                <span>{formatCountdownMmSs(remainingSec)}</span>
              </span>
            )}
            <span
              className={cn(
                "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                effectiveDriverHandle
                  ? "border-lyric/40 bg-lyric/10 text-lyric"
                  : "border-hairline bg-elevated text-ink-secondary"
              )}
            >
              {effectiveDriverHandle ? `@${effectiveDriverHandle}` : "Open Mic"}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-col gap-2">
          {!effectiveDriverHandle ? (
            <button
              type="button"
              onClick={() => void handleClaimMic()}
              disabled={isHandoffPending || !room}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-border-strong bg-elevated px-3 text-xs font-semibold text-ink-primary transition-colors duration-150 hover:border-lyric disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5 text-lyric" />
              <span>
                {isHandoffPending ? "Claiming Mic..." : "Claim Mic (3:00)"}
              </span>
            </button>
          ) : isViewerDriver ? (
            !showPassForm ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowPassForm(true)}
                  disabled={isHandoffPending}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-lyric px-3 text-xs font-semibold text-canvas transition-colors duration-150 hover:bg-lyric/90 disabled:opacity-50"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>Pass Mic</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleReleaseMic()}
                  disabled={isHandoffPending}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-xs font-semibold text-ink-secondary transition-colors duration-150 hover:border-border-strong hover:text-ink-primary disabled:opacity-50"
                >
                  <MicOff className="h-3.5 w-3.5" />
                  <span>Release</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handlePassSubmit} className="space-y-2">
                <label className="sr-only" htmlFor="pass-mic-handle">
                  Target handle to pass mic
                </label>
                <input
                  id="pass-mic-handle"
                  type="text"
                  value={targetHandle}
                  onChange={(e) => setTargetHandle(e.target.value)}
                  placeholder="Pass to @handle..."
                  className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated px-3 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={isHandoffPending || !targetHandle.trim()}
                    className="min-h-[44px] flex-1 rounded-md bg-lyric px-3 text-xs font-semibold text-canvas hover:bg-lyric/90 disabled:opacity-50"
                  >
                    {isHandoffPending ? "Passing..." : "Pass"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPassForm(false);
                      setTargetHandle("");
                    }}
                    className="min-h-[44px] rounded-md border border-hairline bg-elevated px-3 text-xs text-ink-secondary hover:text-ink-primary"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )
          ) : (
            <p className="text-xs text-ink-secondary">
              @{effectiveDriverHandle} holds the mic
              {expiresAt ? ` · auto-releases in ${formatCountdownMmSs(remainingSec)}` : "."}
            </p>
          )}

          {handoffError && (
            <p role="alert" className="text-xs text-danger">
              {handoffError}
            </p>
          )}
        </div>
      </div>

      {/* Compact Music Studio Context: CURRENT TOPIC + ROLLING MEMORY */}
      {(topic || rollingSummary) && (
        <div className="space-y-1.5 border-t border-hairline bg-canvas/35 px-3.5 py-2.5">
          {topic && (
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                CURRENT TOPIC
              </span>
              <span
                className="min-w-0 truncate text-right font-serif text-xs font-medium text-ink-primary"
                title={topic}
              >
                {topic}
              </span>
            </div>
          )}
          {rollingSummary && (
            <div className="space-y-0.5">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                ROLLING MEMORY
              </span>
              <p className="line-clamp-2 text-[11px] leading-snug text-ink-secondary">
                {rollingSummary}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export { StudioMicTopicCard as WhiteboardRail };
