import { sql } from "kysely";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addTravelLogEntryHandler, getMyTravelLogHandler, getTravelLogEntryHandler, removeTravelLogEntryHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { runMaintenanceJob } from "@/server/jobs";
import { memoryStorage } from "@/server/storage";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { addPlace, addVersion, addMunicipality, PEOPLE, seedMapWorld, type MapWorld } from "../helpers/map";
import { snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F049: agregar, consultar y quitar lugares de la bitácora (contratos/F049.md, criterios 3 a 6, 9, 11, 13 y 15 a 16).
const db = appDb();
const storage = memoryStorage();
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
let clock = new Date("2026-11-30T03:59:00.000Z");
const base = "https://example.test/api/v1/me/travel-log";
let owner: Pool;
let world: MapWorld;
let published: string;

const deps: Deps = { db: () => db, config: () => testConfig(), storage: () => storage, now: () => clock };
const context = (entryId: string) => ({ params: Promise.resolve({ entryId }) });
const headers = (user: number | null, authDate = clock.getTime() / 1000) =>
  user === null ? {} : tma(signInitData({ userId: user, authDate }));
function request(method: string, path = "", user: number | null = PEOPLE.visitor, body?: unknown, extra: Record<string, string> = {}) {
  return new Request(base + path, {
    method,
    headers: { ...headers(user), ...extra, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const add = (body: unknown = { listingId: published }, user: number = PEOPLE.visitor) =>
  addTravelLogEntryHandler(deps)(request("POST", "/entries", user, body));
const list = (query = "", user: number = PEOPLE.visitor) => getMyTravelLogHandler(deps)(request("GET", query, user));
const detail = (id: string, user: number = PEOPLE.visitor) => getTravelLogEntryHandler(deps)(request("GET", `/entries/${id}`, user), context(id));
const remove = (id: string, query = "?confirmed=true", user: number = PEOPLE.visitor) =>
  removeTravelLogEntryHandler(deps)(request("DELETE", `/entries/${id}${query}`, user), context(id));
const entries = async () => (await owner.query("select account_id, listing_id from app.travel_log_entries")).rows;

beforeAll(() => { owner = ownerPool(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  clock = new Date("2026-11-30T03:59:00.000Z");
  world = await seedMapWorld(owner);
  published = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
});
afterAll(async () => { await owner.end(); await db.destroy(); });

describe("criterio 3: la fecha es el día de Bogotá", () => {
  it("(a) 03:59 UTC guarda 2026-11-29 y (b) 05:00 UTC guarda 2026-11-30", async () => {
    const early = await add();
    expect(early.status).toBe(201);
    expect((await early.json()).markedOn).toBe("2026-11-29");
    clock = new Date("2026-11-30T05:00:00.000Z");
    const other = (await addPlace(owner, world, { name: "Otro lugar ficticio", kind: "attraction" })).listingId;
    const later = await add({ listingId: other });
    expect((await later.json()).markedOn).toBe("2026-11-30");
  });

  it("rechaza con 422 una fecha enviada por la persona", async () => {
    const before = await snapshotAll(owner);
    const response = await add({ listingId: published, markedOn: "2020-01-01" });
    expect(response.status).toBe(422);
    expect(await snapshotAll(owner)).toEqual(before);
  });
});

describe("criterio 4: duplicado", () => {
  it("la misma cuenta recibe 409 y otra cuenta sí puede agregar la ficha", async () => {
    expect((await add()).status).toBe(201);
    const again = await add();
    expect([again.status, (await again.json()).code]).toEqual([409, "duplicate"]);
    expect(await entries()).toHaveLength(1);
    expect((await add(undefined, PEOPLE.provider)).status).toBe(201);
    expect(await entries()).toHaveLength(2);
  });
});

describe("criterio 5: solo fichas publicadas", () => {
  it("rechaza con 422 y field listingId sin escribir nada", async () => {
    const draft = (await addPlace(owner, world, { name: "Borrador ficticio", status: "draft" })).listingId;
    const pending = (await addPlace(owner, world, { name: "Pendiente ficticia", status: "pending" })).listingId;
    const rejected = (await addPlace(owner, world, { name: "Rechazada ficticia", status: "rejected" })).listingId;
    const cases: [unknown, string | undefined][] = [
      [{ listingId: draft }, "not_published"], [{ listingId: pending }, "not_published"], [{ listingId: rejected }, "not_published"],
      [{ listingId: "5f0c1a10-0000-4000-8000-0000000000ff" }, "not_found"],
      [{ listingId: "no-es-uuid" }, undefined], [{}, undefined], [{ listingId: published, extra: 1 }, undefined],
    ];
    const before = await snapshotAll(owner);
    for (const [body, code] of cases) {
      const response = await add(body);
      expect(response.status, JSON.stringify(body)).toBe(422);
      const problem = await response.json();
      expect(problem.errors[0].field).toBe("listingId");
      if (code) expect(problem.errors[0].code).toBe(code);
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("una ficha publicada de un prestador revocado sí se puede agregar", async () => {
    const place = (await addPlace(owner, world, { name: "Negocio de revocado", providerId: world.revokedProviderId })).listingId;
    expect((await add({ listingId: place })).status).toBe(201);
  });
});

describe("criterio 6: la base protege la entrada", () => {
  const draftListing = () => addPlace(owner, world, { name: "Borrador base", status: "draft" });

  it("el disparador rechaza una ficha sin versión publicada aunque se salte el servicio", async () => {
    const { listingId } = await draftListing();
    const account = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.visitor])).rows[0].id;
    await expect(sql`insert into app.travel_log_entries (account_id, listing_id) values (${account}, ${listingId})`.execute(db)).rejects.toThrow();
    expect(await entries()).toHaveLength(0);
  });

  it("con eje_app falla escribir marked_on y actualizar account_id o listing_id", async () => {
    const account = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.visitor])).rows[0].id;
    await expect(sql`insert into app.travel_log_entries (account_id, listing_id, marked_on) values (${account}, ${published}, '2020-01-01')`.execute(db)).rejects.toThrow();
    expect((await add()).status).toBe(201);
    const other = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.provider])).rows[0].id;
    await expect(sql`update app.travel_log_entries set account_id = ${other}`.execute(db)).rejects.toThrow(/permission denied/);
    await expect(sql`update app.travel_log_entries set listing_id = ${published}`.execute(db)).rejects.toThrow(/permission denied/);
  });
});

