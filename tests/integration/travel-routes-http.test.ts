/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Deps } from "@/server/http/deps";
import {
  createTravelRouteHandler,
  getTravelRouteHandler,
  listTravelRoutesHandler,
  updateTravelRouteHandler,
} from "@/server/http/handlers";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { validateSchema } from "../helpers/openapi";
import { snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import {
  FILADELFIA,
  insertPlace,
  insertRoute,
  MANIZALES,
  PENDING_TEXT,
  PEOPLE,
  PLACE_NAMES,
  routeEvents,
  routeRows,
  seedPeople,
  seedPlaces,
  SUPIA,
  type People,
  type Places,
} from "../helpers/travel-routes";

// F040, criterios 4, 7, 7a, 8, 10, 12, 14, 14a, 16, 21, 22 y 23: las 4 operaciones de rutas viajeras por petición HTTP.
let owner: Pool;
let people: People;
let places: Places;
const real = appDb();
let clock: () => Date = () => new Date();
const deps: Deps = { config: () => testConfig(), db: () => real, now: () => clock() };

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await real.destroy();
});
beforeEach(async () => {
  clock = () => new Date();
  await resetDb(owner);
  people = await seedPeople(owner);
  places = await seedPlaces(owner, people.providerId);
});

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
// Reloj fijo posterior al `auth_date` firmado (el initData vale 24 horas), a `hours` horas de este arranque.
const START = Date.now();
const at = (hours: number) => new Date(START + hours * 3_600_000);
const as = (userId: number) => tma(signInitData({ userId }));
const BASE = "http://localhost/api/v1/travel-routes";
const context = (travelRouteId: string) => ({ params: Promise.resolve({ travelRouteId }) });
const init = (method: string, headers: Record<string, string>, raw: string) => ({ method, headers: { "Content-Type": "application/json", ...headers }, body: raw });

const createRaw = (raw: string, headers: Record<string, string>) => createTravelRouteHandler(deps)(new Request(BASE, init("POST", headers, raw)));
const updateRaw = (id: string, raw: string, headers: Record<string, string>) =>
  updateTravelRouteHandler(deps)(new Request(`${BASE}/${id}`, init("PUT", headers, raw)), context(id));
const create = (body: unknown, userId: number = PEOPLE.adminA) => createRaw(JSON.stringify(body), as(userId));
const update = (id: string, body: unknown, userId: number = PEOPLE.adminA) => updateRaw(id, JSON.stringify(body), as(userId));
const get = (id: string, headers: Record<string, string> = as(PEOPLE.visitor)) =>
  getTravelRouteHandler(deps)(new Request(`${BASE}/${id}`, { headers }), context(id));
const list = (query = "", headers: Record<string, string> = as(PEOPLE.visitor)) =>
  listTravelRoutesHandler(deps)(new Request(`${BASE}${query}`, { headers }));

const input = (overrides: Record<string, unknown> = {}) => ({
  name: "Ruta Ficticia",
  description: "Recorrido ficticio.",
  stopListingIds: [places.attraction, places.establishment],
  confirmed: true,
  ...overrides,
});
const problemOf = async (res: Response) => {
  expect(res.headers.get("content-type")).toContain("application/problem+json");
  const body = (await res.json()) as Record<string, any>;
  expect(validateSchema("Problem", body)).toEqual([]);
  return body;
};
const byField = (errors: { field: string; code: string; message: string }[]) => [...errors].sort((a, b) => a.field.localeCompare(b.field));
async function expect422(res: Response, errors: [string, string, string][], label: string) {
  expect(res.status, label).toBe(422);
  const body = await problemOf(res);
  expect(body.code, label).toBe("validation_failed");
  expect(byField(body.errors), label).toEqual(byField(errors.map(([field, code, message]) => ({ field, code, message }))));
}
const made = async (overrides: Record<string, unknown> = {}, userId: number = PEOPLE.adminA) => {
  const res = await create(input(overrides), userId);
  expect(res.status).toBe(201);
  return (await res.json()) as Record<string, any>;
};

