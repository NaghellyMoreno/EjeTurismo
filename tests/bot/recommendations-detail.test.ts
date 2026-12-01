/* eslint-disable @typescript-eslint/no-explicit-any -- cargas útiles de llamadas salientes sin tipar */
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pack } from "@/bot/callback-ids";
import { es } from "@/bot/texts/es";
import type { Deps } from "@/server/http/deps";
import {
  approveListingVersionHandler, getPublishedListingHandler, rejectListingVersionHandler, saveListingDraftHandler, submitListingForReviewHandler,
} from "@/server/http/handlers";
import * as services from "@/server/services";
import { revokeMyAuthorization } from "@/server/services";
import { memoryStorage } from "@/server/storage";
import { createAccount } from "../factories/accounts";
import { createTestBot } from "../helpers/bot";
import { testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { jpegBytes } from "../helpers/photo-data";
import { insertListing, MUNICIPALITY_NAME, PEOPLE, addVersion, seedWorld, unpublish, type Kind, type World } from "../helpers/recommendations";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { insertRoute } from "../helpers/travel-routes";
import { callbackUpdate, signInitData, textUpdate, tma } from "../helpers/telegram";

// F044, criterios 5 a 18: el visitante ve y abre las recomendaciones en el detalle del bot. Telegram interceptado.
vi.mock("next/server", () => ({ after: () => undefined }));

type Button = { text: string; callback_data?: string; url?: string };

// Textos del detalle tal como los envía 3b3cc4c, escritos como valores esperados.
const HEADER = "Lugares recomendados:";
const LOCATION: Button = { text: "Ver ubicación", url: MAPS_URL };
const REQUEST = "Solicitar información";
const BACK = "Volver";
const BACK_TO_ROUTE = "Volver a la ruta";
const STALE = "Esa opción ya no está disponible. Empieza a explorar de nuevo.";
const SENT = "Tu solicitud fue enviada al prestador. No es una reserva confirmada.";
const MORE = "Ver más";
// Tipos de la semilla marcados como gastronómicos (Café y Sabores de Caldas).
const CAFE = "5a0b0e50-0000-4000-8000-0000000000a5";
const FLAVORS = "5a0b0e50-0000-4000-8000-000000000001";
const DEFAULT_TYPES: Record<Kind, string | null> = { attraction: null, establishment: "Tipo Ficticio Recomendaciones", route_experience: "Experiencia Ficticia Recomendaciones" };

const NOW = new Date();
let owner: Pool;
let world: World;
let revokedId: string;
const t = createTestBot({ now: () => NOW });
const deps: Deps = { config: () => testConfig(), db: () => t.db, now: () => new Date(), send: async () => undefined };

const baseText = (name: string, kind: Kind, typeName: string | null = DEFAULT_TYPES[kind]) =>
  [
    name,
    "",
    `Municipio: ${MUNICIPALITY_NAME}`,
    "Categoría: Categoria Ficticia Recomendaciones",
    ...(typeName ? [`Tipo: ${typeName}`] : []),
    "",
    "Descripción: Descripción ficticia.",
    "Horarios: Todos los días de 8:00 a 17:00",
    `Contacto: ${CONTACT}`,
  ].join("\n");
const sectionOf = (places: { name: string }[]) => [HEADER, ...places.map((p) => p.name)].join("\n");

// ---- Datos --------------------------------------------------------------------------------------------------------

interface Place {
  id: string;
  name: string;
  kind: Kind;
}
interface Seed {
  name: string;
  kind?: Kind;
  recommendations?: Place[];
  providerId?: string;
  photos?: number;
  guides?: string;
  world?: World;
}
// Ficha publicada. Los datos de guías y las fotos de un prestador se ponen en el borrador y las de un atractivo, ya publicado:
// es la forma que admite la base.
async function listing(seed: Seed): Promise<Place> {
  const kind = seed.kind ?? "establishment";
  const own = await insertListing(owner, seed.world ?? world, {
    name: seed.name, kind, status: "draft", providerId: seed.providerId, recommendations: seed.recommendations?.map((p) => p.id),
  });
  if (seed.guides) await owner.query("update app.listing_versions set guides_info = $2 where id = $1", [own.versionId, seed.guides]);
  const addPhotos = async () => {
    for (let i = 1; i <= (seed.photos ?? 0); i++) {
      const pathname = `listings/prueba/rec-${own.versionId}-${i}.jpg`;
      memoryStorage().put(pathname, jpegBytes(125 + i), "image/jpeg");
      await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, 'image/jpeg', $3, $4)", [own.versionId, pathname, 125 + i, i]);
    }
  };
  if (kind !== "attraction") await addPhotos();
  await owner.query("update app.listing_versions set status = 'pending' where id = $1", [own.versionId]);
  await owner.query("update app.listing_versions set status = 'published', decided_by = $2, decided_at = now() where id = $1", [own.versionId, world.adminId]);
  if (kind === "attraction") await addPhotos();
  return { id: own.listingId, name: seed.name, kind };
}
// Reemplaza la versión publicada por otra con esa lista.
async function republish(place: Place, recommendations: Place[], base: World = world) {
  await unpublish(owner, place.id);
  await addVersion(owner, base, { listingId: place.id, number: 2, status: "published", name: place.name, kind: place.kind, recommendations: recommendations.map((p) => p.id) });
}
// Tres lugares creados en el orden atractivo, establecimiento y ruta; la lista usa otro orden, que tampoco es el alfabético.
async function threePlaces(): Promise<[Place, Place, Place]> {
  const attraction = await listing({ name: "Mirador Recomendado", kind: "attraction" });
  const establishment = await listing({ name: "Café Recomendado", providerId: world.providerBId });
  const route = await listing({ name: "Caminata Recomendada", kind: "route_experience", providerId: world.providerBId });
  return [route, attraction, establishment];
}

