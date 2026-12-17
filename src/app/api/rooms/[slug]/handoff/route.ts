import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { computeMicExpiresAt, isMicLeaseExpired } from "@/lib/rooms/mic";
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
    .select("id, slug, active_driver_id, active_driver_expires_at")
    .eq("slug", slug)
    .maybeSingle();

  if (roomError || !room) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  const leaseExpired =
    room.active_driver_id !== null && isMicLeaseExpired(room.active_driver_expires_at);
  const effectiveDriverId = leaseExpired ? null : room.active_driver_id;

  const targetHandle = parsed.data.targetHandle;
  let nextDriverId: string | null = null;
  let nextDriverHandle: string | null = null;

  if (!targetHandle) {
    if (effectiveDriverId === null) {
      nextDriverId = auth.user.id;
      nextDriverHandle = auth.user.handle;
    } else if (effectiveDriverId === auth.user.id) {
      nextDriverId = null;
      nextDriverHandle = null;
    } else {
      return NextResponse.json(
        { error: "Another participant currently holds the Driver mic." },
        { status: 403 }
      );
    }
  } else {
    if (effectiveDriverId !== null && effectiveDriverId !== auth.user.id) {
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

  const nextDriverExpiresAt = nextDriverId !== null ? computeMicExpiresAt() : null;

  let updateQuery = supabase
    .from("hb_rooms")
    .update({
      active_driver_id: nextDriverId,
      active_driver_expires_at: nextDriverExpiresAt,
    })
    .eq("id", room.id);

  updateQuery =
    room.active_driver_id === null
      ? updateQuery.is("active_driver_id", null)
      : updateQuery.eq("active_driver_id", room.active_driver_id);

  const { data: updatedRooms, error: updateError } = await updateQuery.select("id");

  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 500 });
  }
  if (!updatedRooms || updatedRooms.length === 0) {
    return NextResponse.json(
      { error: "Another participant currently holds the Driver mic." },
      { status: 403 }
    );
  }

  await broadcastRoomEvent(room.slug, "driver:changed", {
    activeDriverId: nextDriverId,
    activeDriverHandle: nextDriverHandle,
    activeDriverExpiresAt: nextDriverExpiresAt,
  });

  return NextResponse.json(
    {
      ok: true,
      activeDriverId: nextDriverId,
      activeDriverHandle: nextDriverHandle,
      activeDriverExpiresAt: nextDriverExpiresAt,
    },
    { status: 200 }
  );
}
