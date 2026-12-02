import { expect, type APIRequestContext, type Locator, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { miniappTexts } from "@/miniapp/texts";
import { ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld, type MapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";

// F050, criterios 1, 3, 5, 7, 9, 12, 13, 17, 19, 20b y 22 a 24 de contracts/F050.md (Mini App con `Telegram.WebApp` simulado
// y el almacén en memoria del servidor de pruebas). Solo se usan imágenes ficticias.
const API = "/api/v1/me/travel-log";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00];
const jpeg = (size: number) => { const bytes = Buffer.alloc(size); Buffer.from(JPEG_HEAD).copy(bytes); return bytes; };
const pngOf = (size: number) => Buffer.concat([PNG, Buffer.alloc(size - PNG.length)]);
const T = {
  alt: "Foto privada de este lugar",
  fail: "No pudimos subir la foto. Inténtalo de nuevo.",
  expired: "La subida venció o no está disponible. Vuelve a elegir la foto.",
  limit: "Cada lugar admite hasta 5 fotos.",
  full: "Ya tienes 5 fotos en este lugar. Quita una para subir otra.",
  invalid: "Elige una imagen JPEG o PNG de hasta 5 MB.",
  quota: "Se alcanzó la cuota de fotos de la bitácora.",
  unreadable: "No pudimos mostrar esta foto.",
  reminder: "Si subes una foto en la que aparece otra persona, debes contar con su autorización.",
  confirm: "¿Quieres quitar esta foto de tu bitácora?",
};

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

async function open(page: Page, user: number, path: string, initData?: string) {
  const data = initData ?? signInitData({ userId: user });
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(data)}, ready() {} } };` }));
  await page.goto(path);
}
const main = (page: Page) => page.getByTestId("travel-log-screen");
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });
const picker = (page: Page) => page.getByLabel("Subir una foto");
const counter = (page: Page) => main(page).getByText(/de 5 fotos/);
const count = async (table: string) => Number((await owner.query(`select count(*) from app.${table}`)).rows[0].count);

async function entryOf(name: string, user: number = PEOPLE.visitor) {
  const listingId = (await addPlace(owner, world, { name, kind: "attraction" })).listingId;
  const account = (await owner.query("select id from app.accounts where telegram_user_id = $1", [user])).rows[0].id;
  return (await owner.query("insert into app.travel_log_entries (account_id, listing_id, created_at) values ($1, $2, '2026-12-01T15:00:00Z') returning id", [account, listingId])).rows[0].id as string;
}

// Sube una foto con la propia API (reserva, PUT al almacén y registro) para dejar el lugar con fotos reales.
async function apiUpload(request: APIRequestContext, entryId: string, bytes: Buffer = PNG, contentType = "image/png") {
  const headers = tma(signInitData({ userId: PEOPLE.visitor }));
  const ticket = await (await request.post(`${API}/entries/${entryId}/photo-uploads`, { headers, data: { fileName: "a", sizeBytes: bytes.length, contentType } })).json();
  expect((await request.put(ticket.uploadUrl, { headers: { "Content-Type": contentType }, data: bytes })).status()).toBe(200);
  const registered = await request.post(`${API}/entries/${entryId}/photos`, { headers, data: { uploadId: ticket.uploadId } });
  expect(registered.status()).toBe(201);
  return (await registered.json()) as { id: string };
}

const file = (buffer: Buffer, mimeType: string, name = "foto") => ({ name, mimeType, buffer });
const apiCalls = (page: Page) => {
  const calls: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/") && !path.startsWith("/api/health")) calls.push(`${request.method()} ${path}`);
  });
  return calls;
};

test.describe("criterio 1: subir una foto", () => {
  test("PNG y JPEG: reserva, PUT, registro, foto visible, contador y lista", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    const calls = apiCalls(page);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(counter(page)).toContainText("0 de 5 fotos");
    await picker(page).setInputFiles(file(PNG, "image/png", "foto.png"));
    const photo = page.getByRole("img", { name: T.alt });
    await expect(photo).toBeVisible();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(counter(page)).toContainText("1 de 5 fotos");
    const order = calls.filter((call) => call.startsWith("POST") || call.startsWith("PUT")).map((call) => call.replace(/[0-9a-f-]{36}/g, "{id}"));
    expect(order.slice(0, 3)).toEqual([`POST ${API}/entries/{id}/photo-uploads`, expect.stringMatching(/^PUT \/api\/test-storage\/upload\//), `POST ${API}/entries/{id}/photos`]);
    await picker(page).setInputFiles(file(jpeg(300), "image/jpeg", "foto.jpg"));
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(2);
    await expect(counter(page)).toContainText("2 de 5 fotos");
    await page.getByRole("link", { name: "Volver a mi bitácora" }).click();
    await expect(main(page).getByText(/2 fotos/)).toBeVisible();
  });

  test("la lista dice 1 foto con una sola", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    await apiUpload(request, id);
    await open(page, PEOPLE.visitor, "/bitacora");
    await expect(main(page).getByText(/· 1 foto$/)).toBeVisible();
  });
});

test.describe("criterio 3: fallos al subir", () => {
  test("el PUT con 500 o con la red caída muestra el mensaje y no registra nada", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await page.route("**/api/test-storage/upload/**", (route) => route.fulfill({ status: 500 }));
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(main(page).getByRole("alert")).toHaveText(T.fail);
    await page.unroute("**/api/test-storage/upload/**");
    await page.route("**/api/test-storage/upload/**", (route) => route.abort());
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(main(page).getByRole("alert")).toHaveText(T.fail);
    expect(await count("travel_log_photos")).toBe(0);
    await expect(counter(page)).toContainText("0 de 5 fotos");
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(0);
  });

  test("si el registro responde 404 upload_not_found muestra el detalle de la API", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await page.route(`**${API}/entries/${id}/photos`, (route) => route.fulfill({ status: 404, contentType: "application/problem+json", body: JSON.stringify({ code: "upload_not_found", status: 404, title: "Subida no disponible", detail: T.expired }) }));
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(main(page).getByRole("alert")).toHaveText(T.expired);
    expect(await count("travel_log_photos")).toBe(0);
    await expect(counter(page)).toContainText("0 de 5 fotos");
  });
});

test.describe("criterio 5: máximo de 5 por lugar", () => {
  test("con 5 fotos muestra el texto, deshabilita el selector y al quitar una lo habilita", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    for (let i = 0; i < 5; i++) await apiUpload(request, id);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(counter(page)).toContainText("5 de 5 fotos");
    await expect(main(page).getByText(T.full, { exact: true })).toBeVisible();
    await expect(picker(page)).toBeDisabled();
    await button(page, "Quitar foto").first().click();
    await button(page.getByRole("alertdialog"), "Confirmar").click();
    await expect(counter(page)).toContainText("4 de 5 fotos");
    await expect(main(page).getByText(T.full, { exact: true })).toHaveCount(0);
    await expect(picker(page)).toBeEnabled();
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(counter(page)).toContainText("5 de 5 fotos");
  });

  test("si otra pestaña agregó una foto antes, muestra el mensaje de la API con role alert", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    for (let i = 0; i < 4; i++) await apiUpload(request, id);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(counter(page)).toContainText("4 de 5 fotos");
    await apiUpload(request, id);
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(main(page).getByRole("alert")).toHaveText(T.limit);
    expect(await count("travel_log_photos")).toBe(5);
  });
});

test.describe("criterios 7 y 9: archivos no admitidos y tamaño", () => {
  for (const [name, mime] of [["nota.txt", "text/plain"], ["doc.pdf", "application/pdf"], ["anim.gif", "image/gif"]]) {
    test(`un archivo ${mime} se rechaza en la pantalla sin pedir nada`, async ({ page }) => {
      const id = await entryOf("Mirador ficticio");
      await open(page, PEOPLE.visitor, `/bitacora/${id}`);
      await expect(counter(page)).toBeVisible();
      const calls = apiCalls(page);
      await picker(page).setInputFiles(file(Buffer.from("contenido ficticio"), mime, name));
      await expect(main(page).getByRole("alert")).toHaveText(T.invalid);
      await page.waitForTimeout(300);
      expect(calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
    });
  }

  test("una imagen de más de 5 MB se rechaza sin reserva y una de 5 000 000 bytes sube bien", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(counter(page)).toBeVisible();
    const calls = apiCalls(page);
    await picker(page).setInputFiles(file(jpeg(5_000_001), "image/jpeg"));
    await expect(main(page).getByRole("alert")).toHaveText(T.invalid);
    await page.waitForTimeout(300);
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
    await picker(page).setInputFiles(file(jpeg(5_000_000), "image/jpeg"));
    await expect(counter(page)).toContainText("1 de 5 fotos", { timeout: 30_000 });
    expect(Number((await owner.query("select size_bytes from app.travel_log_photos")).rows[0].size_bytes)).toBe(5_000_000);
  });
});

test.describe("criterio 12: cuota de la bitácora", () => {
  test("al superarla muestra el mensaje y no aparece ninguna foto nueva", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    await apiUpload(request, id, jpeg(5_000_000), "image/jpeg");
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(counter(page)).toContainText("1 de 5 fotos");
    await picker(page).setInputFiles(file(pngOf(100_001), "image/png"));
    await expect(main(page).getByRole("alert")).toHaveText(T.quota);
    await expect(counter(page)).toContainText("1 de 5 fotos");
    expect(await count("travel_log_photos")).toBe(1);
  });
});

test.describe("criterio 13: quitar una foto", () => {
  test("Cancelar la deja y Confirmar la quita; un doble toque envía una sola petición", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    const photo = await apiUpload(request, id);
    await apiUpload(request, id);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(2);
    await button(page, "Quitar foto").first().click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText(T.confirm, { exact: true })).toBeVisible();
    await button(dialog, "Cancelar").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(2);
    expect(await count("travel_log_photos")).toBe(2);
    const headers = tma(signInitData({ userId: PEOPLE.visitor }));
    expect((await request.get(`${API}/entries/${id}/photos/${photo.id}`, { headers })).status()).toBe(200);

    const deletes: string[] = [];
    page.on("request", (r) => { if (r.method() === "DELETE") deletes.push(r.url()); });
    await button(page, "Quitar foto").first().click();
    await button(page.getByRole("alertdialog"), "Confirmar").dblclick();
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(1);
    await expect(counter(page)).toContainText("1 de 5 fotos");
    expect(deletes).toHaveLength(1);
    expect(await count("travel_log_photos")).toBe(1);
    expect((await request.get(`${API}/entries/${id}/photos/${photo.id}`, { headers })).status()).toBe(404);
  });
});

test.describe("criterio 17: la foto se lee con sesión", () => {
  test("la petición lleva Authorization y si falla se ve el mensaje en lugar de una imagen rota", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    const photo = await apiUpload(request, id);
    const seen: Array<string | undefined> = [];
    page.on("request", (r) => { if (r.url().includes(`/photos/${photo.id}`)) seen.push(r.headers().authorization); });
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(page.getByRole("img", { name: T.alt })).toBeVisible();
    expect(seen.length).toBeGreaterThan(0);
    for (const header of seen) expect(header).toMatch(/^tma /);
    await page.route(`**${API}/entries/${id}/photos/${photo.id}`, (route) => route.fulfill({ status: 500 }));
    await page.reload();
    await expect(main(page).getByText(T.unreadable, { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(0);
  });
});

test.describe("criterio 19: recordatorio sobre otras personas", () => {
  test("se ve antes de elegir un archivo, sin casilla, también con 5 de 5 y a 320 px", async ({ page, request }) => {
    const id = await entryOf("Mirador ficticio");
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    const note = main(page).getByText(T.reminder, { exact: true });
    await expect(note).toBeVisible();
    const noteId = await note.getAttribute("id");
    expect(noteId).toBeTruthy();
    await expect(picker(page)).toHaveAttribute("aria-describedby", noteId!);
    await expect(main(page).getByRole("checkbox")).toHaveCount(0);
    await expect(main(page).getByRole("switch")).toHaveCount(0);
    await expect(main(page).locator("input:not([type=file])")).toHaveCount(0);
    for (let i = 0; i < 4; i++) await apiUpload(request, id);
    await page.reload();
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(counter(page)).toContainText("5 de 5 fotos");
    await expect(main(page).getByText(T.reminder, { exact: true })).toBeVisible();
  });
});

test.describe("criterio 20b: sesión vencida", () => {
  test("con initData vencido muestra el mensaje y no escribe nada", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    const calls = apiCalls(page);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`, signInitData({ userId: PEOPLE.visitor, authDate: Math.floor(Date.now() / 1000) - 3 * 86_400 }));
    await expect(main(page).getByText(miniappTexts.sessionExpired, { exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual([]);
    expect(await count("travel_log_photos")).toBe(0);
    expect(await count("travel_log_photo_uploads")).toBe(0);
  });

  test("si la sesión vence al subir, muestra el mensaje y no registra nada", async ({ page }) => {
    const id = await entryOf("Mirador ficticio");
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await page.route(`**${API}/entries/${id}/photo-uploads`, (route) => route.fulfill({ status: 401, contentType: "application/problem+json", body: JSON.stringify({ code: "unauthenticated" }) }));
    await picker(page).setInputFiles(file(PNG, "image/png"));
    await expect(main(page).getByText(miniappTexts.sessionExpired, { exact: true })).toBeVisible();
    expect(await count("travel_log_photos")).toBe(0);
  });
});

