/* eslint-disable @typescript-eslint/no-explicit-any -- cargas útiles de llamadas salientes sin tipar */
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pack } from "@/bot/callback-ids";
import { EXPLORE_START } from "@/bot/explore";
import { es } from "@/bot/texts/es";
import * as services from "@/server/services";
import { approveListingVersion, createTravelRoute, listTravelRoutes, updateTravelRoute } from "@/server/services";
import { memoryStorage } from "@/server/storage";
import { createTestBot, type ApiCall } from "../helpers/bot";
import { testConfig, TEST_PRINCIPAL_ADMIN_ID } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { jpegBytes } from "../helpers/photo-data";
import { makeSelfRevokeApi } from "../helpers/self-revoke-http";
import { callbackUpdate, textUpdate } from "../helpers/telegram";
import {
  FILADELFIA, insertPlace, insertRoute, MANIZALES, PENDING_TEXT, PEOPLE, PLACE_NAMES, seedPeople, seedPlaces, snapshot, SUPIA,
  type People, type Places,
} from "../helpers/travel-routes";
import { createAccount } from "../factories/accounts";

// F042: el visitante consulta rutas viajeras en el bot (contrato F042, criterios 1 a 20). Telegram interceptado.
// El aviso al prestador se envía "después de responder": aquí se retiene para que no se mezcle con las respuestas del bot.
const afterTasks = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (task: () => unknown) => void afterTasks.push(task) }));

type Button = { text: string; callback_data?: string; url?: string };

const GASTRONOMIC_TYPE = "5a0b0e50-0000-4000-8000-000000000001";
const T = es.travelRoutes;
const ROUTES = "exp:vl:1";
let owner: Pool;
let people: People;
let places: Places;
const t = createTestBot();

const press = (user: number, data: string) => t.send(callbackUpdate(data, { fromId: user }));
const say = (user: number, text: string) => t.send(textUpdate(text, { fromId: user }));
// Pulsa y devuelve solo lo que el bot envió como respuesta a esa pulsación.
async function tap(data: string, user: number = PEOPLE.visitor): Promise<ApiCall[]> {
  t.clear();
  await press(user, data);
  return t.messages();
}
const last = () => t.messages().at(-1)!.payload as any;
const rowsOf = (payload: any = last()): Button[][] => (payload.reply_markup?.inline_keyboard ?? []).filter((row: Button[]) => row.length > 0 && !row.some((button) => button.text === es.travelLog.mark));
const buttons = (payload: any = last()): Button[] => rowsOf(payload).flat();
const labels = (payload: any = last()) => buttons(payload).map((b) => b.text);
const dataOf = (text: string, payload: any = last()) => buttons(payload).find((b) => b.text === text)!.callback_data!;
const fullText = () => t.texts().join("");
const routeData = (id: string, page = 1) => `exp:vr:${pack(id)}:${page}`;
const stopData = (listingId: string, routeId: string, page = 1) => `exp:d:${pack(listingId)}:v${pack(routeId)}${page}`;
// Cada actualización de una cuenta con el aviso vigente escribe en processed_updates; "sin escrituras" excluye solo esa tabla.
const state = async () => {
  const all = await snapshot(owner);
  delete all.processed_updates;
  return all;
};
const admin = { telegramUserId: String(PEOPLE.adminA), displayName: null };
const visitor = { telegramUserId: String(PEOPLE.visitor), displayName: null };
const createRoute = (body: Record<string, unknown>) =>
  createTravelRoute(t.db, testConfig(), admin, { description: "Recorrido ficticio.", stopListingIds: [places.attraction, places.establishment], confirmed: true, ...body });
const number3 = (i: number) => String(i).padStart(3, "0");
async function seedRoutes(count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) ids.push(await insertRoute(owner, { name: `Ruta ${number3(i)}`, stops: [places.attraction, places.establishment] }));
  return ids;
}
const expectStale = () => {
  expect(t.calls.filter((c) => c.method !== "answerCallbackQuery").map((c) => c.method)).toEqual(["sendMessage"]);
  expect(t.texts()).toEqual([es.explore.stale]);
  expect(buttons()).toEqual([{ text: es.explore.startOver, callback_data: EXPLORE_START }]);
};

// Fotos de la versión publicada. En las fichas de prestador solo se insertan en un borrador (disparador de F020): se publica una
// versión 2 igual a la primera, con las fotos puestas antes de publicarla.
async function addPhotos(listingId: string, count: number) {
  const { rows } = await owner.query("select v.id, l.kind from app.listing_versions v join app.listings l on l.id = v.listing_id where v.listing_id = $1 and v.status = 'published'", [listingId]);
  const { id: published, kind } = rows[0] as { id: string; kind: string };
  let versionId = published;
  if (kind !== "attraction") {
    versionId = (
      await owner.query(
        `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url)
         select listing_id, 2, 'draft', name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url from app.listing_versions where id = $1 returning id`,
        [published],
      )
    ).rows[0].id as string;
  }
  for (let i = 1; i <= count; i++) {
    const pathname = `listings/prueba/ruta-${versionId}-${i}.jpg`;
    memoryStorage().put(pathname, jpegBytes(125 + i), "image/jpeg");
    await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, 'image/jpeg', $3, $4)", [versionId, pathname, 125 + i, i]);
  }
  if (versionId !== published) {
    await owner.query("update app.listing_versions set status = 'pending' where id = $1", [versionId]);
    await owner.query("update app.listing_versions set status = 'superseded' where id = $1", [published]);
    await owner.query("update app.listing_versions set status = 'published', decided_by = $2, decided_at = now() where id = $1", [versionId, people.adminAId]);
  }
}

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  afterTasks.length = 0;
  memoryStorage().reset();
  t.clear();
  await resetDb(owner);
  people = await seedPeople(owner);
  places = await seedPlaces(owner, people.providerId);
});
afterEach(() => vi.restoreAllMocks());

