"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Copy, Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidRoomSlug } from "./studioState";
import type { HoneybeeMode, RoomSummary } from "./types";

interface CreateRoomModalProps {
  isOpen: boolean;
  defaultMode: HoneybeeMode;
  onClose: () => void;
  onRequireAuth: (notice: string) => void;
}

export function CreateRoomModal({
  isOpen,
  defaultMode,
  onClose,
  onRequireAuth,
}: CreateRoomModalProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [mode, setMode] = useState<HoneybeeMode>(defaultMode);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [created, setCreated] = useState<{
    room: RoomSummary;
    shareUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCreated(null);
    setMode(defaultMode);
    const id = window.setTimeout(() => titleRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [isOpen, defaultMode]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanSlug = slug.trim().toLowerCase();

    if (cleanTitle.length < 1 || cleanTitle.length > 80) {
      setError("Room title must be between 1 and 80 characters.");
      return;
    }

    if (cleanSlug.length > 0 && !isValidRoomSlug(cleanSlug)) {
      setError(
        "Slug must be 2–48 lowercase letters, digits, or hyphens."
      );
      return;
    }

    setIsPending(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          ...(cleanSlug ? { slug: cleanSlug } : {}),
          mode,
        }),
      });

      if (res.status === 401) {
        onClose();
        onRequireAuth("Claim a handle to create a shareable room — your room title is kept.");
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        room?: RoomSummary;
        shareUrl?: string;
        error?: string;
      };

      if (!res.ok || !data.room) {
        setError(data.error ?? "Unable to create room.");
        return;
      }

      const fullUrl =
        data.shareUrl && data.shareUrl.startsWith("http")
          ? data.shareUrl
          : `${window.location.origin}/room/${data.room.slug}`;
      setCreated({ room: data.room, shareUrl: fullUrl });
      setTitle("");
      setSlug("");
    } catch {
      setError("Network error creating room. Try again.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleCopyShareUrl() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-room-title"
        className="w-full max-w-md rounded-xl border border-border-strong bg-surface p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="create-room-title"
              className="font-serif text-xl font-semibold text-ink-primary"
            >
              {created ? "Room Ready" : "Open a Shareable Studio"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {created
                ? "Share the invite link or enter the room directly."
                : "Spin up a live multiplayer room with its own whiteboard, queue, and mode."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create room modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-ink-secondary hover:bg-elevated hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {created ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-md border border-hairline bg-elevated p-3">
              <p className="font-serif text-base font-medium text-ink-primary">
                {created.room.title}
              </p>
              <p className="mt-1 break-all font-mono text-xs text-ink-secondary">
                {created.shareUrl}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCopyShareUrl}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-hairline bg-elevated px-3.5 text-xs font-medium text-ink-primary hover:border-border-strong"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-proof" />
                    <span className="text-proof">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy URL</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push(`/room/${created.room.slug}`);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-lyric px-4 text-xs font-semibold text-canvas hover:bg-lyric/90"
              >
                <span>Enter Room</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div>
              <label
                htmlFor="new-room-title"
                className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-secondary"
              >
                Room Title
              </label>
              <input
                ref={titleRef}
                id="new-room-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="DP Invariants & GUTS Night"
                maxLength={80}
                className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated px-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="new-room-slug"
                className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-secondary"
              >
                Custom Slug (optional)
              </label>
              <input
                id="new-room-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="dp-guts-session"
                maxLength={48}
                className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated px-3 font-mono text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
              />
            </div>

            <div>
              <span className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-secondary">
                Starting Mode
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={mode === "lyric"}
                  onClick={() => setMode("lyric")}
                  className={cn(
                    "min-h-[44px] rounded-md border px-3 text-xs font-semibold transition-colors",
                    mode === "lyric"
                      ? "border-lyric bg-lyric text-canvas"
                      : "border-hairline bg-elevated text-ink-secondary hover:text-ink-primary"
                  )}
                >
                  Lyric Mode
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "proof"}
                  onClick={() => setMode("proof")}
                  className={cn(
                    "min-h-[44px] rounded-md border px-3 text-xs font-semibold transition-colors",
                    mode === "proof"
                      ? "border-proof bg-proof text-canvas"
                      : "border-hairline bg-elevated text-ink-secondary hover:text-ink-primary"
                  )}
                >
                  Proof Mode
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isPending}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-md bg-lyric px-4 text-xs font-semibold text-canvas hover:bg-lyric/90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{isPending ? "Creating Room..." : "Create Room"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}