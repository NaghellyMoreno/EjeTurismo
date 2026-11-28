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
  submitListingForReviewHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { validateSchema } from "../helpers/openapi";
import {
  addVersion, insertListing, MUNICIPALITY_NAME, PEOPLE, places, seedWorld, stored, storedOfVersion, unpublish, type Kind, type World,
} from "../helpers/recommendations";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F043, criterios 2, 5, 7, 9, 13 a 16, 18, 20, 23 y 24: recomendaciones por la API.
vi.mock("next/server", () => ({ after: () => undefined }));

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const BASE = "http://localhost/api/v1";

let owner: Pool;
let world: World;
const db = appDb();
const secondDb = appDb();
const depsFor = (database: typeof db): Deps => ({ config: () => testConfig(), db: () => database, now: () => new Date(), send: async () => undefined });
const deps = depsFor(db);

type Who = number | null | { authorization: string };
const headersOf = (who: Who): Record<string, string> =>
  who === null ? {} : typeof who === "number" ? tma(signInitData({ userId: who })) : { Authorization: who.authorization };
const request = (method: string, path: string, who: Who, body?: unknown) =>
  new Request(`${BASE}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headersOf(who) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });

const api = {
  create: (who: Who, body: unknown) => createListingHandler(deps)(request("POST", "/managed-listings", who, body)),
  save: (who: Who, id: string, body: unknown, database = db) =>
    saveListingDraftHandler(depsFor(database))(request("PUT", `/managed-listings/${id}/draft`, who, body), params({ listingId: id })),
  submit: (who: Who, id: string) =>
    submitListingForReviewHandler(deps)(request("POST", `/managed-listings/${id}/submission`, who, { confirmed: true, thirdPartyAuthorizationDeclared: true }), params({ listingId: id })),
  managed: (who: Who, id: string) => getManagedListingHandler(deps)(request("GET", `/managed-listings/${id}`, who), params({ listingId: id })),
  review: (who: Who, versionId: string) => getReviewHandler(deps)(request("GET", `/reviews/${versionId}`, who), params({ versionId })),
  approve: (who: Who, versionId: string) =>
    approveListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/approval`, who, { confirmed: true }), params({ versionId })),
  reject: (who: Who, versionId: string) =>
    rejectListingVersionHandler(deps)(request("POST", `/reviews/${versionId}/rejection`, who, { confirmed: true, reason: "Motivo ficticio." }), params({ versionId })),
  published: (who: Who, id: string) => getPublishedListingHandler(deps)(request("GET", `/public/listings/${id}`, who), params({ listingId: id })),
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
const list = (ids: unknown) => ({ recommendedListingIds: ids });

// Tres lugares publicados de los tres tipos, dos de ellos de otro prestador.
async function threePlaces() {
  const attraction = await insertListing(owner, world, { name: "Mirador Recomendado", kind: "attraction" });
  const establishment = await insertListing(owner, world, { name: "Café Recomendado", providerId: world.providerBId });
  const route = await insertListing(owner, world, { name: "Caminata Recomendada", kind: "route_experience", providerId: world.providerBId });
  return [
    { id: attraction.listingId, kind: "attraction", name: "Mirador Recomendado" },
    { id: establishment.listingId, kind: "establishment", name: "Café Recomendado" },
    { id: route.listingId, kind: "route_experience", name: "Caminata Recomendada" },
  ] as const;
}
const viewOf = (items: readonly { id: string; kind: string; name: string }[]) =>
  items.map((item, index) => ({
    position: index + 1,
    place: { id: item.id, kind: item.kind, name: item.name, municipality: { id: world.municipalityId, name: MUNICIPALITY_NAME } },
    isPublished: true,
  }));
const idsOf = (version: any): string[] => (version.content.recommendations ?? []).map((r: any) => r.place.id);

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await resetDb(owner);
  await owner.end();
  await db.destroy();
  await secondDb.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  world = await seedWorld(owner);
});