// Operaciones de F043 por la API.
const api = (method: string, path: string, user: number, body?: unknown) =>
  new Request(`http://localhost/api/v1${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...tma(signInitData({ userId: user })) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) });
async function save(place: Place, recommendations: Place[]): Promise<string> {
  const content = {
    name: place.name,
    municipalityId: world.municipalityId,
    categoryId: world.categoryId,
    ...(place.kind === "establishment" ? { establishmentTypeId: world.typeId } : {}),
    ...(place.kind === "route_experience" ? { experienceTypeId: world.experienceTypeId } : {}),
    description: "Descripción ficticia.",
    schedule: "Todos los días de 8:00 a 17:00",
    contact: CONTACT,
    mapsUrl: MAPS_URL,
    recommendedListingIds: recommendations.map((p) => p.id),
  };
  const response = await saveListingDraftHandler(deps)(api("PUT", `/managed-listings/${place.id}/draft`, PEOPLE.provider, { content, confirmed: true }), params({ listingId: place.id }));
  expect(response.status).toBe(200);
  return ((await response.json()) as any).working.id as string;
}
async function submit(place: Place) {
  const body = { confirmed: true, thirdPartyAuthorizationDeclared: true };
  const response = await submitListingForReviewHandler(deps)(api("POST", `/managed-listings/${place.id}/submission`, PEOPLE.provider, body), params({ listingId: place.id }));
  expect(response.status).toBe(200);
}
async function approve(versionId: string) {
  const response = await approveListingVersionHandler(deps)(api("POST", `/reviews/${versionId}/approval`, PEOPLE.admin, { confirmed: true }), params({ versionId }));
  expect(response.status).toBe(200);
}
async function reject(versionId: string) {
  const body = { confirmed: true, reason: "Motivo ficticio." };
  const response = await rejectListingVersionHandler(deps)(api("POST", `/reviews/${versionId}/rejection`, PEOPLE.admin, body), params({ versionId }));
  expect(response.status).toBe(200);
}
async function publicDetail(id: string): Promise<any> {
  const response = await getPublishedListingHandler(deps)(api("GET", `/public/listings/${id}`, PEOPLE.visitor), params({ listingId: id }));
  expect(response.status).toBe(200);
  return response.json();
}

// ---- Bot -----------------------------------------------------------------------------------------------------------

// Pulsa (o escribe) y deja en `t.calls` solo lo que respondió a esa actualización.
async function tap(data: string, user: number = PEOPLE.visitor) {
  t.clear();
  await t.send(callbackUpdate(data, { fromId: user }));
}
async function say(text: string, user: number = PEOPLE.visitor) {
  t.clear();
  await t.send(textUpdate(text, { fromId: user }));
}
const outgoing = () => t.calls.filter((c) => c.method !== "answerCallbackQuery");
const last = () => t.messages().at(-1)!.payload as any;
const rowsOf = (payload: any = last()): Button[][] => (payload.reply_markup?.inline_keyboard ?? []).filter((row: Button[]) => row.length > 0 && !row.some((button) => button.text === es.travelLog.mark));
const buttons = (payload: any = last()): Button[] => rowsOf(payload).flat();
const labels = (payload: any = last()) => buttons(payload).map((b) => b.text);
const dataOf = (text: string, payload: any = last()) => buttons(payload).find((b) => b.text === text)!.callback_data!;
const lastData = () => buttons().at(-1)!.callback_data!;
const detailData = (id: string, origin = "1") => `exp:d:${pack(id)}:${origin}`;
// Orígenes de un lugar recomendado: desde una lista (r + lista + ficha de partida + página) o desde una ruta.
const recOrigin = (startId: string, kind: "c" | "g" | "e" = "c", page: number | string = 1) => `r${kind}${pack(startId)}${page}`;
const routeOrigin = (routeId: string, page: number | string = 1) => `v${pack(routeId)}${page}`;
const button = (text: string, callback_data: string): Button => ({ text, callback_data });
const placeRows = (places: Place[], origin: string) => places.map((p) => [button(p.name, detailData(p.id, origin))]);
// Todo lo visible de las respuestas: textos y botones.
const visible = () => JSON.stringify(outgoing().map((c) => [c.payload.text, c.payload.reply_markup, c.payload.media]));
const state = async () => snapshotAll(owner);
const writes = (before: Awaited<ReturnType<typeof state>>, after: Awaited<ReturnType<typeof state>>) => changedTables(before, after).filter((table) => table !== "processed_updates");
const expectStale = () => {
  expect(outgoing().map((c) => c.method)).toEqual(["sendMessage"]);
  expect(t.texts()).toEqual([STALE]);
  expect(buttons()).toEqual([button("Empezar de nuevo", "exp:m")]);
};

// Entradas al detalle desde una lista o una ruta: recorre los botones desde la primera pantalla.
type Entry = "category" | "gastro" | "experience" | "route";
const ENTRIES: Entry[] = ["category", "gastro", "experience", "route"];
// Mundo en el que una ruta o experiencia sale en la categoría, el directorio gastronómico y "Rutas y experiencias".
const flavors = (): World => ({ ...world, experienceTypeId: FLAVORS });
const listData = (entry: Exclude<Entry, "route">, experienceTypeId = FLAVORS, municipalityId = world.municipalityId) =>
  entry === "category"
    ? `exp:l:${pack(municipalityId)}:${pack(world.categoryId)}:1`
    : entry === "gastro"
      ? `exp:g:${pack(municipalityId)}:1`
      : `exp:e:${pack(municipalityId)}:${pack(experienceTypeId)}:1`;
const KIND_OF = { category: "c", gastro: "g", experience: "e" } as const;
async function openFrom(entry: Entry, place: Place, routeId: string) {
  if (entry === "route") {
    await tap(`exp:vr:${pack(routeId)}:1`);
    await tap(dataOf(`1. ${place.name}`));
    return;
  }
  await tap(listData(entry));
  await tap(dataOf(place.name));
}
const originOf = (entry: Entry, startId: string, routeId: string) => (entry === "route" ? routeOrigin(routeId) : recOrigin(startId, KIND_OF[entry]));

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await resetDb(owner);
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  memoryStorage().reset();
  t.clear();
  await resetDb(owner);
  const seeded = await seedWorld(owner);
  world = seeded;
  revokedId = seeded.revokedId;
});
afterEach(() => vi.restoreAllMocks());

describe("criterio 5: sección y un botón por lugar, en su orden", () => {
  it.each(["establishment", "route_experience"] as const)("%s: tras guardar, enviar y aprobar la lista", async (kind) => {
    const places = await threePlaces();
    const own = await listing({ name: "Ficha Que Recomienda", kind });
    const versionId = await save(own, places);
    await submit(own);
    await approve(versionId);
    await tap(detailData(own.id));
    expect(outgoing().map((c) => c.method)).toEqual(["sendMessage"]);
    expect(last().text).toBe(`${baseText(own.name, kind)}\n\n${sectionOf(places)}`);
    expect(rowsOf()).toEqual([
      [LOCATION],
      [button(REQUEST, `exp:r:${pack(own.id)}:1`)],
      ...placeRows(places, recOrigin(own.id)),
      [button(BACK, `exp:b:${pack(own.id)}:1`)],
    ]);
  });

  it("una ficha de un prestador revocado muestra la sección y sus botones, sin Solicitar información", async () => {
    const places = await threePlaces();
    const own = await listing({ name: "Ficha De Revocado", providerId: revokedId, recommendations: places });
    await tap(detailData(own.id));
    expect(last().text).toBe(`${baseText(own.name, "establishment")}\n\n${sectionOf(places)}`);
    expect(rowsOf()).toEqual([[LOCATION], ...placeRows(places, recOrigin(own.id)), [button(BACK, `exp:b:${pack(own.id)}:1`)]]);
  });
});

describe("criterio 6: diez lugares y mensajes largos", () => {
  const OWN = "Ruta Con Diez Recomendaciones";
  const GUIDES_LABEL = "\n\nGuías: ";
  async function tenPlaces(): Promise<Place[]> {
    const places: Place[] = [];
    // Se crean en orden inverso al de la lista. Cada nombre mide 100 caracteres.
    for (let i = 9; i >= 0; i--) places.unshift(await listing({ name: `${i}${i}<&>"${"😀".repeat(94)}`, kind: "attraction" }));
    return [...places.slice(5), ...places.slice(0, 5)];
  }
  const guidesFor = (total: number, section: string) => "g".repeat(total - baseText(OWN, "route_experience").length - GUIDES_LABEL.length - 2 - section.length);
  const expectLimits = () => {
    for (const message of t.messages()) {
      const text = String(message.payload.text);
      expect(text.length).toBeLessThanOrEqual(4096);
      expect(text).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
      expect(message.payload.parse_mode).toBeUndefined();
    }
    for (const message of t.messages().slice(0, -1)) expect(message.payload.reply_markup).toBeUndefined();
  };

  it.each([4096, 4097])("con total %i", async (total) => {
    const places = await tenPlaces();
    expect([...places[0]!.name]).toHaveLength(100);
    const section = sectionOf(places);
    const guides = guidesFor(total, section);
    const own = await listing({ name: OWN, kind: "route_experience", guides, recommendations: places });
    await tap(detailData(own.id));
    const current = `${baseText(OWN, "route_experience")}${GUIDES_LABEL}${guides}`;
    expect(t.texts()).toEqual(total === 4096 ? [`${current}\n\n${section}`] : [current, section]);
    expect(rowsOf()).toEqual([
      [LOCATION],
      [button(REQUEST, `exp:r:${pack(own.id)}:1`)],
      ...placeRows(places, recOrigin(own.id)),
      [button(BACK, `exp:b:${pack(own.id)}:1`)],
    ]);
    expectLimits();
  });

  it("con las guías repartidas en varios mensajes, los anteriores no cambian", async () => {
    const places = await tenPlaces();
    const guides = "g".repeat(4096);
    const own = await listing({ name: OWN, kind: "route_experience", guides, recommendations: places });
    await tap(detailData(own.id));
    const texts = t.texts();
    expect(texts[0]).toBe(baseText(OWN, "route_experience"));
    expect(texts[1]).toBe("Guías: ".concat(guides).slice(0, 4096));
    expect(texts.slice(2)).toEqual([`${"Guías: ".concat(guides).slice(4096)}\n\n${sectionOf(places)}`]);
    expect(labels()).toHaveLength(13);
    expectLimits();
  });
});

