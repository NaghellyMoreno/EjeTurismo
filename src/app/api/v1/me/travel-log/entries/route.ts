import { defaultDeps } from "@/server/http/deps";
import { addTravelLogEntryHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const POST = addTravelLogEntryHandler(defaultDeps);
