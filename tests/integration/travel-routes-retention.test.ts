/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTravelRouteHandler, getTravelRouteHandler, listTravelRoutesHandler, runRetentionJobHandler } from "@/server/http/handlers";
import { MemoryStorage } from "@/server/storage";
import { createAccount } from "../factories/accounts";
import { ownerPool, resetDb } from "../helpers/db";
import { validateSchema } from "../helpers/openapi";
import { cronDeps, cronRequest, restoreRetention, setDeadline, todayInBogota } from "../helpers/retention";
import { snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import { insertPlace, MANIZALES, PEOPLE, routeRows, seedPeople, SUPIA, type People } from "../helpers/travel-routes";

// F040, criterios 28 y 29 (F054, pasos 3 y 4; D-220, D-234, D-245): las rutas viajeras ante la eliminación del plazo.
const owner = ownerPool();
const deps = cronDeps(new MemoryStorage());
const retention = runRetentionJobHandler(deps);
const NEW_ACCOUNT = 900040009;
let people: People;
let ids: { r1: string; r2: string; r3: string; a1: string; a2: string; a3: string };

const BASE = "http://localhost/api/v1/travel-routes";
async function createRoute(name: string, stopListingIds: string[], municipalityId: string | null = null): Promise<string> {
  const response = await createTravelRouteHandler(deps)(
    new Request(BASE, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...tma(signInitData({ userId: PEOPLE.adminA })) },
      body: JSON.stringify({ name, description: "Recorrido ficticio.", municipalityId, stopListingIds, confirmed: true }),
    }),
  );
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}
const headers = () => tma(signInitData({ userId: NEW_ACCOUNT }));
const run = async () => {
  const response = await retention(cronRequest("retention"));
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};

beforeEach(async () => {
  await resetDb(owner);
  await restoreRetention(owner);
  people = await seedPeople(owner);
  const own = (name: string) => insertPlace(owner, { name, kind: "establishment", providerAccountId: people.providerId });
  const a1 = await insertPlace(owner, { name: "Atractivo Uno", municipalityId: MANIZALES.id });
  const a2 = await insertPlace(owner, { name: "Atractivo Dos", municipalityId: SUPIA.id });
  const a3 = await insertPlace(owner, { name: "Atractivo Tres" });
  const p1 = await own("Prestador Uno");
  const p2 = await own("Prestador Dos");
  const r1 = await createRoute("Ruta Uno", [a1, p1, a2], SUPIA.id);
  const r2 = await createRoute("Ruta Dos", [a3, p1]);
  const r3 = await createRoute("Ruta Tres", [p1, p2]);
  ids = { r1, r2, r3, a1, a2, a3 };
  await setDeadline(owner, await todayInBogota(owner));
});
afterAll(async () => {
  await restoreRetention(owner);
  await resetDb(owner);
  await owner.end();
  await deps.destroy();
});

describe("criterio 28: la eliminación conserva las rutas sin las paradas de prestadores", () => {
  it("responde 200, conserva atractivos en orden y municipio, anula responsables y numera sin huecos", async () => {
    const result = await run();
    expect(result.status).toBe(200);
    expect(result.body.skippedReason).toBeNull();

    const rows = Object.fromEntries((await routeRows(owner)).map((r) => [r.id, r]));
    expect(rows[ids.r1]!.municipality_id).toBe(SUPIA.id);
    expect(rows[ids.r1]!.stops.map((s) => s.listing_id)).toEqual([ids.a1, ids.a2]);
    expect(rows[ids.r2]!.stops.map((s) => s.listing_id)).toEqual([ids.a3]);
    expect(rows[ids.r3]!.stops).toEqual([]);
    for (const row of Object.values(rows)) expect(row).toMatchObject({ created_by_account_id: null, updated_by_account_id: null });

    await createAccount(owner, NEW_ACCOUNT, "Persona Nueva Ficticia");
    const page = await (await listTravelRoutesHandler(deps)(new Request(BASE, { headers: headers() }))).json();
    expect(validateSchema("TravelRouteSummaryPage", page)).toEqual([]);
    expect(Object.fromEntries(page.items.map((i: any) => [i.id, i.stopCount]))).toEqual({ [ids.r1]: 2, [ids.r2]: 1, [ids.r3]: 0 });

    const detail = async (id: string) => {
      const response = await getTravelRouteHandler(deps)(new Request(`${BASE}/${id}`, { headers: headers() }), { params: Promise.resolve({ travelRouteId: id }) });
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(validateSchema("TravelRoute", body)).toEqual([]);
      return body.stops.map((s: any) => [s.number, s.place.id]);
    };
    expect(await detail(ids.r1)).toEqual([[1, ids.a1], [2, ids.a2]]);
    expect(await detail(ids.r2)).toEqual([[1, ids.a3]]);
    expect(await detail(ids.r3)).toEqual([]);
  });
});

describe("criterio 29: se ejecuta una sola vez (D-043)", () => {
  it("la segunda ejecución, con la cuenta nueva ya creada, no cambia nada", async () => {
    await run();
    await createAccount(owner, NEW_ACCOUNT, "Persona Nueva Ficticia");
    const before = await snapshotAll(owner);
    const second = await run();
    expect(second.status).toBe(200);
    expect(second.body.skippedReason).toBe("retention_already_executed");
    expect(await snapshotAll(owner)).toEqual(before);
  });
});