describe("criterio 7: igual en todas las entradas", () => {
  it("la sección y los botones no cambian y cada callback_data lleva su origen", async () => {
    const places = await threePlaces();
    const x = await listing({ name: "Experiencia Central", kind: "route_experience", recommendations: places, world: flavors() });
    const y = await listing({ name: "Hostal Que Recomienda", recommendations: [x] });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [x.id, places[1].id] });
    const check = (origin: string, back: string) => {
      expect(last().text.endsWith(`\n\n${sectionOf(places)}`)).toBe(true);
      expect(rowsOf()).toEqual([[LOCATION], [expect.objectContaining({ text: REQUEST })], ...placeRows(places, origin), [expect.objectContaining({ text: back })]]);
    };
    for (const entry of ENTRIES) {
      await openFrom(entry, x, routeId);
      check(originOf(entry, x.id, routeId), entry === "route" ? BACK_TO_ROUTE : BACK);
    }
    await openFrom("category", y, routeId);
    await tap(dataOf(x.name));
    check(recOrigin(y.id), BACK);
    await tap(dataOf(REQUEST));
    await tap(dataOf(es.informationRequest.cancelButton));
    expect(t.texts()[0]).toBe(es.informationRequest.cancelled);
    check(recOrigin(y.id), BACK);
  });
});

