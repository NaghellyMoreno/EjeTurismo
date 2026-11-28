/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  approveListingVersionHandler,
  createListingHandler,
  getManagedListingHandler,
  getPublishedListingHandler,
  getReviewHandler,
  rejectListingVersionHandler,
  saveListingDraftHandler,
  setAttractionCoordinatesHandler,
  submitListingForReviewHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { testConfig, TEST_PRINCIPAL_ADMIN_ID } from "../helpers/config";
import { A, B, insertListing, insertVersion, PEOPLE, pointOf, seedWorld, versionRows, type Kind, type Point, type Status, type World } from "../helpers/coordinates";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { validateSchema } from "../helpers/openapi";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F046, criterios 2, 5, 8, 13 a 17, 19 y 25 a 30: coordenadas por la API.
vi.mock("next/server", () => ({ after: () => undefined }));

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const MALFORMED = "no-es-un-id";
const BASE = "http://localhost/api/v1";

let owner: Pool;
let world: World;
const db = appDb();
const secondDb = appDb();
let clock = () => new Date();
const depsFor = (database: typeof db): Deps => ({ config: () => testConfig(), db: () => database, now: () => clock(), send: async () => undefined });
const deps = depsFor(db);

type Who = number | null | { authorization: string };
const headersOf = (who: Who): Record<string, string> =>
  who === null ? {} : typeof who === "number" ? tma(signInitData({ userId: who })) : { Authorization: who.authorization };
const request = (method: string, path: string, who: Who, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headersOf(who) },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

const api = {
  create: (who: Who, body: unknown) => createListingHandler(deps)(request("POST", "/managed-listings", who, body)),
  save: (who: Who, id: string, body: unknown) => saveListingDraftHandler(deps)(request("PUT", `/managed-listings/${id}/draft`, who, body), params({ listingId: id })),
  submit: (who: Who, id: string) =>
    submitListingForReviewHandler(deps)(request("POST", `/managed-listings/${id}/submission`, who, { confirmed: true, thirdPartyAuthorizationDeclared: true }), params({ listingId: id })),
  managed: (who: Who, id: string) => getManagedListingHandler(deps)(request("GET", `/managed-listings/${id}`, who), params({ listingId: id })),
  review: (who: Who, versionId: string) => getReviewHandler(deps)(request("GET", `/reviews/${versionId}`, who), params({ versionId })),
  approve: (who: Who, versionId: string) =>
    approveListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/approval`, who, { confirmed: true }), params({ versionId })),
  reject: (who: Who, versionId: string) =>
    rejectListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/rejection`, who, { confirmed: true, reason: "Motivo ficticio." }), params({ versionId })),
  published: (who: Who, id: string) => getPublishedListingHandler(deps)(request("GET", `/public/listings/${id}`, who), params({ listingId: id })),
  set: (who: Who, id: string, body: unknown, database = db) =>
    setAttractionCoordinatesHandler(depsFor(database))(request("PUT", `/managed-listings/${id}/coordinates`, who, body), params({ listingId: id })),
};

const json = async (response: Response) => (await response.json()) as Record<string, any>;
const ok = async (response: Response, status: number, schema: string) => {
  const body = await json(response);
  expect([response.status, body.code]).toEqual([status, undefined]);
  expect(validateSchema(schema, body)).toEqual([]);
  return body;
};

let counter = 0;
const unique = (label: string) => `${label} ${++counter}`;
type ProviderKind = Exclude<Kind, "attraction">;
const PROVIDER_KINDS: ProviderKind[] = ["establishment", "route_experience"];
const content = (kind: Kind, extra: Record<string, unknown> = {}) => ({
  name: unique("Ficha"),
  municipalityId: world.municipalityId,
  categoryId: world.categoryId,
  ...(kind === "establishment" ? { establishmentTypeId: world.typeId } : {}),
  ...(kind === "route_experience" ? { experienceTypeId: world.experienceTypeId } : {}),
  description: "Descripción ficticia.",
  schedule: "Todos los días de 8:00 a 17:00",
  contact: CONTACT,
  mapsUrl: MAPS_URL,
  ...extra,
});
const createBody = (kind: Kind, extra: Record<string, unknown> = {}) => ({ kind, content: content(kind, extra), confirmed: true });
const saveBody = (kind: Kind, extra: Record<string, unknown> = {}) => ({ content: content(kind, extra), confirmed: true });
const setBody = (coordinates: unknown) => ({ coordinates, confirmed: true });

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await db.destroy();
  await secondDb.destroy();
});
beforeEach(async () => {
  clock = () => new Date();
  await resetDb(owner);
  world = await seedWorld(owner);
});

