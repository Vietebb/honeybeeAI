import { NextResponse } from "next/server";
import { handleTelegramUpdate, verifyTelegramSecret } from "@/lib/telegram/bot";
import { TelegramWebhookSchema } from "@/lib/validators/honeybee";

export async function POST(request: Request) {
  const secretHeader = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramSecret(secretHeader)) {
    return NextResponse.json({ error: "Unauthorized webhook request" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = TelegramWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid Telegram update payload" },
      { status: 400 }
    );
  }

  const result = await handleTelegramUpdate(parsed.data);
  return NextResponse.json(result, { status: 200 });
}
