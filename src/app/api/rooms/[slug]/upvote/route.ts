import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { broadcastRoomEvent, getSupabaseAdmin } from "@/lib/supabase/admin";
import { UpvoteSchema } from "@/lib/validators/honeybee";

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

  const parsed = UpvoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid upvote payload" },
      { status: 400 }
    );
  }

  const { slug } = await context.params;
  const supabase = getSupabaseAdmin();

  const { data: room } = await supabase
    .from("hb_rooms")
    .select("id, slug")
    .eq("slug", slug)
    .maybeSingle();

  if (!room) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  const { data: item } = await supabase
    .from("hb_queue_items")
    .select("id")
    .eq("id", parsed.data.queueItemId)
    .eq("room_id", room.id)
    .maybeSingle();

  if (!item) {
    return NextResponse.json({ error: "Queue item not found in this room" }, { status: 404 });
  }

  const { data: rpcRows, error: rpcError } = await supabase.rpc("hb_toggle_queue_upvote", {
    p_queue_item_id: item.id,
    p_user_id: auth.user.id,
  });

  if (rpcError || !rpcRows || rpcRows.length === 0) {
    return NextResponse.json(
      { error: rpcError?.message ?? "Failed to toggle upvote" },
      { status: 500 }
    );
  }

  const row = rpcRows[0];
  await broadcastRoomEvent(room.slug, "queue:updated", {
    roomId: room.id,
    slug: room.slug,
    reason: "upvote",
    queueItemId: item.id,
    upvoteCount: row.upvote_count,
  });

  return NextResponse.json(
    {
      queueItemId: item.id,
      upvoted: row.upvoted,
      upvoteCount: row.upvote_count,
    },
    { status: 200 }
  );
}