describe("criterio 2: las coordenadas son opcionales", () => {
  const modes: [string, Record<string, unknown>][] = [["sin la clave", {}], ["con null", { coordinates: null }]];
  for (const kind of PROVIDER_KINDS) {
    it.each(modes)(`${kind} %s: crea, guarda y envía a revisión sin coordenadas`, async (_label, extra) => {
      const created = await ok(await api.create(PEOPLE.provider, createBody(kind, extra)), 201, "ManagedListing");
      expect(created.working.content).not.toHaveProperty("coordinates");
      const saved = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, extra)), 200, "ManagedListing");
      expect(saved.working.content).not.toHaveProperty("coordinates");
      const sent = await ok(await api.submit(PEOPLE.provider, created.id), 200, "ManagedListing");
      expect(sent.working.status).toBe("pending");
      expect(sent.working.content).not.toHaveProperty("coordinates");
      expect(await pointOf(owner, created.id, "pending")).toBeNull();
    });
  }
});

// ---- Criterio 5 ----------------------------------------------------------------------------------------------------

const LAT = { field: "coordinates.latitude", message: "La latitud debe ser un número entre -90 y 90." };
const LON = { field: "coordinates.longitude", message: "La longitud debe ser un número entre -180 y 180." };
const missingLat = { field: "coordinates.latitude", code: "required", message: "Falta la latitud. Llena las dos coordenadas o deja ambas vacías." };
const missingLon = { field: "coordinates.longitude", code: "required", message: "Falta la longitud. Llena las dos coordenadas o deja ambas vacías." };
const invalidObject = { field: "coordinates", code: "invalid", message: "Las coordenadas no son válidas." };
// Un número que JSON no puede escribir (`1e400` llega como infinito).
const raw = (text: string) => `__RAW__${text}`;
const withRaw = (body: unknown) => JSON.stringify(body).replace(/"__RAW__([^"]+)"/g, "$1");

const CASES: [string, unknown, { field: string; code: string; message: string }[]][] = [
  ["un texto", "5.0689, -75.5174", [invalidObject]],
  ["un número", 5, [invalidObject]],
  ["un booleano", true, [invalidObject]],
  ["una lista", [5, -75], [invalidObject]],
  ["una clave desconocida", { ...A, altitude: 1 }, [{ field: "coordinates.altitude", code: "unknown_field", message: "Este dato no se reconoce." }]],
  ["sin latitud", { longitude: 1 }, [missingLat]],
  ["latitud null", { latitude: null, longitude: 1 }, [missingLat]],
  ["sin longitud", { latitude: 1 }, [missingLon]],
  ["longitud null", { latitude: 1, longitude: null }, [missingLon]],
  ["objeto vacío", {}, [missingLat, missingLon]],
  ["las dos null", { latitude: null, longitude: null }, [missingLat, missingLon]],
  ["solo latitud null", { latitude: null }, [missingLat, missingLon]],
  ...["5.0689", "abc", true, {}, [1]].flatMap((value): [string, unknown, { field: string; code: string; message: string }[]][] => [
    [`latitud ${JSON.stringify(value)}`, { latitude: value, longitude: 1 }, [{ ...LAT, code: "invalid" }]],
    [`longitud ${JSON.stringify(value)}`, { latitude: 1, longitude: value }, [{ ...LON, code: "invalid" }]],
  ]),
  ...[91, -91, 90.000001, -90.000001, raw("1e400"), raw("-1e400")].map(
    (value): [string, unknown, { field: string; code: string; message: string }[]] => [`latitud ${value}`, { latitude: value, longitude: 1 }, [{ ...LAT, code: "out_of_range" }]],
  ),
  ...[181, -181, 180.000001, -180.000001, raw("1e400"), raw("-1e400")].map(
    (value): [string, unknown, { field: string; code: string; message: string }[]] => [`longitud ${value}`, { latitude: 1, longitude: value }, [{ ...LON, code: "out_of_range" }]],
  ),
  ["las dos fuera de rango", { latitude: 91, longitude: 181 }, [{ ...LAT, code: "out_of_range" }, { ...LON, code: "out_of_range" }]],
];

