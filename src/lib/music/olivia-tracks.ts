export interface MusicTrackResult {
  trackId: number;
  song: string;
  artist: string;
  album: string | null;
  genre: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  appleMusicUrl: string | null;
  durationMs: number | null;
}

export interface OliviaCatalogTrack {
  title: string;
  album: string;
  commonEnglishWord?: boolean;
}

export const OLIVIA_CATALOG: readonly OliviaCatalogTrack[] = [
  // SOUR (2021)
  { title: "brutal", album: "SOUR" },
  { title: "traitor", album: "SOUR" },
  { title: "drivers license", album: "SOUR" },
  { title: "1 step forward, 3 steps back", album: "SOUR" },
  { title: "deja vu", album: "SOUR" },
  { title: "good 4 u", album: "SOUR" },
  { title: "enough for you", album: "SOUR" },
  { title: "happier", album: "SOUR", commonEnglishWord: true },
  { title: "jealousy, jealousy", album: "SOUR" },
  { title: "favorite crime", album: "SOUR" },
  { title: "hope ur ok", album: "SOUR" },

  // GUTS (2023)
  { title: "all-american bitch", album: "GUTS" },
  { title: "bad idea right?", album: "GUTS" },
  { title: "vampire", album: "GUTS" },
  { title: "lacy", album: "GUTS" },
  { title: "ballad of a homeschooled girl", album: "GUTS" },
  { title: "making the bed", album: "GUTS" },
  { title: "logical", album: "GUTS", commonEnglishWord: true },
  { title: "get him back!", album: "GUTS" },
  { title: "love is embarrassing", album: "GUTS" },
  { title: "the grudge", album: "GUTS" },
  { title: "pretty isn't pretty", album: "GUTS" },
  { title: "teenage dream", album: "GUTS" },

  // GUTS (spilled)
  { title: "obsessed", album: "GUTS (spilled)" },
  { title: "girl i've always been", album: "GUTS (spilled)" },
  { title: "scared of my guitar", album: "GUTS (spilled)" },
  { title: "stranger", album: "GUTS (spilled)", commonEnglishWord: true },
  { title: "so american", album: "GUTS (spilled)" },

  // Soundtracks / early singles
  { title: "Can't Catch Me Now", album: "The Hunger Games: The Ballad of Songbirds & Snakes" },
  { title: "All I Want", album: "High School Musical: The Musical: The Series" },
  { title: "The Rose Song", album: "High School Musical: The Musical: The Series" },
  { title: "Take Me Home (4 Christmas)", album: "Single" },

  // you seem pretty sad for a girl so in love (2026)
  { title: "Drop Dead", album: "you seem pretty sad for a girl so in love" },
  { title: "Stupid Song", album: "you seem pretty sad for a girl so in love" },
  { title: "Honeybee", album: "you seem pretty sad for a girl so in love" },
  { title: "Maggots for Brains", album: "you seem pretty sad for a girl so in love" },
  { title: "U + Me = <3", album: "you seem pretty sad for a girl so in love" },
  { title: "My Way", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "Purple", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "The Cure", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "Begged", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "What's Wrong With Me?", album: "you seem pretty sad for a girl so in love" },
  { title: "Less", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "Expectations", album: "you seem pretty sad for a girl so in love", commonEnglishWord: true },
  { title: "Cigarette Smoke", album: "you seem pretty sad for a girl so in love" },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSmartQuotes(text: string): string {
  return text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
}

function buildTitlePattern(title: string): string {
  const lower = title.toLowerCase();
  if (lower === "u + me = <3") {
    return "u\\s*\\+\\s*me\\s*=\\s*<3";
  }
  if (lower === "take me home (4 christmas)") {
    return "take\\s+me\\s+home\\s*\\(?\\s*4\\s+christmas\\s*\\)?";
  }

  let hasTrailingPunct = false;
  let core = lower;
  if (core.endsWith("?") || core.endsWith("!")) {
    hasTrailingPunct = true;
    core = core.slice(0, -1);
  }

  let pattern = "";
  for (let i = 0; i < core.length; i += 1) {
    const ch = core[i];
    if (ch === "," && core[i + 1] === " ") {
      pattern += ",?\\s+";
      i += 1;
    } else if (ch === " ") {
      pattern += "\\s+";
    } else if (ch === "-") {
      pattern += "[-\\s]+";
    } else {
      pattern += escapeRegExp(ch);
    }
  }

  if (hasTrailingPunct) {
    pattern += "[?!]?";
  }
  return pattern;
}

interface CompiledTrackMatcher {
  track: OliviaCatalogTrack;
  wordRegex: RegExp;
  styledRegex: RegExp;
}

const COMPILED_TRACK_MATCHERS: CompiledTrackMatcher[] = OLIVIA_CATALOG.map((track) => {
  const corePattern = buildTitlePattern(track.title);
  const wordRegex = new RegExp(`(?<![\\p{L}\\p{N}_])(${corePattern})(?![\\p{L}\\p{N}_])`, "iu");
  const styledPattern = [
    `\\*+(${corePattern})\\*+`,
    `(?<![\\p{L}\\p{N}_])_+(${corePattern})_+(?![\\p{L}\\p{N}_])`,
    `\`+(${corePattern})\`+`,
    `(?<![\\p{L}\\p{N}_])"(${corePattern})[.,!?]?"`,
    `(?<![\\p{L}\\p{N}_])'(${corePattern})[.,!?]?'(?![\\p{L}\\p{N}_])`,
  ].join("|");
  const styledRegex = new RegExp(styledPattern, "iu");

  return {
    track,
    wordRegex,
    styledRegex,
  };
});

export function detectMentionedOliviaTracks(
  answerText: string,
  ragCitations?: Array<{ title: string; topic?: string }>
): string[] {
  const normalizedAnswer = normalizeSmartQuotes(answerText ?? "");
  const citationTitles = (ragCitations ?? [])
    .map((c) => normalizeSmartQuotes(c.title ?? ""))
    .filter((t) => t.length > 0);

  const citationMatchedSet = new Set<string>();
  for (const title of citationTitles) {
    for (const matcher of COMPILED_TRACK_MATCHERS) {
      if (matcher.wordRegex.test(title)) {
        citationMatchedSet.add(matcher.track.title);
      }
    }
  }

  const hits: Array<{ title: string; index: number; order: number }> = [];
  if (normalizedAnswer.trim().length > 0) {
    COMPILED_TRACK_MATCHERS.forEach((matcher, order) => {
      const allowUnstyled = !matcher.track.commonEnglishWord || citationMatchedSet.has(matcher.track.title);
      const regex = allowUnstyled ? matcher.wordRegex : matcher.styledRegex;
      const match = regex.exec(normalizedAnswer);
      if (match && typeof match.index === "number") {
        hits.push({
          title: matcher.track.title,
          index: match.index,
          order,
        });
      }
    });
  }

  if (hits.length > 0) {
    hits.sort((a, b) => (a.index !== b.index ? a.index - b.index : a.order - b.order));
    const seen = new Set<string>();
    const results: string[] = [];
    for (const hit of hits) {
      if (!seen.has(hit.title)) {
        seen.add(hit.title);
        results.push(hit.title);
        if (results.length >= 3) break;
      }
    }
    return results;
  }

  // Fallback to ragCitations titles when none matched in answerText
  const fallback: string[] = [];
  const seenFallback = new Set<string>();
  for (const title of citationTitles) {
    for (const matcher of COMPILED_TRACK_MATCHERS) {
      if (!seenFallback.has(matcher.track.title) && matcher.wordRegex.test(title)) {
        seenFallback.add(matcher.track.title);
        fallback.push(matcher.track.title);
        if (fallback.length >= 3) return fallback;
      }
    }
  }
  return fallback;
}

function normalizeForStrictMatch(raw: string): string {
  return normalizeSmartQuotes(raw)
    .toLowerCase()
    // Strip parenthetical / bracketed suffixes like "(from The Hunger Games...)" or "(4 Christmas)" or "[Live]"
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    // Strip common trailing edition tags like "- Live", "- Acoustic", "- From ..."
    .replace(
      /\s+-\s+(?:live|acoustic|remix|from|feat\.?|ft\.?|with|demo|edit|version|radio|single|explicit|clean|instrumental|bonus|karaoke|sped\s+up|slowed)\b.*$/i,
      ""
    )
    // Remove apostrophes so "can't" and "cant" normalize consistently
    .replace(/'/g, "")
    // Replace remaining punctuation with spaces
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isStrictOliviaMatch(
  requestedTrack: string,
  candidateTrackName: string,
  candidateArtistName: string
): boolean {
  if (!candidateArtistName.toLowerCase().includes("olivia rodrigo")) {
    return false;
  }

  const reqNorm = normalizeForStrictMatch(requestedTrack);
  const candNorm = normalizeForStrictMatch(candidateTrackName);

  if (!reqNorm || !candNorm) {
    return false;
  }

  if (candNorm === reqNorm) {
    return true;
  }

  if (candNorm.startsWith(`${reqNorm} `)) {
    return true;
  }

  const boundaryRegex = new RegExp(`(?:^|\\s)${escapeRegExp(reqNorm)}(?:$|\\s)`);
  return boundaryRegex.test(candNorm);
}
