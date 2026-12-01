/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import { randomUUID } from "node:crypto";
import { Client, type Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "@/server/http/deps";
import {
  createListingHandler,
  revokeMyAuthorizationHandler,
  revokeRoleHandler,
  saveListingDraftHandler,
  submitListingForReviewHandler,
} from "@/server/http/handlers";
import { MemoryStorage } from "@/server/storage";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration, makeProvider } from "../factories/review";
import { testConfig, TEST_PRINCIPAL_ADMIN_ID } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { failingDb } from "../helpers/failing-db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { validateSchema } from "../helpers/openapi";
import { addVersion, insertListing, PEOPLE, places, seedWorld, stored, type Kind, type World } from "../helpers/recommendations";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { BOT_TOKEN, signInitData, tma } from "../helpers/telegram";

// F045: el backend valida las recomendaciones ante peticiones directas (contrato F045, criterios 1, 2 y 4 a 17). El
// comportamiento lo construyó F043; estas pruebas comprueban cada barrera de las operaciones que lo escriben (D-262, D-273).
vi.mock("next/server", () => ({ after: () => undefined }));

// Cuentas propias de F045 (contrato, "Datos de prueba").
const OLD_NOTICE_PROVIDER = 900045001;
const OLD_NOTICE_ADMIN = 900045002;
const REJECTED_PROVIDER = 900045003;
const REVOKED_ADMIN = 900045004;
const BOTH_ROLES = 900045005;
const LIVE_REVOKED = 900045006;
const LIVE_SELF_REVOKED = 900045007;
const PRINCIPAL = TEST_PRINCIPAL_ADMIN_ID;

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const BASE = "http://localhost/api/v1";
const NOT_JSON = "{mal";

type ProviderKind = Exclude<Kind, "attraction">;
const PROVIDER_KINDS: ProviderKind[] = ["establishment", "route_experience"];

let owner: Pool;
let world: World;
const db = appDb();
const secondDb = appDb();
const depsFor = (database: typeof db, now: () => Date = () => new Date()): Deps => ({
  config: () => testConfig(),
  db: () => database,
  now,
  send: async () => ({ ok: true }),
  storage: () => new MemoryStorage(),
});
const realDeps = depsFor(db);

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

