import { NextResponse } from "next/server";
import { moderateUserPrompt } from "@/lib/ai/guardrail";
import { requireSessionUser } from "@/lib/auth/session";
import { broadcastRoomEvent, getSupabaseAdmin } from "@/lib/supabase/admin";
import { EnqueuePromptSchema } from "@/lib/validators/honeybee";
import type { QueueItemDTO } from "@/types/database";

const MAX_ITEMS_PER_MINUTE = 10;

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const auth = await requireSessionUser(request);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = EnqueuePromptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid prompt payload" },
      { status: 400 }
    );
  }

  const { slug } = await context.params;
  const supabase = getSupabaseAdmin();

  const { data: room, error: roomError } = await supabase
    .from("hb_rooms")
    .select("id, slug, mode")
    .eq("slug", slug)
    .maybeSingle();

  if (roomError || !room) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  // Anti-spam rate limit per user per room
  const oneMinuteAgo = new Date(Date.now() - 60_000).toISOString();
  const { count: recentCount } = await supabase
    .from("hb_queue_items")
    .select("id", { count: "exact", head: true })
    .eq("room_id", room.id)
    .eq("author_id", auth.user.id)
    .gte("created_at", oneMinuteAgo);

  if ((recentCount ?? 0) >= MAX_ITEMS_PER_MINUTE) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a moment before queueing more prompts." },
      { status: 429 }
    );
  }

  const itemMode = parsed.data.mode ?? room.mode;
  const verdict = await moderateUserPrompt(supabase, {
    text: parsed.data.prompt,
    mode: itemMode,
    kind: "prompt",
  });
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: verdict.userMessage, guardrailCategory: verdict.category },
      { status: 422 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("hb_queue_items")
    .insert({
      room_id: room.id,
      author_id: auth.user.id,
      prompt: parsed.data.prompt,
      mode: itemMode,
      source: "web",
      status: "queued",
    })
    .select("*")
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: insertError?.message ?? "Failed to enqueue prompt" },
      { status: 500 }
    );
  }

  const item: QueueItemDTO = {
    id: inserted.id,
    roomId: inserted.room_id,
    authorHandle: auth.user.handle,
    prompt: inserted.prompt,
    mode: inserted.mode,
    source: inserted.source,
    status: inserted.status,
    upvoteCount: inserted.upvote_count,
    hasUpvoted: false,
    createdAt: inserted.created_at,
  };

  await broadcastRoomEvent(room.slug, "queue:updated", {
    roomId: room.id,
    slug: room.slug,
    reason: "enqueue",
    item,
  });

  return NextResponse.json({ item }, { status: 201 });
}
