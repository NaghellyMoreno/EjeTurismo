import { defaultDeps } from "@/server/http/deps";
import { createTravelLogPhotoUploadHandler } from "@/server/http/handlers";

export const dynamic = "force-dynamic";
export const POST = createTravelLogPhotoUploadHandler(defaultDeps);
