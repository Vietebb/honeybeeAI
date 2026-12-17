import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, RealtimeBroadcastEvent } from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("src/lib/supabase/admin.ts can only be imported on the server.");
}

declare global {
  var __honeybeeSupabaseAdmin: SupabaseClient<Database> | undefined;
}

/**
 * Returns the singleton Supabase admin client authenticated with SUPABASE_SERVICE_ROLE_KEY.
 */
export function getSupabaseAdmin(): SupabaseClient<Database> {
  if (globalThis.__honeybeeSupabaseAdmin) {
    return globalThis.__honeybeeSupabaseAdmin;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable."
    );
  }

  const client = createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  globalThis.__honeybeeSupabaseAdmin = client;
  return client;
}

/**
 * Broadcasts a live room event over Supabase Realtime REST transport (`room:${slug}`).
 * Failures are logged and swallowed so transient Realtime hiccups never break SSE or DB commits.
 */
export async function broadcastRoomEvent(
  slug: string,
  event: RealtimeBroadcastEvent,
  payload: Record<string, unknown>
): Promise<void> {
  try {
    const supabase = getSupabaseAdmin();
    const channel = supabase.channel(`room:${slug}`);
    try {
      const result = await channel.httpSend(event, payload);
      if (!result.success) {
        console.warn(
          `[Realtime] httpSend(${event}) failed for room:${slug}:`,
          result.status,
          result.error
        );
      }
    } finally {
      await supabase.removeChannel(channel).catch(() => {});
    }
  } catch (err) {
    console.warn(`[Realtime] broadcastRoomEvent(${event}) error for room:${slug}:`, err);
  }
}
