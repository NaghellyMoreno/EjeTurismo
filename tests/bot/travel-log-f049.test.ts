import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Pool } from "pg";
import { parse } from "yaml";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BOT_COMMANDS } from "@/bot/commands";
import { pack } from "@/bot/callback-ids";
import { es } from "@/bot/texts/es";
import { createTestBot } from "../helpers/bot";
import { testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { MAPS_URL } from "../helpers/listing-data";
import { insertListing, PEOPLE, seedWorld, unpublish, places, type World } from "../helpers/recommendations";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { callbackUpdate, textUpdate } from "../helpers/telegram";

// F049: el botón "Agregar a mi bitácora" del bot (contrato F049, criterios 1 a 4, 7, 8, 15b, 16b y 23).
type Button = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
const MARK = "Agregar a mi bitácora";
const keyboardOf = (payload: Record<string, unknown>) => ((payload.reply_markup as { inline_keyboard?: Button[][] } | undefined)?.inline_keyboard ?? []);

let owner: Pool;
let world: World;
let place: string;
const t = createTestBot({ now: () => new Date("2026-11-30T03:59:00.000Z") });
const noBase = createTestBot({ config: () => testConfig({ APP_BASE_URL: undefined }) });

beforeAll(() => { owner = ownerPool(); });
afterAll(async () => { await owner.end(); await t.db.destroy(); await noBase.db.destroy(); });
beforeEach(async () => {
  await resetDb(owner);
  world = await seedWorld(owner);
  place = (await insertListing(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  t.clear();
  noBase.clear();
});

const detailData = (id: string) => `exp:d:${pack(id)}:1`;
const open = async (id = place, user: number = PEOPLE.visitor) => {
  t.clear();
  await t.send(callbackUpdate(detailData(id), { fromId: user }));
  return t.messages().at(-1)!.payload;
};
const markButton = (payload: Record<string, unknown>) => keyboardOf(payload).flat().find((button) => button.text === MARK)!;
const rows = async () => (await owner.query("select listing_id, marked_on::text from app.travel_log_entries")).rows;

describe("criterio 1: el botón del detalle", () => {
  it("aparece una sola vez, en su fila, después de los recomendados y antes de Volver", async () => {
    const [recommended] = await places(owner, world, 1, "Recomendado");
    const source = (await insertListing(owner, world, { name: "Ficha con recomendado", kind: "establishment", recommendations: [recommended] })).listingId;
    const payload = await open(source);
    const keyboard = keyboardOf(payload);
    expect(es.travelLog.mark).toBe(MARK);
    expect(keyboard.flat().filter((button) => button.text === MARK)).toHaveLength(1);
    expect(keyboard.map((row) => row.map((button) => button.text))).toEqual([
      ["Ver ubicación"], ["Solicitar información"], ["Recomendado 01"], [MARK], [es.explore.back],
    ]);
    expect(keyboard[0][0].url).toBe(MAPS_URL);
    for (const button of keyboard.flat()) expect(Buffer.byteLength(button.callback_data ?? "")).toBeLessThanOrEqual(64);
  });

  it("no aparece en un grupo", async () => {
    t.clear();
    const update = callbackUpdate(detailData(place), { fromId: PEOPLE.visitor });
    update.callback_query.message.chat = { id: -100123, type: "group" } as never;
    await t.send(update);
    const sent = t.messages();
    expect(sent.length).toBeGreaterThan(0);
    for (const message of sent) expect(keyboardOf(message.payload).flat().map((button) => button.text)).not.toContain(MARK);
  });
});

describe("criterios 2 y 3: agregar", () => {
  it("responde con el resultado y el botón web_app, guarda una fila sin pedir confirmación", async () => {
    const button = markButton(await open());
    t.clear();
    await t.send(callbackUpdate(button.callback_data!, { fromId: PEOPLE.visitor }));
    expect(t.texts()).toEqual([es.travelLog.added]);
    expect(es.travelLog.added).toBe("Agregaste este lugar a tu bitácora.");
    expect(keyboardOf(t.messages()[0].payload)).toEqual([[{ text: "Mi bitácora", web_app: { url: `${testConfig().appBaseUrl}/bitacora` } }]]);
    expect(await rows()).toEqual([{ listing_id: place, marked_on: "2026-11-29" }]);
  });

  it("sin APP_BASE_URL responde sin teclado", async () => {
    await noBase.send(callbackUpdate(`exp:d:${pack(place)}:1`, { fromId: PEOPLE.visitor }));
    const button = markButton(noBase.messages().at(-1)!.payload);
    noBase.clear();
    await noBase.send(callbackUpdate(button.callback_data!, { fromId: PEOPLE.visitor }));
    expect(noBase.texts()).toEqual([es.travelLog.added]);
    expect(noBase.messages()[0].payload.reply_markup).toBeUndefined();
    expect(await rows()).toHaveLength(1);
  });

  it("la fecha de 05:00 UTC es el 30 de noviembre", async () => {
    const later = createTestBot({ now: () => new Date("2026-11-30T05:00:00.000Z") });
    try {
      await later.send(callbackUpdate(detailData(place), { fromId: PEOPLE.visitor }));
      await later.send(callbackUpdate(markButton(later.messages().at(-1)!.payload).callback_data!, { fromId: PEOPLE.visitor }));
      expect((await rows())[0].marked_on).toBe("2026-11-30");
    } finally { await later.db.destroy(); }
  });
});

describe("criterio 4: duplicado", () => {
  it("pulsar de nuevo responde que ya está y deja una sola fila", async () => {
    const data = markButton(await open()).callback_data!;
    await t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
    t.clear();
    await t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
    expect(t.texts()).toEqual([es.travelLog.duplicate]);
    expect(es.travelLog.duplicate).toBe("Este lugar ya está en tu bitácora.");
    expect(await rows()).toHaveLength(1);
  });
});

describe("criterio 7: la ficha dejó de estar publicada", () => {
  it("responde que ya no se puede agregar y no guarda nada", async () => {
    const data = markButton(await open()).callback_data!;
    await unpublish(owner, place);
    t.clear();
    await t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
    expect(t.texts()).toEqual([es.travelLog.unavailable]);
    expect(es.travelLog.unavailable).toBe("Este lugar ya no se puede agregar a tu bitácora.");
    expect(await rows()).toHaveLength(0);
  });
});

describe("criterio 8: sin quiero visitar", () => {
  it("ni el bot ni el esquema de la API ofrecen guardar un lugar por visitar o libre", async () => {
    const texts = [...Object.values(es.travelLog), MARK].join(" ");
    expect(texts).not.toMatch(/quiero visitar|por visitar|pendiente|libre/i);
    const spec = parse(readFileSync(resolve(process.cwd(), "api/openapi.yaml"), "utf8"));
    const body = spec.paths["/api/v1/me/travel-log/entries"].post.requestBody.content["application/json"].schema;
    const schema = body.$ref ? spec.components.schemas[body.$ref.split("/").pop()] : body;
    expect(Object.keys(schema.properties)).toEqual(["listingId"]);
    for (const name of ["TravelLogEntry", "TravelLogEntrySummary"]) {
      expect(Object.keys(spec.components.schemas[name].properties ?? {}).join(" ")).not.toMatch(/status|visit|freeText|placeName/i);
    }
  });
});

describe("criterio 15b: aviso anterior", () => {
  it("el botón de un detalle abierto antes de la actualización muestra el aviso v4 y no guarda", async () => {
    const data = markButton(await open()).callback_data!;
    const before = await snapshotAll(owner);
    t.clear();
    await t.send(callbackUpdate(data, { fromId: PEOPLE.oldNotice }));
    expect(t.texts().join("\n")).toContain("2026-11-v4");
    expect(await rows()).toHaveLength(0);
    expect(changedTables(before, await snapshotAll(owner)).filter((table) => table !== "processed_updates")).toEqual([]);
  });
});

describe("criterio 16b: el bot no consulta ni quita lugares", () => {
  it("solo existe /start y los menús no traen botones de la bitácora", async () => {
    expect(BOT_COMMANDS.map((command) => command.command)).toEqual(["start"]);
    const people = [PEOPLE.visitor, PEOPLE.pending, PEOPLE.provider, PEOPLE.admin, PEOPLE.noAccount];
    for (const user of people) {
      t.clear();
      await t.send(textUpdate("/start", { fromId: user }));
      for (const message of t.messages()) {
        for (const button of keyboardOf(message.payload).flat()) expect(button.text, String(user)).not.toMatch(/bit[áa]cora/i);
      }
    }
  });

  it("el módulo solo agrega: un único callback y sin consultar ni quitar", () => {
    const source = readFileSync(resolve(process.cwd(), "src/bot/travel-log.ts"), "utf8");
    expect(source.match(/"exp:log:"/g)).toHaveLength(1);
    expect(source).toMatch(/addTravelLogEntry/);
    expect(source).not.toMatch(/getMyTravelLog|getTravelLogEntry|removeTravelLog|drainTravelLog/);
    expect(Object.keys(es.travelLog)).toEqual(["mark", "open", "added", "duplicate", "unavailable"]);
  });
});

describe("criterio 23: sin datos personales en los mensajes", () => {
  it("los mensajes de la bitácora no llevan el ID de Telegram ni el número de identidad", async () => {
    const data = markButton(await open()).callback_data!;
    t.clear();
    await t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
    await t.send(callbackUpdate(data, { fromId: PEOPLE.visitor }));
    const all = JSON.stringify(t.messages().map((m) => [m.payload.text, m.payload.reply_markup]));
    for (const secret of [String(PEOPLE.visitor), "9000430030", "Visitante Ficticio"]) expect(all).not.toContain(secret);
  });
});
