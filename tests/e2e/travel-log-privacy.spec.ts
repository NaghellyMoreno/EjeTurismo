import { expect, type APIRequestContext, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { createAccount, createOldVersionAccount, OLD_NOTICE_VERSION } from "../factories/accounts";
import { ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld, type MapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";

// F051, criterios 8 a 12 de contracts/F051.md: la dirección de la foto y la Mini App de otra cuenta (V2), contra el servidor de pruebas.
const T = {
  empty: "Tu bitácora está vacía. Agrega un lugar a tu bitácora desde el bot.",
  loadFailed: "No pudimos cargar tu bitácora. Inténtalo de nuevo.",
};
const API = "/api/v1/me/travel-log";
const V2 = 900051002;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let owner: Pool;
let world: MapWorld;
let v1: { entry: string; photo: string; url: string };
let v2Entry: string;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/bitacora", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(async () => { await resetDb(owner); await owner.end(); });

const auth = (user: number) => tma(signInitData({ userId: user }));
async function seed(request: APIRequestContext) {
  await resetDb(owner);
  world = await seedMapWorld(owner);
  await createAccount(owner, V2, "Visitante Dos Ficticio");
  const mirador = (await addPlace(owner, world, { name: "Mirador ficticio de V1", kind: "attraction" })).listingId;
  const laguna = (await addPlace(owner, world, { name: "Laguna ficticia de V2", kind: "attraction" })).listingId;
  const headers = auth(PEOPLE.visitor);
  const entry = (await (await request.post(`${API}/entries`, { headers, data: { listingId: mirador } })).json()).id as string;
  const ticket = await (await request.post(`${API}/entries/${entry}/photo-uploads`, { headers, data: { fileName: "foto.png", contentType: "image/png", sizeBytes: png.length } })).json();
  expect((await request.put(ticket.uploadUrl, { headers: { "Content-Type": "image/png" }, data: png })).status()).toBe(200);
  const photo = (await (await request.post(`${API}/entries/${entry}/photos`, { headers, data: { uploadId: ticket.uploadId } })).json()).id as string;
  const url = (await (await request.get(`${API}/entries/${entry}`, { headers })).json()).photos[0].url as string;
  v1 = { entry, photo, url };
  v2Entry = (await (await request.post(`${API}/entries`, { headers: auth(V2), data: { listingId: laguna } })).json()).id as string;
}
test.beforeEach(async ({ request }) => { await seed(request); });

async function open(page: Page, user: number, path: string) {
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(signInitData({ userId: user }))}, ready() {} } };` }));
  await page.goto(path);
}
const main = (page: Page) => page.getByTestId("travel-log-screen");
const notImage = (response: { headers(): Record<string, string> }) => {
  expect(response.headers()["content-type"] ?? "").not.toMatch(/^image\//);
  expect(response.headers().location).toBeUndefined();
};

test.describe("criterio 8: la dirección de la foto", () => {
  test("sin sesión 401, con V2 403, con el aviso anterior 403 consent_required y con V1 200", async ({ request }) => {
    expect(v1.url).toContain(`${API}/entries/${v1.entry}/photos/${v1.photo}`);
    const anonymous = await request.get(v1.url);
    expect(anonymous.status()).toBe(401);
    notImage(anonymous);
    expect(await anonymous.text()).not.toMatch(/blob\.vercel|X-Amz|token=/i);
    const other = await request.get(v1.url, { headers: auth(V2) });
    expect(other.status()).toBe(403);
    notImage(other);
    expect(await other.text()).not.toMatch(/blob\.vercel|X-Amz|token=/i);
    const own = await request.get(v1.url, { headers: auth(PEOPLE.visitor) });
    expect(own.status()).toBe(200);
    expect(own.headers()["content-type"]).toBe("image/png");
    expect(Buffer.compare(await own.body(), png)).toBe(0);
    // Aviso anterior: se deja a V1 con una versión que ya no es la vigente.
    await createOldVersionAccount(owner, 900051099);
    await owner.query("update app.accounts set consent_notice_version = $1 where telegram_user_id = $2", [OLD_NOTICE_VERSION, PEOPLE.visitor]);
    const stale = await request.get(v1.url, { headers: auth(PEOPLE.visitor) });
    expect(stale.status()).toBe(403);
    expect((await stale.json()).code).toBe("consent_required");
    notImage(stale);
  });
});

test.describe("criterio 9: rutas exactas", () => {
  test("las rutas del almacén y con extensión no sirven la imagen; la ruta de la API exige la sesión de la dueña", async ({ request }) => {
    const { entry: e, photo: f } = v1;
    const checks: [string, Record<string, string> | undefined, number][] = [
      [`/travel-log/${e}/${f}.png`, undefined, 404],
      [`/api/v1/travel-log/${e}/${f}.png`, undefined, 404],
      [`${API}/entries/${e}/photos/${f}.png`, auth(PEOPLE.visitor), 404],
      [`${API}/entries/${e}/photos/${f}`, auth(V2), 403],
      [`${API}/entries/${e}/photos/${f}`, undefined, 401],
    ];
    for (const [path, headers, status] of checks) {
      const response = await request.get(path, { headers });
      expect(response.status(), path).toBe(status);
      notImage(response);
      expect(await response.text(), path).not.toMatch(/travel-log\/[0-9a-f-]{36}\//);
    }
    // El nombre del almacén nunca aparece en el cuerpo de la lista ni del detalle de V1.
    for (const path of [API, `${API}/entries/${e}`]) expect(await (await request.get(path, { headers: auth(PEOPLE.visitor) })).text(), path).not.toMatch(/travel-log\/[0-9a-f-]{36}\//);
  });
});

test.describe("criterios 10 a 12: Mini App de V2", () => {
  test("criterio 10: la lista de V2 muestra solo su lugar y nada de V1", async ({ page }) => {
    await owner.query("delete from app.travel_log_entries where id = $1", [v2Entry]);
    await open(page, V2, "/bitacora");
    await expect(main(page)).toContainText(T.empty);
    expect(await main(page).innerText()).toContain(T.empty);
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/Mirador ficticio de V1|Municipio Ficticio Mapa|1 foto|2026/);
  });

  test("criterio 11: el detalle de la entrada de V1 con V2 muestra el error de carga y la API responde 403", async ({ page }) => {
    const detail = page.waitForResponse((response) => response.url().endsWith(`${API}/entries/${v1.entry}`));
    await open(page, V2, `/bitacora/${v1.entry}`);
    expect((await detail).status()).toBe(403);
    await expect(main(page).getByRole("alert")).toHaveText(T.loadFailed);
    await expect(page.getByRole("button", { name: "Reintentar", exact: true })).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toContain("Mirador ficticio de V1");
    await expect(page.getByRole("button", { name: /subir|agregar foto/i })).toHaveCount(0);
    await expect(main(page).locator("img")).toHaveCount(0);
  });

  test("criterio 12: la entrada propia de V2 carga y nunca pide la foto de V1", async ({ page }) => {
    const requested: string[] = [];
    page.on("request", (request) => requested.push(new URL(request.url()).pathname));
    await open(page, V2, `/bitacora/${v2Entry}`);
    await expect(main(page).getByText("Laguna ficticia de V2")).toBeVisible();
    expect(requested.filter((path) => path.includes(v1.photo) || path.includes(v1.entry))).toEqual([]);
  });
});
