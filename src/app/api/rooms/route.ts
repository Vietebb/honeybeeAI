import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireSessionUser } from "@/lib/auth/session";
import { computeMicExpiresAt, isMicLeaseExpired } from "@/lib/rooms/mic";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { CreateRoomSchema, SLUG_REGEX } from "@/lib/validators/honeybee";
import type { Json, RoomSummary, WhiteboardState } from "@/types/database";

function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 38);
  const safeBase = base.length >= 2 ? base : "studio";
  const suffix = crypto.randomBytes(2).toString("hex");
  const combined = `${safeBase}-${suffix}`.slice(0, 48);
  return SLUG_REGEX.test(combined) ? combined : `studio-${suffix}`;
}

export async function GET() {
  const supabase = getSupabaseAdmin();
  const { data: rooms, error } = await supabase
    .from("hb_rooms")
    .select(
      "id, slug, title, mode, active_driver_id, active_driver_expires_at, active_run_id, is_public, created_at"
    )
    .eq("is_public", true)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const driverIds = Array.from(
    new Set(
      (rooms ?? [])
        .filter((r) => Boolean(r.active_driver_id) && !isMicLeaseExpired(r.active_driver_expires_at))
        .map((r) => r.active_driver_id)
        .filter((id): id is string => typeof id === "string")
    )
  );

  const handleMap = new Map<string, string>();
  if (driverIds.length > 0) {
    const { data: users } = await supabase
      .from("hb_users")
      .select("id, handle")
      .in("id", driverIds);
    for (const u of users ?? []) {
      handleMap.set(u.id, u.handle);
    }
  }

  const summaries: RoomSummary[] = (rooms ?? []).map((r) => {
    const hasActiveDriver =
      Boolean(r.active_driver_id) && !isMicLeaseExpired(r.active_driver_expires_at);
    return {
      id: r.id,
      slug: r.slug,
      title: r.title,
      mode: r.mode,
      activeDriverHandle:
        hasActiveDriver && r.active_driver_id ? (handleMap.get(r.active_driver_id) ?? null) : null,
      isLive: Boolean(r.active_run_id),
      createdAt: r.created_at,
    };
  });

  return NextResponse.json({ rooms: summaries }, { status: 200 });
}

export async function POST(request: Request) {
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

  const parsed = CreateRoomSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid room payload" },
      { status: 400 }
    );
  }

  const slug = parsed.data.slug ?? slugifyTitle(parsed.data.title);
  const supabase = getSupabaseAdmin();

  const { data: existing } = await supabase
    .from("hb_rooms")
    .select("id")
    .eq("slug", slug)
    .maybeSingle();

  if (existing) {
    return NextResponse.json(
      { error: `Room slug "${slug}" already exists` },
      { status: 409 }
    );
  }

  const initialWhiteboard: WhiteboardState = {
    topic: parsed.data.title,
    invariants: [],
    lyricMotifs: [],
    rollingSummary: `Created by @${auth.user.handle}. Queue a prompt to go ON AIR.`,
    citations: [],
  };

  const activeDriverExpiresAt = computeMicExpiresAt();
  const { data: room, error } = await supabase
    .from("hb_rooms")
    .insert({
      slug,
      title: parsed.data.title,
      mode: parsed.data.mode,
      active_driver_id: auth.user.id,
      active_driver_expires_at: activeDriverExpiresAt,
      created_by: auth.user.id,
      is_public: true,
      whiteboard_json: initialWhiteboard as unknown as Json,
    })
    .select("*")
    .single();

  if (error || !room) {
    if (error?.code === "23505") {
      return NextResponse.json({ error: `Room slug "${slug}" already exists` }, { status: 409 });
    }
    return NextResponse.json(
      { error: error?.message ?? "Failed to create room" },
      { status: 500 }
    );
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const shareUrl = `${appUrl}/room/${room.slug}`;

  const summary: RoomSummary = {
    id: room.id,
    slug: room.slug,
    title: room.title,
    mode: room.mode,
    activeDriverHandle: auth.user.handle,
    isLive: false,
    createdAt: room.created_at,
  };

  return NextResponse.json({ room: summary, shareUrl }, { status: 201 });
}
