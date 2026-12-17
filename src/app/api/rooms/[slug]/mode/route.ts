import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { broadcastRoomEvent, getSupabaseAdmin } from "@/lib/supabase/admin";
import { SwitchModeSchema } from "@/lib/validators/honeybee";

export async function PATCH(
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

  const parsed = SwitchModeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid mode" },
      { status: 400 }
    );
  }

  const { slug } = await context.params;
  const supabase = getSupabaseAdmin();

  const { data: room, error } = await supabase
    .from("hb_rooms")
    .update({ mode: parsed.data.mode })
    .eq("slug", slug)
    .select("id, slug, mode")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!room) {
    return NextResponse.json({ error: "Room not found" }, { status: 404 });
  }

  await broadcastRoomEvent(room.slug, "mode:changed", {
    mode: room.mode,
    byHandle: auth.user.handle,
  });

  return NextResponse.json({ ok: true, mode: room.mode }, { status: 200 });
}
