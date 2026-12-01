import { defaultDeps } from "@/server/http/deps";
import { registerTravelLogPhotoHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const POST = registerTravelLogPhotoHandler(defaultDeps);
