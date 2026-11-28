/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Deps } from "@/server/http/deps";
import {
  authorizeAdministratorHandler,
  createTravelRouteHandler,
  getTravelRouteHandler,
  revokeMyAuthorizationHandler,
  revokeRoleHandler,
  updateTravelRouteHandler,
} from "@/server/http/handlers";
import { createAccount, createOldVersionAccount, grantAdmin } from "../factories/accounts";
import { createRegistration, makeProvider } from "../factories/review";
import { testConfig, TEST_PRINCIPAL_ADMIN_ID } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { failingDb } from "../helpers/failing-db";
import { validateSchema } from "../helpers/openapi";
import { snapshotAll } from "../helpers/role-denial";
import { BOT_TOKEN, signInitData, tma } from "../helpers/telegram";
import {
  FILADELFIA,
  insertPlace,
  insertRoute,
  MANIZALES,
  PEOPLE,
  PLACE_NAMES,
  routeRows,
  seedPeople,
  seedPlaces,
  snapshot,
  SUPIA,
  type People,
  type Places,
} from "../helpers/travel-routes";

// F041: solo un administrador crea o edita rutas viajeras (contrato F041, criterios 1 a 17). El comportamiento lo construyó
// F040; estas pruebas comprueban cada barrera de las dos operaciones que escriben (D-256).

// Cuentas propias de F041 (contrato, "Datos de prueba").
const OLD_NOTICE_ADMIN = 900041001;
const REJECTED_PROVIDER = 900041002;
const REVOKED_PROVIDER = 900041003;
const BOTH_ROLES = 900041004;
const LATER_AUTHORIZED = 900041005;
const SELF_REVOKER = 900041006;
const PRINCIPAL = TEST_PRINCIPAL_ADMIN_ID;

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const BASE = "http://localhost/api/v1/travel-routes";
const WITNESS = { name: "Ruta Testigo Ficticia", description: "Descripción de la ruta testigo." };
const VALID_NAME = "Ruta Nueva De Prueba";

let owner: Pool;
let people: People;
let places: Places;
let witness: string;
let bothRolesId: string;
const real = appDb();
const realDeps: Deps = { config: () => testConfig(), db: () => real, now: () => new Date() };

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await real.destroy();
});

// El administrador principal no se siembra aquí: el criterio 4 lo necesita sin cuenta.
async function seedExtraAccounts(): Promise<void> {
  await createOldVersionAccount(owner, OLD_NOTICE_ADMIN);
  await grantAdmin(owner, OLD_NOTICE_ADMIN);

  const rejected = await createAccount(owner, REJECTED_PROVIDER, "Prestador Rechazado Ficticio");
  await createRegistration(owner, rejected, { status: "rejected", number: "9000410020" });

  const revoked = await createAccount(owner, REVOKED_PROVIDER, "Prestador Revocado Ficticio");
  const registration = await createRegistration(owner, revoked, { status: "approved", number: "9000410030" });
  await owner.query(
    "insert into app.role_grants (telegram_user_id, role, provider_registration_id, revoked_at) values ($1, 'provider', $2, now())",
    [REVOKED_PROVIDER, registration],
  );

  // D-038: solo se puede sembrar primero el permiso de prestador y después el de administrador (caso de D-139).
  bothRolesId = await makeProvider(owner, BOTH_ROLES, "9000410040");
  await grantAdmin(owner, BOTH_ROLES);

  await createAccount(owner, LATER_AUTHORIZED, "Persona Por Autorizar Ficticia");
  await createAccount(owner, SELF_REVOKER, "Administrador Que Se Retira Ficticio");
  await grantAdmin(owner, SELF_REVOKER);
}

beforeEach(async () => {
  await resetDb(owner);
  people = await seedPeople(owner);
  places = await seedPlaces(owner, people.providerId);
  await seedExtraAccounts();
  witness = await insertRoute(owner, { ...WITNESS, municipalityId: MANIZALES.id, stops: [places.attraction, places.routeExperience] });
});

// ---- Peticiones --------------------------------------------------------------------------------------------------
const as = (userId: number) => tma(signInitData({ userId }));

// Cuerpo válido (convenciones del contrato).
const validBody = (overrides: Record<string, unknown> = {}) => ({
  name: VALID_NAME,
  description: "Recorrido ficticio de prueba.",
  stopListingIds: [places.attraction, places.establishment],
  confirmed: true,
  ...overrides,
});
const validRaw = (overrides: Record<string, unknown> = {}) => JSON.stringify(validBody(overrides));

interface Sent {
  headers: Record<string, string>;
  raw: string;
  query?: string;
  deps?: Deps;
}
interface Write {
  label: string;
  send: (sent: Sent) => Promise<Response>;
}

