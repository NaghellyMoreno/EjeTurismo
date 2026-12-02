import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { jpegBytes, pdfBytes, pngBytes, textBytes } from "../helpers/photo-data";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { validateSchema } from "../helpers/openapi";
import { signInitData, tma } from "../helpers/telegram";
import {
  addTravelLogEntryHandler, createTravelLogPhotoUploadHandler, getTravelLogEntryHandler, getTravelLogPhotoHandler,
  registerTravelLogPhotoHandler, removeTravelLogPhotoHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { runMaintenanceJob } from "@/server/jobs";
import { memoryStorage } from "@/server/storage";

// F050 (contrato, criterios 2, 4, 6, 8, 10, 11, 14, 16, 18, 20, 21, 21b, 25 y 26): fotos privadas de la bitácora con el almacén en memoria.
const db = appDb();
const storage = memoryStorage();
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const T0 = new Date("2026-11-30T15:00:00.000Z");
const ORIGIN = "https://eje-turismo.test";
const base = "https://example.test/api/v1/me/travel-log";
let owner: Pool;
let published: string;
let other: string;
let clock = T0;
let env: Record<string, string | undefined> = {};

const deps: Deps = { db: () => db, config: () => testConfig({ APP_BASE_URL: ORIGIN, ...env }), storage: () => storage, now: () => clock };
const context = (entryId: string, photoId?: string) => ({ params: Promise.resolve({ entryId, photoId }) });
function request(method: string, path = "", user: number | null = PEOPLE.visitor, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(base + path, {
    method,
    headers: { ...(user === null ? {} : tma(signInitData({ userId: user, authDate: T0.getTime() / 1000 }))), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const addTo = async (listingId: string, user: number = PEOPLE.visitor) => (await (await addTravelLogEntryHandler(deps)(request("POST", "/entries", user, { listingId }))).json()).id as string;
const reserve = (entryId: string, body: unknown = { fileName: "foto.png", sizeBytes: png.length, contentType: "image/png" }, user: number | null = PEOPLE.visitor) =>
  createTravelLogPhotoUploadHandler(deps)(request("POST", "", user, body), context(entryId));
const save = (entryId: string, uploadId: string, user: number | null = PEOPLE.visitor) =>
  registerTravelLogPhotoHandler(deps)(request("POST", "", user, { uploadId }), context(entryId));
const read = (entryId: string, photoId: string, user: number | null = PEOPLE.visitor) =>
  getTravelLogPhotoHandler(deps)(request("GET", "", user), context(entryId, photoId));
const drop = (entryId: string, photoId: string, query = "?confirmed=true", user: number | null = PEOPLE.visitor) =>
  removeTravelLogPhotoHandler(deps)(request("DELETE", query, user), context(entryId, photoId));
const detail = (entryId: string, user: number | null = PEOPLE.visitor) => getTravelLogEntryHandler(deps)(request("GET", "", user), context(entryId));
const pathOf = async (uploadId: string) => (await owner.query("select pathname from app.travel_log_photo_uploads where id = $1", [uploadId])).rows[0]?.pathname as string | undefined;
const count = async (table: string) => Number((await owner.query(`select count(*) from app.${table}`)).rows[0].count);

// Los tres pasos: reservar, subir al almacén y registrar.
async function fullUpload(entryId: string, bytes: Uint8Array = png, contentType = "image/png", user: number = PEOPLE.visitor) {
  const ticket = await reserve(entryId, { fileName: "foto", sizeBytes: bytes.length, contentType }, user);
  expect(ticket.status).toBe(201);
  const { uploadId } = await ticket.json();
  const pathname = (await pathOf(uploadId))!;
  storage.put(pathname, bytes, contentType);
  const response = await save(entryId, uploadId, user);
  expect(response.status).toBe(201);
  return { uploadId, pathname, photo: await response.json() };
}

// Inserta `n` fotos ya registradas sin pasar por la API (para llegar al límite o a la cuota).
async function seedPhotos(entryId: string, n: number, size = 1) {
  for (let i = 1; i <= n; i++) {
    const id = (await owner.query("select gen_random_uuid() as id")).rows[0].id as string;
    const pathname = `travel-log/${entryId}/${id}.png`;
    await owner.query("insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, now() + interval '1 day', now())", [id, entryId, pathname, size]);
    await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, $5)", [id, entryId, pathname, size, i]);
    storage.put(pathname, png, "image/png");
  }
}

beforeAll(() => { owner = ownerPool(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  clock = T0;
  env = {};
  const world = await seedMapWorld(owner);
  published = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  other = (await addPlace(owner, world, { name: "Cascada ficticia", kind: "attraction" })).listingId;
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { await owner.end(); await db.destroy(); });

describe("criterio 2: reserva y registro", () => {
  it("responde con el boleto, la ruta sin datos personales y registra una sola fila por entrada", async () => {
    const entry = await addTo(published);
    const otherEntry = await addTo(other);
    const response = await reserve(entry);
    expect(response.status).toBe(201);
    const ticket = await response.json();
    expect(ticket).toMatchObject({ method: "PUT", maxSizeBytes: png.length, contentType: "image/png", remainingPhotos: 4 });
    expect(typeof ticket.uploadUrl).toBe("string");
    expect(validateSchema("TravelLogPhotoUploadTicket", ticket)).toEqual([]);
    const pathname = (await pathOf(ticket.uploadId))!;
    expect(pathname).toBe(`travel-log/${entry}/${ticket.uploadId}.png`);
    expect(pathname).not.toContain(String(PEOPLE.visitor));
    expect(pathname.toLowerCase()).not.toContain("mirador");
    storage.put(pathname, png, "image/png");
    const registered = await save(entry, ticket.uploadId);
    expect(registered.status).toBe(201);
    const photo = await registered.json();
    expect(validateSchema("TravelLogPhoto", photo)).toEqual([]);
    const again = await save(entry, ticket.uploadId);
    expect(again.status).toBe(201);
    expect((await again.json()).id).toBe(photo.id);
    const rows = (await owner.query("select entry_id, position from app.travel_log_photos")).rows;
    expect(rows).toEqual([{ entry_id: entry, position: 1 }]);
    expect((await owner.query("select 1 from app.travel_log_photos where entry_id = $1", [otherEntry])).rowCount).toBe(0);
  });

  it("acepta una foto JPEG con su extensión jpg", async () => {
    const entry = await addTo(published);
    const { pathname } = await fullUpload(entry, jpegBytes(), "image/jpeg");
    expect(pathname).toMatch(new RegExp(`^travel-log/${entry}/[0-9a-f-]{36}\\.jpg$`));
  });
});

describe("criterio 4: máximo 5 por lugar", () => {
  it("rechaza la sexta reserva con el texto y sin crear reserva ni archivo", async () => {
    const entry = await addTo(published);
    await seedPhotos(entry, 5);
    const uploads = await count("travel_log_photo_uploads");
    storage.calls.length = 0;
    const response = await reserve(entry);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "photo_limit_exceeded", detail: "Cada lugar admite hasta 5 fotos." });
    expect(await count("travel_log_photo_uploads")).toBe(uploads);
    expect(storage.calls.filter((call) => call.type === "createUploadUrl")).toEqual([]);
  });

  it("con 6 reservas simultáneas hay 5 con 201 y 1 con 409, y de la rechazada no queda nada", async () => {
    const entry = await addTo(published);
    const responses = await Promise.all(Array.from({ length: 6 }, () => reserve(entry)));
    expect(responses.map((r) => r.status).sort()).toEqual([201, 201, 201, 201, 201, 409]);
    const rejected = responses.find((r) => r.status === 409)!;
    expect((await rejected.json()).code).toBe("photo_limit_exceeded");
    expect(await count("travel_log_photo_uploads")).toBe(5);
    expect(storage.calls.filter((call) => call.type === "createUploadUrl")).toHaveLength(5);
  });

  it("registrar cuando el lugar ya tiene 5 responde 409 y borra el archivo subido", async () => {
    const entry = await addTo(published);
    const ticket = await (await reserve(entry)).json();
    const pathname = (await pathOf(ticket.uploadId))!;
    storage.put(pathname, png, "image/png");
    await seedPhotos(entry, 5);
    const response = await save(entry, ticket.uploadId);
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("photo_limit_exceeded");
    expect(storage.objects.has(pathname)).toBe(false);
    expect(await count("travel_log_photos")).toBe(5);
  });
});

describe("criterio 6: archivos que no son imagen", () => {
  it.each(["text/plain", "application/pdf", "image/gif"])("la reserva con %s responde 422 sin reserva", async (contentType) => {
    const entry = await addTo(published);
    const response = await reserve(entry, { fileName: "a", sizeBytes: 10, contentType });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.errors).toContainEqual(expect.objectContaining({ field: "contentType" }));
    expect(body.detail).toBe("El archivo no es una imagen. Elige una foto en formato JPEG o PNG.");
    expect(await count("travel_log_photo_uploads")).toBe(0);
  });

  it.each([["texto", textBytes()], ["PDF", pdfBytes()], ["PNG declarado JPEG", pngBytes()]])("un %s subido se rechaza al registrar y se borra", async (_name, bytes) => {
    const entry = await addTo(published);
    const declared = _name === "PNG declarado JPEG" ? "image/jpeg" : "image/png";
    const ticket = await (await reserve(entry, { fileName: "a", sizeBytes: bytes.length, contentType: declared })).json();
    const pathname = (await pathOf(ticket.uploadId))!;
    storage.put(pathname, bytes, declared);
    const response = await save(entry, ticket.uploadId);
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.code).toBe("validation_failed");
    expect(JSON.stringify(body)).toContain("El archivo debe ser una imagen JPEG o PNG válida.");
    expect(storage.objects.has(pathname)).toBe(false);
    expect(await count("travel_log_photos")).toBe(0);
  });
});

describe("criterio 8: más de 5 MB", () => {
  it("acepta 5 000 000 bytes, rechaza 5 000 001 y los tamaños inválidos, y el tope no depende de PHOTO_MAX_BYTES", async () => {
    const entry = await addTo(published);
    const edge = await reserve(entry, { fileName: "a", sizeBytes: 5_000_000, contentType: "image/jpeg" });
    expect(edge.status).toBe(201);
    expect((await edge.json()).maxSizeBytes).toBe(5_000_000);
    const big = await reserve(entry, { fileName: "a", sizeBytes: 5_000_001, contentType: "image/jpeg" });
    expect(big.status).toBe(422);
    const body = await big.json();
    expect(body.errors).toContainEqual(expect.objectContaining({ field: "sizeBytes", code: "too_large" }));
    expect(body.detail).toBe("La foto pesa más de 5 MB. Elige una foto más liviana.");
    for (const sizeBytes of [0, -1, 1.5, "10"]) expect((await reserve(entry, { fileName: "a", sizeBytes, contentType: "image/png" })).status).toBe(422);
    env = { PHOTO_MAX_BYTES: "1000" };
    expect((await reserve(entry, { fileName: "a", sizeBytes: 5_000_000, contentType: "image/jpeg" })).status).toBe(201);
    env = { PHOTO_MAX_BYTES: "9000000" };
    expect((await reserve(entry, { fileName: "a", sizeBytes: 5_000_001, contentType: "image/jpeg" })).status).toBe(422);
  });

  it("si el archivo real pesa más que el máximo, el registro responde 422 photo_too_large y lo borra", async () => {
    const entry = await addTo(published);
    const ticket = await (await reserve(entry, { fileName: "a", sizeBytes: 100, contentType: "image/jpeg" })).json();
    const pathname = (await pathOf(ticket.uploadId))!;
    storage.put(pathname, jpegBytes(5_000_001), "image/jpeg");
    const response = await save(entry, ticket.uploadId);
    expect(response.status).toBe(422);
    expect((await response.json()).code).toBe("photo_too_large");
    expect(storage.objects.has(pathname)).toBe(false);
    expect(await count("travel_log_photos")).toBe(0);
  });

  it("la foto de borde de 5 000 000 bytes se registra", async () => {
    const entry = await addTo(published);
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "6000000" };
    const { photo } = await fullUpload(entry, jpegBytes(5_000_000), "image/jpeg");
    expect(photo.sizeBytes).toBe(5_000_000);
  });
});

describe("criterio 10: cuota de la bitácora", () => {
  it("cuenta reservas vigentes y fotos de todas las cuentas, y no las reservas vencidas", async () => {
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" };
    const mine = await addTo(published);
    const theirs = await addTo(published, PEOPLE.provider);
    const ok = await reserve(mine, { fileName: "a", sizeBytes: 16, contentType: "image/png" });
    expect(ok.status).toBe(201);
    const blocked = await reserve(mine, { fileName: "a", sizeBytes: 5, contentType: "image/png" });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({ code: "storage_quota_exceeded", detail: "Se alcanzó la cuota de fotos de la bitácora." });
    // Las fotos de otra cuenta suman al total: no hay cuota por cuenta.
    expect((await reserve(theirs, { fileName: "a", sizeBytes: 5, contentType: "image/png" }, PEOPLE.provider)).status).toBe(409);
    expect((await reserve(theirs, { fileName: "a", sizeBytes: 4, contentType: "image/png" }, PEOPLE.provider)).status).toBe(201);
    // Una reserva vencida no cuenta.
    clock = new Date(T0.getTime() + 20 * 60_000);
    expect((await reserve(mine, { fileName: "a", sizeBytes: 16, contentType: "image/png" })).status).toBe(201);
  });

  it("cuentan las fotos registradas de otra cuenta y la misma cuenta puede subir mientras el total no se supere", async () => {
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" };
    const theirs = await addTo(published, PEOPLE.provider);
    await seedPhotos(theirs, 1, 15);
    const mine = await addTo(published);
    expect((await reserve(mine, { fileName: "a", sizeBytes: 6, contentType: "image/png" })).status).toBe(409);
    expect((await reserve(mine, { fileName: "a", sizeBytes: 5, contentType: "image/png" })).status).toBe(201);
  });
});

describe("criterio 11: carrera por la cuota", () => {
  it("de dos reservas que juntas la superan solo pasa una", async () => {
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" };
    const a = await addTo(published);
    const b = await addTo(other);
    const responses = await Promise.all([reserve(a, { fileName: "a", sizeBytes: 12, contentType: "image/png" }), reserve(b, { fileName: "a", sizeBytes: 12, contentType: "image/png" })]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("al registrar, si el tamaño real supera la cuota responde 409 y borra el archivo", async () => {
    env = { BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" };
    const entry = await addTo(published);
    const ticket = await (await reserve(entry, { fileName: "a", sizeBytes: 10, contentType: "image/png" })).json();
    const pathname = (await pathOf(ticket.uploadId))!;
    storage.put(pathname, Uint8Array.from([...png, ...new Array(20).fill(0)]), "image/png");
    const response = await save(entry, ticket.uploadId);
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe("storage_quota_exceeded");
    expect(storage.objects.has(pathname)).toBe(false);
  });
});

describe("criterio 14: quitar una foto", () => {
  it("exige confirmed=true, responde 204 sin caché, 404 al repetir y 403 con otra entrada", async () => {
    const entry = await addTo(published);
    const { photo, pathname } = await fullUpload(entry);
    for (const query of ["", "?confirmed=false", "?confirmed=true&confirmed=true", "?confirmed=1"]) expect((await drop(entry, photo.id, query)).status).toBe(422);
    expect(await count("travel_log_photos")).toBe(1);
    const second = await addTo(other);
    expect((await drop(second, photo.id)).status).toBe(404);
    expect(await count("travel_log_photos")).toBe(1);
    expect((await drop(entry, photo.id, "?confirmed=true", PEOPLE.provider)).status).toBe(403);
    const response = await drop(entry, photo.id);
    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(storage.objects.has(pathname)).toBe(false);
    const again = await drop(entry, photo.id);
    expect(again.status).toBe(404);
    expect((await again.json()).code).toBe("not_found");
  });

  it("si el almacén falla al borrar responde 204, deja la ruta en la cola y el mantenimiento la vacía", async () => {
    const entry = await addTo(published);
    const { photo, pathname } = await fullUpload(entry);
    const original = storage.delete.bind(storage);
    const spy = vi.spyOn(storage, "delete").mockRejectedValue(new Error("Blob caído"));
    expect((await drop(entry, photo.id)).status).toBe(204);
    expect((await owner.query("select pathname from app.travel_log_deletions")).rows).toEqual([{ pathname }]);
    expect(storage.objects.has(pathname)).toBe(true);
    spy.mockImplementation(original);
    await runMaintenanceJob(db, new Date(T0.getTime() + 20 * 60_000), storage);
    expect(storage.objects.has(pathname)).toBe(false);
    expect(await count("travel_log_deletions")).toBe(0);
  });
});

describe("criterio 16: lectura privada de la foto", () => {
  it("entrega la imagen a la dueña con sus cabeceras y niega o esconde el resto", async () => {
    const entry = await addTo(published);
    const { photo } = await fullUpload(entry);
    const response = await read(entry, photo.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(png);
    expect((await read(entry, photo.id, null)).status).toBe(401);
    const old = await read(entry, photo.id, PEOPLE.oldNotice);
    expect([old.status, (await old.json()).code]).toEqual([403, "consent_required"]);
    for (const user of [PEOPLE.provider, PEOPLE.admin, PEOPLE.pending]) expect((await read(entry, photo.id, user)).status).toBe(403);
    const missing = await read(entry, "00000000-0000-4000-8000-000000000000");
    expect(missing.status).toBe(404);
    expect((await detail(entry, PEOPLE.visitor)).status).toBe(200);
  });

  it("ninguna respuesta lleva direcciones de Blob ni firmas, y url usa APP_BASE_URL o el origen de la solicitud", async () => {
    const entry = await addTo(published);
    const ticket = await reserve(entry);
    const ticketBody = await ticket.json();
    storage.put((await pathOf(ticketBody.uploadId))!, png, "image/png");
    const registered = await save(entry, ticketBody.uploadId);
    const photo = await registered.clone().json();
    const bodies = [JSON.stringify(photo), await (await detail(entry)).text(), await (await getTravelLogEntryHandler(deps)(request("GET", "", PEOPLE.visitor), context(entry))).text()];
    for (const body of bodies) {
      expect(body).not.toMatch(/blob|signature|token=|sig=|test-storage|\.(png|jpg)\b/i);
    }
    expect(photo.url).toBe(`${ORIGIN}/api/v1/me/travel-log/entries/${entry}/photos/${photo.id}`);
    expect(validateSchema("TravelLogPhoto", photo)).toEqual([]);
    env = { APP_BASE_URL: undefined };
    const listed = await (await detail(entry)).json();
    expect(listed.photos[0].url).toBe(`https://example.test/api/v1/me/travel-log/entries/${entry}/photos/${photo.id}`);
  });
});

describe("criterio 18: mantenimiento diario", () => {
  it("conserva fotos registradas y subidas vigentes y borra huérfanos y reservas vencidas", async () => {
    const entry = await addTo(published);
    const { pathname: kept } = await fullUpload(entry);
    const pending = await (await reserve(entry)).json();
    const pendingPath = (await pathOf(pending.uploadId))!;
    storage.put(pendingPath, png, "image/png");
    const expired = await (await reserve(entry)).json();
    const expiredPath = (await pathOf(expired.uploadId))!;
    storage.put(expiredPath, png, "image/png");
    const orphan = `travel-log/${entry}/huerfano.png`;
    storage.put(orphan, png, "image/png");
    await owner.query("update app.travel_log_photo_uploads set expires_at = $2 where id = $1", [expired.uploadId, new Date(T0.getTime() - 1000)]);
    await runMaintenanceJob(db, T0, storage);
    expect(storage.objects.has(kept)).toBe(true);
    expect(storage.objects.has(pendingPath)).toBe(true);
    expect(storage.objects.has(expiredPath)).toBe(false);
    expect(storage.objects.has(orphan)).toBe(false);
    expect(await pathOf(expired.uploadId)).toBeUndefined();
    expect(await count("travel_log_photos")).toBe(1);
    expect(await pathOf(pending.uploadId)).toBeDefined();
  });
});

describe("criterio 20: acceso", () => {
  const cases = async (entryId: string, photoId: string, user: number | null, headers?: Record<string, string>) => {
    const call = (handler: (r: Request, c: ReturnType<typeof context>) => Promise<Response>, method: string, path: string, body?: unknown) =>
      handler(request(method, path, user, body, headers), context(entryId, photoId));
    return [
      await call(createTravelLogPhotoUploadHandler(deps), "POST", "", { fileName: "a", sizeBytes: 9, contentType: "image/png" }),
      await call(registerTravelLogPhotoHandler(deps), "POST", "", { uploadId: photoId }),
      await call(getTravelLogPhotoHandler(deps), "GET", ""),
      await call(removeTravelLogPhotoHandler(deps), "DELETE", "?confirmed=true"),
    ];
  };

  it("sin sesión válida responde 401 o consent_required y sin escrituras", async () => {
    const entry = await addTo(published);
    const { photo } = await fullUpload(entry);
    const before = await snapshotAll(owner);
    const forged = signInitData({ userId: PEOPLE.visitor, authDate: T0.getTime() / 1000, tamperUserId: PEOPLE.provider });
    const wrongToken = signInitData({ userId: PEOPLE.visitor, authDate: T0.getTime() / 1000, token: "1:otro" });
    const expired = signInitData({ userId: PEOPLE.visitor, authDate: T0.getTime() / 1000 - 90_000 });
    const attempts = [await cases(entry, photo.id, null), await cases(entry, photo.id, PEOPLE.visitor, tma(forged)), await cases(entry, photo.id, PEOPLE.visitor, tma(wrongToken)),
      await cases(entry, photo.id, PEOPLE.visitor, tma(expired)), await cases(entry, photo.id, PEOPLE.noAccount), await cases(entry, photo.id, PEOPLE.oldNotice)];
    for (const responses of attempts) for (const response of responses) expect([401, 403]).toContain(response.status);
    for (const response of await cases(entry, photo.id, PEOPLE.oldNotice)) expect((await response.json()).code).toBe("consent_required");
    expect(changedTables(before, await snapshotAll(owner)).filter((table) => table !== "processed_updates")).toEqual([]);
  });

  it("con otra cuenta responde 403 y no reserva, registra, lee ni quita", async () => {
    const entry = await addTo(published);
    const { photo, pathname } = await fullUpload(entry);
    const before = await snapshotAll(owner);
    for (const user of [PEOPLE.provider, PEOPLE.admin, PEOPLE.pending]) for (const response of await cases(entry, photo.id, user)) expect(response.status).toBe(403);
    expect(changedTables(before, await snapshotAll(owner)).filter((table) => table !== "processed_updates")).toEqual([]);
    expect(storage.objects.has(pathname)).toBe(true);
  });
});

describe("criterios 21 y 21b: límite de reservas por hora", () => {
  const body = { fileName: "a", sizeBytes: 5, contentType: "image/png" };
  // Cada reserva se registra con una foto falsa borrada para no topar con el máximo de 5 por lugar.
  const reserveMany = async (entryId: string, times: number, user: number = PEOPLE.visitor) => {
    const statuses: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < times; i++) {
      last = await reserve(entryId, body, user);
      statuses.push(last.status);
      await owner.query("delete from app.travel_log_photo_uploads");
    }
    return { statuses, last: last! };
  };

  it("la reserva 31 en una hora responde 429 con Retry-After, otra cuenta no se afecta y una hora después se puede", async () => {
    const mine = await addTo(published);
    const theirs = await addTo(published, PEOPLE.provider);
    const { statuses, last } = await reserveMany(mine, 31);
    expect(statuses.slice(0, 30).every((status) => status === 201)).toBe(true);
    expect(last.status).toBe(429);
    expect(Number(last.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await reserve(theirs, body, PEOPLE.provider)).status).toBe(201);
    clock = new Date(T0.getTime() + 3600_000);
    expect((await reserve(mine, body)).status).toBe(201);
  });

  it("los contadores de fichas y de bitácora son independientes", async () => {
    const entry = await addTo(published);
    const account = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.visitor])).rows[0].id;
    const windowStart = new Date(Math.floor(T0.getTime() / 3600_000) * 3600_000);
    await owner.query("insert into app.rate_limit_counters (account_id, action, window_start, count) values ($1, 'photo_upload', $2, 30)", [account, windowStart]);
    expect((await reserve(entry, body)).status).toBe(201);
    await owner.query("delete from app.rate_limit_counters");
    const { statuses } = await reserveMany(entry, 30);
    expect(statuses.every((status) => status === 201)).toBe(true);
    const counters = (await owner.query("select action, count from app.rate_limit_counters order by action")).rows;
    expect(counters).toEqual([{ action: "travel_log_photo_upload", count: 30 }]);
  });
});

describe("criterio 25: registros técnicos y rutas", () => {
  it("las operaciones de fotos no escriben nombres de archivo, rutas, firmas ni ID de Telegram en los registros", async () => {
    const lines: string[] = [];
    for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(" ")));
    const entry = await addTo(published);
    const ticket = await (await reserve(entry, { fileName: "secreto-personal.png", sizeBytes: png.length, contentType: "image/png" })).json();
    const pathname = (await pathOf(ticket.uploadId))!;
    storage.put(pathname, png, "image/png");
    const photo = await (await save(entry, ticket.uploadId)).json();
    await read(entry, photo.id);
    await reserve(entry, { fileName: "otro-secreto.gif", sizeBytes: 1, contentType: "image/gif" });
    await drop(entry, photo.id, "");
    await drop(entry, photo.id);
    const text = lines.join("\n");
    for (const forbidden of ["secreto-personal", "otro-secreto", "travel-log/", String(PEOPLE.visitor), "uploadUrl", "test-storage"]) expect(text).not.toContain(forbidden);
    for (const path of storage.calls.map((call) => call.pathname)) {
      expect(path).toMatch(/^travel-log\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg)$/);
    }
  });
});

