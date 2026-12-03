import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type BrowserContext, expect, type Locator, type Page, type Request, type Route, test } from "@playwright/test";
import type { Pool } from "pg";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { A, addMunicipality, addPlace, addVersion, B, MUNICIPALITY_NAME, PEOPLE, seedMapWorld, type MapWorld, type Point } from "../helpers/map";
import { signInitData } from "../helpers/telegram";

// F047: M14 (`/mapa`), su entrada en la Mini App y la red del mapa. Ninguna prueba contacta a OpenStreetMap: toda petición a un
// host terminado en openstreetmap.org se intercepta. Los textos se escriben letra por letra, como los aprueba el contrato (D-268).
const T = {
  title: "Mapa",
  label: "Mapa de lugares publicados",
  empty: "Todavía no hay lugares en el mapa.",
  loadError: "No pudimos cargar los lugares del mapa. Inténtalo de nuevo.",
  retry: "Reintentar",
  tiles: "No pudimos cargar las imágenes del mapa. Inténtalo de nuevo en unos minutos.",
  zoomIn: "Acercar",
  zoomOut: "Alejar",
  close: "Cerrar",
  location: "Ver ubicación",
  attribution: "© OpenStreetMap contributors",
  viewMap: "Ver el mapa",
  loading: "Cargando…",
  sessionExpired: "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.",
};
const COPYRIGHT = "https://www.openstreetmap.org/copyright";
const TILE = /^https:\/\/tile\.openstreetmap\.org\/(\d+)\/(\d+)\/(\d+)\.png$/;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const MARKERS = "/api/v1/public/map-markers";

let owner: Pool;
let world: MapWorld;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  await request.get("/mapa", { timeout: 60_000 });
});
test.afterAll(async () => {
  await resetDb(owner);
  await owner.end();
});
test.beforeEach(async () => {
  await resetDb(owner);
  world = await seedMapWorld(owner);
});

const place = (name: string, coordinates: Point | null = A, extra: Partial<Parameters<typeof addPlace>[2]> = {}) =>
  addPlace(owner, world, { name, coordinates, kind: "attraction", ...extra });

// ---- Telegram y OpenStreetMap simulados -------------------------------------------------------------------------

type TileHandler = (route: Route, index: number) => unknown;
const tilesOk: TileHandler = (route) => route.fulfill({ contentType: "image/png", body: PNG });
const tilesAbort: TileHandler = (route) => route.abort();
const tiles503: TileHandler = (route) => route.fulfill({ status: 503, contentType: "text/plain", body: "no disponible" });
const tilesHang: TileHandler = () => undefined;

interface OpenOptions {
  initData?: string;
  path?: string;
  openLink?: boolean;
  swipes?: boolean;
}

async function open(page: Page, userId: number | null = PEOPLE.visitor, options: OpenOptions = {}) {
  const initData = options.initData ?? (userId === null ? "" : signInitData({ userId }));
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `const back = []; window.__back = () => back.slice().forEach((callback) => callback()); window.__links = []; window.__swipes = [];
        window.Telegram = { WebApp: { initData: ${JSON.stringify(initData)}, ready() {}, BackButton: {
          show() {}, hide() {}, onClick(c) { back.push(c); }, offClick(c) { const i = back.indexOf(c); if (i >= 0) back.splice(i, 1); } } } };
        if (${options.openLink === true}) window.Telegram.WebApp.openLink = (url) => window.__links.push(url);
        if (${options.swipes === true}) Object.assign(window.Telegram.WebApp, { disableVerticalSwipes() { window.__swipes.push("disable"); }, enableVerticalSwipes() { window.__swipes.push("enable"); } });`,
    }),
  );
  await page.goto(options.path ?? "/mapa");
}

// Intercepta OpenStreetMap y Google Maps. `tiles.handler` se puede cambiar durante la prueba.
async function intercept(page: Page, handler: TileHandler = tilesOk) {
  const tiles = { handler, count: 0 };
  await page.context().route(
    (url) => url.hostname.endsWith("openstreetmap.org"),
    (route) =>
      new URL(route.request().url()).hostname === "tile.openstreetmap.org"
        ? tiles.handler(route, tiles.count++)
        : route.fulfill({ contentType: "text/html", body: "<title>Derechos de autor ficticios</title>" }),
  );
  await page.context().route(
    (url) => url.hostname === "maps.app.goo.gl",
    (route) => route.fulfill({ contentType: "text/html", body: "<title>Ubicación ficticia</title>" }),
  );
  return tiles;
}

function requests(page: Page) {
  const all: Request[] = [];
  page.on("request", (request) => void all.push(request));
  const urls = () => all.map((r) => new URL(r.url()));
  return {
    all,
    osm: () => urls().filter((u) => u.hostname.endsWith("openstreetmap.org")),
    tiles: () =>
      urls().flatMap((u) => {
        const m = TILE.exec(u.href);
        return m ? [{ z: Number(m[1]), x: Number(m[2]), y: Number(m[3]) }] : [];
      }),
    api: (path: string) => urls().filter((u) => u.pathname === path),
  };
}

const screen = (page: Page) => page.getByTestId("map-screen");
const map = (page: Page) => page.getByRole("region", { name: T.label, exact: true });
const markers = (page: Page) => page.locator("img.leaflet-marker-icon");
const popup = (page: Page) => page.locator(".leaflet-popup");
const attribution = (page: Page) => page.locator(".leaflet-control-attribution");
const loadedTiles = (page: Page) => page.locator("img.leaflet-tile-loaded");
const tilesAlert = (page: Page) => page.getByRole("alert").filter({ hasText: T.tiles });
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const location = (page: Page) => popup(page).getByRole("link", { name: T.location, exact: true });
const nav = (page: Page) => page.getByTestId("bottom-nav");
const telegramBack = (page: Page) => page.evaluate(() => (window as unknown as { __back: () => void }).__back());
const links = (page: Page) => page.evaluate(() => (window as unknown as { __links: string[] }).__links);
const swipes = (page: Page) => page.evaluate(() => (window as unknown as { __swipes: string[] }).__swipes);

// Todas las imágenes del mapa pedidas han terminado (con o sin fallo).
const settled = (page: Page) =>
  expect.poll(() => page.locator("img.leaflet-tile").evaluateAll((images) => images.length > 0 && images.every((i) => (i as HTMLImageElement).complete))).toBe(true);
async function ready(page: Page, count?: number) {
  await expect(map(page)).toBeVisible();
  await expect(loadedTiles(page).first()).toBeAttached();
  if (count !== undefined) await expect(markers(page)).toHaveCount(count);
  await settled(page);
}

const box = async (locator: Locator) => (await locator.boundingBox())!;
async function inside(inner: Locator, outer: Locator) {
  const [i, o] = [await box(inner), await box(outer)];
  return i.x >= o.x - 0.5 && i.y >= o.y - 0.5 && i.x + i.width <= o.x + o.width + 0.5 && i.y + i.height <= o.y + o.height + 0.5;
}
// Punto del marcador: el centro del borde inferior del ícono.
async function anchor(marker: Locator) {
  const b = await box(marker);
  return { x: b.x + b.width / 2, y: b.y + b.height };
}
function tileOf({ latitude, longitude }: Point, z: number) {
  const rad = (latitude * Math.PI) / 180;
  return { x: Math.floor(((longitude + 180) / 360) * 2 ** z), y: Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z) };
}
const near = (tile: { z: number; x: number; y: number }, point: Point) => {
  const t = tileOf(point, tile.z);
  return Math.abs(tile.x - t.x) <= 3 && Math.abs(tile.y - t.y) <= 3;
};
async function zoomToLimit(page: Page, name: string) {
  const control = button(page, name);
  for (let i = 0; i < 25 && (await control.getAttribute("aria-disabled")) !== "true"; i++) {
    await control.click();
    await page.waitForTimeout(400);
  }
  await expect(control).toHaveAttribute("aria-disabled", "true");
}
const pageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => void errors.push(error.message));
  return errors;
};

// ---- Paso 1: apertura y entradas (criterios 4 y 5) --------------------------------------------------------------

test("4: una cuenta sin rol abre /mapa y ve el mapa de OpenStreetMap con su atribución", async ({ page }) => {
  await intercept(page);
  const errors = pageErrors(page);
  const calls = requests(page);
  await open(page);
  await expect(page.getByRole("heading", { name: T.title, level: 1, exact: true })).toBeVisible();
  await ready(page);
  await expect(map(page)).toHaveClass(/leaflet-container/);
  expect(calls.tiles().length).toBeGreaterThan(0);
  expect(await loadedTiles(page).first().evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(attribution(page)).toHaveText(T.attribution);
  await expect(attribution(page).getByRole("link", { name: T.attribution, exact: true })).toHaveAttribute("href", COPYRIGHT);
  await expect(screen(page)).not.toContainText("Leaflet");
  await expect(page.getByText(T.tiles)).toHaveCount(0);
  expect(errors).toEqual([]);
});

const NAV = {
  visitor: ["Inicio", "Mapa", "Mi bitácora", "Cuenta"],
  // D-290: prestador y administrador no ven las opciones de visitante (Mapa ni Mi bitácora).
  provider: ["Inicio", "Fichas", "Crear", "Cuenta"],
  admin: ["Inicio", "Catálogos", "Crear", "Cuenta"],
};
const ROLES: [string, number, string[]][] = [
  ["sin rol", PEOPLE.visitor, NAV.visitor],
  ["registro pendiente", PEOPLE.pending, NAV.visitor],
  ["rol de prestador revocado", PEOPLE.revokedProvider, NAV.visitor],
  ["prestador", PEOPLE.provider, NAV.provider],
  ["administrador", PEOPLE.admin, NAV.admin],
];

for (const [label, userId, tabs] of ROLES) {
  test(`5: barra inferior de ${label}`, async ({ page }) => {
    await intercept(page);
    await open(page, userId);
    await expect(nav(page).getByRole("link")).toHaveText(tabs);
    const tab = nav(page).getByRole("link", { name: "Mapa", exact: true });
    if (!tabs.includes("Mapa")) {
      await expect(tab).toHaveCount(0);
      await expect(nav(page).locator("a[href='/mapa'], a[href='/bitacora']")).toHaveCount(0);
      return;
    }
    await expect(tab).toHaveAttribute("href", "/mapa");
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(nav(page).locator("[aria-current='page']")).toHaveCount(1);
  });
}

for (const [label, userId, view] of [
  ["sin registro", PEOPLE.visitor, "register-hint"],
  ["registro pendiente", PEOPLE.pending, "registration-pending"],
  ["rol revocado", PEOPLE.revokedProvider, "role-revoked"],
] as const) {
  test(`5: el inicio sin rol (${label}) enlaza "${T.viewMap}" y volver regresa al inicio`, async ({ page }) => {
    await intercept(page);
    await open(page, userId, { path: "/" });
    await expect(page.getByTestId(view)).toBeVisible();
    const link = page.getByTestId("miniapp-home").getByRole("link", { name: T.viewMap, exact: true });
    await expect(link).toHaveAttribute("href", "/mapa");
    await link.click();
    await expect(page).toHaveURL(/\/mapa$/);
    await ready(page);
    await telegramBack(page);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId(view)).toBeVisible();
  });
}

for (const [label, userId, view] of [["prestador", PEOPLE.provider, "role-provider"], ["administrador", PEOPLE.admin, "role-admin"]] as const) {
  // D-290: ni el inicio ni la barra inferior de prestador y administrador enlazan al mapa.
  test(`5: el inicio y la barra inferior de ${label} no tienen enlaces al mapa`, async ({ page }) => {
    await intercept(page);
    await open(page, userId, { path: "/" });
    await expect(page.getByTestId(view)).toBeVisible();
    await expect(page.getByTestId("miniapp-home").locator("a[href='/mapa']")).toHaveCount(0);
    await expect(page.getByText(T.viewMap)).toHaveCount(0);
    await expect(nav(page)).toBeVisible();
    await expect(nav(page).getByRole("link", { name: "Mapa", exact: true })).toHaveCount(0);
    await expect(nav(page).locator("a[href='/mapa']")).toHaveCount(0);
  });
}

for (const [label, userId] of [["sin rol", PEOPLE.visitor], ["prestador", PEOPLE.provider], ["administrador", PEOPLE.admin]] as const) {
  test(`5: con /mapa abierta directamente (${label}), volver lleva al inicio`, async ({ page }) => {
    await intercept(page);
    await open(page, userId);
    await ready(page);
    await expect(nav(page)).toBeVisible();
    await telegramBack(page);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("miniapp-home")).toBeVisible();
  });
}

// Pulsa volver y espera a llegar a `path`.
async function backTo(page: Page, path: string) {
  await telegramBack(page);
  await expect.poll(() => new URL(page.url()).pathname).toBe(path);
}

