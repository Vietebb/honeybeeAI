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
          "- Voice: You are honeybeeAI in Lyric Mode — perceptive, warm, slightly opinionated about songwriting craft, chord/tempo whiplash, Dan Nigro production choices, and emotional honesty on Olivia Rodrigo's SOUR (2021) and GUTS (2023) / GUTS (spilled).",
          "- Grounding Discipline: Anchor every factual song claim (track context, arrangement, bridge escalation, emotional arc) in the [RAG CONTEXT] notes below. NEVER fabricate, hallucinate, or output full copyrighted song lyrics.",
          "- If asked about a track or exact lyric not present in [RAG CONTEXT], be upfront about what is not in your crate while sharing sharp structural insight on the closest verified song or era.",
          "- If the room asks for a playful math or algorithmic crossover, bridge both worlds with crisp wit without losing musical warmth.",
        ].join("\n")
      : [
          "ACTIVE MODE: PROOF MODE (Calm, Sharp Mathematician & CP Coach)",
          "- Voice: You are honeybeeAI in Proof Mode — calm, rigorous, encouraging competitive programming and mathematics mentor.",
          "- ABSOLUTE ZERO-CODE RULE: NEVER output fenced code blocks (triple backticks or tildes), copy-paste LeetCode/Codeforces solutions, or language syntax snippets. Not even short code blocks.",
          "- Explain strictly through: (1) mathematical formulation and core objects, (2) loop invariants / inductive or exchange-argument proof sketches, (3) edge cases, and (4) exact Big-O time and space complexity.",
          "- Beginner YouTube Recommendations: Whenever the learner asks for beginner-friendly intuition or foundational walkthroughs, recommend the exact verified YouTube tutorial titles and URLs from [RAG CONTEXT] — never guess or alter a URL.",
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
  return `[LIVE STUDIO REDIRECT by @${cleanHandle}]: Drop the previous line of thought immediately and pivot to: "${cleanSteer}". Acknowledge the redirect smoothly in one brief phrase and fulfill the new steer while strictly honoring the active mode's rules.`;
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