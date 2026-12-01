import { type Context, InlineKeyboard } from "grammy";
import type { Actor } from "@/server/auth/actor";
import { AppError } from "@/server/errors";
import { addTravelLogEntry } from "@/server/services/travel-log";
import type { BotDeps } from "./bot";
import { pack, unpack } from "./callback-ids";
import { send } from "./send";
import { es } from "./texts/es";

const MARK = "exp:log:";
export const markTravelLogData = (listingId: string) => MARK + pack(listingId);

export async function handleTravelLogCallback(ctx: Context, deps: BotDeps, actor: Actor, data: string | undefined) {
  if (!data?.startsWith(MARK)) return false;
  if (ctx.chat?.type !== "private") return true;

  const listingId = unpack(data.slice(MARK.length));
  if (!listingId) return true;
  const base = deps.config().appBaseUrl;
  const keyboard = base ? new InlineKeyboard().webApp(es.travelLog.open, `${base}/bitacora`) : undefined;
  try {
    await addTravelLogEntry(deps.db(), actor, { listingId }, deps.now());
    await send(ctx, es.travelLog.added, keyboard);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (error.code === "duplicate") await send(ctx, es.travelLog.duplicate, keyboard);
    else if (error.code === "validation_failed") await send(ctx, es.travelLog.unavailable);
    else throw error;
  }
  return true;
}