const overflow = (page: Page) => page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, inner: Math.max(0, ...[...document.querySelectorAll("[data-testid=travel-log-screen] *")].map((el) => el.getBoundingClientRect().right - document.documentElement.clientWidth)) }));

test.describe("criterio 22: 320 px", () => {
  test("5 fotos y nombre de 100 caracteres sin desbordamiento", async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const id = await entryOf("N".repeat(100));
    for (let i = 0; i < 5; i++) await apiUpload(request, id);
    await open(page, PEOPLE.visitor, `/bitacora/${id}`);
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(5);
    const first = page.getByRole("img", { name: T.alt }).first();
    await expect.poll(() => first.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    expect((await overflow(page)).page).toBe(0);
    expect((await overflow(page)).inner).toBeLessThanOrEqual(0);
    for (const element of [picker(page), main(page).getByText(T.reminder, { exact: true }), button(page, "Quitar foto").last()]) {
      await element.scrollIntoViewIfNeeded();
      await expect(element).toBeVisible();
    }
    const widths = await page.getByRole("img", { name: T.alt }).evaluateAll((images) => images.map((img) => img.getBoundingClientRect().width <= (img.parentElement as HTMLElement).getBoundingClientRect().width + 0.5));
    expect(widths.every(Boolean)).toBe(true);
    await button(page, "Quitar foto").last().click();
    const dialog = page.getByRole("alertdialog");
    await dialog.scrollIntoViewIfNeeded();
    await expect(button(dialog, "Cancelar")).toBeVisible();
    await expect(button(dialog, "Confirmar")).toBeVisible();
    expect((await overflow(page)).page).toBe(0);
    await button(dialog, "Confirmar").click();
    await expect(page.getByRole("img", { name: T.alt })).toHaveCount(4);
  });
});