// Ejecuta el caso en crear y en editar (sobre una ruta existente) y comprueba que no escribe nada.
async function rejectedInBoth(raw: string, errors: [string, string, string][], label: string) {
  const id = (await owner.query("select id from app.travel_routes limit 1")).rows[0]?.id ?? (await insertRoute(owner, { name: "Ruta Existente", stops: [places.attraction, places.establishment] }));
  const before = await snapshotAll(owner);
  await expect422(await createRaw(raw, as(PEOPLE.adminA)), errors, `crear: ${label}`);
  await expect422(await updateRaw(id, raw, as(PEOPLE.adminA)), errors, `editar: ${label}`);
  expect(await snapshotAll(owner), label).toEqual(before);
}

const NAME = {
  required: ["name", "required", "El nombre es obligatorio."],
  long: ["name", "too_long", "El nombre admite hasta 100 caracteres."],
  control: ["name", "invalid_format", "El nombre tiene caracteres no permitidos."],
} as const satisfies Record<string, [string, string, string]>;
const DESCRIPTION = {
  required: ["description", "required", "La descripción es obligatoria."],
  long: ["description", "too_long", "La descripción admite hasta 1500 caracteres."],
  control: ["description", "invalid_format", "La descripción tiene caracteres no permitidos."],
} as const satisfies Record<string, [string, string, string]>;
const tup = (value: readonly [string, string, string]): [string, string, string] => [value[0], value[1], value[2]];

describe("criterio 4: forma del cuerpo y límites de texto", () => {
  const cases: [string, Record<string, unknown>, [string, string, string][]][] = [
    ["nombre de 101 y descripción de 1501", { name: "a".repeat(101), description: "b".repeat(1501) }, [tup(NAME.long), tup(DESCRIPTION.long)]],
    ["nombre de 101 emojis", { name: "🌄".repeat(101) }, [tup(NAME.long)]],
    ...(["name", "description"] as const).flatMap((field) =>
      ([["ausente", undefined], ["null", null], ["vacío", ""], ["solo espacios", "   \n\t "], ["número", 5], ["lista", ["x"]], ["objeto", {}], ["booleano", true]] as const).map(
        ([label, value]): [string, Record<string, unknown>, [string, string, string][]] => [
          `${field} ${label}`, { [field]: value }, [tup(field === "name" ? NAME.required : DESCRIPTION.required)],
        ],
      ),
    ),
    ...["\n", "\t", "\r", "\u0000", "\u0001", "\u007f", "\u0085"].map(
      (c): [string, Record<string, unknown>, [string, string, string][]] => [`control ${c.charCodeAt(0)} en el nombre`, { name: `Ruta${c}Ficticia` }, [tup(NAME.control)]],
    ),
    ...["\r\n", "\r", "\u0000", "\u0001", "\u007f", "\u000b"].map(
      (c): [string, Record<string, unknown>, [string, string, string][]] => [`control ${[...c].map((x) => x.charCodeAt(0))} en la descripción`, { description: `Uno${c}Dos` }, [tup(DESCRIPTION.control)]],
    ),
    ["campo desconocido", { price: 10 }, [["price", "unknown_field", "Este dato no se reconoce."]]],
    ["confirmed ausente", { confirmed: undefined }, [["confirmed", "confirmation_required", "Debes confirmar la operación para continuar."]]],
    ["confirmed false", { confirmed: false }, [["confirmed", "confirmation_required", "Debes confirmar la operación para continuar."]]],
    ["confirmed texto", { confirmed: "true" }, [["confirmed", "confirmation_required", "Debes confirmar la operación para continuar."]]],
  ];

  it.each(cases)("%s: 422 en crear y editar, sin escrituras", async (label, overrides, errors) => {
    await rejectedInBoth(JSON.stringify(input(overrides)), errors, label);
  });

  it.each([["no es JSON", "{mal"], ["vacío", ""], ["arreglo", "[]"], ["null", "null"], ["texto", '"hola"'], ["número", "7"]])(
    "cuerpo que no es un objeto JSON (%s): invalid_json",
    async (label, raw) => {
      await rejectedInBoth(raw, [["body", "invalid_json", "La solicitud no tiene un formato válido."]], label);
    },
  );

  it("100 y 1500 puntos de código con espacios en los extremos guardan recortados y conservan saltos y tabulaciones", async () => {
    const name = `Á${"🌄".repeat(98)}ñ`;
    const description = `Más\n\tdetalles ${"🌿".repeat(1500 - 14 - 1)}é`;
    expect([...name]).toHaveLength(100);
    expect([...description]).toHaveLength(1500);
    const created = await made({ name: `  \n${name}\t  `, description: `\r\n  ${description}  \r\n` });
    expect(created.name).toBe(name);
    expect(created.description).toBe(description);
    expect((await routeRows(owner))[0]).toMatchObject({ name, description });
    const other = `B${name.slice(1)}`;
    const res = await update(created.id, input({ name: ` ${other} `, description: ` ${description} ` }));
    expect(res.status).toBe(200);
    expect((await routeRows(owner))[0]).toMatchObject({ name: other, description });
  });
});

