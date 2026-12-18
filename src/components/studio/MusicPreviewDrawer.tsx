"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Square,
  X,
} from "lucide-react";
import type { MusicTrackResult } from "@/lib/music/olivia-tracks";
import { cn } from "@/lib/utils";
import { formatTrackTime } from "./useMusicPlayer";

type FilterChipId = "top-hits" | "sour" | "guts" | "all-american";

interface FilterChip {
  id: FilterChipId;
  label: string;
  queryString: string;
}

const FILTER_CHIPS: FilterChip[] = [
  {
    id: "top-hits",
    label: "Top Hits",
    queryString: "browse=1&oliviaOnly=1",
  },
  {
    id: "sour",
    label: "SOUR",
    queryString: "q=Olivia+Rodrigo+SOUR&oliviaOnly=1",
  },
  {
    id: "guts",
    label: "GUTS",
    queryString: "q=Olivia+Rodrigo+GUTS&oliviaOnly=1",
  },
  {
    id: "all-american",
    label: "All-American",
    queryString: "q=Olivia+Rodrigo+so+american&oliviaOnly=1",
  },
];

interface MusicPreviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTrack: MusicTrackResult | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  audioError: string | null;
  onToggleTrack: (track: MusicTrackResult) => void;
  onSeek: (seconds: number) => void;
  onStop: () => void;
}

function EqualizerBars({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex h-3.5 items-end gap-[2px]", className)}
    >
      <span
        className="animate-eq-bar h-full w-[3px] rounded-full bg-current"
        style={{ animationDelay: "0ms" }}
      />
      <span
        className="animate-eq-bar h-full w-[3px] rounded-full bg-current"
        style={{ animationDelay: "180ms" }}
      />
      <span
        className="animate-eq-bar h-full w-[3px] rounded-full bg-current"
        style={{ animationDelay: "340ms" }}
      />
    </span>
  );
}

