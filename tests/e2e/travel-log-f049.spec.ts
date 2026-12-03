import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import type { Pool } from "pg";
import { miniappTexts } from "@/miniapp/texts";
import { ownerPool, resetDb } from "../helpers/db";
import { addMunicipality, addPlace, PEOPLE, seedMapWorld, type MapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";

// F049, criterios 8b, 10, 12, 14, 15c y 16c a 22 de contracts/F049.md (Mini App con `Telegram.WebApp` simulado).
const T = {
  empty: "Tu bitácora está vacía. Agrega un lugar a tu bitácora desde el bot.",
  confirm: "¿Quieres quitar este lugar y sus fotos de tu bitácora?",
  loadFailed: "No pudimos cargar tu bitácora. Inténtalo de nuevo.",
  opFailed: "No pudimos completar la operación. Inténtalo de nuevo.",
};
const API = "/api/v1/me/travel-log";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let owner: Pool;
let world: MapWorld;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/bitacora", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(async () => { await resetDb(owner); await owner.end(); });
test.beforeEach(async () => {
  await resetDb(owner);
  world = await seedMapWorld(owner);
});

async function open(page: Page, user: number | null, path = "/bitacora", initData?: string) {
  const data = initData ?? (user === null ? "" : signInitData({ userId: user }));
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(data)}, ready() {} } };` }));
  await page.goto(path);
}

const accountOf = async (user: number) => (await owner.query("select id from app.accounts where telegram_user_id = $1", [user])).rows[0].id as string;
async function mark(user: number, listingId: string, createdAt = "2026-12-01T15:00:00Z") {
  const { rows } = await owner.query("insert into app.travel_log_entries (account_id, listing_id, created_at) values ($1, $2, $3) returning id", [await accountOf(user), listingId, createdAt]);
  return rows[0].id as string;
}
async function placeOf(name: string, municipalityId?: string) {
  return (await addPlace(owner, world, { name, kind: "attraction", municipalityId })).listingId;
}
// Fila de foto con el rol propietario (la subida real de F050 se prueba en su contrato).
async function seedPhoto(entryId: string, position: number) {
  const pathname = `travel-log/prueba/${entryId}-${position}.png`;
  const upload = (await owner.query(
    `insert into app.travel_log_photo_uploads (entry_id, pathname, content_type, declared_size, expires_at, registered_at)
     values ($1, $2, 'image/png', 68, now() + interval '1 hour', now()) returning id`, [entryId, pathname])).rows[0];
  await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', 68, $4)", [upload.id, entryId, pathname, position]);
}
const count = async (table: string) => Number((await owner.query(`select count(*) from app.${table}`)).rows[0].count);
const main = (page: Page) => page.getByTestId("travel-log-screen");
const cards = (page: Page) => main(page).locator("a.item-card");
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

test.describe("criterio 8b: sin quiero visitar", () => {
  test("la lista y el detalle no ofrecen estados de visita ni lugares libres", async ({ page }) => {
    const id = await mark(PEOPLE.visitor, await placeOf("Mirador ficticio"));
    for (const path of ["/bitacora", `/bitacora/${id}`]) {
      await open(page, PEOPLE.visitor, path);
      await expect(main(page).getByRole("heading").first()).toBeVisible();
      await expect(page.getByText(miniappTexts.loading)).toHaveCount(0);
      expect(await page.locator("body").innerText()).not.toMatch(/quiero visitar|por visitar|pendiente|lugar libre/i);
      await expect(main(page).locator("textarea, input[type=text], input:not([type])")).toHaveCount(0);
    }
  });
});

test.describe("criterio 10: lista", () => {
  test("con 45 lugares muestra los 45 en 3 páginas, con el formato de cada tarjeta", async ({ page }) => {
    const places: string[] = [];
    for (let index = 1; index <= 45; index++) places.push(await placeOf(`Lugar ${String(index).padStart(2, "0")}`));
    const ids: string[] = [];
    // El lugar 1 es el más antiguo: 2026-11-30 03:59 UTC es el 29 de noviembre en Bogotá.
    for (const [index, listingId] of places.entries()) ids.push(await mark(PEOPLE.visitor, listingId, new Date(Date.UTC(2026, 10, 30, 3, 59) + index * 3_600_000).toISOString()));
    await seedPhoto(ids[0], 1);
    await seedPhoto(ids[1], 1);
    await seedPhoto(ids[1], 2);
    const pages: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === API) pages.push(url.search);
    });
    await open(page, PEOPLE.visitor);
    await expect(cards(page)).toHaveCount(45);
    expect(pages.map((search) => new URLSearchParams(search).get("page"))).toEqual(["1", "2", "3"]);
    expect(pages.every((search) => new URLSearchParams(search).get("pageSize") === "20")).toBe(true);
    const names = await cards(page).locator(".item-name").allInnerTexts();
    expect(names).toEqual(places.map((_, index) => `Lugar ${String(45 - index).padStart(2, "0")}`));
    const oldest = cards(page).nth(44);
    await expect(oldest).toContainText("Lugar 01");
    await expect(oldest.locator(".item-meta")).toHaveText("Municipio Ficticio Mapa · 29 de noviembre de 2026 · 1 foto");
    await expect(cards(page).nth(43).locator(".item-meta")).toHaveText("Municipio Ficticio Mapa · 29 de noviembre de 2026 · 2 fotos");
    await expect(cards(page).nth(42).locator(".item-meta")).toHaveText("Municipio Ficticio Mapa · 30 de noviembre de 2026 · 0 fotos");
    await expect(cards(page).nth(0).locator(".item-meta")).toContainText("· 0 fotos");
  });
});

test.describe("criterio 12: quitar con confirmación", () => {
  test("cancelar conserva el lugar y confirmar borra entrada, fotos y archivos, sin tocar lo demás", async ({ page, request }) => {
    const data = signInitData({ userId: PEOPLE.visitor });
    const headers = tma(data);
    const mine = await (await request.post(`${API}/entries`, { headers, data: { listingId: await placeOf("Mirador ficticio") } })).json();
    const kept = await (await request.post(`${API}/entries`, { headers, data: { listingId: await placeOf("Otro lugar") } })).json();
    const foreign = await (await request.post(`${API}/entries`, { headers: tma(signInitData({ userId: PEOPLE.provider })), data: { listingId: await placeOf("Lugar ajeno") } })).json();
    const uploaded: string[] = [];
    for (let index = 0; index < 2; index++) {
      const ticket = await (await request.post(`${API}/entries/${mine.id}/photo-uploads`, { headers, data: { fileName: "foto.png", contentType: "image/png", sizeBytes: png.length } })).json();
      uploaded.push((await owner.query("select pathname from app.travel_log_photo_uploads where id = $1", [ticket.uploadId])).rows[0].pathname);
      expect((await request.put(ticket.uploadUrl, { headers: { "Content-Type": "image/png" }, data: png })).status()).toBe(200);
      expect((await request.post(`${API}/entries/${mine.id}/photos`, { headers, data: { uploadId: ticket.uploadId } })).status()).toBe(201);
    }
    const objectUrl = (await (await request.get(`${API}/entries/${mine.id}`, { headers })).json()).photos[0].url as string;
    expect((await request.get(objectUrl, { headers })).status()).toBe(200);
    await seedPhoto(kept.id, 1);
    const entryBefore = (await owner.query("select id, created_at from app.travel_log_entries order by id")).rows;

    await open(page, PEOPLE.visitor, `/bitacora/${mine.id}`);
    await button(page, "Quitar lugar").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(T.confirm);
    await expect(button(dialog, "Cancelar")).toBeVisible();
    await button(dialog, "Cancelar").click();
    await expect(dialog).toHaveCount(0);
    expect(await count("travel_log_entries")).toBe(3);
    expect(await count("travel_log_photos")).toBe(3);
    await button(page, "Quitar lugar").click();
    await button(page.getByRole("alertdialog"), "Confirmar").click();
    await expect(page).toHaveURL(/\/bitacora$/);
    await expect(main(page).getByText("Mirador ficticio")).toHaveCount(0);
    await expect(main(page).getByText("Otro lugar")).toBeVisible();

    expect((await owner.query("select 1 from app.travel_log_entries where id = $1", [mine.id])).rowCount).toBe(0);
    for (const table of ["travel_log_photos", "travel_log_photo_uploads"]) expect((await owner.query(`select 1 from app.${table} where entry_id = $1`, [mine.id])).rowCount, table).toBe(0);
    // El servidor de pruebas guarda el doble del almacén en su propia memoria, que esta prueba no puede consultar: aquí se comprueba que
    // los archivos pasaron por la cola de borrado (ADR 0021) y que la foto ya no se sirve; la ausencia en el doble se prueba en
    // tests/integration/travel-log-f049.test.ts (criterio 13d).
    expect((await owner.query("select pathname from app.travel_log_deletions order by pathname")).rows.map((row) => row.pathname)).toEqual(uploaded.sort());
    expect((await request.get(objectUrl, { headers })).status()).toBe(403);
    expect((await owner.query("select id, created_at from app.travel_log_entries order by id")).rows).toEqual(entryBefore.filter((row) => row.id !== mine.id));
    expect((await owner.query("select 1 from app.travel_log_entries where id = any($1)", [[kept.id, foreign.id]])).rowCount).toBe(2);
    expect(await count("travel_log_photos")).toBe(1);
  });
});

test.describe("criterio 14: bitácora vacía", () => {
  test("muestra el mensaje inicial y el mismo tras quitar el último lugar", async ({ page }) => {
    await open(page, PEOPLE.visitor);
    await expect(main(page).getByText(T.empty, { exact: true })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    const id = await mark(PEOPLE.visitor, await placeOf("Único lugar"));
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await button(page, "Quitar lugar").click();
    await button(page.getByRole("alertdialog"), "Confirmar").click();
    await expect(page).toHaveURL(/\/bitacora$/);
    await expect(main(page).getByText(T.empty, { exact: true })).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
  });
});

test.describe("criterios 15c y 16c: sin aviso o sin sesión", () => {
  test("con el aviso anterior, la lista y el detalle terminan en / con el aviso y sin lugares", async ({ page }) => {
    const id = await mark(PEOPLE.visitor, await placeOf("Mirador ficticio"));
    for (const path of ["/bitacora", `/bitacora/${id}`]) {
      await open(page, PEOPLE.oldNotice, path);
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByTestId("notice-body")).toBeVisible();
      await expect(page.getByText("Mirador ficticio")).toHaveCount(0);
    }
  });

  test("sin initData muestra la sesión vencida y no hace peticiones a la API", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/")) calls.push(request.url()); });
    await open(page, null);
    await expect(main(page).getByText(miniappTexts.sessionExpired, { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(calls).toEqual([]);
  });

  test("si la lista responde 401 muestra la sesión vencida y no pide más", async ({ page }) => {
    const calls: string[] = [];
    await page.route(`**${API}*`, (route) => { calls.push(route.request().url()); return route.fulfill({ status: 401, contentType: "application/problem+json", body: JSON.stringify({ code: "unauthenticated" }) }); });
    await open(page, PEOPLE.visitor);
    await expect(main(page).getByText(miniappTexts.sessionExpired, { exact: true })).toBeVisible();
    await page.waitForTimeout(500);
    expect(calls).toHaveLength(1);
  });
});

test.describe("criterio 17: fallos de carga", () => {
  test("lista: Cargando…, alerta con Reintentar y recuperación", async ({ page }) => {
    await placeOf("Mirador ficticio").then((listing) => mark(PEOPLE.visitor, listing));
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(`**${API}*`, async (route) => { await held; await route.fulfill({ status: 500, contentType: "application/problem+json", body: "{}" }); });
    await open(page, PEOPLE.visitor);
    await expect(main(page).getByText(miniappTexts.loading, { exact: true })).toBeVisible();
    release();
    await expect(main(page).getByRole("alert")).toHaveText(T.loadFailed);
    await page.unroute(`**${API}*`);
    await button(page, "Reintentar").click();
    await expect(page.getByRole("link", { name: /Mirador ficticio/ })).toBeVisible();
    await expect(main(page).getByRole("alert")).toHaveCount(0);
  });

  test("detalle y red caída: alerta y Reintentar", async ({ page }) => {
    const id = await mark(PEOPLE.visitor, await placeOf("Mirador ficticio"));
    await page.route(`**${API}/entries/${id}`, (route: Route) => route.abort());
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(main(page).getByRole("alert")).toHaveText(T.loadFailed);
    await page.unroute(`**${API}/entries/${id}`);
    await button(page, "Reintentar").click();
    await expect(page.getByRole("heading", { name: "Mirador ficticio" })).toBeVisible();
  });
});

test.describe("criterio 18: fallo al quitar", () => {
  test("muestra el error, conserva el lugar y un doble toque envía una sola petición", async ({ page }) => {
    const id = await mark(PEOPLE.visitor, await placeOf("Mirador ficticio"));
    let deletes = 0;
    await page.route(`**${API}/entries/${id}?*`, async (route) => {
      if (route.request().method() !== "DELETE") return route.continue();
      deletes++;
      await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({ status: 500, contentType: "application/problem+json", body: "{}" });
    });
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await button(page, "Quitar lugar").click();
    const confirm = button(page.getByRole("alertdialog"), "Confirmar");
    await confirm.dblclick();
    await expect(confirm).toBeDisabled();
    await expect(button(page.getByRole("alertdialog"), "Cancelar")).toBeDisabled();
    await expect(button(page, "Quitar lugar")).toBeDisabled();
    await expect(main(page).getByRole("alert")).toHaveText(T.opFailed);
    expect(deletes).toBe(1);
    expect(await count("travel_log_entries")).toBe(1);
    await expect(page.getByRole("heading", { name: "Mirador ficticio" })).toBeVisible();
  });
});

test.describe("criterio 19: pestaña y regreso", () => {
  for (const [label, user] of [["visitante", PEOPLE.visitor], ["prestador", PEOPLE.provider], ["administrador", PEOPLE.admin]] as const) {
    // D-290: prestador y administrador no tienen la pestaña Mi bitácora (opción de visitante).
    if (user !== PEOPLE.visitor) {
      test(`${label}: la barra inferior no tiene la pestaña Mi bitácora (D-290)`, async ({ page }) => {
        await open(page, user, "/");
        await expect(page.getByTestId("bottom-nav")).toBeVisible();
        await expect(page.getByTestId("bottom-nav").getByRole("link", { name: "Mi bitácora" })).toHaveCount(0);
        await expect(page.getByTestId("bottom-nav").locator("a[href='/bitacora']")).toHaveCount(0);
      });
      continue;
    }
    test(`${label}: la pestaña Mi bitácora queda marcada y lleva a la lista`, async ({ page }) => {
      const id = await mark(user, await placeOf("Mirador ficticio"));
      const tab = page.getByTestId("bottom-nav").getByRole("link", { name: "Mi bitácora" });
      await open(page, user, "/bitacora");
      await expect(tab).toHaveAttribute("aria-current", "page");
      await page.getByRole("link", { name: /Mirador ficticio/ }).click();
      await expect(page).toHaveURL(new RegExp(`/bitacora/${id}$`));
      await expect(tab).toHaveAttribute("aria-current", "page");
      await page.getByRole("link", { name: "Volver a mi bitácora" }).click();
      await expect(page).toHaveURL(/\/bitacora$/);
      await open(page, user, "/");
      await tab.click();
      await expect(page).toHaveURL(/\/bitacora$/);
    });
  }
});

const hostile = "<img src=x onerror=alert(1)>";
test("criterio 20: los nombres se ven como texto literal", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss(); });
  const municipality = await addMunicipality(owner, `Municipio ${hostile}`);
  const id = await mark(PEOPLE.visitor, await placeOf(`Lugar ${hostile}`, municipality));
  for (const path of ["/bitacora", `/bitacora/${id}`]) {
    await open(page, PEOPLE.visitor, path);
    await expect(main(page)).toContainText(`Lugar ${hostile}`);
    await expect(main(page)).toContainText(`Municipio ${hostile}`);
    await expect(main(page).locator("img[src='x']")).toHaveCount(0);
  }
  expect(dialogs).toEqual([]);
});

const long = "L".repeat(100);
const overflow = (page: Page) => page.evaluate(() => {
  const root = document.documentElement;
  const inner = [...document.querySelectorAll<HTMLElement>("main *")].filter((el) => el.getBoundingClientRect().right > root.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1);
  return { page: root.scrollWidth - root.clientWidth, inner: inner.length };
});
for (const [label, user, tabs] of [["visitante", PEOPLE.visitor, 4], ["prestador", PEOPLE.provider, 4], ["administrador", PEOPLE.admin, 4]] as const) {
  test(`criterio 21: a 320 x 568 como ${label} no hay desbordamiento horizontal`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const municipality = await addMunicipality(owner, `M${long.slice(1)}`);
    const id = await mark(user, await placeOf(`P${long.slice(1)}`, municipality));
    await open(page, user, "/bitacora");
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId("bottom-nav").getByRole("link")).toHaveCount(tabs);
    expect(await overflow(page)).toEqual({ page: 0, inner: 0 });
    await cards(page).first().click();
    await expect(page).toHaveURL(new RegExp(`/bitacora/${id}$`));
    await expect(button(page, "Quitar lugar")).toBeVisible();
    expect(await overflow(page)).toEqual({ page: 0, inner: 0 });
    await button(page, "Quitar lugar").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    expect(await overflow(page)).toEqual({ page: 0, inner: 0 });
    await button(dialog, "Cancelar").click();
    await expect(dialog).toHaveCount(0);
    await button(page, "Quitar lugar").click();
    await button(page.getByRole("alertdialog"), "Confirmar").click();
    await expect(page).toHaveURL(/\/bitacora$/);
  });
}

// Colores de texto, fondo, borde, sombra y contorno de lo que está dentro de la pantalla (criterio 22).
async function paletteViolations(page: Page): Promise<string[]> {
  const values = await page.locator("[data-testid=travel-log-screen], [data-testid=travel-log-screen] *").evaluateAll((elements) => {
    const out: string[] = [];
    for (const el of elements) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === "none" || (rect.width === 0 && rect.height === 0)) continue;
      const tag = el.tagName.toLowerCase();
      const props = [style.color, style.backgroundColor, style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor, style.outlineColor, style.textDecorationColor];
      for (const value of props) out.push(`${tag} ${value}`);
      if (style.boxShadow !== "none") for (const match of style.boxShadow.match(/rgba?\([^)]*\)/g) ?? []) out.push(`${tag} shadow ${match}`);
    }
    return out;
  });
  const palette = new Set(["#659287", "#3F6B5F", "#88BDA4", "#B1D3B9", "#E6F2DD", "#C1FF72", "#1F3A33", "#FFFFFF", "transparent"]);
  const hex = (css: string) => {
    const match = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!match) return css;
    if (match[4] !== undefined && Number(match[4]) === 0) return "transparent";
    return "#" + [match[1], match[2], match[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  };
  return values.filter((entry) => !palette.has(hex(entry.slice(entry.indexOf("rgb")))));
}

test("criterio 22: solo los colores de la paleta en cada estado", async ({ page }) => {
  const id = await mark(PEOPLE.visitor, await placeOf("Mirador ficticio"));
  await seedPhoto(id, 1);
  await open(page, PEOPLE.visitor, "/bitacora");
  await expect(cards(page)).toHaveCount(1);
  expect(await paletteViolations(page)).toEqual([]);
  await cards(page).first().focus();
  await page.keyboard.press("Shift");
  expect(await paletteViolations(page)).toEqual([]);
  await cards(page).first().hover();
  expect(await paletteViolations(page)).toEqual([]);

  await cards(page).first().click();
  await expect(button(page, "Quitar lugar")).toBeVisible();
  expect(await paletteViolations(page)).toEqual([]);
  await button(page, "Quitar lugar").focus();
  await page.keyboard.press("Shift");
  expect(await paletteViolations(page)).toEqual([]);
  await button(page, "Quitar lugar").hover();
  expect(await paletteViolations(page)).toEqual([]);
  await button(page, "Quitar lugar").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  expect(await paletteViolations(page)).toEqual([]);
  await button(dialog, "Confirmar").hover();
  expect(await paletteViolations(page)).toEqual([]);
  await button(dialog, "Confirmar").focus();
  await page.keyboard.press("Shift");
  expect(await paletteViolations(page)).toEqual([]);

  // Deshabilitado: la petición queda en curso.
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**${API}/entries/${id}?*`, async (route) => { await held; await route.fulfill({ status: 500, contentType: "application/problem+json", body: "{}" }); });
  await button(dialog, "Confirmar").click();
  await expect(button(dialog, "Confirmar")).toBeDisabled();
  expect(await paletteViolations(page)).toEqual([]);
  release();
  await expect(main(page).getByRole("alert")).toBeVisible();
  expect(await paletteViolations(page)).toEqual([]);
});
