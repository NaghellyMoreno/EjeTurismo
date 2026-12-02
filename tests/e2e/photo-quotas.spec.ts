import { expect, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { photoTexts as t } from "@/lib/photo-texts";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, ESTABLISHMENT_ONE, MAPS_URL } from "../helpers/listing-data";
import { jpegBytes } from "../helpers/photo-data";
import { addPlace, PEOPLE, seedMapWorld, type MapWorld } from "../helpers/map";
import { signInitData, tma } from "../helpers/telegram";

// F052, criterios 5 y 8: cada cuota llena se muestra en su pantalla (M06 fichas, M18 bitácora) y la otra sigue aceptando fotos.
// El servidor de pruebas tiene 100 000 bytes para fichas y 5 100 000 para la bitácora; se llenan con filas sintéticas.
const API = "/api/v1/managed-listings";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.from(jpegBytes(300));
const ALT_TRAVEL = "Foto privada de este lugar";
const TRAVEL_QUOTA_TEXT = "Se alcanzó la cuota de fotos de la bitácora.";

let owner: Pool;
let world: MapWorld;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/fichas/x/fotos", "/bitacora", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(async () => { await resetDb(owner); await owner.end(); });
test.beforeEach(async () => {
  await resetDb(owner);
  world = await seedMapWorld(owner);
});

async function open(page: Page, user: number, path: string) {
  const data = signInitData({ userId: user });
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(data)}, ready() {} } };` }));
  await page.goto(path);
}
async function draft(request: import("@playwright/test").APIRequestContext, name: string) {
  const content = { name, municipalityId: world.municipalityId, categoryId: world.categoryId, establishmentTypeId: world.typeId, description: "Descripción ficticia.", schedule: "Todos los días de 8:00 a 17:00", contact: CONTACT, mapsUrl: MAPS_URL };
  const res = await request.post(API, { headers: tma(signInitData({ userId: PEOPLE.provider })), data: { kind: "establishment", content, confirmed: true } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  return { listingId: body.id as string, versionId: body.working.id as string };
}
async function entryOf(name: string) {
  const listingId = (await addPlace(owner, world, { name, kind: "attraction" })).listingId;
  const account = (await owner.query("select id from app.accounts where telegram_user_id = $1", [PEOPLE.visitor])).rows[0].id;
  return (await owner.query("insert into app.travel_log_entries (account_id, listing_id, created_at) values ($1, $2, '2026-12-01T15:00:00Z') returning id", [account, listingId])).rows[0].id as string;
}
async function syntheticTravelPhoto(entryId: string, size: number, position: number) {
  const id = (await owner.query("select gen_random_uuid() as id")).rows[0].id as string;
  const pathname = `travel-log/${entryId}/${id}.png`;
  await owner.query("insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, now() + interval '1 day', now())", [id, entryId, pathname, size]);
  await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, $5)", [id, entryId, pathname, size, position]);
}
const count = async (table: string, where = "true") => Number((await owner.query(`select count(*) from app.${table} where ${where}`)).rows[0].count);
const pickListing = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => page.getByTestId("photo-file").setInputFiles(file);
const pickTravel = (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => page.getByLabel("Subir una foto").setInputFiles(file);

test("5: con la cuota de fichas llena, M06 muestra el texto y M18 sigue aceptando fotos", async ({ page, request }) => {
  const target = await draft(request, ESTABLISHMENT_ONE);
  const filler = await draft(request, "Establecimiento Ficticio Dos");
  await owner.query("insert into app.listing_photos (version_id, blob_pathname, content_type, size_bytes, position) values ($1, 'listings/sintetica.jpg', 'image/jpeg', 100000, 1)", [filler.versionId]);
  expect(Number((await owner.query("select sum(size_bytes) as total from app.listing_photos")).rows[0].total)).toBe(100_000);
  await open(page, PEOPLE.provider, `/fichas/${target.listingId}/fotos`);
  await pickListing(page, { name: "foto.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff]) });
  await expect(page.getByTestId("photos-message")).toHaveText(t.quotaExceeded);
  expect(await count("listing_photos", `version_id = '${target.versionId}'`)).toBe(0);

  const entry = await entryOf("Mirador ficticio");
  await open(page, PEOPLE.visitor, `/bitacora/${entry}`);
  await pickTravel(page, { name: "foto.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: ALT_TRAVEL })).toBeVisible({ timeout: 30_000 });
  expect(await count("travel_log_photos")).toBe(1);
});

test("8: con la cuota de la bitácora llena, M18 muestra el texto y M06 sigue aceptando fotos", async ({ page, request }) => {
  const entry = await entryOf("Mirador ficticio");
  await syntheticTravelPhoto(entry, 5_000_000, 1);
  await syntheticTravelPhoto(entry, 100_000, 2);
  expect(Number((await owner.query("select sum(size_bytes) as total from app.travel_log_photos")).rows[0].total)).toBe(5_100_000);
  await open(page, PEOPLE.visitor, `/bitacora/${entry}`);
  await pickTravel(page, { name: "foto.png", mimeType: "image/png", buffer: PNG.subarray(0, 1) });
  await expect(page.getByTestId("travel-log-screen").getByRole("alert")).toHaveText(TRAVEL_QUOTA_TEXT);
  expect(await count("travel_log_photos")).toBe(2);

  const target = await draft(request, ESTABLISHMENT_ONE);
  await open(page, PEOPLE.provider, `/fichas/${target.listingId}/fotos`);
  await pickListing(page, { name: "foto.jpg", mimeType: "image/jpeg", buffer: JPEG });
  await expect(page.getByTestId("photos-counter")).toHaveText(t.counter(1));
  await expect(page.getByRole("img", { name: t.alt(1) })).toBeVisible();
  expect(await count("listing_photos", `version_id = '${target.versionId}'`)).toBe(1);
});
