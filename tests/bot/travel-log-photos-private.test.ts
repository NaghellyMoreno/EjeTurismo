import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXPLORE_START } from "@/bot/explore";
import { pack } from "@/bot/callback-ids";
import { getPublishedListingHandler, listMapMarkersHandler, listPublishedListingsHandler } from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { memoryStorage } from "@/server/storage";
import { createTestBot } from "../helpers/bot";
import { testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { A, addPlace, MUNICIPALITY_NAME, PEOPLE, seedMapWorld } from "../helpers/map";
import { callbackUpdate, signInitData, tma } from "../helpers/telegram";

// F050, criterio 15: la foto de la bitácora no aparece en la ficha, el mapa ni el bot, ni siquiera para su dueña.
type Button = { text: string; callback_data?: string };
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
let owner: Pool;
let listingId: string;
let photoId: string;
let pathname: string;
const t = createTestBot();
const storage = memoryStorage();
const deps: Deps = { db: () => t.db, config: () => testConfig(), now: () => new Date(), storage: () => storage };
const get = (user: number) => new Request("https://example.test/x", { headers: tma(signInitData({ userId: user })) });
const buttons = (): Button[] => ((t.messages().at(-1)!.payload.reply_markup as { inline_keyboard: Button[][] } | undefined)?.inline_keyboard ?? []).flat();
const press = (data: string) => t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
const data = (text: string) => buttons().find((button) => button.text === text)!.callback_data!;

beforeAll(() => { owner = ownerPool(); });
afterAll(async () => { await owner.end(); await t.db.destroy(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  const world = await seedMapWorld(owner);
  listingId = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction", coordinates: A })).listingId;
  const entry = (await owner.query("insert into app.travel_log_entries (account_id, listing_id) select id, $1 from app.accounts where telegram_user_id = $2 returning id", [listingId, PEOPLE.visitor])).rows[0].id as string;
  photoId = (await owner.query("select gen_random_uuid() as id")).rows[0].id as string;
  pathname = `travel-log/${entry}/${photoId}.png`;
  await owner.query("insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', 9, now() + interval '1 day', now())", [photoId, entry, pathname]);
  await owner.query("insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', 9, 1)", [photoId, entry, pathname]);
  storage.put(pathname, png, "image/png");
  t.clear();
});

describe("criterio 15: la foto de la bitácora es privada", () => {
  it("la ficha, la lista publicada y el mapa no incluyen la foto", async () => {
    const detail = await getPublishedListingHandler(deps)(get(PEOPLE.visitor), { params: Promise.resolve({ listingId }) });
    const list = await listPublishedListingsHandler(deps)(get(PEOPLE.visitor));
    const map = await listMapMarkersHandler(deps)(get(PEOPLE.visitor));
    for (const response of [detail, list, map]) {
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).toContain("Mirador ficticio");
      for (const forbidden of [photoId, "travel-log/", Buffer.from(png).toString("base64")]) expect(body).not.toContain(forbidden);
    }
  });

  it("el bot abre el detalle y recorre la exploración sin enviar ninguna foto de la bitácora", async () => {
    await press(`exp:d:${pack(listingId)}:1`);
    expect(t.texts().join("\n")).toContain("Mirador ficticio");
    t.clear();
    await press(EXPLORE_START);
    await press(data(MUNICIPALITY_NAME));
    await press(data("Categoria Ficticia Mapa"));
    expect(t.texts().at(-1)).toContain("Mirador ficticio");
    const log = JSON.stringify(t.calls);
    expect(t.calls.map((call) => call.method)).not.toContain("sendPhoto");
    expect(t.calls.map((call) => call.method)).not.toContain("sendMediaGroup");
    for (const forbidden of ["travel-log/", photoId]) expect(log).not.toContain(forbidden);
  });
});