describe("criterio 7: crear y municipio", () => {
  it("201 con un TravelRoute válido, paradas numeradas en el orden enviado; visible de inmediato sin responsables", async () => {
    const res = await create(input({ municipalityId: SUPIA.id, stopListingIds: [places.routeExperience, places.attraction, places.establishment] }));
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(validateSchema("TravelRoute", created)).toEqual([]);
    expect(created.municipality).toEqual({ id: SUPIA.id, name: SUPIA.name });
    expect(created.stops.map((s: any) => [s.number, s.place.id, s.place.kind])).toEqual([
      [1, places.routeExperience, "route_experience"], [2, places.attraction, "attraction"], [3, places.establishment, "establishment"],
    ]);

    const detail = await get(created.id);
    expect(detail.status).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody).toEqual(created);
    const page = await list();
    expect(page.status).toBe(200);
    const pageBody = await page.json();
    expect(validateSchema("TravelRouteSummaryPage", pageBody)).toEqual([]);
    expect(pageBody).toEqual({ page: 1, pageSize: 20, total: 1, items: [{ id: created.id, name: "Ruta Ficticia", municipality: { id: SUPIA.id, name: SUPIA.name }, stopCount: 3 }] });

    const text = JSON.stringify([created, detailBody, pageBody]);
    for (const secret of [people.adminAId, people.providerId, "Administrador Ficticio", "Prestador Ficticio", String(PEOPLE.adminA), String(PEOPLE.provider)]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/createdBy|updatedBy|business|contact/i);
  });

  it.each([["omitido", undefined], ["null", null]])("municipio %s: se guarda sin municipio", async (_label, municipalityId) => {
    const created = await made({ municipalityId });
    expect(created.municipality).toBeNull();
    expect((await routeRows(owner))[0]!.municipality_id).toBeNull();
  });

  const municipalityCases: [string, unknown, [string, string, string]][] = [
    ["inexistente", UNKNOWN, ["municipalityId", "not_found", "El municipio elegido ya no existe. Actualiza la pantalla."]],
    ["mal formado", "abc", ["municipalityId", "invalid", "El municipio elegido no es válido."]],
    ["vacío", "", ["municipalityId", "invalid", "El municipio elegido no es válido."]],
    ["número", 7, ["municipalityId", "invalid", "El municipio elegido no es válido."]],
  ];
  it.each(municipalityCases)("municipio %s: 422 sin escrituras", async (label, municipalityId, error) => {
    await rejectedInBoth(JSON.stringify(input({ municipalityId })), [error], label);
  });
});

describe("criterio 7a: solo la versión publicada de las paradas", () => {
  it("crear, editar y ver traen el nombre y el municipio publicados, sin texto pendiente y con las claves exactas", async () => {
    const body = input({ municipalityId: MANIZALES.id, stopListingIds: [places.withPending, places.attraction] });
    const createdRes = await create(body);
    expect(createdRes.status).toBe(201);
    const createdText = await createdRes.text();
    const id = JSON.parse(createdText).id as string;
    const updatedRes = await update(id, body);
    expect(updatedRes.status).toBe(200);
    for (const text of [createdText, await updatedRes.text(), await (await get(id)).text()]) {
      const route = JSON.parse(text);
      expect(route.stops[0].place).toEqual({ id: places.withPending, kind: "establishment", name: PLACE_NAMES.withPending, municipality: { id: SUPIA.id, name: SUPIA.name } });
      for (const stop of route.stops) expect(Object.keys(stop.place).sort()).toEqual(["id", "kind", "municipality", "name"]);
      for (const secret of [PLACE_NAMES.pendingName, FILADELFIA.name, FILADELFIA.id, PENDING_TEXT]) expect(text).not.toContain(secret);
    }
  });
});

