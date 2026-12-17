import { StudioShell } from "@/components/studio/StudioShell";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const telegramBotUsername =
    (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@+/, "") ||
    null;

  return (
    <StudioShell
      slug="main-stage"
      telegramBotUsername={telegramBotUsername}
    />
  );
}