import type { SupabaseClient } from "@supabase/supabase-js";
import type { KnowledgeChunk, KnowledgeDomain } from "../ai/types";
import { HONEYBEE_SEED_CORPUS, type SeedCorpusEntry } from "./seed-corpus";

const seededClients = new WeakSet<object>();
const inFlightByClient = new WeakMap<object, Promise<void>>();

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "of",
  "to",
  "in",
  "on",
  "for",
  "with",
  "is",
  "are",
  "was",
  "were",
  "be",
  "this",
  "that",
  "it",
  "as",
  "at",
  "by",
  "from",
  "how",
  "why",
  "what",
  "when",
  "where",
  "who",
  "me",
  "my",
  "explain",
  "please",
  "tell",
  "about",
  "can",
  "you",
  "your",
  "give",
  "show",
  "find",
  "prove",
  "using",
  "does",
  "do",
  "starting",
]);

const GENERIC_QUERY_TOKENS = new Set([
  "one",
  "two",
  "three",
  "four",
  "five",
  "first",
  "consecutive",
  "equal",
  "equals",
  "invariant",
  "invariants",
  "sum",
  "sums",
  "number",
  "numbers",
  "integer",
  "integers",
  "positive",
  "natural",
  "value",
  "values",
  "math",
  "problem",
  "problems",
  "question",
  "song",
  "songs",
  "track",
  "tracks",
  "album",
  "lyric",
  "lyrics",
  "olivia",
  "rodrigo",
]);

