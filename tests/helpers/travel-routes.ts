import type { Pool } from "pg";
import { normalizeName } from "@/server/domain/normalize-name";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration } from "../factories/review";
import { SEED_MUNICIPALITIES } from "./db";

// Datos ficticios de F040 (contrato, "Datos de prueba"). Solo datos y SQL: lo importan también las pruebas de Playwright.
export const PEOPLE = {
  adminA: 900040001,
  adminB: 900040002,
  provider: 900040003,
  visitor: 900040004,
  pending: 900040005,
  revoked: 900040006,
  oldNotice: 900040007,
  noAccount: 900040008,
} as const;

export const [MANIZALES, SUPIA, FILADELFIA] = SEED_MUNICIPALITIES;

export interface People {
  adminAId: string;
  adminBId: string;
  providerId: string;
  visitorId: string;
}

// Dos administradores, prestador aprobado, visitante, registro pendiente, administrador revocado y cuenta con aviso anterior.
export async function seedPeople(owner: Pool): Promise<People> {
  const adminAId = await createAccount(owner, PEOPLE.adminA, "Administrador Ficticio A");
  await grantAdmin(owner, PEOPLE.adminA);
  const adminBId = await createAccount(owner, PEOPLE.adminB, "Administrador Ficticio B");
  await grantAdmin(owner, PEOPLE.adminB);
  const providerId = await createAccount(owner, PEOPLE.provider, "Prestador Ficticio");
  const registrationId = await createRegistration(owner, providerId, { status: "approved", number: "9000400030" });
  await owner.query("insert into app.role_grants (telegram_user_id, role, provider_registration_id) values ($1, 'provider', $2)", [PEOPLE.provider, registrationId]);
  const visitorId = await createAccount(owner, PEOPLE.visitor, "Visitante Ficticio");
  const pendingId = await createAccount(owner, PEOPLE.pending, "Pendiente Ficticio");
  await createRegistration(owner, pendingId, { status: "pending", number: "9000400050" });
  await createAccount(owner, PEOPLE.revoked, "Administrador Revocado Ficticio");
  await owner.query("insert into app.role_grants (telegram_user_id, role, revoked_at) values ($1, 'admin', now())", [PEOPLE.revoked]);
  await createOldVersionAccount(owner, PEOPLE.oldNotice);
  return { adminAId, adminBId, providerId, visitorId };
}

export type PlaceKind = "attraction" | "establishment" | "route_experience";
export type PlaceStatus = "draft" | "pending" | "published" | "rejected";

export interface PlaceOptions {
  name: string;
  kind?: PlaceKind;
  municipalityId?: string;
  status?: PlaceStatus;
  providerAccountId?: string | null; // negocio de las fichas de prestador
}

async function categoryId(owner: Pool): Promise<string> {
  await owner.query("insert into app.categories (name, name_normalized) values ('Categoría de rutas', 'categoria de rutas') on conflict do nothing");
  return (await owner.query("select id from app.categories where name_normalized = 'categoria de rutas'")).rows[0].id;
}