describe("criterio 2: guardar y devolver la lista", () => {
  it.each(PROVIDER_KINDS)("%s: crear con una lista, reemplazarla, vaciarla y aceptar mayúsculas", async (kind) => {
    const [a, b, c] = await threePlaces();
    const created = await ok(await api.create(PEOPLE.provider, createBody(kind, list([c.id, a.id]))), 201, "ManagedListing");
    expect(created.working.content.recommendations).toEqual(viewOf([c, a]));
    expect(await stored(owner, created.id, "draft")).toEqual([c.id, a.id]);

    const saved = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, list([b.id, c.id, a.id]))), 200, "ManagedListing");
    expect(saved.working.content.recommendations).toEqual(viewOf([b, c, a]));
    expect(await storedOfVersion(owner, saved.working.id)).toEqual([b, c, a].map((p, i) => ({ position: i + 1, id: p.id })));
    expect((await ok(await api.managed(PEOPLE.provider, created.id), 200, "ManagedListing")).working.content.recommendations).toEqual(viewOf([b, c, a]));

    const emptied = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, list([]))), 200, "ManagedListing");
    expect(emptied.working.content).not.toHaveProperty("recommendations");
    expect(await stored(owner, created.id, "draft")).toEqual([]);

    const upper = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, list([a.id.toUpperCase()]))), 200, "ManagedListing");
    expect(upper.working.content.recommendations).toEqual(viewOf([a]));
  });
});

// ---- Rechazos ------------------------------------------------------------------------------------------------------

type Expected = { field: string; code: string; message: string };
const FIELD = "recommendedListingIds";
const item = (index: number, code: string, message: string): Expected => ({ field: `${FIELD}[${index}]`, code, message });
const INVALID_LIST: Expected = { field: FIELD, code: "invalid", message: "Las recomendaciones no son válidas." };
const TOO_MANY: Expected = { field: FIELD, code: "too_many", message: "Puedes recomendar hasta 10 lugares." };
const BAD = (n: number) => item(n, "invalid", "Ese lugar no es válido.");
const DUPLICATE = (n: number) => item(n, "duplicate_item", "Ese lugar ya está en tus recomendaciones.");
const SELF = (n: number) => item(n, "self_reference", "Una ficha no puede recomendarse a sí misma.");
const NOT_FOUND = (n: number) => item(n, "not_found", "Ese lugar no existe.");
const NOT_PUBLISHED = (n: number) => item(n, "not_published", "Ese lugar no está publicado.");
const NAME_REQUIRED: Expected = { field: "name", code: "required", message: "El nombre es obligatorio." };
const CONFIRM: Expected = { field: "confirmed", code: "confirmation_required", message: "Debes confirmar la operación para continuar." };
const NO_MUNICIPALITY: Expected = { field: "municipalityId", code: "not_found", message: "El municipio elegido ya no existe. Actualiza la pantalla." };
const NO_CATEGORY: Expected = { field: "categoryId", code: "not_found", message: "La categoría elegida ya no existe. Actualiza la pantalla." };

const sorted = (errors: { field: string }[]) => [...errors].sort((a, b) => a.field.localeCompare(b.field));
async function expectProblem(send: () => Promise<Response>, expected: Expected[]) {
  const before = await snapshotAll(owner);
  const response = await send();
  const body = await json(response);
  expect([response.status, body.code]).toEqual([422, "validation_failed"]);
  expect(validateSchema("Problem", body)).toEqual([]);
  expect(sorted(body.errors)).toEqual(sorted(expected));
  expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
}

