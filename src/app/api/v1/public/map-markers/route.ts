import { defaultDeps } from "@/server/http/deps";
import { listMapMarkersHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = listMapMarkersHandler(defaultDeps);
