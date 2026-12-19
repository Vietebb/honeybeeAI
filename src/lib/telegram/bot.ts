import crypto from "node:crypto";
import { moderateUserPrompt } from "@/lib/ai/guardrail";
import { getSupabaseAdmin, broadcastRoomEvent } from "@/lib/supabase/admin";
import { HANDLE_REGEX, SLUG_REGEX, type TelegramUpdateInput } from "@/lib/validators/honeybee";
import type { HoneybeeMode } from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("src/lib/telegram/bot.ts can only be imported on the server.");
}

export type ParsedTelegramCommand =
  | { type: "ask"; prompt: string }
  | { type: "mode"; mode: HoneybeeMode | null; rawArg: string }
  | { type: "status" }
  | { type: "room"; slug: string | null; rawArg: string }
  | { type: "help" }
  | { type: "empty" }
  | { type: "unknown"; command: string };

declare global {
  var __honeybeeTelegramChatRooms: Map<number, string> | undefined;
}

function getChatRoomsMap(): Map<number, string> {
  if (!globalThis.__honeybeeTelegramChatRooms) {
    globalThis.__honeybeeTelegramChatRooms = new Map<number, string>();
  }
  return globalThis.__honeybeeTelegramChatRooms;
}

function getAppBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

function buildRoomUrl(slug: string): string {
  const base = getAppBaseUrl();
  return slug === "main-stage" ? `${base}/` : `${base}/room/${slug}`;
}

/**
 * Verifies the Telegram webhook `x-telegram-bot-api-secret-token` header using `crypto.timingSafeEqual`.
 */