describe("criterio 1: botón en B02", () => {
  const E = es.menu.exploreButton;
  const R = es.selfRevoke.button;

  it("la cuenta sin rol ve Rutas viajeras una sola vez, justo después de Explorar; prestador y administrador no la ven (D-290)", async () => {
    await createAccount(owner, TEST_PRINCIPAL_ADMIN_ID, "Principal Ficticio");
    const adminButtons = [es.admin.pendingButton, es.menu.reviews, es.menu.history, es.admin.authorizeButton, es.revoke.button, R];
    const cases: [number, string[]][] = [
      [PEOPLE.visitor, [E, T.button, es.map.button, es.menu.registerButton, R]],
      [PEOPLE.provider, [es.menu.myListings, es.providerRequests.menuButton, R]],
      [PEOPLE.adminA, adminButtons],
      [TEST_PRINCIPAL_ADMIN_ID, adminButtons],
    ];
    for (const [user, expected] of cases) {
      t.clear();
      await say(user, "/start");
      expect(t.messages().flatMap((m) => labels(m.payload)), String(user)).toEqual(expected);
      const routeRows = rowsOf().filter((row) => row.some((b) => b.text === T.button));
      expect(routeRows, String(user)).toEqual(user === PEOPLE.visitor ? [[{ text: T.button, callback_data: ROUTES }]] : []);
    }
  });

  it("el menú de registro pendiente (B05) y el aviso (B01) no cambian", async () => {
    await say(PEOPLE.pending, "/start");
    expect(t.messages().flatMap((m) => labels(m.payload))).toEqual([R]);
    t.clear();
    await say(PEOPLE.noAccount, "/start");
    expect(t.messages().flatMap((m) => labels(m.payload))).toEqual([es.notice.accept, es.notice.decline]);
  });
});

describe("criterio 2: botón en B15", () => {
  it("va debajo de Directorio gastronómico, uno por fila, con el callback_data de B02", async () => {
    await say(PEOPLE.visitor, "/start");
    const fromMenu = dataOf(T.button);
    await tap(EXPLORE_START);
    expect(labels().slice(-3)).toEqual([es.explore.gastronomicButton, T.button, es.map.button]);
    expect(rowsOf().every((row) => row.length === 1)).toBe(true);
    expect(dataOf(T.button)).toBe(fromMenu);
  });

  it("sin municipios B15 sigue sin teclado", async () => {
    vi.spyOn(services, "listMunicipalities").mockResolvedValue([]);
    await tap(EXPLORE_START);
    expect(t.texts()).toEqual([es.explore.noMunicipalities]);
    expect(last().reply_markup).toBeUndefined();
  });

  it("la pantalla de municipios del directorio gastronómico (B18) no lo muestra", async () => {
    await tap(EXPLORE_START);
    await tap(dataOf(es.explore.gastronomicButton));
    expect(t.texts()).toEqual([es.explore.chooseMunicipality]);
    expect(labels()).not.toContain(T.button);
  });
});

describe("criterio 3: sin rutas", () => {
  it("un solo mensaje con el aviso y Volver, que muestra los municipios, sin escrituras", async () => {
    const before = await state();
    await tap(ROUTES);
    expect(t.texts()).toEqual([T.empty]);
    expect(rowsOf()).toEqual([[{ text: es.explore.back, callback_data: EXPLORE_START }]]);
    await tap(dataOf(es.explore.back));
    expect(t.texts()).toEqual([es.explore.chooseMunicipality]);
    expect(await state()).toEqual(before);
  });
});

describe("criterio 4: lista de rutas", () => {
  it("encabezado, un nombre por línea y un botón por ruta, en orden alfabético sin mayúsculas ni tildes", async () => {
    for (const name of ["zorro ficticio", "Árbol ficticio", "Barco ficticio", "abeja ficticia", "ébano ficticio"]) await createRoute({ name });
    const expected = ["abeja ficticia", "Árbol ficticio", "Barco ficticio", "ébano ficticio", "zorro ficticio"];
    const listed = await listTravelRoutes(t.db, visitor, new URLSearchParams({ pageSize: "10" }));
    expect(listed.items.map((item) => item.name)).toEqual(expected);

    await tap(ROUTES);
    expect(t.texts()).toEqual([[T.listHeader, ...expected].join("\n")]);
    expect(rowsOf()).toEqual([
      ...listed.items.map((item) => [{ text: item.name, callback_data: routeData(item.id) }]),
      [{ text: es.explore.back, callback_data: EXPLORE_START }],
    ]);
  });

  it("una ruta recién creada aparece sin reiniciar el bot", async () => {
    await createRoute({ name: "Ruta Primera" });
    await tap(ROUTES);
    expect(labels()).toEqual(["Ruta Primera", es.explore.back]);
    await createRoute({ name: "Ruta Recién Creada" });
    await tap(ROUTES);
    expect(labels()).toEqual(["Ruta Primera", "Ruta Recién Creada", es.explore.back]);
  });
});

