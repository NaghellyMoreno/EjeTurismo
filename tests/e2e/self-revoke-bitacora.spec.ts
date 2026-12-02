import { expect, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { createAccount, PERSON_PRINCIPAL } from "../factories/accounts";
import { NOTICE_VERSION, ownerPool, resetDb } from "../helpers/db";
import { PEOPLE } from "../helpers/map";
import { APPROVED_TEXTS, CANCELLED_TEXT, REVOKED_TEXT, seedLog, seedWorld } from "../helpers/self-revoke-log";
import { signInitData, tma } from "../helpers/telegram";

// F053, criterios 10, 11, 12, 16 y 21 de contracts/F053.md: la revocación desde la pestaña Cuenta de la Mini App y la bitácora, con `Telegram.WebApp` simulado.
// Solo pantalla y la respuesta de la API: las filas y los archivos del almacén (que vive en el proceso del servidor) se prueban en tests/integration/self-revoke-bitacora.test.ts.
const T7 = "Tu bitácora está vacía. Agrega un lugar a tu bitácora desde el bot.";
const PRINCIPAL_TEXT = "Eres el administrador principal, por eso no puedes revocar tu autorización. No se borró ni se cambió nada";
const PLACES = ["Mirador ficticio", "Cascada ficticia"];

let owner: Pool;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/bitacora", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(async () => { await resetDb(owner); await owner.end(); });

async function seed(users: number[]) {
  await resetDb(owner);
  const listings = await seedWorld(owner);
  await createAccount(owner, PERSON_PRINCIPAL, "Principal Ficticio");
  for (const id of users) await seedLog(owner, id, listings, new Date(Date.now() - 20 * 60 * 1000));
}

async function open(page: Page, user: number, path = "/") {
  await page.unroute("https://telegram.org/js/telegram-web-app.js").catch(() => undefined);
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(signInitData({ userId: user }))}, ready() {} } };` }));
  await page.goto(path);
}
async function toRevoke(page: Page, user: number) {
  await open(page, user);
  await page.getByTestId("nav-cuenta").click();
  await expect(page.getByTestId("account-title")).toBeVisible();
  await page.getByTestId("self-revoke-button").click();
}
const yes = (page: Page) => page.getByTestId("self-revoke-yes");
const no = (page: Page) => page.getByTestId("self-revoke-no");
async function expectPlaces(page: Page, user: number) {
  await open(page, user, "/bitacora");
  const screen = page.getByTestId("travel-log-screen");
  await expect(screen).toContainText("Mirador ficticio");
  await expect(screen).toContainText("2 fotos");
  await expect(screen).toContainText("Cascada ficticia");
  await expect(screen).toContainText("1 foto");
}

test.describe("criterios 11 y 12: cuenta sin rol con bitácora", () => {
  test.beforeEach(() => seed([PEOPLE.visitor]));

  test("11: la confirmación muestra T1 con 'Sí, revocar' y 'Cancelar'", async ({ page }) => {
    await toRevoke(page, PEOPLE.visitor);
    await expect(page.getByTestId("self-revoke-confirm")).toHaveText(APPROVED_TEXTS.T1);
    await expect(yes(page)).toHaveText("Sí, revocar");
    await expect(no(page)).toHaveText("Cancelar");
  });

  test("12: cancelar muestra el texto exacto y /bitacora sigue mostrando los lugares con su número de fotos", async ({ page }) => {
    await toRevoke(page, PEOPLE.visitor);
    await no(page).click();
    await expect(page.getByTestId("flash")).toHaveText(CANCELLED_TEXT);
    await expect(page.getByTestId("self-revoke-confirm")).toHaveCount(0);
    await expectPlaces(page, PEOPLE.visitor);
  });

  test("12 y 10: confirmar muestra M03 y la sesión queda sin cuenta; al aceptar de nuevo, /bitacora está vacía", async ({ page, request }) => {
    await toRevoke(page, PEOPLE.visitor);
    const [response] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/v1/consents/revocations")), yes(page).click()]);
    expect(response.status()).toBe(200);
    const result = (await response.json()) as { message: string };
    expect(result.message).toBe(REVOKED_TEXT);
    await expect(page.getByTestId("self-revoke-done")).toHaveText(result.message);
    const headers = tma(signInitData({ userId: PEOPLE.visitor }));
    const next = await request.get("/api/v1/me/travel-log", { headers });
    expect(next.status()).toBe(403);
    expect(["consent_required", "forbidden"]).toContain((await next.json()).code);
    // Criterio 10: acepta de nuevo el aviso vigente y abre /bitacora.
    const accepted = await request.post("/api/v1/consents", { headers, data: { noticeVersion: NOTICE_VERSION, accepted: true } });
    expect(accepted.status()).toBe(201);
    await open(page, PEOPLE.visitor, "/bitacora");
    await expect(page.getByTestId("travel-log-screen")).toContainText(T7);
    const text = await page.locator("body").innerText();
    for (const place of PLACES) expect(text).not.toContain(place);
  });
});

test.describe("criterio 21: prestador con bitácora", () => {
  test("la confirmación es T2 y al confirmar muestra M03", async ({ page }) => {
    await seed([PEOPLE.provider]);
    await toRevoke(page, PEOPLE.provider);
    await expect(page.getByTestId("self-revoke-confirm")).toHaveText(APPROVED_TEXTS.T2);
    await yes(page).click();
    await expect(page.getByTestId("self-revoke-done")).toHaveText(REVOKED_TEXT);
  });
});

test.describe("criterio 16: administrador principal", () => {
  test("al confirmar ve el texto del 409 y su bitácora sigue en /bitacora", async ({ page }) => {
    await seed([PERSON_PRINCIPAL]);
    await toRevoke(page, PERSON_PRINCIPAL);
    await yes(page).click();
    await expect(page.getByTestId("flash")).toHaveText(PRINCIPAL_TEXT);
    await expectPlaces(page, PERSON_PRINCIPAL);
  });
});
