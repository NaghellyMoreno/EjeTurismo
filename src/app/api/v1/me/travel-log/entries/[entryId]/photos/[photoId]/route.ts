import { defaultDeps } from "@/server/http/deps";
import { getTravelLogPhotoHandler, removeTravelLogPhotoHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const GET = getTravelLogPhotoHandler(defaultDeps);
export const DELETE = removeTravelLogPhotoHandler(defaultDeps);