describe("criterio 5: paginación", () => {
  const names = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `Ruta ${number3(from + i)}`);

  it("con 10 rutas no hay Ver más", async () => {
    await seedRoutes(10);
    await tap(ROUTES);
    expect(labels()).toEqual([...names(1, 10), es.explore.back]);
  });

  it("con 11, la primera página tiene 10 y Ver más y la segunda 1", async () => {
    await seedRoutes(11);
    await tap(ROUTES);
    expect(labels()).toEqual([...names(1, 10), es.explore.more, es.explore.back]);
    expect(rowsOf().every((row) => row.length === 1)).toBe(true);
    await tap(dataOf(es.explore.more));
    expect(t.texts()).toEqual([[T.listHeader, "Ruta 011"].join("\n")]);
    expect(labels()).toEqual(["Ruta 011", es.explore.back]);
    expect(dataOf(es.explore.back)).toBe(EXPLORE_START);
  });

  it("con 23 se recorren 3 páginas sin repetir ni omitir y Volver siempre muestra los municipios", async () => {
    await seedRoutes(23);
    const seen: string[] = [];
    let data: string | undefined = ROUTES;
    let pages = 0;
    while (data) {
      await tap(data);
      pages += 1;
      const routes = labels().filter((label) => label !== es.explore.more && label !== es.explore.back);
      expect(t.texts()).toEqual([[T.listHeader, ...routes].join("\n")]);
      expect(rowsOf().every((row) => row.length === 1)).toBe(true);
      expect(labels().at(-1)).toBe(es.explore.back);
      expect(dataOf(es.explore.back)).toBe(EXPLORE_START);
      seen.push(...routes);
      data = buttons().find((b) => b.text === es.explore.more)?.callback_data;
    }
    expect(pages).toBe(3);
    expect(seen).toEqual(names(1, 23));
    await tap(dataOf(es.explore.back));
    expect(t.texts()).toEqual([es.explore.chooseMunicipality]);
  });

  it("una página sin rutas distinta de la primera da el aviso de opción no disponible", async () => {
    await seedRoutes(10);
    for (const data of ["exp:vl:2", "exp:vl:4", "exp:vl:100000"]) {
      await tap(data);
      expectStale();
    }
  });
});

describe("criterios 6 y 7: abrir una ruta", () => {
  const description = "Primera línea ficticia.\nSegunda línea ficticia.\n\nCuarta línea.";

  async function seedRoute(municipalityId: string | null) {
    // Orden del administrador distinto del alfabético.
    const stops = [places.routeExperience, places.attraction, places.establishment];
    const id = await insertRoute(owner, { name: "Ruta Ficticia Mayor", description, municipalityId, stops });
    return { id, stops, names: [PLACE_NAMES.routeExperience, PLACE_NAMES.attraction, PLACE_NAMES.establishment] };
  }

  it("con municipio: texto exacto y un botón por parada en el orden del administrador", async () => {
    const route = await seedRoute(SUPIA.id);
    await tap(routeData(route.id));
    const stops = route.names.map((name, i) => `${i + 1}. ${name}`);
    expect(t.texts()).toEqual([`Ruta Ficticia Mayor\n\nMunicipio: ${SUPIA.name}\nDescripción: ${description}\n\nParadas:\n${stops.join("\n")}`]);
    expect(last().parse_mode).toBeUndefined();
    expect(rowsOf()).toEqual([
      ...stops.map((text, i) => [{ text, callback_data: stopData(route.stops[i], route.id) }]),
      [{ text: es.explore.back, callback_data: "exp:vl:1" }],
    ]);
  });

  it("Volver de la ruta, sin abrir paradas, muestra la página de la lista desde la que se abrió (primera y segunda)", async () => {
    await seedRoutes(11);
    for (const page of [1, 2]) {
      await tap(`exp:vl:${page}`);
      const list = t.texts();
      await tap(buttons()[0].callback_data!);
      await tap(dataOf(es.explore.back));
      expect(t.texts()).toEqual(list);
    }
  });

  it("sin municipio: el mismo formato sin esa línea", async () => {
    const route = await seedRoute(null);
    await tap(routeData(route.id));
    const stops = route.names.map((name, i) => `${i + 1}. ${name}`);
    expect(t.texts()).toEqual([`Ruta Ficticia Mayor\n\nDescripción: ${description}\n\nParadas:\n${stops.join("\n")}`]);
    expect(t.texts()[0]).not.toMatch(/Municipio:|null|undefined/);
    expect(labels()).toEqual([...stops, es.explore.back]);
  });
});

