import { StudioShell } from "@/components/studio/StudioShell";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <StudioShell slug={slug} />;
}