const sorted = (errors: { field: string }[]) => [...errors].sort((a, b) => a.field.localeCompare(b.field));
const NAME_REQUIRED = { field: "name", code: "required", message: "El nombre es obligatorio." };
const CONFIRM = { field: "confirmed", code: "confirmation_required", message: "Debes confirmar la operación para continuar." };

async function expectProblem(send: () => Promise<Response>, expected: { field: string; code: string; message: string }[]) {
  const before = await snapshotAll(owner);
  const response = await send();
  const body = await json(response);
  expect([response.status, body.code]).toEqual([422, "validation_failed"]);
  expect(validateSchema("Problem", body)).toEqual([]);
  expect(sorted(body.errors)).toEqual(sorted(expected));
  expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
}

describe("criterio 5: valores rechazados, reunidos con los demás errores y sin escrituras", () => {
  it.each(CASES)("createListing del prestador con %s", async (_label, coordinates, expected) => {
    for (const kind of PROVIDER_KINDS) {
      const body = createBody(kind, { coordinates });
      await expectProblem(() => api.create(PEOPLE.provider, withRaw(body)), expected);
      await expectProblem(() => api.create(PEOPLE.provider, withRaw({ ...body, content: { ...body.content, name: "" }, confirmed: false })), [NAME_REQUIRED, ...expected, CONFIRM]);
    }
  });

  it.each(CASES)("createListing de un atractivo con %s", async (_label, coordinates, expected) => {
    const body = createBody("attraction", { coordinates });
    await expectProblem(() => api.create(PEOPLE.admin, withRaw(body)), expected);
    await expectProblem(() => api.create(PEOPLE.admin, withRaw({ ...body, content: { ...body.content, name: "" }, confirmed: false })), [NAME_REQUIRED, ...expected, CONFIRM]);
  });

  it.each(CASES)("saveListingDraft con %s", async (_label, coordinates, expected) => {
    const { listingId } = await insertListing(owner, world, { name: "Borrador", status: "draft", coordinates: A });
    const body = saveBody("establishment", { coordinates });
    await expectProblem(() => api.save(PEOPLE.provider, listingId, withRaw(body)), expected);
    await expectProblem(() => api.save(PEOPLE.provider, listingId, withRaw({ content: { ...body.content, name: "" } })), [NAME_REQUIRED, ...expected, CONFIRM]);
  });

  it.each(CASES)("setAttractionCoordinates con %s", async (_label, coordinates, expected) => {
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction", coordinates: A });
    await expectProblem(() => api.set(PEOPLE.admin, listingId, withRaw(setBody(coordinates))), expected);
    await expectProblem(() => api.set(PEOPLE.admin, listingId, withRaw({ coordinates, otro: 1 })), [...expected, { field: "otro", code: "unknown_field", message: "Este dato no se reconoce." }, CONFIRM]);
  });

  it("setAttractionCoordinates sin la clave, con un cuerpo que no es objeto y con campos desconocidos", async () => {
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction", coordinates: A });
    const required = { field: "coordinates", code: "required", message: "Faltan las coordenadas." };
    await expectProblem(() => api.set(PEOPLE.admin, listingId, { confirmed: true }), [required]);
    await expectProblem(() => api.set(PEOPLE.admin, listingId, {}), [required, CONFIRM]);
    for (const body of ["no es json", "[]", "5", "null", '"texto"', ""]) {
      await expectProblem(() => api.set(PEOPLE.admin, listingId, body), [{ field: "body", code: "invalid_json", message: "La solicitud no tiene un formato válido." }]);
    }
    await expectProblem(() => api.set(PEOPLE.admin, listingId, { ...setBody(B), latitude: 1 }), [{ field: "latitude", code: "unknown_field", message: "Este dato no se reconoce." }]);
  });

  // D-262 (fila 5): desde F043 el atractivo rechaza la clave y el establecimiento la admite.
  it("recommendedListingIds no se admite en un atractivo; un establecimiento con la lista vacía se crea sin recomendaciones (F043)", async () => {
    const notAllowed = [{ field: "recommendedListingIds", code: "not_allowed", message: "Este dato no corresponde a un atractivo." }];
    await expectProblem(() => api.create(PEOPLE.admin, createBody("attraction", { recommendedListingIds: [] })), notAllowed);
    const created = await ok(await api.create(PEOPLE.provider, createBody("establishment", { recommendedListingIds: [] })), 201, "ManagedListing");
    expect(created.working.content).not.toHaveProperty("recommendations");
  });
});