// createListing y saveListingDraft de los dos tipos, solos y reunidos con los demás errores de su etapa.
async function rejects(ids: (kind: ProviderKind) => unknown, expected: Expected[], stage: "form" | "references") {
  for (const kind of PROVIDER_KINDS) {
    const { listingId } = await insertListing(owner, world, { name: unique("Borrador"), kind, status: "draft" });
    const extra = list(ids(kind));
    await expectProblem(() => api.create(PEOPLE.provider, createBody(kind, extra)), expected);
    await expectProblem(() => api.save(PEOPLE.provider, listingId, saveBody(kind, extra)), expected);
    const body =
      stage === "form"
        ? { kind, content: content(kind, { ...extra, name: "" }), confirmed: false }
        : { kind, content: content(kind, { ...extra, municipalityId: UNKNOWN, categoryId: UNKNOWN }), confirmed: true };
    const together = stage === "form" ? [NAME_REQUIRED, ...expected, CONFIRM] : [NO_MUNICIPALITY, NO_CATEGORY, ...expected];
    await expectProblem(() => api.create(PEOPLE.provider, body), together);
    await expectProblem(() => api.save(PEOPLE.provider, listingId, { content: body.content, confirmed: body.confirmed }), together);
  }
}

describe("criterio 5: errores de forma", () => {
  it.each([["null", null], ["un texto", "abc"], ["un objeto", { id: UNKNOWN }], ["un número", 3]])("%s no es una lista", async (_label, value) => {
    await rejects(() => value, [INVALID_LIST], "form");
  });

  it.each([["un texto", "abc"], ["un número", 7], ["null", null], ["un objeto", {}], ["un texto vacío", ""]])("un elemento que es %s", async (_label, value) => {
    const [a] = await threePlaces();
    await rejects(() => [a.id, value], [BAD(1)], "form");
  });

  it("cada repetición, sin distinguir mayúsculas", async () => {
    const [a, b] = await threePlaces();
    await rejects(() => [a.id, b.id, a.id, a.id.toUpperCase()], [DUPLICATE(2), DUPLICATE(3)], "form");
  });
});

describe("criterio 5: errores de referencias", () => {
  it("un identificador inexistente", async () => {
    const [a] = await threePlaces();
    await rejects(() => [a.id, UNKNOWN], [NOT_FOUND(1)], "references");
  });

  it.each(["draft", "pending", "rejected"] as const)("una ficha en %s sin versión publicada", async (status) => {
    const [a] = await threePlaces();
    const hidden = await insertListing(owner, world, { name: "Sin Publicar", status, providerId: world.providerBId });
    await rejects(() => [hidden.listingId, a.id], [NOT_PUBLISHED(0)], "references");
  });

  it("reúne los errores de varios elementos", async () => {
    const hidden = await insertListing(owner, world, { name: "Sin Publicar", status: "draft" });
    await rejects(() => [UNKNOWN, hidden.listingId], [NOT_FOUND(0), NOT_PUBLISHED(1)], "references");
  });

  for (const kind of PROVIDER_KINDS) {
    it.each(["draft", "published", "rejected"] as const)(`${kind}: la propia ficha en %s, también en mayúsculas`, async (status) => {
      const [a] = await threePlaces();
      const own = await insertListing(owner, world, { name: "Propia", kind, status });
      for (const self of [own.listingId, own.listingId.toUpperCase()]) {
        await expectProblem(() => api.save(PEOPLE.provider, own.listingId, saveBody(kind, list([a.id, self]))), [SELF(1)]);
        await expectProblem(() => api.save(PEOPLE.provider, own.listingId.toUpperCase(), saveBody(kind, list([self]))), [SELF(0)]);
        await expectProblem(
          () => api.save(PEOPLE.provider, own.listingId, saveBody(kind, { ...list([self]), municipalityId: UNKNOWN })),
          [SELF(0), NO_MUNICIPALITY],
        );
      }
    });
  }
});

describe("criterio 7: máximo 10", () => {
  it.each(PROVIDER_KINDS)("%s: acepta 10 y rechaza 11 con un único error", async (kind) => {
    const ids = await places(owner, world, 11);
    const created = await ok(await api.create(PEOPLE.provider, createBody(kind, list(ids.slice(0, 10)))), 201, "ManagedListing");
    expect(created.working.content.recommendations.map((r: any) => r.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const saved = await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind, list(ids.slice(1)))), 200, "ManagedListing");
    expect(idsOf(saved.working)).toEqual(ids.slice(1));
    expect(await stored(owner, created.id, "draft")).toEqual(ids.slice(1));
    // Con repetidos o elementos no válidos sigue siendo el único error del campo.
    for (const eleven of [ids, [...ids.slice(0, 9), ids[0], "abc"]]) {
      await expectProblem(() => api.create(PEOPLE.provider, createBody(kind, list(eleven))), [TOO_MANY]);
      await expectProblem(() => api.save(PEOPLE.provider, created.id, saveBody(kind, list(eleven))), [TOO_MANY]);
    }
  });
});