describe("criterio 8: abrir un lugar recomendado", () => {
  // Cada foto enviada, por sus bytes: la URL firmada cambia en cada lectura.
  const photosOf = (media: any) => media?.map((item: any) => ({ ...item, media: memoryStorage().readByToken(String(item.media).split("/").pop()!)!.bytes.length }));

  it.each(["attraction", "establishment", "route_experience"] as const)("%s: el mismo detalle que desde su categoría", async (kind) => {
    const [inner] = await threePlaces();
    // Solo las fichas de prestador recomiendan lugares.
    const own = kind === "attraction" ? [] : [inner];
    const target = await listing({
      name: "Lugar De Destino", kind, photos: 3, providerId: world.providerBId, recommendations: own,
      ...(kind === "route_experience" ? { guides: "Guías ficticias." } : {}),
    });
    const source = await listing({ name: "Ficha De Origen", recommendations: [target] });
    await tap(listData("category"));
    await tap(dataOf(target.name));
    const direct = outgoing();
    await tap(detailData(source.id));
    await tap(dataOf(target.name));
    const recommended = outgoing();
    const content = (calls: typeof direct) =>
      calls.map((c) => ({ method: c.method, payload: { ...c.payload, reply_markup: undefined, media: photosOf(c.payload.media) } }));
    expect(content(recommended)).toEqual(content(direct));
    expect(recommended.length).toBe(2);
    const origin = recOrigin(source.id);
    expect(rowsOf(recommended.at(-1)!.payload)).toEqual([
      [LOCATION],
      ...(kind === "attraction" ? [] : [[button(REQUEST, `exp:r:${pack(target.id)}:${origin}`)]]),
      ...placeRows(own, origin),
      [button(BACK, `exp:b:${pack(source.id)}:1`)],
    ]);
    expect(rowsOf(direct.at(-1)!.payload)).toEqual([
      [LOCATION],
      ...(kind === "attraction" ? [] : [[button(REQUEST, `exp:r:${pack(target.id)}:1`)]]),
      ...placeRows(own, recOrigin(target.id)),
      [button(BACK, `exp:b:${pack(target.id)}:1`)],
    ]);
  });
});

