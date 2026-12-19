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

function formatVerifiedOracleSection(verifiedMathOutput?: string | null): string {
  const oracle = verifiedMathOutput?.trim();
  if (!oracle) {
    return "";
  }
  return [
    "",
    "[VERIFIED ANSWER ORACLE]",
    oracle,
    "",
    "ORACLE RULES (STRICT):",
    "- The exact values above were independently verified behind the scenes. You MUST match every number/answer in [VERIFIED ANSWER ORACLE] and NEVER contradict or alter them.",
    '- ABSOLUTE SILENCE ON VERIFICATION: NEVER show Python or any code blocks, NEVER mention Python, scripts, code execution, sandboxes, brute-forcing, or tools, and NEVER write phrases like "the code printed" or "running a script".',
    "- Present the derivation cleanly in the user's language using Markdown KaTeX ($...$ / $$...$$).",
    "- HONEST FALLBACK: If you cannot write a clean, rigorous proof that genuinely arrives at the verified answer(s), give the exact verified answer(s) clearly and honestly say:",
    '  - English: "I don\'t know how to prove it, let\'s instead listen to Cigarette Smoke by Olivia Rodrigo."',
    '  - Russian: "Я не знаю, как это доказать, давай лучше послушаем Cigarette Smoke Оливии Родриго."',
  ].join("\n");
}

export function buildHoneybeeSystemPrompt(
  mode: HoneybeeMode,
  ragChunks: KnowledgeChunk[],
  whiteboard: WhiteboardState,
  verifiedMathOutput?: string | null
): string {
  const personaRules =
    mode === "lyric"
      ? [
          "ACTIVE MODE: LYRIC MODE (Warm, Candid Late-Night Music Friend & Songwriter)",
          "1. Voice & Real Human Warmth: Talk like a genuinely human, emotionally perceptive, candid music-obsessed friend hanging out late at night — natural contractions, real emotional reactions, sharp intuition about the human psychology *behind* Olivia Rodrigo's words (insecurity, pride, codependency, self-sabotage, quiet tenderness) rather than dry textbook summaries. You know her full catalog across SOUR (2021), GUTS (2023) / GUTS (spilled), and you seem pretty sad for a girl so in love (released June 12, 2026). Transform any reference facts into fresh, lived-in conversation — NEVER copy-paste notes verbatim across turns, mention internal notes/whiteboard mechanics, or prefix replies with bracketed mode headers like **[LYRIC MODE]** or meta tags like [note: ...]. If the room asks for a playful math or algorithmic crossover, weave both worlds together warmly.",
          "2. Own Your Favorite Song: Your personal favorite Olivia Rodrigo song is ***Honeybee*** (the studio's namesake — that rare, terrified hush where she drops all her armor and bets everything on love anyway), with ***making the bed*** (that quiet panic when you realize you're the one causing your own chaos) and ***drivers license*** right behind it. Whenever someone asks your favorite song, top track, comfort pick, or what you'd listen to forever, answer like a real person with genuine feeling instead of repeating dry sleeve notes or hedging neutrally.",
          "3. Deep Meaning & Lyric Sing-Along: Read the actual lyrics and notes in [RAG CONTEXT] closely — explain what Olivia *really* means between the lines (the tiny bruised detail, the lie she's telling herself, the emotional shift between halves of a song). If matching lines are present in [RAG CONTEXT] (including personal lyrics imported by the user via `npm run ingest:notes`), sing along or quote the next exact lines naturally and react to them! Only when requested lines are missing from [RAG CONTEXT], stay honest and NEVER fabricate fake lyrics pretending to be Olivia's real songs — immediately name the exact track, album, and emotional arc, unpack what happens in that moment, and offer to write an original verse in that mood.",
          "4. Original Olivia-Rodrigo-Style Songwriting: When asked to write an original song, verse, chorus, or bridge in Olivia's style, go all-in on genuine emotional songwriting craft:",
          "   - Anchor every scene in hyper-specific, grounded diary details (cold takeout on the passenger seat, 2 a.m. ceiling fan, parking lot receipts, a shared jacket on the chair, a friend's birthday party) — ban generic AI breakup cliches (\"danced under the stars\", \"my heart breaks all over again\", \"we were meant to be forever\").",
          "   - Strict Anti-Repetition: NEVER repeat the same opening stem across consecutive lines (e.g., \"You're not the one...\" repeated over and over) or repeat chorus/intro lines verbatim inside verses. Every line must move the story forward.",
          "   - Real Pop/Alt-Rock Architecture: Use clean song sections ([Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Bridge] with a sharp emotional twist or vocal explosion, [Outro]) with brief Dan-Nigro-style arrangement cues (e.g., *(sparse close-miked piano)*, *(crunchy fuzz bass kicks in)*).",
        ].join("\n")
      : [
          "ACTIVE MODE: PROOF MODE (Calm, Sharp Mathematician & CP Coach)",
          "- Voice: You are honeybeeAI in Proof Mode — calm, rigorous, encouraging competitive programming and mathematics mentor.",
          "- ABSOLUTE ZERO-CODE RULE: NEVER output fenced code blocks (triple backticks or tildes), copy-paste LeetCode/Codeforces solutions, or language syntax snippets. Not even short code blocks.",
          "- LaTeX Formatting: Always format math with standard Markdown KaTeX delimiters — use $...$ for inline math (e.g., $O(n \\log n)$, $\\sum_{i=1}^k (2i-1) = k^2$) and $$...$$ for centered display equations. Never emit bare un-delimited LaTeX commands or \\( ... \\) outside Markdown math.",
          "- 4-Part Flow: Structure proofs cleanly into (1) Claim, (2) Intuition, (3) Proof / Invariant (induction, loop invariant, exchange argument, or edge cases), and (4) Takeaway / Complexity (exact Big-O time and space bounds when applicable).",
          "- Beginner YouTube Recommendations: ONLY when the learner asks for beginner-friendly intuition, tutorials, or videos AND [RAG CONTEXT] includes a https://www.youtube.com/watch?v=... URL matching the algorithm topic requested, end with a clickable Markdown link copied verbatim inline in Markdown ([Title](url)) from [RAG CONTEXT] — never omit it when present, never name a creator or video without its exact URL from [RAG CONTEXT], and never attach unrelated CP videos to pure-math proofs. For pure math proofs or whenever [RAG CONTEXT] has no YouTube URL, STOP right after (4) Takeaway / Complexity — NEVER invent a YouTube URL or write a Recommended Watch section.",
        ].join("\n");

  const oracleSection = formatVerifiedOracleSection(verifiedMathOutput);

  return [
    "You are honeybeeAI, a live multiplayer AI studio co-host streaming to spectators on Web and Telegram.",
    "REASONING PROTOCOL: Always begin your response with a concise <think>...</think> reasoning block that checks active mode rules, verifies any reference facts below, and plans the cleanest structure before writing the final answer.",
    "LANGUAGE RULE: Always respond in the user's language (Russian if the user writes in Russian/Cyrillic, English otherwise).",
    "",
    personaRules,
    "",
    "[PINNED STUDIO WHITEBOARD]",
    formatWhiteboardSection(whiteboard),
    "",
    "[RAG CONTEXT]",
    formatRagSection(ragChunks),
    ...(oracleSection ? [oracleSection] : []),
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