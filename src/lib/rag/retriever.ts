import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ensureGuardrailPoliciesSeeded,
  getGeminiApiKeys,
} from "../ai/guardrail";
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

const CP_OR_VIDEO_INTENT_RE =
  /\b(leetcode|codeforces|youtube|video|videos|tutorial|tutorials|beginner|roadmap|two pointers|sliding window|binary search|prefix sum|dynamic programming|\bdp\b|knapsack|coin change|house robber|bfs|dfs|topological|kahn|monotonic|greedy|subarray|course schedule|islands)\b/i;

function isCpTutorialChunk(
  chunk: Pick<SeedCorpusEntry | KnowledgeChunk, "domain" | "sourceUrl">
): boolean {
  return (
    chunk.domain === "cp_math" &&
    Boolean(chunk.sourceUrl) &&
    /youtube\.com|youtu\.be|tle-eliminators/i.test(chunk.sourceUrl ?? "")
  );
}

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

function normalizeForPhraseMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/\u0435/g, "e")
    .replace(/\u205f/g, " ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isMeaningfulLyricWord(word: string): boolean {
  return (
    word.length >= 3 &&
    !STOP_WORDS.has(word) &&
    !GENERIC_QUERY_TOKENS.has(word)
  );
}

function scoreVerbatimLyricPhrases(
  contentLower: string,
  query: string
): { bonus: number; matches: number } {
  const normQuery = normalizeForPhraseMatch(query);
  const normContent = normalizeForPhraseMatch(contentLower);
  if (!normQuery || !normContent) {
    return { bonus: 0, matches: 0 };
  }

  const paddedContent = ` ${normContent} `;
  const words = normQuery.split(" ").filter(Boolean);
  const matched = new Set<string>();
  let bonus = 0;
  let matches = 0;

  // Consecutive 4-word windows (punctuation-normalized)
  for (let i = 0; i <= words.length - 4; i += 1) {
    const window = words.slice(i, i + 4);
    if (!window.some(isMeaningfulLyricWord)) {
      continue;
    }
    const phrase = window.join(" ");
    if (!matched.has(phrase) && paddedContent.includes(` ${phrase} `)) {
      matched.add(phrase);
      bonus += 10;
      matches += 1;
    }
  }

  // Consecutive 3-word windows when all 3 tokens are non-generic, non-stopword
  for (let i = 0; i <= words.length - 3; i += 1) {
    const window = words.slice(i, i + 3);
    if (!window.every(isMeaningfulLyricWord)) {
      continue;
    }
    const phrase = window.join(" ");
    if (
      matched.has(phrase) ||
      Array.from(matched).some((m) => m.includes(phrase))
    ) {
      continue;
    }
    if (paddedContent.includes(` ${phrase} `)) {
      matched.add(phrase);
      bonus += 8;
      matches += 1;
    }
  }

  // Ultra-short 2-word distinctive lyric hook queries (e.g. "bloodsucker famefucker")
  if (
    matches === 0 &&
    words.length === 2 &&
    normQuery.length >= 10 &&
    words.every((w) => w.length >= 4 && isMeaningfulLyricWord(w)) &&
    paddedContent.includes(` ${normQuery} `)
  ) {
    bonus += 6;
    matches += 1;
  }

  return { bonus, matches };
}

function scoreChunkAgainstQuery(
  entry: Pick<SeedCorpusEntry | KnowledgeChunk, "title" | "topic" | "content" | "metadata"> & {
    domain?: KnowledgeDomain;
  },
  query: string
): ChunkQueryScore {
  const tokens = tokenizeSearchQuery(query);
  const lowerQuery = query.toLowerCase();
  const normQuery = normalizeForPhraseMatch(query);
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
    const normKw = normalizeForPhraseMatch(kw);
    if (
      kw.includes(" ") &&
      (lowerQuery.includes(kw) || (normKw.includes(" ") && normQuery.includes(normKw)))
    ) {
      rawScore += 6;
      phraseMatches += 1;
    }
  }

  if (entry.domain === "olivia_lyric") {
    const verbatim = scoreVerbatimLyricPhrases(contentLower, query);
    if (verbatim.matches > 0) {
      rawScore += verbatim.bonus;
      phraseMatches += verbatim.matches;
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

  const hasCpOrVideoIntent = CP_OR_VIDEO_INTENT_RE.test(cleanQuery);
  const finalScored =
    domain === "cp_math" &&
    !hasCpOrVideoIntent &&
    scored.some((item) => !isCpTutorialChunk(item.chunk))
      ? scored.filter((item) => !isCpTutorialChunk(item.chunk))
      : scored;

  return finalScored.slice(0, Math.max(1, matchCount)).map((item) => item.chunk);
}

export type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

function isValid384Vector(vector: unknown): vector is number[] {
  return (
    Array.isArray(vector) &&
    vector.length === 384 &&
    vector.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

async function computeOpenAIEmbeddingFallback384(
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
    return isValid384Vector(vector) ? vector : null;
  } catch {
    return null;
  }
}

export async function computeEmbedding384(
  text: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_QUERY"
): Promise<number[] | null> {
  const cleanText = text.trim();
  if (!cleanText) {
    return null;
  }

  const sliced = cleanText.slice(0, 4000);
  const geminiKeys = getGeminiApiKeys();

  for (const apiKey of geminiKeys) {
    try {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 4500 } });
      const response = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: sliced,
        config: {
          outputDimensionality: 384,
          taskType,
        },
      });

      const vector =
        response.embeddings?.[0]?.values ??
        (response as { embedding?: { values?: number[] } }).embedding?.values;

      if (isValid384Vector(vector)) {
        return vector;
      }
    } catch {
      // Fail over to next Gemini key or OpenAI fallback
    }
  }

  return computeOpenAIEmbeddingFallback384(sliced);
}