describe("criterio 9: un lugar que dejó de estar publicado", () => {
  it.each(PROVIDER_KINDS)("%s: el envío se rechaza con su índice guardado, junto con lo que falte", async (kind) => {
    const [a, b, c] = await threePlaces();
    const created = await ok(await api.create(PEOPLE.provider, createBody(kind, { ...list([a.id, b.id, c.id]), description: "" })), 201, "ManagedListing");
    await unpublish(owner, b.id);
    await expectProblem(() => api.submit(PEOPLE.provider, created.id), [NOT_PUBLISHED(1), { field: "description", code: "required", message: "La descripción es obligatoria." }]);
    await ok(await api.save(PEOPLE.provider, created.id, saveBody(kind)), 200, "ManagedListing");
    await unpublish(owner, c.id);
    await expectProblem(() => api.submit(PEOPLE.provider, created.id), [NOT_PUBLISHED(1), NOT_PUBLISHED(2)]);
    expect((await owner.query("select status from app.listing_versions where listing_id = $1", [created.id])).rows).toEqual([{ status: "draft" }]);
    expect(await stored(owner, created.id, "draft")).toEqual([a.id, b.id, c.id]);
  });

  const expectHidden = (version: any, hidden: { id: string; name: string }, kept: { id: string }[]) => {
    expect(idsOf(version)).toEqual(kept.map((p) => p.id));
    expect(version.content.recommendations.map((r: any) => r.position)).toEqual(kept.map((_, i) => i + 1));
  };

  it("las lecturas no entregan su nombre ni su identificador y numeran las demás sin huecos", async () => {
    const [a, b, c] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Con Pendiente", recommendations: [a.id, b.id, c.id] });
    const pending = await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "pending", name: "Con Pendiente", recommendations: [b.id, c.id, a.id] });
    await unpublish(owner, b.id);
    const before = await snapshotAll(owner);

    const managed = await ok(await api.managed(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    expectHidden(managed.published, b, [a, c]);
    expectHidden(managed.working, b, [c, a]);
    const review = await ok(await api.review(PEOPLE.admin, pending), 200, "Review");
    expectHidden(review.proposed, b, [c, a]);
    expectHidden(review.published, b, [a, c]);
    const asAdmin = await ok(await api.managed(PEOPLE.admin, own.listingId), 200, "ManagedListing");
    for (const body of [managed, review, asAdmin]) {
      expect(JSON.stringify(body)).not.toContain(b.id);
      expect(JSON.stringify(body)).not.toContain(b.name);
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  });

  it.each(["published", "rejected"] as const)("el borrador creado desde la %s copia las demás en orden, sin ese lugar", async (source) => {
    const [a, b, c] = await threePlaces();
    const own = await insertListing(owner, world, { name: "De Partida", recommendations: [a.id, b.id, c.id] });
    if (source === "rejected") await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "rejected", name: "De Partida", recommendations: [c.id, b.id, a.id] });
    await unpublish(owner, b.id);
    const saved = await ok(await api.save(PEOPLE.provider, own.listingId, saveBody("establishment")), 200, "ManagedListing");
    const expected = source === "published" ? [a, c] : [c, a];
    expectHidden(saved.working, b, expected);
    expect(await storedOfVersion(owner, saved.working.id)).toEqual(expected.map((p, i) => ({ position: i + 1, id: p.id })));
    expect(await stored(owner, own.listingId, "published")).toEqual([a.id, b.id, c.id]);
  });
});

