import type { Pool } from "pg";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration, makeProvider } from "../factories/review";
import { insertVersion, type Kind, type Status, type World } from "./coordinates";

// Datos ficticios de F043 (contrato, "Datos de prueba"). Solo datos y SQL: lo importan también las pruebas de Playwright.
export { type Kind, type Status, type World } from "./coordinates";

export const PEOPLE = {
  admin: 900043001,
  adminB: 900043002,
  provider: 900043003,
  providerB: 900043004,
  visitor: 900043005,
  pending: 900043006,
  revoked: 900043007,
  oldNotice: 900043008,
  noAccount: 900043009,
} as const;

export const MUNICIPALITY_NAME = "Municipio Ficticio Recomendaciones";

export async function seedWorld(owner: Pool): Promise<World & { revokedId: string }> {
  const adminId = await createAccount(owner, PEOPLE.admin, "Administrador Ficticio");
  await grantAdmin(owner, PEOPLE.admin);
  await createAccount(owner, PEOPLE.adminB, "Administrador Ficticio Dos");
  await grantAdmin(owner, PEOPLE.adminB);
  const providerId = await makeProvider(owner, PEOPLE.provider, "9000430030");
  const providerBId = await makeProvider(owner, PEOPLE.providerB, "9000430040");
  await createAccount(owner, PEOPLE.visitor, "Visitante Ficticio");
  const pendingId = await createAccount(owner, PEOPLE.pending, "Pendiente Ficticio");
  await createRegistration(owner, pendingId, { status: "pending", number: "9000430060" });
  // Prestador que revocó su autorización: sus fichas publicadas siguen publicadas.
  const revokedId = await makeProvider(owner, PEOPLE.revoked, "9000430070");
  await owner.query("update app.role_grants set revoked_at = now() where telegram_user_id = $1", [PEOPLE.revoked]);
  await createOldVersionAccount(owner, PEOPLE.oldNotice);
  const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0].id as string;
  return {
    adminId,
    providerId,
    providerBId,
    revokedId,
    municipalityId: await one("insert into app.municipalities (name, name_normalized, department) values ($1, 'municipio ficticio recomendaciones', 'Caldas') returning id", [MUNICIPALITY_NAME]),
    categoryId: await one("insert into app.categories (name, name_normalized) values ('Categoria Ficticia Recomendaciones', 'categoria ficticia recomendaciones') returning id"),
    typeId: await one("insert into app.establishment_types (name, name_normalized) values ('Tipo Ficticio Recomendaciones', 'tipo ficticio recomendaciones') returning id"),
    experienceTypeId: await one("insert into app.experience_types (name, name_normalized) values ('Experiencia Ficticia Recomendaciones', 'experiencia ficticia recomendaciones') returning id"),
  };
}

// Lleva un borrador al estado pedido por las transiciones que admite la base.
async function promote(owner: Pool, world: World, versionId: string, status: Status): Promise<void> {
  if (status === "draft") return;
  await owner.query("update app.listing_versions set status = 'pending' where id = $1", [versionId]);
  if (status === "pending") return;
  await owner.query("update app.listing_versions set status = $2, decided_by = $3, decided_at = now(), rejection_reason = $4 where id = $1", [
    versionId, status === "rejected" ? "rejected" : "published", world.adminId, status === "rejected" ? "Motivo ficticio" : null,
  ]);
  if (status === "superseded") await owner.query("update app.listing_versions set status = 'superseded' where id = $1", [versionId]);
}

export interface VersionSeed {
  listingId: string;
  number: number;
  status: Status;
  name: string;
  kind?: Kind;
  recommendations?: string[];
}

// Versión con sus recomendaciones: se insertan en borrador (única forma que admite la base) y luego cambia el estado.
export async function addVersion(owner: Pool, world: World, seed: VersionSeed): Promise<string> {
  const versionId = await insertVersion(owner, world, { listingId: seed.listingId, number: seed.number, status: "draft", name: seed.name, kind: seed.kind });
  for (const [index, id] of (seed.recommendations ?? []).entries()) {
    await owner.query("insert into app.listing_version_recommendations (version_id, position, recommended_listing_id) values ($1, $2, $3)", [versionId, index + 1, id]);
  }
  await promote(owner, world, versionId, seed.status);
  return versionId;
}

export interface ListingSeed {
  name: string;
  kind?: Kind;
  status?: Status;
  providerId?: string;
  recommendations?: string[];
}

// Ficha con una sola versión, insertada con el rol propietario. Publicada por defecto.
export async function insertListing(owner: Pool, world: World, seed: ListingSeed): Promise<{ listingId: string; versionId: string }> {
  const kind = seed.kind ?? "establishment";
  const account = seed.providerId ?? world.providerId;
  const businessId =
    kind === "attraction" ? null : ((await owner.query("insert into app.businesses (provider_account_id) values ($1) returning id", [account])).rows[0].id as string);
  const listingId = (
    await owner.query("insert into app.listings (kind, business_id, created_by_account_id) values ($1, $2, $3) returning id", [kind, businessId, kind === "attraction" ? world.adminId : account])
  ).rows[0].id as string;
  const versionId = await addVersion(owner, world, { listingId, number: 1, status: seed.status ?? "published", name: seed.name, kind, recommendations: seed.recommendations });
  return { listingId, versionId };
}

// Atractivos publicados, útiles como lugares que recomendar.
export async function places(owner: Pool, world: World, count: number, label = "Lugar"): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) ids.push((await insertListing(owner, world, { name: `${label} ${String(i).padStart(2, "0")}`, kind: "attraction" })).listingId);
  return ids;
}

export async function storedOfVersion(owner: Pool, versionId: string): Promise<{ position: number; id: string }[]> {
  return (await owner.query("select position, recommended_listing_id as id from app.listing_version_recommendations where version_id = $1 order by position", [versionId])).rows;
}

// Lista guardada (solo identificadores) de la versión de la ficha con ese estado.
export async function stored(owner: Pool, listingId: string, status: Status): Promise<string[]> {
  const versions = (await owner.query("select id from app.listing_versions where listing_id = $1 and status = $2 order by version_number desc", [listingId, status])).rows;
  if (versions.length === 0) throw new Error(`La ficha ${listingId} no tiene versión ${status}`);
  return (await storedOfVersion(owner, versions[0].id)).map((row) => row.id);
}

// Estado forzado: el lugar deja de estar publicado (hoy no hay ninguna operación que lo haga).
export async function unpublish(owner: Pool, listingId: string): Promise<void> {
  await owner.query("update app.listing_versions set status = 'superseded' where listing_id = $1 and status = 'published'", [listingId]);
}
