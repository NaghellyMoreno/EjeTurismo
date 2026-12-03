/* eslint-disable @typescript-eslint/no-explicit-any -- cargas útiles de llamadas salientes sin tipar */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EXPLORE_START } from "@/bot/explore";
import { es } from "@/bot/texts/es";
import * as services from "@/server/services";
import { createTestBot } from "../helpers/bot";
import { TEST_APP_BASE_URL, TEST_PRINCIPAL_ADMIN_ID, testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { A, addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { callbackUpdate, textUpdate } from "../helpers/telegram";
import { createAccount } from "../factories/accounts";

// F047, criterios 1 a 3 y 22: botón "Mapa" de B02 y B15. Telegram interceptado.
vi.mock("next/server", () => ({ after: () => undefined }));

type Button = { text: string; callback_data?: string; web_app?: { url: string } };

const MAP: Button = { text: "Mapa", web_app: { url: `${TEST_APP_BASE_URL}/mapa` } };
let owner: Pool;
const t = createTestBot();
const noBase = createTestBot({ config: () => testConfig({ APP_BASE_URL: undefined }) });
type Bot = typeof t;

const rowsOf = (bot: Bot = t): Button[][] =>
  bot.messages().flatMap((m) => ((m.payload as any).reply_markup?.inline_keyboard ?? []).filter((row: Button[]) => row.length > 0));
const labels = (bot: Bot = t) => rowsOf(bot).flat().map((b) => b.text);
async function say(userId: number, bot: Bot = t) {
  bot.clear();
  await bot.send(textUpdate("/start", { fromId: userId }));
}
async function press(data: string, bot: Bot = t, userId: number = PEOPLE.visitor) {
  bot.clear();
  await bot.send(callbackUpdate(data, { fromId: userId }));
}

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
  await noBase.db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  const world = await seedMapWorld(owner);
  await addPlace(owner, world, { name: "Ficha Del Mapa", kind: "attraction", coordinates: A });
  await createAccount(owner, TEST_PRINCIPAL_ADMIN_ID, "Principal Ficticio");
  t.clear();
  noBase.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const E = () => es.menu.exploreButton;
const R = () => es.travelRoutes.button;
const S = () => es.selfRevoke.button;
const admin = () => [es.admin.pendingButton, es.menu.reviews, es.menu.history, es.admin.authorizeButton, es.revoke.button, S()];
// Cuentas sin rol: ven las opciones de visitante, con Mapa.
const MENUS: [string, number, () => string[]][] = [
  ["sin rol", PEOPLE.visitor, () => [E(), R(), "Mapa", es.menu.registerButton, S()]],
  ["rol de prestador revocado", PEOPLE.revokedProvider, () => [E(), R(), "Mapa", S()]],
];
// D-290: prestador y administrador no ven las opciones de visitante (Explorar, Rutas viajeras ni Mapa).
const ROLE_MENUS: [string, number, () => string[]][] = [
  ["prestador", PEOPLE.provider, () => [es.menu.myListings, es.providerRequests.menuButton, S()]],
  ["administrador", PEOPLE.admin, admin],
  ["administrador principal", TEST_PRINCIPAL_ADMIN_ID, admin],
];

describe("criterio 1: botón en B02", () => {
  it.each(MENUS)("%s: un solo botón Mapa, en su fila, después de Rutas viajeras y sin callback_data", async (_label, userId, expected) => {
    await say(userId);
    expect(labels()).toEqual(expected());
    const row = rowsOf().filter((r) => r.some((b) => b.text === "Mapa"));
    expect(row).toEqual([[MAP]]);
    const index = rowsOf().findIndex((r) => r[0].text === "Mapa");
    expect(rowsOf()[index - 1].map((b) => b.text)).toEqual([R()]);
    for (const button of rowsOf().flat().filter((b) => b.text !== "Mapa")) expect(button.callback_data, button.text).toBeTruthy();
  });

  it.each(ROLE_MENUS)("%s: B02 no tiene Mapa ni las demás opciones de visitante (D-290)", async (_label, userId, expected) => {
    await say(userId);
    expect(labels()).toEqual(expected());
    for (const label of ["Mapa", E(), R()]) expect(labels()).not.toContain(label);
    for (const button of rowsOf().flat()) expect(button.callback_data, button.text).toBeTruthy();
  });

  it("el menú de registro pendiente (B05) y el aviso (B01) no lo muestran", async () => {
    await say(PEOPLE.pending);
    expect(labels()).toEqual([S()]);
    await say(PEOPLE.noAccount);
    expect(labels()).toEqual([es.notice.accept, es.notice.decline]);
  });
});

describe("criterio 2: botón en B15", () => {
  it("la pantalla de municipios termina con Directorio gastronómico, Rutas viajeras y Mapa, uno por fila, con la misma URL", async () => {
    await press(EXPLORE_START);
    expect(labels().slice(-3)).toEqual([es.explore.gastronomicButton, R(), "Mapa"]);
    expect(rowsOf().every((row) => row.length === 1)).toBe(true);
    expect(rowsOf().at(-1)).toEqual([MAP]);
    expect(labels().filter((l) => l === "Mapa")).toHaveLength(1);
  });

  it("sin municipios sigue sin teclado", async () => {
    vi.spyOn(services, "listMunicipalities").mockResolvedValue([]);
    await press(EXPLORE_START);
    expect(t.texts()).toEqual([es.explore.noMunicipalities]);
    expect(t.messages()[0].payload.reply_markup).toBeUndefined();
  });

  it("la pantalla de municipios del directorio gastronómico (B18) no lo muestra", async () => {
    await press("exp:gm");
    expect(t.texts()).toEqual([es.explore.chooseMunicipality]);
    expect(labels()).not.toContain("Mapa");
  });
});

describe("criterio 3: sin APP_BASE_URL", () => {
  it.each(MENUS)("%s: B02 no tiene el botón y conserva los demás", async (_label, userId, expected) => {
    await say(userId, noBase);
    expect(labels(noBase)).toEqual(expected().filter((l) => l !== "Mapa"));
  });

  it.each(ROLE_MENUS)("%s: B02 sigue sin el botón y conserva los demás (D-290)", async (_label, userId, expected) => {
    await say(userId, noBase);
    expect(labels(noBase)).toEqual(expected());
  });

  it("B15 no tiene el botón y conserva los demás", async () => {
    await press(EXPLORE_START);
    const withMap = labels();
    await press(EXPLORE_START, noBase);
    expect(labels(noBase)).toEqual(withMap.slice(0, -1));
    expect(labels(noBase)).not.toContain("Mapa");
    expect(labels(noBase).slice(-2)).toEqual([es.explore.gastronomicButton, R()]);
  });
});

describe("criterio 22: el bot no depende de OpenStreetMap", () => {
  async function conversation() {
    const out: unknown[] = [];
    for (const user of [PEOPLE.visitor, PEOPLE.provider, PEOPLE.admin]) {
      for (const update of [textUpdate("/start", { fromId: user }), callbackUpdate(EXPLORE_START, { fromId: user }), callbackUpdate("exp:vl:1", { fromId: user })]) {
        t.clear();
        await t.send(update);
        out.push(t.messages().map((m) => ({ text: m.payload.text, markup: JSON.parse(JSON.stringify(m.payload.reply_markup ?? null)) })));
      }
    }
    return out;
  }

  it("con OpenStreetMap bloqueado, textos y teclados son iguales y no hay llamadas a esos hosts", async () => {
    const open = await conversation();
    const real = globalThis.fetch;
    const blocked: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname.endsWith("openstreetmap.org")) {
        blocked.push(url.href);
        return Promise.reject(new Error("bloqueado"));
      }
      return real(input, init);
    });
    const closed = await conversation();
    expect(closed).toEqual(open);
    expect(JSON.stringify(closed)).toContain('"Mapa"');
    expect(blocked).toEqual([]);
  });

  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
  const containing = (needle: string, ...dirs: string[]) =>
    dirs
      .flatMap((dir) => walk(join(process.cwd(), dir)))
      .filter((file) => readFileSync(file, "utf8").includes(needle))
      .map((file) => relative(process.cwd(), file).split(sep).join("/"));

  it("el bot y el backend no nombran OpenStreetMap, y la URL de las imágenes está solo en config.ts", () => {
    expect(containing("openstreetmap.org", "src/bot", "src/server", "src/app/api")).toEqual([]);
    expect(containing("tile.openstreetmap.org", "src")).toEqual(["src/miniapp/map/config.ts"]);
  });
});