describe("criterio 13: getReview y changedFields", () => {
  type Pick3 = (ids: string[]) => string[];
  const cases: [string, Pick3, Pick3, boolean][] = [
    ["agregar", ([a]) => [a], ([a, b]) => [a, b], true],
    ["agregar donde no había", () => [], ([a]) => [a], true],
    ["quitar una", ([a, b]) => [a, b], ([a]) => [a], true],
    ["quitar todas", ([a]) => [a], () => [], true],
    ["reemplazar", ([a, b]) => [a, b], ([a, , c]) => [a, c], true],
    ["reordenar", ([a, b]) => [a, b], ([a, b]) => [b, a], true],
    ["conservar", ([a, b]) => [a, b], ([a, b]) => [a, b], false],
    ["sin ninguna", () => [], () => [], false],
  ];
  it.each(cases)("%s", async (_label, before, after, changes) => {
    const ids = (await threePlaces()).map((p) => p.id);
    const own = await insertListing(owner, world, { name: "Revisada", recommendations: before(ids) });
    const pending = await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "pending", name: "Revisada", recommendations: after(ids) });
    const review = await ok(await api.review(PEOPLE.admin, pending), 200, "Review");
    expect(idsOf(review.proposed)).toEqual(after(ids));
    expect(idsOf(review.published)).toEqual(before(ids));
    expect("recommendations" in review.proposed.content).toBe(after(ids).length > 0);
    expect(review.changedFields.includes("recommendations")).toBe(changes);
  });

  it("en una primera revisión cuenta si trae lugares", async () => {
    const [a] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Primera", status: "pending", recommendations: [a.id] });
    const review = await ok(await api.review(PEOPLE.admin, own.versionId), 200, "Review");
    expect(review.proposed.content.recommendations).toEqual(viewOf([a]));
    expect(review.changedFields).toContain("recommendations");
  });

  it("no cuenta que el lugar recomendado cambie de nombre", async () => {
    const [a] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Revisada", recommendations: [a.id] });
    const pending = await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "pending", name: "Revisada", recommendations: [a.id] });
    await unpublish(owner, a.id);
    await addVersion(owner, world, { listingId: a.id, number: 2, status: "published", name: "Mirador Renombrado", kind: "attraction" });
    const review = await ok(await api.review(PEOPLE.admin, pending), 200, "Review");
    expect(review.proposed.content.recommendations[0].place.name).toBe("Mirador Renombrado");
    expect(review.changedFields).not.toContain("recommendations");
  });
});