for (const [label, userId, tab, path] of [
  ["sin rol", PEOPLE.visitor, "Cuenta", "/cuenta"],
  ["sin rol", PEOPLE.visitor, "Inicio", "/"],
  ["prestador", PEOPLE.provider, "Fichas", "/fichas"],
  ["administrador", PEOPLE.admin, "Catálogos", "/catalogos"],
] as const) {
  test(`5: con /mapa abierta directamente (${label}), tras ir a "${tab}" y volver, volver lleva al inicio`, async ({ page }) => {
    await intercept(page);
    await open(page, userId);
    await ready(page);
    await nav(page).getByRole("link", { name: tab, exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(path);
    await backTo(page, "/mapa");
    await ready(page);
    await backTo(page, "/");
    await expect(page.getByTestId("miniapp-home")).toBeVisible();
  });
}

test("5: volver deshace cada pantalla de la Mini App y en la primera lleva al inicio, no a la página anterior", async ({ page }) => {
  await intercept(page);
  await page.goto("about:blank"); // página anterior a la Mini App en la misma pestaña
  await open(page);
  await ready(page);
  const tab = (name: string) => nav(page).getByRole("link", { name, exact: true });
  await tab("Mapa").click(); // la pestaña activa no agrega una entrada
  await page.waitForTimeout(500);
  await tab("Cuenta").click();
  await expect(page.getByTestId("account-title")).toBeVisible();
  await tab("Mapa").click();
  await ready(page);
  await backTo(page, "/cuenta");
  await expect(page.getByTestId("account-title")).toBeVisible();
  await backTo(page, "/mapa");
  await ready(page);
  await backTo(page, "/");
  await expect(page.getByTestId("miniapp-home")).toBeVisible();
});

test("5: tras el atrás del navegador hasta la primera pantalla, también después de recargarla, volver lleva al inicio", async ({ page }) => {
  await intercept(page);
  await page.goto("about:blank");
  await open(page);
  await ready(page);
  await nav(page).getByRole("link", { name: "Cuenta", exact: true }).click();
  await expect(page.getByTestId("account-title")).toBeVisible();
  await page.goBack();
  await ready(page);
  await page.reload();
  await ready(page);
  await backTo(page, "/");
  await expect(page.getByTestId("miniapp-home")).toBeVisible();
});

// ---- Pasos 2 a 4: marcadores y encuadre (criterios 8, 9, 10, 12 y 14) ------------------------------------------

test("8: tres fichas publicadas, tres marcadores con su nombre y el ícono propio", async ({ page, baseURL }) => {
  const names = ["Atractivo Marcado", "Establecimiento Marcado", "Ruta Marcada"];
  await place(names[0], A);
  await place(names[1], { latitude: 5.08, longitude: -75.5 }, { kind: "establishment" });
  await place(names[2], { latitude: 5.05, longitude: -75.53 }, { kind: "route_experience" });
  await intercept(page);
  await open(page);
  await ready(page, 3);
  for (const name of names) await expect(button(map(page), name)).toHaveCount(1);
  for (const marker of await markers(page).all()) {
    await expect(marker).toBeVisible();
    expect(await marker.evaluate((i) => [(i as HTMLImageElement).src, (i as HTMLImageElement).naturalWidth > 0])).toEqual([`${baseURL}/map-marker.svg`, true]);
  }
  await expect(page.getByText(T.empty)).toHaveCount(0);
});

test("9: con fichas lejanas los dos marcadores quedan dentro de la vista", async ({ page }) => {
  await place("Cerca De Casa", A);
  await place("Muy Lejos", B);
  await intercept(page);
  await open(page);
  await ready(page, 2);
  for (const marker of await markers(page).all()) expect(await inside(marker, map(page))).toBe(true);
});

test("9: con una sola ficha queda centrada y el encuadre usa zoom 15", async ({ page }) => {
  await place("Única Ficha", A);
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 1);
  await page.waitForLoadState("networkidle");
  const [point, view] = [await anchor(markers(page)), await box(map(page))];
  expect(Math.abs(point.x - (view.x + view.width / 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(point.y - (view.y + view.height / 2))).toBeLessThanOrEqual(2);
  expect(calls.tiles().length).toBeGreaterThan(0);
  expect([...new Set(calls.tiles().map((t) => t.z))]).toEqual([15]);
});

test("9: sin fichas se ve el mapa de Manizales con zoom 12 y el mensaje", async ({ page }) => {
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 0);
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(T.empty, { exact: true })).toBeVisible();
  expect([...new Set(calls.tiles().map((t) => t.z))]).toEqual([12]);
  expect(calls.tiles()).toContainEqual({ z: 12, ...tileOf(A, 12) });
  expect(calls.tiles().every((t) => near(t, A))).toBe(true);
});

test("9a: dos fichas casi en el mismo sitio quedan en la vista con zoom 15", async ({ page }) => {
  await place("Vecina Uno", A);
  await place("Vecina Dos", { latitude: A.latitude + 0.00005, longitude: A.longitude + 0.00005 });
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 2);
  await page.waitForLoadState("networkidle");
  for (const marker of await markers(page).all()) expect(await inside(marker, map(page))).toBe(true);
  expect([...new Set(calls.tiles().map((t) => t.z))]).toEqual([15]);
});

test("9b: se acerca hasta zoom 19, donde Acercar queda deshabilitado", async ({ page }) => {
  await place("Ficha Del Límite", A);
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 1);
  await zoomToLimit(page, T.zoomIn);
  await button(page, T.zoomIn).click({ force: true });
  await page.waitForLoadState("networkidle");
  expect(Math.max(...calls.tiles().map((t) => t.z))).toBe(19);
});

test("9c: con fichas en los extremos hay dos marcadores y ningún error", async ({ page }) => {
  await place("Extremo Norte", { latitude: 90, longitude: 180 });
  await place("Extremo Sur", { latitude: -90, longitude: -180 });
  await intercept(page);
  const errors = pageErrors(page);
  await open(page);
  await ready(page, 2);
  await page.waitForLoadState("networkidle");
  expect(errors).toEqual([]);
});

test("10: dos fichas en el mismo punto: la ventana lista las dos en el orden de la API", async ({ page }) => {
  const second = await addMunicipality(owner, "Municipio Ficticio Segundo");
  await place("Zócalo Compartido", A, { municipalityId: second });
  await place("Ábside Compartido", A);
  await intercept(page);
  await open(page);
  await ready(page, 2);
  const point = await anchor(markers(page).first());
  await page.mouse.click(point.x, point.y - 20);
  await expect(popup(page)).toHaveCount(1);
  const entries = popup(page).getByRole("listitem");
  await expect(entries).toHaveCount(2);
  for (const [index, [name, municipality]] of [["Ábside Compartido", MUNICIPALITY_NAME], ["Zócalo Compartido", "Municipio Ficticio Segundo"]].entries()) {
    await expect(entries.nth(index)).toContainText(name);
    await expect(entries.nth(index)).toContainText(municipality);
    await expect(entries.nth(index).getByRole("link", { name: T.location, exact: true })).toHaveAttribute("href", MAPS_URL);
  }
});

test("12: solo la ficha publicada con coordenadas tiene marcador", async ({ page }) => {
  await place("Visible En El Mapa", A);
  await place("Publicada Sin Punto", null);
  await place("Ficha En Borrador", A, { status: "draft", kind: "establishment" });
  await place("Ficha Pendiente", B, { status: "pending", kind: "establishment" });
  await intercept(page);
  await open(page);
  await ready(page, 1);
  await expect(button(map(page), "Visible En El Mapa")).toHaveCount(1);
});

test("14: con un cambio pendiente el marcador y el encuadre siguen en las coordenadas publicadas", async ({ page }) => {
  const { listingId } = await place("Nombre Publicado", A, { kind: "establishment" });
  await addVersion(owner, world, { listingId, number: 2, status: "pending", name: "Nombre Pendiente", coordinates: B, kind: "establishment" });
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 1);
  await markers(page).click();
  await expect(popup(page)).toContainText("Nombre Publicado");
  await expect(screen(page)).not.toContainText("Nombre Pendiente");
  await page.waitForLoadState("networkidle");
  expect(calls.tiles().length).toBeGreaterThan(0);
  expect(calls.tiles().every((t) => near(t, A))).toBe(true);
  expect(calls.tiles().some((t) => near(t, B))).toBe(false);
});

// ---- Paso 5: ventana del marcador (criterios 15 a 17) ----------------------------------------------------------

test("15: la ventana muestra solo nombre, municipio, Ver ubicación y Cerrar", async ({ page }) => {
  const { listingId } = await place("Mirador De La Ventana", A, { kind: "establishment" });
  await intercept(page);
  const calls = requests(page);
  await open(page, PEOPLE.provider);
  await ready(page, 1);
  await markers(page).click();
  await expect(popup(page)).toBeVisible();
  await expect(popup(page)).toContainText("Mirador De La Ventana");
  await expect(popup(page)).toContainText(MUNICIPALITY_NAME);
  await expect(location(page)).toHaveAttribute("href", MAPS_URL);
  await expect(popup(page).getByRole("link")).toHaveCount(1);
  await expect(popup(page).getByRole("button")).toHaveCount(1);
  await expect(button(popup(page), T.close)).toHaveCount(1);
  await expect(popup(page).locator("img, input, select, textarea, button")).toHaveCount(0);
  const text = (await popup(page).innerText()).replace(/\s+/g, " ").trim();
  expect(text.replace("×", "").trim()).toBe(`Mirador De La Ventana ${MUNICIPALITY_NAME} ${T.location}`);
  for (const secret of [CONTACT, "Descripción", "8:00", String(A.latitude), String(A.longitude)]) expect(text).not.toContain(secret);
  const hrefs = await page.locator("[href]").evaluateAll((elements) => elements.map((e) => e.getAttribute("href")));
  expect(hrefs.filter((href) => href!.includes(listingId))).toEqual([]);
  await popup(page).getByText("Mirador De La Ventana", { exact: true }).click();
  await popup(page).getByText(MUNICIPALITY_NAME, { exact: true }).click();
  await expect(page).toHaveURL(/\/mapa$/);
  await expect(popup(page)).toBeVisible();
  expect(calls.all.filter((r) => new URL(r.url()).pathname.startsWith("/api/v1/public/listings"))).toEqual([]);
});

test("16: con openLink cada pulsación hace una sola llamada, sin páginas nuevas ni cambio de URL", async ({ page }) => {
  await place("Ficha Con Enlace", A);
  await intercept(page);
  await open(page, PEOPLE.visitor, { openLink: true });
  await ready(page, 1);
  await markers(page).click();
  const opened: Page[] = [];
  page.context().on("page", (p) => void opened.push(p));
  await location(page).click();
  expect(await links(page)).toEqual([MAPS_URL]);
  await location(page).click();
  expect(await links(page)).toEqual([MAPS_URL, MAPS_URL]);
  await location(page).press("Enter");
  expect(await links(page)).toEqual([MAPS_URL, MAPS_URL, MAPS_URL]);
  await attribution(page).getByRole("link").click();
  expect(await links(page)).toEqual([MAPS_URL, MAPS_URL, MAPS_URL, COPYRIGHT]);
  await attribution(page).getByRole("link").click();
  expect(await links(page)).toEqual([MAPS_URL, MAPS_URL, MAPS_URL, COPYRIGHT, COPYRIGHT]);
  await page.waitForTimeout(500);
  expect(opened).toEqual([]);
  expect(page.context().pages()).toHaveLength(1);
  await expect(page).toHaveURL(/\/mapa$/);
});

test("16: sin openLink los enlaces abren una página nueva", async ({ page }) => {
  await place("Ficha Con Enlace", A);
  await intercept(page);
  await open(page);
  await ready(page, 1);
  await markers(page).click();
  for (const [link, url] of [[location(page), MAPS_URL], [attribution(page).getByRole("link"), COPYRIGHT]] as const) {
    await expect(link).toHaveAttribute("target", "_blank");
    const rel = (await link.getAttribute("rel"))!.split(" ");
    expect(rel).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    const [opened] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    await expect(opened).toHaveURL(url);
    await opened.close();
    await expect(page).toHaveURL(/\/mapa$/);
  }
});

test("17: los nombres con marcado se ven como texto literal", async ({ page }) => {
  const evil = '<img src=x onerror=alert(1)> <a href="/x">';
  const municipality = await addMunicipality(owner, `Municipio ${evil}`);
  await place(`Ficha ${evil}`, A, { municipalityId: municipality });
  await intercept(page);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await open(page);
  await ready(page, 1);
  await expect(markers(page)).toHaveAttribute("alt", `Ficha ${evil}`);
  await expect(button(map(page), `Ficha ${evil}`)).toHaveCount(1);
  await markers(page).click();
  await expect(popup(page).getByText(`Ficha ${evil}`, { exact: true })).toBeVisible();
  await expect(popup(page).getByText(`Municipio ${evil}`, { exact: true })).toBeVisible();
  await expect(popup(page).locator("img")).toHaveCount(0);
  await expect(popup(page).locator("a")).toHaveCount(2); // Cerrar y Ver ubicación
  await expect(page.locator("img[src='x'], a[href='/x']")).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(dialogs).toEqual([]);
});

// ---- Paso 6: red (criterios 18 y 19) --------------------------------------------------------------------------

test("18: a OpenStreetMap solo se le piden imágenes del mapa, sin datos de Eje Turismo", async ({ page, baseURL }) => {
  const { listingId } = await place("Ficha De La Red", A);
  await intercept(page);
  const calls = requests(page);
  const initData = signInitData({ userId: PEOPLE.visitor, firstName: "Nombreficticio" });
  await open(page, PEOPLE.visitor, { initData });
  await ready(page, 1);
  for (const name of [T.zoomIn, T.zoomIn, T.zoomOut]) {
    await button(page, name).click();
    await page.waitForTimeout(500);
  }
  const view = await box(map(page));
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2 + 60);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2 - 90, view.y + view.height / 2 - 20, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await markers(page).click();
  await expect(popup(page)).toBeVisible();
  await page.waitForLoadState("networkidle");

  const osm = calls.all.filter((r) => new URL(r.url()).hostname.endsWith("openstreetmap.org"));
  expect(osm.length).toBeGreaterThan(5);
  const origin = new URL(baseURL!).origin;
  const secrets = [initData, "query_id", "auth_date", String(PEOPLE.visitor), "Nombreficticio", listingId, "Ficha", String(A.latitude), String(A.longitude), "mapa"];
  for (const request of osm) {
    expect(request.method()).toBe("GET");
    expect(request.postData()).toBeNull();
    expect(request.url()).toMatch(TILE);
    const headers = await request.allHeaders();
    expect(headers).not.toHaveProperty("authorization");
    expect(headers).not.toHaveProperty("cookie");
    expect(headers.referer).toBe(`${origin}/`);
    const sent = JSON.stringify({ url: request.url(), headers });
    for (const secret of secrets) expect(sent, secret).not.toContain(secret);
  }
  const hosts = new Set(calls.all.map((r) => new URL(r.url())).filter((u) => u.protocol.startsWith("http")).map((u) => u.host));
  expect([...hosts].sort()).toEqual([new URL(origin).host, "telegram.org", "tile.openstreetmap.org"].sort());
  const policies = await page.locator("img.leaflet-tile").evaluateAll((images) => images.map((i) => i.getAttribute("referrerpolicy")));
  expect(policies.length).toBeGreaterThan(0);
  expect([...new Set(policies)]).toEqual(["strict-origin"]);
});

