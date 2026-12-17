export type HoneybeeMode = "lyric" | "proof";
export type QueueSource = "web" | "telegram";
export type QueueItemStatus = "queued" | "running" | "done" | "redirected" | "failed";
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

export interface SseEventMap {
  "run:started": {
    runId: string;
    queueItemId: string;
    messageId: string;
    userMessageId: string;
    mode: HoneybeeMode;
    authorHandle: string;
    prompt: string;
  };
  "run:waking": {
    runId: string;
    message: string;
  };
  "token:think": {
    runId: string;
    messageId: string;
    delta: string;
  };
  "token:answer": {
    runId: string;
    messageId: string;
    delta: string;
  };
  "run:redirected": {
    runId: string;
    messageId: string;
    redirectMessageId: string;
    byHandle: string;
    steer: string;
    nextQueueItemId: string;
  };
  "run:done": {
    runId: string;
    messageId: string;
    whiteboard: WhiteboardState;
    citations: RagCitation[];
  };
  "run:error": {
    runId: string;
    messageId: string | null;
    error: string;
  };
}

export type SseEventName = keyof SseEventMap;

export interface BroadcastEventMap extends SseEventMap {
  "queue:updated": Record<string, unknown>;
  "mode:changed": {
    mode: HoneybeeMode;
  };
  "whiteboard:updated": {
    roomId?: string;
    whiteboard: WhiteboardState;
  };
  "driver:changed": {
    activeDriverId: string | null;
    activeDriverHandle: string | null;
    activeDriverExpiresAt: string | null;
  };
}

export type RealtimeBroadcastEvent = keyof BroadcastEventMap;

export type RoomRealtimeEvent = {
  [K in keyof BroadcastEventMap]: {
    event: K;
    payload: BroadcastEventMap[K];
  };
}[keyof BroadcastEventMap];