describe("criterio 8: cambios del administrador", () => {
  it("un botón anterior muestra los datos nuevos y el de una parada retirada abre su detalle con regreso a la ruta actual", async () => {
    const created = await createRoute({ name: "Ruta Antes", description: "Descripción anterior.", municipalityId: SUPIA.id, stopListingIds: [places.attraction, places.establishment] });
    await tap(ROUTES);
    const oldRoute = dataOf("Ruta Antes");
    await tap(oldRoute);
    const removedStop = dataOf(`2. ${PLACE_NAMES.establishment}`);

    await updateTravelRoute(t.db, testConfig(), admin, created.id, {
      name: "Ruta Después", description: "Descripción nueva.", municipalityId: FILADELFIA.id, stopListingIds: [places.routeExperience, places.attraction], confirmed: true,
    });
    const expected = `Ruta Después\n\nMunicipio: ${FILADELFIA.name}\nDescripción: Descripción nueva.\n\nParadas:\n1. ${PLACE_NAMES.routeExperience}\n2. ${PLACE_NAMES.attraction}`;
    await tap(oldRoute);
    expect(t.texts()).toEqual([expected]);
    expect(labels()).toEqual([`1. ${PLACE_NAMES.routeExperience}`, `2. ${PLACE_NAMES.attraction}`, es.explore.back]);

    await tap(removedStop);
    expect(fullText().startsWith(PLACE_NAMES.establishment)).toBe(true);
    expect(labels().at(-1)).toBe(T.backToRoute);
    await tap(dataOf(T.backToRoute));
    expect(t.texts()).toEqual([expected]);
  });
});

describe("criterio 9: rutas con menos de 2 paradas y huecos", () => {
  const header = "Ruta Sembrada\n\nMunicipio: Manizales\nDescripción: Recorrido ficticio.\n\n";

  it("con 1 parada se muestra con ella", async () => {
    const id = await insertRoute(owner, { name: "Ruta Sembrada", municipalityId: MANIZALES.id, stops: [places.attraction] });
    await tap(routeData(id));
    expect(t.texts()).toEqual([`${header}Paradas:\n1. ${PLACE_NAMES.attraction}`]);
    expect(labels()).toEqual([`1. ${PLACE_NAMES.attraction}`, es.explore.back]);
  });

  it("con 0 paradas muestra el aviso en lugar de las paradas y solo Volver", async () => {
    const id = await insertRoute(owner, { name: "Ruta Sembrada", municipalityId: MANIZALES.id });
    await tap(routeData(id));
    expect(t.texts()).toEqual([`${header}${T.noStops}`]);
    expect(rowsOf()).toEqual([[{ text: es.explore.back, callback_data: "exp:vl:1" }]]);
  });

  it("con huecos en las posiciones, las paradas se numeran sin saltos", async () => {
    const id = await insertRoute(owner, { name: "Ruta Sembrada", municipalityId: MANIZALES.id });
    for (const [position, listing] of [[2, places.establishment], [5, places.attraction], [9, places.routeExperience]] as const) {
      await owner.query("insert into app.travel_route_stops (travel_route_id, position, listing_id) values ($1, $2, $3)", [id, position, listing]);
    }
    const stops = [`1. ${PLACE_NAMES.establishment}`, `2. ${PLACE_NAMES.attraction}`, `3. ${PLACE_NAMES.routeExperience}`];
    await tap(routeData(id));
    expect(t.texts()).toEqual([`${header}Paradas:\n${stops.join("\n")}`]);
    expect(labels()).toEqual([...stops, es.explore.back]);
  });
});

describe("criterio 10: textos largos", () => {
  const long = (start: string, length: number) => start + "🌄".repeat(length - [...start].length);

  it("se dividen en mensajes de 4096 o menos sin perder texto ni partir pares sustitutos; botones solo en el último", async () => {
    const name = long('<&">', 100);
    const description = long('Caminata <b>"uno"</b> & dos > tres ', 1500);
    const stopNames = Array.from({ length: 10 }, (_, i) => long(`Parada ${i + 1} <&"> `, 100));
    const stops: string[] = [];
    for (const stopName of stopNames) stops.push(await insertPlace(owner, { name: stopName }));
    const id = await insertRoute(owner, { name, description, municipalityId: MANIZALES.id, stops });
    await tap(routeData(id));
    const expected = `${name}\n\nMunicipio: Manizales\nDescripción: ${description}\n\nParadas:\n${stopNames.map((n, i) => `${i + 1}. ${n}`).join("\n")}`;
    const texts = t.texts();
    expect(texts.length).toBeGreaterThan(1);
    expect(texts.join("")).toBe(expected);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(4096);
      expect(text, "par sustituto partido").not.toMatch(/\p{Cs}/u);
    }
    for (const message of t.messages()) expect(message.payload.parse_mode).toBeUndefined();
    for (const message of t.messages().slice(0, -1)) expect(message.payload.reply_markup).toBeUndefined();
    expect(labels()).toEqual([...stopNames.map((n, i) => `${i + 1}. ${n}`), es.explore.back]);
  });
});

