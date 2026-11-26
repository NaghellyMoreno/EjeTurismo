import { defaultDeps } from "@/server/http/deps";
import { getTravelRouteHandler, updateTravelRouteHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = getTravelRouteHandler(defaultDeps);
export const PUT = updateTravelRouteHandler(defaultDeps);