export interface RealtimePresencePayload {
  clientId: string;
  handle: string | null;
}

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      hb_users: {
        Row: {
          id: string;
          handle: string;
          telegram_user_id: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          handle: string;
          telegram_user_id?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          handle?: string;
          telegram_user_id?: number | null;
          created_at?: string;
        };
        Relationships: [];
      };
      hb_rooms: {
        Row: {
          id: string;
          slug: string;
          title: string;
          mode: HoneybeeMode;
          active_driver_id: string | null;
          active_driver_expires_at: string | null;
          active_run_id: string | null;
          whiteboard_json: Json;
          is_public: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          mode?: HoneybeeMode;
          active_driver_id?: string | null;
          active_driver_expires_at?: string | null;
          active_run_id?: string | null;
          whiteboard_json?: Json;
          is_public?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          mode?: HoneybeeMode;
          active_driver_id?: string | null;
          active_driver_expires_at?: string | null;
          active_run_id?: string | null;
          whiteboard_json?: Json;
          is_public?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      hb_queue_items: {
        Row: {
          id: string;
          room_id: string;
          author_id: string;
          prompt: string;
          mode: HoneybeeMode;
          source: QueueSource;
          telegram_chat_id: number | null;
          status: QueueItemStatus;
          upvote_count: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          room_id: string;
          author_id: string;
          prompt: string;
          mode: HoneybeeMode;
          source?: QueueSource;
          telegram_chat_id?: number | null;
          status?: QueueItemStatus;
          upvote_count?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          room_id?: string;
          author_id?: string;
          prompt?: string;
          mode?: HoneybeeMode;
          source?: QueueSource;
          telegram_chat_id?: number | null;
          status?: QueueItemStatus;
          upvote_count?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      hb_queue_upvotes: {
        Row: {
          queue_item_id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          queue_item_id: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          queue_item_id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      hb_messages: {
        Row: {
          id: string;
          room_id: string;
          queue_item_id: string | null;
          author_handle: string;
          role: MessageRole;
          mode: HoneybeeMode;
          thinking_text: string | null;
          answer_text: string;
          status: MessageStatus;
          rag_citations: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          room_id: string;
          queue_item_id?: string | null;
          author_handle: string;
          role: MessageRole;
          mode: HoneybeeMode;
          thinking_text?: string | null;
          answer_text?: string;
          status?: MessageStatus;
          rag_citations?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          room_id?: string;
          queue_item_id?: string | null;
          author_handle?: string;
          role?: MessageRole;
          mode?: HoneybeeMode;
          thinking_text?: string | null;
          answer_text?: string;
          status?: MessageStatus;
          rag_citations?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      hb_knowledge_chunks: {
        Row: {
          id: string;
          domain: KnowledgeDomain;
          title: string;
          topic: string;
          content: string;
          source_url: string | null;
          metadata: Json;
          embedding: string | null;
          fts: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          domain: KnowledgeDomain;
          title: string;
          topic: string;
          content: string;
          source_url?: string | null;
          metadata?: Json;
          embedding?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          domain?: KnowledgeDomain;
          title?: string;
          topic?: string;
          content?: string;
          source_url?: string | null;
          metadata?: Json;
          embedding?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      hb_guardrail_policies: {
        Row: {
          id: string;
          slug: string;
          policy_type: "allow" | "block_safety" | "block_offtopic";
          title: string;
          description: string;
          examples: string[];
          embedding: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          policy_type: "allow" | "block_safety" | "block_offtopic";
          title: string;
          description: string;
          examples?: string[];
          embedding?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          policy_type?: "allow" | "block_safety" | "block_offtopic";
          title?: string;
          description?: string;
          examples?: string[];
          embedding?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      hb_toggle_queue_upvote: {
        Args: {
          p_queue_item_id: string;
          p_user_id: string;
        };
        Returns: Array<{
          upvoted: boolean;
          upvote_count: number;
        }>;
      };
      hb_match_knowledge_chunks: {
        Args: {
          p_domain: string;
          p_query_text: string;
          p_query_embedding?: string | null;
          p_match_count?: number;
        };
        Returns: Array<{
          id: string;
          domain: KnowledgeDomain;
          title: string;
          topic: string;
          content: string;
          source_url: string | null;
          metadata: Json;
          similarity: number;
        }>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export const DEFAULT_WHITEBOARD_STATE: WhiteboardState = {
  topic: "Main Stage",
  invariants: [],
  lyricMotifs: [],
  rollingSummary: "Room ready.",
  citations: [],
};

export function normalizeWhiteboardState(raw: unknown, fallbackTopic = "Main Stage"): WhiteboardState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_WHITEBOARD_STATE, topic: fallbackTopic };
  }
  const obj = raw as Record<string, unknown>;
  const citationsRaw = Array.isArray(obj.citations) ? obj.citations : [];
  const citations: RagCitation[] = citationsRaw
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object")
    .map((c) => ({
      id: typeof c.id === "string" ? c.id : "",
      domain: (c.domain === "cp_math" ? "cp_math" : "olivia_lyric") as KnowledgeDomain,
      title: typeof c.title === "string" ? c.title : "",
      topic: typeof c.topic === "string" ? c.topic : "",
      sourceUrl: typeof c.sourceUrl === "string" ? c.sourceUrl : null,
      similarity: typeof c.similarity === "number" ? c.similarity : 0,
    }))
    .filter((c) => c.title.length > 0);

  return {
    topic: typeof obj.topic === "string" && obj.topic.trim() ? obj.topic : fallbackTopic,
    invariants: Array.isArray(obj.invariants)
      ? obj.invariants.filter((v): v is string => typeof v === "string")
      : [],
    lyricMotifs: Array.isArray(obj.lyricMotifs)
      ? obj.lyricMotifs.filter((v): v is string => typeof v === "string")
      : [],
    rollingSummary:
      typeof obj.rollingSummary === "string" && obj.rollingSummary.trim()
        ? obj.rollingSummary
        : "Room ready.",
    citations,
  };
}