// Llamadas de envío con las URL firmadas cambiadas por la ruta del archivo (cada lectura firma una URL distinta).
const sentCalls = () =>
  t.calls
    .filter((c) => ["sendMessage", "sendPhoto", "sendMediaGroup"].includes(c.method))
    .map((c) => {
      const pathOf = (url: string) => {
        const token = url.split("/").at(-1)!;
        return Buffer.from(memoryStorage().readByToken(token)!.bytes).toString("base64");
      };
      const payload = c.payload as any;
      if (c.method === "sendPhoto") return { method: c.method, photos: [pathOf(payload.photo)] };
      if (c.method === "sendMediaGroup") return { method: c.method, photos: payload.media.map((m: any) => pathOf(m.media)) };
      return { method: c.method, text: String(payload.text), buttons: buttons(payload) };
    });

describe("criterio 11: detalle de una parada", () => {
  for (const [kind, key, accepts, photos] of [
    ["atractivo", "attraction", false, 3],
    ["establecimiento", "establishment", true, 2],
    ["ruta o experiencia", "routeExperience", true, 1],
  ] as const) {
    it(`${kind}: el mismo detalle que al explorar, salvo el regreso y el dato de la solicitud`, async () => {
      const listingId = places[key];
      await addPhotos(listingId, photos);
      const routeId = await insertRoute(owner, { name: "Ruta Con Detalle", stops: [places.attraction, places.establishment, places.routeExperience] });
      await tap(routeData(routeId));
      const stopButton = buttons().find((b) => b.text.endsWith(PLACE_NAMES[key]))!;

      await tap(`exp:d:${pack(listingId)}:1`);
      const explored = sentCalls() as any[];
      await tap(stopButton.callback_data!);
      const fromRoute = sentCalls() as any[];

      expect(fromRoute.map((c) => c.method)).toEqual([photos === 1 ? "sendPhoto" : "sendMediaGroup", "sendMessage"]);
      expect(fromRoute[0]).toEqual(explored[0]);
      expect(fromRoute[0].photos).toHaveLength(photos);
      expect(fromRoute[1].text).toBe(explored[1].text);
      const [mine, theirs] = [fromRoute[1].buttons as Button[], explored[1].buttons as Button[]];
      const expectedLabels = [es.location.button, ...(accepts ? [es.informationRequest.button] : []), es.explore.back];
      expect(theirs.map((b) => b.text)).toEqual(expectedLabels);
      expect(mine.map((b) => b.text)).toEqual([...expectedLabels.slice(0, -1), T.backToRoute]);
      expect(mine[0]).toEqual(theirs[0]);
      expect(mine[0].url).toBe("https://maps.app.goo.gl/AbCdEf123");
      if (accepts) expect(mine[1].callback_data).toBe(`exp:r:${pack(listingId)}:v${pack(routeId)}1`);
      expect(mine.at(-1)!.callback_data).toBe(routeData(routeId));
    });
  }
});

describe("criterio 12: regreso desde una parada", () => {
  it("Volver a la ruta muestra la misma ruta y su Volver lleva a la segunda página, con la décima parada", async () => {
    await seedRoutes(10);
    const stops = [places.attraction];
    for (let i = 2; i <= 10; i++) stops.push(await insertPlace(owner, { name: `Parada ${number3(i)}` }));
    await insertRoute(owner, { name: "Zona Ficticia Final", stops });
    await tap("exp:vl:2");
    const list = t.texts();
    await tap(dataOf("Zona Ficticia Final"));
    const route = last();
    await tap(dataOf("10. Parada 010"));
    expect(fullText().startsWith("Parada 010")).toBe(true);
    await tap(dataOf(T.backToRoute));
    expect(last()).toEqual(route);
    await tap(dataOf(es.explore.back));
    expect(t.texts()).toEqual(list);
  });

  it("el detalle de la categoría, del directorio y de Rutas y experiencias conserva su Volver y su destino", async () => {
    await owner.query("update app.listing_versions set experience_type_id = $2 where listing_id = $1", [places.routeExperience, GASTRONOMIC_TYPE]);
    const cases = [
      { listing: places.attraction, suffix: "1", destination: es.explore.listHeader(MANIZALES.name, "Categoría de rutas") },
      { listing: places.routeExperience, suffix: "g1", destination: es.explore.gastronomicHeader(MANIZALES.name) },
      { listing: places.routeExperience, suffix: "e1", destination: es.explore.experienceHeader("Sabores de Caldas", MANIZALES.name) },
    ];
    for (const { listing, suffix, destination } of cases) {
      await tap(`exp:d:${pack(listing)}:${suffix}`);
      expect(labels()).not.toContain(T.backToRoute);
      expect(labels().at(-1)).toBe(es.explore.back);
      expect(dataOf(es.explore.back)).toBe(`exp:b:${pack(listing)}:${suffix}`);
      await tap(dataOf(es.explore.back));
      expect(t.texts()[0].startsWith(destination)).toBe(true);
    }
  });
});