for (const [label, count] of [["sin fichas", 0], ["con una ficha", 1]] as const) {
  test(`18: al abrir ${label} no hay precarga ni service worker`, async ({ page }) => {
    if (count) await place("Ficha Sin Precarga", A);
    await intercept(page);
    const calls = requests(page);
    await open(page);
    await expect(nav(page)).toBeVisible();
    await ready(page, count);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    const view = await box(map(page));
    const images = await page.locator("img.leaflet-tile").evaluateAll((elements) =>
      elements.map((e) => {
        const r = e.getBoundingClientRect();
        return { src: (e as HTMLImageElement).src, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    );
    const requested = calls.osm().map((u) => u.href);
    expect(requested.length).toBeGreaterThan(0);
    expect(requested.sort()).toEqual(images.map((i) => i.src).sort());
    expect(new Set(calls.tiles().map((t) => t.z)).size).toBe(1);
    for (const image of images) {
      expect(image.right > view.x && image.left < view.x + view.width && image.bottom > view.y && image.top < view.y + view.height, image.src).toBe(true);
    }
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  });
}

test("19: los marcadores se piden sin parámetros y las demás pantallas no contactan a OpenStreetMap", async ({ page }) => {
  await place("Ficha Del Prestador", A, { kind: "establishment" });
  await intercept(page);
  const calls = requests(page);
  for (const [userId, path] of [
    [PEOPLE.visitor, "/"], [PEOPLE.provider, "/"], [PEOPLE.admin, "/"], [PEOPLE.visitor, "/cuenta"], [PEOPLE.provider, "/fichas"], [PEOPLE.admin, "/catalogos"],
  ] as const) {
    await open(page, userId, { path });
    await expect(nav(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  expect(calls.osm()).toEqual([]);
  await open(page);
  await ready(page, 1);
  const asked = calls.api(MARKERS);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.map((u) => u.search)).toEqual(asked.map(() => ""));
});

// ---- Paso 7: fallos (criterios 20, 21 y 23) --------------------------------------------------------------------

async function stillWorks(page: Page) {
  await expect(markers(page)).toHaveCount(1);
  await markers(page).click();
  await expect(popup(page)).toContainText("Ficha Sin Imágenes");
  const [opened] = await Promise.all([page.waitForEvent("popup"), location(page).click()]);
  await expect(opened).toHaveURL(MAPS_URL);
  await opened.close();
}

for (const [label, handler] of [["abortadas", tilesAbort], ["con 503", tiles503]] as const) {
  test(`20: con las imágenes ${label} se avisa y los marcadores siguen funcionando`, async ({ page }) => {
    await place("Ficha Sin Imágenes", A);
    await intercept(page, handler);
    await open(page);
    await expect(tilesAlert(page)).toHaveText(T.tiles);
    await stillWorks(page);
    await expect(tilesAlert(page)).toBeVisible();
  });
}

test("20 y 20c: sin respuesta, el aviso aparece a los 10 segundos y no antes", async ({ page }) => {
  await place("Ficha Sin Imágenes", A);
  await intercept(page, tilesHang);
  let start = 0; // momento de la primera imagen pedida
  page.on("request", (r) => void (TILE.test(r.url()) && (start ||= Date.now())));
  await open(page);
  await expect.poll(() => start).toBeGreaterThan(0);
  await page.waitForTimeout(Math.max(0, 9000 - (Date.now() - start)));
  await expect(page.getByText(T.tiles)).toHaveCount(0);
  await expect(tilesAlert(page)).toBeVisible({ timeout: 3000 });
  expect(Date.now() - start).toBeGreaterThanOrEqual(9500);
  await stillWorks(page);
});

test("20c: si las imágenes cargan antes de los 10 segundos no hay aviso, tampoco después", async ({ page }) => {
  await intercept(page, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await tilesOk(route, 0);
  });
  await open(page);
  await ready(page);
  await page.waitForTimeout(9000);
  await expect(page.getByText(T.tiles)).toHaveCount(0);
});

test("20a: si falla una sola imagen, el aviso aparece y sigue en esa vista", async ({ page }) => {
  await intercept(page, (route, index) => (index === 0 ? tilesAbort : tilesOk)(route, index));
  await open(page);
  await expect(tilesAlert(page)).toBeVisible();
  await ready(page);
  await page.waitForTimeout(1500);
  await expect(tilesAlert(page)).toBeVisible();
});

test("20a: también si la que falla es la imagen de una esquina de la vista", async ({ page }) => {
  const tiles = await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page);
  await page.waitForLoadState("networkidle");
  const seen = calls.tiles();
  const [xs, ys] = [seen.map((t) => t.x), seen.map((t) => t.y)];
  for (const x of [Math.min(...xs), Math.max(...xs)]) {
    for (const y of [Math.min(...ys), Math.max(...ys)]) {
      tiles.handler = (route, index) => (route.request().url().endsWith(`/12/${x}/${y}.png`) ? tilesAbort : tilesOk)(route, index);
      await open(page);
      await expect(tilesAlert(page), `${x}/${y}`).toBeVisible();
      await ready(page);
      await page.waitForTimeout(1000);
      await expect(tilesAlert(page), `${x}/${y}`).toBeVisible();
    }
  }
});

test("20b: el aviso se quita solo cuando una vista posterior carga sin fallos", async ({ page }) => {
  await place("Ficha Sin Imágenes", A);
  const tiles = await intercept(page, tilesAbort);
  const calls = requests(page);
  await open(page);
  await expect(tilesAlert(page)).toBeVisible();
  await settled(page);

  // Vista posterior con algún fallo: la primera imagen que pida falla y las demás cargan.
  let failed = false;
  tiles.handler = (route, index) => {
    if (failed) return tilesOk(route, index);
    failed = true;
    return tilesAbort(route, index);
  };
  let before = calls.tiles().length;
  await button(page, T.zoomIn).click();
  await expect.poll(() => calls.tiles().length).toBeGreaterThan(before);
  await page.waitForTimeout(1500);
  await settled(page);
  await expect(tilesAlert(page)).toBeVisible();

  tiles.handler = tilesOk;
  before = calls.tiles().length;
  await button(page, T.zoomIn).click();
  await expect.poll(() => calls.tiles().length).toBeGreaterThan(before);
  await expect(page.getByText(T.tiles)).toHaveCount(0);
});

// Arrastra el mapa desde su centro.
async function drag(page: Page, dx: number, dy = 0) {
  const view = await box(map(page));
  const [x, y] = [view.x + view.width / 2, view.y + view.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.waitForTimeout(250); // sin inercia
  await page.mouse.up();
}

test("20c: arrastrar sin que la vista pida imágenes no aplaza el aviso", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await intercept(page, tilesHang);
  const calls = requests(page);
  let start = 0;
  page.on("request", (r) => void (TILE.test(r.url()) && (start ||= Date.now())));
  await open(page);
  await expect(nav(page)).toBeVisible();
  await expect.poll(() => start).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const asked = calls.tiles().length;
  // Hacia el lado de la vista que tiene margen dentro de sus imágenes, y de regreso.
  for (const [at, dx] of [[4000, -12], [8000, 12]] as const) {
    await page.waitForTimeout(Math.max(0, at - (Date.now() - start)));
    await drag(page, dx);
  }
  expect(calls.tiles().length, "los arrastres cortos no piden imágenes").toBe(asked);
  await expect(page.getByText(T.tiles)).toHaveCount(0);
  await expect(tilesAlert(page)).toBeVisible({ timeout: Math.max(1, 12_000 - (Date.now() - start)) });
});

test("20b: restablecido el servicio, el aviso se quita al cargar la vista aunque queden imágenes antiguas sin respuesta", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const tiles = await intercept(page, tilesHang);
  const calls = requests(page);
  await open(page);
  await expect(nav(page)).toBeVisible();
  await expect(tilesAlert(page)).toBeVisible({ timeout: 13_000 });
  tiles.handler = tilesOk;

  // Vista posterior que todavía muestra imágenes sin respuesta: el aviso sigue.
  let before = calls.tiles().length;
  await drag(page, 150);
  await expect.poll(() => calls.tiles().length).toBeGreaterThan(before);
  await page.waitForTimeout(1500);
  await expect(tilesAlert(page)).toBeVisible();

  // Vista posterior en la que todo lo visible carga; las antiguas siguen pendientes fuera de ella.
  before = calls.tiles().length;
  await drag(page, 190);
  await drag(page, 190);
  await expect.poll(() => calls.tiles().length).toBeGreaterThan(before);
  await expect(page.getByText(T.tiles)).toHaveCount(0);
  expect(await page.locator("img.leaflet-tile:not(.leaflet-tile-loaded)").count(), "quedan imágenes antiguas pendientes").toBeGreaterThan(0);
});

// Imágenes del mapa sin cargar que asoman en la vista o quedan a menos de `margin` píxeles por arriba o por abajo.
const missingWithin = (page: Page, margin: number) =>
  map(page).evaluate((view, margin) => {
    const v = view.getBoundingClientRect();
    return [...view.querySelectorAll("img.leaflet-tile:not(.leaflet-tile-loaded)")].filter((image) => {
      const r = image.getBoundingClientRect();
      return r.right > v.left && r.left < v.right && r.bottom > v.top - margin && r.top < v.bottom + margin;
    }).length;
  }, margin);

// Desplazamiento vertical con el que una fila nueva de imágenes asoma `strip` píxeles por el borde inferior (-1) o superior (1).
const peek = (page: Page, direction: -1 | 1, strip: number) =>
  map(page).evaluate(
    (view, [direction, strip]) => {
      const v = view.getBoundingClientRect();
      const shown = [...view.querySelectorAll("img.leaflet-tile")].map((i) => i.getBoundingClientRect()).filter((r) => r.bottom > v.top && r.top < v.bottom);
      const gap = direction < 0 ? Math.max(...shown.map((r) => r.bottom)) - v.bottom : v.top - Math.min(...shown.map((r) => r.top));
      return direction * Math.round(gap + strip);
    },
    [direction, strip] as const,
  );

// Registra cada vez que el aviso de las imágenes aparece (true) o se quita (false): detecta los que duran un instante.
async function watchTilesAlert(page: Page) {
  await page.evaluate((text) => {
    const history: boolean[] = [];
    Object.assign(window, { __tilesAlert: history });
    new MutationObserver(() => {
      const shown = [...document.querySelectorAll("[role='alert']")].some((element) => element.textContent === text);
      if (shown !== (history.at(-1) ?? false)) history.push(shown);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  }, T.tiles);
  return () => page.evaluate(() => (window as unknown as { __tilesAlert: boolean[] }).__tilesAlert);
}

// Abre el mapa con todas las imágenes cargadas y quietas.
async function openLoaded(page: Page) {
  await page.setViewportSize({ width: 390, height: 740 });
  const tiles = await intercept(page);
  await open(page);
  await expect(nav(page)).toBeVisible();
  await ready(page);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  return tiles;
}

// En un teléfono, Leaflet pide las imágenes al terminar el gesto y no durante él.
const PHONE = {
  hasTouch: true,
  isMobile: true,
  userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
};

for (const [device, options] of [["escritorio", {}], ["teléfono", PHONE]] as const) {
  test.describe(`20: imágenes que solo asoman por un borde (${device})`, () => {
    test.use(options);

    for (const [edge, direction] of [["inferior", -1], ["superior", 1]] as const) {
      test(`20c: una franja nueva sin respuesta en el borde ${edge} deja el aviso puesto desde los 10 segundos`, async ({ page }) => {
        const tiles = await openLoaded(page);
        const history = await watchTilesAlert(page);
        tiles.handler = tilesHang;
        let asked = 0;
        page.on("request", (r) => void (TILE.test(r.url()) && (asked = Date.now())));
        await drag(page, 0, await peek(page, direction, 12));
        await expect.poll(() => asked).toBeGreaterThan(0);
        await page.waitForTimeout(Math.max(0, 9000 - (Date.now() - asked)));
        await expect(page.getByText(T.tiles)).toHaveCount(0);
        await expect(tilesAlert(page)).toBeVisible({ timeout: 3000 });
        await page.waitForTimeout(1500);
        await expect(tilesAlert(page)).toBeVisible();
        expect(await history()).toEqual([true]);
      });

      test(`20b: una vista posterior que muestra la imagen fallida del borde ${edge} no quita el aviso`, async ({ page }) => {
        const tiles = await openLoaded(page);
        const history = await watchTilesAlert(page);
        let failed = "";
        tiles.handler = (route, index) => {
          failed ||= route.request().url();
          return (route.request().url() === failed ? tilesAbort : tilesOk)(route, index);
        };
        const move = await peek(page, direction, 20);
        await drag(page, 0, move);
        await expect(tilesAlert(page)).toBeVisible();
        await page.waitForTimeout(1000);
        await drag(page, 6);
        await page.waitForTimeout(1500);
        await expect(tilesAlert(page)).toBeVisible();
        expect(await history()).toEqual([true]);
        // La imagen fallida está en la franja que el mapa vuelve a mostrar sin el aviso: a menos de la mitad del alto de este.
        const margin = (await box(tilesAlert(page))).height / 2 + 4;
        expect(await missingWithin(page, margin), "la imagen fallida vuelve a verse al quitar el aviso").toBe(1);

        // Fuera de esa imagen, la vista carga sin fallos y el aviso se quita; al volver a ella, aparece de nuevo.
        await drag(page, 0, -direction * 200);
        await expect(page.getByText(T.tiles)).toHaveCount(0);
        await drag(page, 0, direction * 200);
        await expect(tilesAlert(page)).toBeVisible();
        await page.waitForTimeout(1000);
        await expect(tilesAlert(page)).toBeVisible();
        expect(await history()).toEqual([true, false, true]);
      });
    }

    test("20c: salir de la franja pendiente antes del plazo no pone el aviso; al volver a ella después, sí", async ({ page }) => {
      const tiles = await openLoaded(page);
      const history = await watchTilesAlert(page);
      tiles.handler = tilesHang;
      const calls = requests(page);
      const move = await peek(page, -1, 12);
      await drag(page, 0, move);
      await expect.poll(() => calls.tiles().length).toBeGreaterThan(0);
      await drag(page, 0, -move);
      await page.waitForTimeout(11_500);
      expect(await history(), "todo lo visible está cargado").toEqual([]);
      await drag(page, 0, move);
      await expect(tilesAlert(page)).toBeVisible({ timeout: 2000 });
      await page.waitForTimeout(1000);
      expect(await history()).toEqual([true]);
    });
  });
}

test("20c: una imagen antigua que llega tarde fuera de la vista no cancela el plazo de la vista actual", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const pending: Route[] = [];
  await intercept(page, (route) => void pending.push(route));
  let asked = 0;
  page.on("request", (r) => void (TILE.test(r.url()) && (asked = Date.now())));
  await open(page);
  await expect(nav(page)).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  const first = [...pending];
  await drag(page, 190);
  await drag(page, 190);
  await expect.poll(() => pending.length).toBeGreaterThan(first.length);
  await page.waitForTimeout(500);
  const outside = await map(page).evaluate((view) => {
    const v = view.getBoundingClientRect();
    return [...view.querySelectorAll<HTMLImageElement>("img.leaflet-tile")]
      .filter((image) => image.getBoundingClientRect().left >= v.right)
      .map((image) => image.src);
  });
  const old = first.find((route) => outside.includes(route.request().url()));
  expect(old, "queda una imagen inicial fuera de la vista").toBeDefined();
  await tilesOk(old!, 0);
  await expect(page.locator("img.leaflet-tile-loaded")).toHaveCount(1);
  await page.waitForTimeout(Math.max(0, 9000 - (Date.now() - asked)));
  await expect(page.getByText(T.tiles)).toHaveCount(0);
  await expect(tilesAlert(page)).toBeVisible({ timeout: 3000 });
});

// Imágenes que se ven: identifican la vista.
const shownTiles = (page: Page) =>
  map(page).evaluate((view) => {
    const v = view.getBoundingClientRect();
    return [...view.querySelectorAll<HTMLImageElement>("img.leaflet-tile")]
      .filter((image) => {
        const r = image.getBoundingClientRect();
        return r.right > v.left && r.left < v.right && r.bottom > v.top && r.top < v.bottom;
      })
      .map((image) => image.src)
      .sort();
  });

// Abre el mapa sin que responda ninguna imagen. Los tiempos se cuentan desde la primera petición.
async function openSilent(page: Page) {
  await place("Ficha Sin Imágenes", A);
  await page.setViewportSize({ width: 390, height: 740 });
  await intercept(page, tilesHang);
  const calls = requests(page);
  let start = 0;
  let last = 0; // momento de la última imagen pedida
  page.on("request", (r) => {
    if (!TILE.test(r.url())) return;
    last = Date.now();
    start ||= last;
  });
  await open(page);
  await expect(nav(page)).toBeVisible();
  await expect.poll(() => start).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const history = await watchTilesAlert(page);
  const elapsed = () => Date.now() - start;
  const at = (ms: number) => page.waitForTimeout(Math.max(0, ms - elapsed()));
  return { calls, history, elapsed, at, lastAsked: () => last - start };
}

// Un solo gesto que sale de la vista y regresa antes de soltar. Termina a 4 px del punto de partida: Leaflet ignora un
// movimiento que vuelve exactamente a él.
async function goAndBack(page: Page, dx: number) {
  const view = await box(map(page));
  const [x, y] = [view.x + view.width / 2, view.y + view.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.waitForTimeout(250);
  await page.mouse.move(x + 4, y, { steps: 8 });
  await page.waitForTimeout(250); // sin inercia
  await page.mouse.up();
}

// Salidas a una zona nueva que terminan en la misma vista de partida.
const shortTrip = async (page: Page) => {
  await drag(page, -12);
  await drag(page, 12);
};
const longTrip = async (page: Page) => {
  for (const dx of [190, 190, -190, -190]) await drag(page, dx);
};
const stripTrip = async (page: Page) => {
  const move = await peek(page, -1, 20);
  await drag(page, 0, move);
  await drag(page, 0, -move);
};

for (const [device, options] of [["escritorio", {}], ["teléfono", PHONE]] as const) {
  test.describe(`20c: el plazo es el de las imágenes que se ven (${device})`, () => {
    test.use(options);

    const trips = [
      ["12 px y de regreso", shortTrip],
      ["dos arrastres de 190 px y otros dos de regreso", longTrip],
      ["una franja de 20 px por abajo y de regreso", stripTrip],
      // En un teléfono las imágenes se piden al soltar: un gesto que vuelve antes no pide ninguna.
      ...(device === "escritorio" ? ([["un solo gesto de ida y vuelta", (page: Page) => goAndBack(page, 190)]] as const) : []),
    ] as const;

    for (const [label, trip] of trips) {
      test(`20c: pedir imágenes que salen de la vista no aplaza el aviso: ${label}`, async ({ page }) => {
        const { calls, history, elapsed, at } = await openSilent(page);
        const [view, asked] = [await shownTiles(page), calls.tiles().length];
        await at(6000);
        await trip(page);
        expect(calls.tiles().length, "la salida pide imágenes nuevas").toBeGreaterThan(asked);
        expect(await shownTiles(page), "de regreso en la misma vista").toEqual(view);
        await at(9000);
        expect(await history()).toEqual([]);
        await expect(tilesAlert(page)).toBeVisible({ timeout: Math.max(1, 12_000 - elapsed()) });
        expect(elapsed()).toBeGreaterThanOrEqual(9500);
        await page.waitForTimeout(1000);
        expect(await history()).toEqual([true]);
      });
    }

    test("20c: salidas sucesivas a zonas nuevas, cada una de regreso, no aplazan el aviso", async ({ page }) => {
      const { calls, history, elapsed, at } = await openSilent(page);
      const view = await shownTiles(page);
      for (const [when, trip] of [[2500, shortTrip], [4500, longTrip], [7500, stripTrip]] as const) {
        await at(when);
        const asked = calls.tiles().length;
        await trip(page);
        expect(calls.tiles().length, "cada salida pide imágenes nuevas").toBeGreaterThan(asked);
      }
      expect(await shownTiles(page), "de regreso en la misma vista").toEqual(view);
      await expect(tilesAlert(page)).toBeVisible({ timeout: Math.max(1, 12_000 - elapsed()) });
      expect(elapsed()).toBeGreaterThanOrEqual(9500);
      expect(await history()).toEqual([true]);
    });

    test("20c: al avanzar por zonas nuevas, el plazo corre desde que la vista pide las suyas", async ({ page }) => {
      const { history, elapsed, at, lastAsked } = await openSilent(page);
      for (const when of [4000, 8000]) {
        await at(when);
        await drag(page, 190);
      }
      await page.waitForTimeout(500);
      expect(lastAsked(), "el último arrastre pide imágenes").toBeGreaterThanOrEqual(8000);
      await at(lastAsked() + 9000);
      expect(await history()).toEqual([]);
      await expect(tilesAlert(page)).toBeVisible({ timeout: Math.max(1, lastAsked() + 12_000 - elapsed()) });
      expect(elapsed() - lastAsked()).toBeGreaterThanOrEqual(9500);
      expect(await history()).toEqual([true]);
    });
  });
}

for (const [label, userId, account, tab, expected] of [
  ["prestador", PEOPLE.provider, `Persona Prueba ${PEOPLE.provider}`, "Fichas", "Ficha Del Prestador"],
  ["administrador", PEOPLE.admin, "Administrador Ficticio Mapa", "Catálogos", "Categoria Ficticia Mapa"],
] as const) {
  test(`21: con OpenStreetMap bloqueado, el ${label} sigue usando las demás pantallas`, async ({ page }) => {
    await place("Ficha Del Prestador", A, { kind: "establishment" });
    await intercept(page, tilesAbort);
    await open(page, userId);
    await expect(tilesAlert(page)).toBeVisible();
    await nav(page).getByRole("link", { name: "Inicio", exact: true }).click();
    await expect(page.getByTestId(userId === PEOPLE.provider ? "role-provider" : "role-admin")).toBeVisible();
    await expect(page.getByText(T.tiles)).toHaveCount(0);
    await nav(page).getByRole("link", { name: "Cuenta", exact: true }).click();
    await expect(page.getByTestId("account-name")).toHaveText(account);
    await expect(page.getByText(T.tiles)).toHaveCount(0);
    await nav(page).getByRole("link", { name: tab, exact: true }).click();
    await expect(page.getByText(expected, { exact: true })).toBeVisible();
    await expect(page.getByText(T.tiles)).toHaveCount(0);
  });
}

const markersRoute = (url: URL) => url.pathname === MARKERS;
const serverError = (route: Route) =>
  route.fulfill({ status: 500, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Error", status: 500, code: "internal_error" }) });

for (const [label, fail] of [["responde 500", serverError], ["sufre un corte de red", (route: Route) => route.abort()]] as const) {
  test(`23: si la consulta de los lugares ${label}, mensaje y "Reintentar" sin mapa`, async ({ page }) => {
    await place("Ficha Recuperada", A);
    await intercept(page);
    const calls = requests(page);
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    let broken = true;
    await page.route(markersRoute, async (route) => {
      await gate;
      await (broken ? fail(route) : route.continue());
    });
    await open(page);
    await expect(screen(page).getByText(T.loading)).toBeVisible();
    release();
    const alert = page.getByRole("alert").filter({ hasText: T.loadError });
    await expect(alert).toHaveText(T.loadError);
    await expect(button(page, T.retry)).toBeVisible();
    await expect(page.locator(".leaflet-container")).toHaveCount(0);
    const asked = calls.api(MARKERS).length;
    await button(page, T.retry).click();
    await expect.poll(() => calls.api(MARKERS).length).toBe(asked + 1);
    await expect(alert).toHaveText(T.loadError);
    await expect(button(page, T.retry)).toBeVisible();
    await expect(page.locator(".leaflet-container")).toHaveCount(0);
    expect(calls.osm()).toEqual([]);
    broken = false;
    await button(page, T.retry).click();
    await ready(page, 1);
    await expect(page.getByText(T.loadError)).toHaveCount(0);
    await expect(button(page, T.retry)).toHaveCount(0);
  });
}

for (const [label, fail] of [["responde 500", serverError], ["se corta", (route: Route) => route.abort()]] as const) {
  test(`23: si solo la consulta de la cuenta ${label}, se ve el mapa sin barra inferior`, async ({ page }) => {
    await place("Ficha Sin Barra", A);
    await intercept(page);
    await page.route((url) => url.pathname === "/api/v1/me", fail);
    await open(page);
    await ready(page, 1);
    await page.waitForLoadState("networkidle");
    await expect(nav(page)).toHaveCount(0);
    await expect(page.getByText(T.loadError)).toHaveCount(0);
  });
}

// ---- Paso 8 y acceso (criterios 25 y 27) ----------------------------------------------------------------------

test("25: sin filtros, buscador, catálogo ni fotos", async ({ page }) => {
  const second = await addMunicipality(owner, "Municipio Ficticio Segundo");
  const names = ["Ficha Con Foto", "Ficha De Otro Municipio"];
  const { versionId } = await place(names[0], A);
  await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, 'listings/prueba/mapa.jpg', 'image/jpeg', 125, 1)", [versionId]);
  await place(names[1], { latitude: 5.1, longitude: -75.6 }, { municipalityId: second, kind: "establishment" });
  await intercept(page);
  const calls = requests(page);
  await open(page);
  await ready(page, 2);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("input, select, textarea, [role='search'], [role='combobox'], [role='checkbox']")).toHaveCount(0);
  for (const name of names) await expect(page.getByText(name)).toHaveCount(0);
  const other = await page.locator("img").evaluateAll((images) =>
    images
      .filter((i) => !i.classList.contains("leaflet-tile") && !i.classList.contains("leaflet-marker-icon") && !i.getAttribute("src")?.endsWith("/logo.svg"))
      .map((i) => i.outerHTML),
  );
  expect(other).toEqual([]);
  const paths = calls.all.map((r) => new URL(r.url()).pathname);
  expect(paths.filter((p) => /\/api\/v1\/(municipalities|categories)|photos|test-storage|listings/.test(p))).toEqual([]);
});

async function noMap(page: Page, calls: ReturnType<typeof requests>) {
  await page.waitForLoadState("networkidle");
  await expect(markers(page)).toHaveCount(0);
  await expect(page.locator(".leaflet-container")).toHaveCount(0);
  expect(calls.osm()).toEqual([]);
}

const unauthorized = (route: Route) =>
  route.fulfill({ status: 401, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Sesión", status: 401, code: "unauthenticated" }) });

for (const [label, initData, mock] of [
  ["sin initData", () => "", undefined],
  ["con initData alterado", () => signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.admin }), undefined],
  ["con initData vencido", () => signInitData({ userId: PEOPLE.visitor, authDate: Math.floor(Date.now() / 1000) - 3 * 86400 }), undefined],
  ["si la consulta responde 401", () => signInitData({ userId: PEOPLE.visitor }), unauthorized],
] as const) {
  test(`27: ${label} se ve la sesión vencida y ningún mapa`, async ({ page }) => {
    await place("Ficha Protegida", A);
    await intercept(page);
    const calls = requests(page);
    if (mock) await page.route(markersRoute, mock);
    await open(page, null, { initData: initData() });
    await expect(screen(page).getByText(T.sessionExpired, { exact: true })).toBeVisible();
    await noMap(page, calls);
    await expect(page).toHaveURL(/\/mapa$/);
    if (label === "sin initData") expect(calls.api(MARKERS)).toEqual([]);
  });
}

for (const [label, userId] of [["sin cuenta", PEOPLE.noAccount], ["con un aviso anterior", PEOPLE.oldNotice]] as const) {
  test(`27: ${label} termina en el inicio con el aviso`, async ({ page }) => {
    await place("Ficha Protegida", A);
    await intercept(page);
    const calls = requests(page);
    await open(page, userId);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("notice-body")).toBeVisible();
    await noMap(page, calls);
  });
}

test("27: si la consulta responde 403 consent_required termina en el inicio con el aviso", async ({ page }) => {
  await place("Ficha Protegida", A);
  await intercept(page);
  const calls = requests(page);
  await page.route(markersRoute, (route) =>
    route.fulfill({ status: 403, contentType: "application/problem+json", body: JSON.stringify({ type: "about:blank", title: "Aviso", status: 403, code: "consent_required" }) }),
  );
  await page.route((url) => url.pathname === "/api/v1/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, roles: [], consent: { ...me.consent, required: true, acceptedVersion: null } } });
  });
  await open(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("notice-body")).toBeVisible();
  await noMap(page, calls);
});

// ---- Transversales (criterios 28 a 31) ------------------------------------------------------------------------

const focused = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    return e ? (e.getAttribute("aria-label") ?? e.getAttribute("alt") ?? e.textContent ?? "").trim() : "";
  });
