import type { Pool } from "pg";
import { normalizeName } from "@/server/domain/normalize-name";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration, makeProvider } from "../factories/review";
import { CONTACT, MAPS_URL } from "./listing-data";

// Datos ficticios de F046 (contrato, "Datos de prueba"). Solo datos y SQL: lo importan también las pruebas de Playwright.
export const PEOPLE = {
  admin: 900046001,
  adminB: 900046002,
  provider: 900046003,
  providerB: 900046004,
  visitor: 900046005,
  pending: 900046006,
  revoked: 900046007,
  oldNotice: 900046008,
  noAccount: 900046009,
} as const;

export const A = { latitude: 5.0689, longitude: -75.5174 };
export const B = { latitude: 40.4168, longitude: -3.7038 };
export type Point = { latitude: number; longitude: number };

export interface World {
  adminId: string;
  providerId: string;
  providerBId: string;
  municipalityId: string;
  categoryId: string;
  typeId: string;
  experienceTypeId: string;
}

export const MUNICIPALITY_NAME = "Municipio Ficticio Coordenadas";

export async function seedWorld(owner: Pool): Promise<World> {
  const adminId = await createAccount(owner, PEOPLE.admin, "Administrador Ficticio");
  await grantAdmin(owner, PEOPLE.admin);
  await createAccount(owner, PEOPLE.adminB, "Administrador Ficticio Dos");
  await grantAdmin(owner, PEOPLE.adminB);
  const providerId = await makeProvider(owner, PEOPLE.provider, "9000460030");
  const providerBId = await makeProvider(owner, PEOPLE.providerB, "9000460040");
  await createAccount(owner, PEOPLE.visitor, "Visitante Ficticio");
  const pendingId = await createAccount(owner, PEOPLE.pending, "Pendiente Ficticio");
  await createRegistration(owner, pendingId, { status: "pending", number: "9000460060" });
  await createAccount(owner, PEOPLE.revoked, "Administrador Revocado Ficticio");
  await owner.query("insert into app.role_grants (telegram_user_id, role, revoked_at) values ($1, 'admin', now())", [PEOPLE.revoked]);
  // Cuenta con aviso anterior que además es administradora (criterio 28).
  await createOldVersionAccount(owner, PEOPLE.oldNotice);
  await grantAdmin(owner, PEOPLE.oldNotice);
  const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0].id as string;
  return {
    adminId,
    providerId,
    providerBId,
    municipalityId: await one("insert into app.municipalities (name, name_normalized, department) values ($1, $2, 'Caldas') returning id", [MUNICIPALITY_NAME, normalizeName(MUNICIPALITY_NAME)]),
    categoryId: await one("insert into app.categories (name, name_normalized) values ('Categoria Ficticia Coordenadas', 'categoria ficticia coordenadas') returning id"),
    typeId: await one("insert into app.establishment_types (name, name_normalized) values ('Tipo Ficticio Coordenadas', 'tipo ficticio coordenadas') returning id"),
    experienceTypeId: await one("insert into app.experience_types (name, name_normalized) values ('Experiencia Ficticia Coordenadas', 'experiencia ficticia coordenadas') returning id"),
  };
}

export type Kind = "attraction" | "establishment" | "route_experience";
export type Status = "draft" | "pending" | "published" | "rejected" | "superseded";

export interface VersionOptions {
  listingId: string;
  number: number;
  status: Status;
  name: string;
  coordinates?: Point | null;
  kind?: Kind;
  mapsUrl?: string | null;
}

export async function insertVersion(owner: Pool, world: World, options: VersionOptions): Promise<string> {
  const kind = options.kind ?? "establishment";
  const decided = options.status === "published" || options.status === "rejected" || options.status === "superseded";
  const { rows } = await owner.query(
    `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, establishment_type_id, experience_type_id,
       description, schedule, contact, maps_url, rejection_reason, decided_by, decided_at, latitude, longitude)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Descripción ficticia.', 'Todos los días de 8:00 a 17:00', $10, $11, $12, $13, $14, $15, $16) returning id`,
    [
      options.listingId, options.number, options.status, options.name, normalizeName(options.name), world.municipalityId, world.categoryId,
      kind === "establishment" ? world.typeId : null, kind === "route_experience" ? world.experienceTypeId : null,
      CONTACT, options.mapsUrl === undefined ? MAPS_URL : options.mapsUrl, options.status === "rejected" ? "Motivo ficticio" : null,
      decided ? world.adminId : null, decided ? new Date() : null,
      options.coordinates?.latitude ?? null, options.coordinates?.longitude ?? null,
    ],
  );
  return rows[0].id as string;
}

export interface ListingOptions {
  name: string;
  kind?: Kind;
  status?: Status;
  coordinates?: Point | null;
  providerId?: string;
}

// Ficha con una sola versión, insertada con el rol propietario.
export async function insertListing(owner: Pool, world: World, options: ListingOptions): Promise<{ listingId: string; versionId: string }> {
  const kind = options.kind ?? "establishment";
  const account = options.providerId ?? world.providerId;
  const businessId =
    kind === "attraction" ? null : ((await owner.query("insert into app.businesses (provider_account_id) values ($1) returning id", [account])).rows[0].id as string);
  const listingId = (
    await owner.query("insert into app.listings (kind, business_id, created_by_account_id) values ($1, $2, $3) returning id", [kind, businessId, kind === "attraction" ? world.adminId : account])
  ).rows[0].id as string;
  const versionId = await insertVersion(owner, world, {
    listingId, number: 1, status: options.status ?? "published", name: options.name, coordinates: options.coordinates, kind,
  });
  return { listingId, versionId };
}

export interface VersionRow {
  id: string;
  version_number: number;
  status: Status;
  latitude: number | null;
  longitude: number | null;
}

export async function versionRows(owner: Pool, listingId: string): Promise<VersionRow[]> {
  return (await owner.query("select id, version_number, status, latitude, longitude from app.listing_versions where listing_id = $1 order by version_number", [listingId])).rows;
}

// El par guardado en la versión con ese estado (nulo si no tiene coordenadas).
export async function pointOf(owner: Pool, listingId: string, status: Status): Promise<Point | null> {
  const row = (await versionRows(owner, listingId)).find((v) => v.status === status);
  if (!row) throw new Error(`La ficha ${listingId} no tiene versión ${status}`);
  return row.latitude === null || row.longitude === null ? null : { latitude: row.latitude, longitude: row.longitude };
}
