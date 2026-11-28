/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPublishedListingHandler } from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { revokeMyAuthorization } from "@/server/services";
import { createAccount } from "../factories/accounts";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { validateSchema } from "../helpers/openapi";
import { addVersion, insertListing, MUNICIPALITY_NAME, PEOPLE, seedWorld, unpublish, type Kind, type World } from "../helpers/recommendations";
import { signInitData, tma } from "../helpers/telegram";

// F044, criterios 1 a 4: getPublishedListing devuelve las recomendaciones de la versión publicada.
vi.mock("next/server", () => ({ after: () => undefined }));

let owner: Pool;
let world: World;
const db = appDb();
const deps: Deps = { config: () => testConfig(), db: () => db, now: () => new Date(), send: async () => undefined };
const handler = getPublishedListingHandler(deps);

const get = (headers: Record<string, string>, id: string) =>
  handler(new Request(`http://localhost/api/v1/public/listings/${id}`, { headers }), { params: Promise.resolve({ listingId: id }) });
const getAs = (user: number, id: string) => get(tma(signInitData({ userId: user })), id);
async function detail(id: string, user: number = PEOPLE.visitor): Promise<{ body: any; text: string }> {
  const response = await getAs(user, id);
  const text = await response.text();
  const body = JSON.parse(text);
  expect([response.status, body.code]).toEqual([200, undefined]);
  expect(validateSchema("PublicListingDetail", body)).toEqual([]);
  return { body, text };
}

type Place = { id: string; kind: Kind; name: string };
const refsOf = (items: Place[]) => items.map((p) => ({ id: p.id, kind: p.kind, name: p.name, municipality: { id: world.municipalityId, name: MUNICIPALITY_NAME } }));

async function place(name: string, kind: Kind, providerId?: string): Promise<Place> {
  return { id: (await insertListing(owner, world, { name, kind, providerId })).listingId, kind, name };
}
// Creados en el orden atractivo, establecimiento, ruta; la lista [ruta, atractivo, establecimiento] no es ese orden ni el alfabético.
async function threePlaces(): Promise<Place[]> {
  const attraction = await place("Mirador Recomendado", "attraction");
  const establishment = await place("Café Recomendado", "establishment", world.providerBId);
  const route = await place("Caminata Recomendada", "route_experience", world.providerBId);
  return [route, attraction, establishment];
}
const origin = (kind: Kind, places: Place[], providerId?: string, name = "Ficha Que Recomienda") =>
  insertListing(owner, world, { name, kind, providerId, recommendations: places.map((p) => p.id) });

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await resetDb(owner);
  await owner.end();
  await db.destroy();
});
let revokedId: string;
beforeEach(async () => {
  await resetDb(owner);
  const seeded = await seedWorld(owner);
  world = seeded;
  revokedId = seeded.revokedId;
});

describe("criterio 1: las recomendaciones en su orden", () => {
  it.each(["establishment", "route_experience"] as const)("%s: tres lugares con solo sus datos publicados", async (kind) => {
    const places = await threePlaces();
    const own = await origin(kind, places);
    const { body } = await detail(own.listingId);
    expect(body.recommendations).toEqual(refsOf(places));
    for (const item of body.recommendations) expect(Object.keys(item).sort()).toEqual(["id", "kind", "municipality", "name"]);
  });
});

describe("criterio 2: sin recomendaciones", () => {
  it.each(["attraction", "establishment", "route_experience"] as const)("%s responde una lista vacía", async (kind) => {
    const own = await insertListing(owner, world, { name: "Sin Recomendaciones", kind });
    expect((await detail(own.listingId)).body.recommendations).toEqual([]);
  });
});