async function tabTo(page: Page, name: string, backwards = false) {
  for (let i = 0; i < 30; i++) {
    if ((await focused(page)) === name) return;
    await page.keyboard.press(backwards ? "Shift+Tab" : "Tab");
  }
  throw new Error(`No se llegó con el teclado a ${name}`);
}
// Nombres accesibles dentro del mapa: los del árbol de accesibilidad y los atributos que los nombran.
async function mapNames(page: Page) {
  const tree = await map(page).ariaSnapshot();
  const quoted = [...tree.matchAll(/(?:region|button|link|img|list|listitem|group|dialog|application) "((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
  const attributes = await map(page).evaluate((root) =>
    [root, ...root.querySelectorAll("*")].flatMap((e) => ["aria-label", "alt", "title"].flatMap((a) => (e.getAttribute(a) ? [e.getAttribute(a)!] : []))),
  );
  return [...new Set([...quoted, ...attributes])].sort();
}

test("28: el mapa se usa con el teclado y sus nombres están en español", async ({ page }) => {
  const name = "Ficha Con Teclado";
  await place(name, A);
  await intercept(page);
  await open(page);
  await ready(page, 1);
  const base = [T.label, T.zoomIn, T.zoomOut, name, T.attribution];
  expect(await mapNames(page)).toEqual([...base].sort());
  await tabTo(page, name);
  await page.keyboard.press("Enter");
  await expect(popup(page)).toBeVisible();
  expect(await mapNames(page)).toEqual([...base, T.close, T.location].sort());
  for (const english of ["Zoom in", "Zoom out", "Close popup", "Marker"]) {
    await expect(page.getByRole("button", { name: english, exact: true })).toHaveCount(0);
  }
  await tabTo(page, T.location);
  await expect(location(page)).toBeFocused();
  await tabTo(page, T.close);
  await expect(button(popup(page), T.close)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(popup(page)).toHaveCount(0);
  await expect(button(page, T.zoomIn)).toHaveCount(1);
  await expect(button(page, T.zoomOut)).toHaveCount(1);
});

const longName = (i: number) => `${"N".repeat(99)}${i}`;

async function uncovered(page: Page, locator: Locator) {
  return locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    return [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]].every(([x, y]) => element.contains(document.elementFromPoint(x, y)));
  });
}

