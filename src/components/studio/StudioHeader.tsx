"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy, Plus, Radio, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { HoneybeeMode, RoomDetail, SessionUser } from "./types";

interface StudioHeaderProps {
  room: RoomDetail | null;
  viewer: SessionUser | null;
  presenceCount: number;
  wakingMessage: string | null;
  isModePending: boolean;
  onSwitchMode: (mode: HoneybeeMode) => void;
  onOpenAuth: () => void;
  onOpenCreateRoom: () => void;
}

export function StudioHeader({
  room,
  viewer,
  presenceCount,
  wakingMessage,
  isModePending,
  onSwitchMode,
  onOpenAuth,
  onOpenCreateRoom,
}: StudioHeaderProps) {
  const [copied, setCopied] = useState(false);
  const currentMode: HoneybeeMode = room?.mode ?? "lyric";
  const isLive = Boolean(room?.activeRunId);

  async function handleCopyInvite() {
    if (!room) return;
    const url =
      room.slug === "main-stage"
        ? `${window.location.origin}/`
        : `${window.location.origin}/room/${room.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <header className="border-b border-hairline bg-surface px-3 py-2.5 sm:px-5">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2.5">
        {/* Left: Brand + Room Title + Copy Invite + New Room */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-md px-1.5 text-ink-primary transition-colors hover:text-lyric"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-lyric/40 bg-lyric/15 text-lyric"
            >
              <Radio className="h-4 w-4" />
            </span>
            <span className="font-serif text-lg font-semibold tracking-tight">
              honeybeeAI
            </span>
          </Link>

          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-hairline sm:inline-block"
          />

          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="overflow-hidden text-ellipsis whitespace-nowrap font-serif text-base font-medium text-ink-primary sm:text-lg">
              {room?.title ?? "Main Stage"}
            </h1>
            {room && (
              <span className="hidden rounded-md border border-hairline bg-elevated px-2 py-0.5 font-mono text-[11px] text-ink-secondary sm:inline-block">
                /{room.slug}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyInvite}
              disabled={!room}
              aria-label="Copy room invite link"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-xs font-medium text-ink-primary transition-colors duration-150 hover:border-border-strong disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-proof" />
                  <span className="text-proof">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-ink-secondary" />
                  <span>Invite</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenCreateRoom}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-hairline bg-elevated px-3 text-xs font-medium text-ink-primary transition-colors duration-150 hover:border-border-strong"
            >
              <Plus className="h-3.5 w-3.5 text-lyric" />
              <span>New Room</span>
            </button>
          </div>
        </div>

        {/* Right: Status + Presence + Mode Switch + Auth */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {/* Live Status Pill */}
          <div
            aria-live="polite"
            className={cn(
              "inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 font-mono text-xs font-medium tracking-wide",
              wakingMessage
                ? "border-lyric/40 bg-lyric/15 text-lyric"
                : isLive
                  ? "border-lyric/40 bg-lyric/15 text-lyric"
                  : "border-hairline bg-elevated text-ink-secondary"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-2 w-2 rounded-full",
                wakingMessage || isLive
                  ? "animate-studio-pulse bg-lyric"
                  : "bg-ink-muted"
              )}
            />
            <span>
              {wakingMessage ? "WAKING GPU" : isLive ? "ON AIR" : "IDLE"}
            </span>
          </div>

          {/* Presence Pill */}
          <div
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-2.5 font-mono text-xs tabular-nums text-ink-secondary"
            title="Live room spectators"
          >
            <Users className="h-3.5 w-3.5 text-ink-muted" />
            <span>{presenceCount} watching</span>
          </div>

          {/* Mode Switch */}
          <div
            role="group"
            aria-label="Studio Mode"
            className="inline-flex rounded-md border border-hairline bg-canvas p-0.5"
          >
            <button
              type="button"
              disabled={isModePending || !room}
              aria-pressed={currentMode === "lyric"}
              onClick={() => onSwitchMode("lyric")}
              className={cn(
                "min-h-[44px] rounded-[5px] px-3 text-xs font-semibold transition-colors duration-150 disabled:opacity-60",
                currentMode === "lyric"
                  ? "bg-lyric text-canvas"
                  : "text-ink-secondary hover:text-ink-primary"
              )}
            >
              Lyric Mode
            </button>
            <button
              type="button"
              disabled={isModePending || !room}
              aria-pressed={currentMode === "proof"}
              onClick={() => onSwitchMode("proof")}
              className={cn(
                "min-h-[44px] rounded-[5px] px-3 text-xs font-semibold transition-colors duration-150 disabled:opacity-60",
                currentMode === "proof"
                  ? "bg-proof text-canvas"
                  : "text-ink-secondary hover:text-ink-primary"
              )}
            >
              Proof Mode
            </button>
          </div>

          {/* Handle / Join Button */}
          <button
            type="button"
            onClick={onOpenAuth}
            className={cn(
              "inline-flex min-h-[44px] items-center rounded-md px-3.5 text-xs font-semibold transition-colors duration-150",
              viewer
                ? "border border-border-strong bg-elevated font-mono text-ink-primary hover:border-lyric/60"
                : "bg-lyric text-canvas hover:bg-lyric/90"
            )}
          >
            {viewer ? `@${viewer.handle}` : "Join to Steer"}
          </button>
        </div>
      </div>
    </header>
  );
}