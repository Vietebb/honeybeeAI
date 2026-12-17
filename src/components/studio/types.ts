export type HoneybeeMode = "lyric" | "proof";
export type QueueSource = "web" | "telegram";
export type QueueItemStatus =
  | "queued"
  | "running"
  | "done"
  | "redirected"
  | "failed";
export type MessageRole = "user" | "assistant" | "redirect";
export type MessageStatus = "streaming" | "completed" | "redirected" | "error";
export type KnowledgeDomain = "olivia_lyric" | "cp_math";

export interface SessionUser {
  id: string;
  handle: string;
  createdAt: string;
}

export interface RagCitation {
  id: string;
  domain: KnowledgeDomain;
  title: string;
  topic: string;
  sourceUrl: string | null;
  similarity: number;
}

export interface WhiteboardState {
  topic: string;
  invariants: string[];
  lyricMotifs: string[];
  rollingSummary: string;
  citations: RagCitation[];
}

export interface RoomSummary {
  id: string;
  slug: string;
  title: string;
  mode: HoneybeeMode;
  activeDriverHandle: string | null;
  isLive: boolean;
  createdAt: string;
}

export interface RoomDetail {
  id: string;
  slug: string;
  title: string;
  mode: HoneybeeMode;
  activeDriverId: string | null;
  activeDriverHandle: string | null;
  activeDriverExpiresAt: string | null;
  activeRunId: string | null;
  whiteboard: WhiteboardState;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueueItemDTO {
  id: string;
  roomId: string;
  authorHandle: string;
  prompt: string;
  mode: HoneybeeMode;
  source: QueueSource;
  status: QueueItemStatus;
  upvoteCount: number;
  hasUpvoted: boolean;
  createdAt: string;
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

export interface RoomSnapshot {
  room: RoomDetail;
  messages: RoomMessage[];
  queue: QueueItemDTO[];
  viewer: SessionUser | null;
}

export interface RunStartedEvent {
  runId: string;
  queueItemId: string;
  messageId: string;
  userMessageId: string;
  mode: HoneybeeMode;
  authorHandle: string;
  prompt: string;
}

export interface RunWakingEvent {
  runId: string;
  message: string;
}

export interface TokenDeltaEvent {
  runId: string;
  messageId: string;
  delta: string;
}

export interface RunRedirectedEvent {
  runId: string;
  messageId: string;
  redirectMessageId: string;
  byHandle: string;
  steer: string;
  nextQueueItemId: string;
}

export interface RunDoneEvent {
  runId: string;
  messageId: string;
  whiteboard: WhiteboardState;
  citations: RagCitation[];
}

export interface RunErrorEvent {
  runId: string;
  messageId: string | null;
  error: string;
}

export interface QueueUpdatedEvent {
  queue?: QueueItemDTO[];
  item?: QueueItemDTO;
  queueItemId?: string;
  upvoteCount?: number;
}

export interface ModeChangedEvent {
  mode: HoneybeeMode;
}

export interface WhiteboardUpdatedEvent {
  whiteboard: WhiteboardState;
}

export interface DriverChangedEvent {
  activeDriverId: string | null;
  activeDriverHandle: string | null;
  activeDriverExpiresAt: string | null;
}