describe("criterio 9: consultar", () => {
  it("devuelve solo los lugares propios, el más reciente primero, con la forma pedida", async () => {
    const ids: string[] = [];
    for (const [index, name] of ["Uno", "Dos", "Tres"].entries()) {
      const place = (await addPlace(owner, world, { name: `Lugar ${name}`, kind: "attraction" })).listingId;
      clock = new Date(`2026-12-0${index + 1}T15:00:00.000Z`);
      ids.push((await (await add({ listingId: place })).json()).id);
    }
    await add({ listingId: published }, PEOPLE.admin);
    await add({ listingId: published }, PEOPLE.provider);
    const body = await (await list()).json();
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([...ids].reverse());
    expect(body.total).toBe(3);
    expect(body.items[0]).toEqual({
      id: ids[2], markedOn: "2026-12-03", photoCount: 0,
      place: { id: expect.any(String), kind: "attraction", name: "Lugar Tres", municipality: { id: world.municipalityId, name: expect.any(String) } },
    });
  });

  it("desempata por id cuando el momento es igual", async () => {
    const places = [];
    for (const name of ["A", "B", "C"]) places.push((await addPlace(owner, world, { name: `Empate ${name}`, kind: "attraction" })).listingId);
    const added = [];
    for (const listingId of places) added.push((await (await add({ listingId })).json()).id as string);
    const body = await (await list()).json();
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([...added].sort().reverse());
  });

  it("valida page y pageSize (máximo 50)", async () => {
    for (const query of ["?page=0", "?page=x", "?pageSize=0", "?pageSize=51", "?pageSize=-1"]) {
      expect((await list(query)).status, query).toBe(422);
    }
    expect((await list("?pageSize=50")).status).toBe(200);
  });

  it("el prestador y el administrador agregan y ven solo la suya", async () => {
    for (const user of [PEOPLE.provider, PEOPLE.admin]) {
      expect((await add(undefined, user)).status).toBe(201);
      expect((await (await list("", user)).json()).total).toBe(1);
    }
    expect((await (await list()).json()).total).toBe(0);
  });
});

