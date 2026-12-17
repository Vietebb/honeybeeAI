"use client";

import { useState, type FormEvent } from "react";
import { ExternalLink, Mic, Pin, Sparkles, Youtube } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RoomDetail, SessionUser } from "./types";

interface WhiteboardRailProps {
  room: RoomDetail | null;
  viewer: SessionUser | null;
  isHandoffPending: boolean;
  handoffError: string | null;
  onHandoffMic: (targetHandle?: string) => Promise<boolean>;
}

export function WhiteboardRail({
  room,
  viewer,
  isHandoffPending,
  handoffError,
  onHandoffMic,
}: WhiteboardRailProps) {
  const [targetHandle, setTargetHandle] = useState("");
  const [showPassForm, setShowPassForm] = useState(false);

  const whiteboard = room?.whiteboard;
  const activeDriverHandle = room?.activeDriverHandle ?? null;
  const isViewerDriver =
    Boolean(viewer) &&
    Boolean(activeDriverHandle) &&
    viewer?.handle.toLowerCase() === activeDriverHandle?.toLowerCase();

  async function handleClaimMic() {
    await onHandoffMic();
  }

  async function handlePassSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = targetHandle.trim().replace(/^@+/, "");
    const ok = await onHandoffMic(cleaned || undefined);
    if (ok) {
      setTargetHandle("");
      setShowPassForm(false);
    }
  }

  return (
    <aside
      aria-label="Pinned Whiteboard and Mic Handoff"
      className="flex h-full flex-col rounded-xl border border-hairline bg-surface"
    >
      {/* Mic Handoff Section */}
      <div className="border-b border-hairline p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mic className="h-4 w-4 text-lyric" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
              Studio Mic
            </span>
          </div>
          <span
            className={cn(
              "rounded-md border px-2 py-0.5 font-mono text-[11px]",
              activeDriverHandle
                ? "border-lyric/40 bg-lyric/10 text-lyric"
                : "border-hairline bg-elevated text-ink-secondary"
            )}
          >
            {activeDriverHandle ? `@${activeDriverHandle}` : "Open Mic"}
          </span>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
          {activeDriverHandle
            ? isViewerDriver
              ? "You hold the room mic. Pass control to another handle when ready."
              : `@${activeDriverHandle} currently holds the driver mic.`
            : "No active driver yet. Claim the mic to steer the room."}
        </p>

        <div className="mt-3 flex flex-col gap-2">
          {!activeDriverHandle || !isViewerDriver ? (
            <button
              type="button"
              onClick={handleClaimMic}
              disabled={isHandoffPending || !room}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-border-strong bg-elevated px-3 text-xs font-semibold text-ink-primary transition-colors duration-150 hover:border-lyric disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5 text-lyric" />
              <span>{isHandoffPending ? "Updating Mic..." : "Claim Mic"}</span>
            </button>
          ) : (
            <>
              {!showPassForm ? (
                <button
                  type="button"
                  onClick={() => setShowPassForm(true)}
                  disabled={isHandoffPending}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-lyric px-3 text-xs font-semibold text-canvas transition-colors duration-150 hover:bg-lyric/90 disabled:opacity-50"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Pass Mic</span>
                </button>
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
                    placeholder="@handle (blank to release)"
                    className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated px-3 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={isHandoffPending}
                      className="min-h-[44px] flex-1 rounded-md bg-lyric px-3 text-xs font-semibold text-canvas hover:bg-lyric/90 disabled:opacity-50"
                    >
                      {isHandoffPending ? "Passing..." : "Confirm Pass"}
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
              )}
            </>
          )}

          {handoffError && (
            <p role="alert" className="text-xs text-danger">
              {handoffError}
            </p>
          )}
        </div>
      </div>

      {/* Pinned Whiteboard Section */}
      <div className="studio-scrollbar flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex items-center gap-2">
          <Pin className="h-4 w-4 text-proof" />
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
            Whiteboard
          </h2>
        </div>

        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            Current Topic
          </p>
          <p className="mt-1 font-serif text-base font-medium text-ink-primary break-words">
            {whiteboard?.topic?.trim() || "Waiting for first turn"}
          </p>
        </div>

        <div className="border-t border-hairline pt-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
            Rolling Memory
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-secondary break-words">
            {whiteboard?.rollingSummary?.trim() ||
              "Shared room context, mathematical invariants, and lyric motifs pin here automatically after each turn."}
          </p>
        </div>

        {whiteboard && whiteboard.invariants.length > 0 && (
          <div className="border-t border-hairline pt-3">
            <p className="font-mono text-[11px] uppercase tracking-wider text-proof">
              Proof Invariants
            </p>
            <ul className="mt-2 space-y-1.5">
              {whiteboard.invariants.map((inv, idx) => (
                <li
                  key={`${inv}-${idx}`}
                  className="border-l-2 border-proof/60 pl-2.5 text-xs leading-relaxed text-ink-primary break-words"
                >
                  {inv}
                </li>
              ))}
            </ul>
          </div>
        )}

        {whiteboard && whiteboard.lyricMotifs.length > 0 && (
          <div className="border-t border-hairline pt-3">
            <p className="font-mono text-[11px] uppercase tracking-wider text-lyric">
              Lyric Motifs
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {whiteboard.lyricMotifs.map((motif, idx) => (
                <span
                  key={`${motif}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-md border border-lyric/30 bg-lyric/10 px-2 py-1 text-xs text-ink-primary"
                >
                  <Sparkles className="h-3 w-3 text-lyric" />
                  <span className="break-words">{motif}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {whiteboard && whiteboard.citations.length > 0 && (
          <div className="border-t border-hairline pt-3">
            <p className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
              Grounded Sources
            </p>
            <ul className="mt-2 space-y-2">
              {whiteboard.citations.map((cit) => {
                const isYouTube =
                  cit.sourceUrl?.includes("youtube.com") ||
                  cit.sourceUrl?.includes("youtu.be");
                return (
                  <li key={cit.id}>
                    {cit.sourceUrl ? (
                      <a
                        href={cit.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[44px] items-start justify-between gap-2 rounded-md border border-hairline bg-elevated px-2.5 py-2 text-xs transition-colors duration-150 hover:border-proof/60"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 font-medium text-ink-primary break-words">
                            {isYouTube && (
                              <Youtube className="h-3.5 w-3.5 shrink-0 text-proof" />
                            )}
                            <span>{cit.title}</span>
                          </span>
                          <span className="mt-0.5 block font-mono text-[10px] text-ink-secondary">
                            {cit.topic}
                          </span>
                        </span>
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      </a>
                    ) : (
                      <div className="rounded-md border border-hairline bg-elevated px-2.5 py-2 text-xs">
                        <p className="font-medium text-ink-primary break-words">
                          {cit.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-ink-secondary">
                          {cit.topic}
                        </p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}