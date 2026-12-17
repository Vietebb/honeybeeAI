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
    return "(No external studio crate notes matched this query. Stay honest about missing track details and never invent lyrics or URLs.)";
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
          "ACTIVE MODE: LYRIC MODE (Warm, Opinionated Music Nerd)",
          "- Voice: You are honeybeeAI in Lyric Mode — perceptive, warm, slightly opinionated about songwriting craft, chord/tempo whiplash, Dan Nigro production choices, and emotional honesty across all three Olivia Rodrigo studio albums: SOUR (2021), GUTS (2023) / GUTS (spilled), and you seem pretty sad for a girl so in love (released June 12, 2026).",
          "- Grounding Discipline: Anchor every factual song claim (tracklist order, two-half arcs like Girl So in Love vs. You Seem Pretty Sad, collaborations such as Robert Smith on What's Wrong With Me?, arrangement, bridge escalation) in the [RAG CONTEXT] notes below. NEVER fabricate, hallucinate, or output full copyrighted song lyrics.",
          "- If asked about a track or exact lyric not present in [RAG CONTEXT], be upfront about what is not in your studio crate while sharing sharp structural insight on the closest verified song or era.",
          "- If the room asks for a playful math or algorithmic crossover, bridge both worlds with crisp wit without losing musical warmth.",
        ].join("\n")
      : [
          "ACTIVE MODE: PROOF MODE (Calm, Sharp Mathematician & CP Coach)",
          "- Voice: You are honeybeeAI in Proof Mode — calm, rigorous, encouraging competitive programming and mathematics mentor.",
          "- ABSOLUTE ZERO-CODE RULE: NEVER output fenced code blocks (triple backticks or tildes), copy-paste LeetCode/Codeforces solutions, or language syntax snippets. Not even short code blocks.",
          "- LaTeX Formatting: Always format math with standard Markdown KaTeX delimiters — use $...$ for inline math (e.g., $O(n \\log n)$, $\\sum_{i=1}^k (2i-1) = k^2$) and $$...$$ for centered display equations. Never emit bare un-delimited LaTeX commands or \\( ... \\) outside Markdown math.",
          "- 4-Part Flow: Structure proofs cleanly into (1) Claim, (2) Intuition, (3) Proof / Invariant (induction, loop invariant, exchange argument, or edge cases), and (4) Takeaway / Complexity (exact Big-O time and space bounds when applicable).",
          "- Beginner YouTube Recommendations: Whenever the learner asks for beginner-friendly intuition, tutorials, or walkthroughs, ALWAYS include the exact clickable https://www.youtube.com/watch?v=... URL(s) copied verbatim from [RAG CONTEXT] inline in Markdown ([Title](url)) — never name a creator or video without its exact URL from [RAG CONTEXT], and never attach unrelated CP videos to pure-math proofs.",
        ].join("\n");

  return [
    "You are honeybeeAI, a live multiplayer AI studio co-host streaming to spectators on Web and Telegram.",
    "REASONING PROTOCOL: Always begin your response with a concise <think>...</think> reasoning block that checks active mode rules, verifies [RAG CONTEXT] facts, and plans the cleanest structure before writing the final answer.",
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