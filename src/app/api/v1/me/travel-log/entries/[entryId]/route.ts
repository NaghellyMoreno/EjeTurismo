import { defaultDeps } from "@/server/http/deps";
import { getTravelLogEntryHandler, removeTravelLogEntryHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = getTravelLogEntryHandler(defaultDeps);
export const DELETE = removeTravelLogEntryHandler(defaultDeps);