describe("criterio 8: lista y detalle", () => {
  it("ordena sin mayúsculas ni tildes, pagina e informa el total", async () => {
    for (const name of ["delta", "Árbol", "cacao", "Bosque", "abeja"]) await insertRoute(owner, { name });
    const first = await (await list("?page=1&pageSize=2")).json();
    const second = await (await list("?page=2&pageSize=2")).json();
    const third = await (await list("?page=3&pageSize=2")).json();
    expect([first.total, second.total, third.total]).toEqual([5, 5, 5]);
    expect([...first.items, ...second.items, ...third.items].map((i: any) => i.name)).toEqual(["abeja", "Árbol", "Bosque", "cacao", "delta"]);
    expect(first).toMatchObject({ page: 1, pageSize: 2 });
    expect(first.items[0]).toMatchObject({ municipality: null, stopCount: 0 });
    expect((await (await list("?pageSize=50")).json()).items).toHaveLength(5);
  });

  it.each([["page=0", "page"], ["page=1.5", "page"], ["page=abc", "page"], ["pageSize=0", "pageSize"], ["pageSize=51", "pageSize"], ["pageSize=2.5", "pageSize"]])(
    "%s responde 422",
    async (query, field) => {
      await expect422(await list(`?${query}`), [[field, "invalid", "El valor indicado no es válido."]], query);
    },
  );

  it.each([["inexistente", UNKNOWN], ["mal formado", "abc"]])("detalle con id %s: 404", async (_label, id) => {
    const res = await get(id);
    expect(res.status).toBe(404);
    expect((await problemOf(res)).code).toBe("not_found");
  });

  it("sin identidad válida 401; sin cuenta o con aviso anterior 403 consent_required", async () => {
    const id = await insertRoute(owner, { name: "Ruta Existente" });
    for (const call of [(h: Record<string, string>) => list("", h), (h: Record<string, string>) => get(id, h)]) {
      for (const headers of [{}, tma(signInitData({ userId: PEOPLE.visitor, token: "9:otro" }))] as Record<string, string>[]) {
        const res = await call(headers);
        expect(res.status).toBe(401);
        expect((await problemOf(res)).code).toBe("unauthenticated");
      }
      for (const userId of [PEOPLE.noAccount, PEOPLE.oldNotice]) {
        const res = await call(as(userId));
        expect(res.status).toBe(403);
        expect((await problemOf(res)).code).toBe("consent_required");
      }
      expect((await call(as(PEOPLE.provider))).status).toBe(200);
    }
  });
});