describe("criterio 9: Volver lleva a la lista y página de partida", () => {
  it.each(["category", "gastro", "experience"] as const)("%s, página 2", async (entry) => {
    const kind: Kind = entry === "gastro" ? "establishment" : "route_experience";
    const base: World = { ...world, typeId: CAFE };
    for (let i = 1; i <= 10; i++) await listing({ name: `Relleno ${String(i).padStart(2, "0")}`, kind, world: base });
    const a = await listing({ name: "Zeta Origen", kind, world: base });
    const one = async (sql: string) => (await owner.query(sql)).rows[0].id as string;
    const elsewhere: World = {
      ...world,
      municipalityId: await one("insert into app.municipalities (name, name_normalized, department) values ('Municipio Lejano', 'municipio lejano', 'Caldas') returning id"),
      categoryId: await one("insert into app.categories (name, name_normalized) values ('Categoria Lejana', 'categoria lejana') returning id"),
    };
    const c = await listing({ name: "Lugar Ce", kind: "route_experience", recommendations: [a], world: elsewhere });
    const b = await listing({ name: "Lugar Be", kind: "establishment", recommendations: [c], world: elsewhere });
    await republish(a, [b], base);

    await tap(listData(entry, world.experienceTypeId));
    await tap(dataOf(MORE));
    const page = last();
    expect(labels(page)).toEqual([a.name, BACK]);
    await tap(dataOf(a.name));
    const back = dataOf(BACK);
    expect(back).toBe(`exp:b:${pack(a.id)}:${entry === "category" ? "" : KIND_OF[entry]}2`);
    const opened: any[] = [];
    // De A a B, de B a C y de C otra vez a A.
    for (const next of [b, c, a]) {
      await tap(dataOf(next.name));
      expect(last().text.startsWith(`${next.name}\n`)).toBe(true);
      expect(dataOf(BACK), next.name).toBe(back);
      opened.push(last());
    }
    for (const detail of opened) {
      await tap(dataOf(BACK, detail));
      expect([last().text, last().reply_markup]).toEqual([page.text, page.reply_markup]);
    }
  });
});

describe("criterio 10: Volver a la ruta", () => {
  it("desde B y C muestra la ruta de partida, que vuelve a la segunda página", async () => {
    const c = await listing({ name: "Lugar Ce", kind: "attraction" });
    const b = await listing({ name: "Lugar Be", recommendations: [c] });
    const a = await listing({ name: "Lugar A", kind: "route_experience", recommendations: [b] });
    for (let i = 1; i <= 10; i++) await insertRoute(owner, { name: `Ruta ${String(i).padStart(3, "0")}`, stops: [c.id, b.id] });
    const routeId = await insertRoute(owner, { name: "Ruta Zeta", stops: [a.id, c.id] });
    await tap("exp:vl:1");
    await tap(dataOf(MORE));
    const page = last();
    await tap(dataOf("Ruta Zeta"));
    const route = last();
    await tap(dataOf(`1. ${a.name}`));
    const opened: any[] = [];
    for (const next of [b, c]) {
      await tap(dataOf(next.name));
      expect(last().text.startsWith(`${next.name}\n`)).toBe(true);
      opened.push(last());
    }
    for (const detail of opened) {
      expect(buttons(detail).at(-1)).toEqual(button(BACK_TO_ROUTE, `exp:vr:${pack(routeId)}:2`));
      await tap(dataOf(BACK_TO_ROUTE, detail));
      expect([last().text, last().reply_markup]).toEqual([route.text, route.reply_markup]);
      await tap(dataOf(BACK));
      expect([last().text, last().reply_markup]).toEqual([page.text, page.reply_markup]);
    }
  });
});

describe("criterio 11: solicitar información desde un lugar recomendado", () => {
  const T = es.informationRequest;
  async function setup() {
    const c = await listing({ name: "Lugar Interno", kind: "attraction" });
    const b = await listing({ name: "Hostal Recomendado", providerId: world.providerBId, recommendations: [c] });
    const source = await listing({ name: "Experiencia Central", kind: "route_experience", recommendations: [b], world: flavors() });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [source.id, c.id] });
    return { b, source, routeId };
  }
  const requests = async () => (await owner.query("select * from app.information_requests")).rows;

  it.each(ENTRIES)("%s: cancelar vuelve al mismo detalle y confirmar crea una sola solicitud", async (entry) => {
    const { b, source, routeId } = await setup();
    await openFrom(entry, source, routeId);
    await tap(dataOf(b.name));
    const detail = last();
    const request = dataOf(REQUEST);
    expect(request).toBe(`exp:r:${pack(b.id)}:${originOf(entry, source.id, routeId)}`);
    for (const cancel of [() => tap(dataOf(T.cancelButton)), () => say("/cancelar")]) {
      await tap(request);
      expect(t.texts()).toEqual([T.proposeName("Persona Prueba")]);
      await cancel();
      expect(t.texts()).toEqual([T.cancelled, detail.text]);
      expect(last().reply_markup).toEqual(detail.reply_markup);
    }
    await tap(request);
    await tap(dataOf(T.useName));
    await say("25/12/2099");
    await say("2");
    await say("Mensaje ficticio.");
    expect(last().text).toContain(b.name);
    expect(await requests()).toEqual([]);
    await tap(dataOf(T.confirmButton));
    expect(t.texts()).toEqual([SENT]);
    expect((await requests()).map((row) => row.listing_id)).toEqual([b.id]);
  });
});

