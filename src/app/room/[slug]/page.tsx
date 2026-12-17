import { StudioShell } from "@/components/studio/StudioShell";

export const dynamic = "force-dynamic";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const telegramBotUsername =
    (process.env.TELEGRAM_BOT_USERNAME ?? "").trim().replace(/^@+/, "") ||
    null;

  return (
    <StudioShell
      slug={slug}
      telegramBotUsername={telegramBotUsername}
    />
  );
}