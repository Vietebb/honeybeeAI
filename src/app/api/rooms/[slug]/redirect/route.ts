import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { abortActiveRoomRun, RoomRunnerError } from "@/lib/rooms/runner";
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
