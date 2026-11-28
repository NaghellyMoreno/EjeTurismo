/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/public/map-markers/route";
import {
  approveListingVersionHandler,
  listMapMarkersHandler,
  listPublishedListingsHandler,
  rejectListingVersionHandler,
  saveListingDraftHandler,
  setAttractionCoordinatesHandler,
  submitListingForReviewHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { revokeMyAuthorization } from "@/server/services";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { failingDb } from "../helpers/failing-db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { A, addMunicipality, addPlace, addVersion, B, MUNICIPALITY_NAME, PEOPLE, seedMapWorld, type MapWorld, type Point } from "../helpers/map";
import { validateSchema } from "../helpers/openapi";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F047, criterios 6, 7, 11, 13, 24 y 26: `listMapMarkers` (GET /api/v1/public/map-markers).
vi.mock("next/server", () => ({ after: () => undefined }));

const BASE = "http://localhost/api/v1";
let owner: Pool;
let world: MapWorld;
const db = appDb();
const depsFor = (database: typeof db): Deps => ({ config: () => testConfig(), db: () => database, now: () => new Date(), send: async () => undefined });
const deps = depsFor(db);

const request = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const as = (userId: number) => tma(signInitData({ userId }));
const markers = (headers: Record<string, string> = as(PEOPLE.visitor), query = "", database = db) =>
  listMapMarkersHandler(depsFor(database))(request("GET", `/public/map-markers${query}`, headers));
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

async function items(response: Response): Promise<any[]> {
  const body = (await response.json()) as any;
  expect([response.status, body.code]).toEqual([200, undefined]);
  expect(validateSchema("MapMarkerList", body)).toEqual([]);
  expect(Object.keys(body)).toEqual(["items"]);
  return body.items;
}
const listed = async () => items(await markers());

const marker = (listingId: string, name: string, coordinates: Point, extra: { municipality?: { id: string; name: string }; mapsUrl?: string } = {}) => ({
  listingId,
  name,
  municipality: extra.municipality ?? { id: world.municipalityId, name: MUNICIPALITY_NAME },
  coordinates,
  mapsUrl: extra.mapsUrl ?? MAPS_URL,
});

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  world = await seedMapWorld(owner);
});

describe("criterio 6: un marcador por ficha publicada con coordenadas", () => {
  it("los 3 tipos, también los de un prestador revocado y los extremos, con las 5 claves y los números sembrados", async () => {
    const attraction = await addPlace(owner, world, { name: "Atractivo Mapa", kind: "attraction", coordinates: A });
    const establishment = await addPlace(owner, world, { name: "Establecimiento Mapa", coordinates: { latitude: -90, longitude: 180 } });
    const route = await addPlace(owner, world, { name: "Ruta Mapa", kind: "route_experience", coordinates: { latitude: 90, longitude: -180 } });
    const expected = [
      marker(attraction.listingId, "Atractivo Mapa", A),
      marker(establishment.listingId, "Establecimiento Mapa", { latitude: -90, longitude: 180 }),
      marker(route.listingId, "Ruta Mapa", { latitude: 90, longitude: -180 }),
    ];
    expect(typeof GET).toBe("function");
    const first = await listed();
    expect(first).toEqual(expected);
    for (const item of first) expect(Object.keys(item).sort()).toEqual(["coordinates", "listingId", "mapsUrl", "municipality", "name"]);

    const revoked = await addPlace(owner, world, { name: "Sin Rol Mapa", coordinates: B, providerId: world.revokedProviderId });
    const zero = await addPlace(owner, world, { name: "Zona Cero Mapa", coordinates: { latitude: 0, longitude: 0 } });
    const all = await listed();
    expect(all).toHaveLength(5);
    expect(all).toEqual(expect.arrayContaining([...expected, marker(revoked.listingId, "Sin Rol Mapa", B), marker(zero.listingId, "Zona Cero Mapa", { latitude: 0, longitude: 0 })]));
    const stored = (await owner.query("select listing_id, latitude, longitude from app.listing_versions where status = 'published'")).rows;
    for (const row of stored) expect(all.find((m) => m.listingId === row.listing_id)!.coordinates).toEqual({ latitude: row.latitude, longitude: row.longitude });
  });
});