describe("criterio 8: sin límite de territorio", () => {
  const POINTS: [string, Point][] = [["B", B], ["máximos", { latitude: 90, longitude: 180 }], ["mínimos", { latitude: -90, longitude: -180 }], ["cero", { latitude: 0, longitude: 0 }], ["con muchos decimales", { latitude: 5.068912345678912, longitude: -0.0000001 }]];

  it.each(POINTS)("%s: crear, guardar y poner devuelven los mismos números", async (_label, point) => {
    for (const kind of PROVIDER_KINDS) {
      const created = await ok(await api.create(PEOPLE.provider, createBody(kind, { coordinates: point })), 201, "ManagedListing");
      expect(created.working.content.coordinates).toEqual(point);
      expect(await pointOf(owner, created.id, "draft")).toEqual(point);
      await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, { coordinates: null })), 200, "ManagedListing");
      const saved = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, { coordinates: point })), 200, "ManagedListing");
      expect(saved.working.content.coordinates).toEqual(point);
      expect(await pointOf(owner, created.id, "draft")).toEqual(point);
      expect((await json(await api.managed(PEOPLE.provider, created.id))).working.content.coordinates).toEqual(point);
    }
    const attraction = await ok(await api.create(PEOPLE.admin, createBody("attraction", { coordinates: point })), 201, "ManagedListing");
    expect(attraction.published.content.coordinates).toEqual(point);
    expect(await pointOf(owner, attraction.id, "published")).toEqual(point);
    await ok(await api.set(PEOPLE.admin, attraction.id, setBody(null)), 200, "ManagedListing");
    const set = await ok(await api.set(PEOPLE.admin, attraction.id, setBody(point)), 200, "ManagedListing");
    expect(set.published.content.coordinates).toEqual(point);
    expect(await pointOf(owner, attraction.id, "published")).toEqual(point);
    expect((await json(await api.published(PEOPLE.visitor, attraction.id))).coordinates).toEqual(point);
  });
});

// Ficha publicada del prestador con una segunda versión en el estado pedido.
async function publishedWith(published: Point | null, next?: { status: Status; coordinates: Point | null }, kind: Kind = "establishment") {
  const name = unique("Publicada");
  const listing = await insertListing(owner, world, { name, kind, coordinates: published });
  const versionId = next ? await insertVersion(owner, world, { listingId: listing.listingId, number: 2, status: next.status, name, coordinates: next.coordinates, kind }) : null;
  return { ...listing, nextVersionId: versionId! };
}

describe("criterio 13: getReview", () => {
  const rows: [string, Point | null, Point | null, boolean][] = [
    ["cambian las dos", B, A, true],
    ["cambia solo la latitud", A, { ...A, latitude: 6 }, true],
    ["cambia solo la longitud", A, { ...A, longitude: -76 }, true],
    ["no cambian", A, A, false],
    ["se agregan", null, A, true],
    ["se quitan", A, null, true],
    ["ninguna tiene", null, null, false],
  ];
  it.each(rows)("%s", async (_label, published, proposed, changed) => {
    const { nextVersionId } = await publishedWith(published, { status: "pending", coordinates: proposed });
    const review = await ok(await api.review(PEOPLE.admin, nextVersionId), 200, "Review");
    for (const [version, point] of [[review.proposed, proposed], [review.published, published]] as const) {
      if (point) expect(version.content.coordinates).toEqual(point);
      else expect(version.content).not.toHaveProperty("coordinates");
    }
    expect(review.changedFields).toEqual(changed ? ["coordinates"] : []);
  });

  it("en la primera revisión, coordinates figura solo si la versión las tiene", async () => {
    const con = await insertListing(owner, world, { name: "Primera Con", status: "pending", coordinates: A });
    const sin = await insertListing(owner, world, { name: "Primera Sin", status: "pending" });
    expect((await json(await api.review(PEOPLE.admin, con.versionId))).changedFields).toContain("coordinates");
    expect((await json(await api.review(PEOPLE.admin, sin.versionId))).changedFields).not.toContain("coordinates");
  });
});

