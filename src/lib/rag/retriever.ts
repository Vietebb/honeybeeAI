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
]);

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
  const domainEntries = entries.filter((e) => e.domain === domain);
  const tokens = tokenizeSearchQuery(query);
  const lowerQuery = query.toLowerCase();

  const scored = domainEntries.map((entry, idx) => {
    const titleLower = entry.title.toLowerCase();
    const topicLower = entry.topic.toLowerCase();
    const contentLower = entry.content.toLowerCase();
    const keywords = Array.isArray(entry.metadata?.keywords)
      ? entry.metadata.keywords.map((k) => String(k).toLowerCase())
      : [];

    let rawScore = 0;
    for (const token of tokens) {
      if (titleLower.includes(token)) rawScore += 4;
      if (topicLower.includes(token)) rawScore += 3;
      if (keywords.some((kw) => kw.includes(token))) rawScore += 3.5;
      if (contentLower.includes(token)) rawScore += 1.5;
    }

    for (const kw of keywords) {
      if (kw.includes(" ") && lowerQuery.includes(kw)) {
        rawScore += 6;
      }
    }

    const normalizedSimilarity =
      tokens.length === 0
        ? Math.max(0.2, 0.5 - idx * 0.03)
        : Math.min(0.99, Number((0.2 + rawScore / (tokens.length * 6 + 4)).toFixed(4)));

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
      rawScore,
      idx,
    };
  });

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

  try {
    await ensureKnowledgeSeeded(supabaseAdmin);
  } catch {
    // Allow RPC or local fallback even if a test mock omits table select()
  }

  const queryEmbedding = cleanQuery
    ? await computeOpenAIEmbedding384(cleanQuery)
    : null;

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
      return (data as RawKnowledgeRow[])
        .map((row, idx) =>
          mapRowToKnowledgeChunk(row, Math.max(0.3, 0.9 - idx * 0.1))
        )
        .slice(0, matchCount);
    }
  } catch {
    // Fall through to domain table keyword ranking
  }

  try {
    const { data: domainRows, error: tableError } = await supabaseAdmin
      .from("hb_knowledge_chunks")
      .select("id, domain, title, topic, content, source_url, metadata")
      .eq("domain", params.domain)
      .limit(40);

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