export interface BackfillEmbeddingsResult {
  knowledgeUpdated: number;
  policiesUpdated: number;
  skipped: boolean;
}

export async function backfillMissingEmbeddings(
  supabaseAdmin: SupabaseClient
): Promise<BackfillEmbeddingsResult> {
  const hasProvider =
    getGeminiApiKeys().length > 0 ||
    (process.env.OPENAI_EMBEDDING_API_KEY ?? "").trim().length > 0;

  if (!hasProvider) {
    return {
      knowledgeUpdated: 0,
      policiesUpdated: 0,
      skipped: true,
    };
  }

  try {
    await ensureKnowledgeSeeded(supabaseAdmin);
  } catch {
    // Continue to backfill any existing rows
  }

  try {
    await ensureGuardrailPoliciesSeeded(supabaseAdmin);
  } catch {
    // Ignore if hb_guardrail_policies migration is not yet applied
  }

  let knowledgeUpdated = 0;
  let policiesUpdated = 0;

  try {
    const { data: chunkRows, error: chunkErr } = await supabaseAdmin
      .from("hb_knowledge_chunks")
      .select("id, title, topic, content")
      .is("embedding", null)
      .limit(200);

    if (!chunkErr && Array.isArray(chunkRows)) {
      for (const row of chunkRows as Array<{
        id?: string;
        title?: string;
        topic?: string;
        content?: string;
      }>) {
        if (!row.id) {
          continue;
        }
        const embedding = await computeEmbedding384(
          `${row.title ?? ""}\n${row.topic ?? ""}\n${row.content ?? ""}`,
          "RETRIEVAL_DOCUMENT"
        );
        if (!embedding) {
          continue;
        }
        const { error: updateErr } = await supabaseAdmin
          .from("hb_knowledge_chunks")
          .update({ embedding })
          .eq("id", row.id);
        if (!updateErr) {
          knowledgeUpdated += 1;
        }
      }
    }
  } catch {
    // Ignore table errors cleanly
  }

  try {
    const { data: policyRows, error: policyErr } = await supabaseAdmin
      .from("hb_guardrail_policies")
      .select("id, slug, policy_type, title, description, examples")
      .is("embedding", null)
      .limit(50);

    if (!policyErr && Array.isArray(policyRows)) {
      for (const row of policyRows as Array<{
        id?: string;
        slug?: string;
        policy_type?: string;
        title?: string;
        description?: string;
        examples?: unknown;
      }>) {
        const keyCol = row.id ? "id" : row.slug ? "slug" : null;
        const keyVal = row.id ?? row.slug;
        if (!keyCol || !keyVal) {
          continue;
        }
        const examplesText = Array.isArray(row.examples)
          ? row.examples.map((ex) => String(ex)).join(" ")
          : "";
        const embedding = await computeEmbedding384(
          `${row.title ?? ""}\n${row.policy_type ?? ""}\n${row.description ?? ""}\n${examplesText}`,
          "RETRIEVAL_DOCUMENT"
        );
        if (!embedding) {
          continue;
        }
        const { error: updateErr } = await supabaseAdmin
          .from("hb_guardrail_policies")
          .update({ embedding })
          .eq(keyCol, keyVal);
        if (!updateErr) {
          policiesUpdated += 1;
        }
      }
    }
  } catch {
    // Ignore cleanly if hb_guardrail_policies is not yet migrated
  }

  return {
    knowledgeUpdated,
    policiesUpdated,
    skipped: false,
  };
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
          const embedding = await computeEmbedding384(
            `${entry.title}\n${entry.topic}\n${entry.content}`,
            "RETRIEVAL_DOCUMENT"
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

  const queryEmbedding = await computeEmbedding384(
    cleanQuery,
    "RETRIEVAL_QUERY"
  );

  const rpcCandidateCount =
    params.domain === "olivia_lyric"
      ? Math.max(matchCount * 6, 24)
      : Math.max(matchCount * 2, 8);

  try {
    const { data, error } = await supabaseAdmin.rpc(
      "hb_match_knowledge_chunks",
      {
        p_domain: params.domain,
        p_query_text: cleanQuery,
        p_query_embedding: queryEmbedding,
        p_match_count: rpcCandidateCount,
      }
    );

    if (!error && Array.isArray(data) && data.length > 0) {
      const mapped = (data as RawKnowledgeRow[]).map((row) =>
        mapRowToKnowledgeChunk(row, 0)
      );
      const filtered = mapped
        .map((chunk, idx) => {
          const lexical = scoreChunkAgainstQuery(chunk, cleanQuery);
          const strong = isStrongLexicalMatch(lexical);
          const tutorialChunk = isCpTutorialChunk(chunk);

          let passes = false;
          if (chunk.domain === "cp_math") {
            passes = tutorialChunk
              ? strong
              : strong || (queryEmbedding !== null && chunk.similarity >= 0.72);
          } else {
            passes =
              strong || (queryEmbedding !== null && chunk.similarity >= 0.55);
          }

          return passes ? { chunk, lexical, strong, idx } : null;
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      filtered.sort((a, b) => {
        const phraseDiff =
          (b.lexical.phraseMatches > 0 ? 1 : 0) -
          (a.lexical.phraseMatches > 0 ? 1 : 0);
        if (phraseDiff !== 0) {
          return phraseDiff;
        }
        const lexicalDiff =
          (b.strong ? b.lexical.rawScore : 0) -
          (a.strong ? a.lexical.rawScore : 0);
        if (lexicalDiff !== 0) {
          return lexicalDiff;
        }
        if (b.chunk.similarity !== a.chunk.similarity) {
          return b.chunk.similarity - a.chunk.similarity;
        }
        return a.idx - b.idx;
      });

      const hasCpOrVideoIntent = CP_OR_VIDEO_INTENT_RE.test(cleanQuery);
      const finalFiltered =
        params.domain === "cp_math" &&
        !hasCpOrVideoIntent &&
        filtered.some((item) => !isCpTutorialChunk(item.chunk))
          ? filtered.filter((item) => !isCpTutorialChunk(item.chunk))
          : filtered;

      let combined = finalFiltered.map((item) => item.chunk);

      if (
        params.domain === "olivia_lyric" &&
        finalFiltered.every((item) => item.lexical.phraseMatches === 0)
      ) {
        try {
          const { data: domainRows, error: tableError } = await supabaseAdmin
            .from("hb_knowledge_chunks")
            .select("id, domain, title, topic, content, source_url, metadata")
            .eq("domain", "olivia_lyric")
            .limit(250);

          if (!tableError && Array.isArray(domainRows) && domainRows.length > 0) {
            const mappedDomainRows = (domainRows as RawKnowledgeRow[]).map((r) =>
              mapRowToKnowledgeChunk(r, 0.4)
            );
            const lexicalHits = rankSeedChunksByQuery(
              mappedDomainRows,
              "olivia_lyric",
              cleanQuery,
              matchCount
            );
            const phraseHits = lexicalHits.filter(
              (chunk) => scoreChunkAgainstQuery(chunk, cleanQuery).phraseMatches > 0
            );
            const hitsToPrepend =
              phraseHits.length > 0
                ? phraseHits
                : combined.length === 0
                  ? lexicalHits
                  : [];

            if (hitsToPrepend.length > 0) {
              const seenIds = new Set<string>();
              const seenTitles = new Set<string>();
              const merged: KnowledgeChunk[] = [];
              for (const chunk of [...hitsToPrepend, ...combined]) {
                const normTitle = chunk.title.trim().toLowerCase();
                if (seenIds.has(chunk.id) || seenTitles.has(normTitle)) {
                  continue;
                }
                seenIds.add(chunk.id);
                seenTitles.add(normTitle);
                merged.push(chunk);
              }
              combined = merged;
            }
          }
        } catch {
          // Ignore cleanly when table mocks omit .eq() or direct table reads
        }
      }

      return combined.slice(0, matchCount);
    }
  } catch {
    // Fall through to domain table keyword ranking
  }

  try {
    const { data: domainRows, error: tableError } = await supabaseAdmin
      .from("hb_knowledge_chunks")
      .select("id, domain, title, topic, content, source_url, metadata")
      .eq("domain", params.domain)
      .limit(250);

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