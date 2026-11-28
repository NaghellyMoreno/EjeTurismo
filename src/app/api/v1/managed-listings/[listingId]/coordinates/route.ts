import { defaultDeps } from "@/server/http/deps";
import { setAttractionCoordinatesHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const PUT = setAttractionCoordinatesHandler(defaultDeps);