describe("criterio 3: solo lo publicado", () => {
  it("un lugar con versión pendiente sale con los datos publicados y nada de lo pendiente", async () => {
    const places = await threePlaces();
    const own = await origin("establishment", places);
    const other = (await owner.query("insert into app.municipalities (name, name_normalized, department) values ('Municipio Pendiente Secreto', 'municipio pendiente secreto', 'Caldas') returning id")).rows[0].id as string;
    await addVersion(owner, { ...world, municipalityId: other }, { listingId: places[0]!.id, number: 2, status: "pending", name: "Nombre Pendiente Secreto", kind: "route_experience" });
    const { body, text } = await detail(own.listingId);
    expect(body.recommendations).toEqual(refsOf(places));
    for (const secret of ["Nombre Pendiente Secreto", "Municipio Pendiente Secreto", other]) expect(text).not.toContain(secret);
  });

  it("uno que deja de estar publicado se omite, los demás conservan su orden y sin ninguno la lista es vacía", async () => {
    const places = await threePlaces();
    const [first, second, third] = places as [Place, Place, Place];
    const own = await origin("establishment", places);
    await unpublish(owner, second.id);
    const partial = await detail(own.listingId);
    expect(partial.body.recommendations).toEqual(refsOf([first, third]));
    expect(partial.text).not.toContain(second.name);
    await unpublish(owner, first.id);
    await unpublish(owner, third.id);
    expect((await detail(own.listingId)).body.recommendations).toEqual([]);
  });

  it("la revocación del prestador de origen o del recomendado no quita la recomendación (D-029, D-262)", async () => {
    const recommended = [await place("Hostal De Prestador Revocado", "establishment", revokedId), await place("Mirador Recomendado", "attraction")];
    for (const own of [await origin("establishment", recommended), await origin("route_experience", recommended, revokedId, "Ruta De Revocado")]) {
      expect((await detail(own.listingId)).body.recommendations).toEqual(refsOf(recommended));
    }
  });
});

describe("criterio 4: acceso", () => {
  const expectNoPlaces = async (response: Response, status: number, places: Place[]) => {
    const text = await response.text();
    expect(response.status).toBe(status);
    for (const p of places) {
      expect(text).not.toContain(p.name);
      expect(text).not.toContain(p.id);
    }
    return JSON.parse(text);
  };

  it("sin sesión, con initData vencido o con la firma alterada responde 401", async () => {
    const places = await threePlaces();
    const own = await origin("establishment", places);
    const old = Math.floor(Date.now() / 1000) - 3 * 86400;
    const cases: Record<string, string>[] = [
      {},
      tma(signInitData({ userId: PEOPLE.visitor, authDate: old })),
      tma(signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.admin })),
    ];
    for (const headers of cases) await expectNoPlaces(await get(headers, own.listingId), 401, places);
  });

  it("sin cuenta, con un aviso anterior o con la autorización revocada responde 403 consent_required", async () => {
    const places = await threePlaces();
    const own = await origin("establishment", places);
    const gone = 900044001;
    await createAccount(owner, gone, "Visitante Que Revoca");
    await revokeMyAuthorization(db, testConfig(), { telegramUserId: String(gone), displayName: null }, { confirmed: true }, "mini_app");
    for (const user of [PEOPLE.noAccount, PEOPLE.oldNotice, gone]) {
      const body = await expectNoPlaces(await getAs(user, own.listingId), 403, places);
      expect(body.code, String(user)).toBe("consent_required");
    }
  });

  it("visitante, prestador y administrador reciben las mismas recomendaciones", async () => {
    const places = await threePlaces();
    const own = await origin("establishment", places);
    for (const user of [PEOPLE.visitor, PEOPLE.provider, PEOPLE.providerB, PEOPLE.admin]) {
      expect((await detail(own.listingId, user)).body.recommendations, String(user)).toEqual(refsOf(places));
    }
  });

  it.each(["draft", "pending", "rejected"] as const)("una ficha en estado %s con recomendaciones responde 404 sin nombrar lugares", async (status) => {
    const places = await threePlaces();
    const own = await insertListing(owner, world, { name: "Sin Publicar", status, recommendations: places.map((p) => p.id) });
    for (const user of [PEOPLE.visitor, PEOPLE.provider, PEOPLE.admin]) await expectNoPlaces(await getAs(user, own.listingId), 404, places);
  });
});
