/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { photoTexts } from "@/lib/photo-texts";
import { addTravelLogEntryHandler, createTravelLogPhotoUploadHandler, registerTravelLogPhotoHandler, removeTravelLogPhotoHandler } from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { memoryStorage } from "@/server/storage";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { A6, createBody, seedWorld, VISITOR, type World } from "../helpers/listing-http";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { jpegBytes, makePhotoApi } from "../helpers/photo-http";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F052 (contrato, criterios 3, 4, 6, 7, 9 y 11): las cuotas de fichas (600 MB) y de la bitácora (300 MB) son independientes.
const afterTasks = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (task: () => unknown) => void afterTasks.push(task) }));

const TRAVEL_QUOTA_TEXT = "Se alcanzó la cuota de fotos de la bitácora.";
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const db = appDb();
const travelStorage = memoryStorage();
let owner: Pool;
let world: World;
let place: string;
let listingId: string;
let versionId: string;
let env: Record<string, string | undefined> = {};
let fichas = makePhotoApi();

const deps: Deps = { db: () => db, config: () => testConfig(env), storage: () => travelStorage, now: () => new Date() };
const ctx = (entryId: string, photoId?: string) => ({ params: Promise.resolve({ entryId, photoId }) });
const travelRequest = (method: string, path: string, user: number | null, body?: unknown) =>
  new Request(`https://example.test/api/v1/me/travel-log${path}`, {
    method,
    headers: { ...(user === null ? {} : tma(signInitData({ userId: user }))), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const reserve = (entryId: string, size: number, user: number | null = PEOPLE.visitor) =>
  createTravelLogPhotoUploadHandler(deps)(travelRequest("POST", "", user, { fileName: "f.png", sizeBytes: size, contentType: "image/png" }), ctx(entryId));
const save = (entryId: string, uploadId: string, user: number | null = PEOPLE.visitor) =>
  registerTravelLogPhotoHandler(deps)(travelRequest("POST", "", user, { uploadId }), ctx(entryId));
const dropTravel = (entryId: string, photoId: string) => removeTravelLogPhotoHandler(deps)(travelRequest("DELETE", "?confirmed=true", PEOPLE.visitor), ctx(entryId, photoId));
const addEntry = async () => (await (await addTravelLogEntryHandler(deps)(travelRequest("POST", "/entries", PEOPLE.visitor, { listingId: place }))).json()).id as string;
const json = async (res: Response) => (await res.clone().json()) as Record<string, any>;
const count = async (table: string) => Number((await owner.query(`select count(*) from app.${table}`)).rows[0].count);
const pathOf = async (table: string, uploadId: string) => (await owner.query(`select pathname from app.${table} where id = $1`, [uploadId])).rows[0].pathname as string;
const ficha = (size: number) => ({ fileName: "a.jpg", contentType: "image/jpeg", sizeBytes: size });
// Uso de la cuota de fichas, con la misma regla del servicio.
const fichasUsed = async () => Number((await owner.query(
  `select ((select coalesce(sum(size_bytes), 0) from (select distinct on (blob_pathname) size_bytes from app.listing_photos order by blob_pathname) p)
   + (select coalesce(sum(declared_size), 0) from app.photo_uploads where registered_at is null and expires_at > now()))::text as used`)).rows[0].used);
const travelUsed = async () => Number((await owner.query(
  `select ((select coalesce(sum(size_bytes), 0) from app.travel_log_photos)
   + (select coalesce(sum(declared_size), 0) from app.travel_log_photo_uploads where registered_at is null and expires_at > now()))::text as used`)).rows[0].used);

async function syntheticListingPhoto(size: number) {
  await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, 'image/jpeg', $3, 1)", [versionId, `listings/sintetica/${size}.jpg`, size]);
}
async function syntheticTravelPhoto(entryId: string, size: number) {
  const id = (await owner.query("select gen_random_uuid() as id")).rows[0].id as string;
  const pathname = `travel-log/${entryId}/${id}.png`;
  await owner.query("insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, now() + interval '1 day', now())", [id, entryId, pathname, size]);
  await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, 1)", [id, entryId, pathname, size]);
  return id;
}

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await db.destroy();
  await fichas.destroy();
});
beforeEach(async () => {
  afterTasks.length = 0;
  await fichas.destroy();
  await resetDb(owner);
  world = await seedWorld(owner);
  const map = await seedMapWorld(owner);
  place = (await addPlace(owner, map, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  travelStorage.reset();
  env = {};
  fichas = makePhotoApi({ BLOB_STORAGE_QUOTA_BYTES: "3000" });
  const created = await json(await fichas.create(A6, createBody(world)));
  listingId = created.id;
  versionId = created.working.id;
});

// Cuota de fichas de 3 000 llena: 2 000 en fotos y 1 000 en una reserva vigente.
async function fillFichas() {
  await syntheticListingPhoto(2000);
  const reservation = await fichas.upload(A6, listingId, versionId, ficha(1000));
  expect(reservation.status).toBe(201);
  return (await json(reservation)).uploadId as string;
}
// Cuota de la bitácora de 20 llena: una foto de 15 y una reserva vigente de 5.
async function fillTravel(entryId: string) {
  env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" };
  await syntheticTravelPhoto(entryId, 15);
  const reservation = await reserve(entryId, 5);
  expect(reservation.status).toBe(201);
  return (await json(reservation)).uploadId as string;
}

describe("criterios 3 y 4: la cuota de fichas llena no afecta a la bitácora", () => {
  it("3: la solicitud de 1 byte da 409 con el texto y no deja reserva ni archivo", async () => {
    await fillFichas();
    expect(await fichasUsed()).toBe(3000);
    const uploads = await count("photo_uploads");
    fichas.storage.calls.length = 0;
    const res = await fichas.upload(A6, listingId, versionId, ficha(1));
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ code: "storage_quota_exceeded", detail: photoTexts.quotaExceeded });
    expect(await count("photo_uploads")).toBe(uploads);
    expect(fichas.storage.calls.filter((c) => c.type === "createUploadUrl")).toEqual([]);
    expect(fichas.storage.objects.size).toBe(0);
  });

  it("4: la foto de bitácora (9 bytes, el PNG mínimo válido) se reserva y registra, y la de ficha sigue en 409", async () => {
    await fillFichas();
    const entry = await addEntry();
    const ticket = await reserve(entry, png.length);
    expect(ticket.status).toBe(201);
    const { uploadId } = await json(ticket);
    travelStorage.put(await pathOf("travel_log_photo_uploads", uploadId), png, "image/png");
    expect((await save(entry, uploadId)).status).toBe(201);
    expect((await fichas.upload(A6, listingId, versionId, ficha(1))).status).toBe(409);
  });
});