describe("criterio 13: solicitud de información desde una parada", () => {
  const requests = async () => (await owner.query("select * from app.information_requests")).rows as Record<string, unknown>[];

  async function openStopFromSecondPage() {
    await seedRoutes(10);
    const routeId = await insertRoute(owner, { name: "Zona Ficticia Final", stops: [places.establishment, places.attraction] });
    await tap("exp:vl:2");
    const list = t.texts();
    await tap(dataOf("Zona Ficticia Final"));
    await tap(dataOf(`1. ${PLACE_NAMES.establishment}`));
    return { routeId, list };
  }

  for (const how of ["botón", "/cancelar"] as const) {
    it(`cancelar con ${how} muestra el detalle con el regreso a la ruta y a su página`, async () => {
      const { routeId, list } = await openStopFromSecondPage();
      await tap(dataOf(es.informationRequest.button));
      const cancel = dataOf(es.informationRequest.cancelButton);
      t.clear();
      if (how === "botón") await press(PEOPLE.visitor, cancel);
      else await say(PEOPLE.visitor, "/cancelar");
      expect(t.texts()[0]).toBe(es.informationRequest.cancelled);
      expect(t.texts()[1].startsWith(PLACE_NAMES.establishment)).toBe(true);
      expect(labels()).toEqual([es.location.button, es.informationRequest.button, T.backToRoute]);
      expect(dataOf(T.backToRoute)).toBe(routeData(routeId, 2));
      expect(dataOf(es.informationRequest.button)).toBe(`exp:r:${pack(places.establishment)}:v${pack(routeId)}2`);
      expect(await requests()).toEqual([]);
      await tap(dataOf(T.backToRoute));
      expect(t.texts()[0].startsWith("Zona Ficticia Final")).toBe(true);
      await tap(dataOf(es.explore.back));
      expect(t.texts()).toEqual(list);
    });
  }

  it("completar y confirmar crea una sola solicitud y responde como hoy", async () => {
    await openStopFromSecondPage();
    await tap(dataOf(es.informationRequest.button));
    await tap(dataOf(es.informationRequest.changeName));
    await say(PEOPLE.visitor, "Nombre Ficticio");
    await say(PEOPLE.visitor, "31/12/2099");
    await say(PEOPLE.visitor, "2");
    t.clear();
    await say(PEOPLE.visitor, "Consulta ficticia desde una ruta");
    const confirm = dataOf(es.informationRequest.confirmButton);
    await tap(confirm);
    expect(t.texts()).toEqual([es.informationRequest.sent]);
    expect(last().reply_markup).toBeUndefined();
    const rows = await requests();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ listing_id: places.establishment, visitor_account_id: people.visitorId, status: "new" });
    await tap(confirm);
    expect(await requests()).toHaveLength(1);
  });
});

describe("criterio 14: solo la versión publicada", () => {
  it("la versión pendiente no aparece en la ruta, los botones ni el detalle; tras aprobarla se ve lo nuevo", async () => {
    const routeId = await insertRoute(owner, { name: "Ruta Con Edición", stops: [places.withPending, places.attraction] });
    const outgoing: string[] = [];
    const walk = async () => {
      outgoing.length = 0;
      await tap(routeData(routeId));
      outgoing.push(JSON.stringify(t.calls));
      const stop = buttons()[0].callback_data!;
      await tap(stop);
      outgoing.push(JSON.stringify(t.calls));
      return outgoing.join("\n");
    };
    const pendingTerms = [PLACE_NAMES.pendingName, PENDING_TEXT, FILADELFIA.name, FILADELFIA.id, pack(FILADELFIA.id)];
    const before = await walk();
    expect(before).toContain(PLACE_NAMES.withPending);
    expect(before).toContain(SUPIA.name);
    for (const term of pendingTerms) expect(before).not.toContain(term);

    const version = (await owner.query("select id from app.listing_versions where listing_id = $1 and status = 'pending'", [places.withPending])).rows[0].id as string;
    await approveListingVersion(t.db, testConfig(), admin, version, { confirmed: true });
    const after = await walk();
    for (const term of [`1. ${PLACE_NAMES.pendingName}`, PENDING_TEXT, FILADELFIA.name]) expect(after).toContain(term);
    expect(after).not.toContain(PLACE_NAMES.withPending);
  });
});

describe("criterio 15: distinta de Rutas y experiencias", () => {
  it("las categorías no muestran Rutas viajeras y cada lista contiene solo lo suyo", async () => {
    await owner.query("update app.listing_versions set experience_type_id = $2 where listing_id = $1", [places.routeExperience, GASTRONOMIC_TYPE]);
    await insertRoute(owner, { name: "Ruta Viajera Única", municipalityId: MANIZALES.id, stops: [places.attraction, places.routeExperience] });

    await tap(`exp:c:${pack(MANIZALES.id)}`);
    expect(labels()).toContain(es.explore.experienceButton);
    expect(labels()).not.toContain(T.button);
    await tap(dataOf(es.explore.experienceButton));
    await tap(dataOf("Sabores de Caldas"));
    expect(t.texts()).toEqual([`${es.explore.experienceHeader("Sabores de Caldas", MANIZALES.name)}\n${PLACE_NAMES.routeExperience}`]);
    expect(labels()).toEqual([PLACE_NAMES.routeExperience, es.explore.back]);
    await tap(dataOf(PLACE_NAMES.routeExperience));
    await tap(dataOf(es.explore.back));
    expect(labels()).toEqual([PLACE_NAMES.routeExperience, es.explore.back]);

    await tap(ROUTES);
    expect(labels()).toEqual(["Ruta Viajera Única", es.explore.back]);
    expect(fullText()).not.toContain(PLACE_NAMES.routeExperience);
  });
});