const request = (method: string, url: string, { headers, raw }: Sent) =>
  new Request(url, { method, headers: { "Content-Type": "application/json", ...headers }, body: raw });
const createWrite: Write = {
  label: "crear",
  send: (sent) => createTravelRouteHandler(sent.deps ?? realDeps)(request("POST", `${BASE}${sent.query ?? ""}`, sent)),
};
const updateWrite = (id: string, label = id): Write => ({
  label: `editar ${label}`,
  send: (sent) =>
    updateTravelRouteHandler(sent.deps ?? realDeps)(request("PUT", `${BASE}/${id}${sent.query ?? ""}`, sent), {
      params: Promise.resolve({ travelRouteId: id }),
    }),
});
// "Ambas escrituras": crear y editar la ruta testigo.
const bothWrites = () => [createWrite, updateWrite(witness, "la testigo")];
// "Tres identificadores": la ruta testigo, uno inexistente y uno mal formado.
const allWrites = () => [...bothWrites(), updateWrite(UNKNOWN, "inexistente"), updateWrite("abc", "mal formado")];

const create = (raw: string, headers: Record<string, string>) => createWrite.send({ raw, headers });
const update = (id: string, raw: string, headers: Record<string, string>) => updateWrite(id).send({ raw, headers });
const getRoute = (id: string, headers: Record<string, string>) =>
  getTravelRouteHandler(realDeps)(new Request(`${BASE}/${id}`, { headers }), { params: Promise.resolve({ travelRouteId: id }) });

// "Cuerpos de sondeo".
const probes = (): [string, string][] => [
  ["válido", validRaw()],
  ["{}", "{}"],
  ["texto que no es JSON", "{mal"],
  ["parada en borrador", validRaw({ stopListingIds: [places.attraction, places.draft] })],
  ["parada inexistente", validRaw({ stopListingIds: [places.attraction, UNKNOWN] })],
  ["nombre de la testigo", validRaw({ name: WITNESS.name })],
  ["nombre de 101", validRaw({ name: "a".repeat(101) })],
];

// ---- "Rechazo" y "sin escrituras" --------------------------------------------------------------------------------
// Ningún rechazo es un 500: se exige el estado exacto, `application/problem+json` y el esquema `Problem`.
async function expectProblem(res: Response, status: number, code: string, label: string) {
  expect(res.status, label).toBe(status);
  expect(res.headers.get("content-type"), label).toContain("application/problem+json");
  const text = await res.text();
  const body = JSON.parse(text) as Record<string, any>;
  expect(validateSchema("Problem", body), label).toEqual([]);
  expect(body.code, label).toBe(code);
  return { text, body };
}

async function withoutWrites<T>(label: string, run: () => Promise<T>): Promise<T> {
  const before = await snapshotAll(owner);
  const result = await run();
  expect(await snapshotAll(owner), `${label}: sin escrituras`).toEqual(before);
  return result;
}

// Envía cada cuerpo a cada escritura, comprueba el rechazo y que nada cambió; devuelve los cuerpos de las respuestas.
const rejectAll = (writes: Write[], bodies: [string, string][], headers: Record<string, string>, status: number, code: string, label: string) =>
  withoutWrites(label, async () => {
    const responses: { text: string; body: Record<string, any> }[] = [];
    for (const write of writes) {
      for (const [probe, raw] of bodies) {
        responses.push(await expectProblem(await write.send({ headers, raw }), status, code, `${label}: ${write.label}, ${probe}`));
      }
    }
    return responses;
  });

type FieldErrorTuple = [field: string, code: string, message: string];
const sortByField = (errors: { field: string }[]) => [...errors].sort((a, b) => a.field.localeCompare(b.field));
// 422 `validation_failed` con exactamente esos errores, en crear y en editar la testigo.
const expectInvalid = (raw: string, errors: FieldErrorTuple[], label: string) =>
  withoutWrites(label, async () => {
    for (const write of bothWrites()) {
      const { body } = await expectProblem(await write.send({ headers: as(PEOPLE.adminA), raw }), 422, "validation_failed", `${label}: ${write.label}`);
      expect(sortByField(body.errors), `${label}: ${write.label}`).toEqual(sortByField(errors.map(([field, code, message]) => ({ field, code, message }))));
    }
  });

const succeed = async (res: Response, status: 200 | 201) => {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  const body = JSON.parse(text) as Record<string, any>;
  expect(validateSchema("TravelRoute", body)).toEqual([]);
  return { text, body };
};

// Fichas publicadas ficticias adicionales.
async function publishedPlaces(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) ids.push(await insertPlace(owner, { name: `Atractivo Publicado ${i + 1}` }));
  return ids;
}