describe("criterio 12: solo la versión publicada", () => {
  type Pick3 = (p: [Place, Place, Place]) => Place[];
  const r1: Pick3 = ([a, b]) => [a, b];
  const r2: Pick3 = ([a, , c]) => [c, a];
  const none: Pick3 = () => [];
  const cases: [string, Pick3, Pick3, "approve" | "reject" | "draft"][] = [
    ["de R1 a R2", r1, r2, "approve"],
    ["de ninguna a R2", none, r2, "approve"],
    ["de R1 a ninguna", r1, none, "approve"],
    ["con rechazo", r1, r2, "reject"],
    ["con un borrador sin enviar", r1, r2, "draft"],
  ];

  it.each(cases)("%s", async (_label, first, second, ending) => {
    const places = await threePlaces();
    const before = first(places);
    const after = second(places);
    const own = await listing({ name: "Ficha Con Edición", recommendations: before });
    const expectShown = async (shown: Place[], hidden: Place[]) => {
      await tap(detailData(own.id));
      const base = baseText(own.name, "establishment");
      expect(t.texts()).toEqual([shown.length ? `${base}\n\n${sectionOf(shown)}` : base]);
      expect(rowsOf().slice(2, -1)).toEqual(placeRows(shown, recOrigin(own.id)));
      const body = await publicDetail(own.id);
      expect(body.recommendations.map((p: any) => p.id)).toEqual(shown.map((p) => p.id));
      const all = visible() + JSON.stringify(body);
      for (const p of hidden) for (const term of [p.name, p.id, pack(p.id)]) expect(all).not.toContain(term);
    };
    const onlyPending = after.filter((p) => !before.includes(p));
    const versionId = await save(own, after);
    await expectShown(before, onlyPending);
    if (ending === "draft") return;
    await submit(own);
    await expectShown(before, onlyPending);
    if (ending === "reject") {
      await reject(versionId);
      return expectShown(before, onlyPending);
    }
    await approve(versionId);
    await expectShown(after, before.filter((p) => !after.includes(p)));
  });
});

describe("criterio 13: botón de un mensaje anterior", () => {
  it.each(["category", "route"] as const)("%s: abre el lugar que ya no se recomienda y avisa si ya no está publicado", async (entry) => {
    const [a, b] = await threePlaces();
    const own = await listing({ name: "Experiencia Central", kind: "route_experience", recommendations: [a, b], world: flavors() });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [own.id, a.id] });
    await openFrom(entry, own, routeId);
    const old = dataOf(b.name);
    const versionId = await save(own, [a]);
    await submit(own);
    await approve(versionId);
    await tap(old);
    expect(last().text.startsWith(`${b.name}\n`)).toBe(true);
    expect(buttons().at(-1)).toEqual(
      entry === "route" ? button(BACK_TO_ROUTE, `exp:vr:${pack(routeId)}:1`) : button(BACK, `exp:b:${pack(own.id)}:1`),
    );
    await unpublish(owner, b.id);
    for (const data of [old, detailData("00000000-0000-4000-8000-000000000000", originOf(entry, own.id, routeId))]) {
      const snapshot = await state();
      await tap(data);
      expectStale();
      expect(visible()).not.toContain(b.name);
      expect(writes(snapshot, await state())).toEqual([]);
    }
  });
});

describe("criterio 14: sin recomendaciones", () => {
  const expectCurrent = async (own: Place) => {
    await tap(detailData(own.id));
    expect(outgoing().map((c) => c.method)).toEqual(["sendMessage"]);
    expect(t.texts()).toEqual([baseText(own.name, own.kind)]);
    expect(rowsOf()).toEqual([
      [LOCATION],
      ...(own.kind === "attraction" ? [] : [[button(REQUEST, `exp:r:${pack(own.id)}:1`)]]),
      [button(BACK, `exp:b:${pack(own.id)}:1`)],
    ]);
  };

  it.each(["attraction", "establishment", "route_experience"] as const)("%s: el detalle actual", async (kind) => {
    await expectCurrent(await listing({ name: "Sin Recomendaciones", kind }));
  });

  it.each(["establishment", "route_experience"] as const)("%s: el detalle actual si ningún lugar sigue publicado", async (kind) => {
    const places = await threePlaces();
    const own = await listing({ name: "Con Lugares Retirados", kind, recommendations: places });
    for (const p of places) await unpublish(owner, p.id);
    await expectCurrent(own);
  });

  it("con el segundo lugar no publicado muestra el primero y el tercero, sin hueco", async () => {
    const [first, second, third] = await threePlaces();
    const own = await listing({ name: "Con Un Lugar Retirado", recommendations: [first, second, third] });
    await unpublish(owner, second.id);
    await tap(detailData(own.id));
    expect(t.texts()).toEqual([`${baseText(own.name, "establishment")}\n\n${sectionOf([first, third])}`]);
    expect(rowsOf().slice(2, -1)).toEqual(placeRows([first, third], recOrigin(own.id)));
  });
});