describe("criterios 6 y 7: la cuota de la bitácora llena no afecta a las fichas", () => {
  it("6: la solicitud de 1 byte da 409 sin reserva ni archivo y el registro que rebasa borra el archivo", async () => {
    const entry = await addEntry();
    const reservationId = await fillTravel(entry);
    expect(await travelUsed()).toBe(20);
    const reservations = await count("travel_log_photo_uploads");
    travelStorage.calls.length = 0;
    const res = await reserve(entry, 1);
    expect(res.status).toBe(409);
    expect(await json(res)).toMatchObject({ code: "storage_quota_exceeded", detail: TRAVEL_QUOTA_TEXT });
    expect(await count("travel_log_photo_uploads")).toBe(reservations);
    expect(travelStorage.calls.filter((c) => c.type === "createUploadUrl")).toEqual([]);
    const pathname = await pathOf("travel_log_photo_uploads", reservationId);
    travelStorage.put(pathname, Uint8Array.from([...png, ...new Array(20).fill(0)]), "image/png");
    const registered = await save(entry, reservationId);
    expect(registered.status).toBe(409);
    expect((await json(registered)).code).toBe("storage_quota_exceeded");
    expect(travelStorage.objects.has(pathname)).toBe(false);
  });

  it("7: la foto de ficha de 1 000 bytes se acepta y borrar la foto de bitácora no cambia el uso de fichas", async () => {
    const entry = await addEntry();
    await fillTravel(entry);
    fichas = makePhotoApi({ BLOB_STORAGE_QUOTA_BYTES: "1000000" });
    const created = await json(await fichas.create(A6, createBody(world, { name: "Otra ficha ficticia" })));
    const { created: reserved, registered } = await fichas.flow(A6, created.id, created.working.id, { bytes: jpegBytes(1000) });
    expect(reserved.status).toBe(201);
    expect(registered!.status).toBe(201);
    const before = await fichasUsed();
    const photoId = (await owner.query("select id from app.travel_log_photos limit 1")).rows[0].id as string;
    expect((await dropTravel(entry, photoId)).status).toBe(204);
    expect(await fichasUsed()).toBe(before);
    expect(before).toBeGreaterThanOrEqual(1000);
  });
});

describe("criterio 9: dos cuotas, no una", () => {
  it("una reserva de ficha y una de bitácora de 1 000 bytes pasan a la vez y una tercera de 1 byte a cada una da 409", async () => {
    fichas = makePhotoApi({ BLOB_STORAGE_QUOTA_BYTES: "1000" });
    const created = await json(await fichas.create(A6, createBody(world, { name: "Ficha de la carrera" })));
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "1000" };
    const entry = await addEntry();
    const [a, b] = await Promise.all([fichas.upload(A6, created.id, created.working.id, ficha(1000)), reserve(entry, 1000)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await fichasUsed()).toBe(1000);
    expect(await travelUsed()).toBe(1000);
    expect((await fichas.upload(A6, created.id, created.working.id, ficha(1))).status).toBe(409);
    expect((await reserve(entry, 1)).status).toBe(409);
  });
});

describe("criterio 11: con las cuotas llenas, el acceso se decide antes que la cuota", () => {
  it("401 sin sesión y 403 con rol ajeno, sin 409, sin filas y sin archivos", async () => {
    const fichaUpload = await fillFichas();
    const entry = await addEntry();
    const travelUpload = await fillTravel(entry);
    const before = await snapshotAll(owner);
    const objects = fichas.storage.objects.size + travelStorage.objects.size;
    const results = await Promise.all([
      fichas.upload(null, listingId, versionId, ficha(1)),
      fichas.register(null, listingId, versionId, { uploadId: fichaUpload }),
      reserve(entry, 1, null),
      save(entry, travelUpload, null),
    ]);
    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401]);
    const denied = await Promise.all([
      fichas.upload(VISITOR, listingId, versionId, ficha(1)),
      fichas.register(VISITOR, listingId, versionId, { uploadId: fichaUpload }),
      reserve(entry, 1, PEOPLE.provider),
      save(entry, travelUpload, PEOPLE.provider),
    ]);
    expect(denied.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect(changedTables(before, await snapshotAll(owner)).filter((t) => t !== "processed_updates")).toEqual([]);
    expect(fichas.storage.objects.size + travelStorage.objects.size).toBe(objects);
  });
});