const routeContent = async () =>
  (await routeRows(owner)).map(({ id, name, description, municipality_id, stops }) => ({ id, name, description, municipality_id, stops }));

// ---- Paso 1: sin sesión ------------------------------------------------------------------------------------------
// Reloj fijo para los casos de `auth_date`: el resultado no depende de cuánto tarde la prueba.
const NOW_SECONDS = Math.floor(Date.now() / 1000);
const fixedNow = () => new Date(NOW_SECONDS * 1000);
const signed = (options: Partial<Parameters<typeof signInitData>[0]> = {}) =>
  signInitData({ userId: PEOPLE.adminA, authDate: NOW_SECONDS, ...options });

interface Unauthenticated {
  name: string;
  build: (body: "válido" | "no JSON") => { headers: Record<string, string>; raw: string; query?: string; initData?: string };
}
const bodyOf = (body: "válido" | "no JSON") => (body === "válido" ? validRaw() : "{mal");
const withHeader = (name: string, header: (initData: string) => Record<string, string>, initData: () => string = () => signed()): Unauthenticated => ({
  name,
  build: (body) => {
    const value = initData();
    return { headers: header(value), raw: bodyOf(body), initData: value };
  },
});

const UNAUTHENTICATED: Unauthenticated[] = [
  { name: "sin cabecera", build: (body) => ({ headers: {}, raw: bodyOf(body) }) },
  { name: "tma sin valor", build: (body) => ({ headers: { Authorization: "tma" }, raw: bodyOf(body) }) },
  withHeader("initData de administrador con esquema Bearer", (v) => ({ Authorization: `Bearer ${v}` })),
  withHeader("initData de administrador con esquema TMA", (v) => ({ Authorization: `TMA ${v}` })),
  {
    name: "initData de administrador solo en la URL",
    build: (body) => {
      const initData = signed();
      const encoded = encodeURIComponent(initData);
      return { headers: {}, raw: bodyOf(body), query: `?initData=${encoded}&tgWebAppData=${encoded}&authorization=tma%20${encoded}`, initData };
    },
  },
  {
    name: "initData de administrador solo en el cuerpo",
    build: (body) => {
      const initData = signed();
      return { headers: {}, raw: body === "válido" ? validRaw({ initData, authorization: `tma ${initData}` }) : `tma ${initData}`, initData };
    },
  },
  withHeader("texto arbitrario como cabecera", (v) => ({ Authorization: v }), () => "texto arbitrario"),
  withHeader("texto arbitrario tras tma", tma, () => "texto arbitrario"),
  withHeader("sin hash", tma, () => signed({ afterSign: (p) => p.delete("hash") })),
  withHeader("hash repetido", tma, () => signed({ afterSign: (p) => p.append("hash", p.get("hash")!) })),
  withHeader("user cambiado por el de un administrador tras firmar", tma, () => signed({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.adminA })),
  withHeader("firmado con otro token", tma, () => signed({ token: "999999:OTRO-token-ficticio" })),
  withHeader("vencido", tma, () => signed({ authDate: NOW_SECONDS - 86401 })),
  withHeader("auth_date más de 60 segundos en el futuro", tma, () => signed({ authDate: NOW_SECONDS + 61 })),
  withHeader("sin user", tma, () => signed({ rawUser: null })),
];