describe("criterio 16: cualquier cuenta con el aviso vigente", () => {
  for (const [actor, user] of [["visitante", PEOPLE.visitor], ["registro pendiente", PEOPLE.pending], ["prestador", PEOPLE.provider], ["administrador", PEOPLE.adminA]] as const) {
    it(`${actor}: ve la lista, una ruta y una parada`, async () => {
      await insertRoute(owner, { name: "Ruta Para Todos", stops: [places.attraction, places.establishment] });
      // El registro pendiente no tiene el botón en su menú: usa el de un mensaje anterior.
      await tap(ROUTES, user);
      expect(labels()).toEqual(["Ruta Para Todos", es.explore.back]);
      await tap(dataOf("Ruta Para Todos"), user);
      await tap(dataOf(`1. ${PLACE_NAMES.attraction}`), user);
      expect(fullText().startsWith(PLACE_NAMES.attraction)).toBe(true);
      expect(labels().at(-1)).toBe(T.backToRoute);
    });
  }
});

describe("criterio 17: sin aviso vigente", () => {
  const allData = (routeId: string) => [ROUTES, "exp:vl:2", routeData(routeId), stopData(places.establishment, routeId), EXPLORE_START, `exp:r:${pack(places.establishment)}:v${pack(routeId)}1`];

  for (const [who, user] of [["sin cuenta", PEOPLE.noAccount], ["con un aviso anterior", PEOPLE.oldNotice], ["que revocó su autorización", PEOPLE.visitor]] as const) {
    it(`una persona ${who} recibe el aviso, sin nombres y sin escrituras`, async () => {
      const routeId = await insertRoute(owner, { name: "Ruta Reservada Ficticia", stops: [places.attraction, places.establishment] });
      if (user === PEOPLE.visitor) expect((await makeSelfRevokeApi(t.db).revoke(user, { confirmed: true })).status).toBe(200);
      for (const data of allData(routeId)) {
        const before = await snapshot(owner);
        await tap(data, user);
        const text = fullText();
        expect(text, data).toContain("Aviso de privacidad");
        expect(t.messages().flatMap((m) => labels(m.payload)), data).toContain(es.notice.accept);
        const outgoing = JSON.stringify(t.calls);
        for (const name of ["Ruta Reservada Ficticia", ...Object.values(PLACE_NAMES)]) expect(outgoing, data).not.toContain(name);
        expect(await snapshot(owner), data).toEqual(before);
      }
    });
  }
});

describe("criterio 18: callback_data inválido o sin datos", () => {
  const UNKNOWN = "00000000-0000-4000-8000-000000000000";
  let routeId: string;
  beforeEach(async () => {
    routeId = await insertRoute(owner, { name: "Ruta Válida Ficticia", stops: [places.attraction, places.establishment] });
  });

  async function expectAll(list: string[], check: () => void) {
    for (const data of list) {
      const before = await state();
      await tap(data);
      try {
        check();
      } catch (error) {
        throw new Error(`${data}: ${String(error)}`);
      }
      expect(await state(), data).toEqual(before);
    }
  }

  it("lista, ruta, parada o regreso mal formados, truncados o alterados", async () => {
    const R = pack(routeId);
    const L = pack(places.attraction);
    await expectAll(
      [
        "exp:v", "exp:vl:", "exp:vl:0", "exp:vl:01", "exp:vl:-1", "exp:vl:a", "exp:vl:1:2", "exp:vl:100001", "exp:vl:1000000", "exp:vx:1",
        "exp:vr:", `exp:vr:${R}`, `exp:vr:${R}:`, `exp:vr:${R}:0`, `exp:vr:${R.slice(0, -1)}:1`, `exp:vr:${R}A:1`, `exp:vr:${"!".repeat(22)}:1`, `exp:vr:${R}:1:2`, `exp:vr:${R}:100001`,
        `exp:d:${L}:v`, `exp:d:${L}:v${R}`, `exp:d:${L}:v${R}0`, `exp:d:${L}:v${R.slice(0, -1)}1`, `exp:d:${L}:v${R}100001`, `exp:d:${L.slice(0, -1)}:v${R}1`, `exp:d:${L}:v${R}1:2`, `exp:d:${L}:w${R}1`,
        `exp:b:${L}:v${R}1`,
      ],
      expectStale,
    );
  });

  it("una ruta inexistente y una parada cuya ficha no existe o no tiene versión publicada", async () => {
    await expectAll(
      [routeData(UNKNOWN), ...[UNKNOWN, places.draft, places.pending, places.rejected].map((listing) => stopData(listing, routeId))],
      expectStale,
    );
  });

  it("al regresar a una ruta que ya no existe", async () => {
    await tap(stopData(places.attraction, routeId));
    const back = dataOf(T.backToRoute);
    await owner.query("delete from app.travel_routes where id = $1", [routeId]);
    await expectAll([back], expectStale);
  });

  it("un exp:r: mal formado o truncado de una ruta responde que la solicitud ya no está en curso", async () => {
    const R = pack(routeId);
    const L = pack(places.establishment);
    await expectAll(
      [`exp:r:${L}:v`, `exp:r:${L}:v${R}`, `exp:r:${L}:v${R}0`, `exp:r:${L}:v${R.slice(0, -1)}1`, `exp:r:${L}:v${R}100001`, `exp:r:${L.slice(0, -1)}:v${R}1`, `exp:r:${L}:w${R}1`, `exp:r:${L}:v${R}1:2`],
      () => expect(t.texts()).toEqual([es.informationRequest.expired]),
    );
  });

  it("una parada bien formada de una ruta inexistente abre el detalle y su regreso da el aviso", async () => {
    await tap(stopData(places.attraction, UNKNOWN));
    expect(fullText().startsWith(PLACE_NAMES.attraction)).toBe(true);
    expect(labels().at(-1)).toBe(T.backToRoute);
    await expectAll([dataOf(T.backToRoute)], expectStale);
  });
});