describe("criterio 15: acceso", () => {
  async function setup() {
    const target = await listing({ name: "Hostal Recomendado", providerId: world.providerBId });
    const source = await listing({ name: "Ficha De Origen", recommendations: [target] });
    return { source, target };
  }

  it("sin cuenta, con un aviso anterior o con la autorización revocada, cada botón da solo el aviso y nada cambia", async () => {
    const { source, target } = await setup();
    const gone = 900044001;
    await createAccount(owner, gone, "Visitante Que Revoca");
    await revokeMyAuthorization(t.db, testConfig(), { telegramUserId: String(gone), displayName: null }, { confirmed: true }, "mini_app");
    const origin = recOrigin(source.id);
    const data = [detailData(target.id, origin), `exp:b:${pack(source.id)}:1`, `exp:r:${pack(target.id)}:${origin}`];
    for (const user of [PEOPLE.noAccount, PEOPLE.oldNotice, gone]) {
      for (const pressed of data) {
        const snapshot = await state();
        await tap(pressed, user);
        expect(labels(), `${user} ${pressed}`).toContain(es.notice.accept);
        for (const name of [source.name, target.name]) expect(visible()).not.toContain(name);
        expect(changedTables(snapshot, await state())).toEqual([]);
      }
    }
  });

  it.each([["una cuenta sin rol", PEOPLE.visitor], ["un registro pendiente", PEOPLE.pending], ["un prestador", PEOPLE.provider], ["un administrador", PEOPLE.admin]])(
    "%s ve la sección y abre el lugar",
    async (_label, user) => {
      const { source, target } = await setup();
      await tap(detailData(source.id), user);
      expect(last().text.endsWith(`\n\n${sectionOf([target])}`)).toBe(true);
      await tap(dataOf(target.name), user);
      expect(last().text).toBe(baseText(target.name, "establishment"));
    },
  );
});

describe("criterio 16: callback_data con defectos", () => {
  const shorter = (id: string) => pack(id).slice(0, -1);
  const altered = (id: string) => `${pack(id).slice(0, -1)}B`;
  const BAD_PAGES = ["0", "100001", "a"];
  async function setup() {
    const target = await listing({ name: "Hostal Recomendado", providerId: world.providerBId });
    const source = await listing({ name: "Experiencia Central", kind: "route_experience", recommendations: [target], world: flavors() });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [source.id, target.id] });
    return { source, target, routeId };
  }
  // Defectos de un callback de un lugar recomendado (`exp:d:` o `exp:r:`).
  function placeDefects(prefix: string, targetId: string, entry: Entry, startId: string, routeId: string): string[] {
    const head = entry === "route" ? "v" : `r${KIND_OF[entry]}`;
    const id = entry === "route" ? routeId : startId;
    const target = pack(targetId);
    const good = `${head}${pack(id)}1`;
    const origins = [
      `${head}${shorter(id)}1`, `${head}${pack(id).slice(1)}1`, `${head}${altered(id)}1`,
      `${entry === "route" ? "x" : "rx"}${pack(id)}1`, `z${good.slice(1)}`,
      ...BAD_PAGES.map((page) => `${head}${pack(id)}${page}`),
    ];
    return [
      ...origins.map((origin) => `${prefix}${target}:${origin}`),
      `${prefix}${shorter(targetId)}:${good}`, `${prefix}${altered(targetId)}:${good}`,
      `${prefix}${target}:${good}:1`, `${prefix}${target}`,
    ];
  }
  function backDefects(entry: Entry, startId: string, routeId: string): string[] {
    const prefix = entry === "route" ? "exp:vr:" : "exp:b:";
    const id = entry === "route" ? routeId : startId;
    const letter = entry === "route" || entry === "category" ? "" : KIND_OF[entry];
    return [
      `${prefix}${shorter(id)}:${letter}1`, `${prefix}${altered(id)}:${letter}1`, `${prefix}${pack(id)}:x1`,
      ...BAD_PAGES.map((page) => `${prefix}${pack(id)}:${letter}${page}`),
      `${prefix}${pack(id)}:${letter}1:1`, `${prefix}${pack(id)}`,
    ];
  }

  it.each(ENTRIES)("%s: el lugar y su regreso dan el aviso y la solicitud ya no está en curso", async (entry) => {
    const { source, target, routeId } = await setup();
    const snapshot = await state();
    for (const data of [...placeDefects("exp:d:", target.id, entry, source.id, routeId), ...backDefects(entry, source.id, routeId)]) {
      await tap(data);
      expect(t.texts(), data).toEqual([STALE]);
      expectStale();
    }
    for (const data of placeDefects("exp:r:", target.id, entry, source.id, routeId)) {
      await tap(data);
      expect(t.texts(), data).toEqual([es.informationRequest.expired]);
    }
    expect(writes(snapshot, await state())).toEqual([]);
  });

  it.each(["ficha inexistente", "ficha no publicada", "ruta inexistente"] as const)("%s como punto de partida: abre el lugar y el regreso avisa", async (kind) => {
    const { source, target } = await setup();
    const missing = "00000000-0000-4000-8000-000000000000";
    if (kind === "ficha no publicada") await unpublish(owner, source.id);
    const origins =
      kind === "ruta inexistente" ? [routeOrigin(missing)] : (["c", "g", "e"] as const).map((k) => recOrigin(kind === "ficha inexistente" ? missing : source.id, k));
    for (const origin of origins) {
      await tap(detailData(target.id, origin));
      expect(last().text).toBe(baseText(target.name, "establishment"));
      expect(labels().at(-1)).toBe(kind === "ruta inexistente" ? BACK_TO_ROUTE : BACK);
      const snapshot = await state();
      await tap(lastData());
      expectStale();
      expect(writes(snapshot, await state())).toEqual([]);
    }
  });
});