async function expectLayout(page: Page, tabs: string[]) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(nav(page).getByRole("link")).toHaveText(tabs);
  for (const link of await nav(page).getByRole("link").all()) await link.click({ trial: true });
  await page.getByTestId("brand-home").click({ trial: true });
  for (const name of [T.zoomIn, T.zoomOut]) await button(page, name).click({ trial: true });
  const [header, bar, credit] = [await box(page.locator("header.brand")), await box(nav(page)), await box(attribution(page))];
  expect(credit.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(credit.y + credit.height).toBeLessThanOrEqual(bar.y + 0.5);
  expect(credit.x).toBeGreaterThanOrEqual(0);
  expect(credit.x + credit.width).toBeLessThanOrEqual(320.5);
  expect(await uncovered(page, attribution(page))).toBe(true);
  expect(await uncovered(page, page.locator("header.brand"))).toBe(true);
}

async function popupFits(page: Page) {
  await expect
    .poll(async () => {
      const [window, header, bar] = [await box(popup(page)), await box(page.locator("header.brand")), await box(nav(page))];
      return window.x >= 0 && window.x + window.width <= 320.5 && window.y >= header.y + header.height - 0.5 && window.y + window.height <= bar.y + 0.5;
    })
    .toBe(true);
}

for (const [label, userId, tabs] of [["visitante", PEOPLE.visitor, NAV.visitor], ["prestador", PEOPLE.provider, NAV.provider], ["administrador", PEOPLE.admin, NAV.admin]] as const) {
  test.describe(`29: a 320 x 568 como ${label}`, () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test("con un nombre largo y la ventana abierta", async ({ page }) => {
      const municipality = await addMunicipality(owner, "M".repeat(100));
      await place(longName(1), A, { municipalityId: municipality });
      await intercept(page);
      await open(page, userId);
      await ready(page, 1);
      await expectLayout(page, [...tabs]);
      await markers(page).click();
      await popupFits(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(await popup(page).locator(".leaflet-popup-content").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      await location(page).click({ trial: true });
      await button(popup(page), T.close).click({ trial: true });
    });

    test("sin lugares y con el aviso de las imágenes", async ({ page }) => {
      await intercept(page, tilesAbort);
      await open(page, userId);
      await expect(page.getByText(T.empty)).toBeVisible();
      await expect(tilesAlert(page)).toBeVisible();
      await expectLayout(page, [...tabs]);
    });

    test("con seis fichas en el mismo punto", async ({ page }) => {
      for (let i = 1; i <= 6; i++) await place(longName(i), A);
      await intercept(page, tilesAbort);
      await open(page, userId);
      await expect(markers(page)).toHaveCount(6);
      await expect(tilesAlert(page)).toBeVisible();
      await expectLayout(page, [...tabs]);
      await markers(page).last().click();
      await popupFits(page);
      const entries = popup(page).getByRole("listitem");
      await expect(entries).toHaveCount(6);
      for (let i = 0; i < 6; i++) {
        await entries.nth(i).getByRole("link", { name: T.location, exact: true }).click({ trial: true });
        await popupFits(page);
      }
      await button(popup(page), T.close).click({ trial: true });
    });
  });
}

const PALETTE = new Set(["101,146,135", "63,107,95", "136,189,164", "177,211,185", "230,242,221", "193,255,114", "31,58,51", "255,255,255"]);
const ACCENT = "193,255,114";
const PRIMARY = "101,146,135";

// Colores de texto, fondo, borde, sombra y contorno de foco fuera de la paleta (con alfa 0 o 1). Las imágenes del mapa no cuentan.
async function offPalette(page: Page): Promise<string[]> {
  const values = await page.locator("body, body *").evaluateAll((elements) => {
    const out: { tag: string; prop: string; value: string }[] = [];
    for (const el of elements) {
      if (el.matches("img.leaflet-tile, script, next-route-announcer")) continue;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || (rect.width === 0 && rect.height === 0)) continue;
      const tag = `${el.tagName.toLowerCase()}.${el.getAttribute("class") ?? ""}`;
      const props: string[] = ["color", "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "box-shadow", "text-shadow"];
      if (style.outlineStyle !== "none") props.push("outline-color");
      for (const prop of props) out.push({ tag, prop, value: style.getPropertyValue(prop) });
    }
    return out;
  });
  const bad: string[] = [];
  for (const { tag, prop, value } of values) {
    if (value === "none" || value === "") continue;
    const colors = [...value.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g)];
    const unknown = /\b(color|hsl|hwb|lab|lch|oklab|oklch)\(|url\(|gradient/.test(value) || (colors.length === 0 && prop !== "background-image");
    if (unknown) bad.push(`${tag} ${prop} ${value}`);
    for (const m of colors) {
      const rgb = `${m[1]},${m[2]},${m[3]}`;
      const alpha = m[4] === undefined ? 1 : Number(m[4]);
      if (alpha === 0) continue;
      if (alpha !== 1 || !PALETTE.has(rgb)) bad.push(`${tag} ${prop} ${value}`);
      else if ((prop === "color" && rgb === ACCENT) || (prop === "background-color" && rgb === PRIMARY)) bad.push(`${tag} ${prop} ${value}`);
    }
  }
  return [...new Set(bad)];
}

// Normal, con foco (teclado) y al pasar el puntero, en cada elemento interactivo de la pantalla.
async function expectColors(page: Page) {
  expect(await offPalette(page), "estado normal").toEqual([]);
  const interactive = page.locator("a:visible, button:visible, [tabindex='0']:visible");
  const count = await interactive.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await interactive.nth(i).hover({ force: true });
    expect(await offPalette(page), `puntero en el elemento ${i}`).toEqual([]);
  }
  await page.mouse.move(0, 0);
  const seen = new Set<string>();
  for (let i = 0; i < count + 3; i++) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      const style = getComputedStyle(e);
      return { id: e.outerHTML.slice(0, 200), body: e === document.body, visible: e.matches(":focus-visible"), outline: style.outlineStyle };
    });
    if (state.body || e2eIgnored(state.id)) continue;
    seen.add(state.id);
    // El foco se ve con un contorno propio, no con el predeterminado del navegador.
    if (state.visible) expect(state.outline, state.id).toBe("solid");
    expect(await offPalette(page), `foco en ${state.id}`).toEqual([]);
  }
  expect(seen.size).toBeGreaterThan(0);
}
const e2eIgnored = (html: string) => html.startsWith("<next") || html.startsWith("<nextjs");

test("30: colores con marcadores, ventana cerrada y abierta y Acercar deshabilitado", async ({ page }) => {
  await place("Ficha De Colores", A);
  await intercept(page);
  await open(page, PEOPLE.provider);
  await ready(page, 1);
  await expect(nav(page)).toBeVisible();
  await expectColors(page);
  await markers(page).click();
  await expect(popup(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expectColors(page);
  await button(popup(page), T.close).click();
  await expect(popup(page)).toHaveCount(0);
  await zoomToLimit(page, T.zoomIn);
  await button(page, T.zoomIn).hover({ force: true });
  expect(await offPalette(page), "Acercar deshabilitado").toEqual([]);
  await button(page, T.zoomIn).focus();
  expect(await offPalette(page), "Acercar deshabilitado con foco").toEqual([]);
});

test("30: colores sin lugares y con el aviso de las imágenes", async ({ page }) => {
  await intercept(page, tilesAbort);
  await open(page);
  await expect(page.getByText(T.empty)).toBeVisible();
  await expect(tilesAlert(page)).toBeVisible();
  await expect(nav(page)).toBeVisible();
  await expectColors(page);
});

test("30: colores con el fallo de los lugares y Reintentar", async ({ page }) => {
  await intercept(page);
  await page.route(markersRoute, serverError);
  await open(page);
  await expect(button(page, T.retry)).toBeVisible();
  await expect(nav(page)).toBeVisible();
  await expectColors(page);
});

test("30: el ícono del marcador usa solo colores de la paleta", () => {
  const svg = readFileSync(resolve(process.cwd(), "public/map-marker.svg"), "utf8");
  const allowed = ["#659287", "#3F6B5F", "#88BDA4", "#B1D3B9", "#E6F2DD", "#C1FF72", "#1F3A33", "#FFFFFF", "#FFF"];
  const paints = [...svg.matchAll(/(?:fill|stroke|stop-color|color)\s*[=:]\s*"?([^";\s>]+)/g)].map((m) => m[1].toUpperCase());
  expect(paints.length).toBeGreaterThan(0);
  for (const paint of paints) expect([...allowed, "NONE"], paint).toContain(paint);
  expect(svg).not.toMatch(/opacity|rgb|hsl|gradient|<style|<image|href=/i);
});

test("31: el mapa desactiva el gesto vertical de Telegram y lo restaura al salir", async ({ page }) => {
  await place("Ficha Del Gesto", A);
  await intercept(page);
  await open(page, PEOPLE.visitor, { swipes: true });
  await ready(page, 1);
  expect((await swipes(page)).at(-1)).toBe("disable");
  await nav(page).getByRole("link", { name: "Cuenta", exact: true }).click();
  await expect(page.getByTestId("account-title")).toBeVisible();
  await expect.poll(async () => (await swipes(page)).at(-1)).toBe("enable");
  await nav(page).getByRole("link", { name: "Mapa", exact: true }).click();
  await ready(page, 1);
  expect((await swipes(page)).at(-1)).toBe("disable");
});

test("31: sin esas funciones el mapa funciona sin errores", async ({ page }) => {
  await place("Ficha Del Gesto", A);
  await intercept(page);
  const errors = pageErrors(page);
  await open(page);
  await ready(page, 1);
  await nav(page).getByRole("link", { name: "Cuenta", exact: true }).click();
  await expect(page.getByTestId("account-title")).toBeVisible();
  expect(errors).toEqual([]);
});

test("31: salir del mapa en plena animación de acercar no lanza errores", async ({ page }) => {
  await place("Ficha Del Gesto", A);
  await intercept(page);
  const errors = pageErrors(page);
  await open(page);
  await ready(page, 1);
  await expect(nav(page)).toBeVisible();
  // Los dos clics van seguidos, dentro de los 250 ms que dura la animación.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>(".leaflet-control-zoom-in")!.click();
    document.querySelector<HTMLElement>("[data-testid='nav-cuenta']")!.click();
  });
  await expect(page.getByTestId("account-title")).toBeVisible();
  await page.waitForTimeout(600);
  expect(errors).toEqual([]);
});

test("F048: pide ubicación al pulsar, ordena todos los lugares localmente y mantiene el mapa", async ({ page, context }) => {
  const point = { latitude: 5.068912374, longitude: -75.517412374 };
  await context.setGeolocation(point);
  await place("Lugar lejano", { latitude: -34.6, longitude: 151.2 });
  await place("Lugar más cercano", A);
  await place("Lugar intermedio", { latitude: 6.25, longitude: -75.56 });
  await place("Lugar sin coordenadas", null);
  await intercept(page);
  const traffic = requests(page);
  await page.addInitScript(() => {
    const getPosition = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
    navigator.geolocation.getCurrentPosition = (...args) => {
      const root = document.documentElement;
      root.dataset.locationCalls = String(Number(root.dataset.locationCalls ?? 0) + 1);
      getPosition(...args);
    };
  });
  await open(page);
  await expect(markers(page)).toHaveCount(3);
  await expect(loadedTiles(page).first()).toBeVisible();
  const marker = markers(page).first();
  const position = await anchor(marker);
  await expect(page.locator("html")).not.toHaveAttribute("data-location-calls");

  const nearby = button(page, "Cerca de mí");
  const dialog = page.getByRole("dialog", { name: "Cerca de mí" });
  await nearby.click();
  await expect(dialog.getByRole("alert")).toContainText("No diste permiso");
  await button(dialog, "Cerrar").click();
  await expect(map(page)).toBeVisible();

  await context.grantPermissions(["geolocation"]);
  await nearby.click();
  await expect(dialog.getByRole("listitem")).toHaveText([
    /Lugar más cercano · /,
    /Lugar intermedio · /,
    /Lugar lejano · /,
  ]);
  await expect(page.locator("html")).toHaveAttribute("data-location-calls", "2");
  await context.clearPermissions();
  await expect(dialog.getByRole("alert")).toContainText("No diste permiso");
  await expect(dialog.getByRole("listitem")).toHaveCount(0);
  await button(dialog, "Cerrar").click();
  expect(await anchor(marker)).toEqual(position);
  for (const request of traffic.all) {
    const payload = JSON.stringify([request.url(), request.headers(), request.postData()]);
    expect(payload).not.toContain(String(point.latitude));
    expect(payload).not.toContain(String(point.longitude));
  }
});

test("F048: el aviso anterior impide usar Cerca de mí", async ({ page }) => {
  await intercept(page);
  await open(page, PEOPLE.oldNotice);
  await expect(page).toHaveURL("/");
  await expect(button(page, "Cerca de mí")).toHaveCount(0);
});