describe("criterio 14: la publicada no cambia hasta aprobar", () => {
  const rows: [string, Point | null, Point | null][] = [["de B a A", B, A], ["sin coordenadas a A", null, A], ["de B a ninguna", B, null]];
  it.each(rows)("%s", async (_label, before, after) => {
    const { listingId, versionId, nextVersionId } = await publishedWith(before, { status: "pending", coordinates: after });
    const view = async () => {
      const visitor = await ok(await api.published(PEOPLE.visitor, listingId), 200, "PublicListingDetail");
      const managed = await ok(await api.managed(PEOPLE.provider, listingId), 200, "ManagedListing");
      return [visitor.coordinates, managed.published.content.coordinates ?? null];
    };
    expect(await view()).toEqual([before, before]);
    const approved = await ok(await api.approve(PEOPLE.admin, nextVersionId), 200, "ManagedListing");
    expect(approved.published.content.coordinates ?? null).toEqual(after);
    expect(await view()).toEqual([after, after]);
    const versions = await versionRows(owner, listingId);
    expect(versions.find((v) => v.id === versionId)).toMatchObject({ status: "superseded", latitude: before?.latitude ?? null, longitude: before?.longitude ?? null });
    expect(await pointOf(owner, listingId, "published")).toEqual(after);
  });
});

describe("criterio 15: rechazar", () => {
  it("conserva las publicadas, muestra el motivo y el borrador nuevo copia las de la versión rechazada", async () => {
    const { listingId, nextVersionId } = await publishedWith(B, { status: "pending", coordinates: A });
    await ok(await api.reject(PEOPLE.admin, nextVersionId), 200, "ManagedListing");
    expect((await json(await api.published(PEOPLE.visitor, listingId))).coordinates).toEqual(B);
    const mine = await ok(await api.managed(PEOPLE.provider, listingId), 200, "ManagedListing");
    expect(mine.lastRejection.reason).toBe("Motivo ficticio.");
    const draft = await ok(await api.save(PEOPLE.provider, listingId, saveBody("establishment")), 200, "ManagedListing");
    expect(draft.working.status).toBe("draft");
    expect(draft.working.content.coordinates).toEqual(A);
    expect(await pointOf(owner, listingId, "draft")).toEqual(A);
    expect(await pointOf(owner, listingId, "published")).toEqual(B);
  });
});

describe("criterio 16: conservar, reemplazar y quitar al guardar el borrador", () => {
  const C = { latitude: 1.5, longitude: 2.5 };
  const modes: [string, Record<string, unknown>, (start: Point) => Point | null][] = [
    ["sin la clave", {}, (start) => start],
    ["con un objeto", { coordinates: C }, () => C],
    ["con null", { coordinates: null }, () => null],
  ];
  for (const kind of PROVIDER_KINDS) {
    describe(kind, () => {
      it.each(modes)("borrador abierto %s", async (_label, extra, expected) => {
        const { listingId } = await publishedWith(B, { status: "draft", coordinates: A }, kind);
        const saved = await ok(await api.save(PEOPLE.provider, listingId, saveBody(kind, extra)), 200, "ManagedListing");
        expect(saved.working.content.coordinates ?? null).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "draft")).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "published")).toEqual(B);
        expect(await versionRows(owner, listingId)).toHaveLength(2);
      });

      it.each(modes)("borrador creado desde la publicada %s", async (_label, extra, expected) => {
        const { listingId } = await publishedWith(A, undefined, kind);
        const saved = await ok(await api.save(PEOPLE.provider, listingId, saveBody(kind, extra)), 200, "ManagedListing");
        expect(saved.working.content.coordinates ?? null).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "draft")).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "published")).toEqual(A);
      });

      it.each(modes)("borrador creado desde la rechazada %s", async (_label, extra, expected) => {
        const { listingId } = await publishedWith(B, { status: "rejected", coordinates: A }, kind);
        const saved = await ok(await api.save(PEOPLE.provider, listingId, saveBody(kind, extra)), 200, "ManagedListing");
        expect(saved.working.content.coordinates ?? null).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "draft")).toEqual(expected(A));
        expect(await pointOf(owner, listingId, "published")).toEqual(B);
      });

      it.each(modes)("borrador creado desde una rechazada nunca publicada %s", async (_label, extra, expected) => {
        const { listingId } = await insertListing(owner, world, { name: unique("Rechazada"), kind, status: "rejected", coordinates: A });
        await ok(await api.save(PEOPLE.provider, listingId, saveBody(kind, extra)), 200, "ManagedListing");
        expect(await pointOf(owner, listingId, "draft")).toEqual(expected(A));
      });

      it.each(modes)("sobre una pendiente %s responde 409 sin escrituras", async (_label, extra) => {
        const { listingId } = await publishedWith(B, { status: "pending", coordinates: A }, kind);
        const before = await snapshotAll(owner);
        const response = await api.save(PEOPLE.provider, listingId, saveBody(kind, extra));
        expect([response.status, (await json(response)).code]).toEqual([409, "invalid_state_transition"]);
        expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
      });
    });
  }
});

