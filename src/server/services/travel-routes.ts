import { sql } from "kysely";
import type { components } from "@/shared/api/schema";
import { TRAVEL_ROUTE_ERRORS } from "@/lib/travel-route-rules";
import type { Actor } from "@/server/auth/actor";
import { assertConsented } from "@/server/auth/consent-guard";
import type { Config } from "@/server/config";
import { parsePublishedListQuery } from "@/server/domain/listings";
import { normalizeName } from "@/server/domain/normalize-name";
import { parseTravelRouteInput, stopError, type TravelRouteContent } from "@/server/domain/travel-routes";
import { AppError, type FieldError } from "@/server/errors";
import { getConsentState } from "./consent";
import { validationFailed } from "./listings";
import { uuidPattern } from "./managed-listings";
import { assertAdmin } from "./provider-review";
import type { Db } from "./types";

export type TravelRoute = components["schemas"]["TravelRoute"];
export type TravelRouteSummaryPage = components["schemas"]["TravelRouteSummaryPage"];

export const TRAVEL_ROUTE_CREATED_ACTION = "travel_route.created";
export const TRAVEL_ROUTE_UPDATED_ACTION = "travel_route.updated";

const notFound = () => new AppError("not_found", 404, "Ruta no encontrada", undefined, { detail: TRAVEL_ROUTE_ERRORS.notFound });

// Índice único del nombre normalizado: decide también las creaciones simultáneas (ADR 0002).
const isDuplicateName = (error: unknown): boolean =>
  (error as { constraint?: unknown } | null)?.constraint === "travel_routes_name_normalized_key";

// GET /api/v1/travel-routes: cualquier cuenta con el aviso vigente. Orden alfabético por nombre sin mayúsculas ni tildes (D-237).
export async function listTravelRoutes(db: Db, actor: Actor, params: URLSearchParams): Promise<TravelRouteSummaryPage> {
  assertConsented(await getConsentState(db, actor.telegramUserId));
  // `page` y `pageSize` siguen las mismas reglas que la lista pública de fichas.
  const parsed = parsePublishedListQuery(new URLSearchParams([...params].filter(([key]) => key === "page" || key === "pageSize")));
  if (!parsed.ok) throw validationFailed(parsed.errors);
  const { page, pageSize } = parsed.query;

  const total = await db.selectFrom("travel_routes").select((eb) => eb.fn.countAll<string>().as("count")).executeTakeFirstOrThrow();
  const rows = await db
    .selectFrom("travel_routes as r")
    .leftJoin("municipalities as m", "m.id", "r.municipality_id")
    .select((eb) => [
      "r.id", "r.name", "m.id as municipality_id", "m.name as municipality_name",
      eb
        .selectFrom("travel_route_stops as s")
        .innerJoin("listing_versions as v", (join) => join.onRef("v.listing_id", "=", "s.listing_id").on("v.status", "=", "published"))
        .whereRef("s.travel_route_id", "=", "r.id")
        .select(eb.fn.countAll<string>().as("count"))
        .as("stop_count"),
    ])
    .orderBy("r.name_normalized")
    .orderBy("r.id")
    .limit(pageSize)
    .offset((page - 1) * pageSize)
    .execute();

  return {
    page,
    pageSize,
    total: Number(total.count),
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      municipality: row.municipality_id ? { id: row.municipality_id, name: row.municipality_name! } : null,
      stopCount: Number(row.stop_count),
    })),
  };
}

// Ruta con sus paradas: solo datos mínimos de la versión publicada de cada ficha (invariante 3), numeradas desde 1 sin
// huecos. No expone quién la creó o editó (invariante 7).
async function loadTravelRoute(db: Db, routeId: string): Promise<TravelRoute | null> {
  const route = await db
    .selectFrom("travel_routes as r")
    .leftJoin("municipalities as m", "m.id", "r.municipality_id")
    .select(["r.id", "r.name", "r.description", "r.created_at", "r.updated_at", "m.id as municipality_id", "m.name as municipality_name"])
    .where("r.id", "=", routeId)
    .executeTakeFirst();
  if (!route) return null;
  const stops = await db
    .selectFrom("travel_route_stops as s")
    .innerJoin("listings as l", "l.id", "s.listing_id")
    .innerJoin("listing_versions as v", (join) => join.onRef("v.listing_id", "=", "l.id").on("v.status", "=", "published"))
    .innerJoin("municipalities as m", "m.id", "v.municipality_id")
    .select(["l.id", "l.kind", "v.name", "m.id as municipality_id", "m.name as municipality_name"])
    .where("s.travel_route_id", "=", routeId)
    .orderBy("s.position")
    .execute();
  return {
    id: route.id,
    name: route.name,
    description: route.description,
    municipality: route.municipality_id ? { id: route.municipality_id, name: route.municipality_name! } : null,
    stops: stops.map((stop, index) => ({
      number: index + 1,
      place: { id: stop.id, kind: stop.kind, name: stop.name, municipality: { id: stop.municipality_id, name: stop.municipality_name } },
    })),
    createdAt: route.created_at.toISOString(),
    updatedAt: route.updated_at.toISOString(),
  };
}