describe("criterio 19: callback_data y datos personales", () => {
  it("todo callback_data empieza por exp: y cabe en 64 bytes, y nada identifica al administrador ni al prestador", async () => {
    for (let i = 1; i <= 11; i++) await createRoute({ name: `Ruta ${number3(i)}`, stopListingIds: [places.establishment, places.attraction] });
    const outgoing: string[] = [];
    const data: string[] = [];
    const visit = async (value: string) => {
      await tap(value);
      outgoing.push(JSON.stringify(t.calls));
      const found = t.messages().flatMap((m) => buttons(m.payload)).flatMap((b) => (b.callback_data ? [b.callback_data] : []));
      data.push(...found);
      return found;
    };
    t.clear();
    await say(PEOPLE.visitor, "/start");
    data.push(dataOf(T.button)); // B02
    await tap(EXPLORE_START);
    data.push(dataOf(T.button)); // B15
    expect(data).toEqual([ROUTES, ROUTES]);
    const first = await visit(ROUTES);
    const second = await visit(first.at(-2)!);
    const route = await visit(second[0]);
    await visit(route[0]);
    await visit(route[1]);
    expect(data.some((value) => value.startsWith("exp:r:"))).toBe(true);
    for (const value of data) {
      expect(value.startsWith("exp:"), value).toBe(true);
      expect(Buffer.byteLength(value), value).toBeLessThanOrEqual(64);
    }
    const registration = (await owner.query("select id from app.provider_registrations where account_id = $1", [people.providerId])).rows[0].id as string;
    const forbidden = [
      ...[people.adminAId, people.providerId, registration].flatMap((id) => [id, pack(id)]),
      String(PEOPLE.adminA), String(PEOPLE.provider), "Administrador Ficticio", "Prestador Ficticio", "9000400030",
    ];
    for (const term of forbidden) expect(outgoing.join("\n"), term).not.toContain(term);
  });
});

describe("criterio 20: sin estado, sin escrituras y fallas", () => {
  it("recorrer lista, ruta, parada y regresos no escribe y una instancia nueva responde igual", async () => {
    await seedRoutes(11);
    const before = await state();
    const second = createTestBot();
    let data = ROUTES;
    for (const next of [es.explore.more, "Ruta 011", `1. ${PLACE_NAMES.attraction}`, T.backToRoute, es.explore.back, es.explore.back, null]) {
      await tap(data);
      second.clear();
      await second.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
      expect(second.messages().map((m) => m.payload), data).toEqual(t.messages().map((m) => m.payload));
      if (next) data = dataOf(next);
    }
    expect(t.texts()).toEqual([es.explore.chooseMunicipality]);
    await second.db.destroy();
    expect(await state()).toEqual(before);
  });

  it("si falla la lista o la ruta, el bot responde el error genérico sin datos técnicos", async () => {
    const routeId = await insertRoute(owner, { name: "Ruta Con Falla", stops: [places.attraction, places.establishment] });
    await tap(stopData(places.attraction, routeId));
    const back = dataOf(T.backToRoute);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(services, "listTravelRoutes").mockRejectedValue(new Error("fallo-interno-secreto"));
    vi.spyOn(services, "getTravelRoute").mockRejectedValue(new Error("fallo-interno-secreto"));
    for (const data of [ROUTES, routeData(routeId), back]) {
      const before = await state();
      await tap(data);
      expect(t.texts(), data).toEqual([es.errors.generic]);
      expect(last().reply_markup).toBeUndefined();
      expect(await state()).toEqual(before);
    }
    expect(services.listTravelRoutes).toHaveBeenCalledTimes(1);
    expect(services.getTravelRoute).toHaveBeenCalledTimes(2);
  });
});
