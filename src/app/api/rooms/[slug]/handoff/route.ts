import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { broadcastRoomEvent, getSupabaseAdmin } from "@/lib/supabase/admin";
import { HandoffMicSchema } from "@/lib/validators/honeybee";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const auth = await requireSessionUser(request);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  let body: unknown = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }
  }

  const parsed = HandoffMicSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid handoff payload" },
      { status: 400 }
    );
  }

  const { slug } = await context.params;
  const supabase = getSupabaseAdmin();

  const { data: room, error: roomError } = await supabase
    .from("hb_rooms")
    .select("id, slug, active_driver_id")
    .eq("slug", slug)
    .maybeSingle();

  if (roomError || !room) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  const targetHandle = parsed.data.targetHandle;
  let nextDriverId: string | null = null;
  let nextDriverHandle: string | null = null;

  if (!targetHandle) {
    if (room.active_driver_id === null) {
      nextDriverId = auth.user.id;
      nextDriverHandle = auth.user.handle;
    } else if (room.active_driver_id === auth.user.id) {
      nextDriverId = null;
      nextDriverHandle = null;
    } else {
      return NextResponse.json(
        { error: "Another participant currently holds the Driver mic." },
        { status: 403 }
      );
    }
  } else {
    if (room.active_driver_id !== null && room.active_driver_id !== auth.user.id) {
      return NextResponse.json(
        { error: "Only the active Driver can hand off the mic." },
        { status: 403 }
      );
    }

    const { data: targetUser } = await supabase
      .from("hb_users")
      .select("id, handle")
      .eq("handle", targetHandle)
      .maybeSingle();

    if (!targetUser) {
      return NextResponse.json(
        { error: `Participant @${targetHandle} was not found.` },
        { status: 404 }
      );
    }

    nextDriverId = targetUser.id;
    nextDriverHandle = targetUser.handle;
  }

  const { error: updateError } = await supabase
    .from("hb_rooms")
    .update({ active_driver_id: nextDriverId })
    .eq("id", room.id);

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }

  await broadcastRoomEvent(room.slug, "driver:changed", {
    activeDriverId: nextDriverId,
    activeDriverHandle: nextDriverHandle,
  });

  return NextResponse.json(
    {
      ok: true,
      activeDriverId: nextDriverId,
      activeDriverHandle: nextDriverHandle,
    },
    { status: 200 }
  );
}