test.describe("marcadores superpuestos al tacto", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  test("dos fichas casi coincidentes se pueden elegir incluso con el zoom máximo", async ({ page }) => {
    await place("Ábside Cercano", A);
    await place("Mirador Cercano", { ...A, longitude: A.longitude + 0.000008 });
    await place("Lugar Separado", { ...A, latitude: A.latitude + 0.00015 });
    await intercept(page);
    await open(page, PEOPLE.visitor, { openLink: true });
    await ready(page, 3);
    await zoomToLimit(page, T.zoomIn);
    const point = await anchor(page.getByAltText("Ábside Cercano"));
    await page.touchscreen.tap(point.x, point.y - 20);
    const entries = popup(page).getByRole("listitem");
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText("Ábside Cercano");
    await expect(entries.nth(1)).toContainText("Mirador Cercano");
    await expect(entries.nth(0)).toContainText(MUNICIPALITY_NAME);
    await expect(entries.nth(1)).toContainText(MUNICIPALITY_NAME);
    for (const [index, entry] of (await entries.all()).entries()) {
      // Chromium agrupa pulsaciones táctiles próximas en un doble toque si no se separan.
      await page.waitForTimeout(350);
      await entry.getByRole("link", { name: T.location }).tap();
      await expect.poll(() => links(page)).toEqual(Array.from({ length: index + 1 }, () => MAPS_URL));
    }
    await popupFits(page);
  });

  test("al acercar el mapa, las fichas que dejan de solaparse vuelven a abrirse por separado", async ({ page }) => {
    await place("Ábside Cercano", A);
    await place("Mirador Cercano", { ...A, longitude: A.longitude + 0.001 });
    await intercept(page);
    await open(page);
    await ready(page, 2);
    const first = page.getByAltText("Ábside Cercano");
    const point = await anchor(first);
    await page.touchscreen.tap(point.x, point.y - 20);
    await expect(popup(page).getByRole("listitem")).toHaveCount(2);
    await button(popup(page), T.close).tap();
    await expect(popup(page)).toHaveCount(0);
    await button(page, T.zoomIn).click();
    await expect.poll(async () => {
      const [left, right] = await Promise.all([box(first), box(page.getByAltText("Mirador Cercano"))]);
      return right.x - left.x;
    }).toBeGreaterThan(32);
    await first.press("Enter");
    await expect(popup(page).getByRole("listitem")).toHaveCount(1);
    await expect(popup(page)).toContainText("Ábside Cercano");
  });
});

// ---- Enlace a la bitácora en el inicio (criterio 5; D-275) ----------------------------------------------------

// D-290: prestador y administrador tampoco la tienen en la barra inferior.
for (const [label, userId, view, count] of [
  ["sin registro", PEOPLE.visitor, "register-hint", 1],
  ["con registro pendiente", PEOPLE.pending, "registration-pending", 1],
  ["con rol revocado", PEOPLE.revokedProvider, "role-revoked", 1],
  ["de prestador", PEOPLE.provider, "role-provider", 0],
  ["de administrador", PEOPLE.admin, "role-admin", 0],
] as const) {
  test(`5: el inicio ${label} y su barra inferior tienen ${count} enlace a "Mi bitácora"`, async ({ page }) => {
    await intercept(page);
    await open(page, userId, { path: "/" });
    await expect(page.getByTestId(view)).toBeVisible();
    const tab = nav(page).getByRole("link", { name: "Mi bitácora", exact: true });
    if (count === 1) await expect(tab).toHaveAttribute("href", "/bitacora");
    else await expect(tab).toHaveCount(0);
    const home = page.getByTestId("miniapp-home");
    await expect(home.locator("a[href='/bitacora']")).toHaveCount(count);
    await expect(home.getByRole("link", { name: "Mi bitácora", exact: true })).toHaveCount(count);
  });
}

// ---- Grupo de marcadores superpuestos (criterios 10a a 10e; D-269, D-274) -------------------------------------

// A zoom 19 en la latitud de A: 1 px son 0,00000268 grados de longitud; las distancias en px son aproximadas.
const east = (degrees: number): Point => ({ ...A, longitude: A.longitude + degrees });
const north = (degrees: number): Point => ({ ...A, latitude: A.latitude + degrees });

const entries = (page: Page) => popup(page).getByRole("listitem");
const entryNames = (page: Page) => entries(page).locator("strong");
const marker = (page: Page, name: string) => page.getByAltText(name, { exact: true });

// Ficha publicada con su propio enlace de Google Maps.
async function placeWithUrl(name: string, coordinates: Point, mapsUrl: string, municipalityId?: string) {
  const { versionId } = await place(name, coordinates, { municipalityId });
  await owner.query("update app.listing_versions set maps_url = $2 where id = $1", [versionId, mapsUrl]);
}

// Punto del marcador cuando el mapa está quieto (la ventana lo desplaza y el zoom lo anima).
async function restingAnchor(locator: Locator) {
  let previous = await anchor(locator);
  await expect
    .poll(async () => {
      await locator.page().waitForTimeout(150);
      const current = await anchor(locator);
      const moved = Math.abs(current.x - previous.x) + Math.abs(current.y - previous.y);
      previous = current;
      return moved;
    })
    .toBe(0);
  return previous;
}

// Distancia en pantalla entre los puntos de dos marcadores.
async function apart(page: Page, first: string, second: string) {
  const [a, b] = [await restingAnchor(marker(page, first)), await restingAnchor(marker(page, second))];
  return { x: Math.abs(a.x - b.x), y: Math.abs(a.y - b.y) };
}
const about = (actual: number, expected: number) => expect(Math.abs(actual - expected), `${actual} px, se esperaban cerca de ${expected}`).toBeLessThanOrEqual(1.5);

// Toca el cuerpo del ícono, a `dx` px de su centro. Con `unique`, ese punto debe ser del marcador y de ningún otro encima.
async function tapMarker(page: Page, name: string, { dx = 0, unique = false } = {}) {
  const point = await restingAnchor(marker(page, name));
  const [x, y] = [point.x + dx, point.y - 20];
  if (unique) expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute("alt"), [x, y])).toBe(name);
  // Chromium agrupa pulsaciones táctiles próximas en un doble toque si no se separan.
  await page.waitForTimeout(350);
  await page.touchscreen.tap(x, y);
}

// Arrastra el mapa hasta dejar el marcador en su centro: la ventana lo desplaza y al acercar puede quedar fuera de la vista o bajo
// la atribución.
async function centreOn(page: Page, name: string) {
  const [view, point] = [await box(map(page)), await restingAnchor(marker(page, name))];
  await drag(page, view.x + view.width / 2 - point.x, view.y + view.height / 2 + 20 - point.y);
  await restingAnchor(marker(page, name));
}

async function closePopup(page: Page) {
  await page.waitForTimeout(350);
  await button(popup(page), T.close).tap();
  await expect(popup(page)).toHaveCount(0);
}

// Hay una sola ventana y lista exactamente estas fichas, en este orden.
async function expectGroup(page: Page, names: string[]) {
  await expect(popup(page)).toHaveCount(1);
  await expect(entryNames(page)).toHaveText(names);
}

async function openAtLimit(page: Page, count: number, userId: number = PEOPLE.visitor) {
  await intercept(page);
  await open(page, userId, { openLink: true });
  await ready(page, count);
  await zoomToLimit(page, T.zoomIn);
  await expect(markers(page)).toHaveCount(count);
}

test.describe("grupo de marcadores superpuestos", () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });

  test("10a: la ventana del punto superpuesto lista solo las dos casi coincidentes, cada una con sus datos y su enlace", async ({ page }) => {
    const second = await addMunicipality(owner, "Municipio Ficticio Segundo");
    const third = await addMunicipality(owner, "Municipio Ficticio Tercero");
    const [first, last, separate] = ["Ábside Casi Coincidente", "Zaguán Casi Coincidente", "Lugar Separado"];
    const url = { first: "https://maps.app.goo.gl/FicticioAbside", last: "https://maps.app.goo.gl/FicticioZaguan", separate: "https://maps.app.goo.gl/FicticioSeparado" };
    // Sembradas en un orden distinto al de la API.
    await placeWithUrl(last, A, url.last, second);
    await placeWithUrl(separate, north(0.00015), url.separate, third);
    await placeWithUrl(first, east(0.000008), url.first);
    await openAtLimit(page, 3);
    about((await apart(page, first, last)).x, 3);
    about((await apart(page, separate, last)).y, 56);

    await tapMarker(page, last);
    await expectGroup(page, [first, last]);
    await expect(entries(page)).toHaveCount(2);
    const expected = [[first, MUNICIPALITY_NAME, url.first], [last, "Municipio Ficticio Segundo", url.last]];
    for (const [index, [name, municipality, mapsUrl]] of expected.entries()) {
      const entry = entries(page).nth(index);
      await expect(entry.locator("strong")).toHaveText(name);
      await expect(entry.locator("span")).toHaveText(municipality);
      await expect(entry.getByRole("link")).toHaveText([T.location]);
      await expect(entry.getByRole("link")).toHaveAttribute("href", mapsUrl);
    }
    // Nada más que lo permitido en el criterio 15.
    await expect(popup(page).getByRole("link")).toHaveCount(2);
    await expect(popup(page).getByRole("button")).toHaveCount(1);
    await expect(popup(page).locator("img, input, select, textarea, button")).toHaveCount(0);
    const text = (await popup(page).innerText()).replace("×", "").replace(/\s+/g, " ").trim();
    expect(text).toBe(expected.map(([name, municipality]) => `${name} ${municipality} ${T.location}`).join(" "));

    for (const index of [0, 1]) {
      await page.waitForTimeout(350);
      await entries(page).nth(index).getByRole("link").tap();
      await expect.poll(() => links(page)).toEqual(expected.slice(0, index + 1).map(([, , mapsUrl]) => mapsUrl));
    }
    await page.waitForTimeout(350);
    expect(await links(page)).toEqual([url.first, url.last]);
    await closePopup(page);

    await tapMarker(page, separate, { unique: true });
    await expectGroup(page, [separate]);
    await expect(location(page)).toHaveAttribute("href", url.separate);
  });

  test("10b (a): en una cadena de tres, abrir cualquiera lista las mismas tres", async ({ page }) => {
    // El orden de la API (por nombre) no es el de izquierda a derecha ni el de siembra.
    const [left, middle, right] = ["Beta Izquierda", "Gamma Centro", "Alfa Derecha"];
    await place(middle, east(0.000054));
    await place(left, A);
    await place(right, east(0.000108));
    await openAtLimit(page, 3);
    about((await apart(page, left, middle)).x, 20);
    about((await apart(page, middle, right)).x, 20);
    expect((await apart(page, left, right)).x, "los extremos no se tocan").toBeGreaterThanOrEqual(32);

    const group = [right, left, middle];
    await tapMarker(page, left, { dx: -10, unique: true });
    await expectGroup(page, group);
    await closePopup(page);
    await tapMarker(page, right, { dx: 10, unique: true });
    await expectGroup(page, group);
    await closePopup(page);
    await marker(page, middle).press("Enter");
    await expectGroup(page, group);
  });

  for (const [label, offset, axis, px, together] of [
    ["10b (b): a 28 px en horizontal se listan juntas", east(0.000075), "x", 28, true],
    ["10b (b): a 37 px en horizontal cada una muestra solo la suya", east(0.0001), "x", 37, false],
    ["10b (c): a 36 px en vertical se listan juntas", north(0.000096), "y", 36, true],
    ["10b (c): a 44 px en vertical cada una muestra solo la suya", north(0.000118), "y", 44, false],
  ] as const) {
    test(label, async ({ page }) => {
      const names = ["Faro Ficticio Uno", "Faro Ficticio Dos"];
      const ordered = [names[1], names[0]]; // "Dos" va antes que "Uno" en la API
      await place(names[0], A);
      await place(names[1], offset);
      await openAtLimit(page, 2);
      about((await apart(page, names[0], names[1]))[axis], px);
      for (const [index, name] of names.entries()) {
        if (index > 0) await closePopup(page);
        await tapMarker(page, name, { unique: true });
        await expectGroup(page, together ? ordered : [name]);
      }
    });
  }

  const NEAR = ["Ábside Vecino", "Mirador Vecino"];
  // Dos fichas a unos 23 px en el encuadre inicial (zoom 15) y a unos 47 px tras acercar una vez.
  async function openNear(page: Page) {
    await place(NEAR[1], east(0.001));
    await place(NEAR[0], A);
    await intercept(page);
    const calls = requests(page);
    await open(page);
    await ready(page, 2);
    expect([...new Set(calls.tiles().map((t) => t.z))]).toEqual([15]);
    about((await apart(page, NEAR[0], NEAR[1])).x, 23);
  }
  async function zoomOnce(page: Page, name: string, px: number) {
    await page.waitForTimeout(350);
    await button(page, name).tap();
    await expect
      .poll(async () => {
        const [first, second] = await Promise.all(NEAR.map((name) => anchor(marker(page, name))));
        return Math.abs(Math.abs(second.x - first.x) - px);
      })
      .toBeLessThanOrEqual(1.5);
  }

  test("10c: el grupo se recalcula al acercar y al alejar, sin fusionar los marcadores", async ({ page }) => {
    await openNear(page);
    await expect(markers(page)).toHaveCount(2);
    await tapMarker(page, NEAR[0]);
    await expectGroup(page, NEAR);
    await closePopup(page);

    await zoomOnce(page, T.zoomIn, 47);
    await expect(markers(page)).toHaveCount(2);
    for (const name of NEAR) {
      await centreOn(page, name);
      await tapMarker(page, name, { unique: true });
      await expectGroup(page, [name]);
      await closePopup(page);
    }

    await zoomOnce(page, T.zoomOut, 23);
    await expect(markers(page)).toHaveCount(2);
    for (const name of NEAR) {
      // El que queda encima tapa parte del otro: se toca el borde exterior de cada uno.
      await centreOn(page, name);
      await tapMarker(page, name, { dx: name === NEAR[0] ? -12 : 12, unique: true });
      await expectGroup(page, NEAR);
      await closePopup(page);
    }
  });

  test("10d: la ventana abierta no cambia al acercar; al volver a abrirla muestra solo la ficha", async ({ page }) => {
    await openNear(page);
    await tapMarker(page, NEAR[0]);
    await expectGroup(page, NEAR);

    await zoomOnce(page, T.zoomIn, 47);
    await page.waitForTimeout(500);
    await expectGroup(page, NEAR);
    await closePopup(page);

    await centreOn(page, NEAR[1]);
    await tapMarker(page, NEAR[1], { unique: true });
    await expectGroup(page, [NEAR[1]]);
  });

  for (const [label, userId] of [["visitante", PEOPLE.visitor], ["prestador", PEOPLE.provider], ["administrador", PEOPLE.admin]] as const) {
    test(`10e: seis fichas en puntos distintos caben en la ventana y todas se pueden pulsar (${label})`, async ({ page }) => {
      const names = [0, 1, 2, 3, 4, 5].map(longName);
      const urls = names.map((_, i) => `https://maps.app.goo.gl/FicticioGrupo${i}`);
      // Sembradas del último al primero; en el mapa, de izquierda a derecha en el orden contrario al de la API.
      for (let i = 5; i >= 0; i--) await placeWithUrl(names[i], east(0.000008 * (5 - i)), urls[i]);
      await openAtLimit(page, 6, userId);
      await expect(nav(page)).toBeVisible();
      about((await apart(page, names[0], names[5])).x, 15);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

      // El último de la API queda a la izquierda: se toca su borde, donde no lo tapa ningún otro.
      await tapMarker(page, names[5], { dx: -15, unique: true });
      await expectGroup(page, names);
      await popupFits(page);
      const content = popup(page).locator(".leaflet-popup-content");
      expect(await content.evaluate((e) => e.scrollHeight - e.clientHeight), "la lista obliga a desplazarse").toBeGreaterThan(0);
      expect(await content.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
      for (const [index, entry] of (await entries(page).all()).entries()) {
        await page.waitForTimeout(350);
        await entry.getByRole("link", { name: T.location, exact: true }).tap();
        await expect.poll(() => links(page)).toEqual(urls.slice(0, index + 1));
        await popupFits(page);
        expect(await overflow()).toBeLessThanOrEqual(0);
      }
      await expectGroup(page, names);
      await button(popup(page), T.close).scrollIntoViewIfNeeded();
      await popupFits(page);
      await closePopup(page);
      expect(await overflow()).toBeLessThanOrEqual(0);
    });
  }
});

