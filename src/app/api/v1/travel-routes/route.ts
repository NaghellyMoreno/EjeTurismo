import { defaultDeps } from "@/server/http/deps";
import { createTravelRouteHandler, listTravelRoutesHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = listTravelRoutesHandler(defaultDeps);
export const POST = createTravelRouteHandler(defaultDeps);