async function insertVersion(owner: Pool, listingId: string, number: number, name: string, municipalityId: string, status: PlaceStatus, text = "ficticio"): Promise<void> {
  const complete = status !== "draft";
  await owner.query(
    `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url, rejection_reason)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      listingId, number, status, name, normalizeName(name), municipalityId,
      complete ? await categoryId(owner) : null,
      complete ? `Descripción ${text}.` : null, complete ? `Horario ${text}` : null,
      complete ? `${text}@ejemplo.invalid` : null, complete ? "https://maps.app.goo.gl/AbCdEf123" : null,
      status === "rejected" ? "Motivo ficticio" : null,
    ],
  );
}

// Inserta una ficha con una sola versión (con el rol propietario) y devuelve su id.
export async function insertPlace(owner: Pool, options: PlaceOptions): Promise<string> {
  const kind = options.kind ?? "attraction";
  const businessId =
    kind === "attraction"
      ? null
      : (await owner.query("insert into app.businesses (provider_account_id) values ($1) returning id", [options.providerAccountId ?? null])).rows[0].id;
  const id = (await owner.query("insert into app.listings (kind, business_id) values ($1, $2) returning id", [kind, businessId])).rows[0].id as string;
  await insertVersion(owner, id, 1, options.name, options.municipalityId ?? MANIZALES.id, options.status ?? "published");
  return id;
}

export const PENDING_TEXT = "secreto-pendiente";

export interface Places {
  attraction: string;
  establishment: string;
  routeExperience: string;
  withPending: string;
  draft: string;
  pending: string;
  rejected: string;
}

export const PLACE_NAMES = {
  attraction: "Mirador Ficticio",
  establishment: "Café Ficticio",
  routeExperience: "Árbol Caminata Ficticia",
  withPending: "Posada Publicada Ficticia",
  pendingName: "Nombre Pendiente Secreto",
  draft: "Ficha En Borrador",
  pending: "Ficha Sin Aprobar",
  rejected: "Ficha Rechazada",
} as const;

// "Fichas de prueba" del contrato: los tres tipos publicados, una publicada con versión pendiente de otro nombre y municipio,
// y una en borrador, una pendiente y una rechazada sin versión publicada.
export async function seedPlaces(owner: Pool, providerAccountId: string | null = null): Promise<Places> {
  const provider = (options: PlaceOptions) => insertPlace(owner, { kind: "establishment", providerAccountId, ...options });
  const attraction = await insertPlace(owner, { name: PLACE_NAMES.attraction, municipalityId: MANIZALES.id });
  const establishment = await provider({ name: PLACE_NAMES.establishment, municipalityId: SUPIA.id });
  const routeExperience = await provider({ name: PLACE_NAMES.routeExperience, kind: "route_experience", municipalityId: MANIZALES.id });
  const withPending = await provider({ name: PLACE_NAMES.withPending, municipalityId: SUPIA.id });
  await insertVersion(owner, withPending, 2, PLACE_NAMES.pendingName, FILADELFIA.id, "pending", PENDING_TEXT);
  const draft = await provider({ name: PLACE_NAMES.draft, status: "draft" });
  const pending = await provider({ name: PLACE_NAMES.pending, status: "pending" });
  const rejected = await provider({ name: PLACE_NAMES.rejected, status: "rejected" });
  return { attraction, establishment, routeExperience, withPending, draft, pending, rejected };
}

export interface RouteOptions {
  name: string;
  description?: string;
  municipalityId?: string | null;
  stops?: string[];
}

// Ruta sembrada directamente en las tablas (permite 0 o 1 parada, D-234).
export async function insertRoute(owner: Pool, options: RouteOptions): Promise<string> {
  const id = (
    await owner.query("insert into app.travel_routes (name, name_normalized, description, municipality_id) values ($1, $2, $3, $4) returning id", [
      options.name, normalizeName(options.name), options.description ?? "Recorrido ficticio.", options.municipalityId ?? null,
    ])
  ).rows[0].id as string;
  for (const [index, listingId] of (options.stops ?? []).entries()) {
    await owner.query("insert into app.travel_route_stops (travel_route_id, position, listing_id) values ($1, $2, $3)", [id, index + 1, listingId]);
  }
  return id;
}

export interface RouteRow {
  id: string;
  name: string;
  description: string;
  municipality_id: string | null;
  created_by_account_id: string | null;
  updated_by_account_id: string | null;
  created_at: Date;
  updated_at: Date;
  stops: { position: number; listing_id: string }[];
}

export async function routeRows(owner: Pool): Promise<RouteRow[]> {
  const { rows } = await owner.query("select * from app.travel_routes order by name_normalized, id");
  const stops = (await owner.query("select * from app.travel_route_stops order by travel_route_id, position")).rows;
  return rows.map((route) => ({
    ...route,
    stops: stops.filter((s) => s.travel_route_id === route.id).map((s) => ({ position: s.position, listing_id: s.listing_id })),
  }));
}

export async function routeEvents(owner: Pool, routeId?: string) {
  return (
    await owner.query("select * from app.audit_events where entity_type = 'travel_route' and ($1::uuid is null or entity_id = $1) order by id", [routeId ?? null])
  ).rows as { occurred_at: Date; actor_account_id: string | null; actor_role: string; action: string; entity_id: string }[];
}

// Instantánea de todas las tablas del esquema `app` (contenido ordenado). La de `role-denial` no sirve en Playwright porque
// ese módulo importa los manejadores HTTP.
export async function snapshot(owner: Pool): Promise<Record<string, string[]>> {
  const tables = (await owner.query("select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by 1")).rows;
  const out: Record<string, string[]> = {};
  for (const { table_name: table } of tables) {
    out[table] = (await owner.query(`select row_to_json(t)::text as row from app."${table}" t order by 1`)).rows.map((r) => r.row as string);
  }
  return out;
}