export function MusicPreviewDrawer({
  isOpen,
  onClose,
  activeTrack,
  isPlaying,
  currentTime,
  duration,
  audioError,
  onToggleTrack,
  onSeek,
  onStop,
}: MusicPreviewDrawerProps) {
  const [searchInput, setSearchInput] = useState("");
  const [activeChip, setActiveChip] = useState<FilterChipId>("top-hits");
  const [tracks, setTracks] = useState<MusicTrackResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hasInitializedRef = useRef(false);

  const fetchTracks = useCallback(async (queryString: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/music/search?${queryString}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        tracks?: MusicTrackResult[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to load Apple Music previews.");
      }
      if (!controller.signal.aborted) {
        setTracks(Array.isArray(data.tracks) ? data.tracks : []);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      setFetchError(
        err instanceof Error
          ? err.message
          : "Unable to reach Apple Music preview catalog."
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      hasInitializedRef.current = false;
      abortRef.current?.abort();
      return;
    }

    const focusTimer = window.setTimeout(
      () => searchInputRef.current?.focus(),
      30
    );

    if (!hasInitializedRef.current) {
      hasInitializedRef.current = true;
      const trimmed = searchInput.trim();
      if (trimmed) {
        void fetchTracks(
          `q=${encodeURIComponent(trimmed)}&oliviaOnly=1`
        );
      } else {
        const chip =
          FILTER_CHIPS.find((c) => c.id === activeChip) ?? FILTER_CHIPS[0];
        void fetchTracks(chip.queryString);
      }
    }

    return () => window.clearTimeout(focusTimer);
  }, [isOpen, activeChip, searchInput, fetchTracks]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = searchInput.trim();
    if (!trimmed) return;

    const timer = window.setTimeout(() => {
      void fetchTracks(`q=${encodeURIComponent(trimmed)}&oliviaOnly=1`);
    }, 280);

    return () => window.clearTimeout(timer);
  }, [isOpen, searchInput, fetchTracks]);

  function handleSelectChip(chip: FilterChip) {
    setActiveChip(chip.id);
    setSearchInput("");
    void fetchTracks(chip.queryString);
  }

  function handleRetry() {
    const trimmed = searchInput.trim();
    if (trimmed) {
      void fetchTracks(`q=${encodeURIComponent(trimmed)}&oliviaOnly=1`);
      return;
    }
    const chip =
      FILTER_CHIPS.find((c) => c.id === activeChip) ?? FILTER_CHIPS[0];
    void fetchTracks(chip.queryString);
  }

  if (!isOpen) return null;

  const effectiveDuration = duration > 0 ? duration : 30;
  const clampedTime = Math.min(currentTime, effectiveDuration);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-canvas/80 sm:items-stretch"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="music-drawer-title"
        className="flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border-strong bg-surface shadow-2xl sm:h-full sm:w-[440px] sm:max-w-full sm:rounded-none sm:rounded-l-2xl sm:border-l sm:border-t-0"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-hairline px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-lyric/40 bg-lyric/15 text-lyric">
                <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h2
                id="music-drawer-title"
                className="font-serif text-lg font-semibold text-ink-primary"
              >
                Apple Music 30s Previews
              </h2>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Free Olivia Rodrigo studio previews — click any track to listen alongside the take.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close music preview drawer"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-elevated hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search + Curated Chips */}
        <div className="space-y-3 border-b border-hairline px-4 py-3 sm:px-5">
          <div className="relative flex items-center">
            <label className="sr-only" htmlFor="music-library-search">
              Search Olivia Rodrigo songs
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
            />
            <input
              ref={searchInputRef}
              id="music-library-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search Olivia Rodrigo songs..."
              className="min-h-[44px] w-full rounded-md border border-hairline bg-elevated pl-9 pr-3 text-sm text-ink-primary placeholder:text-ink-muted focus:border-lyric focus:outline-none focus-visible:ring-2 focus-visible:ring-lyric"
            />
          </div>

          <div
            role="group"
            aria-label="Curated Olivia Rodrigo collections"
            className="flex flex-wrap gap-1.5"
          >
            {FILTER_CHIPS.map((chip) => {
              const selected = !searchInput.trim() && activeChip === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleSelectChip(chip)}
                  className={cn(
                    "min-h-[44px] rounded-md border px-3 text-xs font-medium transition-colors duration-150",
                    selected
                      ? "border-lyric/60 bg-lyric/15 text-lyric"
                      : "border-hairline bg-elevated text-ink-secondary hover:border-border-strong hover:text-ink-primary"
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Track List */}
        <div className="studio-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {audioError && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-ink-primary"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <span>{audioError}</span>
            </div>
          )}

          {isLoading ? (
            <div className="space-y-2.5" aria-label="Loading tracks">
              {[0, 1, 2, 3, 4].map((skeleton) => (
                <div
                  key={skeleton}
                  className="flex items-center gap-3 rounded-lg border border-hairline bg-elevated p-2.5"
                >
                  <div className="h-12 w-12 shrink-0 animate-pulse rounded-md bg-surface" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-3.5 w-3/5 animate-pulse rounded bg-surface" />
                    <div className="h-3 w-2/5 animate-pulse rounded bg-surface" />
                  </div>
                  <div className="h-11 w-11 shrink-0 animate-pulse rounded-md bg-surface" />
                </div>
              ))}
            </div>
          ) : fetchError ? (
            <div className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-xs">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink-primary">
                    Could not load previews
                  </p>
                  <p className="mt-1 text-ink-secondary">{fetchError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRetry}
                className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-danger/50 bg-elevated px-3 text-xs font-semibold text-ink-primary hover:border-danger"
              >
                <RefreshCw className="h-3.5 w-3.5 text-danger" />
                <span>Retry</span>
              </button>
            </div>
          ) : tracks.length === 0 ? (
            <div className="rounded-lg border border-hairline bg-elevated p-5 text-center">
              <p className="font-serif text-base font-medium text-ink-primary">
                No matching previews found
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Try another Olivia Rodrigo song title or return to Top Hits.
              </p>
              <button
                type="button"
                onClick={() => handleSelectChip(FILTER_CHIPS[0])}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-md bg-lyric px-4 text-xs font-semibold text-canvas transition-colors hover:bg-lyric/90"
              >
                Show Top Hits
              </button>
            </div>
          ) : (
            <ul className="space-y-2" aria-label="Playable Olivia Rodrigo tracks">
              {tracks.map((track) => {
                const isActive = activeTrack?.trackId === track.trackId;
                const isCurrentlyPlaying = isActive && isPlaying;
                const hasPreview = Boolean(track.previewUrl);

                return (
                  <li
                    key={track.trackId}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border p-2.5 transition-colors duration-150",
                      isActive
                        ? "card-song-glow"
                        : "border-hairline bg-elevated hover:border-border-strong"
                    )}
                  >
                    {track.artworkUrl ? (
                      <img
                        src={track.artworkUrl}
                        alt={`${track.song} cover artwork`}
                        width={48}
                        height={48}
                        loading="lazy"
                        className="h-12 w-12 shrink-0 rounded-md border border-hairline object-cover"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-hairline bg-surface text-lyric"
                      >
                        <Music2 className="h-5 w-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="overflow-hidden text-ellipsis whitespace-nowrap text-sm font-semibold text-ink-primary">
                          {track.song}
                        </p>
                        <span className="shrink-0 rounded border border-lyric/35 bg-lyric/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-lyric">
                          30s
                        </span>
                      </div>
                      <p className="mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-ink-secondary">
                        {track.album ?? track.artist}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={!hasPreview}
                      onClick={() => onToggleTrack(track)}
                      aria-label={
                        !hasPreview
                          ? `${track.song} preview unavailable`
                          : isCurrentlyPlaying
                            ? `Pause ${track.song}`
                            : `Play 30s preview of ${track.song}`
                      }
                      className={cn(
                        "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45",
                        isCurrentlyPlaying
                          ? "bg-lyric text-canvas hover:bg-lyric/90"
                          : isActive
                            ? "border border-lyric bg-lyric/20 text-lyric hover:bg-lyric/30"
                            : "border border-hairline bg-surface text-ink-primary hover:border-lyric/60 hover:text-lyric"
                      )}
                    >
                      {isCurrentlyPlaying ? (
                        <div className="flex items-center gap-1">
                          <EqualizerBars />
                          <Pause className="h-3.5 w-3.5" />
                        </div>
                      ) : (
                        <Play className="h-4 w-4 fill-current" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Compact Bottom Now Playing Bar */}
        {activeTrack && (
          <div className="shrink-0 border-t border-lyric/40 bg-elevated px-4 py-3 sm:px-5">
            <div className="flex items-center gap-3">
              {activeTrack.artworkUrl ? (
                <img
                  src={activeTrack.artworkUrl}
                  alt={`${activeTrack.song} artwork`}
                  width={40}
                  height={40}
                  className="h-10 w-10 shrink-0 rounded-md border border-lyric/40 object-cover"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-lyric/40 bg-surface text-lyric"
                >
                  <Music2 className="h-4 w-4" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="overflow-hidden text-ellipsis whitespace-nowrap text-xs font-semibold text-ink-primary">
                    {activeTrack.song}
                  </p>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-lyric">
                    {formatTrackTime(clampedTime)} / {formatTrackTime(effectiveDuration)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  step={0.25}
                  value={clampedTime}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="Seek 30-second preview"
                  className="mt-1.5 h-1.5 w-full cursor-pointer accent-[#e2a43b]"
                />
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onToggleTrack(activeTrack)}
                  aria-label={isPlaying ? "Pause preview" : "Resume preview"}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md bg-lyric text-canvas transition-colors hover:bg-lyric/90"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop preview"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-hairline bg-surface text-ink-secondary transition-colors hover:border-border-strong hover:text-ink-primary"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              </div>
            </div>

            {activeTrack.appleMusicUrl && (
              <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2 text-[11px]">
                <span className="overflow-hidden text-ellipsis whitespace-nowrap font-mono text-ink-secondary">
                  {activeTrack.album ?? activeTrack.artist}
                </span>
                <a
                  href={activeTrack.appleMusicUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 font-medium text-lyric hover:underline"
                >
                  <span>Apple Music</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
