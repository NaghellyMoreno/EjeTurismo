/* eslint-disable @typescript-eslint/no-explicit-any -- cargas útiles de llamadas salientes sin tipar */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pack } from "@/bot/callback-ids";
import { MemoryStorage } from "@/server/storage";
import { createAccount } from "../factories/accounts";
import { createTestBot } from "../helpers/bot";
import { ownerPool } from "../helpers/db";
import { seedPurgeWorld, type PurgeWorld } from "../helpers/purge-world";
import { setDeadline, todayInBogota } from "../helpers/retention";
import { callbackUpdate } from "../helpers/telegram";

// F054, criterio 10: en el bot (B22), una cuenta nueva ve las rutas conservadas después de la eliminación.
vi.mock("next/server", () => ({ after: (task: () => unknown) => void task }));

const owner = ownerPool();
const storage = new MemoryStorage();
const t = createTestBot();
const NEW_ACCOUNT = 900054100;
let world: PurgeWorld;

const tap = async (data: string) => {
  t.clear();
  await t.send(callbackUpdate(data, { fromId: NEW_ACCOUNT }));
  return t.messages().at(-1)!.payload as any;
};
const buttons = (payload: any): { text: string; callback_data?: string }[] => (payload.reply_markup?.inline_keyboard ?? []).flat();

beforeEach(async () => {
  world = await seedPurgeWorld(owner, t.db, storage);
  await setDeadline(owner, await todayInBogota(owner));
  expect((await owner.query("select app.purge_personal_data() as result")).rows[0].result.executed).toBe(true);
  await createAccount(owner, NEW_ACCOUNT, "Persona Nueva Ficticia");
});
afterAll(async () => {
  await setDeadline(owner, "2027-01-31");
  await owner.end();
  await t.db.destroy();
});

describe("criterio 10: rutas conservadas en el bot", () => {
  it("la lista muestra las tres rutas; R2 muestra su única parada y R1 solo A1 y A2, sin llegar a fichas de prestadores", async () => {
    const listing = await tap("exp:vl:1");
    const labels = buttons(listing).map((b) => b.text);
    for (const name of ["Ruta Uno", "Ruta Dos", "Ruta Tres"]) expect(labels).toContain(name);

    const r2 = await tap(`exp:vr:${pack(world.ids.r2)}:1`);
    expect(String(r2.text)).toContain("Paradas:\n1. Atractivo Tres");
    expect(buttons(r2).map((b) => b.text)).toEqual(["1. Atractivo Tres", expect.any(String)]);

    const r1 = await tap(`exp:vr:${pack(world.ids.r1)}:1`);
    expect(String(r1.text)).toContain("Paradas:\n1. Atractivo Uno\n2. Atractivo Dos");
    expect(String(r1.text)).not.toContain(world.names.p1);
    const stops = buttons(r1).filter((b) => /^\d\. /.test(b.text));
    expect(stops.map((b) => b.text)).toEqual(["1. Atractivo Uno", "2. Atractivo Dos"]);
    const opened = await tap(stops[0].callback_data!);
    expect(String(opened.text).startsWith("Atractivo Uno")).toBe(true);
  });
});
