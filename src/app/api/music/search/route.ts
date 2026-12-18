import { NextResponse } from "next/server";
import { isStrictOliviaMatch, type MusicTrackResult } from "@/lib/music/olivia-tracks";

export type { MusicTrackResult };

interface ItunesRawTrack {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  trackTimeMillis?: number;
}

interface ItunesSearchResponse {
  results?: ItunesRawTrack[];
}

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
};

function mapItunesTrack(item: ItunesRawTrack): MusicTrackResult {
  return {
    trackId: Number(item.trackId),
    song: String(item.trackName).slice(0, 120),
    artist: String(item.artistName).slice(0, 80),
    album: item.collectionName ? String(item.collectionName).slice(0, 120) : null,
    genre: item.primaryGenreName ? String(item.primaryGenreName).slice(0, 60) : null,
    artworkUrl: item.artworkUrl100
      ? String(item.artworkUrl100).replace("100x100bb", "300x300bb")
      : null,
    previewUrl: item.previewUrl ? String(item.previewUrl) : null,
    appleMusicUrl: item.trackViewUrl ? String(item.trackViewUrl) : null,
    durationMs: typeof item.trackTimeMillis === "number" ? item.trackTimeMillis : null,
  };
}

function deduplicateByTrackId(items: MusicTrackResult[]): MusicTrackResult[] {
  const seen = new Set<number>();
  const unique: MusicTrackResult[] = [];
  for (const item of items) {
    if (!seen.has(item.trackId)) {
      seen.add(item.trackId);
      unique.push(item);
    }
  }
  return unique;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const trackParam = (searchParams.get("track") ?? "").trim();
  const rawQuery = (searchParams.get("q") ?? "").trim();
  const browse = searchParams.get("browse") === "1";
  const oliviaOnly = searchParams.get("oliviaOnly") !== "0";

  // Mode 1: Exact track lookup (?track=<songName>)
  if (trackParam.length > 0) {
    if (trackParam.length > 120) {
      return NextResponse.json(
        {
          track: null as MusicTrackResult | null,
          tracks: [] satisfies MusicTrackResult[],
          error: "Track query too long.",
        },
        { status: 400 }
      );
    }

    try {
      const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(
        `Olivia Rodrigo ${trackParam}`
      )}&entity=song&limit=10`;

      const res = await fetch(endpoint, {
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(6000),
        headers: { Accept: "application/json" },
      });

      if (!res.ok) {
        return NextResponse.json(
          {
            track: null as MusicTrackResult | null,
            tracks: [] satisfies MusicTrackResult[],
            error: "Music catalog unavailable.",
          },
          { status: 502 }
        );
      }

      const data = (await res.json()) as ItunesSearchResponse;
      const mapped = (data.results ?? [])
        .filter((item) => {
          if (!item.trackId || !item.trackName || !item.artistName || !item.previewUrl) {
            return false;
          }
          return isStrictOliviaMatch(trackParam, item.trackName, item.artistName);
        })
        .map(mapItunesTrack);

      const matches = deduplicateByTrackId(mapped);

      return NextResponse.json(
        { track: matches[0] ?? null, tracks: matches },
        { headers: CACHE_HEADERS }
      );
    } catch {
      return NextResponse.json(
        {
          track: null as MusicTrackResult | null,
          tracks: [] satisfies MusicTrackResult[],
          error: "Failed to search tracks.",
        },
        { status: 500 }
      );
    }
  }

  // Mode 2: Free-text search / browse (?q=<query>&oliviaOnly=1&browse=1)
  if (!browse && rawQuery.length < 2) {
    return NextResponse.json({ tracks: [] satisfies MusicTrackResult[] });
  }

  const query = rawQuery.length >= 2 ? rawQuery : "Olivia Rodrigo";

  if (query.length > 80) {
    return NextResponse.json(
      { tracks: [] satisfies MusicTrackResult[], error: "Search query too long." },
      { status: 400 }
    );
  }

  try {
    const searchTerm =
      oliviaOnly && !query.toLowerCase().includes("olivia")
        ? `Olivia Rodrigo ${query}`
        : query;

    const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(
      searchTerm
    )}&entity=song&limit=15`;

    const res = await fetch(endpoint, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(6000),
      headers: { Accept: "application/json" },
    });

    if (!res.ok) {
      return NextResponse.json(
        { tracks: [] satisfies MusicTrackResult[], error: "Music catalog unavailable." },
        { status: 502 }
      );
    }

    const data = (await res.json()) as ItunesSearchResponse;
    const mapped = (data.results ?? [])
      .filter((item) => {
        if (!item.trackId || !item.trackName || !item.artistName || !item.previewUrl) {
          return false;
        }
        if (oliviaOnly && !item.artistName.toLowerCase().includes("olivia rodrigo")) {
          return false;
        }
        return true;
      })
      .map(mapItunesTrack);

    const tracks = deduplicateByTrackId(mapped).slice(0, 10);

    return NextResponse.json({ tracks }, { headers: CACHE_HEADERS });
  } catch {
    return NextResponse.json(
      { tracks: [] satisfies MusicTrackResult[], error: "Failed to search tracks." },
      { status: 500 }
    );
  }
}