describe("criterio 7: sin paginar, sin parámetros y en el orden de listPublishedListings", () => {
  it("120 fichas en una respuesta, ordenadas por nombre normalizado y luego por id; los parámetros se ignoran", async () => {
    const second = await addMunicipality(owner, "Municipio Ficticio Dos Mapa");
    const third = await addMunicipality(owner, "Municipio Ficticio Tres Mapa");
    // Nombres que solo difieren en tildes o mayúsculas, y dos con el mismo nombre normalizado, en municipios distintos.
    const special: [string, string][] = [["Ágora Mirador", second], ["agora mirador", third], ["AGORA MÍRADOR", world.municipalityId], ["Cascada Gemela", second], ["Cascada Gemela", third]];
    for (const [name, municipalityId] of special) await addPlace(owner, world, { name, municipalityId, coordinates: A, kind: "attraction" });
    for (let i = special.length; i < 120; i++) await addPlace(owner, world, { name: `${i % 2 ? "Ñandú" : "nube"} ${String((i * 37) % 120).padStart(3, "0")}`, coordinates: B, kind: "attraction" });

    const all = await listed();
    expect(all).toHaveLength(120);
    const published: string[] = [];
    for (let page = 1; page <= 3; page++) {
      const response = await listPublishedListingsHandler(deps)(request("GET", `/public/listings?page=${page}&pageSize=50`, as(PEOPLE.visitor)));
      published.push(...((await response.json()) as any).items.map((item: any) => item.id));
    }
    expect(all.map((m) => m.listingId)).toEqual(published);
    const order = (await owner.query("select listing_id from app.listing_versions where status = 'published' order by name_normalized, listing_id")).rows.map((r) => r.listing_id);
    expect(all.map((m) => m.listingId)).toEqual(order);
    for (const name of ["Cascada Gemela", "agora"]) {
      const same = all.filter((m) => m.name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").startsWith(name.toLowerCase()));
      expect(same.length).toBeGreaterThanOrEqual(2);
      expect(same.map((m) => m.listingId)).toEqual(same.map((m) => m.listingId).sort());
    }

    const withParams = await markers(as(PEOPLE.visitor), `?latitude=4&longitude=-75&page=2&municipalityId=x`);
    expect(await items(withParams)).toEqual(all);
  });

  it("sin fichas responde una lista vacía", async () => {
    const response = await markers();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [] });
  });
});

describe("criterio 11: lo que no sale", () => {
  it("sin coordenadas, sin versión publicada o con coordenadas solo en otra versión: nada de esos valores en el cuerpo", async () => {
    const hidden: Point = { latitude: 12.345678, longitude: -45.987654 };
    const url = "https://maps.app.goo.gl/Oculto123";
    await addPlace(owner, world, { name: "Publicada Sin Punto" });
    for (const status of ["draft", "pending", "rejected"] as const) {
      await addPlace(owner, world, { name: `Oculta ${status}`, status, coordinates: hidden });
    }
    for (const status of ["draft", "pending", "rejected", "superseded"] as const) {
      const { listingId } = await addPlace(owner, world, { name: `Base ${status}` });
      // La versión publicada no tiene coordenadas; la otra versión de la ficha sí.
      await addVersion(owner, world, { listingId, number: 2, status, name: `Oculta versión ${status}`, coordinates: hidden, mapsUrl: url });
    }
    const response = await markers();
    const text = await response.clone().text();
    expect(await items(response)).toEqual([]);
    for (const value of ["Oculta", "Oculto123", String(hidden.latitude), String(hidden.longitude), "Base ", "Publicada Sin Punto"]) expect(text, value).not.toContain(value);
  });
});