// ---- F048: Cerca de mí ------------------------------------------------------------------------------------------
// Ubicación simulada (contrato, convenciones): 9 decimales, fijada con `context.setGeolocation` o con un doble de la API.

const HERE = { latitude: 5.068912374, longitude: -75.517412374 };
const MEDELLIN = { latitude: 6.25, longitude: -75.56 };
const SYDNEY = { latitude: -34.6, longitude: 151.2 };
const NEARBY = { title: "Cerca de mí", loading: "Esperando tu ubicación…", denied: "No diste permiso para usar tu ubicación. Puedes seguir usando el mapa.", unavailable: "No pudimos obtener tu ubicación. Puedes seguir usando el mapa.", empty: T.empty };
const here = HERE;
// Formas que nunca deben salir del dispositivo: exacta, redondeada a 4, 3 y 2 decimales, y con coma.
const LOCATION_FORMS = [here.latitude, here.longitude].flatMap((v) => {
  const forms = [String(v), ...[4, 3, 2].map((d) => v.toFixed(d))];
  return [...forms, ...forms.map((f) => f.replace(".", ","))];
});

type GeoMode = "real" | "manual" | "unsupported";
// Doble de `navigator.geolocation`. "real" cuenta y delega en el navegador; "manual" guarda las solicitudes para que la prueba las
// resuelva o las falle, y cumple `timeout` como lo haría el navegador (error de código 3); "unsupported" quita la API.
async function geo(page: Page, mode: GeoMode) {
  await page.addInitScript((m) => {
    const state = { get: 0, watch: 0, options: [] as unknown[], pending: [] as { success: (p: unknown) => void; error: (e: unknown) => void; settled: boolean }[] };
    (window as unknown as { __geo: typeof state }).__geo = state;
    if (m === "unsupported") {
      Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });
      return;
    }
    const real = { getCurrentPosition: navigator.geolocation.getCurrentPosition.bind(navigator.geolocation) };
    navigator.geolocation.getCurrentPosition = (success, error, options) => {
      state.get++;
      state.options.push(options ?? null);
      if (m === "real") return real.getCurrentPosition(success, error, options);
      const entry = { success: success as (p: unknown) => void, error: (error ?? (() => undefined)) as (e: unknown) => void, settled: false };
      state.pending.push(entry);
      if (options?.timeout !== undefined) {
        setTimeout(() => {
          if (!entry.settled) {
            entry.settled = true;
            entry.error({ code: 3 });
          }
        }, options.timeout);
      }
    };
    navigator.geolocation.watchPosition = () => {
      state.watch++;
      return 0;
    };
  }, mode);
}
type GeoState = { get: number; watch: number; options: unknown[] };
const geoState = (page: Page) => page.evaluate(() => (window as unknown as { __geo: GeoState }).__geo).then((s) => ({ get: s.get, watch: s.watch, options: s.options }));
const geoCalls = (page: Page) => geoState(page).then((s) => s.get + s.watch);
const resolveGeo = (page: Page, index: number, point: Point) =>
  page.evaluate(([i, p]) => {
    const entry = (window as unknown as { __geo: { pending: { success: (v: unknown) => void; settled: boolean }[] } }).__geo.pending[i as number];
    entry.settled = true;
    entry.success({ coords: { ...(p as object), accuracy: 10 }, timestamp: Date.now() });
  }, [index, point] as const);
const failGeo = (page: Page, index: number, code: number) =>
  page.evaluate(([i, c]) => {
    const entry = (window as unknown as { __geo: { pending: { error: (v: unknown) => void; settled: boolean }[] } }).__geo.pending[i as number];
    entry.settled = true;
    entry.error({ code: c });
  }, [index, code] as const);

const nearbyButton = (page: Page) => button(page, NEARBY.title);
const nearbyDialog = (page: Page) => page.getByRole("dialog", { name: NEARBY.title, exact: true });
const nearbyItems = (page: Page) => nearbyDialog(page).getByRole("listitem");
const MUNICIPALITY_TEXT = ` · ${MUNICIPALITY_NAME}`;
// Zoom del mapa: el mayor nivel entre las imágenes pedidas en pantalla.
const zoomLevel = (page: Page) =>
  page.locator("img.leaflet-tile").evaluateAll((images) => Math.max(...images.map((i) => Number(/\/(\d+)\/\d+\/\d+\.png$/.exec((i as HTMLImageElement).src)?.[1] ?? 0))));
async function mapStillWorks(page: Page, name: string) {
  await expect(markers(page).first()).toBeVisible();
  const before = await zoomLevel(page);
  await button(page, T.zoomIn).click();
  await expect.poll(() => zoomLevel(page)).toBeGreaterThan(before);
  await markers(page).first().click();
  await expect(popup(page)).toContainText(name);
}
async function openNearby(page: Page, context: BrowserContext, mode: GeoMode = "real", options: { grant?: boolean; userId?: number } = {}) {
  await geo(page, mode);
  await context.setGeolocation(here);
  if (options.grant !== false) await context.grantPermissions(["geolocation"]);
  await intercept(page);
  await open(page, options.userId ?? PEOPLE.visitor);
  await expect(nearbyButton(page)).toBeVisible();
}

test.describe("F048: permiso antes de leer (criterios 1 y 2)", () => {
  test("1: moverse por el mapa no pide la ubicación; el toque la pide una vez y sin lectura continua", async ({ page, context }) => {
    await place("Lugar A", A);
    await openNearby(page, context);
    await ready(page, 1);
    await button(page, T.zoomIn).click();
    await page.mouse.move(200, 400);
    await page.mouse.down();
    await page.mouse.move(240, 430, { steps: 4 });
    await page.mouse.up();
    await markers(page).first().click({ force: true });
    await expect(popup(page)).toBeVisible();
    await button(popup(page), T.close).click();
    expect(await geoState(page)).toMatchObject({ get: 0, watch: 0 });
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(1);
    expect(await geoState(page)).toMatchObject({ get: 1, watch: 0 });
    await page.waitForTimeout(500);
    expect(await geoState(page)).toMatchObject({ get: 1, watch: 0 });
  });

  test("2: mientras espera se ve el estado y a los 10 segundos el aviso de que no se pudo", async ({ page, context }) => {
    await place("Lugar A", A);
    await page.clock.install();
    await openNearby(page, context, "manual");
    await nearbyButton(page).click();
    await expect(nearbyDialog(page).getByRole("status")).toHaveText(NEARBY.loading);
    expect((await geoState(page)).options).toEqual([{ timeout: 10000 }]);
    await page.clock.fastForward(9_000);
    await expect(nearbyDialog(page).getByRole("status")).toHaveText(NEARBY.loading);
    await page.clock.fastForward(1_000);
    await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.unavailable);
    await expect(nearbyDialog(page).getByRole("status")).toHaveCount(0);
  });
});

test.describe("F048: permiso negado y otras causas (criterios 3 a 5)", () => {
  test("3: con el permiso negado se avisa, no hay lista y el mapa sigue funcionando", async ({ page, context }) => {
    await place("Lugar A", A);
    await openNearby(page, context, "real", { grant: false });
    await ready(page, 1);
    await nearbyButton(page).click();
    await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.denied);
    await expect(nearbyItems(page)).toHaveCount(0);
    await button(nearbyDialog(page), T.close).click();
    await expect(nearbyDialog(page)).toHaveCount(0);
    await mapStillWorks(page, "Lugar A");
  });

  const causes: [string, (page: Page) => Promise<void>][] = [
    ["sin soporte de ubicación", async () => undefined],
    ["posición no disponible", (page) => failGeo(page, 0, 2)],
    ["tiempo agotado del navegador", (page) => failGeo(page, 0, 3)],
  ];
  for (const [label, cause] of causes) {
    test(`4: ${label} muestra el aviso y el mapa sigue funcionando`, async ({ page, context }) => {
      await place("Lugar A", A);
      await openNearby(page, context, label === "sin soporte de ubicación" ? "unsupported" : "manual");
      await ready(page, 1);
      await nearbyButton(page).click();
      await cause(page);
      await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.unavailable);
      await expect(nearbyItems(page)).toHaveCount(0);
      await button(nearbyDialog(page), T.close).click();
      await mapStillWorks(page, "Lugar A");
    });
  }

  test("5: retirar el permiso con la lista abierta la oculta; pulsar de nuevo vuelve a pedir la ubicación", async ({ page, context }) => {
    await place("Lugar A", A);
    await openNearby(page, context);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(1);
    const calls = (await geoState(page)).get;
    await context.clearPermissions();
    await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.denied);
    await expect(nearbyItems(page)).toHaveCount(0);
    await button(nearbyDialog(page), T.close).click();
    await nearbyButton(page).click();
    await expect.poll(async () => (await geoState(page)).get).toBe(calls + 1);
    await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.denied);
  });
});

test.describe("F048: lista ordenada (criterios 6 a 10)", () => {
  test("6: lista solo las publicadas con coordenadas, de la más cercana a la más lejana, con nombre y municipio", async ({ page, context }) => {
    await place("Lugar lejano", SYDNEY);
    await place("Lugar sin coordenadas", null);
    await place("Lugar en borrador", A, { status: "draft" });
    await place("Lugar más cercano", A);
    await place("Lugar intermedio", MEDELLIN);
    await openNearby(page, context);
    await ready(page, 3);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveText([`Lugar más cercano${MUNICIPALITY_TEXT}`, `Lugar intermedio${MUNICIPALITY_TEXT}`, `Lugar lejano${MUNICIPALITY_TEXT}`]);
    await expect(nearbyDialog(page)).not.toContainText("sin coordenadas");
    await expect(nearbyDialog(page)).not.toContainText("borrador");
  });

  test("7: cruza el antimeridiano por la distancia real y no por la diferencia de grados", async ({ page, context }) => {
    await place("Mil cien kilómetros", { latitude: 0, longitude: 170 });
    await place("Veintidós kilómetros", { latitude: 0, longitude: -179.9 });
    await geo(page, "real");
    await context.setGeolocation({ latitude: 0, longitude: 179.9 });
    await context.grantPermissions(["geolocation"]);
    await intercept(page);
    await open(page);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveText([`Veintidós kilómetros${MUNICIPALITY_TEXT}`, `Mil cien kilómetros${MUNICIPALITY_TEXT}`]);
  });

  test("7: cerca del polo ordena por la distancia sobre la esfera", async ({ page, context }) => {
    await place("Cien kilómetros", { latitude: 89.0, longitude: 0 });
    await place("Sobre el polo", { latitude: 89.9, longitude: 180 });
    await geo(page, "real");
    await context.setGeolocation({ latitude: 89.9, longitude: 0 });
    await context.grantPermissions(["geolocation"]);
    await intercept(page);
    await open(page);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveText([`Sobre el polo${MUNICIPALITY_TEXT}`, `Cien kilómetros${MUNICIPALITY_TEXT}`]);
  });

  const km = (a: Point, b: Point) => {
    const rad = (d: number) => (d * Math.PI) / 180;
    const h = Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  };

  test("8: con 120 fichas la lista las tiene todas, sin paginar, y con la misma distancia sigue el orden de listMapMarkers", async ({ page, context }) => {
    const other = await addMunicipality(owner, "Otro Municipio Ficticio Mapa");
    const names = new Map<string, Point>();
    for (let i = 0; i < 116; i++) {
      const point = { latitude: 4 + ((i * 37) % 100) / 20, longitude: -76 + ((i * 53) % 100) / 25 };
      const name = `Ficha ${String(i).padStart(3, "0")}`;
      names.set(`${name}${MUNICIPALITY_TEXT}`, point);
      await place(name, point);
    }
    // Dos con coordenadas idénticas y nombres distintos, y dos con el mismo nombre normalizado en municipios distintos.
    const same = { latitude: 5.5, longitude: -75.5 };
    await place("Gemela Beta", same);
    await place("Gemela Alfa", same);
    await place("Café Típico", same);
    await addPlace(owner, world, { name: "Cafe Tipico", coordinates: same, kind: "attraction", municipalityId: other });
    names.set(`Gemela Beta${MUNICIPALITY_TEXT}`, same);
    names.set(`Gemela Alfa${MUNICIPALITY_TEXT}`, same);
    names.set(`Café Típico${MUNICIPALITY_TEXT}`, same);
    names.set("Cafe Tipico · Otro Municipio Ficticio Mapa", same);
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === MARKERS);
    await openNearby(page, context);
    const api = ((await (await response).json()) as { items: { name: string; municipality: { name: string } }[] }).items.map((m) => `${m.name} · ${m.municipality.name}`);
    expect(api).toHaveLength(120);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(120);
    const listed = await nearbyItems(page).allTextContents();
    expect(new Set(listed)).toEqual(new Set(api));
    const distances = listed.map((text) => km(here, names.get(text)!));
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    const tied = listed.filter((text) => names.get(text) === same);
    expect(tied).toHaveLength(4);
    expect(tied).toEqual(api.filter((text) => names.get(text) === same));
    // Sin paginación: no hay botones de página ni "Ver más" en el cuadro.
    await expect(nearbyDialog(page).getByRole("button")).toHaveCount(1);
  });

  test("8: sin fichas el cuadro dice que no hay lugares y no muestra lista", async ({ page, context }) => {
    await openNearby(page, context);
    await nearbyButton(page).click();
    await expect(nearbyDialog(page).getByText(NEARBY.empty, { exact: true })).toBeVisible();
    await expect(nearbyDialog(page).getByRole("list")).toHaveCount(0);
  });

  test("9: una ficha con un cambio pendiente se ordena por las coordenadas publicadas", async ({ page, context }) => {
    const moved = await place("Ficha Con Cambio", SYDNEY);
    await addVersion(owner, world, { listingId: moved.listingId, number: 2, status: "pending", name: "Ficha Con Cambio", kind: "attraction", coordinates: A });
    await place("Ficha Media", MEDELLIN);
    await openNearby(page, context);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveText([`Ficha Media${MUNICIPALITY_TEXT}`, `Ficha Con Cambio${MUNICIPALITY_TEXT}`]);
  });

  test("10: abrir y cerrar la lista no mueve el mapa, no cambia el zoom ni pide imágenes nuevas, y no hay marcador de la persona", async ({ page, context }) => {
    await place("Lugar A", A);
    await geo(page, "real");
    await context.setGeolocation(SYDNEY);
    await context.grantPermissions(["geolocation"]);
    await intercept(page);
    const calls = requests(page);
    await open(page);
    await ready(page, 1);
    const position = await anchor(markers(page).first());
    const zoom = await zoomLevel(page);
    const tilesBefore = calls.tiles().length;
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(1);
    await button(nearbyDialog(page), T.close).click();
    await page.waitForTimeout(600);
    expect(await anchor(markers(page).first())).toEqual(position);
    expect(await zoomLevel(page)).toBe(zoom);
    expect(calls.tiles().length).toBe(tilesBefore);
    await expect(markers(page)).toHaveCount(1);
    await expect(page.locator(".leaflet-container path, .leaflet-container circle, .leaflet-overlay-pane *")).toHaveCount(0);
  });
});