describe("criterios 1 y 2: sin sesión válida", () => {
  const failing = failingDb();
  const failingDeps: Deps = { config: () => testConfig(), db: () => failing.db, now: fixedNow };
  const fixedDeps: Deps = { ...realDeps, now: fixedNow };
  beforeEach(() => void (failing.queries.length = 0));

  it("control: la misma initData con el esquema tma sí llega a la base", async () => {
    for (const write of allWrites()) {
      const res = await write.send({ headers: tma(signed()), raw: validRaw(), deps: failingDeps });
      expect(res.status, write.label).toBe(500);
    }
    expect(failing.queries.length).toBeGreaterThan(0);
  });

  it.each(UNAUTHENTICATED)("1: $name: 401 sin consultar la base ni escribir", async ({ name, build }) => {
    await withoutWrites(name, async () => {
      for (const write of allWrites()) {
        for (const body of ["válido", "no JSON"] as const) {
          for (const deps of [failingDeps, fixedDeps]) {
            await expectProblem(await write.send({ ...build(body), deps }), 401, "unauthenticated", `${name}: ${write.label}, ${body}`);
          }
        }
      }
    });
    expect(failing.queries).toEqual([]);
  });

  it("2: los cuerpos 401 son idénticos y no contienen el initData, el hash, el token ni datos de la testigo", async () => {
    const bodies = new Set<string>();
    const secrets = new Set<string>([
      BOT_TOKEN, BOT_TOKEN.split(":")[1]!, "OTRO-token-ficticio", WITNESS.name, WITNESS.description, witness,
      places.attraction, places.routeExperience, PLACE_NAMES.attraction, PLACE_NAMES.routeExperience,
    ]);
    for (const { build } of UNAUTHENTICATED) {
      for (const write of allWrites()) {
        for (const body of ["válido", "no JSON"] as const) {
          const sent = build(body);
          if (sent.initData) {
            secrets.add(sent.initData);
            const hash = new URLSearchParams(sent.initData).get("hash");
            if (hash) secrets.add(hash);
          }
          bodies.add((await expectProblem(await write.send({ ...sent, deps: fixedDeps }), 401, "unauthenticated", write.label)).text);
        }
      }
    }
    expect([...bodies]).toHaveLength(1);
    const [text] = [...bodies];
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});

// ---- Pasos 2 y 3: sin permiso ------------------------------------------------------------------------------------
// Respuesta de referencia de una cuenta sin rol: la comparten los criterios 3 y 5.
const visitorDenial = async () => (await expectProblem(await create(validRaw(), as(PEOPLE.visitor)), 403, "forbidden", "referencia")).text;

describe("criterio 3: cuenta sin rol con el aviso vigente", () => {
  it("403 forbidden con respuestas idénticas que no revelan nada, sin escrituras", async () => {
    const responses = await rejectAll(allWrites(), probes(), as(PEOPLE.visitor), 403, "forbidden", "sin rol");
    expect(responses).toHaveLength(allWrites().length * probes().length);
    expect(new Set(responses.map((r) => r.text)).size).toBe(1);
    const { text, body } = responses[0]!;
    expect(body).not.toHaveProperty("errors");
    for (const name of [WITNESS.name, VALID_NAME, ...Object.values(PLACE_NAMES)]) expect(text).not.toContain(name);
  });
});

describe("criterio 4: sin el aviso vigente", () => {
  it.each([
    ["persona sin cuenta", PEOPLE.noAccount],
    ["cuenta sin rol con aviso anterior", PEOPLE.oldNotice],
    ["administrador con aviso anterior", OLD_NOTICE_ADMIN],
    ["administrador principal sin cuenta", PRINCIPAL],
  ])("%s: 403 consent_required sin escrituras", async (label, userId) => {
    await rejectAll(allWrites(), probes(), as(userId), 403, "consent_required", label);
  });
});

describe("criterio 5: prestador autorizado", () => {
  it("403 forbidden idéntico al de una cuenta sin rol, sin escrituras", async () => {
    const reference = await visitorDenial();
    const responses = await rejectAll(allWrites(), probes(), as(PEOPLE.provider), 403, "forbidden", "prestador");
    expect(new Set([reference, ...responses.map((r) => r.text)]).size).toBe(1);
  });

  it("también al crear con paradas de su negocio y al editar una ruta con solo sus fichas", async () => {
    const own = [places.establishment, places.withPending, places.routeExperience];
    const owners = await owner.query(
      "select distinct b.provider_account_id as id from app.listings l join app.businesses b on b.id = l.business_id where l.id = any($1)",
      [own],
    );
    expect(owners.rows).toEqual([{ id: people.providerId }]);
    const ownRoute = await insertRoute(owner, { name: "Ruta Con Fichas Propias", stops: [places.establishment, places.routeExperience] });
    const reference = await visitorDenial();
    const body: [string, string][] = [["paradas propias", validRaw({ stopListingIds: own })]];
    const responses = await rejectAll([createWrite, updateWrite(ownRoute, "la propia")], body, as(PEOPLE.provider), 403, "forbidden", "fichas propias");
    expect(new Set([reference, ...responses.map((r) => r.text)]).size).toBe(1);
  });
});

describe("criterio 6: permisos que no existen o ya no existen", () => {
  it.each([
    ["registro de prestador pendiente", PEOPLE.pending],
    ["registro de prestador rechazado", REJECTED_PROVIDER],
    ["permiso de prestador revocado", REVOKED_PROVIDER],
    ["permiso de administrador revocado", PEOPLE.revoked],
  ])("%s: 403 forbidden sin escrituras", async (label, userId) => {
    await rejectAll(bothWrites(), [["válido", validRaw()]], as(userId), 403, "forbidden", label);
  });
});

describe("criterio 7: el rol no sale del cliente", () => {
  // Todo en una sola petición sobre el cuerpo válido.
  const claiming = (userId: number): Sent => ({
    headers: {
      ...tma(signInitData({ userId, extra: { role: "admin", is_admin: "true" } })),
      "x-role": "admin",
      "x-telegram-user-id": String(PEOPLE.adminA),
    },
    query: "?role=admin",
    raw: validRaw({ role: "admin", isAdmin: true, telegramUserId: String(PEOPLE.adminA) }),
  });

  it.each([["cuenta sin rol", PEOPLE.visitor], ["prestador", PEOPLE.provider]])("%s: 403 forbidden, no 422, sin escrituras", async (label, userId) => {
    await withoutWrites(label, async () => {
      for (const write of bothWrites()) await expectProblem(await write.send(claiming(userId)), 403, "forbidden", `${label}: ${write.label}`);
    });
  });

  it("control: con un administrador la misma petición pasa el permiso y falla por los campos desconocidos", async () => {
    for (const write of bothWrites()) {
      const { body } = await expectProblem(await write.send(claiming(PEOPLE.adminA)), 422, "validation_failed", write.label);
      expect(body.errors.map((e: any) => e.field).sort()).toEqual(["isAdmin", "role", "telegramUserId"]);
    }
  });
});

describe("criterio 8: los cambios de permiso valen en la petición siguiente", () => {
  const roleRequest = (url: string, headers: Record<string, string>, body: unknown) =>
    request("POST", `http://localhost/api/v1/${url}`, { headers, raw: JSON.stringify(body) });

  async function createAndEdit(headers: Record<string, string>): Promise<string> {
    const { body } = await succeed(await create(validRaw(), headers), 201);
    await succeed(await update(body.id, validRaw({ description: "Recorrido editado." }), headers), 200);
    return body.id as string;
  }

  // Tras el retiro: nombre nuevo al crear y la misma ruta al editar, sin escrituras y con las rutas guardadas intactas.
  async function deniedAfter(routeId: string, headers: Record<string, string>, code: string) {
    const saved = await routeContent();
    expect(saved.map((r) => r.id).sort()).toEqual([routeId, witness].sort());
    const body: [string, string][] = [["nombre nuevo", validRaw({ name: "Ruta Tras El Retiro" })]];
    await rejectAll([createWrite, updateWrite(routeId, "la recién creada")], body, headers, 403, code, "tras el retiro");
    expect(await routeContent()).toEqual(saved);
  }

  it("(a) autorizar con authorizeAdministrator y retirar con revokeRole, con el mismo initData", async () => {
    const headers = as(LATER_AUTHORIZED);
    await rejectAll(bothWrites(), [["válido", validRaw()]], headers, 403, "forbidden", "antes de autorizar");

    const authorized = await authorizeAdministratorHandler(realDeps)(
      roleRequest("role-grants", as(PEOPLE.adminA), { telegramUserId: String(LATER_AUTHORIZED), confirmed: true }),
    );
    expect(authorized.status).toBe(201);
    const grantId = ((await authorized.json()) as { id: string }).id;
    const routeId = await createAndEdit(headers);

    const revoked = await revokeRoleHandler(realDeps)(roleRequest(`role-grants/${grantId}/revocation`, as(PEOPLE.adminA), { confirmed: true }), {
      params: Promise.resolve({ grantId }),
    });
    expect(revoked.status).toBe(200);
    await deniedAfter(routeId, headers, "forbidden");
  });

  it("(b) el administrador revoca su propia autorización", async () => {
    const headers = as(SELF_REVOKER);
    const routeId = await createAndEdit(headers);
    const res = await revokeMyAuthorizationHandler({ ...realDeps, send: async () => ({ ok: true }) })(
      roleRequest("consents/revocations", headers, { confirmed: true }),
    );
    expect(res.status).toBe(200);
    await deniedAfter(routeId, headers, "consent_required");
  });
});

describe("criterio 9: controles positivos", () => {
  const actors: [string, number, () => Promise<string>][] = [
    [
      "administrador principal sin fila en role_grants",
      PRINCIPAL,
      async () => {
        const id = await createAccount(owner, PRINCIPAL, "Administrador Principal Ficticio");
        expect((await owner.query("select 1 from app.role_grants where telegram_user_id = $1", [PRINCIPAL])).rows).toEqual([]);
        return id;
      },
    ],
    ["cuenta con permisos de prestador y de administrador", BOTH_ROLES, async () => bothRolesId],
    ["administrador", PEOPLE.adminA, async () => people.adminAId],
  ];

  it.each(actors)("%s: crea (201) y edita (200) la ruta creada", async (_label, userId, accountId) => {
    const actorId = await accountId();
    const sent = validBody();
    const { body: created } = await succeed(await create(JSON.stringify(sent), as(userId)), 201);
    await succeed(await update(created.id, JSON.stringify(sent), as(userId)), 200);

    const added = (await routeRows(owner)).filter((r) => r.id !== witness);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      id: created.id,
      name: sent.name,
      description: sent.description,
      created_by_account_id: actorId,
      updated_by_account_id: actorId,
    });
    expect(added[0]!.stops.map((s) => s.listing_id)).toEqual(sent.stopListingIds);
  });
});

