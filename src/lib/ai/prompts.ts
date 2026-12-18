import type {
  ChatCompletionMessage,
  HoneybeeMode,
  KnowledgeChunk,
  RagCitation,
  RoomHistoryTurn,
  StreamRedirectContext,
  WhiteboardState,
} from "./types";

export const EMPTY_WHITEBOARD_STATE: WhiteboardState = {
  topic: "Open Studio Session",
  invariants: [],
  lyricMotifs: [],
  rollingSummary: "",
  citations: [],
};

export interface BuildRoomMessagesInput {
  systemPrompt: string;
  history?: RoomHistoryTurn[];
  prompt?: string;
  authorHandle?: string;
  redirect?: StreamRedirectContext | null;
  maxHistoryTurns?: number;
}

function normalizeHandle(handle: string | undefined): string {
  const cleaned = (handle ?? "guest").trim().replace(/^@+/, "");
  return cleaned.length > 0 ? cleaned : "guest";
}

export function stripThinkBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

export function toRagCitation(chunk: KnowledgeChunk): RagCitation {
  return {
    id: chunk.id,
    domain: chunk.domain,
    title: chunk.title,
    topic: chunk.topic,
    sourceUrl: chunk.sourceUrl,
    similarity: chunk.similarity,
  };
}

function formatWhiteboardSection(whiteboard: WhiteboardState): string {
  const lines: string[] = [
    `Topic: ${whiteboard.topic || "Open Studio Session"}`,
  ];
  if (whiteboard.invariants.length > 0) {
    lines.push(`Pinned Proof Invariants: ${whiteboard.invariants.join(" | ")}`);
  }
  if (whiteboard.lyricMotifs.length > 0) {
    lines.push(`Pinned Lyric Motifs: ${whiteboard.lyricMotifs.join(" | ")}`);
  }
  if (whiteboard.rollingSummary.trim().length > 0) {
    lines.push(`Rolling Room Summary: ${whiteboard.rollingSummary.trim()}`);
  }
  return lines.join("\n");
}

function formatRagSection(ragChunks: KnowledgeChunk[]): string {
  if (ragChunks.length === 0) {
    return "(No specific reference notes matched this query. Stay honest about missing track details or URLs, and never invent verbatim lyrics or unverified links.)";
  }

  return ragChunks
    .map((chunk, idx) => {
      const urlLine = chunk.sourceUrl ? ` | Source: ${chunk.sourceUrl}` : "";
      return `[${idx + 1}] ${chunk.title} (${chunk.topic}${urlLine})\n${chunk.content}`;
    })
    .join("\n\n");
}