describe("criterio 13: solo las coordenadas publicadas", () => {
  const content = (name: string, extra: Record<string, unknown>) => ({
    name,
    municipalityId: world.municipalityId,
    categoryId: world.categoryId,
    establishmentTypeId: world.typeId,
    description: "Descripción ficticia.",
    schedule: "Todos los días de 8:00 a 17:00",
    contact: CONTACT,
    mapsUrl: MAPS_URL,
    ...extra,
  });
  const ok = async (response: Response) => {
    const body = (await response.json()) as any;
    expect([response.status, body.code]).toEqual([200, undefined]);
    return body;
  };
  const save = async (listingId: string, body: Record<string, unknown>) =>
    ok(await saveListingDraftHandler(deps)(request("PUT", `/managed-listings/${listingId}/draft`, as(PEOPLE.provider), { content: body, confirmed: true }), params({ listingId })));
  const submit = async (listingId: string) =>
    ok(await submitListingForReviewHandler(deps)(request("POST", `/managed-listings/${listingId}/submission`, as(PEOPLE.provider), { confirmed: true, thirdPartyAuthorizationDeclared: true }), params({ listingId })));
  const pendingId = async (listingId: string): Promise<string> =>
    (await owner.query("select id from app.listing_versions where listing_id = $1 and status = 'pending'", [listingId])).rows[0].id;
  const approve = async (listingId: string) => {
    const versionId = await pendingId(listingId);
    await ok(await approveListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/approval`, as(PEOPLE.admin), { confirmed: true }), params({ versionId })));
  };
  const reject = async (listingId: string) => {
    const versionId = await pendingId(listingId);
    await ok(await rejectListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/rejection`, as(PEOPLE.admin), { confirmed: true, reason: "Motivo ficticio." }), params({ versionId })));
  };

  it("borrador, pendiente, aprobada, rechazada y sin coordenadas, en secuencia", async () => {
    const other = await addMunicipality(owner, "Municipio Ficticio Cambio Mapa");
    const { listingId } = await addPlace(owner, world, { name: "Nombre Publicado", coordinates: A });
    const published = [marker(listingId, "Nombre Publicado", A)];
    const changedUrl = "https://maps.app.goo.gl/Nuevo123";
    const changed = content("Nombre Nuevo", { municipalityId: other, mapsUrl: changedUrl, coordinates: B });

    await save(listingId, changed); // versión en borrador
    expect(await listed()).toEqual(published);
    await submit(listingId); // pendiente
    expect(await listed()).toEqual(published);
    await approve(listingId);
    const next = marker(listingId, "Nombre Nuevo", B, { municipality: { id: other, name: "Municipio Ficticio Cambio Mapa" }, mapsUrl: changedUrl });
    expect(await listed()).toEqual([next]);

    await save(listingId, content("Nombre Rechazado", { coordinates: A }));
    await submit(listingId);
    await reject(listingId);
    expect(await listed()).toEqual([next]);

    await save(listingId, content("Nombre Tercero", { coordinates: A }));
    await submit(listingId);
    await approve(listingId);
    expect(await listed()).toEqual([marker(listingId, "Nombre Tercero", A)]);
    expect((await owner.query("select count(*)::int as n from app.listing_versions where listing_id = $1 and status = 'superseded' and latitude is not null", [listingId])).rows[0].n).toBeGreaterThanOrEqual(2);

    await save(listingId, content("Nombre Sin Punto", { coordinates: null }));
    await submit(listingId);
    expect(await listed()).toEqual([marker(listingId, "Nombre Tercero", A)]);
    await approve(listingId);
    expect(await listed()).toEqual([]);
  });

  it("setAttractionCoordinates (poner, cambiar y quitar) se refleja en la siguiente consulta", async () => {
    const { listingId } = await addPlace(owner, world, { name: "Atractivo Editable", kind: "attraction" });
    expect(await listed()).toEqual([]);
    for (const coordinates of [A, B, null]) {
      await ok(await setAttractionCoordinatesHandler(deps)(request("PUT", `/managed-listings/${listingId}/coordinates`, as(PEOPLE.admin), { coordinates, confirmed: true }), params({ listingId })));
      expect(await listed()).toEqual(coordinates ? [marker(listingId, "Atractivo Editable", coordinates)] : []);
    }
  });
});

describe("criterio 24: fallo de la base", () => {
  it("responde 500 application/problem+json sin SQL, trazas ni datos de fichas", async () => {
    await addPlace(owner, world, { name: "Ficha Del Fallo", coordinates: A });
    const failing = failingDb();
    const response = await markers(as(PEOPLE.visitor), "", failing.db);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("application/problem+json");
    const text = await response.text();
    expect(validateSchema("Problem", JSON.parse(text))).toEqual([]);
    expect(failing.queries.length).toBeGreaterThan(0);
    for (const secret of [failing.errorText, "select", "listing_versions", "at ", "Ficha Del Fallo", String(A.latitude)]) expect(text, secret).not.toContain(secret);
  });
});

describe("criterio 26: acceso", () => {
  const denied = async (headers: Record<string, string>, status: number, code?: string) => {
    const before = await snapshotAll(owner);
    const response = await markers(headers);
    const body = (await response.json()) as any;
    expect(response.status).toBe(status);
    if (code) expect(body.code).toBe(code);
    expect(body).not.toHaveProperty("items");
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  };

  it("401 sin cabecera, con la firma alterada o con initData vencido", async () => {
    await addPlace(owner, world, { name: "Ficha Con Acceso", coordinates: A });
    await denied({}, 401);
    await denied(tma(signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.admin })), 401);
    await denied(tma(signInitData({ userId: PEOPLE.visitor, authDate: Math.floor(Date.now() / 1000) - 3 * 86400 })), 401);
  });

  it("403 consent_required sin cuenta, con un aviso anterior (también administrador) y tras revocar la autorización", async () => {
    await addPlace(owner, world, { name: "Ficha Con Acceso", coordinates: A });
    await denied(as(PEOPLE.noAccount), 403, "consent_required");
    await denied(as(PEOPLE.oldNotice), 403, "consent_required");
    await revokeMyAuthorization(db, testConfig(), { telegramUserId: String(PEOPLE.selfRevoked), displayName: null }, { confirmed: true }, "mini_app");
    await denied(as(PEOPLE.selfRevoked), 403, "consent_required");
  });

  it("200 con el mismo cuerpo y sin escrituras para todas las cuentas con el aviso vigente", async () => {
    await addPlace(owner, world, { name: "Ficha Con Acceso", coordinates: A });
    const before = await snapshotAll(owner);
    const bodies: string[] = [];
    for (const userId of [PEOPLE.visitor, PEOPLE.pending, PEOPLE.provider, PEOPLE.admin, PEOPLE.revokedProvider, PEOPLE.revokedAdmin]) {
      const response = await markers(as(userId));
      expect(response.status, String(userId)).toBe(200);
      bodies.push(await response.text());
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toContain("Ficha Con Acceso");
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });
});
