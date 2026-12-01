import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";
import {
  addTravelLogEntryHandler, createTravelLogPhotoUploadHandler, getMyTravelLogHandler, getTravelLogEntryHandler,
  getTravelLogPhotoHandler, registerTravelLogPhotoHandler, removeTravelLogEntryHandler, removeTravelLogPhotoHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { runMaintenanceJob, runRetentionJob } from "@/server/jobs";
import { revokeMyAuthorization } from "@/server/services";
import { memoryStorage } from "@/server/storage";

const db = appDb();
const storage = memoryStorage();
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const now = new Date("2026-11-30T03:59:00.000Z");
const base = "https://example.test/api/v1/me/travel-log";
let owner: Pool;
let published: string;
let draft: string;
let quotaBytes: string | undefined;

const deps: Deps = { db: () => db, config: () => testConfig({ BLOB_TRAVEL_LOG_QUOTA_BYTES: quotaBytes }),
  storage: () => storage, now: () => now };
const context = (entryId: string, photoId?: string) => ({ params: Promise.resolve({ entryId, photoId }) });
function request(method: string, path = "", user: number | null = PEOPLE.visitor, body?: object) {
  return new Request(base + path, {
    method,
    headers: { ...(user === null ? {} : tma(signInitData({ userId: user, authDate: now.getTime() / 1000 }))),
      ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
const add = (listingId = published, user: number = PEOPLE.visitor) =>
  addTravelLogEntryHandler(deps)(request("POST", "/entries", user, { listingId }));
const issue = (entryId: string, sizeBytes = png.length, user: number = PEOPLE.visitor) =>
  createTravelLogPhotoUploadHandler(deps)(request("POST", "", user, { fileName: "foto.png", sizeBytes, contentType: "image/png" }), context(entryId));
const save = (entryId: string, uploadId: string, user: number = PEOPLE.visitor) =>
  registerTravelLogPhotoHandler(deps)(request("POST", "", user, { uploadId }), context(entryId));
const detail = (entryId: string, user: number = PEOPLE.visitor) =>
  getTravelLogEntryHandler(deps)(request("GET", "", user), context(entryId));

beforeAll(() => { owner = ownerPool(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  quotaBytes = undefined;
  const world = await seedMapWorld(owner);
  published = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  draft = (await addPlace(owner, world, { name: "Negocio en borrador", kind: "establishment", status: "draft" })).listingId;
});
afterAll(async () => { await owner.end(); await db.destroy(); });

async function uploadPhoto(entryId: string) {
  const ticket = await issue(entryId);
  expect(ticket.status).toBe(201);
  const { uploadId } = await ticket.json();
  const pathname = storage.calls.find((call) => call.type === "createUploadUrl" && call.pathname.includes(uploadId))!.pathname;
  storage.put(pathname, png, "image/png");
  const response = await save(entryId, uploadId);
  expect(response.status).toBe(201);
  return { pathname, photo: await response.json() };
}

describe("F049–F054: bitácora privada", () => {
  it("marca solamente fichas publicadas, evita duplicados y fija la fecha en Bogotá", async () => {
    const [first, duplicate] = await Promise.all([add(), add()]);
    expect([first.status, duplicate.status].sort()).toEqual([201, 409]);
    const entry = await (first.status === 201 ? first : duplicate).json();
    expect(entry).toMatchObject({ markedOn: "2026-11-29", photoCount: 0, place: { id: published, name: "Mirador ficticio" } });
    expect((await add(draft)).status).toBe(422);
    expect((await add(published, PEOPLE.oldNotice)).status).toBe(403);
    const others = await getMyTravelLogHandler(deps)(request("GET", "", PEOPLE.provider));
    expect(await others.json()).toMatchObject({ items: [], total: 0 });
  });

  it("una foto se lee con la sesión propietaria y se quita solo con confirmación", async () => {
    const entry = await (await add()).json();
    const { pathname, photo } = await uploadPhoto(entry.id);
    const read = getTravelLogPhotoHandler(deps);
    expect((await read(request("GET", "", null), context(entry.id, photo.id))).status).toBe(401);
    for (const user of [PEOPLE.admin, PEOPLE.provider, PEOPLE.pending]) {
      expect((await detail(entry.id, user)).status).toBe(403);
      expect((await issue(entry.id, png.length, user)).status).toBe(403);
      expect((await save(entry.id, photo.id, user)).status).toBe(403);
      expect((await read(request("GET", "", user), context(entry.id, photo.id))).status).toBe(403);
      expect((await removeTravelLogPhotoHandler(deps)(request("DELETE", "?confirmed=true", user), context(entry.id, photo.id))).status).toBe(403);
      expect((await removeTravelLogEntryHandler(deps)(request("DELETE", "?confirmed=true", user), context(entry.id))).status).toBe(403);
    }
    const response = await read(request("GET"), context(entry.id, photo.id));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    expect((await removeTravelLogPhotoHandler(deps)(request("DELETE"), context(entry.id, photo.id))).status).toBe(422);
    expect((await removeTravelLogPhotoHandler(deps)(request("DELETE", "?confirmed=true"), context(entry.id, photo.id))).status).toBe(204);
    expect(storage.objects.has(pathname)).toBe(false);
  });

  it("limita reservas concurrentes, aplica la cuota propia y borra archivos que no son imágenes", async () => {
    const { id } = await (await add()).json();
    quotaBytes = "20";
    expect((await issue(id, 5_000_001)).status).toBe(422);
    const ticket = await (await issue(id, 16)).json();
    const object = storage.calls.find((call) => call.type === "createUploadUrl")!.pathname;
    const blocked = await issue(id, 5);
    expect([blocked.status, (await blocked.json()).code]).toEqual([409, "storage_quota_exceeded"]);
    storage.put(object, new Uint8Array(16), "image/png");
    expect((await save(id, ticket.uploadId)).status).toBe(422);
    expect(storage.objects.has(object)).toBe(false);
    quotaBytes = undefined;
    const tickets = await Promise.all(Array.from({ length: 6 }, () => issue(id)));
    expect(tickets.map((response) => response.status).sort()).toEqual([201, 201, 201, 201, 201, 409]);
  });

  it("revoca con borrado de Blob y reintenta si una subida pendiente reaparece", async () => {
    const { id } = await (await add()).json();
    const { pathname } = await uploadPhoto(id);
    const actor = { telegramUserId: String(PEOPLE.visitor), displayName: null };
    await revokeMyAuthorization(db, deps.config(), actor, { confirmed: true }, "mini_app", now, undefined, storage);
    expect((await detail(id)).status).toBe(403);
    expect(storage.objects.has(pathname)).toBe(false);
    storage.put(pathname, png, "image/png");
    await runMaintenanceJob(db, new Date(now.getTime() + 20 * 60_000), storage);
    expect(storage.objects.has(pathname)).toBe(false);
  });

  it("la retención elimina las bitácoras y las fotos de Blob", async () => {
    const { id } = await (await add()).json();
    const { pathname } = await uploadPhoto(id);
    await owner.query("update app.retention_settings set deadline = current_date, executed_at = null");
    try {
      expect((await runRetentionJob(db, now, storage)).skippedReason).toBeNull();
      expect((await owner.query("select id from app.travel_log_entries")).rowCount).toBe(0);
      expect(storage.objects.has(pathname)).toBe(false);
    } finally {
      await owner.query("update app.retention_settings set deadline = '2027-01-31', executed_at = null");
    }
  });
});
