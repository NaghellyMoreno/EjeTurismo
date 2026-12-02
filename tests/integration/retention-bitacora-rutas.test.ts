/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import { spawnSync } from "node:child_process";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTravelRouteHandler, getTravelRouteHandler, listTravelRoutesHandler, runMaintenanceJobHandler, runRetentionJobHandler } from "@/server/http/handlers";
import { MemoryStorage } from "@/server/storage";
import { createAccount, createOldVersionAccount } from "../factories/accounts";
import { TEST_PRINCIPAL_ADMIN_ID } from "../helpers/config";
import { ownerPool } from "../helpers/db";
import { validateSchema } from "../helpers/openapi";
import { logCounts, seedPurgeWorld, storedLogFiles, type PurgeWorld } from "../helpers/purge-world";
import { cronDeps, cronRequest, setDeadline, todayInBogota } from "../helpers/retention";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import { PEOPLE, routeRows, SUPIA } from "../helpers/travel-routes";

// F054 (contrato F054, criterios 1 a 14): la eliminación del 31 de enero de 2027 borra las bitácoras y conserva las rutas sin las paradas de prestadores.
class FlakyStorage extends MemoryStorage {
  failures = 0;
  override async delete(pathname: string): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error("fallo ficticio del almacén");
    }
    await super.delete(pathname);
  }
}

const owner = ownerPool();
const storage = new FlakyStorage();
const deps = cronDeps(storage);
const retention = runRetentionJobHandler(deps);
const maintenance = runMaintenanceJobHandler(deps);
const BASE = "http://localhost/api/v1/travel-routes";
const NEW_ACCOUNT = 900054100;
let world: PurgeWorld;

const run = async () => {
  const response = await retention(cronRequest("retention"));
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};
const headers = (userId = NEW_ACCOUNT) => tma(signInitData({ userId }));
const detail = (id: string, init: RequestInit = { headers: headers() }) =>
  getTravelRouteHandler(deps)(new Request(`${BASE}/${id}`, init), { params: Promise.resolve({ travelRouteId: id }) });
const list = (init: RequestInit = { headers: headers() }) => listTravelRoutesHandler(deps)(new Request(BASE, init));
const rowsOf = async <T>(query: string): Promise<T[]> => (await owner.query(query)).rows;
const isPublishedAttraction = async (listingId: string) =>
  (await owner.query("select 1 from app.listings l join app.listing_versions v on v.listing_id = l.id where l.id = $1 and l.kind = 'attraction' and v.status = 'published'", [listingId])).rowCount === 1;

beforeEach(async () => {
  storage.failures = 0;
  world = await seedPurgeWorld(owner, deps.db(), storage);
  await setDeadline(owner, await todayInBogota(owner));
});
afterAll(async () => {
  await setDeadline(owner, "2027-01-31");
  await owner.query("update app.retention_settings set executed_at = null");
  await owner.end();
  await deps.destroy();
});

describe("criterio 14: el cron exige el secreto", () => {
  it("sin cabecera, con secreto erróneo y con la sesión de un administrador responde 401 sin tocar nada", async () => {
    const before = await snapshotAll(owner);
    const files = [...storage.objects.keys()].sort();
    const attempts = [
      new Request("http://localhost/api/v1/internal/cron/retention"),
      cronRequest("retention", "Bearer secreto-erroneo"),
      new Request("http://localhost/api/v1/internal/cron/retention", { headers: headers(PEOPLE.adminA) }),
    ];
    for (const attempt of attempts) expect((await retention(attempt)).status).toBe(401);
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(files);
    expect((await owner.query("select executed_at from app.retention_settings")).rows[0].executed_at).toBeNull();
    expect((await logCounts(owner)).entries).toBe(3);
  });
});

