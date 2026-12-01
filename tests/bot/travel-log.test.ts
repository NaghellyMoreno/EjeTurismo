import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { pack } from "@/bot/callback-ids";
import { es } from "@/bot/texts/es";
import { createTestBot } from "../helpers/bot";
import { ownerPool, resetDb } from "../helpers/db";
import { addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { callbackUpdate } from "../helpers/telegram";

let owner: Pool;
const bot = createTestBot();

beforeAll(() => { owner = ownerPool(); });
afterAll(async () => { await owner.end(); await bot.db.destroy(); });

it("ofrece marcar una ficha publicada, registra solo una vez y enlaza la Mini App", async () => {
  await resetDb(owner);
  const world = await seedMapWorld(owner);
  const { listingId } = await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" });
  await bot.send(callbackUpdate(`exp:d:${pack(listingId)}:1`, { fromId: PEOPLE.visitor }));
  const markup = bot.messages().at(-1)?.payload.reply_markup as { inline_keyboard?: { text: string; callback_data?: string }[][] } | undefined;
  const mark = markup?.inline_keyboard?.flat().find((button) => button.text === es.travelLog.mark);
  expect(mark?.callback_data).toBeDefined();

  bot.clear();
  await bot.send(callbackUpdate(mark!.callback_data!, { fromId: PEOPLE.visitor }));
  expect(bot.texts()).toEqual([es.travelLog.added]);
  expect(bot.messages()[0].payload.reply_markup).toMatchObject({ inline_keyboard: [[{ text: es.travelLog.open, web_app: { url: expect.stringMatching(/\/bitacora$/) } }]] });
  bot.clear();
  await bot.send(callbackUpdate(mark!.callback_data!, { fromId: PEOPLE.visitor }));
  expect(bot.texts()).toEqual([es.travelLog.duplicate]);
  expect((await owner.query("select listing_id from app.travel_log_entries")).rows).toEqual([{ listing_id: listingId }]);
});
