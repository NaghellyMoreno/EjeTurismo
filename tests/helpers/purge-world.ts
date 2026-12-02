import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { createTravelRoute, type Db } from "@/server/services";
import type { MemoryStorage } from "@/server/storage";
import { createAccount } from "../factories/accounts";
import { testConfig } from "./config";
import { resetDb } from "./db";
import { jpegBytes } from "./photo-data";
import { restoreRetention } from "./retention";
import { insertPlace, MANIZALES, PEOPLE, seedPeople, SUPIA } from "./travel-routes";

// F054: mundo de prueba de la eliminación del 31 de enero de 2027, con datos ficticios.
// Tres visitantes (2, 1 y 0 lugares), 4 fotos con archivo en el almacén y una reserva sin archivo; atractivos A1 a A3,
// fichas de prestador P1 y P2, y tres rutas: R1 (A1, P1, A2), R2 (A3, P1) y R3 (P1, P2).
export const VISITORS = { v1: 900054001, v2: 900054002, v3: 900054003 } as const;
export const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);

export interface PurgeWorld {
  ids: { r1: string; r2: string; r3: string; a1: string; a2: string; a3: string; p1: string; p2: string };
  names: { p1: string; p2: string };
  logPaths: string[];
  attractionPhotoPath: string;
}

export async function seedPurgeWorld(owner: Pool, db: Db, storage: MemoryStorage): Promise<PurgeWorld> {
  await resetDb(owner);
  await restoreRetention(owner);
  storage.reset();
  const people = await seedPeople(owner);
  const accounts = [] as string[];
  for (const [index, telegramUserId] of Object.values(VISITORS).entries()) accounts.push(await createAccount(owner, telegramUserId, `Visitante Ficticio ${index + 1}`));

  const names = { p1: "Prestador Uno", p2: "Prestador Dos" };
  const a1 = await insertPlace(owner, { name: "Atractivo Uno", municipalityId: MANIZALES.id });
  const a2 = await insertPlace(owner, { name: "Atractivo Dos", municipalityId: SUPIA.id });
  const a3 = await insertPlace(owner, { name: "Atractivo Tres" });
  const p1 = await insertPlace(owner, { name: names.p1, kind: "establishment", providerAccountId: people.providerId });
  const p2 = await insertPlace(owner, { name: names.p2, kind: "establishment", providerAccountId: people.providerId });

  const admin = { telegramUserId: String(PEOPLE.adminA), displayName: null };
  const route = async (name: string, stopListingIds: string[], municipalityId: string | null = null) =>
    (await createTravelRoute(db, testConfig(), admin, { name, description: "Recorrido ficticio.", municipalityId, stopListingIds, confirmed: true })).id;
  const r1 = await route("Ruta Uno", [a1, p1, a2], SUPIA.id);
  const r2 = await route("Ruta Dos", [a3, p1]);
  const r3 = await route("Ruta Tres", [p1, p2]);

  // Foto de un atractivo (se conserva): la guarda de fotos se suspende solo en la siembra.
  const versionId = (await owner.query("select id from app.listing_versions where listing_id = $1", [a1])).rows[0].id as string;
  const attractionPhotoPath = `photos/${versionId}/1.jpg`;
  await owner.query("alter table app.listing_photos disable trigger listing_photos_guard");
  await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, 'image/jpeg', 125, 1)", [versionId, attractionPhotoPath]);
  await owner.query("alter table app.listing_photos enable trigger listing_photos_guard");
  storage.put(attractionPhotoPath, jpegBytes(), "image/jpeg");

  // Bitácoras: las reservas vencieron hace 45 minutos, así que la cola de borrado puede vaciarse al terminar.
  const at = new Date(Date.now() - 60 * 60_000);
  const expires = new Date(at.getTime() + 15 * 60_000);
  const entry = async (accountId: string, listingId: string) =>
    (await owner.query("insert into app.travel_log_entries (account_id, listing_id) values ($1, $2) returning id", [accountId, listingId])).rows[0].id as string;
  const e1 = await entry(accounts[0], a1);
  const e2 = await entry(accounts[0], a2);
  const e3 = await entry(accounts[1], a3);
  const logPaths: string[] = [];
  for (const [entryId, position] of [[e1, 1], [e1, 2], [e2, 1], [e3, 1]] as const) {
    const id = randomUUID();
    const pathname = `travel-log/${entryId}/${id}.png`;
    await owner.query(
      "insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, $5, $6)",
      [id, entryId, pathname, PNG.length, expires, at],
    );
    await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, $5)", [id, entryId, pathname, PNG.length, position]);
    storage.put(pathname, PNG, "image/png");
    logPaths.push(pathname);
  }
  const reservation = randomUUID();
  await owner.query(
    "insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, $5, null)",
    [reservation, e3, `travel-log/${e3}/${reservation}.png`, PNG.length, expires],
  );
  return { ids: { r1, r2, r3, a1, a2, a3, p1, p2 }, names, logPaths, attractionPhotoPath };
}

export const logCounts = async (owner: Pool) => ({
  entries: (await owner.query("select count(*)::int n from app.travel_log_entries")).rows[0].n as number,
  photos: (await owner.query("select count(*)::int n from app.travel_log_photos")).rows[0].n as number,
  uploads: (await owner.query("select count(*)::int n from app.travel_log_photo_uploads")).rows[0].n as number,
  queue: (await owner.query("select count(*)::int n from app.travel_log_deletions")).rows[0].n as number,
});
export const storedLogFiles = (storage: MemoryStorage) => [...storage.objects.keys()].filter((p) => p.startsWith("travel-log/")).sort();