describe("criterios 1 a 3: ejecutar y borrar bitácoras y archivos", () => {
  it("1 y 2: el mundo previo, el conteo exacto por tabla y processed igual a la suma de deleted", async () => {
    expect(await logCounts(owner)).toEqual({ entries: 3, photos: 4, uploads: 5, queue: 0 });
    expect((await owner.query("select count(*)::int n from app.travel_log_photo_uploads where registered_at is null")).rows[0].n).toBe(1);
    expect(storedLogFiles(storage)).toEqual([...world.logPaths].sort());

    // El resultado de app.purge_personal_data() se lee en una transacción que se revierte, para después ejecutar la tarea real.
    const client = await owner.connect();
    let deleted: Record<string, number>;
    try {
      await client.query("begin");
      deleted = (await client.query("select app.purge_personal_data() as result")).rows[0].result.deleted;
      await client.query("rollback");
    } finally {
      client.release();
    }
    expect(deleted).toMatchObject({ travel_log_entries: 3, travel_log_photos: 4, travel_log_photo_uploads: 1 });
    const sum = Object.values(deleted).reduce((total, count) => total + Number(count), 0);

    const result = await run();
    expect(result.status).toBe(200);
    expect(result.body.skippedReason).toBeNull();
    expect(result.body.processed).toBe(sum);
  });

  it("3: después de ejecutar no queda bitácora, la cola está vacía y el almacén no tiene archivos de bitácora", async () => {
    expect((await run()).status).toBe(200);
    expect(await logCounts(owner)).toEqual({ entries: 0, photos: 0, uploads: 0, queue: 0 });
    expect(storedLogFiles(storage)).toEqual([]);
  });
});

describe("criterio 4: el almacén falla al borrar", () => {
  it("la base queda limpia, el archivo queda en la cola y el mantenimiento lo borra", async () => {
    storage.failures = 1;
    const result = await run();
    expect(result.status).toBe(200);
    const after = await logCounts(owner);
    expect(after).toMatchObject({ entries: 0, photos: 0, uploads: 0, queue: 1 });
    expect(storedLogFiles(storage)).toHaveLength(1);

    const maintenanceRun = await maintenance(cronRequest("maintenance"));
    expect(maintenanceRun.status).toBe(200);
    expect((await logCounts(owner)).queue).toBe(0);
    expect(storedLogFiles(storage)).toEqual([]);
  });
});

describe("criterio 5: lo que se conserva", () => {
  it("atractivos, municipios, listas cerradas, rutas y la foto de un atractivo siguen allí", async () => {
    const tables = ["municipalities", "categories", "establishment_types", "experience_types", "travel_routes"];
    const counts = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await owner.query(`select count(*)::int n from app.${t}`)).rows[0].n])));
    const before = await counts();
    const routesBefore = (await routeRows(owner)).map(({ id, name, description, municipality_id }) => ({ id, name, description, municipality_id }));
    expect(before.travel_routes).toBe(3);
    expect((await run()).status).toBe(200);
    expect(await counts()).toEqual(before);
    expect((await routeRows(owner)).map(({ id, name, description, municipality_id }) => ({ id, name, description, municipality_id }))).toEqual(routesBefore);
    expect((await owner.query("select count(*)::int n from app.listings where kind = 'attraction'")).rows[0].n).toBe(3);
    expect((await owner.query("select count(*)::int n from app.listings where kind <> 'attraction'")).rows[0].n).toBe(0);
    expect((await owner.query("select count(*)::int n from app.listing_photos where blob_pathname = $1", [world.attractionPhotoPath])).rows[0].n).toBe(1);
    expect(storage.objects.has(world.attractionPhotoPath)).toBe(true);
  });
});

