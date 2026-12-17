import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import {
  prepareRoomRun,
  RoomRunnerError,
  runRoomTurn,
} from "@/lib/rooms/runner";
import { RunRoomSchema } from "@/lib/validators/honeybee";

export const dynamic = "force-dynamic";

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

  const parsed = RunRoomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid run payload" },
      { status: 400 }
    );
  }

  const { slug } = await context.params;

  try {
    await prepareRoomRun(slug, parsed.data.queueItemId);
  } catch (err) {
    if (err instanceof RoomRunnerError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to start room run" }, { status: 500 });
  }

  const encoder = new TextEncoder();
  const streamAbort = new AbortController();
  let closed = false;

  const onRequestAbort = () => {
    streamAbort.abort("client_disconnect");
  };
  if (request.signal) {
    if (request.signal.aborted) {
      streamAbort.abort("client_disconnect");
    } else {
      request.signal.addEventListener("abort", onRequestAbort, { once: true });
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          closed = true;
        }
      };

      try {
        await runRoomTurn({
          slug,
          queueItemId: parsed.data.queueItemId,
          emit: sendEvent,
          externalSignal: streamAbort.signal,
        });
      } catch (err) {
        if (!closed) {
          const message = err instanceof Error ? err.message : "Room run failed";
          sendEvent("run:error", {
            runId: "",
            messageId: null,
            error: message,
          });
        }
      } finally {
        request.signal?.removeEventListener("abort", onRequestAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      }
    },
    cancel() {
      closed = true;
      streamAbort.abort("client_disconnect");
      request.signal?.removeEventListener("abort", onRequestAbort);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