describe("criterio 17: callback_data cortos y sin datos del prestador", () => {
  it("con cada origen y página 100000", async () => {
    const [a, b, c] = await threePlaces();
    const own = await listing({ name: "Experiencia Central", kind: "route_experience", recommendations: [a, b, c], world: flavors() });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [own.id, a.id] });
    const seen: string[] = [];
    const record = () => {
      seen.push(visible());
      for (const message of t.messages()) {
        for (const item of buttons(message.payload)) {
          if (item.callback_data === undefined) continue;
          expect(item.callback_data.startsWith("exp:"), item.callback_data).toBe(true);
          expect(Buffer.byteLength(item.callback_data), item.callback_data).toBeLessThanOrEqual(64);
        }
      }
    };
    for (const origin of ["100000", "g100000", "e100000", routeOrigin(routeId, 100000)]) {
      await tap(detailData(own.id, origin));
      record();
      await tap(dataOf(c.name));
      expect(last().text.startsWith(`${c.name}\n`)).toBe(true);
      record();
      await tap(dataOf(REQUEST));
      expect(t.texts()).toEqual([es.informationRequest.proposeName("Persona Prueba")]);
      await tap("ir:x");
      expect(t.texts()[0]).toBe(es.informationRequest.cancelled);
      expect(buttons().find((item) => item.text === REQUEST)!.callback_data!.startsWith("exp:r:")).toBe(true);
    }
    const all = seen.join("");
    const secrets = [PEOPLE.provider, PEOPLE.providerB, PEOPLE.revoked].flatMap((id) => [String(id), `Persona Prueba ${id}`]);
    for (const secret of [...secrets, "9000430030", "9000430040", "9000430070"]) expect(all).not.toContain(secret);
  });
});

describe("criterio 18: sin estado, sin escrituras y errores", () => {
  async function setup() {
    const target = await listing({ name: "Mirador Recomendado", kind: "attraction" });
    const source = await listing({ name: "Ficha De Origen", recommendations: [target] });
    const routeId = await insertRoute(owner, { name: "Ruta De Entrada", stops: [source.id, target.id] });
    return { source, target, routeId };
  }

  it("abrir fichas, lugares y regresos no escribe y otra instancia responde igual", async () => {
    const { source, target, routeId } = await setup();
    const snapshot = await state();
    const fresh = createTestBot({ now: () => NOW });
    try {
      const data = [
        detailData(source.id), detailData(target.id, recOrigin(source.id)), `exp:b:${pack(source.id)}:1`,
        detailData(target.id, routeOrigin(routeId)), `exp:vr:${pack(routeId)}:1`,
      ];
      for (const pressed of data) {
        await tap(pressed);
        const first = outgoing().map((c) => c.payload);
        await fresh.send(callbackUpdate(pressed, { fromId: PEOPLE.visitor }));
        expect(fresh.calls.filter((c) => c.method !== "answerCallbackQuery").map((c) => c.payload), pressed).toEqual(first);
        fresh.clear();
      }
    } finally {
      await fresh.db.destroy();
    }
    expect(writes(snapshot, await state())).toEqual([]);
  });

  it("si falla la consulta al pulsar un lugar, responde el error genérico sin datos técnicos", async () => {
    const { source, target } = await setup();
    await tap(detailData(source.id));
    const data = dataOf(target.name);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(services, "getPublishedListing").mockRejectedValue(new Error("fallo-interno-secreto"));
    const snapshot = await state();
    await tap(data);
    expect(t.texts()).toEqual([es.errors.generic]);
    expect(last().reply_markup).toBeUndefined();
    expect(services.getPublishedListing).toHaveBeenCalledTimes(1);
    expect(writes(snapshot, await state())).toEqual([]);
  });
});
