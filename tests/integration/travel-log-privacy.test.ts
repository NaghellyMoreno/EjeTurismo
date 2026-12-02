import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Pool } from "pg";
import { parse } from "yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAccount } from "../factories/accounts";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { PROTECTED_OPERATIONS, UNKNOWN_ID } from "../helpers/protected-operations";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import {
  addTravelLogEntryHandler, createTravelLogPhotoUploadHandler, getMyTravelLogHandler, getTravelLogEntryHandler, getTravelLogPhotoHandler,
  registerTravelLogPhotoHandler, removeTravelLogEntryHandler, removeTravelLogPhotoHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { memoryStorage } from "@/server/storage";

// F051 (contrato, criterios 1 a 7, 13 y 14): la bitácora y las fotos de una cuenta (V1) no las ve, agrega, cambia ni quita nadie más.
const db = appDb();
const storage = memoryStorage();
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const T0 = new Date("2026-12-01T15:00:00.000Z");
const base = "https://example.test/api/v1/me/travel-log";
const V2 = 900051002;
const deps: Deps = { db: () => db, config: () => testConfig({ APP_BASE_URL: "https://eje-turismo.test" }), storage: () => storage, now: () => T0 };
const context = (entryId: string, photoId?: string) => ({ params: Promise.resolve({ entryId, photoId }) });
const V1 = PEOPLE.visitor;

let owner: Pool;
let listingId: string;
let otherListingId: string;
let ids: { entry: string; photo: string; reservation: string; reservationPath: string; entryV2: string };

