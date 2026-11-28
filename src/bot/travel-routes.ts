import { type Context, InlineKeyboard } from "grammy";
import type { Actor } from "@/server/auth/actor";
import { splitText } from "@/server/domain/listing-detail";
import { AppError } from "@/server/errors";
import { getTravelRoute, listTravelRoutes } from "@/server/services";
import type { Db } from "@/server/services";
import { pack, routeListData, routeOrigin, routeViewData } from "./callback-ids";
import { send } from "./send";
import { es } from "./texts/es";

// B22 (F042): rutas viajeras, solo lectura y sin estado: la ruta y la página de la lista viajan en el `callback_data`, que
// solo identifica (ADR 0006). Los servicios verifican el aviso con el actor y entregan solo fichas publicadas.
// Rutas por página (D-260, P2).
const PAGE_SIZE = 10;

// Falso si la página pedida ya no tiene rutas (el llamador avisa que la opción no está disponible).
export async function showRouteList(ctx: Context, db: Db, actor: Actor, page: number, back: string): Promise<boolean> {
  const result = await listTravelRoutes(db, actor, new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) }));
  if (result.items.length === 0 && page > 1) return false;
  const keyboard = new InlineKeyboard();
  for (const route of result.items) keyboard.text(route.name, routeViewData(route.id, page)).row();
  if (page * PAGE_SIZE < result.total) keyboard.text(es.explore.more, routeListData(page + 1)).row();
  keyboard.text(es.explore.back, back);
  const text = result.items.length === 0 ? es.travelRoutes.empty : [es.travelRoutes.listHeader, ...result.items.map((route) => route.name)].join("\n");
  await send(ctx, text, keyboard);
  return true;
}

// Falso si la ruta ya no existe. `page` es la página de la lista a la que regresa "Volver".
export async function showRoute(ctx: Context, db: Db, actor: Actor, routeId: string, page: number): Promise<boolean> {
  let route;
  try {
    route = await getTravelRoute(db, actor, routeId);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") return false;
    throw error;
  }
  const t = es.travelRoutes;
  const stops = route.stops.map((stop) => ({ listingId: stop.place.id, label: t.stop(stop.number, stop.place.name) }));
  const text = [
    route.name,
    "",
    ...(route.municipality ? [`${es.listingDetail.municipality}: ${route.municipality.name}`] : []),
    `${es.listingDetail.description}: ${route.description}`,
    "",
    ...(stops.length > 0 ? [t.stopsHeader, ...stops.map((stop) => stop.label)] : [t.noStops]),
  ].join("\n");
  const keyboard = new InlineKeyboard();
  for (const stop of stops) keyboard.text(stop.label, `exp:d:${pack(stop.listingId)}:${routeOrigin(routeId, page)}`).row();
  keyboard.text(es.explore.back, routeListData(page));
  // Si no cabe en un mensaje, se divide como el detalle de ficha (D-260, P3); los botones van en el último.
  const messages = splitText(text);
  for (const [index, message] of messages.entries()) await send(ctx, message, index === messages.length - 1 ? keyboard : undefined);
  return true;
}