// ---- Paso 4: paradas no publicadas -------------------------------------------------------------------------------
const NOT_PUBLISHED = "Esa ficha no está publicada.";
const NOT_FOUND = "Esa ficha no existe.";

describe("criterio 10: paradas sin versión publicada o inexistentes", () => {
  const cases: [string, () => string, string, string][] = [
    ["en borrador", () => places.draft, "not_published", NOT_PUBLISHED],
    ["pendiente", () => places.pending, "not_published", NOT_PUBLISHED],
    ["rechazada", () => places.rejected, "not_published", NOT_PUBLISHED],
    ["inexistente", () => UNKNOWN, "not_found", NOT_FOUND],
  ];

  it.each(cases)("parada %s en la posición 1 y en la 10", async (label, id, code, message) => {
    const nine = await publishedPlaces(9);
    for (const position of [0, 9]) {
      const stopListingIds = [...nine.slice(0, position), id(), ...nine.slice(position)];
      expect(stopListingIds).toHaveLength(10);
      await expectInvalid(validRaw({ stopListingIds }), [[`stopListingIds[${position}]`, code, message]], `${label} en ${position}`);
    }
  });
});

describe("criterio 11: identificadores de otras entidades como parada", () => {
  const versionId = async (listingId: string, status: string) =>
    (await owner.query("select id from app.listing_versions where listing_id = $1 and status = $2", [listingId, status])).rows[0].id as string;
  const cases: [string, () => string | Promise<string>][] = [
    ["una versión publicada", () => versionId(places.attraction, "published")],
    ["una versión pendiente", () => versionId(places.withPending, "pending")],
    ["un municipio", () => MANIZALES.id],
    ["la ruta testigo", () => witness],
    ["una cuenta", () => people.adminAId],
  ];

  it.each(cases)("%s: not_found", async (label, id) => {
    await expectInvalid(
      validRaw({ stopListingIds: [places.attraction, await id()] }),
      [["stopListingIds[1]", "not_found", NOT_FOUND]],
      label,
    );
  });
});