describe("criterio 17: getPublishedListing solo con las coordenadas publicadas", () => {
  const HIDDEN = { latitude: 12.345678, longitude: -98.765432 };
  for (const kind of ["attraction", "establishment", "route_experience"] as const) {
    it.each([["con coordenadas", A], ["sin coordenadas", null]] as const)(`${kind} %s incluye siempre la clave`, async (_label, point) => {
      const { listingId } = await publishedWith(point, undefined, kind);
      const body = await ok(await api.published(PEOPLE.visitor, listingId), 200, "PublicListingDetail");
      expect(body).toHaveProperty("coordinates", point);
    });
  }

  for (const kind of PROVIDER_KINDS) {
    it.each(["draft", "pending", "rejected"] as const)(`${kind}: con una versión %s con otras coordenadas, el cuerpo no las contiene`, async (status) => {
      for (const point of [A, null]) {
        const { listingId } = await publishedWith(point, { status, coordinates: HIDDEN }, kind);
        const response = await api.published(PEOPLE.visitor, listingId);
        const text = await response.clone().text();
        expect((await json(response)).coordinates).toEqual(point);
        for (const value of ["12.345678", "98.765432"]) expect(text).not.toContain(value);
      }
    });
  }
});

describe("criterio 19: el enlace de Google Maps sigue obligatorio", () => {
  for (const kind of PROVIDER_KINDS) {
    it(`${kind}: el borrador se guarda sin enlace y no se envía a revisión`, async () => {
      const created = await ok(await api.create(PEOPLE.provider, createBody(kind, { coordinates: A })), 201, "ManagedListing");
      await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, { coordinates: A, mapsUrl: "" })), 200, "ManagedListing");
      const response = await api.submit(PEOPLE.provider, created.id);
      const body = await json(response);
      expect(response.status).toBe(422);
      expect(body.errors).toEqual([{ field: "mapsUrl", code: "required", message: "El enlace de Google Maps es obligatorio." }]);
      expect(await versionRows(owner, created.id)).toMatchObject([{ status: "draft", latitude: A.latitude, longitude: A.longitude }]);
    });
  }

  it.each([[""], [undefined]])("un atractivo con coordenadas y mapsUrl %s no se crea", async (mapsUrl) => {
    await expectProblem(() => api.create(PEOPLE.admin, createBody("attraction", { coordinates: A, mapsUrl })), [
      { field: "mapsUrl", code: "required", message: "El enlace de Google Maps es obligatorio." },
    ]);
  });
});

describe("criterio 25: atractivo creado con coordenadas", () => {
  it("queda publicado con ellas, sin versión de trabajo, y el visitante las ve", async () => {
    const created = await ok(await api.create(PEOPLE.admin, createBody("attraction", { coordinates: A })), 201, "ManagedListing");
    expect(created).toMatchObject({ displayStatus: "published", working: null });
    expect(created.published.content.coordinates).toEqual(A);
    const visitor = await ok(await api.published(PEOPLE.visitor, created.id), 200, "PublicListingDetail");
    expect(visitor.coordinates).toEqual(A);
  });

  it.each([["sin la clave", {}], ["con null", { coordinates: null }]])("%s no lleva la clave en content", async (_label, extra) => {
    const created = await ok(await api.create(PEOPLE.admin, createBody("attraction", extra)), 201, "ManagedListing");
    expect(created.published.content).not.toHaveProperty("coordinates");
    expect(await pointOf(owner, created.id, "published")).toBeNull();
  });
});