describe("criterio 11: se muestra lo publicado", () => {
  it("con un cambio pendiente ve el nombre y el municipio publicados, y tras aprobarlo los nuevos", async () => {
    const created = await (await add()).json();
    const newMunicipality = await addMunicipality(owner, "Municipio Nuevo Ficticio");
    await addVersion(owner, world, { listingId: published, number: 2, status: "pending", name: "Nombre pendiente", municipalityId: newMunicipality, kind: "attraction" });
    for (const body of [(await (await list()).json()).items[0], await (await detail(created.id)).json()]) {
      expect(body.place.name).toBe("Mirador ficticio");
      expect(body.place.municipality.id).toBe(world.municipalityId);
    }
    await owner.query("update app.listing_versions set status = 'superseded' where listing_id = $1 and version_number = 1", [published]);
    await owner.query("update app.listing_versions set status = 'published', decided_by = $2, decided_at = now() where listing_id = $1 and version_number = 2", [published, world.adminId]);
    for (const body of [(await (await list()).json()).items[0], await (await detail(created.id)).json()]) {
      expect(body.place.name).toBe("Nombre pendiente");
      expect(body.place.municipality).toEqual({ id: newMunicipality, name: "Municipio Nuevo Ficticio" });
    }
  });
});

describe("criterio 13: quitar con confirmación", () => {
  async function entryWithPhotos(count: number) {
    const created = await (await add()).json();
    const paths: string[] = [];
    for (let index = 0; index < count; index++) {
      const { uploadId, pathname } = await seedPhoto(created.id, index);
      paths.push(pathname);
      expect(uploadId).toBeDefined();
    }
    return { id: created.id as string, paths };
  }

  // Inserta la foto con el rol propietario: la subida y su registro son de F050.
  async function seedPhoto(entryId: string, index: number) {
    const pathname = `travel-log/prueba/${entryId}-${index}.png`;
    storage.put(pathname, png, "image/png");
    const upload = (await owner.query(
      `insert into app.travel_log_photo_uploads (entry_id, pathname, content_type, declared_size, expires_at, registered_at)
       values ($1, $2, 'image/png', $3, now() + interval '1 hour', now()) returning id`, [entryId, pathname, png.length])).rows[0];
    await owner.query(
      `insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, $5)`,
      [upload.id, entryId, pathname, png.length, index + 1]);
    return { uploadId: upload.id as string, pathname };
  }

  it("(a) a (c) sin confirmación válida responde 422 y no cambia nada", async () => {
    const { id } = await entryWithPhotos(2);
    for (const query of ["", "?confirmed=false", "?confirmed=true&confirmed=true"]) {
      const before = await snapshotAll(owner);
      expect((await remove(id, query)).status, query).toBe(422);
      expect(await snapshotAll(owner)).toEqual(before);
    }
  });

  it("(d) borra la entrada, sus fotos y sus archivos, sin tocar otros lugares ni cuentas; (e) repetir responde 403", async () => {
    const mine = await entryWithPhotos(2);
    const other = (await addPlace(owner, world, { name: "Otro lugar", kind: "attraction" })).listingId;
    const kept = await (await add({ listingId: other })).json();
    const foreign = await (await add(undefined, PEOPLE.provider)).json();
    expect((await remove(mine.id)).status).toBe(204);
    expect((await owner.query("select id from app.travel_log_entries where id = $1", [mine.id])).rowCount).toBe(0);
    for (const table of ["travel_log_photos", "travel_log_photo_uploads"]) {
      expect((await owner.query(`select 1 from app.${table} where entry_id = $1`, [mine.id])).rowCount, table).toBe(0);
    }
    for (const path of mine.paths) expect(storage.objects.has(path)).toBe(false);
    expect((await owner.query("select id from app.travel_log_entries where id = any($1)", [[kept.id, foreign.id]])).rowCount).toBe(2);
    expect((await remove(mine.id)).status).toBe(403);
  });

  it("si el almacén falla, responde 204 igual, la ruta queda en la cola y el mantenimiento la reintenta", async () => {
    const { id, paths } = await entryWithPhotos(2);
    const failing = Object.create(storage) as typeof storage;
    failing.delete = async () => { throw new Error("almacén caído"); };
    const response = await removeTravelLogEntryHandler({ ...deps, storage: () => failing })(request("DELETE", `/entries/${id}?confirmed=true`), context(id));
    expect(response.status).toBe(204);
    const queued = (await owner.query("select pathname from app.travel_log_deletions order by pathname")).rows.map((row) => row.pathname);
    expect(queued).toEqual([...paths].sort());
    await runMaintenanceJob(db, new Date(clock.getTime() + 2 * 3_600_000), storage);
    for (const path of paths) expect(storage.objects.has(path)).toBe(false);
  });
});