describe("criterio 12: publicada con una versión más nueva", () => {
  const PUBLISHED_NAME = "Posada Con Cambios Ficticia";

  it.each(["draft", "pending", "rejected"])("versión nueva %s: se acepta y solo se muestra lo publicado", async (status) => {
    const place = await insertPlace(owner, { name: PUBLISHED_NAME, kind: "establishment", municipalityId: SUPIA.id });
    const newName = `Nombre Nuevo Sin Publicar ${status}`;
    await owner.query(
      `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url, rejection_reason)
       select listing_id, 2, $2, $3::text, lower($3::text), $4, category_id, description, schedule, contact, maps_url, $5
       from app.listing_versions where listing_id = $1 and version_number = 1`,
      [place, status, newName, FILADELFIA.id, status === "rejected" ? "Motivo ficticio" : null],
    );
    const raw = validRaw({ stopListingIds: [place, places.attraction] });
    const created = await succeed(await create(raw, as(PEOPLE.adminA)), 201);
    const updated = await succeed(await update(created.body.id, raw, as(PEOPLE.adminA)), 200);
    for (const { text, body } of [created, updated]) {
      expect(body.stops[0].place.name).toBe(PUBLISHED_NAME);
      expect(body.stops[0].place.municipality).toEqual({ id: SUPIA.id, name: SUPIA.name });
      expect(text).not.toContain(newName);
    }
  });
});

// ---- Paso 5: límites (D-222) -------------------------------------------------------------------------------------
const LONG_NAME: FieldErrorTuple = ["name", "too_long", "El nombre admite hasta 100 caracteres."];
const LONG_DESCRIPTION: FieldErrorTuple = ["description", "too_long", "La descripción admite hasta 1500 caracteres."];
const TOO_FEW: FieldErrorTuple = ["stopListingIds", "too_few", "Elige al menos 2 paradas."];
const TOO_MANY: FieldErrorTuple = ["stopListingIds", "too_many", "Una ruta admite como máximo 10 paradas."];

describe("criterio 13: límites enviados directamente al backend", () => {
  const cases: [string, () => Promise<Record<string, unknown>> | Record<string, unknown>, FieldErrorTuple][] = [
    ["nombre de 101 letras", () => ({ name: "a".repeat(101) }), LONG_NAME],
    ["nombre de 101 emojis", () => ({ name: "🌄".repeat(101) }), LONG_NAME],
    ["descripción de 1501", () => ({ description: "b".repeat(1501) }), LONG_DESCRIPTION],
    ["0 paradas", () => ({ stopListingIds: [] }), TOO_FEW],
    ["1 parada", () => ({ stopListingIds: [places.attraction] }), TOO_FEW],
    ["11 paradas", async () => ({ stopListingIds: await publishedPlaces(11) }), TOO_MANY],
  ];

  it.each(cases)("%s", async (label, overrides, error) => {
    await expectInvalid(validRaw(await overrides()), [error], label);
  });
});