describe("criterios 10, 12 y 16: paradas", () => {
  const stop = (n: number, code: "invalid" | "not_found" | "not_published" | "duplicate_item"): [string, string, string] => [
    `stopListingIds[${n}]`,
    code,
    { invalid: "Esa ficha no es válida.", not_found: "Esa ficha no existe.", not_published: "Esa ficha no está publicada.", duplicate_item: "Esa ficha ya está en la ruta." }[code],
  ];

  it.each(["draft", "pending", "rejected"] as const)("10: parada %s sin versión publicada: not_published", async (key) => {
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: [places.attraction, places[key]] })), [stop(1, "not_published")], key);
  });

  it("10: inexistente y varias a la vez dan un error por cada una", async () => {
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: [UNKNOWN, places.attraction] })), [stop(0, "not_found")], "inexistente");
    await rejectedInBoth(
      JSON.stringify(input({ stopListingIds: [places.draft, UNKNOWN, places.attraction, places.pending, places.rejected] })),
      [stop(0, "not_published"), stop(1, "not_found"), stop(3, "not_published"), stop(4, "not_published")],
      "varias",
    );
  });

  it.each([["texto sin forma de UUID", "abc"], ["vacío", ""], ["número", 5], ["null", null], ["objeto", {}]])("10: elemento %s: invalid", async (label, value) => {
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: [places.attraction, value] })), [stop(1, "invalid")], label);
  });

  it.each([["ausente", undefined], ["null", null]])("10: stopListingIds %s: required", async (label, value) => {
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: value })), [["stopListingIds", "required", "Elige al menos 2 paradas."]], label);
  });

  it.each([["texto", "abc"], ["número", 2], ["objeto", {}], ["booleano", false]])("10: stopListingIds %s: invalid", async (label, value) => {
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: value })), [["stopListingIds", "invalid", "El valor indicado no es válido."]], label);
  });

  it("10: una ficha publicada con versión pendiente se acepta", async () => {
    await made({ stopListingIds: [places.withPending, places.attraction] });
  });

  it("12: cada repetición da duplicate_item y la primera aparición no", async () => {
    const [a, b] = [places.attraction, places.establishment];
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: [a, b, a, a] })), [stop(2, "duplicate_item"), stop(3, "duplicate_item")], "A B A A");
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: [a, a.toUpperCase()] })), [stop(1, "duplicate_item")], "mayúsculas");
  });

  it.each([0, 1])("16: %i paradas: too_few", async (count) => {
    await rejectedInBoth(
      JSON.stringify(input({ stopListingIds: [places.attraction].slice(0, count) })),
      [["stopListingIds", "too_few", "Elige al menos 2 paradas."]],
      `${count}`,
    );
  });

  const published = async (count: number) => {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      ids.push(await insertPlace(owner, { name: `Atractivo Numerado ${i}` }));
    }
    return ids;
  };

  it("16: 11 paradas: too_many; 2 y 10 se guardan en crear y en editar", async () => {
    const ids = await published(11);
    await rejectedInBoth(JSON.stringify(input({ stopListingIds: ids })), [["stopListingIds", "too_many", "Una ruta admite como máximo 10 paradas."]], "11");
    const two = await made({ name: "Ruta Dos", stopListingIds: ids.slice(0, 2) });
    expect(two.stops).toHaveLength(2);
    const ten = await made({ name: "Ruta Diez", stopListingIds: ids.slice(0, 10) });
    expect(ten.stops.map((s: any) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(validateSchema("TravelRoute", ten)).toEqual([]);
    const toTen = await update(two.id, input({ name: "Ruta Dos", stopListingIds: ids.slice(1, 11) }));
    expect(toTen.status).toBe(200);
    expect((await toTen.json()).stops.map((s: any) => s.place.id)).toEqual(ids.slice(1, 11));
    expect((await update(ten.id, input({ name: "Ruta Diez", stopListingIds: ids.slice(0, 2) }))).status).toBe(200);
  });
});