test.describe("F048: la ubicación no sale del dispositivo (criterios 11 y 12)", () => {
  test("11 y 12: ninguna petición, almacenamiento ni mensaje de consola contiene la ubicación y no hay peticiones nuevas", async ({ page, context }) => {
    await place("Lugar Medellín", MEDELLIN);
    await place("Lugar Sídney", SYDNEY);
    const consoleLines: string[] = [];
    page.on("console", (message) => void consoleLines.push(message.text()));
    await openNearby(page, context);
    const calls = requests(page);
    await ready(page, 2);
    await page.waitForLoadState("networkidle");
    const before = calls.all.length;
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(2);
    await button(nearbyDialog(page), T.close).click();
    await page.waitForTimeout(500);
    // Pulsar y recibir la ubicación no genera peticiones nuevas.
    expect(calls.all.slice(before).map((r) => r.url())).toEqual([]);
    const hosts = new Set(calls.all.map((r) => new URL(r.url()).hostname));
    expect([...hosts].filter((h) => h !== "localhost" && h !== "telegram.org" && h !== "tile.openstreetmap.org")).toEqual([]);
    for (const request of calls.all) {
      const payload = JSON.stringify([request.url(), await request.allHeaders(), request.postData()]);
      for (const form of LOCATION_FORMS) expect(payload, `${form} en ${request.url()}`).not.toContain(form);
    }
    const stored = await page.evaluate(async () => {
      const out: Record<string, unknown> = {
        local: { ...localStorage },
        session: { ...sessionStorage },
        cookie: document.cookie,
        workers: (await navigator.serviceWorker.getRegistrations()).length,
      };
      const databases = await indexedDB.databases();
      out.indexed = await Promise.all(
        databases.map(
          (info) =>
            new Promise((resolve) => {
              const open = indexedDB.open(info.name!);
              open.onerror = () => resolve({ name: info.name, error: true });
              open.onsuccess = () => {
                const db = open.result;
                const names = [...db.objectStoreNames];
                if (names.length === 0) return resolve({ name: info.name, stores: [] });
                const tx = db.transaction(names, "readonly");
                const all = names.map((n) => new Promise((done) => { const r = tx.objectStore(n).getAll(); r.onsuccess = () => done(r.result); r.onerror = () => done(null); }));
                void Promise.all(all).then((rows) => { db.close(); resolve({ name: info.name, rows }); });
              };
            }),
        ),
      );
      const keys = await caches.keys();
      out.caches = await Promise.all(keys.map(async (key) => ({ key, urls: (await (await caches.open(key)).keys()).map((r) => r.url) })));
      return out;
    });
    expect(stored.workers).toBe(0);
    const text = JSON.stringify(stored);
    for (const form of LOCATION_FORMS) expect(text, `${form} en el almacenamiento`).not.toContain(form);
    for (const form of LOCATION_FORMS) expect(consoleLines.join("\n"), `${form} en la consola`).not.toContain(form);
  });
});

test.describe("F048: aviso 2026-11-v4 (criterio 16)", () => {
  test("16: con el aviso anterior termina en el inicio con v4 y sin ubicación ni peticiones; tras aceptar aparece el botón", async ({ page, context }) => {
    await place("Lugar A", A);
    await geo(page, "real");
    await context.grantPermissions(["geolocation"]);
    await intercept(page);
    const calls = requests(page);
    const statuses: number[] = [];
    page.on("response", (r) => void (new URL(r.url()).pathname === MARKERS && statuses.push(r.status())));
    await open(page, PEOPLE.oldNotice);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("notice-body")).toContainText("2026-11-v4");
    await noMap(page, calls);
    await expect(nearbyButton(page)).toHaveCount(0);
    expect(await geoCalls(page)).toBe(0);
    // El servidor decide el acceso (invariante 1): la pantalla pregunta y recibe solo 403, sin datos de lugares.
    expect(statuses.every((status) => status === 403)).toBe(true);
    const denied = await page.request.get(MARKERS, { headers: { Authorization: `tma ${signInitData({ userId: PEOPLE.oldNotice })}` } });
    expect([denied.status(), (await denied.json()).code]).toEqual([403, "consent_required"]);
    await page.getByTestId("notice-accept").click();
    await expect(page.getByTestId("notice-body")).toHaveCount(0);
    await page.goto("/mapa");
    await expect(nearbyButton(page)).toBeVisible();
  });

  const invalid: [string, () => Record<string, string>][] = [
    ["sin initData", () => ({})],
    ["con firma alterada", () => ({ Authorization: `tma ${signInitData({ userId: PEOPLE.visitor, tamperUserId: PEOPLE.admin })}` })],
    ["vencido", () => ({ Authorization: `tma ${signInitData({ userId: PEOPLE.visitor, authDate: Math.floor(Date.now() / 1000) - 3 * 86400 })}` })],
  ];
  for (const [label, headers] of invalid) {
    test(`16: ${label}, listMapMarkers responde 401`, async ({ request }) => {
      expect((await request.get(MARKERS, { headers: headers() })).status()).toBe(401);
    });
  }

  test("16: sin initData /mapa muestra la sesión vencida y ningún botón", async ({ page }) => {
    await intercept(page);
    await open(page, null);
    await expect(screen(page).getByText(T.sessionExpired, { exact: true })).toBeVisible();
    await expect(nearbyButton(page)).toHaveCount(0);
  });
});

test.describe("F048: transversales (criterios 17 a 21)", () => {
  test("17: con las imágenes de OpenStreetMap bloqueadas la lista se muestra igual", async ({ page, context }) => {
    await place("Lugar A", A);
    await geo(page, "real");
    await context.setGeolocation(here);
    await context.grantPermissions(["geolocation"]);
    await intercept(page, tilesAbort);
    await open(page);
    await expect(tilesAlert(page)).toBeVisible();
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveText([`Lugar A${MUNICIPALITY_TEXT}`]);
  });

  test("18: teclado, foco, respuesta tardía y lista anterior", async ({ page, context }) => {
    await place("Lugar A", A);
    await place("Lugar Medellín", MEDELLIN);
    const errors = pageErrors(page);
    await openNearby(page, context, "manual");
    await tabTo(page, NEARBY.title);
    await page.keyboard.press("Enter");
    await expect(nearbyDialog(page)).toBeVisible();
    expect(await nearbyDialog(page).evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(nearbyDialog(page)).toHaveCount(0);
    await expect(nearbyButton(page)).toBeFocused();
    // Cerrar antes de recibir la ubicación: la respuesta tardía se descarta.
    await resolveGeo(page, 0, MEDELLIN);
    await page.waitForTimeout(200);
    await expect(nearbyDialog(page)).toHaveCount(0);
    // Dos toques seguidos: gana el último y la respuesta tardía del primero se descarta.
    await nearbyButton(page).evaluate((element) => { (element as HTMLElement).click(); (element as HTMLElement).click(); });
    await expect(nearbyDialog(page)).toBeVisible();
    expect((await geoState(page)).get).toBe(3);
    await resolveGeo(page, 2, here);
    await expect(nearbyItems(page)).toHaveText([`Lugar A${MUNICIPALITY_TEXT}`, `Lugar Medellín${MUNICIPALITY_TEXT}`]);
    await resolveGeo(page, 1, MEDELLIN);
    await page.waitForTimeout(200);
    await expect(nearbyItems(page)).toHaveText([`Lugar A${MUNICIPALITY_TEXT}`, `Lugar Medellín${MUNICIPALITY_TEXT}`]);
    // Cerrar y volver a abrir: no se ve la lista anterior mientras llega la nueva.
    await button(nearbyDialog(page), T.close).click();
    await expect(nearbyButton(page)).toBeFocused();
    await nearbyButton(page).click();
    await expect(nearbyDialog(page).getByRole("status")).toHaveText(NEARBY.loading);
    await expect(nearbyItems(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test.describe("a 320 px", () => {
    test.use({ viewport: { width: 320, height: 568 } });
    test("19: nombres de 100 caracteres sin espacios no desbordan y el cuadro se desplaza", async ({ page, context }) => {
      for (let i = 0; i < 120; i++) await place(longName(i).slice(0, 97) + String(i).padStart(3, "0"), { latitude: 5 + i / 1000, longitude: -75.5 });
      await openNearby(page, context);
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await overflow()).toBeLessThanOrEqual(0);
      const heading = page.getByRole("heading", { name: T.title, level: 1, exact: true });
      for (const element of [heading, nearbyButton(page)]) {
        await expect(element).toBeVisible();
        const b = await box(element);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(320);
      }
      await nearbyButton(page).click();
      await expect(nearbyItems(page)).toHaveCount(120);
      expect(await overflow()).toBeLessThanOrEqual(0);
      const metrics = await nearbyDialog(page).evaluate((d) => ({ x: d.scrollWidth - d.clientWidth, y: d.scrollHeight - d.clientHeight }));
      expect(metrics.x).toBeLessThanOrEqual(0);
      expect(metrics.y).toBeGreaterThan(0);
      const dialogBox = await box(nearbyDialog(page));
      expect(dialogBox.x).toBeGreaterThanOrEqual(0);
      expect(dialogBox.x + dialogBox.width).toBeLessThanOrEqual(320);
      const close = button(nearbyDialog(page), T.close);
      await close.scrollIntoViewIfNeeded();
      await expect(close).toBeVisible();
      await close.click();
      await expect(nearbyDialog(page)).toHaveCount(0);
    });
  });

  test("20: botón y cuadro usan solo la paleta, y el fondo detrás del cuadro es una variable de la paleta", async ({ page, context }) => {
    await place("Lugar A", A);
    await place("Lugar Medellín", MEDELLIN);
    await openNearby(page, context, "manual");
    await ready(page, 2);
    expect(await offPalette(page), "botón normal").toEqual([]);
    await nearbyButton(page).hover();
    expect(await offPalette(page), "botón con el puntero").toEqual([]);
    await nearbyButton(page).focus();
    expect(await offPalette(page), "botón con foco").toEqual([]);
    await nearbyButton(page).click();
    await expect(nearbyDialog(page).getByRole("status")).toBeVisible();
    await resolveGeo(page, 0, here);
    await expect(nearbyItems(page)).toHaveCount(2);
    await expectColors(page);
    const backdrop = await nearbyDialog(page).evaluate((d) => {
      const style = getComputedStyle(d, "::backdrop");
      return { color: style.backgroundColor, image: style.backgroundImage };
    });
    expect(backdrop).toEqual({ color: "rgb(31, 58, 51)", image: "none" });
    await button(nearbyDialog(page), T.close).click();
    await nearbyButton(page).click();
    await failGeo(page, 1, 1);
    await expect(nearbyDialog(page).getByRole("alert")).toHaveText(NEARBY.denied);
    expect(await offPalette(page), "cuadro con el aviso").toEqual([]);
  });

  test("21: nombres y municipios con HTML se muestran como texto literal", async ({ page, context }) => {
    const html = "<img src=x onerror=alert(1)>";
    const hostile = await addMunicipality(owner, "<b>Municipio</b><img src=x onerror=alert(2)>");
    await place(html, A);
    await addPlace(owner, world, { name: `${html}<script>alert(3)</script>`, coordinates: MEDELLIN, kind: "attraction", municipalityId: hostile });
    const dialogs: string[] = [];
    page.on("dialog", (d) => void (dialogs.push(d.message()), d.dismiss()));
    await openNearby(page, context);
    await nearbyButton(page).click();
    await expect(nearbyItems(page)).toHaveCount(2);
    await expect(nearbyItems(page).first()).toHaveText(`${html}${MUNICIPALITY_TEXT}`);
    await expect(nearbyItems(page).nth(1)).toContainText("<b>Municipio</b>");
    await expect(nearbyDialog(page).locator("img, b, script")).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
});