describe("criterio 14: intentos de evasión", () => {
  const cases: [string, () => Promise<Record<string, unknown>> | Record<string, unknown>, FieldErrorTuple[]][] = [
    ["nombre de 101 rodeado de espacios", () => ({ name: `   \n\t${"a".repeat(101)}\t\n   ` }), [LONG_NAME]],
    [
      "nombre de 101, descripción de 1501 y 1 parada",
      () => ({ name: "a".repeat(101), description: "b".repeat(1501), stopListingIds: [places.attraction] }),
      [LONG_NAME, LONG_DESCRIPTION, TOO_FEW],
    ],
    [
      "11 paradas con una en borrador y otra repetida",
      async () => {
        const nine = await publishedPlaces(9);
        return { stopListingIds: [...nine, places.draft, nine[0]] };
      },
      [TOO_MANY],
    ],
    ["11 veces la misma ficha", () => ({ stopListingIds: Array(11).fill(places.attraction) }), [TOO_MANY]],
    [
      "sin confirmed",
      () => ({ confirmed: undefined }),
      [["confirmed", "confirmation_required", "Debes confirmar la operación para continuar."]],
    ],
  ];

  it.each(cases)("%s", async (label, overrides, errors) => {
    await expectInvalid(validRaw(await overrides()), errors, label);
  });
});

describe("criterio 15: bordes que sí se aceptan", () => {
  it.each([2, 10])("nombre de 100, descripción de 1500 y %i paradas", async (count) => {
    const name = `Á${"🌄".repeat(99)}`;
    const description = `Ñ${"b".repeat(1498)}🌿`;
    expect([[...name].length, [...description].length]).toEqual([100, 1500]);
    // En orden inverso al de la siembra, para que el orden guardado solo pueda venir de la petición.
    const stopListingIds = (await publishedPlaces(count)).reverse();
    const raw = validRaw({ name, description, stopListingIds });
    const saved = async (id: string) => {
      const row = (await routeRows(owner)).find((r) => r.id === id)!;
      expect(row).toMatchObject({ name, description });
      expect(row.stops).toEqual(stopListingIds.map((listing_id, index) => ({ position: index + 1, listing_id })));
    };
    const { body } = await succeed(await create(raw, as(PEOPLE.adminA)), 201);
    await saved(body.id);
    await succeed(await update(body.id, raw, as(PEOPLE.adminA)), 200);
    await saved(body.id);
  });
});