function req(method: string, path: string, user: number | null, body?: unknown) {
  return new Request(base + path, {
    method,
    headers: { ...(user === null ? {} : tma(signInitData({ userId: user, authDate: T0.getTime() / 1000 }))), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const ops = {
  getMyTravelLog: (u: number | null) => getMyTravelLogHandler(deps)(req("GET", "", u)),
  addTravelLogEntry: (u: number | null) => addTravelLogEntryHandler(deps)(req("POST", "/entries", u, { listingId: otherListingId })),
  getTravelLogEntry: (u: number | null, e: string) => getTravelLogEntryHandler(deps)(req("GET", "", u), context(e)),
  removeTravelLogEntry: (u: number | null, e: string) => removeTravelLogEntryHandler(deps)(req("DELETE", "?confirmed=true", u), context(e)),
  createTravelLogPhotoUpload: (u: number | null, e: string) =>
    createTravelLogPhotoUploadHandler(deps)(req("POST", "", u, { fileName: "foto.png", sizeBytes: png.length, contentType: "image/png" }), context(e)),
  registerTravelLogPhoto: (u: number | null, e: string, uploadId: string) => registerTravelLogPhotoHandler(deps)(req("POST", "", u, { uploadId }), context(e)),
  getTravelLogPhoto: (u: number | null, e: string, p: string) => getTravelLogPhotoHandler(deps)(req("GET", "", u), context(e, p)),
  removeTravelLogPhoto: (u: number | null, e: string, p: string) => removeTravelLogPhotoHandler(deps)(req("DELETE", "?confirmed=true", u), context(e, p)),
};
const OPERATION_NAMES = Object.keys(ops);

// Las 7 operaciones con la entrada indicada y los identificadores de la foto y la reserva de V1 (sin `addTravelLogEntry`, que no lleva entrada).
const runSeven = (u: number | null, entry: string) => Promise.all([
  ops.getMyTravelLog(u), ops.getTravelLogEntry(u, entry), ops.removeTravelLogEntry(u, entry),
  ops.createTravelLogPhotoUpload(u, entry), ops.registerTravelLogPhoto(u, entry, ids.reservation),
  ops.getTravelLogPhoto(u, entry, ids.photo), ops.removeTravelLogPhoto(u, entry, ids.photo),
]);
// Las 8 operaciones, en el orden de `OPERATION_NAMES`.
const runAll = async (u: number | null, entry: string) => {
  const [list, ...rest] = await runSeven(u, entry);
  return [list, await ops.addTravelLogEntry(u), ...rest];
};

const stamp = async () => ({ tables: await snapshotAll(owner), files: [...storage.objects.keys()].sort() });
const sameStamp = (before: Awaited<ReturnType<typeof stamp>>, after: Awaited<ReturnType<typeof stamp>>) => {
  expect(changedTables(before.tables, after.tables).filter((table) => table !== "processed_updates")).toEqual([]);
  expect(after.files).toEqual(before.files);
};
const codeOf = async (response: Response) => ((await response.clone().json()) as { code?: string }).code;
const accountOf = async (user: number) => (await owner.query("select id from app.accounts where telegram_user_id = $1", [user])).rows[0].id as string;

async function v1StillReads() {
  const list = await (await ops.getMyTravelLog(V1)).json();
  expect(list.items.map((item: { id: string }) => item.id)).toContain(ids.entry);
  const detail = await ops.getTravelLogEntry(V1, ids.entry);
  expect(detail.status).toBe(200);
  expect((await detail.json()).photos.map((photo: { id: string }) => photo.id)).toEqual([ids.photo]);
  expect((await ops.getTravelLogPhoto(V1, ids.entry, ids.photo)).status).toBe(200);
}

beforeAll(() => { owner = ownerPool(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  const world = await seedMapWorld(owner);
  listingId = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  otherListingId = (await addPlace(owner, world, { name: "Cascada ficticia", kind: "attraction" })).listingId;
  const v2Listing = (await addPlace(owner, world, { name: "Laguna ficticia de V2", kind: "attraction" })).listingId;
  await createAccount(owner, V2, "Visitante Dos Ficticio");
  const entry = (await (await addTravelLogEntryHandler(deps)(req("POST", "/entries", V1, { listingId }))).json()).id as string;
  const entryV2 = (await (await addTravelLogEntryHandler(deps)(req("POST", "/entries", V2, { listingId: v2Listing }))).json()).id as string;
  // Foto registrada de V1.
  const ticket = await (await ops.createTravelLogPhotoUpload(V1, entry)).json();
  const pathOf = async (uploadId: string) => (await owner.query("select pathname from app.travel_log_photo_uploads where id = $1", [uploadId])).rows[0].pathname as string;
  storage.put(await pathOf(ticket.uploadId), png, "image/png");
  const photo = (await (await ops.registerTravelLogPhoto(V1, entry, ticket.uploadId)).json()).id as string;
  // Reserva vigente de V1, todavía sin registrar.
  const reserved = await (await ops.createTravelLogPhotoUpload(V1, entry)).json();
  const reservationPath = await pathOf(reserved.uploadId);
  storage.put(reservationPath, png, "image/png");
  ids = { entry, photo, reservation: reserved.uploadId, reservationPath, entryV2 };
});
afterAll(async () => { await owner.end(); await db.destroy(); });

describe("criterio 1: control con V1", () => {
  it("V1 lee su lista, su lugar con la foto y los mismos bytes", async () => {
    const list = await ops.getMyTravelLog(V1);
    expect(list.status).toBe(200);
    const body = await list.json();
    expect(body.items).toEqual([expect.objectContaining({ id: ids.entry, photoCount: 1 })]);
    const detail = await ops.getTravelLogEntry(V1, ids.entry);
    expect(detail.status).toBe(200);
    expect((await detail.json()).photos).toEqual([expect.objectContaining({ id: ids.photo })]);
    const file = await ops.getTravelLogPhoto(V1, ids.entry, ids.photo);
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(png);
  });
});

describe("criterios 2 y 3: V2 no lee nada de V1", () => {
  it("responde 403 con la entrada de V1, 404 con la foto de V1 en su entrada, y su lista no trae nada de V1", async () => {
    expect((await ops.getTravelLogEntry(V2, ids.entry)).status).toBe(403);
    expect((await ops.getTravelLogPhoto(V2, ids.entry, ids.photo)).status).toBe(403);
    expect((await ops.getTravelLogPhoto(V2, ids.entryV2, ids.photo)).status).toBe(404);
    const list = await ops.getMyTravelLog(V2);
    expect(list.status).toBe(200);
    const text = JSON.stringify(await list.json());
    expect(text).not.toContain(ids.entry);
    expect(text).not.toContain(listingId);
    expect(text).not.toContain("Mirador ficticio");
    expect(text).toContain(ids.entryV2);
  });

  it("el 403 con la entrada de V1 es igual al de una entrada inexistente y al de un identificador mal formado, sin datos de V1", async () => {
    const shapes = async (response: Response) => ({ status: response.status, type: response.headers.get("content-type"), body: await response.text() });
    const real = await shapes(await ops.getTravelLogEntry(V2, ids.entry));
    expect(real.status).toBe(403);
    expect(await shapes(await ops.getTravelLogEntry(V2, UNKNOWN_ID))).toEqual(real);
    expect(await shapes(await ops.getTravelLogEntry(V2, "no-es-un-uuid"))).toEqual(real);
    const photoReal = await shapes(await ops.getTravelLogPhoto(V2, ids.entry, ids.photo));
    expect(await shapes(await ops.getTravelLogPhoto(V2, UNKNOWN_ID, ids.photo))).toEqual(photoReal);
    const every = [real, photoReal, await shapes(await ops.removeTravelLogEntry(V2, ids.entry)), await shapes(await ops.createTravelLogPhotoUpload(V2, ids.entry))];
    for (const item of every) {
      expect(item.body).not.toContain(String(V1));
      expect(item.body).not.toMatch(/travel-log\/|foto\.png|blob\.vercel|\.png/i);
      expect(item.body).not.toContain(ids.photo);
    }
    // Ninguna respuesta correcta de la API (V1) lleva la ruta del almacén ni una dirección de Blob.
    const detail = await (await ops.getTravelLogEntry(V1, ids.entry)).text();
    const list = await (await ops.getMyTravelLog(V1)).text();
    for (const text of [detail, list]) expect(text).not.toMatch(/travel-log\/[0-9a-f-]{36}\/|blob\.vercel|X-Amz|token=/i);
  });
});

describe("criterios 4 y 5: V2 no agrega, quita ni sube en la bitácora de V1", () => {
  it("quitar el lugar, quitar la foto, reservar y registrar con la reserva de V1 responden 403 sin cambios", async () => {
    const before = await stamp();
    expect((await ops.removeTravelLogEntry(V2, ids.entry)).status).toBe(403);
    expect((await ops.removeTravelLogPhoto(V2, ids.entry, ids.photo)).status).toBe(403);
    expect((await ops.createTravelLogPhotoUpload(V2, ids.entry)).status).toBe(403);
    expect((await ops.registerTravelLogPhoto(V2, ids.entry, ids.reservation)).status).toBe(403);
    sameStamp(before, await stamp());
    await v1StillReads();
  });

  it("con su propia entrada, la reserva de V1 responde 404 upload_not_found y V1 la registra después con 201", async () => {
    const before = await stamp();
    const response = await ops.registerTravelLogPhoto(V2, ids.entryV2, ids.reservation);
    expect(response.status).toBe(404);
    expect(await codeOf(response)).toBe("upload_not_found");
    sameStamp(before, await stamp());
    const row = (await owner.query("select entry_id, registered_at from app.travel_log_photo_uploads where id = $1", [ids.reservation])).rows[0];
    expect(row).toEqual({ entry_id: ids.entry, registered_at: null });
    expect((await owner.query("select 1 from app.travel_log_photos where entry_id = $1", [ids.entryV2])).rowCount).toBe(0);
    const mine = await ops.registerTravelLogPhoto(V1, ids.entry, ids.reservation);
    expect(mine.status).toBe(201);
    expect((await owner.query("select 1 from app.travel_log_photos where entry_id = $1", [ids.entry])).rowCount).toBe(2);
  });
});

describe("criterio 6: roles ajenos", () => {
  const roles = ["provider", "admin", "pending", "revokedProvider", "revokedAdmin"] as const;
  it.each(roles)("con %s las 7 operaciones sobre V1 responden 403 y no cambia nada", async (role) => {
    const before = await stamp();
    const responses = await runSeven(PEOPLE[role], ids.entry);
    // La primera es `getMyTravelLog`: no lleva entrada, devuelve la lista de quien llama (200) y nunca el lugar de V1.
    expect(responses[0].status).toBe(200);
    expect(JSON.stringify(await responses[0].json())).not.toContain(ids.entry);
    expect(responses.slice(1).map((response) => response.status)).toEqual(Array(6).fill(403));
    expect(await Promise.all(responses.slice(1).map(codeOf))).toEqual(Array(6).fill("forbidden"));
    sameStamp(before, await stamp());
    await v1StillReads();
  });

  it.each(roles)("con %s, agregar un lugar solo escribe en su propia bitácora", async (role) => {
    const response = await ops.addTravelLogEntry(PEOPLE[role]);
    expect(response.status).toBe(201);
    const rows = (await owner.query("select account_id from app.travel_log_entries where listing_id = $1", [otherListingId])).rows;
    expect(rows).toEqual([{ account_id: await accountOf(PEOPLE[role]) }]);
    expect((await owner.query("select count(*)::int as n from app.travel_log_entries where account_id = $1", [await accountOf(V1)])).rows[0].n).toBe(1);
    await v1StillReads();
  });
});

describe("criterio 7: el contrato no mezcla la bitácora con administración ni prestador", () => {
  type Node = Record<string, unknown>;
  const spec = parse(readFileSync(resolve(process.cwd(), "api/openapi.yaml"), "utf8")) as { paths: Record<string, Record<string, Node>>; components: { schemas: Record<string, Node> } };
  const refsOf = (node: unknown, seen = new Set<string>()): Set<string> => {
    if (Array.isArray(node)) node.forEach((item) => refsOf(item, seen));
    else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (key === "$ref" && typeof value === "string") {
          const name = value.split("/").pop()!;
          if (!seen.has(name)) { seen.add(name); refsOf(spec.components.schemas[name], seen); }
        } else refsOf(value, seen);
      }
    }
    return seen;
  };

  it("ningún esquema de respuesta de las operaciones de administrador o prestador referencia los TravelLog*", () => {
    const checked: string[] = [];
    for (const methods of Object.values(spec.paths)) {
      for (const operation of Object.values(methods)) {
        const roles = (operation as { "x-roles"?: string[] })["x-roles"] ?? [];
        if (!roles.some((role) => role === "admin" || role === "provider")) continue;
        const id = (operation as { operationId: string }).operationId;
        checked.push(id);
        expect([...refsOf((operation as { responses?: unknown }).responses)].filter((name) => name.startsWith("TravelLog")), id).toEqual([]);
      }
    }
    console.log("operationId revisados (criterio 7):", checked.join(", "));
    for (const id of ["listPendingReviews", "approveListingVersion", "rejectListingVersion", "listManagedListings", "getManagedListing", "listInformationRequests", "listProviderRegistrations", "listRoleGrants"].filter((name) => checked.includes(name) === false)) {
      // `getReview`, `getInformationRequest`... se llaman distinto en el contrato: constancia para el informe.
      console.log("operationId del contrato de F051 que no existe con ese nombre:", id);
    }
    expect(checked.length).toBeGreaterThan(20);
  });

  it("las 8 operaciones de la bitácora aparecen en la tabla de operaciones solo con el rol consented", () => {
    const names = ["getMyTravelLog", "addTravelLogEntry", "getTravelLogEntry", "removeTravelLogEntry", "createTravelLogPhotoUpload", "registerTravelLogPhoto", "getTravelLogPhoto", "removeTravelLogPhoto"];
    for (const name of names) {
      const found = PROTECTED_OPERATIONS.filter((operation) => operation.operationId === name);
      expect(found.map((operation) => operation.role), name).toEqual(["consented"]);
    }
  });
});

describe("criterio 13: sin sesión", () => {
  it("las 8 operaciones con identificadores reales de V1 responden 401 sin cambios y V1 sigue leyendo", async () => {
    const before = await stamp();
    const responses = await runAll(null, ids.entry);
    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(401));
    expect(OPERATION_NAMES).toHaveLength(8);
    for (const response of responses) expect(await response.text()).not.toMatch(/image\/png|travel-log\/|Mirador/);
    sameStamp(before, await stamp());
    await v1StillReads();
  });
});

describe("criterio 14: aviso anterior", () => {
  it("con oldNotice las 8 operaciones responden 403 consent_required sin cambios, con datos de V1 y con una entrada propia", async () => {
    const before = await stamp();
    const real = await runAll(PEOPLE.oldNotice, ids.entry);
    expect(real.map((response) => response.status)).toEqual(Array(8).fill(403));
    expect(await Promise.all(real.map(codeOf))).toEqual(Array(8).fill("consent_required"));
    const own = (await owner.query("insert into app.travel_log_entries (account_id, listing_id) values ($1, $2) returning id", [await accountOf(PEOPLE.oldNotice), listingId])).rows[0].id as string;
    const withOwn = await stamp();
    const responses = await runAll(PEOPLE.oldNotice, own);
    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(403));
    expect(await Promise.all(responses.map(codeOf))).toEqual(Array(8).fill("consent_required"));
    sameStamp(withOwn, await stamp());
    expect(changedTables(before.tables, withOwn.tables)).toContain("travel_log_entries");
    await v1StillReads();
  });
});