// Colores de texto, fondo, borde, sombra y contorno dentro de la pantalla (criterio 23).
async function paletteViolations(page: Page): Promise<string[]> {
  const values = await page.locator("[data-testid=travel-log-screen], [data-testid=travel-log-screen] *").evaluateAll((elements) => {
    const out: string[] = [];
    for (const el of elements) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === "none" || (rect.width === 0 && rect.height === 0)) continue;
      const tag = el.tagName.toLowerCase();
      for (const value of [style.color, style.backgroundColor, style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor, style.outlineColor, style.textDecorationColor]) out.push(`${tag} ${value}`);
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

test("criterio 23: solo los colores de la paleta en cada estado", async ({ page, request }) => {
  const id = await entryOf("Mirador ficticio");
  for (let i = 0; i < 5; i++) await apiUpload(request, id);
  await open(page, PEOPLE.visitor, `/bitacora/${id}`);
  await expect(page.getByRole("img", { name: T.alt })).toHaveCount(5);
  expect(await paletteViolations(page)).toEqual([]);
  const quit = button(page, "Quitar foto").first();
  await quit.focus();
  await page.keyboard.press("Shift");
  expect(await paletteViolations(page)).toEqual([]);
  await quit.hover();
  expect(await paletteViolations(page)).toEqual([]);
  await quit.click();
  const dialog = page.getByRole("alertdialog");
  expect(await paletteViolations(page)).toEqual([]);
  await button(dialog, "Confirmar").hover();
  expect(await paletteViolations(page)).toEqual([]);
  await button(dialog, "Confirmar").focus();
  await page.keyboard.press("Shift");
  expect(await paletteViolations(page)).toEqual([]);
  await button(dialog, "Cancelar").click();
  // Selector deshabilitado con 5 fotos y mensaje de error.
  expect(await paletteViolations(page)).toEqual([]);
  await page.route(`**${API}/entries/${id}/photos/*?*`, (route) => route.fulfill({ status: 500, contentType: "application/problem+json", body: "{}" }));
  await button(page, "Quitar foto").first().click();
  await button(page.getByRole("alertdialog"), "Confirmar").click();
  await expect(main(page).getByRole("alert")).toBeVisible();
  expect(await paletteViolations(page)).toEqual([]);
  await page.unroute(`**${API}/entries/${id}/photos/*?*`);
  await page.route("**/api/test-storage/upload/**", (route) => route.fulfill({ status: 500 }));
  await button(page, "Quitar foto").first().click();
  await button(page.getByRole("alertdialog"), "Confirmar").click();
  await expect(counter(page)).toContainText("4 de 5 fotos");
  await picker(page).setInputFiles(file(PNG, "image/png"));
  await expect(main(page).getByRole("alert")).toHaveText(T.fail);
  expect(await paletteViolations(page)).toEqual([]);
  await picker(page).focus();
  expect(await paletteViolations(page)).toEqual([]);
});

test("criterio 24: teclado, texto alternativo y mensajes con role alert", async ({ page, request }) => {
  const id = await entryOf("Mirador ficticio");
  await apiUpload(request, id);
  await open(page, PEOPLE.visitor, `/bitacora/${id}`);
  const photo = page.getByRole("img", { name: T.alt });
  await expect(photo).toBeVisible();
  const reached = new Set<string>();
  for (let i = 0; i < 12 && reached.size < 2; i++) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => { const el = document.activeElement as HTMLElement | null; return el?.id === "travel-log-upload" ? "picker" : (el?.textContent ?? "").trim() === "Quitar foto" ? "quit" : ""; });
    if (label) reached.add(label);
  }
  expect([...reached].sort()).toEqual(["picker", "quit"]);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await button(dialog, "Cancelar").focus();
  await expect(button(dialog, "Cancelar")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(dialog, "Confirmar")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("img", { name: T.alt })).toHaveCount(0);
  await picker(page).setInputFiles(file(Buffer.from("x"), "text/plain", "a.txt"));
  await expect(main(page).getByRole("alert")).toHaveText(T.invalid);
});