const SOFT_TOPIC_TOKENS = new Set(["beginner", "youtube", "video", "videos"]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWordMatch(text: string, token: string): boolean {
  if (!text || !token) {
    return false;
  }
  const suffix = token.length >= 4 ? "(?:s|es)?" : "";
  const exactRe = new RegExp(
    `(?:^|[^a-z0-9])${escapeRegExp(token)}${suffix}(?=$|[^a-z0-9])`
  );
  if (exactRe.test(text)) {
    return true;
  }
  if (token.length >= 5 && token.endsWith("s") && !token.endsWith("ss")) {
    const singular = token.slice(0, -1);
    const stemRe = new RegExp(
      `(?:^|[^a-z0-9])${escapeRegExp(singular)}(?:s|es)?(?=$|[^a-z0-9])`
    );
    return stemRe.test(text);
  }
  return false;
}

interface ChunkQueryScore {
  rawScore: number;
  specificMatches: number;
  strongMatches: number;
  phraseMatches: number;
  tokenCount: number;
}

function isStrongLexicalMatch(score: ChunkQueryScore): boolean {
  return (
    score.rawScore >= 3.5 &&
    (score.phraseMatches > 0 ||
      score.strongMatches >= 1 ||
      score.specificMatches >= 3)
  );
}

function scoreChunkAgainstQuery(
  entry: Pick<SeedCorpusEntry | KnowledgeChunk, "title" | "topic" | "content" | "metadata">,
  query: string
): ChunkQueryScore {
  const tokens = tokenizeSearchQuery(query);
  const lowerQuery = query.toLowerCase();
  const titleLower = entry.title.toLowerCase();
  const topicLower = entry.topic.toLowerCase();
  const contentLower = entry.content.toLowerCase();
  const keywords = Array.isArray(entry.metadata?.keywords)
    ? entry.metadata.keywords.map((k) => String(k).toLowerCase())
    : [];

  let rawScore = 0;
  let specificMatches = 0;
  let strongMatches = 0;
  let phraseMatches = 0;

  for (const token of tokens) {
    const isGeneric = GENERIC_QUERY_TOKENS.has(token);
    const isSoft = SOFT_TOPIC_TOKENS.has(token);
    const weight = isGeneric ? 0.15 : isSoft ? 0.3 : 1.0;

    if (hasWordMatch(titleLower, token)) {
      rawScore += 4 * weight;
      if (!isGeneric && !isSoft) {
        specificMatches += 1;
        strongMatches += 1;
      }
    }
    if (hasWordMatch(topicLower, token)) {
      rawScore += 3 * weight;
      if (!isGeneric && !isSoft) {
        specificMatches += 1;
        strongMatches += 1;
      }
    }
    if (keywords.some((kw) => hasWordMatch(kw, token))) {
      rawScore += 3.5 * weight;
      if (!isGeneric && !isSoft) {
        specificMatches += 1;
        strongMatches += 1;
      }
    }
    if (hasWordMatch(contentLower, token)) {
      rawScore += 1.5 * weight;
      if (!isGeneric && !isSoft) {
        specificMatches += 1;
      }
    }
  }

  for (const kw of keywords) {
    if (kw.includes(" ") && lowerQuery.includes(kw)) {
      rawScore += 6;
      phraseMatches += 1;
    }
  }

  return {
    rawScore,
    specificMatches,
    strongMatches,
    phraseMatches,
    tokenCount: tokens.length,
  };
}

export function resetKnowledgeSeedCacheForTests(): void {
  // WeakSet / WeakMap entries automatically drop when test mock objects are GC'd;
  // kept as a clean explicit hook for test clarity.
}

export function tokenizeSearchQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

interface RawKnowledgeRow {
  id?: string;
  domain: string;
  title: string;
  topic: string;
  content: string;
  source_url?: string | null;
  sourceUrl?: string | null;
  metadata?: Record<string, unknown> | null;
  similarity?: number | null;
  score?: number | null;
  rank?: number | null;
}

function mapRowToKnowledgeChunk(
  row: RawKnowledgeRow,
  fallbackSimilarity = 0.5
): KnowledgeChunk {
  const rawSim =
    typeof row.similarity === "number"
      ? row.similarity
      : typeof row.score === "number"
        ? row.score
        : typeof row.rank === "number"
          ? row.rank
          : fallbackSimilarity;

  const domain: KnowledgeDomain =
    row.domain === "cp_math" ? "cp_math" : "olivia_lyric";

  return {
    id: row.id ?? `${domain}:${row.title.slice(0, 32)}`,
    domain,
    title: row.title,
    topic: row.topic,
    content: row.content,
    sourceUrl: row.source_url ?? row.sourceUrl ?? null,
    metadata:
      row.metadata && typeof row.metadata === "object" ? row.metadata : {},
    similarity: Number.isFinite(rawSim) ? rawSim : fallbackSimilarity,
  };
}

/**
 * Pure deterministic keyword/metadata scorer used as `$0` fallback when Postgres
 * `plainto_tsquery` returns 0 rows (e.g., conversational queries) or in offline tests.
 */
export function rankSeedChunksByQuery(
  entries: ReadonlyArray<SeedCorpusEntry | KnowledgeChunk>,
  domain: KnowledgeDomain,
  query: string,
  matchCount = 4
): KnowledgeChunk[] {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  const domainEntries = entries.filter((e) => e.domain === domain);
  const scored = domainEntries
    .map((entry, idx) => {
      const score = scoreChunkAgainstQuery(entry, cleanQuery);
      if (!isStrongLexicalMatch(score)) {
        return null;
      }

      const denom = Math.max(1, score.tokenCount) * 6 + 4;
      const normalizedSimilarity = Math.min(
        0.99,
        Number((0.2 + score.rawScore / denom).toFixed(4))
      );

      if (normalizedSimilarity < 0.28) {
        return null;
      }

      const chunkId =
        "id" in entry && typeof entry.id === "string"
          ? entry.id
          : `seed-${domain}-${idx + 1}`;

      return {
        chunk: {
          id: chunkId,
          domain,
          title: entry.title,
          topic: entry.topic,
          content: entry.content,
          sourceUrl: entry.sourceUrl ?? null,
          metadata: entry.metadata ?? {},
          similarity: normalizedSimilarity,
        } satisfies KnowledgeChunk,
        rawScore: score.rawScore,
        idx,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  scored.sort((a, b) => {
    if (b.rawScore !== a.rawScore) {
      return b.rawScore - a.rawScore;
    }
    return a.idx - b.idx;
  });

  return scored.slice(0, Math.max(1, matchCount)).map((item) => item.chunk);
}

async function computeOpenAIEmbedding384(
  text: string
): Promise<number[] | null> {
  const apiKey = (process.env.OPENAI_EMBEDDING_API_KEY ?? "").trim();
  if (!apiKey) {
    return null;
  }

  try {
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify({
        model: "text-embedding-3-small",
        dimensions: 384,
        input: text.slice(0, 4000),
      }),
    });

    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const vector = payload.data?.[0]?.embedding;
    if (Array.isArray(vector) && vector.length === 384) {
      return vector;
    }
    return null;
  } catch {
    return null;
  }
}

export async function ensureKnowledgeSeeded(
  supabaseAdmin: SupabaseClient
): Promise<void> {
  if (seededClients.has(supabaseAdmin)) {
    return;
  }

  const existingPromise = inFlightByClient.get(supabaseAdmin);
  if (existingPromise) {
    return existingPromise;
  }

  const seedWork = (async () => {
    const { data: existingRows, error: selectError } = await supabaseAdmin
      .from("hb_knowledge_chunks")
      .select("domain, title");

    if (selectError) {
      throw new Error(
        `Failed to inspect hb_knowledge_chunks before seeding: ${selectError.message}`
      );
    }

    const existingKeys = new Set(
      (existingRows ?? []).map(
        (row: { domain: string; title: string }) =>
          `${row.domain}::${row.title}`
      )
    );

    const missing = HONEYBEE_SEED_CORPUS.filter(
      (entry) => !existingKeys.has(`${entry.domain}::${entry.title}`)
    );

    if (missing.length > 0) {
      const rowsToInsert = await Promise.all(
        missing.map(async (entry) => {
          const embedding = await computeOpenAIEmbedding384(
            `${entry.title}\n${entry.topic}\n${entry.content}`
          );
          return {
            domain: entry.domain,
            title: entry.title,
            topic: entry.topic,
            content: entry.content,
            source_url: entry.sourceUrl,
            metadata: entry.metadata,
            embedding,
          };
        })
      );

      const { error: insertError } = await supabaseAdmin
        .from("hb_knowledge_chunks")
        .insert(rowsToInsert);

      if (insertError) {
        throw new Error(
          `Failed to seed hb_knowledge_chunks: ${insertError.message}`
        );
      }
    }

    seededClients.add(supabaseAdmin);
  })();

  inFlightByClient.set(supabaseAdmin, seedWork);

  try {
    await seedWork;
  } finally {
    inFlightByClient.delete(supabaseAdmin);
  }
}

export async function retrieveKnowledge(
  supabaseAdmin: SupabaseClient,
  params: {
    domain: KnowledgeDomain;
    query: string;
    matchCount?: number;
  }
): Promise<KnowledgeChunk[]> {
  const matchCount = Math.max(1, Math.min(params.matchCount ?? 4, 12));
  const cleanQuery = params.query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    await ensureKnowledgeSeeded(supabaseAdmin);
  } catch {
    // Allow RPC or local fallback even if a test mock omits table select()
  }

  const queryEmbedding = await computeOpenAIEmbedding384(cleanQuery);

  try {
    const { data, error } = await supabaseAdmin.rpc(
      "hb_match_knowledge_chunks",
      {
        p_domain: params.domain,
        p_query_text: cleanQuery,
        p_query_embedding: queryEmbedding,
        p_match_count: matchCount,
      }
    );

    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped = (data as RawKnowledgeRow[]).map((row) =>
        mapRowToKnowledgeChunk(row, 0)
      );
      const filtered = mapped.filter((chunk) => {
        const lexical = scoreChunkAgainstQuery(chunk, cleanQuery);
        if (isStrongLexicalMatch(lexical)) {
          return true;
        }
        if (queryEmbedding !== null && chunk.similarity >= 0.45) {
          return true;
        }
        return false;
      });

      return filtered.slice(0, matchCount);
    }
  } catch {
    // Fall through to domain table keyword ranking
  }

  try {
    const { data: domainRows, error: tableError } = await supabaseAdmin
      .from("hb_knowledge_chunks")
      .select("id, domain, title, topic, content, source_url, metadata")
      .eq("domain", params.domain)
      .limit(100);

    if (!tableError && Array.isArray(domainRows) && domainRows.length > 0) {
      const mapped = (domainRows as RawKnowledgeRow[]).map((r) =>
        mapRowToKnowledgeChunk(r, 0.4)
      );
      return rankSeedChunksByQuery(
        mapped,
        params.domain,
        cleanQuery,
        matchCount
      );
    }
  } catch {
    // Fall back to curated in-memory seed corpus
  }

  return rankSeedChunksByQuery(
    HONEYBEE_SEED_CORPUS,
    params.domain,
    cleanQuery,
    matchCount
  );
}