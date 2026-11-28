import { AttractionCoordinatesScreen } from "@/miniapp/attraction-coordinates-screen";

export default async function AttractionCoordinatesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AttractionCoordinatesScreen id={id} />;
}