describe("criterios 6 a 9: las rutas después de la eliminación", () => {
  beforeEach(async () => {
    expect((await run()).status).toBe(200);
    await createAccount(owner, NEW_ACCOUNT, "Persona Nueva Ficticia");
  });

  it("6: R1 conserva A1 y A2 en ese orden (la numeración 1 y 2 la da la API, criterio 7), con su municipio y sin responsable", async () => {
    const r1 = (await routeRows(owner)).find((r) => r.id === world.ids.r1)!;
    // Las posiciones guardadas pueden tener huecos (D-234); lo que se muestra se numera desde 1 (criterio 7).
    expect(r1.stops.map((s) => s.listing_id)).toEqual([world.ids.a1, world.ids.a2]);
    expect(r1.municipality_id).toBe(SUPIA.id);
    expect(r1.name).toBe("Ruta Uno");
    expect(r1.created_by_account_id).toBeNull();
  });

  it("7: getTravelRoute y listTravelRoutes de R1, con el esquema, solo atractivos publicados y los casos de acceso", async () => {
    const response = await detail(world.ids.r1);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(validateSchema("TravelRoute", body)).toEqual([]);
    expect(body.stops.map((s: any) => [s.number, s.place.id])).toEqual([[1, world.ids.a1], [2, world.ids.a2]]);
    for (const stop of body.stops) expect(await isPublishedAttraction(stop.place.id)).toBe(true);
    expect(JSON.stringify(body)).not.toContain(world.ids.p1);
    expect(JSON.stringify(body)).not.toContain(world.names.p1);

    const page = await (await list()).json();
    expect(validateSchema("TravelRouteSummaryPage", page)).toEqual([]);
    expect(page.items.find((i: any) => i.id === world.ids.r1).stopCount).toBe(2);

    expect((await detail(world.ids.r1, {})).status).toBe(401);
    expect((await list({})).status).toBe(401);
    await createOldVersionAccount(owner, PEOPLE.oldNotice);
    for (const response of [await detail(world.ids.r1, { headers: headers(PEOPLE.oldNotice) }), await list({ headers: headers(PEOPLE.oldNotice) })]) {
      expect(response.status).toBe(403);
      expect((await response.json()).code).toBe("consent_required");
    }
  });

  it("8: R2 se conserva con una sola parada, A3, y el visitante la ve", async () => {
    const response = await detail(world.ids.r2);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(validateSchema("TravelRoute", body)).toEqual([]);
    expect(body.stops.map((s: any) => [s.number, s.place.id])).toEqual([[1, world.ids.a3]]);
    expect(await isPublishedAttraction(world.ids.a3)).toBe(true);
    const page = await (await list()).json();
    expect(page.items.find((i: any) => i.id === world.ids.r2).stopCount).toBe(1);
  });

  it("9: R3 se conserva sin paradas y guardar una ruta con una sola parada sigue dando 422", async () => {
    const response = await detail(world.ids.r3);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(validateSchema("TravelRoute", body)).toEqual([]);
    expect(body.stops).toEqual([]);
    const page = await (await list()).json();
    expect(page.items.find((i: any) => i.id === world.ids.r3).stopCount).toBe(0);

    // La eliminación borró las cuentas: el administrador principal acepta de nuevo el aviso.
    await createAccount(owner, TEST_PRINCIPAL_ADMIN_ID, "Administrador Principal Ficticio");
    const created = await createTravelRouteHandler(deps)(
      new Request(BASE, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers(TEST_PRINCIPAL_ADMIN_ID) },
        body: JSON.stringify({ name: "Ruta Nueva", description: "Recorrido ficticio.", municipalityId: null, stopListingIds: [world.ids.a1], confirmed: true }),
      }),
    );
    expect(created.status).toBe(422);
  });
});

describe("criterios 11 a 13: repetir y no ejecutar", () => {
  it("11: la segunda ejecución responde retention_already_executed y no cambia nada, ni la bitácora nueva", async () => {
    expect((await run()).status).toBe(200);
    const account = await createAccount(owner, NEW_ACCOUNT, "Persona Nueva Ficticia");
    const entry = (await owner.query("insert into app.travel_log_entries (account_id, listing_id) values ($1, $2) returning id", [account, world.ids.a1])).rows[0].id;
    const before = await snapshotAll(owner);
    const files = [...storage.objects.keys()].sort();
    const second = await run();
    expect(second.status).toBe(200);
    expect(second.body.skippedReason).toBe("retention_already_executed");
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(files);
    expect((await owner.query("select id from app.travel_log_entries")).rows).toEqual([{ id: entry }]);
  });

  it("12: con la fecha límite mañana responde retention_deadline_not_reached y no borra nada", async () => {
    world = await seedPurgeWorld(owner, deps.db(), storage);
    const [{ d }] = await rowsOf<{ d: string }>("select ((now() at time zone 'America/Bogota')::date + 1)::text as d");
    await setDeadline(owner, d);
    const before = await snapshotAll(owner);
    const files = [...storage.objects.keys()].sort();
    const result = await run();
    expect(result.status).toBe(200);
    expect(result.body.skippedReason).toBe("retention_deadline_not_reached");
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(files);
    expect(await logCounts(owner)).toEqual({ entries: 3, photos: 4, uploads: 5, queue: 0 });
  });

  it("13: purge:dry-run informa los conteos de la bitácora y no borra filas ni archivos", async () => {
    const before = await snapshotAll(owner);
    const files = [...storage.objects.keys()].sort();
    const child = spawnSync(process.execPath, ["scripts/purge.ts", "--dry-run"], {
      env: { ...process.env, DATABASE_MIGRATIONS_URL: process.env.TEST_OWNER_URL },
      encoding: "utf8",
    });
    expect(child.status).toBe(0);
    const lines = new Map([...child.stdout.matchAll(/^ {2}(\w+): (\d+)$/gm)].map((m) => [m[1], Number(m[2])]));
    expect(lines.get("travel_log_entries")).toBe(3);
    expect(lines.get("travel_log_photos")).toBe(4);
    expect(lines.get("travel_log_photo_uploads")).toBe(1);
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(files);
  });
});
