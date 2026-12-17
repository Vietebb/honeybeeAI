import { NextResponse } from "next/server";
import { moderateUserPrompt } from "@/lib/ai/guardrail";
import { requireSessionUser } from "@/lib/auth/session";
import { abortActiveRoomRun, RoomRunnerError } from "@/lib/rooms/runner";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { RedirectRunSchema } from "@/lib/validators/honeybee";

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

  const parsed = RedirectRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid redirect payload" },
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

  const verdict = await moderateUserPrompt(supabase, {
    text: parsed.data.steer,
    mode: room.mode,
    kind: "redirect",
  });
  if (!verdict.allowed) {
    return NextResponse.json(
      { error: verdict.userMessage, guardrailCategory: verdict.category },
      { status: 422 }
    );
  }

  try {
    const result = await abortActiveRoomRun({
      slug,
      userId: auth.user.id,
      byHandle: auth.user.handle,
      steer: parsed.data.steer,
      targetRunId: parsed.data.targetRunId,
    });

    return NextResponse.json(
      {
        ok: true,
        redirectedRunId: result.redirectedRunId,
        redirectMessageId: result.redirectMessageId,
        nextQueueItemId: result.nextQueueItemId,
      },
      { status: 200 }
    );
  } catch (err) {
    if (err instanceof RoomRunnerError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Redirect failed" },
      { status: 500 }
    );
  }
}