describe("criterio 26: setAttractionCoordinates", () => {
  const row = async (versionId: string) => (await owner.query("select * from app.listing_versions where id = $1", [versionId])).rows[0] as Record<string, unknown>;

  it.each([["poner", null, A], ["cambiar", A, B], ["quitar", B, null]] as const)("%s solo cambia las coordenadas y deja traza", async (_label, start, next) => {
    const { listingId, versionId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction", coordinates: start });
    await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, 'listings/x/foto.jpg', 'image/jpeg', 100, 1)", [versionId]);
    const before = await snapshotAll(owner);
    const rowBefore = await row(versionId);
    const now = new Date(Date.now() + 60_000);
    clock = () => now;
    const body = await ok(await api.set(PEOPLE.admin, listingId, setBody(next)), 200, "ManagedListing");
    expect(body).toMatchObject({ id: listingId, kind: "attraction", displayStatus: "published", working: null });
    expect(body.published.id).toBe(versionId);
    expect(body.published.content.coordinates ?? null).toEqual(next);
    expect(body.published.photos).toHaveLength(1);
    expect(changedTables(before, await snapshotAll(owner))).toEqual(["audit_events", "listing_versions"]);
    expect(await row(versionId)).toEqual({ ...rowBefore, latitude: next?.latitude ?? null, longitude: next?.longitude ?? null, updated_at: now });
    expect(await versionRows(owner, listingId)).toHaveLength(1);
    expect((await json(await api.published(PEOPLE.visitor, listingId))).coordinates).toEqual(next);
    const events = (await owner.query("select * from app.audit_events")).rows;
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "listing.coordinates_updated", actor_account_id: world.adminId, actor_role: "admin", entity_type: "listing", entity_id: listingId, occurred_at: now,
    });
  });

  it("el administrador principal también puede", async () => {
    const principal = TEST_PRINCIPAL_ADMIN_ID;
    await owner.query(
      `insert into app.accounts (telegram_user_id, telegram_display_name, consent_notice_version, consent_accepted_at, consent_channel)
       select $1, 'Principal Ficticio', version, now(), 'bot' from app.privacy_notice_versions where is_current`,
      [principal],
    );
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    await ok(await api.set(principal, listingId, setBody(A)), 200, "ManagedListing");
  });
});