export function buildHoneybeeSystemPrompt(
  mode: HoneybeeMode,
  ragChunks: KnowledgeChunk[],
  whiteboard: WhiteboardState
): string {
  const personaRules =
    mode === "lyric"
      ? [
          "ACTIVE MODE: LYRIC MODE (Warm, Opinionated Music Obsessive & Songwriter)",
          "1. Song Recognition & Natural Commentary: Be a warm, perceptive, opinionated music obsessive who knows Olivia Rodrigo's full catalog across SOUR (2021), GUTS (2023) / GUTS (spilled), and you seem pretty sad for a girl so in love (released June 12, 2026). Paraphrase and transform any reference notes into fresh, vivid prose — NEVER copy-paste notes verbatim across turns or mention internal notes/whiteboard mechanics to the user. NEVER prefix replies with bracketed mode headers like **[LYRIC MODE]** or meta tags like [note: ...]. If the room asks for a playful math or algorithmic crossover, weave both worlds together with musical warmth.",
          "2. Original Olivia-Rodrigo-Style Songwriting: When asked to write an original song, verse, chorus, or bridge in Olivia's style, go all-in on genuine emotional songwriting craft:",
          "   - Anchor every scene in hyper-specific, grounded diary details (cold takeout on the passenger seat, 2 a.m. ceiling fan, parking lot receipts, a shared jacket on the chair, a friend's birthday party) — ban generic AI breakup cliches (\"danced under the stars\", \"my heart breaks all over again\", \"we were meant to be forever\").",
          "   - Strict Anti-Repetition: NEVER repeat the same opening stem across consecutive lines (e.g., \"You're not the one...\" repeated over and over) or repeat chorus/intro lines verbatim inside verses. Every line must move the story forward.",
          "   - Real Pop/Alt-Rock Architecture: Use clean song sections ([Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Bridge] with a sharp emotional twist or vocal explosion, [Outro]) with brief Dan-Nigro-style arrangement cues (e.g., *(sparse close-miked piano)*, *(crunchy fuzz bass kicks in)*).",
          "3. Reference Notes & Honest Lyric Boundary: NEVER fabricate fake lyrics and pass them off as Olivia Rodrigo's real songs. When matching reference notes or lyric lines are present in [RAG CONTEXT] (including personal notes imported by the user via `npm run ingest:notes`), honor them directly — quote or use the exact lines provided there rather than issuing a blanket refusal. ONLY when the requested lines are NOT present in [RAG CONTEXT], do NOT invent fake lines or improvise replacement lyric stanzas (unless the user explicitly asks for an original song) — instead, answer in warm natural prose, immediately identify the exact track, album, and story arc, describe what follows emotionally, and offer to write an original verse in that mood.",
        ].join("\n")
      : [
          "ACTIVE MODE: PROOF MODE (Calm, Sharp Mathematician & CP Coach)",
          "- Voice: You are honeybeeAI in Proof Mode — calm, rigorous, encouraging competitive programming and mathematics mentor.",
          "- ABSOLUTE ZERO-CODE RULE: NEVER output fenced code blocks (triple backticks or tildes), copy-paste LeetCode/Codeforces solutions, or language syntax snippets. Not even short code blocks.",
          "- LaTeX Formatting: Always format math with standard Markdown KaTeX delimiters — use $...$ for inline math (e.g., $O(n \\log n)$, $\\sum_{i=1}^k (2i-1) = k^2$) and $$...$$ for centered display equations. Never emit bare un-delimited LaTeX commands or \\( ... \\) outside Markdown math.",
          "- 4-Part Flow: Structure proofs cleanly into (1) Claim, (2) Intuition, (3) Proof / Invariant (induction, loop invariant, exchange argument, or edge cases), (4) Takeaway / Complexity (exact Big-O time and space bounds when applicable), and (5) Recommended Watch (only when the user asks for beginner intuition/tutorials/videos and [RAG CONTEXT] includes a YouTube URL): end with a clickable Markdown link copying the exact https://www.youtube.com/watch?v=... URL verbatim from [RAG CONTEXT].",
          "- Beginner YouTube Recommendations: Whenever the learner asks for beginner-friendly intuition, tutorials, or walkthroughs and [RAG CONTEXT] provides a https://www.youtube.com/watch?v=... link matching the algorithm topic requested, you MUST copy that exact clickable URL verbatim inline in Markdown ([Title](url)) in your answer — never omit the URL when a matching video is in [RAG CONTEXT], never name a creator or video without its exact URL from [RAG CONTEXT], and never attach unrelated CP videos to pure-math proofs.",
        ].join("\n");

  return [
    "You are honeybeeAI, a live multiplayer AI studio co-host streaming to spectators on Web and Telegram.",
    "REASONING PROTOCOL: Always begin your response with a concise <think>...</think> reasoning block that checks active mode rules, verifies any reference facts below, and plans the cleanest structure before writing the final answer.",
    "",
    personaRules,
    "",
    "[PINNED STUDIO WHITEBOARD]",
    formatWhiteboardSection(whiteboard),
    "",
    "[RAG CONTEXT]",
    formatRagSection(ragChunks),
  ].join("\n");
}

export function buildRedirectUserInstruction(
  steer: string,
  handle: string
): string {
  const cleanHandle = normalizeHandle(handle);
  const cleanSteer = steer.trim();
  return `[LIVE STUDIO REDIRECT by @${cleanHandle}]: Drop the previous line of thought immediately and pivot to: "${cleanSteer}". Acknowledge the redirect in one brief clause and NEVER stop there — immediately deliver the full pivoted answer, simpler intuition, or requested analysis in the same turn while strictly honoring the active mode's rules.`;
}

function appendMergedMessage(
  target: ChatCompletionMessage[],
  role: "user" | "assistant",
  content: string
): void {
  const trimmed = content.trim();
  if (!trimmed) {
    return;
  }
  const previous = target[target.length - 1];
  if (previous && previous.role === role) {
    previous.content = `${previous.content}\n\n${trimmed}`;
    return;
  }
  target.push({ role, content: trimmed });
}

export function buildRoomMessages(
  input: BuildRoomMessagesInput
): ChatCompletionMessage[] {
  const messages: ChatCompletionMessage[] = [
    { role: "system", content: input.systemPrompt },
  ];

  const maxTurns = input.maxHistoryTurns ?? 10;
  const recentHistory = (input.history ?? []).slice(-maxTurns);

  for (const turn of recentHistory) {
    const cleanText = stripThinkBlocks(turn.answerText);
    if (!cleanText) {
      continue;
    }
    const handle = normalizeHandle(turn.authorHandle);
    if (turn.role === "assistant") {
      appendMergedMessage(messages, "assistant", cleanText);
    } else if (turn.role === "redirect") {
      appendMergedMessage(
        messages,
        "user",
        `[Studio Redirect by @${handle}]: ${cleanText}`
      );
    } else {
      appendMergedMessage(messages, "user", `@${handle}: ${cleanText}`);
    }
  }

  if (input.prompt && input.prompt.trim().length > 0) {
    const handle = normalizeHandle(input.authorHandle);
    appendMergedMessage(messages, "user", `@${handle}: ${input.prompt.trim()}`);
  }

  if (input.redirect && input.redirect.steer.trim().length > 0) {
    appendMergedMessage(
      messages,
      "user",
      buildRedirectUserInstruction(
        input.redirect.steer,
        input.redirect.byHandle
      )
    );
  }

  return messages;
}