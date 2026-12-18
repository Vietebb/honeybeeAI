"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MusicTrackResult } from "@/lib/music/olivia-tracks";

const DEFAULT_PREVIEW_DURATION_S = 30;

export function formatTrackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const rounded = Math.floor(seconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export interface MusicPlayerState {
  activeTrack: MusicTrackResult | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  audioError: string | null;
  playTrack: (track: MusicTrackResult) => Promise<void>;
  togglePlay: (track: MusicTrackResult) => void;
  pause: () => void;
  stop: () => void;
  seek: (seconds: number) => void;
}

export function useMusicPlayer(): MusicPlayerState {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeTrackRef = useRef<MusicTrackResult | null>(null);

  const [activeTrack, setActiveTrack] = useState<MusicTrackResult | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEFAULT_PREVIEW_DURATION_S);
  const [audioError, setAudioError] = useState<string | null>(null);

  activeTrackRef.current = activeTrack;

  useEffect(() => {
    if (typeof window === "undefined") return;

    const audio = new Audio();
    audio.preload = "metadata";
    audioRef.current = audio;

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };

    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };

    const handlePlay = () => {
      setIsPlaying(true);
      setAudioError(null);
    };

    const handlePause = () => {
      setIsPlaying(false);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    const handleError = () => {
      // Ignore error events triggered when clearing src on stop()
      if (!audio.getAttribute("src")) return;
      setIsPlaying(false);
      setAudioError("Could not play this Apple Music 30s preview.");
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, []);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setActiveTrack(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(DEFAULT_PREVIEW_DURATION_S);
    setAudioError(null);
  }, []);

  const playTrack = useCallback(async (track: MusicTrackResult) => {
    if (!track.previewUrl) {
      setActiveTrack(track);
      setIsPlaying(false);
      setCurrentTime(0);
      setAudioError("No 30s preview stream is available for this track.");
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    setAudioError(null);
    const isSameTrack =
      activeTrackRef.current?.trackId === track.trackId &&
      audio.getAttribute("src") === track.previewUrl;

    if (!isSameTrack) {
      audio.pause();
      audio.currentTime = 0;
      setCurrentTime(0);
      setDuration(DEFAULT_PREVIEW_DURATION_S);
      setActiveTrack(track);
      audio.src = track.previewUrl;
      audio.load();
    } else if (audio.ended) {
      audio.currentTime = 0;
      setCurrentTime(0);
    }

    try {
      await audio.play();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }
      setIsPlaying(false);
      setAudioError("Playback was blocked or unavailable. Click Play to retry.");
    }
  }, []);

  const togglePlay = useCallback(
    (track: MusicTrackResult) => {
      const audio = audioRef.current;
      const isSame = activeTrackRef.current?.trackId === track.trackId;
      if (isSame && audio && !audio.paused) {
        pause();
        return;
      }
      void playTrack(track);
    },
    [pause, playTrack]
  );

  const seek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const maxTime =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : duration;
      const clamped = Math.max(0, Math.min(seconds, maxTime));
      audio.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration]
  );

  return {
    activeTrack,
    isPlaying,
    currentTime,
    duration,
    audioError,
    playTrack,
    togglePlay,
    pause,
    stop,
    seek,
  };
}