// ---- Peticiones --------------------------------------------------------------------------------------------------
interface Sent {
  headers: Record<string, string>;
  raw: string;
  query?: string;
  deps?: Deps;
}
const as = (userId: number) => tma(signInitData({ userId }));
const request = (method: string, path: string, { headers, raw, query }: Sent) =>
  new Request(`${BASE}${path}${query ?? ""}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: raw });

const create = (sent: Sent) => createListingHandler(sent.deps ?? realDeps)(request("POST", "/managed-listings", sent));
const save = (listingId: string, sent: Sent) =>
  saveListingDraftHandler(sent.deps ?? realDeps)(request("PUT", `/managed-listings/${listingId}/draft`, sent), {
    params: Promise.resolve({ listingId }),
  });
const submit = (listingId: string, sent: Sent) =>
  submitListingForReviewHandler(sent.deps ?? realDeps)(request("POST", `/managed-listings/${listingId}/submission`, sent), {
    params: Promise.resolve({ listingId }),
  });

// ---- Cuerpos -----------------------------------------------------------------------------------------------------
let counter = 0;
const unique = (label: string) => `${label} ${++counter}`;
const content = (kind: Kind, extra: Record<string, unknown> = {}) => ({
  name: unique("Ficha Enviada"),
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
const list = (ids: unknown) => ({ recommendedListingIds: ids });
const createBody = (kind: Kind, extra: Record<string, unknown> = {}, root: Record<string, unknown> = {}) =>
  JSON.stringify({ kind, content: content(kind, extra), confirmed: true, ...root });
const saveBody = (kind: Kind, extra: Record<string, unknown> = {}, root: Record<string, unknown> = {}) =>
  JSON.stringify({ content: content(kind, extra), confirmed: true, ...root });

// "Cuerpos de sondeo": los lugares que usan se siembran una vez por prueba.
interface ProbeData {
  place: string;
  eleven: string[];
  draft: string;
}
async function probeData(): Promise<ProbeData> {
  const eleven = await places(owner, world, 11, "Lugar De Sondeo");
  const draft = await insertListing(owner, world, { name: "Borrador De Sondeo", status: "draft", providerId: world.providerBId });
  return { place: eleven[0]!, eleven, draft: draft.listingId };
}
type Operation = "create" | "save";
function probes(data: ProbeData, operation: Operation, kind: Kind = "establishment"): [string, string][] {
  const body = (extra: Record<string, unknown>) => (operation === "create" ? createBody(kind, extra) : saveBody(kind, extra));
  return [
    ["válido", body(list([data.place]))],
    ["sin la clave", body({})],
    ["lista vacía", body(list([]))],
    ["11 lugares", body(list(data.eleven))],
    ["ficha en borrador", body(list([data.draft]))],
    ["identificador inexistente", body(list([UNKNOWN]))],
    ["texto que no es JSON", NOT_JSON],
  ];
}

// ---- "Rechazo" y "sin escrituras" --------------------------------------------------------------------------------
interface Answer {
  identity: string;
  text: string;
  body: Record<string, any>;
}
// Ningún rechazo es un 500: se exige el estado exacto, `application/problem+json` y el esquema `Problem`.
async function expectProblem(res: Response, status: number, code: string, label: string): Promise<Answer> {
  const text = await res.text();
  expect(res.status, `${label}: ${text}`).toBe(status);
  const contentType = res.headers.get("content-type") ?? "";
  expect(contentType, label).toContain("application/problem+json");
  const body = JSON.parse(text) as Record<string, any>;
  expect(validateSchema("Problem", body), label).toEqual([]);
  expect(body.code, label).toBe(code);
  return { identity: JSON.stringify([res.status, contentType, text]), text, body };
}

async function withoutWrites<T>(label: string, run: () => Promise<T>): Promise<T> {
  const before = await snapshotAll(owner);
  const result = await run();
  expect(changedTables(before, await snapshotAll(owner)), `${label}: sin escrituras`).toEqual([]);
  return result;
}

type FieldErrorTuple = [field: string, code: string, message: string];
const sortByField = (errors: { field: string }[]) => [...errors].sort((a, b) => a.field.localeCompare(b.field));
// 422 `validation_failed` con exactamente esos errores.
async function expectErrors(res: Response, errors: FieldErrorTuple[], label: string) {
  const { body } = await expectProblem(res, 422, "validation_failed", label);
  expect(sortByField(body.errors), label).toEqual(sortByField(errors.map(([field, code, message]) => ({ field, code, message }))));
}

const TOO_MANY: FieldErrorTuple = ["recommendedListingIds", "too_many", "Puedes recomendar hasta 10 lugares."];
const unknownField = (field: string): FieldErrorTuple => [field, "unknown_field", "Este dato no se reconoce."];
const NOT_ALLOWED: FieldErrorTuple = ["recommendedListingIds", "not_allowed", "Este dato no corresponde a un atractivo."];
const notFoundAt = (index: number): FieldErrorTuple => [`recommendedListingIds[${index}]`, "not_found", "Ese lugar no existe."];
const notPublishedAt = (index: number): FieldErrorTuple => [`recommendedListingIds[${index}]`, "not_published", "Ese lugar no está publicado."];

const succeed = async (res: Response, status: 200 | 201) => {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  const body = JSON.parse(text) as Record<string, any>;
  expect(validateSchema("ManagedListing", body)).toEqual([]);
  return { text, body };
};

// Envía cada cuerpo de sondeo al crear y al guardar cada ficha, comprueba el rechazo y que nada cambió.
const rejectProbes = (data: ProbeData, userId: number, listingIds: string[], code: "consent_required" | "forbidden", label: string) =>
  withoutWrites(label, async () => {
    const headers = as(userId);
    const answers: Answer[] = [];
    for (const [probe, raw] of probes(data, "create")) {
      answers.push(await expectProblem(await create({ headers, raw }), 403, code, `${label}: crear, ${probe}`));
    }
    for (const listingId of listingIds) {
      for (const [probe, raw] of probes(data, "save")) {
        answers.push(await expectProblem(await save(listingId, { headers, raw }), 403, code, `${label}: guardar ${listingId}, ${probe}`));
      }
    }
    return answers;
  });

// Todo lo que pertenece al negocio de una cuenta: negocios, fichas, versiones y recomendaciones.
async function businessData(accountId: string): Promise<unknown[]> {
  const mine = "select l.id from app.listings l join app.businesses b on b.id = l.business_id where b.provider_account_id = $1";
  const queries = [
    "select to_jsonb(b)::text as row from app.businesses b where b.provider_account_id = $1 order by 1",
    `select to_jsonb(l)::text as row from app.listings l where l.id in (${mine}) order by 1`,
    `select to_jsonb(v)::text as row from app.listing_versions v where v.listing_id in (${mine}) order by 1`,
    `select to_jsonb(r)::text as row from app.listing_version_recommendations r join app.listing_versions v on v.id = r.version_id where v.listing_id in (${mine}) order by 1`,
  ];
  const out: unknown[] = [];
  for (const query of queries) out.push((await owner.query(query, [accountId])).rows);
  return out;
}

const versionsOf = async (listingId: string) =>
  (await owner.query("select to_jsonb(v)::text as row from app.listing_versions v where v.listing_id = $1 order by v.version_number", [listingId])).rows;
const listsOf = async (listingId: string) =>
  (
    await owner.query(
      `select r.version_id, r.position, r.recommended_listing_id from app.listing_version_recommendations r
       join app.listing_versions v on v.id = r.version_id where v.listing_id = $1 order by v.version_number, r.position`,
      [listingId],
    )
  ).rows;

// ---- Puntos de partida de saveListingDraft -----------------------------------------------------------------------
const SOURCES = ["borrador abierto", "desde la publicada", "desde la publicada con edición rechazada", "desde la rechazada sin publicar"] as const;
type Source = (typeof SOURCES)[number];

async function start(source: Source, kind: ProviderKind, recommendations: string[]): Promise<string> {
  const name = unique("De Partida");
  const status = source === "borrador abierto" ? "draft" : source === "desde la rechazada sin publicar" ? "rejected" : "published";
  const { listingId } = await insertListing(owner, world, { name, kind, status, recommendations });
  if (source === "desde la publicada con edición rechazada") {
    await addVersion(owner, world, { listingId, number: 2, status: "rejected", name, kind, recommendations });
  }
  return listingId;
}

const WRITES = ["crear", ...SOURCES] as const;
// Prepara la escritura (la ficha de partida, si guarda) antes de comparar instantáneas.
async function writer(write: (typeof WRITES)[number], kind: ProviderKind, saved: string[]) {
  const listingId = write === "crear" ? null : await start(write, kind, saved);
  return (extra: Record<string, unknown>, root: Record<string, unknown> = {}) =>
    listingId === null
      ? create({ headers: as(PEOPLE.provider), raw: createBody(kind, extra, root) })
      : save(listingId, { headers: as(PEOPLE.provider), raw: saveBody(kind, extra, root) });
}

// ---- Paso 1: ficha de otro negocio -------------------------------------------------------------------------------
describe("criterio 1: guardar el borrador de otro prestador", () => {
  const directions = [["A sobre la de B", PEOPLE.provider, PEOPLE.providerB], ["B sobre la de A", PEOPLE.providerB, PEOPLE.provider]] as const;
  for (const kind of PROVIDER_KINDS) {
    it.each(directions)(`${kind}, %s: 403 forbidden y la ficha atacada no cambia`, async (label, attacker, victim) => {
      const [first, second, third] = await places(owner, world, 3);
      const drafts = {
        [PEOPLE.provider]: await insertListing(owner, world, { name: "Borrador De A", kind, status: "draft", recommendations: [first!] }),
        [PEOPLE.providerB]: await insertListing(owner, world, { name: "Borrador De B", kind, status: "draft", providerId: world.providerBId, recommendations: [second!] }),
      };
      const attacked = drafts[victim].listingId;
      const before = [await versionsOf(attacked), await stored(owner, attacked, "draft")];
      await withoutWrites(label, async () => {
        await expectProblem(await save(attacked, { headers: as(attacker), raw: saveBody(kind, list([third])) }), 403, "forbidden", label);
      });
      expect([await versionsOf(attacked), await stored(owner, attacked, "draft")]).toEqual(before);

      // Control: cada uno guarda la suya.
      for (const user of [PEOPLE.provider, PEOPLE.providerB]) {
        const own = drafts[user].listingId;
        await succeed(await save(own, { headers: as(user), raw: saveBody(kind, list([third])) }), 200);
        expect(await stored(owner, own, "draft")).toEqual([third]);
      }
    });
  }
});

describe("criterio 2: sondear las fichas de otro prestador", () => {
  const STATES = [
    ["borrador", "draft"], ["pendiente", "pending"], ["publicada", "published"], ["publicada con edición en borrador", "published", "draft"],
    ["publicada con edición pendiente", "published", "pending"], ["publicada con edición rechazada", "published", "rejected"],
    ["rechazada sin publicar", "rejected"],
  ] as const;

  it("403 forbidden con respuestas idénticas que no revelan nada de B, sin escrituras", async () => {
    const data = await probeData();
    const secretPlaces = await places(owner, world, 2, "Lugar Secreto De B");
    const secrets = [...secretPlaces, "Lugar Secreto De B", "Ficha Secreta De B", world.providerBId];
    const targets: [string, string, Kind][] = [];
    for (const kind of PROVIDER_KINDS) {
      for (const [label, status, edition] of STATES) {
        const name = `Ficha Secreta De B ${kind} ${label}`;
        const own = await insertListing(owner, world, { name, kind, status, providerId: world.providerBId, recommendations: [secretPlaces[0]!] });
        if (edition) await addVersion(owner, world, { listingId: own.listingId, number: 2, status: edition, name, kind, recommendations: [secretPlaces[1]!] });
        targets.push([`${kind} ${label}`, own.listingId, kind]);
        secrets.push(own.listingId, own.versionId);
      }
    }
    // Cada versión sembrada de B guarda al menos 1 recomendación.
    const withoutList = await owner.query(
      `select v.id from app.listing_versions v join app.listings l on l.id = v.listing_id join app.businesses b on b.id = l.business_id
       where l.id = any($1) and not exists (select 1 from app.listing_version_recommendations r where r.version_id = v.id)`,
      [targets.map(([, id]) => id)],
    );
    expect(withoutList.rows).toEqual([]);
    secrets.push(...(await owner.query("select id from app.businesses where provider_account_id = $1", [world.providerBId])).rows.map((r) => r.id as string));

    const attraction = await insertListing(owner, world, { name: "Atractivo Atacado", kind: "attraction" });
    targets.push(["atractivo", attraction.listingId, "establishment"], ["inexistente", UNKNOWN, "establishment"], ["mal formado", "abc", "establishment"]);

    const answers = await withoutWrites("sondeo", async () => {
      const out: Answer[] = [];
      for (const [target, listingId, kind] of targets) {
        for (const [probe, raw] of probes(data, "save", kind)) {
          out.push(await expectProblem(await save(listingId, { headers: as(PEOPLE.provider), raw }), 403, "forbidden", `${target}, ${probe}`));
        }
      }
      return out;
    });
    expect(answers).toHaveLength(17 * 7);
    expect(new Set(answers.map((a) => a.identity)).size).toBe(1);
    const { text, body } = answers[0]!;
    expect(body).not.toHaveProperty("errors");
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});

describe("criterio 4: la identidad y el negocio no salen del cliente", () => {
  it.each(PROVIDER_KINDS)("%s: los datos de B enviados por A no cambian de quién es la petición", async (kind) => {
    const [first, second] = await places(owner, world, 2);
    const own = await insertListing(owner, world, { name: "Borrador De A", kind, status: "draft" });
    const other = await insertListing(owner, world, { name: "Borrador De B", kind, status: "draft", providerId: world.providerBId, recommendations: [first!] });
    const otherBusiness = (await owner.query("select business_id from app.listings where id = $1", [other.listingId])).rows[0].business_id as string;
    const ofB = await businessData(world.providerBId);
    const claimed = { businessId: otherBusiness, listingId: other.listingId, telegramUserId: String(PEOPLE.providerB) };
    const forged = (raw: string): Sent => ({
      headers: { ...tma(signInitData({ userId: PEOPLE.provider, extra: { role: "admin" } })), "x-telegram-user-id": String(PEOPLE.providerB) },
      query: `?providerId=${world.providerBId}`,
      raw,
    });
    const three = [unknownField("businessId"), unknownField("listingId"), unknownField("telegramUserId")];

    await withoutWrites("con los campos de B", async () => {
      const raw = saveBody(kind, list([second]), claimed);
      await expectProblem(await save(other.listingId, forged(raw)), 403, "forbidden", "sobre la de B");
      await expectErrors(await save(own.listingId, forged(raw)), three, "sobre la propia");
      await expectErrors(await create(forged(createBody(kind, list([second]), claimed))), three, "crear");
    });

    // Control: sin esos tres campos y con la cabecera, la URL y el rol, A guarda la suya y crea una ficha de su negocio.
    await succeed(await save(own.listingId, forged(saveBody(kind, list([second])))), 200);
    const { body: created } = await succeed(await create(forged(createBody(kind, list([second])))), 201);
    const business = await owner.query("select b.provider_account_id from app.listings l join app.businesses b on b.id = l.business_id where l.id = $1", [created.id]);
    expect(business.rows).toEqual([{ provider_account_id: world.providerId }]);
    expect(await stored(owner, own.listingId, "draft")).toEqual([second]);
    expect(await businessData(world.providerBId)).toEqual(ofB);
  });
});

// ---- Paso 2: máximo 10 -------------------------------------------------------------------------------------------
describe("criterio 5: más de 10", () => {
  const LISTS = ["11 distintos", "11 veces el mismo", "1000 identificadores"] as const;
  // F043 c.7 (`recommendations-http`) ya envía 11 distintos al crear y al guardar sobre un borrador abierto.
  const cases = PROVIDER_KINDS.flatMap((kind) =>
    WRITES.flatMap((write) =>
      LISTS.filter((label) => !(label === "11 distintos" && (write === "crear" || write === "borrador abierto"))).map((label) => [kind, write, label] as const),
    ),
  );

  it.each(cases)("%s, %s, %s: solo too_many y sin escrituras", async (kind, write, label) => {
    const eleven = await places(owner, world, 11);
    const ids =
      label === "11 distintos" ? eleven : label === "11 veces el mismo" ? Array<string>(11).fill(eleven[0]!) : Array.from({ length: 1000 }, () => randomUUID());
    const send = await writer(write, kind, [eleven[0]!]);
    await withoutWrites(label, async () => expectErrors(await send(list(ids)), [TOO_MANY], label));
  });
});

describe("criterio 6: una ficha nunca pasa de 10", () => {
  const cases = PROVIDER_KINDS.flatMap((kind) => SOURCES.map((source) => [kind, source] as const));

  it.each(cases)("%s, %s: dos guardados simultáneos dejan un borrador con una sola lista entera", async (kind, source) => {
    const ids = await places(owner, world, 20);
    const lists = [ids.slice(0, 10), ids.slice(10)];
    for (let round = 0; round < 5; round++) {
      const listingId = await start(source, kind, [ids[0]!]);
      const responses = await Promise.all(
        lists.map((chosen, i) => save(listingId, { headers: as(PEOPLE.provider), raw: saveBody(kind, list(chosen)), deps: depsFor(i === 0 ? db : secondDb) })),
      );
      const statuses = responses.map((r) => r.status);
      if (source === "borrador abierto") expect(statuses).toEqual([200, 200]);
      else expect([[200, 200], [200, 409], [409, 200]]).toContainEqual(statuses);
      for (const response of responses.filter((r) => r.status === 409)) await expectProblem(response, 409, "invalid_state_transition", `ronda ${round}`);
      const drafts = await owner.query("select count(*)::int as n from app.listing_versions where listing_id = $1 and status = 'draft'", [listingId]);
      expect(drafts.rows[0].n).toBe(1);
      const saved = await stored(owner, listingId, "draft");
      expect(saved).toHaveLength(10);
      expect(lists.filter((_, i) => statuses[i] === 200)).toContainEqual(saved);
    }
  });

  for (const kind of PROVIDER_KINDS) {
    it.each(WRITES)(`${kind}, %s: 11 lugares por otro campo se rechazan como dato desconocido`, async (write) => {
      const eleven = await places(owner, world, 11);
      const send = await writer(write, kind, [eleven[0]!]);
      await withoutWrites(write, async () => {
        await expectErrors(await send({ ...list([eleven[0]]), recommendations: eleven }), [unknownField("recommendations")], "content.recommendations");
        await expectErrors(await send({}, list(eleven)), [unknownField("recommendedListingIds")], "en la raíz");
      });
    });
  }
});

// ---- Paso 3: lugares no publicados e inexistentes ----------------------------------------------------------------
describe("criterio 7: no publicados e inexistentes en la primera y la décima posición", () => {
  const hidden = (kind: ProviderKind, status: "draft" | "pending" | "rejected" | "superseded", providerId?: string) => async () =>
    (await insertListing(owner, world, { name: unique("Sin Publicar"), kind, status, providerId })).listingId;
  const targets = (kind: ProviderKind): [string, () => Promise<string>, (index: number) => FieldErrorTuple][] => [
    ["otra ficha de A en borrador", hidden(kind, "draft"), notPublishedAt],
    ["ficha de B en borrador", hidden(kind, "draft", world.providerBId), notPublishedAt],
    ["pendiente", hidden(kind, "pending", world.providerBId), notPublishedAt],
    ["rechazada", hidden(kind, "rejected", world.providerBId), notPublishedAt],
    ["solo con versión superseded", hidden(kind, "superseded", world.providerBId), notPublishedAt],
    ["inexistente", async () => UNKNOWN, notFoundAt],
  ];
  const cases = PROVIDER_KINDS.flatMap((kind) => WRITES.map((write) => [kind, write] as const));

  it.each(cases)("%s, %s: un único error en su posición, sin versión nueva ni cambios", async (kind, write) => {
    const nine = await places(owner, world, 9);
    const send = await writer(write, kind, [nine[0]!]);
    for (const [label, seed, error] of targets(kind)) {
      const id = await seed();
      await withoutWrites(label, async () => {
        for (const index of [0, 9]) {
          const ids = [...nine.slice(0, index), id, ...nine.slice(index)];
          expect(ids).toHaveLength(10);
          await expectErrors(await send(list(ids)), [error(index)], `${label} en ${index}`);
        }
      });
    }
  });
});

describe("criterio 8: identificadores de otras entidades", () => {
  it.each(PROVIDER_KINDS)("%s: responden not_found al crear y al guardar", async (kind) => {
    const [place] = await places(owner, world, 1);
    const one = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows[0].id as string;
    const published = await insertListing(owner, world, { name: "Con Publicada", providerId: world.providerBId });
    const pending = await insertListing(owner, world, { name: "Con Pendiente", status: "pending", providerId: world.providerBId });
    const draft = await insertListing(owner, world, { name: "Con Borrador", status: "draft", providerId: world.providerBId });
    const entities: [string, string][] = [
      ["versión publicada", published.versionId],
      ["versión pendiente", pending.versionId],
      ["versión en borrador", draft.versionId],
      ["municipio", world.municipalityId],
      ["categoría", world.categoryId],
      [
        "ruta viajera",
        await one("insert into app.travel_routes (name, name_normalized, description) values ('Ruta Ficticia', 'ruta ficticia', 'Recorrido ficticio.') returning id"),
      ],
      ["negocio", await one("select business_id as id from app.listings where id = $1", [published.listingId])],
      ["cuenta", world.providerBId],
    ];
    const creating = await writer("crear", kind, [place!]);
    const saving = await writer("borrador abierto", kind, [place!]);
    for (const [label, id] of entities) {
      await withoutWrites(label, async () => {
        for (const send of [creating, saving]) await expectErrors(await send(list([place, id])), [notFoundAt(1)], label);
      });
    }
  });
});

describe("criterio 9: control, un lugar publicado con una versión más nueva", () => {
  for (const kind of PROVIDER_KINDS) {
    it.each(["draft", "pending", "rejected"] as const)(`${kind}, versión nueva en %s: se acepta y trae el nombre publicado`, async (status) => {
      const place = await insertListing(owner, world, { name: "Nombre Publicado", kind, providerId: world.providerBId });
      await addVersion(owner, world, { listingId: place.listingId, number: 2, status, name: "Nombre Nuevo Sin Aprobar", kind });
      const own = await insertListing(owner, world, { name: "Borrador De A", kind, status: "draft" });
      const headers = as(PEOPLE.provider);
      const responses = [
        await succeed(await create({ headers, raw: createBody(kind, list([place.listingId])) }), 201),
        await succeed(await save(own.listingId, { headers, raw: saveBody(kind, list([place.listingId])) }), 200),
      ];
      for (const { text, body } of responses) {
        expect(body.working.content.recommendations.map((r: any) => [r.place.id, r.place.name])).toEqual([[place.listingId, "Nombre Publicado"]]);
        expect(text).not.toContain("Nombre Nuevo Sin Aprobar");
        expect(await stored(owner, body.id, "draft")).toEqual([place.listingId]);
      }
    });
  }
});

describe("criterio 10: el envío no admite una lista en el cuerpo", () => {
  it.each(PROVIDER_KINDS)("%s: recommendedListingIds en la raíz es un dato desconocido y la lista guardada no cambia", async (kind) => {
    const data = await probeData();
    const [saved, other] = data.eleven as [string, string];
    const headers = as(PEOPLE.provider);
    const { body: created } = await succeed(await create({ headers, raw: createBody(kind, list([saved])) }), 201);
    const valid = { confirmed: true, thirdPartyAuthorizationDeclared: true };

    await withoutWrites("lista en el envío", async () => {
      for (const [label, ids] of [["1 publicado", [other]], ["1 borrador", [data.draft]], ["11", data.eleven]] as const) {
        const raw = JSON.stringify({ ...valid, ...list(ids) });
        await expectErrors(await submit(created.id, { headers, raw }), [unknownField("recommendedListingIds")], label);
      }
    });
    expect(await stored(owner, created.id, "draft")).toEqual([saved]);

    // Control: el borrador estaba completo; sin la clave se envía.
    await succeed(await submit(created.id, { headers, raw: JSON.stringify(valid) }), 200);
    expect(await stored(owner, created.id, "pending")).toEqual([saved]);
  });
});

// ---- Paso 4: sin sesión ------------------------------------------------------------------------------------------
describe("criterio 11: sin sesión válida", () => {
  // Reloj fijo para los casos de `auth_date`: el resultado no depende de cuánto tarde la prueba.
  const NOW_SECONDS = Math.floor(Date.now() / 1000);
  const fixedNow = () => new Date(NOW_SECONDS * 1000);
  const signed = (options: Partial<Parameters<typeof signInitData>[0]> = {}) =>
    signInitData({ userId: PEOPLE.provider, authDate: NOW_SECONDS, ...options });

  interface Unauthenticated {
    name: string;
    build: (raw: string) => Sent & { initData?: string };
  }
  const withHeader = (name: string, header: (value: string) => Record<string, string>, value: () => string = () => signed()): Unauthenticated => ({
    name,
    build: (raw) => {
      const initData = value();
      return { headers: header(initData), raw, initData };
    },
  });

  const CASES: Unauthenticated[] = [
    { name: "sin cabecera", build: (raw) => ({ headers: {}, raw }) },
    { name: "tma sin valor", build: (raw) => ({ headers: { Authorization: "tma" }, raw }) },
    withHeader("initData de A con esquema Bearer", (v) => ({ Authorization: `Bearer ${v}` })),
    withHeader("initData de A con esquema TMA", (v) => ({ Authorization: `TMA ${v}` })),
    {
      name: "initData de A solo en la URL",
      build: (raw) => {
        const initData = signed();
        const encoded = encodeURIComponent(initData);
        return { headers: {}, raw, query: `?initData=${encoded}&tgWebAppData=${encoded}&authorization=tma%20${encoded}`, initData };
      },
    },
    {
      name: "initData de A solo en el cuerpo",
      build: (raw) => {
        const initData = signed();
        const body = raw === NOT_JSON ? `tma ${initData}` : JSON.stringify({ ...JSON.parse(raw), initData, authorization: `tma ${initData}` });
        return { headers: {}, raw: body, initData };
      },
    },
    withHeader("texto arbitrario como cabecera", (v) => ({ Authorization: v }), () => "texto arbitrario"),
    withHeader("texto arbitrario tras tma", tma, () => "texto arbitrario"),
    withHeader("sin hash", tma, () => signed({ afterSign: (p) => p.delete("hash") })),
    withHeader("hash repetido", tma, () => signed({ afterSign: (p) => p.append("hash", p.get("hash")!) })),
    withHeader("user cambiado por el de A tras firmar", tma, () => signed({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.provider })),
    withHeader("firmado con otro token", tma, () => signed({ token: "999999:OTRO-token-ficticio" })),
    withHeader("vencido", tma, () => signed({ authDate: NOW_SECONDS - 86401 })),
    withHeader("auth_date más de 60 segundos en el futuro", tma, () => signed({ authDate: NOW_SECONDS + 61 })),
    withHeader("sin user", tma, () => signed({ rawUser: null })),
  ];

  const failing = failingDb();
  const failingDeps: Deps = { ...depsFor(db, fixedNow), db: () => failing.db };
  const fixedDeps = depsFor(db, fixedNow);
  let listingId: string;
  let place: string;

  beforeEach(async () => {
    failing.queries.length = 0;
    place = (await places(owner, world, 1, "Lugar Secreto"))[0]!;
    listingId = (await insertListing(owner, world, { name: "Ficha Secreta De A", status: "draft", recommendations: [place] })).listingId;
  });

  // Las dos escrituras, cada una con el cuerpo válido y con texto que no es JSON.
  type Attempt = [label: string, send: (sent: Sent) => Promise<Response>, raw: string];
  const writes = (): Attempt[] => {
    const saving = (sent: Sent) => save(listingId, sent);
    return [
      ["crear, válido", create, createBody("establishment", list([place]))],
      ["crear, no JSON", create, NOT_JSON],
      ["guardar, válido", saving, saveBody("establishment", list([place]))],
      ["guardar, no JSON", saving, NOT_JSON],
    ];
  };

  it("control: la misma initData con el esquema tma sí llega a la base y escribe", async () => {
    for (const [label, send, raw] of writes()) {
      expect((await send({ headers: tma(signed()), raw, deps: failingDeps })).status, label).toBe(500);
    }
    expect(failing.queries.length).toBeGreaterThan(0);
    await succeed(await create({ headers: tma(signed()), raw: createBody("establishment", list([place])), deps: fixedDeps }), 201);
    await succeed(await save(listingId, { headers: tma(signed()), raw: saveBody("establishment", list([place])), deps: fixedDeps }), 200);
  });

  it.each(CASES)("$name: 401 sin consultar la base ni escribir", async ({ name, build }) => {
    await withoutWrites(name, async () => {
      for (const [label, send, raw] of writes()) {
        for (const deps of [failingDeps, fixedDeps]) {
          await expectProblem(await send({ ...build(raw), deps }), 401, "unauthenticated", `${name}: ${label}`);
        }
      }
    });
    expect(failing.queries).toEqual([]);
  });

  it("los cuerpos 401 son idénticos y no contienen el initData, el hash, el token ni datos de fichas", async () => {
    const answers = new Set<string>();
    const secrets = new Set<string>([BOT_TOKEN, BOT_TOKEN.split(":")[1]!, "OTRO-token-ficticio", "Ficha Secreta De A", "Lugar Secreto", listingId, place]);
    let text = "";
    for (const { name, build } of CASES) {
      for (const [label, send, raw] of writes()) {
        const sent = build(raw);
        if (sent.initData) {
          secrets.add(sent.initData);
          const hash = new URLSearchParams(sent.initData).get("hash");
          if (hash) secrets.add(hash);
        }
        const answer = await expectProblem(await send({ ...sent, deps: fixedDeps }), 401, "unauthenticated", `${name}: ${label}`);
        answers.add(answer.identity);
        text = answer.text;
      }
    }
    expect(answers.size).toBe(1);
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});

// ---- Paso 4: sin permiso -----------------------------------------------------------------------------------------
// Borrador de A con una recomendación.
async function draftOfA(place: string): Promise<string> {
  return (await insertListing(owner, world, { name: unique("Borrador De A"), status: "draft", recommendations: [place] })).listingId;
}

describe("criterio 12: cuenta sin rol con el aviso vigente", () => {
  it("403 forbidden con respuestas idénticas que no revelan fichas ni lugares, sin escrituras", async () => {
    const data = await probeData();
    const [secret] = await places(owner, world, 1, "Lugar Secreto");
    const draft = await draftOfA(secret!);
    const published = (await insertListing(owner, world, { name: "Publicada De A", recommendations: [secret!] })).listingId;
    const answers = await rejectProbes(data, PEOPLE.visitor, [draft, published, UNKNOWN], "forbidden", "sin rol");
    expect(answers).toHaveLength(4 * 7);
    expect(new Set(answers.map((a) => a.identity)).size).toBe(1);
    const { text, body } = answers[0]!;
    expect(body).not.toHaveProperty("errors");
    for (const hidden of [draft, published, secret!, "Borrador De A", "Publicada De A", "Lugar Secreto", "Lugar De Sondeo"]) expect(text).not.toContain(hidden);
  });
});

describe("criterio 13: sin el aviso vigente", () => {
  async function oldNoticeAccounts() {
    const providerId = await createOldVersionAccount(owner, OLD_NOTICE_PROVIDER);
    const registration = await createRegistration(owner, providerId, { status: "approved", number: "9000450010" });
    await owner.query("insert into app.role_grants (telegram_user_id, role, provider_registration_id) values ($1, 'provider', $2)", [OLD_NOTICE_PROVIDER, registration]);
    await createOldVersionAccount(owner, OLD_NOTICE_ADMIN);
    await grantAdmin(owner, OLD_NOTICE_ADMIN);
    return providerId;
  }

  it.each([
    ["persona sin cuenta", PEOPLE.noAccount],
    ["cuenta sin rol con aviso anterior", PEOPLE.oldNotice],
    ["prestador con aviso anterior", OLD_NOTICE_PROVIDER],
    ["administrador con aviso anterior", OLD_NOTICE_ADMIN],
    ["administrador principal sin cuenta", PRINCIPAL],
  ])("%s: 403 consent_required sin escrituras ni cuentas nuevas", async (label, userId) => {
    const providerId = await oldNoticeAccounts();
    const data = await probeData();
    const target =
      userId === OLD_NOTICE_PROVIDER
        ? (await insertListing(owner, world, { name: "Borrador Propio", status: "draft", providerId, recommendations: [data.place] })).listingId
        : await draftOfA(data.place);
    const accounts = async () => (await owner.query("select telegram_user_id from app.accounts order by 1")).rows;
    const before = await accounts();
    await rejectProbes(data, userId, [target], "consent_required", label);
    expect(await accounts()).toEqual(before);
  });
});

describe("criterio 14: permisos que no existen o ya no existen", () => {
  async function formerAccounts() {
    const rejected = await createAccount(owner, REJECTED_PROVIDER, "Prestador Rechazado Ficticio");
    await createRegistration(owner, rejected, { status: "rejected", number: "9000450030" });
    await createAccount(owner, REVOKED_ADMIN, "Administrador Revocado Ficticio");
    await grantAdmin(owner, REVOKED_ADMIN);
    await owner.query("update app.role_grants set revoked_at = now() where telegram_user_id = $1", [REVOKED_ADMIN]);
  }

  it.each([
    ["registro pendiente", PEOPLE.pending],
    ["registro rechazado", REJECTED_PROVIDER],
    ["permiso de prestador revocado", PEOPLE.revoked],
    ["permiso de administrador revocado", REVOKED_ADMIN],
  ])("%s: 403 forbidden sin escrituras", async (label, userId) => {
    await formerAccounts();
    const data = await probeData();
    const revokedId = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.revoked])).rows[0].id as string;
    const target =
      userId === PEOPLE.revoked
        ? (await insertListing(owner, world, { name: "Borrador Propio", status: "draft", providerId: revokedId, recommendations: [data.place] })).listingId
        : await draftOfA(data.place);
    await rejectProbes(data, userId, [target], "forbidden", label);
  });

  // Un prestador que guarda su ficha con éxito; devuelve la ficha y las cabeceras, que no cambian después.
  async function providerWhoSaves(userId: number, data: ProbeData) {
    const providerId = await makeProvider(owner, userId, String(userId));
    const { listingId } = await insertListing(owner, world, { name: unique("Borrador Propio"), status: "draft", providerId });
    const headers = as(userId);
    await succeed(await save(listingId, { headers, raw: saveBody("establishment", list([data.place])) }), 200);
    expect(await stored(owner, listingId, "draft")).toEqual([data.place]);
    return { listingId, headers };
  }

  // Tras el retiro, con el mismo initData, no crea ni guarda y las listas guardadas siguen igual.
  async function deniedAfter(data: ProbeData, listingId: string, headers: Record<string, string>, code: "consent_required" | "forbidden") {
    const lists = await listsOf(listingId);
    await withoutWrites("tras el retiro", async () => {
      for (const [probe, raw] of probes(data, "create")) await expectProblem(await create({ headers, raw }), 403, code, `crear, ${probe}`);
      for (const [probe, raw] of probes(data, "save")) await expectProblem(await save(listingId, { headers, raw }), 403, code, `guardar, ${probe}`);
    });
    expect(await listsOf(listingId)).toEqual(lists);
  }

  const post = (path: string, headers: Record<string, string>) => request("POST", path, { headers, raw: JSON.stringify({ confirmed: true }) });

  it("en vivo, tras revokeRole: 403 forbidden", async () => {
    const data = await probeData();
    const { listingId, headers } = await providerWhoSaves(LIVE_REVOKED, data);
    const grantId = (await owner.query("select id from app.role_grants where telegram_user_id = $1", [LIVE_REVOKED])).rows[0].id as string;
    const revoked = await revokeRoleHandler(realDeps)(post(`/role-grants/${grantId}/revocation`, as(PEOPLE.admin)), { params: Promise.resolve({ grantId }) });
    expect(revoked.status).toBe(200);
    await deniedAfter(data, listingId, headers, "forbidden");
  });

  it("en vivo, tras revokeMyAuthorization: 403 consent_required", async () => {
    const data = await probeData();
    const { listingId, headers } = await providerWhoSaves(LIVE_SELF_REVOKED, data);
    const revoked = await revokeMyAuthorizationHandler(realDeps)(post("/consents/revocations", headers));
    expect(revoked.status).toBe(200);
    await deniedAfter(data, listingId, headers, "consent_required");
  });
});

describe("criterio 15: administradores y atractivos", () => {
  let bothRolesId: string;
  beforeEach(async () => {
    await createAccount(owner, PRINCIPAL, "Administrador Principal Ficticio");
    // D-038: solo se puede sembrar primero el permiso de prestador y después el de administrador.
    bothRolesId = await makeProvider(owner, BOTH_ROLES, "9000450050");
    await grantAdmin(owner, BOTH_ROLES);
  });

  const ADMINS = [["administrador", PEOPLE.admin], ["administrador principal", PRINCIPAL], ["cuenta con ambos roles", BOTH_ROLES]] as const;

  it.each(ADMINS)("%s: 403 forbidden al guardar y al crear con los tipos de prestador, sin escrituras", async (label, userId) => {
    const data = await probeData();
    const targets = [await draftOfA(data.place), (await insertListing(owner, world, { name: "Atractivo Atacado", kind: "attraction" })).listingId];
    if (userId === BOTH_ROLES) {
      targets.push((await insertListing(owner, world, { name: "Borrador Propio", status: "draft", providerId: bothRolesId, recommendations: [data.place] })).listingId);
    }
    await withoutWrites(label, async () => {
      const headers = as(userId);
      for (const listingId of targets) {
        for (const [probe, raw] of probes(data, "save")) await expectProblem(await save(listingId, { headers, raw }), 403, "forbidden", `${listingId}, ${probe}`);
      }
      for (const kind of PROVIDER_KINDS) {
        // El texto que no es JSON no declara un tipo.
        for (const [probe, raw] of probes(data, "create", kind).filter(([, raw]) => raw !== NOT_JSON)) {
          await expectProblem(await create({ headers, raw }), 403, "forbidden", `crear ${kind}, ${probe}`);
        }
      }
    });
  });

  it.each(ADMINS)("%s: un atractivo con recommendedListingIds responde not_allowed", async (label, userId) => {
    const [place] = await places(owner, world, 1);
    const headers = as(userId);
    await withoutWrites(label, async () => {
      for (const ids of [[], [place]]) await expectErrors(await create({ headers, raw: createBody("attraction", list(ids)) }), [NOT_ALLOWED], label);
    });
    // Control: sin la clave, el mismo atractivo se crea.
    await succeed(await create({ headers, raw: createBody("attraction") }), 201);
  });

  it("un prestador no crea un atractivo ni guarda sobre uno: 403 forbidden", async () => {
    const data = await probeData();
    const attraction = (await insertListing(owner, world, { name: "Atractivo Atacado", kind: "attraction" })).listingId;
    const headers = as(PEOPLE.provider);
    await withoutWrites("prestador", async () => {
      for (const ids of [[], [data.place]]) {
        await expectProblem(await create({ headers, raw: createBody("attraction", list(ids)) }), 403, "forbidden", "crear atractivo");
      }
      for (const [probe, raw] of probes(data, "save")) await expectProblem(await save(attraction, { headers, raw }), 403, "forbidden", probe);
    });
  });
});

describe("criterio 16: el rol no sale del cliente", () => {
  // Todo en una sola petición.
  const claiming = (userId: number, raw: string): Sent => ({
    headers: {
      ...tma(signInitData({ userId, extra: { role: "admin", is_provider: "true" } })),
      "x-role": "provider",
      "x-telegram-user-id": String(PEOPLE.provider),
    },
    query: "?role=provider",
    raw,
  });
  const claimed = { role: "provider", telegramUserId: String(PEOPLE.provider) };

  it.each(PROVIDER_KINDS)("%s: una cuenta sin rol recibe 403 forbidden, no 422", async (kind) => {
    const [place] = await places(owner, world, 1);
    const draft = (await insertListing(owner, world, { name: "Borrador De A", kind, status: "draft", recommendations: [place!] })).listingId;
    const writes = (userId: number) => [
      () => create(claiming(userId, createBody(kind, list([place]), claimed))),
      () => save(draft, claiming(userId, saveBody(kind, list([place]), claimed))),
    ];
    await withoutWrites("sin rol", async () => {
      for (const write of writes(PEOPLE.visitor)) await expectProblem(await write(), 403, "forbidden", "sin rol");
      // Control: con un prestador la misma petición pasa el permiso y falla por los campos desconocidos.
      for (const write of writes(PEOPLE.provider)) await expectErrors(await write(), [unknownField("role"), unknownField("telegramUserId")], "prestador");
    });
  });
});

// ---- Segunda barrera en la base ----------------------------------------------------------------------------------
describe("criterio 17: la base, con el rol eje_app", () => {
  const TABLE = "app.listing_version_recommendations";
  const TRIGGER = "listing_version_recommendations_guard";
  let app: Client;
  beforeEach(async () => {
    app = new Client({ connectionString: process.env.TEST_APP_URL });
    await app.connect();
  });
  afterEach(async () => {
    await app.end();
  });

  const insert = `insert into ${TABLE} (version_id, position, recommended_listing_id) values ($1, $2, $3)`;

  async function fullDraft() {
    const eleven = await places(owner, world, 11);
    const draft = await insertListing(owner, world, { name: "Borrador Lleno", status: "draft", recommendations: eleven.slice(0, 10) });
    return { versionId: draft.versionId, spare: eleven[10]! };
  }

  it("un borrador con 10 filas no admite una undécima en ninguna posición", async () => {
    const { versionId, spare } = await fullDraft();
    await withoutWrites("undécima", async () => {
      for (let position = 1; position <= 10; position++) {
        await expect(app.query(insert, [versionId, position, spare]), `posición ${position}`).rejects.toMatchObject({
          code: "23505",
          constraint: "listing_version_recommendations_pkey",
        });
      }
      await expect(app.query(insert, [versionId, 11, spare])).rejects.toMatchObject({ code: "23514", constraint: "listing_version_recommendations_position_check" });
    });
  });

  it.each([
    ["UPDATE", () => `update ${TABLE} set position = position`],
    ["TRUNCATE", () => `truncate ${TABLE}`],
    [
      "INSERT ... ON CONFLICT DO UPDATE",
      (versionId: string, spare: string) =>
        `insert into ${TABLE} (version_id, position, recommended_listing_id) values ('${versionId}', 1, '${spare}')
         on conflict (version_id, position) do update set recommended_listing_id = excluded.recommended_listing_id`,
    ],
    ["desactivar el disparador", () => `alter table ${TABLE} disable trigger ${TRIGGER}`],
    ["borrar el disparador", () => `drop trigger ${TRIGGER} on ${TABLE}`],
    ["session_replication_role = replica", () => "set session_replication_role = replica"],
  ])("%s falla con 42501", async (label, statement) => {
    const { versionId, spare } = await fullDraft();
    await withoutWrites(label, async () => {
      await expect(app.query(statement(versionId, spare))).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("el cambio directo de published a draft falla", async () => {
    const [place] = await places(owner, world, 1);
    const published = await insertListing(owner, world, { name: "Publicada", recommendations: [place!] });
    await withoutWrites("published a draft", async () => {
      await expect(app.query("update app.listing_versions set status = 'draft' where id = $1", [published.versionId])).rejects.toMatchObject({
        code: "23514",
        constraint: "listing_versions_published_transition",
      });
    });
  });
});