describe("criterio 14: editar", () => {
  it("reemplaza nombre, descripción, municipio y paradas; createdAt no cambia y updatedAt avanza", async () => {
    clock = () => at(1);
    const created = await made({ municipalityId: SUPIA.id });
    clock = () => at(2);
    const res = await update(created.id, input({ name: "Ruta Nueva", description: "Otra descripción.", municipalityId: undefined, stopListingIds: [places.routeExperience, places.withPending, places.attraction] }), PEOPLE.adminB);
    expect(res.status).toBe(200);
    const updated = await res.json();
    expect(validateSchema("TravelRoute", updated)).toEqual([]);
    expect(updated).toMatchObject({ id: created.id, name: "Ruta Nueva", description: "Otra descripción.", municipality: null });
    expect(updated.stops.map((s: any) => [s.number, s.place.id])).toEqual([[1, places.routeExperience], [2, places.withPending], [3, places.attraction]]);
    expect(updated.createdAt).toBe(created.createdAt);
    expect(Date.parse(updated.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
    expect(await (await get(created.id)).json()).toEqual(updated);
    const [row] = await routeRows(owner);
    expect(row!.stops.map((s) => s.position)).toEqual([1, 2, 3]);
  });

  it("conservar el nombre propio con otras mayúsculas responde 200; el de otra ruta, 409 sin cambios", async () => {
    const first = await made({ name: "Ruta Primera" });
    const second = await made({ name: "Ruta Segunda" });
    expect((await update(first.id, input({ name: "RUTA primera" }))).status).toBe(200);
    const before = await snapshotAll(owner);
    const res = await update(second.id, input({ name: "ruta  PRÍMERA", stopListingIds: [places.routeExperience, places.withPending] }));
    expect(res.status).toBe(409);
    const body = await problemOf(res);
    expect(body).toMatchObject({ code: "duplicate", detail: "Ya existe una ruta viajera con ese nombre." });
    expect(body.errors).toBeUndefined();
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it.each([["inexistente", UNKNOWN], ["mal formado", "abc"]])("id %s con cuerpo válido: 404 sin escrituras", async (_label, id) => {
    await made();
    const before = await snapshotAll(owner);
    const res = await update(id, input({ name: "Otra" }));
    expect(res.status).toBe(404);
    expect(await problemOf(res)).toMatchObject({ code: "not_found", detail: "La ruta ya no existe." });
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("orden de respuestas: 422 de forma antes que 404, 404 antes que paradas y municipio, y estos antes que 409", async () => {
    await made({ name: "Ruta Primera" });
    const second = await made({ name: "Ruta Segunda" });
    expect((await update(UNKNOWN, input({ name: "" }))).status).toBe(422);
    expect((await update(UNKNOWN, input({ stopListingIds: [places.draft, places.attraction], municipalityId: UNKNOWN }))).status).toBe(404);
    await expect422(
      await update(second.id, input({ name: "Ruta Primera", municipalityId: UNKNOWN, stopListingIds: [places.attraction, places.draft] })),
      [["municipalityId", "not_found", "El municipio elegido ya no existe. Actualiza la pantalla."], ["stopListingIds[1]", "not_published", "Esa ficha no está publicada."]],
      "antes que 409",
    );
  });
});

describe("criterio 14a: guardar sin cambios y ediciones simultáneas", () => {
  it("(a) el mismo contenido responde 200, avanza updated_at y deja un evento más", async () => {
    clock = () => at(1);
    const created = await made();
    clock = () => at(2);
    expect((await update(created.id, input())).status).toBe(200);
    expect((await routeRows(owner))[0]!.updated_at).toEqual(at(2));
    expect((await routeEvents(owner, created.id)).filter((e) => e.action === "travel_route.updated")).toHaveLength(1);
  });

  it("(b) dos PUT simultáneos responden 200 y la ruta coincide entera con uno de los dos", async () => {
    const created = await made();
    const one = { name: "Versión Uno", description: "Descripción uno.", municipalityId: MANIZALES.id, stopListingIds: [places.routeExperience, places.withPending, places.attraction], confirmed: true };
    const two = { name: "Versión Dos", description: "Descripción dos.", municipalityId: SUPIA.id, stopListingIds: [places.establishment, places.routeExperience], confirmed: true };
    for (let round = 0; round < 10; round++) {
      const [a, b] = await Promise.all([update(created.id, one, PEOPLE.adminA), update(created.id, two, PEOPLE.adminB)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const [row] = await routeRows(owner);
      const winner = row!.name === one.name ? one : two;
      expect(row).toMatchObject({ name: winner.name, description: winner.description, municipality_id: winner.municipalityId });
      expect(row!.stops).toEqual(winner.stopListingIds.map((listing_id, index) => ({ position: index + 1, listing_id })));
      expect(row!.updated_by_account_id).toBe(winner === one ? people.adminAId : people.adminBId);
    }
  });
});

describe("criterio 21: nombre repetido", () => {
  it.each(["Ruta del Café", "RUTA DEL CAFE", "  ruta   del  café ", "Rúta dél Café"])("crear «%s» responde 409 sin escrituras", async (name) => {
    await made({ name: "Ruta del Café" });
    const before = await snapshotAll(owner);
    const res = await create(input({ name }), PEOPLE.adminB);
    expect(res.status).toBe(409);
    const body = await problemOf(res);
    expect(body).toMatchObject({ code: "duplicate", detail: "Ya existe una ruta viajera con ese nombre." });
    expect(body.errors).toBeUndefined();
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("dos creaciones simultáneas con el mismo nombre dan un 201 y un 409", async () => {
    for (let round = 0; round < 5; round++) {
      const name = `Ruta Simultánea ${round}`;
      const results = await Promise.all([create(input({ name }), PEOPLE.adminA), create(input({ name }), PEOPLE.adminB)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    }
    expect(await routeRows(owner)).toHaveLength(5);
    expect(await routeEvents(owner)).toHaveLength(5);
  });
});

describe("criterio 22: trazabilidad", () => {
  it("responsables, fechas y un evento por cada operación; lo rechazado no deja evento", async () => {
    clock = () => at(1);
    const created = await made({}, PEOPLE.adminA);
    let [row] = await routeRows(owner);
    expect(row).toMatchObject({ created_by_account_id: people.adminAId, updated_by_account_id: people.adminAId });
    expect([row!.created_at, row!.updated_at]).toEqual([at(1), at(1)]);
    let events = await routeEvents(owner);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "travel_route.created", actor_account_id: people.adminAId, actor_role: "admin", entity_id: created.id });
    expect(events[0]!.occurred_at).toEqual(at(1));

    for (const [index, hours] of [2, 3].entries()) {
      clock = () => at(hours);
      expect((await update(created.id, input({ name: `Edición ${index}` }), PEOPLE.adminB)).status).toBe(200);
    }
    [row] = await routeRows(owner);
    expect(row).toMatchObject({ created_by_account_id: people.adminAId, updated_by_account_id: people.adminBId });
    expect([row!.created_at, row!.updated_at]).toEqual([at(1), at(3)]);

    expect((await create(input({ confirmed: false }))).status).toBe(422);
    expect((await create(input({ name: "Edición 1" }))).status).toBe(409);
    expect((await update(UNKNOWN, input())).status).toBe(404);
    expect((await update(created.id, input(), PEOPLE.visitor)).status).toBe(403);
    events = await routeEvents(owner);
    expect(events.map((e) => [e.action, e.actor_account_id])).toEqual([
      ["travel_route.created", people.adminAId], ["travel_route.updated", people.adminBId], ["travel_route.updated", people.adminBId],
    ]);
  });
});

describe("criterio 23: solo el administrador escribe", () => {
  const expired = () => tma(signInitData({ userId: PEOPLE.adminA, authDate: Math.floor(Date.now() / 1000) - 90000 }));
  const actors: [string, () => Record<string, string>, number, string][] = [
    ["sin cabecera", () => ({}), 401, "unauthenticated"],
    ["firma alterada", () => tma(signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.adminA })), 401, "unauthenticated"],
    ["initData vencido", expired, 401, "unauthenticated"],
    ["sin cuenta", () => as(PEOPLE.noAccount), 403, "consent_required"],
    ["aviso anterior", () => as(PEOPLE.oldNotice), 403, "consent_required"],
    ["sin rol", () => as(PEOPLE.visitor), 403, "forbidden"],
    ["registro pendiente", () => as(PEOPLE.pending), 403, "forbidden"],
    ["prestador", () => as(PEOPLE.provider), 403, "forbidden"],
    ["administrador revocado", () => as(PEOPLE.revoked), 403, "forbidden"],
  ];

  it.each(actors)("%s: mismo estado y código con cuerpo válido o vacío y cualquier identificador, sin escrituras", async (label, headers, status, code) => {
    const existing = await insertRoute(owner, { name: "Ruta Existente", stops: [places.attraction, places.establishment] });
    const before = await snapshotAll(owner);
    for (const body of [input({ name: "Ruta Intrusa" }), {}]) {
      const raw = JSON.stringify(body);
      const calls = [() => createRaw(raw, headers()), ...[existing, UNKNOWN, "abc"].map((id) => () => updateRaw(id, raw, headers()))];
      for (const call of calls) {
        const res = await call();
        expect(res.status, label).toBe(status);
        expect((await problemOf(res)).code, label).toBe(code);
      }
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });
});