describe("criterio 26: contrato de las 5 operaciones", () => {
  it("las respuestas de éxito y de error cumplen el esquema de api/openapi.yaml", async () => {
    const entry = await addTo(published);
    const ticketResponse = await reserve(entry);
    const ticket = await ticketResponse.json();
    expect(validateSchema("TravelLogPhotoUploadTicket", ticket)).toEqual([]);
    storage.put((await pathOf(ticket.uploadId))!, png, "image/png");
    const photo = await (await save(entry, ticket.uploadId)).json();
    expect(validateSchema("TravelLogPhoto", photo)).toEqual([]);
    expect(validateSchema("TravelLogEntry", await (await detail(entry)).json())).toEqual([]);
    const errors = [await reserve(entry, { sizeBytes: 0 }), await reserve(entry, undefined, PEOPLE.provider), await save(entry, "no-uuid"),
      await read(entry, photo.id, null), await drop(entry, photo.id, ""), await drop(entry, "00000000-0000-4000-8000-000000000000")];
    for (const response of errors) {
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(validateSchema("Problem", await response.json())).toEqual([]);
    }
    const image = await read(entry, photo.id);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(createHash("sha256").update(Buffer.from(await image.arrayBuffer())).digest("hex")).toBe(createHash("sha256").update(png).digest("hex"));
  });
});
