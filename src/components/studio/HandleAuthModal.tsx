"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LogOut, UserCheck, X } from "lucide-react";
import { isValidHandle } from "./studioState";
import type { SessionUser } from "./types";

interface HandleAuthModalProps {
  isOpen: boolean;
  viewer: SessionUser | null;
  notice: string | null;
  onClose: () => void;
  onAuthenticated: (user: SessionUser) => void;
  onSignedOut: () => void;
}

export function HandleAuthModal({
  isOpen,
  viewer,
  notice,
  onClose,
  onAuthenticated,
  onSignedOut,
}: HandleAuthModalProps) {
  const [handleInput, setHandleInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setHandleInput(viewer?.handle ?? "");
    setError(null);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [isOpen, viewer]);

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
    const cleaned = handleInput.trim().replace(/^@+/, "");
    if (!isValidHandle(cleaned)) {
      setError(
        "Handle must be 2–24 characters using letters, numbers, or underscores."
      );
      return;
    }

    setIsPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: SessionUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error ?? "Unable to join studio with that handle.");
        return;
      }
      onAuthenticated(data.user);
      onClose();
    } catch {
      setError("Network error while claiming handle. Try again.");
    } finally {
      setIsPending(false);
    }
  }

  async function handleSignOut() {
    setIsPending(true);
    setError(null);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
      onSignedOut();
      onClose();
    } catch {
      setError("Could not sign out right now.");
    } finally {
      setIsPending(false);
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
        aria-labelledby="handle-auth-title"
        className="w-full max-w-md rounded-xl border border-border-strong bg-surface p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="handle-auth-title"
              className="font-serif text-xl font-semibold text-ink-primary"
            >
              {viewer ? "Studio Handle" : "Join honeybeeAI Studio"}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {notice ??
                "Claim a lightweight handle to queue prompts, upvote, redirect streams, or hold the mic."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close handle modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-ink-secondary hover:bg-elevated hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="studio-handle-input"
              className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-ink-secondary"
            >
              Handle (2–24 chars: letters, digits, _)
            </label>
            <div className="relative flex items-center">
              <span className="pointer-events-none absolute left-3 font-mono text-sm text-ink-muted">
                @
              </span>
              <input
                ref={inputRef}
                id="studio-handle-input"
                type="text"
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="olivia_math"
                autoComplete="username"
                className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated pl-7 pr-3 font-mono text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md bg-lyric px-4 text-xs font-semibold text-canvas transition-colors hover:bg-lyric/90 disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" />
              <span>
                {isPending
                  ? "Saving..."
                  : viewer
                    ? "Update Handle"
                    : "Claim Handle"}
              </span>
            </button>

            {viewer && (
              <button
                type="button"
                onClick={handleSignOut}
                disabled={isPending}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-hairline bg-elevated px-3.5 text-xs font-medium text-ink-secondary hover:border-danger/60 hover:text-danger disabled:opacity-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}