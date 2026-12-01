import { defaultDeps } from "@/server/http/deps";
import { getMyTravelLogHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = getMyTravelLogHandler(defaultDeps);