describe("criterios 15 y 16: aviso y acceso", () => {
  const calls = (id: string) => [
    ["addTravelLogEntry", (user: number | null, authDate?: number) => addTravelLogEntryHandler(deps)(new Request(`${base}/entries`, { method: "POST", headers: { ...headers(user, authDate), "Content-Type": "application/json" }, body: JSON.stringify({ listingId: published }) }))],
    ["getMyTravelLog", (user: number | null, authDate?: number) => getMyTravelLogHandler(deps)(new Request(base, { headers: headers(user, authDate) }))],
    ["getTravelLogEntry", (user: number | null, authDate?: number) => getTravelLogEntryHandler(deps)(new Request(`${base}/entries/${id}`, { headers: headers(user, authDate) }), context(id))],
    ["removeTravelLogEntry", (user: number | null, authDate?: number) => removeTravelLogEntryHandler(deps)(new Request(`${base}/entries/${id}?confirmed=true`, { method: "DELETE", headers: headers(user, authDate) }), context(id))],
  ] as const;

  it("sin cabecera, con firma alterada o vencido responde 401; sin cuenta, 403 consent_required", async () => {
    const created = await (await add()).json();
    const tampered = tma(signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.admin, authDate: clock.getTime() / 1000 }));
    for (const [name, call] of calls(created.id)) {
      expect((await call(null)).status, `${name} sin cabecera`).toBe(401);
      expect((await call(PEOPLE.visitor, clock.getTime() / 1000 - 30 * 86400)).status, `${name} vencido`).toBe(401);
      expect((await call(PEOPLE.noAccount)).status, `${name} sin cuenta`).toBe(403);
      expect((await call(PEOPLE.noAccount).then((r) => r.json())).code).toBe("consent_required");
    }
    const response = await getMyTravelLogHandler(deps)(new Request(base, { headers: tampered }));
    expect(response.status).toBe(401);
  });

  it("con el aviso anterior las operaciones responden 403 consent_required sin escribir nada", async () => {
    const created = await (await add()).json();
    const before = await snapshotAll(owner);
    for (const [name, call] of calls(created.id)) {
      const response = await call(PEOPLE.oldNotice);
      expect([name, response.status, (await response.json()).code]).toEqual([name, 403, "consent_required"]);
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("el entryId de otra cuenta o inexistente responde 403 igual y la entrada no cambia", async () => {
    const created = await (await add()).json();
    const before = await snapshotAll(owner);
    for (const user of [PEOPLE.provider, PEOPLE.admin, PEOPLE.pending, PEOPLE.revokedProvider, PEOPLE.revokedAdmin]) {
      for (const id of [created.id, "5f0c1a10-0000-4000-8000-0000000000ff", "no-uuid"]) {
        expect((await detail(id, user)).status, `${user} detalle ${id}`).toBe(403);
        expect((await remove(id, "?confirmed=true", user)).status, `${user} quitar ${id}`).toBe(403);
      }
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("ninguna respuesta lleva el ID de Telegram ni datos del prestador (criterio 23)", async () => {
    const created = await (await add()).json();
    const bodies = [JSON.stringify(created), await (await list()).text(), await (await detail(created.id)).text()].join("\n");
    for (const secret of [String(PEOPLE.visitor), String(PEOPLE.provider), "9000470030", "Visitante Ficticio Mapa", "Administrador Ficticio Mapa", "telegram"]) {
      expect(bodies.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  });
});
