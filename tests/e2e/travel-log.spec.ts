import { expect, test } from "@playwright/test";
import { ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";

const owner = ownerPool();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test.afterAll(async () => {
  await resetDb(owner);
  await owner.end();
});

test("bitácora: navegar, subir y ver una foto privada y quitar el lugar con confirmación", async ({ page, request }) => {
  await resetDb(owner);
  const world = await seedMapWorld(owner);
  const { listingId } = await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" });
  const data = signInitData({ userId: PEOPLE.visitor });
  const created = await request.post("/api/v1/me/travel-log/entries", { headers: tma(data), data: { listingId } });
  expect(created.status()).toBe(201);
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.Telegram = {WebApp: {initData: ${JSON.stringify(data)}, ready() {}}};`,
  }));
  await page.goto("/");
  await page.getByRole("navigation").getByRole("link", { name: "Mi bitácora" }).click();
  await page.getByRole("link", { name: /Mirador ficticio/ }).click();
  await expect(page.getByRole("heading", { name: "Mirador ficticio" })).toBeVisible();
  await page.getByLabel("Subir una foto").setInputFiles({ name: "foto.png", mimeType: "image/png", buffer: png });
  const photo = page.getByRole("img", { name: "Foto privada de este lugar" });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Quitar lugar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(photo).toBeVisible();
  await page.getByRole("button", { name: "Quitar lugar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirmar" }).click();
  await expect(page.getByText(/Tu bitácora está vacía/)).toBeVisible();
});
