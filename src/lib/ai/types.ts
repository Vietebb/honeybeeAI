export type HoneybeeMode = "lyric" | "proof";

export type KnowledgeDomain = "olivia_lyric" | "cp_math";

export type MessageRole = "user" | "assistant" | "redirect";

export type MessageStatus = "streaming" | "completed" | "redirected" | "error";

export interface RagCitation {
  id: string;
  domain: KnowledgeDomain;
  title: string;
  topic: string;
  sourceUrl: string | null;
  similarity: number;
}

export interface KnowledgeChunk {
  id: string;
  domain: KnowledgeDomain;
  title: string;
  topic: string;
  content: string;
  sourceUrl: string | null;
  metadata: Record<string, unknown>;
  similarity: number;
}

export interface WhiteboardState {
  topic: string;
  invariants: string[];
  lyricMotifs: string[];
  rollingSummary: string;
  citations: RagCitation[];
}

export interface RoomMessage {
  id: string;
  roomId: string;
  queueItemId: string | null;
  authorHandle: string;
  role: MessageRole;
  mode: HoneybeeMode;
  thinkingText: string | null;
  answerText: string;
  status: MessageStatus;
  ragCitations: RagCitation[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatCompletionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface RoomHistoryTurn {
  role: MessageRole;
  authorHandle?: string;
  mode?: HoneybeeMode;
  answerText: string;
}

export interface StreamRedirectContext {
  steer: string;
  byHandle: string;
}

export interface StreamTurnInput {
  mode: HoneybeeMode;
  prompt?: string;
  authorHandle?: string;
  history?: RoomHistoryTurn[];
  ragChunks?: KnowledgeChunk[];
  whiteboard?: WhiteboardState;
  systemPrompt?: string;
  messages?: ChatCompletionMessage[];
  redirect?: StreamRedirectContext | null;
  temperature?: number;
  topP?: number;
  repetitionPenalty?: number;
  maxTokens?: number;
  wakingTimeoutMs?: number;
}

export interface StreamCallbacks {
  onWaking?: () => void | Promise<void>;
  onThinkToken?: (delta: string) => void | Promise<void>;
  onAnswerToken?: (delta: string) => void | Promise<void>;
  onComplete?: (result: CompletionResult) => void | Promise<void>;
  onError?: (error: Error) => void | Promise<void>;
}

export interface InferenceHealthResult {
  ok: boolean;
  provider: string;
  model: string;
  error: string | null;
  baseUrl?: string;
  latencyMs?: number;
}

export interface CompletionResult {
  thinkingText: string;
  answerText: string;
  aborted: boolean;
  wokeGpu: boolean;
  model: string;
  finishReason: "stop" | "abort" | "length" | "error";
}