// GET /api/v1/travel-routes/{travelRouteId}: cualquier cuenta con el aviso vigente. 404 si no existe o el id está mal formado.
export async function getTravelRoute(db: Db, actor: Actor, routeId: string): Promise<TravelRoute> {
  assertConsented(await getConsentState(db, actor.telegramUserId));
  const route = uuidPattern.test(routeId) ? await loadTravelRoute(db, routeId) : null;
  if (!route) throw notFound();
  return route;
}

// El municipio existe y cada parada es una ficha con versión publicada. Las fichas no se despublican ni los municipios se
// borran por la API, así que comprobar antes de guardar no deja una ventana de error (el disparador es el respaldo).
async function assertReferences(db: Db, content: TravelRouteContent): Promise<void> {
  const errors: FieldError[] = [];
  if (content.municipalityId) {
    const found = await db.selectFrom("municipalities").select("id").where("id", "=", content.municipalityId).executeTakeFirst();
    if (!found) errors.push({ field: "municipalityId", code: "not_found", message: TRAVEL_ROUTE_ERRORS.municipalityId.not_found });
  }
  const listings = await db
    .selectFrom("listings as l")
    .leftJoin("listing_versions as v", (join) => join.onRef("v.listing_id", "=", "l.id").on("v.status", "=", "published"))
    .select(["l.id", "v.id as published_id"])
    .where("l.id", "in", content.stopListingIds)
    .execute();
  const published = new Map(listings.map((row) => [row.id, row.published_id !== null]));
  content.stopListingIds.forEach((id, index) => {
    if (!published.has(id)) errors.push(stopError(index, "not_found"));
    else if (!published.get(id)) errors.push(stopError(index, "not_published"));
  });
  if (errors.length > 0) throw validationFailed(errors);
}

// Crear (`routeId` nulo) o editar. Orden: 401 (ruta), 403 `consent_required`, 403 `forbidden`, 422 de forma, 404, 422 de
// municipio y paradas, y 409 `duplicate`. La ruta, sus paradas y la auditoría van en una transacción (sección 3.12).
async function saveTravelRoute(db: Db, config: Config, actor: Actor, routeId: string | null, rawBody: unknown, now: Date): Promise<TravelRoute> {
  const admin = await assertAdmin(db, config, actor);
  const parsed = parseTravelRouteInput(rawBody);
  if (!parsed.ok) throw validationFailed(parsed.errors);
  const { content } = parsed;
  if (routeId !== null) {
    const exists = uuidPattern.test(routeId) && (await db.selectFrom("travel_routes").select("id").where("id", "=", routeId).executeTakeFirst());
    if (!exists) throw notFound();
  }
  await assertReferences(db, content);

  try {
    return await db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ id: string | null }>`select app.save_travel_route(
        ${routeId}::uuid, ${content.name}, ${normalizeName(content.name)}, ${content.description}, ${content.municipalityId}::uuid,
        ${content.stopListingIds}::uuid[], ${admin.id}::uuid, ${now}::timestamptz) as id`.execute(trx);
      const id = rows[0]?.id;
      if (!id) throw notFound();
      await trx
        .insertInto("audit_events")
        .values({
          occurred_at: now,
          actor_account_id: admin.id,
          actor_role: "admin",
          action: routeId === null ? TRAVEL_ROUTE_CREATED_ACTION : TRAVEL_ROUTE_UPDATED_ACTION,
          entity_type: "travel_route",
          entity_id: id,
        })
        .execute();
      // Dentro de la transacción: la respuesta es lo que esta petición guardó, aunque haya otra edición esperando.
      return (await loadTravelRoute(trx, id))!;
    });
  } catch (error) {
    if (isDuplicateName(error)) {
      throw new AppError("duplicate", 409, "Ruta duplicada", undefined, { detail: TRAVEL_ROUTE_ERRORS.duplicateName });
    }
    throw error;
  }
}

// POST /api/v1/travel-routes: solo administrador; queda visible sin validación (D-249).
export const createTravelRoute = (db: Db, config: Config, actor: Actor, rawBody: unknown, now: Date = new Date()): Promise<TravelRoute> =>
  saveTravelRoute(db, config, actor, null, rawBody, now);

// PUT /api/v1/travel-routes/{travelRouteId}: solo administrador; reemplaza todos los datos y las paradas.
export const updateTravelRoute = (db: Db, config: Config, actor: Actor, routeId: string, rawBody: unknown, now: Date = new Date()): Promise<TravelRoute> =>
  saveTravelRoute(db, config, actor, routeId, rawBody, now);
