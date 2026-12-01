import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pack, routeViewData } from "@/bot/callback-ids";
import { EXPLORE_START } from "@/bot/explore";
import { REGISTER } from "@/bot/forms/provider-registration";
import { createTestBot } from "../helpers/bot";
import { ownerPool, resetDb } from "../helpers/db";
import { A, addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { callbackUpdate, textUpdate } from "../helpers/telegram";

// F048, criterio 15: el bot nunca pide la ubicación ni tiene "Cerca de mí" (D-218, D-213). Telegram interceptado.
vi.mock("next/server", () => ({ after: () => undefined }));

let owner: Pool;
let listingId: string;
const t = createTestBot();

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  const world = await seedMapWorld(owner);
  listingId = (await addPlace(owner, world, { name: "Ficha Del Mapa", kind: "attraction", coordinates: A })).listingId;
  t.clear();
});

describe("(a) recorrido del bot", () => {
  it("ninguna pantalla pide la ubicación ni muestra Cerca de mí", async () => {
    const screens: [number, unknown][] = [];
    for (const user of [PEOPLE.visitor, PEOPLE.provider, PEOPLE.admin]) {
      screens.push(
        [user, textUpdate("/start", { fromId: user })],
        [user, callbackUpdate(EXPLORE_START, { fromId: user })],
        [user, callbackUpdate("exp:vl:1", { fromId: user })],
        [user, callbackUpdate(routeViewData(listingId, 1), { fromId: user })],
        [user, callbackUpdate(`exp:d:${pack(listingId)}:1`, { fromId: user })],
      );
    }
    screens.push([PEOPLE.visitor, callbackUpdate(REGISTER, { fromId: PEOPLE.visitor })], [PEOPLE.visitor, textUpdate("Mi ubicación", { fromId: PEOPLE.visitor })]);
    let seen = 0;
    for (const [, update] of screens) {
      t.clear();
      await t.send(update as Parameters<typeof t.send>[0]);
      for (const message of t.messages()) {
        seen++;
        const payload = JSON.stringify(message.payload);
        expect(payload).not.toMatch(/request_location|request_contact_location/);
        expect(payload).not.toMatch(/cerca de mí|comparte tu ubicación|env[ií]a tu ubicación|permiso.*ubicaci/i);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("(b) inspección estática de src/bot", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
  // `location-keyboard.ts` es el enlace de Google Maps de la ficha (F021): no pide la ubicación de la persona.
  const files = walk(join(process.cwd(), "src/bot")).filter((f) => relative(process.cwd(), f).split(sep).join("/") !== "src/bot/location-keyboard.ts");

  it("no contiene request_location, requestLocation ni Cerca de mí", () => {
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/request_location|requestLocation|request_contact|Cerca de mí/);
    }
  });
});