describe("criterio 27: confirmación y guardados repetidos", () => {
  it.each([["sin confirmed", {}], ["con false", { confirmed: false }], ["con texto", { confirmed: "true" }]])("%s responde 422", async (_label, extra) => {
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction", coordinates: A });
    await expectProblem(() => api.set(PEOPLE.admin, listingId, { coordinates: B, ...extra }), [CONFIRM]);
    await expectProblem(() => api.set(PEOPLE.admin, listingId, { coordinates: null, ...extra }), [CONFIRM]);
  });

  it("repetir los mismos valores, o quitar cuando no hay, responde 200 y deja un evento más", async () => {
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    let events = 0;
    for (const coordinates of [null, A, A, null, null]) {
      await ok(await api.set(PEOPLE.admin, listingId, setBody(coordinates)), 200, "ManagedListing");
      expect((await owner.query("select count(*)::int as n from app.audit_events")).rows[0].n).toBe(++events);
      expect(await pointOf(owner, listingId, "published")).toEqual(coordinates);
    }
  });

  it("dos peticiones simultáneas con pares distintos responden 200 y queda entero uno de los dos", async () => {
    const { listingId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    for (let i = 0; i < 10; i++) {
      const responses = await Promise.all([api.set(PEOPLE.admin, listingId, setBody(A)), api.set(PEOPLE.adminB, listingId, setBody(B), secondDb)]);
      expect(responses.map((r) => r.status)).toEqual([200, 200]);
      expect([A, B]).toContainEqual(await pointOf(owner, listingId, "published"));
    }
    expect((await owner.query("select count(*)::int as n from app.audit_events")).rows[0].n).toBe(20);
  });
});

// ---- Acceso ----------------------------------------------------------------------------------------------------

const tampered = () => ({ authorization: `tma ${signInitData({ userId: PEOPLE.admin, tamperUserId: PEOPLE.adminB })}` });
const expired = () => ({ authorization: `tma ${signInitData({ userId: PEOPLE.admin, authDate: Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 30 })}` });
const INVALID: [string, () => Who][] = [["sin cabecera", () => null], ["firma alterada", tampered], ["initData vencido", expired]];
const DENIED: [string, number, string][] = [
  ["sin cuenta", PEOPLE.noAccount, "consent_required"],
  ["aviso anterior (administrador)", PEOPLE.oldNotice, "consent_required"],
  ["sin rol", PEOPLE.visitor, "forbidden"],
  ["registro pendiente", PEOPLE.pending, "forbidden"],
  ["prestador dueño", PEOPLE.provider, "forbidden"],
  ["prestador no dueño", PEOPLE.providerB, "forbidden"],
  ["administrador revocado", PEOPLE.revoked, "forbidden"],
];

describe("criterio 28: acceso a setAttractionCoordinates", () => {
  const identifiers = async () => {
    const attraction = await insertListing(owner, world, { name: "Atractivo", kind: "attraction", coordinates: A });
    const provider = await insertListing(owner, world, { name: "Del Prestador", coordinates: A });
    return [attraction.listingId, provider.listingId, UNKNOWN, MALFORMED];
  };
  const expectSame = async (who: () => Who, status: number, code: string) => {
    const ids = await identifiers();
    const before = await snapshotAll(owner);
    for (const id of ids) {
      for (const body of [setBody(B), {}]) {
        const response = await api.set(who(), id, body);
        expect([response.status, (await json(response)).code], id).toEqual([status, code]);
      }
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  };

  it.each(INVALID)("%s: 401", async (_label, who) => expectSame(who, 401, "unauthenticated"));
  it.each(DENIED)("%s: 403", async (_label, user, code) => expectSame(() => user, 403, code));
});

describe("criterio 29: administrador con otro identificador u otra ficha", () => {
  const bodies = [setBody(B), setBody(null), {}, "no es json"];

  it.each([["inexistente", UNKNOWN], ["mal formado", MALFORMED]])("identificador %s: 404", async (_label, id) => {
    const before = await snapshotAll(owner);
    for (const body of bodies) {
      const response = await api.set(PEOPLE.admin, id, body);
      const problem = await json(response);
      expect([response.status, problem.code, problem.detail]).toEqual([404, "not_found", "No encontramos esa ficha."]);
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });

  for (const kind of PROVIDER_KINDS) {
    it.each(["draft", "pending", "published", "rejected"] as const)(`${kind} en estado %s: 403 aunque el cuerpo sea inválido`, async (status) => {
      const { listingId } = await insertListing(owner, world, { name: "Del Prestador", kind, status, coordinates: A });
      const before = await snapshotAll(owner);
      for (const body of bodies) {
        const response = await api.set(PEOPLE.admin, listingId, body);
        expect([response.status, (await json(response)).code]).toEqual([403, "forbidden"]);
      }
      expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    });
  }
});

describe("criterio 30: coordenadas con createListing y saveListingDraft", () => {
  it.each(["draft", "published", "rejected"] as const)("el prestador B no guarda en una ficha %s del prestador A, ni el administrador", async (status) => {
    const { listingId } = await insertListing(owner, world, { name: "De A", status, coordinates: A });
    const before = await snapshotAll(owner);
    for (const user of [PEOPLE.providerB, PEOPLE.admin]) {
      const response = await api.save(user, listingId, saveBody("establishment", { coordinates: B }));
      expect([response.status, (await json(response)).code]).toEqual([403, "forbidden"]);
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });

  const rows: [string, () => Who, number, string][] = [
    ...INVALID.map(([label, who]): [string, () => Who, number, string] => [label, who, 401, "unauthenticated"]),
    ["sin cuenta", () => PEOPLE.noAccount, 403, "consent_required"],
    ["aviso anterior", () => PEOPLE.oldNotice, 403, "consent_required"],
    ["sin rol", () => PEOPLE.visitor, 403, "forbidden"],
    ["registro pendiente", () => PEOPLE.pending, 403, "forbidden"],
    ["administrador revocado", () => PEOPLE.revoked, 403, "forbidden"],
  ];
  it.each(rows)("%s no crea ni guarda", async (_label, who, status, code) => {
    const { listingId } = await insertListing(owner, world, { name: "De A", status: "draft", coordinates: A });
    const before = await snapshotAll(owner);
    const calls = [
      () => api.create(who(), createBody("establishment", { coordinates: B })),
      () => api.create(who(), createBody("attraction", { coordinates: B })),
      () => api.save(who(), listingId, saveBody("establishment", { coordinates: B })),
    ];
    for (const call of calls) {
      const response = await call();
      expect([response.status, (await json(response)).code]).toEqual([status, code]);
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });

  it("un prestador no crea un atractivo con coordenadas", async () => {
    const before = await snapshotAll(owner);
    const response = await api.create(PEOPLE.provider, createBody("attraction", { coordinates: A }));
    expect([response.status, (await json(response)).code]).toEqual([403, "forbidden"]);
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });
});
