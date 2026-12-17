import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getSessionUser,
  setSessionCookie,
} from "@/lib/auth/session";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { SessionLoginSchema } from "@/lib/validators/honeybee";
import type { SessionUser } from "@/types/database";

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  return NextResponse.json({ user }, { status: 200 });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = SessionLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid handle" },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: userRow, error } = await supabase
    .from("hb_users")
    .upsert({ handle: parsed.data.handle }, { onConflict: "handle" })
    .select("id, handle, created_at")
    .single();

  if (error || !userRow) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to persist session user" },
      { status: 500 }
    );
  }

  const user: SessionUser = {
    id: userRow.id,
    handle: userRow.handle,
    createdAt: userRow.created_at,
  };

  const response = NextResponse.json({ user }, { status: 200 });
  setSessionCookie(response, user);
  return response;
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true }, { status: 200 });
  clearSessionCookie(response);
  return response;
}
