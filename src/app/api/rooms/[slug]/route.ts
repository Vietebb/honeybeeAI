import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  normalizeWhiteboardState,
  type KnowledgeDomain, type QueueItemDTO,
  type RagCitation,
  type RoomDetail,
  type RoomMessage,
  type RoomSnapshot,
} from "@/types/database";

function parseCitations(raw: unknown): RagCitation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((c) => ({
      id: typeof c.id === "string" ? c.id : "",
      domain: (c.domain === "cp_math" ? "cp_math" : "olivia_lyric") as KnowledgeDomain,
      title: typeof c.title === "string" ? c.title : "",
      topic: typeof c.topic === "string" ? c.topic : "",
      sourceUrl: typeof c.sourceUrl === "string" ? c.sourceUrl : null,
      similarity: typeof c.similarity === "number" ? c.similarity : 0,
    }))
    .filter((c) => c.title.length > 0);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const viewer = await getSessionUser(request);
  const supabase = getSupabaseAdmin();

  const { data: roomRow, error: roomError } = await supabase
    .from("hb_rooms")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();

  if (roomError || !roomRow) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  const [{ data: msgRows }, { data: queueRows }] = await Promise.all([
    supabase
      .from("hb_messages")
      .select("*")
      .eq("room_id", roomRow.id)
      .order("created_at", { ascending: true })
      .limit(100),
    supabase
      .from("hb_queue_items")
      .select("*")
      .eq("room_id", roomRow.id)
      .in("status", ["queued", "running"])
      .order("upvote_count", { ascending: false })
      .order("created_at", { ascending: true }),
  ]);

  const userIds = Array.from(
    new Set(
      [roomRow.active_driver_id, ...(queueRows ?? []).map((q) => q.author_id)].filter(
        (id): id is string => typeof id === "string"
      )
    )
  );

  const handleMap = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("hb_users")
      .select("id, handle")
      .in("id", userIds);
    for (const u of users ?? []) {
      handleMap.set(u.id, u.handle);
    }
  }

  const upvotedSet = new Set<string>();
  const queueIds = (queueRows ?? []).map((q) => q.id);
  if (viewer && queueIds.length > 0) {
    const { data: upvotes } = await supabase
      .from("hb_queue_upvotes")
      .select("queue_item_id")
      .eq("user_id", viewer.id)
      .in("queue_item_id", queueIds);
    for (const u of upvotes ?? []) {
      upvotedSet.add(u.queue_item_id);
    }
  }

  const room: RoomDetail = {
    id: roomRow.id,
    slug: roomRow.slug,
    title: roomRow.title,
    mode: roomRow.mode,
    activeDriverId: roomRow.active_driver_id,
    activeDriverHandle: roomRow.active_driver_id
      ? (handleMap.get(roomRow.active_driver_id) ?? null)
      : null,
    activeRunId: roomRow.active_run_id,
    whiteboard: normalizeWhiteboardState(roomRow.whiteboard_json, roomRow.title),
    isPublic: roomRow.is_public,
    createdAt: roomRow.created_at,
    updatedAt: roomRow.updated_at,
  };

  const messages: RoomMessage[] = (msgRows ?? []).map((m) => ({
    id: m.id,
    roomId: m.room_id,
    queueItemId: m.queue_item_id,
    authorHandle: m.author_handle,
    role: m.role,
    mode: m.mode,
    thinkingText: m.thinking_text,
    answerText: m.answer_text,
    status: m.status,
    ragCitations: parseCitations(m.rag_citations),
    createdAt: m.created_at,
    updatedAt: m.updated_at,
  }));

  const sortedQueue = [...(queueRows ?? [])].sort((a, b) => {
    if (a.status === "running" && b.status !== "running") return -1;
    if (b.status === "running" && a.status !== "running") return 1;
    if (b.upvote_count !== a.upvote_count) return b.upvote_count - a.upvote_count;
    return a.created_at.localeCompare(b.created_at);
  });

  const queue: QueueItemDTO[] = sortedQueue.map((q) => ({
    id: q.id,
    roomId: q.room_id,
    authorHandle: handleMap.get(q.author_id) ?? "guest",
    prompt: q.prompt,
    mode: q.mode,
    source: q.source,
    status: q.status,
    upvoteCount: q.upvote_count,
    hasUpvoted: upvotedSet.has(q.id),
    createdAt: q.created_at,
  }));

  const snapshot: RoomSnapshot = {
    room,
    messages,
    queue,
    viewer,
  };

  return NextResponse.json(snapshot, { status: 200 });
}