describe("criterio 14: aprobar", () => {
  it("la publicada queda con la lista aprobada, la anterior conserva la suya y la respuesta pública trae la aprobada", async () => {
    const [a, b, c] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Aprobada", recommendations: [a.id] });
    const saved = await ok(await api.save(PEOPLE.provider, own.listingId, saveBody("establishment", list([c.id, b.id]))), 200, "ManagedListing");
    await ok(await api.submit(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    await ok(await api.approve(PEOPLE.admin, saved.working.id), 200, "ManagedListing");
    const managed = await ok(await api.managed(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    expect(idsOf(managed.published)).toEqual([c.id, b.id]);
    expect(await stored(owner, own.listingId, "published")).toEqual([c.id, b.id]);
    expect(await stored(owner, own.listingId, "superseded")).toEqual([a.id]);
    const open = await ok(await api.published(PEOPLE.visitor, own.listingId), 200, "PublicListingDetail");
    expect(open.recommendations).toEqual(viewOf([c, b]).map((item) => item.place));
  });
});

describe("criterio 15: la publicada no cambia antes de aprobar", () => {
  const cases: [string, number[], number[]][] = [["de R1 a R2", [0], [2, 1]], ["de ninguna a R2", [], [2, 1]], ["de R1 a ninguna", [0, 1], []]];
  it.each(cases)("%s", async (_label, first, second) => {
    const ids = (await threePlaces()).map((p) => p.id);
    const r1 = first.map((i) => ids[i]!);
    const r2 = second.map((i) => ids[i]!);
    const own = await insertListing(owner, world, { name: "Visible", recommendations: r1 });
    const saved = await ok(await api.save(PEOPLE.provider, own.listingId, saveBody("establishment", list(r2))), 200, "ManagedListing");
    expect(idsOf(saved.published)).toEqual(r1);
    await ok(await api.submit(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    const pending = await ok(await api.managed(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    expect([idsOf(pending.published), idsOf(pending.working)]).toEqual([r1, r2]);
    expect(await stored(owner, own.listingId, "published")).toEqual(r1);
    expect(await stored(owner, own.listingId, "pending")).toEqual(r2);
    const approved = await ok(await api.approve(PEOPLE.admin, saved.working.id), 200, "ManagedListing");
    expect(idsOf(approved.published)).toEqual(r2);
    expect(await stored(owner, own.listingId, "published")).toEqual(r2);
  });
});

describe("criterio 16: conservar, reemplazar y vaciar", () => {
  const SOURCES = ["borrador abierto", "desde la publicada", "desde la rechazada"] as const;
  type Source = (typeof SOURCES)[number];
  // Publicada con [a]; según el punto de partida, además un borrador o una rechazada con [b, a].
  async function start(source: Source) {
    const ids = (await threePlaces()).map((p) => p.id);
    const [a, b] = ids as [string, string, string];
    const own = await insertListing(owner, world, { name: "De Partida", recommendations: [a] });
    if (source !== "desde la publicada") {
      await addVersion(owner, world, { listingId: own.listingId, number: 2, status: source === "borrador abierto" ? "draft" : "rejected", name: "De Partida", recommendations: [b, a] });
    }
    return { ids, id: own.listingId, base: source === "desde la publicada" ? [a] : [b, a] };
  }

  for (const source of SOURCES) {
    it.each(["sin la clave", "con lista", "con lista vacía"] as const)(`${source}, %s`, async (mode) => {
      const { ids, id, base } = await start(source);
      const extra = mode === "sin la clave" ? {} : list(mode === "con lista" ? [ids[2], ids[1]] : []);
      const expected = mode === "sin la clave" ? base : mode === "con lista" ? [ids[2]!, ids[1]!] : [];
      const saved = await ok(await api.save(PEOPLE.provider, id, saveBody("establishment", extra)), 200, "ManagedListing");
      expect(idsOf(saved.working)).toEqual(expected);
      expect(await stored(owner, id, "draft")).toEqual(expected);
      expect(await stored(owner, id, "published")).toEqual([ids[0]]);
      expect(idsOf(saved.published)).toEqual([ids[0]]);
    });
  }

  it("sobre una pendiente responde 409 sin escrituras", async () => {
    const [a, b] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Pendiente", status: "pending", recommendations: [a.id] });
    for (const extra of [{}, list([b.id]), list([])]) {
      const before = await snapshotAll(owner);
      const response = await api.save(PEOPLE.provider, own.listingId, saveBody("establishment", extra));
      expect([response.status, (await json(response)).code]).toEqual([409, "invalid_state_transition"]);
      expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    }
  });

  it.each(SOURCES)("dos guardados simultáneos, %s", async (source) => {
    for (let round = 0; round < 5; round++) {
      await resetDb(owner);
      world = await seedWorld(owner);
      const { ids, id } = await start(source);
      const lists = [[ids[2]!, ids[0]!, ids[1]!], [ids[1]!, ids[2]!]];
      const responses = await Promise.all([
        api.save(PEOPLE.provider, id, saveBody("establishment", list(lists[0]))),
        api.save(PEOPLE.provider, id, saveBody("establishment", list(lists[1])), secondDb),
      ]);
      const statuses = responses.map((r) => r.status);
      if (source === "borrador abierto") expect(statuses).toEqual([200, 200]);
      else {
        expect([[200, 200], [200, 409], [409, 200]]).toContainEqual(statuses);
        for (const response of responses.filter((r) => r.status === 409)) expect((await json(response)).code).toBe("invalid_state_transition");
      }
      expect((await owner.query("select count(*)::int as n from app.listing_versions where listing_id = $1 and status = 'draft'", [id])).rows[0].n).toBe(1);
      expect(lists.filter((_, i) => statuses[i] === 200)).toContainEqual(await stored(owner, id, "draft"));
    }
  });
});

describe("criterio 18: rechazar", () => {
  it("conserva la publicada, informa el motivo y el borrador nuevo copia la rechazada", async () => {
    const [a, b, c] = await threePlaces();
    const own = await insertListing(owner, world, { name: "Rechazable", recommendations: [a.id] });
    const saved = await ok(await api.save(PEOPLE.provider, own.listingId, saveBody("establishment", list([c.id, b.id]))), 200, "ManagedListing");
    await ok(await api.submit(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    await ok(await api.reject(PEOPLE.admin, saved.working.id), 200, "ManagedListing");
    expect(await stored(owner, own.listingId, "published")).toEqual([a.id]);
    const managed = await ok(await api.managed(PEOPLE.provider, own.listingId), 200, "ManagedListing");
    expect(managed.lastRejection.reason).toBe("Motivo ficticio.");
    expect([idsOf(managed.published), idsOf(managed.working)]).toEqual([[a.id], [c.id, b.id]]);
    const draft = await ok(await api.save(PEOPLE.provider, own.listingId, saveBody("establishment")), 200, "ManagedListing");
    expect(idsOf(draft.working)).toEqual([c.id, b.id]);
    expect(await stored(owner, own.listingId, "draft")).toEqual([c.id, b.id]);
    expect(await stored(owner, own.listingId, "rejected")).toEqual([c.id, b.id]);
  });
});

describe("criterio 20: son opcionales", () => {
  for (const kind of PROVIDER_KINDS) {
    it.each([["sin la clave", {}], ["con lista vacía", list([])]])(`${kind} %s: se envía, se aprueba y no hay recomendaciones`, async (_label, extra) => {
      const created = await ok(await api.create(PEOPLE.provider, createBody(kind, extra)), 201, "ManagedListing");
      expect(created.working.content).not.toHaveProperty("recommendations");
      await ok(await api.submit(PEOPLE.provider, created.id), 200, "ManagedListing");
      const review = await ok(await api.review(PEOPLE.admin, created.working.id), 200, "Review");
      expect(review.proposed.content).not.toHaveProperty("recommendations");
      await ok(await api.approve(PEOPLE.admin, created.working.id), 200, "ManagedListing");
      const managed = await ok(await api.managed(PEOPLE.provider, created.id), 200, "ManagedListing");
      expect(managed.published.content).not.toHaveProperty("recommendations");
      expect(await stored(owner, created.id, "published")).toEqual([]);
    });
  }
});

describe("criterio 23: los atractivos no recomiendan", () => {
  it("createListing con la clave responde 422 not_allowed y la ficha no trae recommendations", async () => {
    const [a] = await threePlaces();
    const notAllowed: Expected = { field: FIELD, code: "not_allowed", message: "Este dato no corresponde a un atractivo." };
    for (const value of [[], [a.id], null]) {
      await expectProblem(() => api.create(PEOPLE.admin, createBody("attraction", list(value))), [notAllowed]);
    }
    const created = await ok(await api.create(PEOPLE.admin, createBody("attraction")), 201, "ManagedListing");
    expect(created.published.content).not.toHaveProperty("recommendations");
    const managed = await ok(await api.managed(PEOPLE.admin, created.id), 200, "ManagedListing");
    expect(managed.published.content).not.toHaveProperty("recommendations");
  });
});

// ---- Acceso --------------------------------------------------------------------------------------------------------

const tampered = () => ({ authorization: `tma ${signInitData({ userId: PEOPLE.provider, tamperUserId: PEOPLE.providerB })}` });
const expired = () => ({ authorization: `tma ${signInitData({ userId: PEOPLE.provider, authDate: Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 30 })}` });
const INVALID: [string, () => Who][] = [["sin cabecera", () => null], ["firma alterada", tampered], ["initData vencido", expired]];

describe("criterio 24: acceso", () => {
  // Ficha de A pendiente con recomendaciones y otra en borrador.
  async function target() {
    const [a, b] = await threePlaces();
    const pending = await insertListing(owner, world, { name: "De A Pendiente", status: "pending", recommendations: [a.id, b.id] });
    const draft = await insertListing(owner, world, { name: "De A Borrador", status: "draft", recommendations: [a.id] });
    return { pending, draft, secrets: [a.id, a.name, b.id, b.name] };
  }
  async function denied(calls: (() => Promise<Response>)[], status: number, code: string, secrets: string[]) {
    const before = await snapshotAll(owner);
    for (const call of calls) {
      const response = await call();
      const text = await response.text();
      expect([response.status, JSON.parse(text).code]).toEqual([status, code]);
      for (const secret of secrets) expect(text).not.toContain(secret);
    }
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
  }
  const writes = (who: () => Who, draftId: string, ids: string[]) => [
    () => api.create(who(), createBody("establishment", list(ids))),
    () => api.save(who(), draftId, saveBody("establishment", list(ids))),
  ];

  const write: [string, () => Who, number, string][] = [
    ...INVALID.map(([label, who]): [string, () => Who, number, string] => [label, who, 401, "unauthenticated"]),
    ["sin cuenta", () => PEOPLE.noAccount, 403, "consent_required"],
    ["aviso anterior", () => PEOPLE.oldNotice, 403, "consent_required"],
    ["sin rol", () => PEOPLE.visitor, 403, "forbidden"],
    ["registro pendiente", () => PEOPLE.pending, 403, "forbidden"],
    ["prestador revocado", () => PEOPLE.revoked, 403, "forbidden"],
  ];
  it.each(write)("createListing y saveListingDraft con lista, %s", async (_label, who, status, code) => {
    const { draft, secrets } = await target();
    const [other] = await places(owner, world, 1);
    await denied(writes(who, draft.listingId, [other!]), status, code, secrets);
  });

  it.each([["administrador", PEOPLE.admin], ["prestador B", PEOPLE.providerB]])("saveListingDraft sobre la ficha de A, %s: 403 y la lista no cambia", async (_label, user) => {
    const { draft, secrets } = await target();
    const [other] = await places(owner, world, 1);
    const before = await stored(owner, draft.listingId, "draft");
    await denied([() => api.save(user, draft.listingId, saveBody("establishment", list([other]))), () => api.save(user, draft.listingId, saveBody("establishment", list([])))], 403, "forbidden", secrets);
    expect(await stored(owner, draft.listingId, "draft")).toEqual(before);
  });

  it.each([
    ...INVALID.map(([label, who]): [string, () => Who, number, string] => [label, who, 401, "unauthenticated"]),
    ["aviso anterior", () => PEOPLE.oldNotice, 403, "consent_required"] as [string, () => Who, number, string],
  ])("lecturas y envío, %s", async (_label, who, status, code) => {
    const { pending, draft, secrets } = await target();
    await denied(
      [
        () => api.managed(who(), pending.listingId),
        () => api.managed(who(), draft.listingId),
        () => api.review(who(), pending.versionId),
        () => api.submit(who(), draft.listingId),
        () => api.submit(who(), pending.listingId),
      ],
      status, code, secrets,
    );
  });

  it.each([["prestador B", PEOPLE.providerB], ["persona sin rol", PEOPLE.visitor]])("getManagedListing, submitListingForReview y getReview, %s: 403", async (_label, user) => {
    const { pending, draft, secrets } = await target();
    await denied(
      [
        () => api.managed(user, pending.listingId),
        () => api.managed(user, draft.listingId),
        () => api.submit(user, draft.listingId),
        () => api.submit(user, pending.listingId),
        () => api.review(user, pending.versionId),
      ],
      403, "forbidden", secrets,
    );
  });

  it("el prestador A no lee la revisión de su ficha", async () => {
    const { pending, secrets } = await target();
    await denied([() => api.review(PEOPLE.provider, pending.versionId)], 403, "forbidden", secrets);
  });
});