export function verifyTelegramSecret(headerValue: string | null | undefined): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !headerValue) {
    return false;
  }

  const providedBuf = Buffer.from(headerValue, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Parses `/ask`, `/mode`, `/status`, `/room`, `/help`, `/start`, or direct text into a typed command.
 */
export function parseTelegramCommand(text: string | null | undefined): ParsedTelegramCommand {
  const trimmed = (text ?? "").trim();
  if (!trimmed) {
    return { type: "empty" };
  }

  if (!trimmed.startsWith("/")) {
    return { type: "ask", prompt: trimmed };
  }

  const firstSpace = trimmed.search(/\s/);
  const rawCmd = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  const cmd = rawCmd.split("@")[0];
  const arg = firstSpace === -1 ? "" : trimmed.slice(firstSpace + 1).trim();

  switch (cmd) {
    case "/start":
    case "/help":
      return { type: "help" };
    case "/status":
      return { type: "status" };
    case "/ask":
      return arg ? { type: "ask", prompt: arg } : { type: "help" };
    case "/mode": {
      const normalized = arg.toLowerCase();
      if (normalized === "lyric") {
        return { type: "mode", mode: "lyric", rawArg: arg };
      }
      return { type: "mode", mode: null, rawArg: arg };
    }
    case "/room": {
      const slugCandidate = arg.toLowerCase();
      if (!slugCandidate) {
        return { type: "room", slug: null, rawArg: "" };
      }
      return {
        type: "room",
        slug: SLUG_REGEX.test(slugCandidate) ? slugCandidate : null,
        rawArg: arg,
      };
    }
    default:
      return { type: "unknown", command: cmd };
  }
}

/**
 * Sends a text message back to Telegram via the Bot API.
 */
export async function sendTelegramMessage(
  chatId: number,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.warn("[Telegram] TELEGRAM_BOT_TOKEN is not configured; skipping outbound reply.");
    return { ok: false, error: "TELEGRAM_BOT_TOKEN is not configured" };
  }

  const safeText = text.length > 4000 ? `${text.slice(0, 3990)}\n...` : text;

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: safeText,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      return { ok: false, error: `Telegram API ${res.status}: ${errText}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Telegram fetch error",
    };
  }
}

function sanitizeTelegramHandle(username: string | undefined, telegramUserId: number): string {
  const cleaned = (username ?? "").replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 24);
  if (HANDLE_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `tg_${telegramUserId}`.slice(0, 24);
}

async function resolveTelegramUser(from: { id: number; username?: string }) {
  const supabase = getSupabaseAdmin();

  const { data: existing } = await supabase
    .from("hb_users")
    .select("*")
    .eq("telegram_user_id", from.id)
    .maybeSingle();

  if (existing) {
    return existing;
  }

  const primaryHandle = sanitizeTelegramHandle(from.username, from.id);
  const { data: inserted, error: insertError } = await supabase
    .from("hb_users")
    .insert({
      handle: primaryHandle,
      telegram_user_id: from.id,
    })
    .select("*")
    .maybeSingle();

  if (!insertError && inserted) {
    return inserted;
  }

  // Fallback if username handle already belongs to a web user
  const fallbackHandle = `tg_${from.id}`.slice(0, 24);
  const { data: fallbackUser, error: fallbackError } = await supabase
    .from("hb_users")
    .upsert(
      {
        handle: fallbackHandle,
        telegram_user_id: from.id,
      },
      { onConflict: "handle" }
    )
    .select("*")
    .single();

  if (fallbackError || !fallbackUser) {
    throw new Error("Failed to resolve Telegram user in hb_users");
  }
  return fallbackUser;
}

/**
 * Processes a verified Telegram Webhook Update and coordinates with the shared room queue/runner.
 */
export async function handleTelegramUpdate(
  update: TelegramUpdateInput
): Promise<{ ok: boolean; action: string }> {
  const message = update.message ?? update.edited_message;
  if (!message || !message.chat || !message.from) {
    return { ok: true, action: "ignored" };
  }

  const chatId = message.chat.id;
  const parsed = parseTelegramCommand(message.text);
  const chatRooms = getChatRoomsMap();
  const activeSlug = chatRooms.get(chatId) ?? "main-stage";
  const supabase = getSupabaseAdmin();

  if (parsed.type === "empty") {
    return { ok: true, action: "ignored_empty" };
  }

  if (parsed.type === "help") {
    await sendTelegramMessage(
      chatId,
      [
        "honeybeeAI — Olivia Rodrigo & Music Studio Commands:",
        "/ask <prompt> — Queue a music or Olivia Rodrigo prompt in the live room",
        "/mode lyric — Confirm Lyric Mode (honeybeeAI is a pure music studio)",
        "/status — Check room status, active run & queue length",
        "/room [slug] — View or switch target room",
        "",
        `Watch live: ${buildRoomUrl(activeSlug)}`,
      ].join("\n")
    );
    return { ok: true, action: "help" };
  }

  if (parsed.type === "unknown") {
    await sendTelegramMessage(
      chatId,
      `Unknown command ${parsed.command}. Use /ask <prompt>, /mode lyric, /status, or /room [slug].`
    );
    return { ok: true, action: "unknown_command" };
  }

  if (parsed.type === "room") {
    if (!parsed.rawArg) {
      await sendTelegramMessage(
        chatId,
        `Active room: ${activeSlug}\nWatch live: ${buildRoomUrl(activeSlug)}`
      );
      return { ok: true, action: "room_current" };
    }
    if (!parsed.slug) {
      await sendTelegramMessage(
        chatId,
        "Invalid room slug. Use 2-48 lowercase letters, numbers, or hyphens."
      );
      return { ok: true, action: "room_invalid" };
    }
    const { data: targetRoom } = await supabase
      .from("hb_rooms")
      .select("slug, title, mode")
      .eq("slug", parsed.slug)
      .maybeSingle();

    if (!targetRoom) {
      await sendTelegramMessage(chatId, `Room "${parsed.slug}" was not found.`);
      return { ok: true, action: "room_not_found" };
    }

    chatRooms.set(chatId, targetRoom.slug);
    await sendTelegramMessage(
      chatId,
      `Switched to "${targetRoom.title}" (Lyric Mode — Olivia Rodrigo & Music).\nWatch live: ${buildRoomUrl(targetRoom.slug)}`
    );
    return { ok: true, action: "room_switched" };
  }

  const { data: room } = await supabase
    .from("hb_rooms")
    .select("*")
    .eq("slug", activeSlug)
    .maybeSingle();

  if (!room) {
    await sendTelegramMessage(chatId, `Room "${activeSlug}" not found.`);
    return { ok: true, action: "room_missing" };
  }

  if (parsed.type === "status") {
    const { count } = await supabase
      .from("hb_queue_items")
      .select("id", { count: "exact", head: true })
      .eq("room_id", room.id)
      .eq("status", "queued");

    const statusLabel = room.active_run_id ? "ON AIR" : "IDLE";
    await sendTelegramMessage(
      chatId,
      [
        `Room: ${room.title} (${room.slug})`,
        `Status: ${statusLabel} | Studio: Lyric Mode (Music & Olivia Rodrigo)`,
        `Queued prompts: ${count ?? 0}`,
        `Watch live: ${buildRoomUrl(room.slug)}`,
      ].join("\n")
    );
    return { ok: true, action: "status" };
  }

  if (parsed.type === "mode") {
    if (!parsed.mode) {
      const normalized = parsed.rawArg.toLowerCase();
      const messageText =
        normalized === "proof"
          ? "honeybeeAI is now a pure Olivia Rodrigo & music studio — Proof Mode has been retired. Ask me anything about lyrics, songwriting, albums, or music!"
          : "honeybeeAI is music-only (Lyric Mode). Use /ask <prompt> to chat about Olivia Rodrigo & music.";
      await sendTelegramMessage(chatId, messageText);
      return { ok: true, action: "mode_invalid" };
    }
    const user = await resolveTelegramUser(message.from);
    await supabase
      .from("hb_rooms")
      .update({ mode: "lyric" })
      .eq("id", room.id);

    await broadcastRoomEvent(room.slug, "mode:changed", {
      mode: "lyric",
      byHandle: user.handle,
    });

    await sendTelegramMessage(
      chatId,
      `"${room.title}" is locked in Lyric Mode (Olivia Rodrigo & Music).\nWatch live: ${buildRoomUrl(room.slug)}`
    );
    return { ok: true, action: "mode_lyric" };
  }

  // parsed.type === "ask"
  const prompt = parsed.prompt.trim();
  if (prompt.length < 1 || prompt.length > 1200) {
    await sendTelegramMessage(
      chatId,
      "Prompts must be between 1 and 1200 characters."
    );
    return { ok: true, action: "ask_invalid_length" };
  }

  const verdict = await moderateUserPrompt(supabase, {
    text: prompt,
    mode: "lyric",
    kind: "prompt",
  });
  if (!verdict.allowed) {
    await sendTelegramMessage(chatId, verdict.userMessage);
    return { ok: true, action: "guardrail_blocked" };
  }

  const user = await resolveTelegramUser(message.from);

  const { data: queuedItem, error: queueError } = await supabase
    .from("hb_queue_items")
    .insert({
      room_id: room.id,
      author_id: user.id,
      prompt,
      mode: "lyric",
      source: "telegram",
      telegram_chat_id: chatId,
      status: "queued",
    })
    .select("*")
    .single();

  if (queueError || !queuedItem) {
    await sendTelegramMessage(chatId, "Failed to enqueue your prompt. Please try again.");
    return { ok: false, action: "ask_queue_failed" };
  }

  await broadcastRoomEvent(room.slug, "queue:updated", {
    roomId: room.id,
    slug: room.slug,
    reason: "telegram_enqueue",
    queueItemId: queuedItem.id,
  });

  if (room.active_run_id) {
    await sendTelegramMessage(
      chatId,
      `Queued in "${room.title}" (room is currently ON AIR).\nWatch live: ${buildRoomUrl(room.slug)}`
    );
    return { ok: true, action: "ask_queued_busy" };
  }

  const { runRoomTurn, RoomRunnerError } = await import("@/lib/rooms/runner");
  try {
    const result = await runRoomTurn({
      slug: room.slug,
      queueItemId: queuedItem.id,
    });
    await sendTelegramMessage(
      chatId,
      `${result.answerText}\n\n[Lyric Mode] Watch live: ${buildRoomUrl(room.slug)}`
    );
    return { ok: true, action: "ask_completed" };
  } catch (err) {
    if (err instanceof RoomRunnerError && err.statusCode === 409) {
      await sendTelegramMessage(
        chatId,
        `Queued in "${room.title}" (another turn just started).\nWatch live: ${buildRoomUrl(room.slug)}`
      );
      return { ok: true, action: "ask_queued_race" };
    }
    const errMsg = err instanceof Error ? err.message : "Failed to run turn";
    await sendTelegramMessage(
      chatId,
      `Queued in "${room.title}", but hit an inference error: ${errMsg}\nWatch live: ${buildRoomUrl(room.slug)}`
    );
    return { ok: false, action: "ask_run_error" };
  }
}