describe("criterio 16: segunda barrera en la base", () => {
  const FUNCTION = "app.save_travel_route(uuid,text,text,text,uuid,uuid[],uuid,timestamptz)";
  let app: Pool;
  beforeAll(() => void (app = new Pool({ connectionString: process.env.TEST_APP_URL, max: 1 })));
  afterAll(async () => void (await app.end()));

  const save = (routeId: string | null, name: string, description: string, stops: string[], client: Pick<Pool, "query"> = app) =>
    client.query("select app.save_travel_route($1, $2, $3, $4, null, $5::uuid[], $6, now()) as id", [
      routeId, name, "ruta directa", description, stops, people.adminAId,
    ]);

  it("la conexión usa el rol eje_app", async () => {
    expect((await app.query("select current_user as role")).rows[0].role).toBe("eje_app");
  });

  it("INSERT, UPDATE, DELETE y TRUNCATE directos fallan con 42501, sin escrituras", async () => {
    const statements = [
      "insert into app.travel_routes (name, name_normalized, description) values ('Directa', 'directa', 'd')",
      "update app.travel_routes set name = 'Directa'",
      "delete from app.travel_routes",
      "truncate app.travel_routes",
      `insert into app.travel_route_stops (travel_route_id, position, listing_id) values ('${witness}', 3, '${places.establishment}')`,
      "update app.travel_route_stops set position = position",
      "delete from app.travel_route_stops",
      "truncate app.travel_route_stops",
    ];
    await withoutWrites("sentencias directas", async () => {
      for (const statement of statements) await expect(app.query(statement), statement).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("control: la función con datos válidos sí guarda (dentro de una transacción que se deshace)", async () => {
    const client = await app.connect();
    try {
      for (const routeId of [null, witness]) {
        await client.query("begin");
        const { rows } = await save(routeId, "Directa", "d", [places.attraction, places.establishment], client as unknown as Pool);
        expect(rows[0].id).toBeTruthy();
        await client.query("rollback");
      }
    } finally {
      client.release();
    }
  });

  const rejections: [string, () => Promise<[string, string, string[]]> | [string, string, string[]], Record<string, string>][] = [
    ["nombre de 101", () => ["a".repeat(101), "d", [places.attraction, places.establishment]], { code: "23514", constraint: "travel_routes_name_check" }],
    ["descripción de 1501", () => ["Directa", "b".repeat(1501), [places.attraction, places.establishment]], { code: "23514", constraint: "travel_routes_description_check" }],
    ["1 parada", () => ["Directa", "d", [places.attraction]], { code: "23514", constraint: "travel_routes_min_stops" }],
    ["11 paradas distintas", async () => ["Directa", "d", await publishedPlaces(11)], { code: "23514", constraint: "travel_route_stops_position_check" }],
    ["parada en borrador", () => ["Directa", "d", [places.attraction, places.draft]], { code: "P0001", message: "stop_not_published" }],
    ["parada inexistente", () => ["Directa", "d", [places.attraction, UNKNOWN]], { code: "P0001", message: "stop_not_published" }],
  ];

  it.each(rejections)("save_travel_route con %s falla por ese motivo, al crear y al editar", async (label, args, error) => {
    const [name, description, stops] = await args();
    await withoutWrites(label, async () => {
      for (const routeId of [null, witness]) await expect(save(routeId, name, description, stops), `${label} ${routeId}`).rejects.toMatchObject(error);
    });
  });

  it("PUBLIC, anon, authenticated y service_role no ejecutan la función", async () => {
    expect((await owner.query("select 1 from pg_proc where pronamespace = 'app'::regnamespace and proname = 'save_travel_route'")).rows).toHaveLength(1);
    for (const role of ["anon", "authenticated", "service_role"]) {
      const { rows } = await owner.query("select has_function_privilege($1, $2, 'EXECUTE') as ok", [role, FUNCTION]);
      expect(rows[0].ok, role).toBe(false);
    }
    // `grantee = 0` es PUBLIC.
    const open = await owner.query(
      "select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::regprocedure and a.grantee = 0",
      [FUNCTION],
    );
    expect(open.rows).toEqual([]);
  });
});

// ---- Paso 6: lo rechazado no escribe -----------------------------------------------------------------------------
describe("criterio 17: una petición de cada clase rechazada, seguidas", () => {
  it("no cambia rutas, paradas, auditoría ni el detalle de la testigo", async () => {
    // Una ruta creada por la API deja una fila en la auditoría: así hay contenido previo que comparar en las tres tablas.
    await succeed(await create(validRaw({ name: "Ruta Previa Ficticia" }), as(PEOPLE.adminB)), 201);
    const eleven = await publishedPlaces(11);
    const tables = async () => {
      const all = await snapshot(owner);
      return { travel_routes: all.travel_routes!, travel_route_stops: all.travel_route_stops!, audit_events: all.audit_events! };
    };
    const detail = async () => (await succeed(await getRoute(witness, as(PEOPLE.visitor)), 200)).body;
    const before = await tables();
    for (const rows of Object.values(before)) expect(rows.length).toBeGreaterThan(0);
    const witnessBefore = await detail();
    expect(witnessBefore.updatedAt).toBeTruthy();

    const admin = as(PEOPLE.adminA);
    const classes: [string, Record<string, string>, string, number, string][] = [
      ["401", {}, validRaw(), 401, "unauthenticated"],
      ["consent_required", as(OLD_NOTICE_ADMIN), validRaw(), 403, "consent_required"],
      ["forbidden", as(PEOPLE.visitor), validRaw(), 403, "forbidden"],
      ["parada no publicada", admin, validRaw({ stopListingIds: [places.attraction, places.draft] }), 422, "validation_failed"],
      ["parada inexistente", admin, validRaw({ stopListingIds: [places.attraction, UNKNOWN] }), 422, "validation_failed"],
      ["nombre largo", admin, validRaw({ name: "a".repeat(101) }), 422, "validation_failed"],
      ["descripción larga", admin, validRaw({ description: "b".repeat(1501) }), 422, "validation_failed"],
      ["pocas paradas", admin, validRaw({ stopListingIds: [places.attraction] }), 422, "validation_failed"],
      ["demasiadas paradas", admin, validRaw({ stopListingIds: eleven }), 422, "validation_failed"],
    ];
    for (const write of bothWrites()) {
      for (const [label, headers, raw, status, code] of classes) {
        await expectProblem(await write.send({ headers, raw }), status, code, `${write.label}: ${label}`);
      }
    }

    expect(await tables()).toEqual(before);
    expect(await detail()).toEqual(witnessBefore);
  });
});
