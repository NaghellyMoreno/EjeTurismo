import { TravelLogScreen } from "@/miniapp/travel-log-screen";

export default async function TravelLogEntryPage({ params }: { params: Promise<{ entryId: string }> }) {
  const { entryId } = await params;
  return <TravelLogScreen key={entryId} entryId={entryId} />;
}
