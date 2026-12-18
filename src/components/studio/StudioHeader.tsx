"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  Copy,
  Home,
  Music2,
  Plus,
  Radio,
  Send,
  Users,
} from "lucide-react";
import type { MusicTrackResult } from "@/lib/music/olivia-tracks";
import { cn } from "@/lib/utils";
import type { HoneybeeMode, RoomDetail, SessionUser } from "./types";

interface StudioHeaderProps {
  room: RoomDetail | null;
  viewer: SessionUser | null;
  presenceCount: number;
  wakingMessage: string | null;
  telegramBotUsername?: string | null;
  isModePending: boolean;
  activeTrack?: MusicTrackResult | null;
  isTrackPlaying?: boolean;
  onSwitchMode: (mode: HoneybeeMode) => void;
  onOpenAuth: () => void;
  onOpenCreateRoom: () => void;
  onOpenMusicDrawer?: () => void;
}

export function StudioHeader({
  room,
  viewer,
  presenceCount,
  wakingMessage,
  telegramBotUsername,
  isModePending,
  activeTrack,
  isTrackPlaying = false,
  onSwitchMode,
  onOpenAuth,
  onOpenCreateRoom,
  onOpenMusicDrawer,
}: StudioHeaderProps) {
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const currentMode: HoneybeeMode = room?.mode ?? "lyric";
  const isLive = Boolean(room?.activeRunId);
  const cleanBot = telegramBotUsername?.trim().replace(/^@+/, "") || "";

  useEffect(() => {
    if (!menuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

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
    <header className="border-b border-hairline bg-surface px-3 py-2 sm:px-5">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
        {/* Left: Brand + Room Title + Subtle Rooms Dropdown */}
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

          {/* Subtle Rooms Dropdown */}
          <div ref={menuContainerRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-xs font-medium text-ink-secondary transition-colors duration-150 hover:border-border-strong hover:text-ink-primary"
            >
              <span>Rooms</span>
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform duration-150",
                  menuOpen && "rotate-180"
                )}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Room actions"
                className="absolute left-0 top-[calc(100%+6px)] z-50 w-56 rounded-xl border border-border-strong bg-elevated p-1.5 shadow-lg"
              >
                <Link
                  href="/"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-xs font-medium text-ink-primary transition-colors hover:bg-surface"
                >
                  <Home className="h-3.5 w-3.5 text-ink-secondary" />
                  <span>Main Stage (/)</span>
                </Link>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!room}
                  onClick={() => void handleCopyInvite()}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-left text-xs font-medium text-ink-primary transition-colors hover:bg-surface disabled:opacity-50"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-proof" />
                      <span className="text-proof">Copied Invite Link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-ink-secondary" />
                      <span>Copy Invite Link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenCreateRoom();
                  }}
                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-left text-xs font-medium text-ink-primary transition-colors hover:bg-surface"
                >
                  <Plus className="h-3.5 w-3.5 text-lyric" />
                  <span>+ New Private Room</span>
                </button>

                {onOpenMusicDrawer && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenMusicDrawer();
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-left text-xs font-medium text-ink-primary transition-colors hover:bg-surface"
                  >
                    <Music2 className="h-3.5 w-3.5 text-lyric" />
                    <span>Apple Music Previews</span>
                  </button>
                )}

                {cleanBot && (
                  <a
                    href={`https://t.me/${cleanBot}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-3 text-xs font-medium text-ink-primary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lyric"
                  >
                    <Send className="h-3.5 w-3.5 text-lyric" />
                    <span>Telegram Bot</span>
                  </a>
                )}
              </div>
            )}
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

          {/* Free Apple Music 30s Preview Library */}
          {onOpenMusicDrawer && (
            <button
              type="button"
              onClick={onOpenMusicDrawer}
              aria-label={
                activeTrack && isTrackPlaying
                  ? `Playing ${activeTrack.song} — open Apple Music previews`
                  : "Open Apple Music 30s previews"
              }
              className={cn(
                "inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lyric",
                activeTrack && isTrackPlaying
                  ? "border-lyric/60 bg-lyric/15 text-lyric hover:bg-lyric/20"
                  : "border-hairline bg-elevated text-ink-primary hover:border-lyric/60 hover:text-lyric"
              )}
            >
              <Music2 className="h-3.5 w-3.5 text-lyric" aria-hidden="true" />
              {activeTrack && isTrackPlaying ? (
                <>
                  <span
                    aria-hidden="true"
                    className="inline-flex h-3 items-end gap-[2px]"
                  >
                    <span
                      className="animate-eq-bar h-full w-[2px] rounded-full bg-lyric"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="animate-eq-bar h-full w-[2px] rounded-full bg-lyric"
                      style={{ animationDelay: "180ms" }}
                    />
                    <span
                      className="animate-eq-bar h-full w-[2px] rounded-full bg-lyric"
                      style={{ animationDelay: "340ms" }}
                    />
                  </span>
                  <span className="sm:hidden">Listen</span>
                  <span className="hidden max-w-[140px] overflow-hidden text-ellipsis whitespace-nowrap sm:inline">
                    {activeTrack.song}
                  </span>
                </>
              ) : (
                <span>Listen</span>
              )}
            </button>
          )}

          {/* Telegram Bot Link (Desktop/Tablet) */}
          {cleanBot && (
            <a
              href={`https://t.me/${cleanBot}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open Telegram Bot @${cleanBot}`}
              className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-hairline bg-elevated px-3 text-xs font-medium text-ink-primary transition-colors duration-150 hover:border-lyric/60 hover:text-lyric focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lyric"
            >
              <Send className="h-3.5 w-3.5 text-lyric" />
              <span>Telegram Bot</span>
            </a>
          )}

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
