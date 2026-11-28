import type { Pool } from "pg";
import { normalizeName } from "@/server/domain/normalize-name";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration, makeProvider } from "../factories/review";
import { insertListing, insertVersion, type Kind, type Point, type Status, type World } from "./coordinates";
import { MAPS_URL } from "./listing-data";

// Datos ficticios de F047 (contrato, "Datos de prueba"). Solo datos y SQL: lo importan también las pruebas de Playwright.
export const PEOPLE = {
  visitor: 900047001,
  pending: 900047002,
  provider: 900047003,
  revokedProvider: 900047004,
  admin: 900047005,
  oldNotice: 900047006,
  noAccount: 900047007,
  selfRevoked: 900047008,
  revokedAdmin: 900047009,
} as const;

export { A, B, type Point } from "./coordinates";

export const MUNICIPALITY_NAME = "Municipio Ficticio Mapa";

export interface MapWorld extends World {
  revokedProviderId: string;
}

export async function addMunicipality(owner: Pool, name: string): Promise<string> {
  const { rows } = await owner.query("insert into app.municipalities (name, name_normalized, department) values ($1, $2, 'Caldas') returning id", [name, normalizeName(name)]);
  return rows[0].id as string;
}

export async function seedMapWorld(owner: Pool): Promise<MapWorld> {
  const adminId = await createAccount(owner, PEOPLE.admin, "Administrador Ficticio Mapa");
  await grantAdmin(owner, PEOPLE.admin);
  const providerId = await makeProvider(owner, PEOPLE.provider, "9000470030");
  const revokedProviderId = await makeProvider(owner, PEOPLE.revokedProvider, "9000470040");
  await owner.query("update app.role_grants set revoked_at = now() where telegram_user_id = $1", [PEOPLE.revokedProvider]);
  await createAccount(owner, PEOPLE.visitor, "Visitante Ficticio Mapa");
  const pendingId = await createAccount(owner, PEOPLE.pending, "Pendiente Ficticio Mapa");
  await createRegistration(owner, pendingId, { status: "pending", number: "9000470020" });
  // Cuenta con aviso anterior que además es administradora (criterio 26).
  await createOldVersionAccount(owner, PEOPLE.oldNotice);
  await grantAdmin(owner, PEOPLE.oldNotice);
  await createAccount(owner, PEOPLE.selfRevoked, "Persona Ficticia Que Revoca");
  await createAccount(owner, PEOPLE.revokedAdmin, "Administrador Revocado Ficticio Mapa");
  await owner.query("insert into app.role_grants (telegram_user_id, role, revoked_at) values ($1, 'admin', now())", [PEOPLE.revokedAdmin]);
  const one = async (sql: string) => (await owner.query(sql)).rows[0].id as string;
  return {
    adminId,
    providerId,
    providerBId: revokedProviderId,
    revokedProviderId,
    municipalityId: await addMunicipality(owner, MUNICIPALITY_NAME),
    categoryId: await one("insert into app.categories (name, name_normalized) values ('Categoria Ficticia Mapa', 'categoria ficticia mapa') returning id"),
    typeId: await one("insert into app.establishment_types (name, name_normalized) values ('Tipo Ficticio Mapa', 'tipo ficticio mapa') returning id"),
    experienceTypeId: await one("insert into app.experience_types (name, name_normalized) values ('Experiencia Ficticia Mapa', 'experiencia ficticia mapa') returning id"),
  };
}

export interface PlaceOptions {
  name: string;
  coordinates?: Point | null;
  kind?: Kind;
  status?: Status;
  municipalityId?: string;
  providerId?: string;
}

// Ficha con una sola versión (publicada si no se dice otra cosa).
export async function addPlace(owner: Pool, world: MapWorld, options: PlaceOptions): Promise<{ listingId: string; versionId: string }> {
  return insertListing(owner, { ...world, municipalityId: options.municipalityId ?? world.municipalityId }, options);
}

export interface ExtraVersion extends PlaceOptions {
  listingId: string;
  number: number;
  status: Status;
  mapsUrl?: string;
}

// Otra versión de una ficha que ya existe.
export async function addVersion(owner: Pool, world: MapWorld, options: ExtraVersion): Promise<string> {
  return insertVersion(owner, { ...world, municipalityId: options.municipalityId ?? world.municipalityId }, { ...options, mapsUrl: options.mapsUrl ?? MAPS_URL });
}
