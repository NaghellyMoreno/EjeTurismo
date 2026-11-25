import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pack } from "@/bot/callback-ids";
import { MY_REQUESTS } from "@/bot/provider-requests";
import { es } from "@/bot/texts/es";
import { DATE_PLACEHOLDER, noticePlainText } from "@/lib/notice";
import { formatBogotaDate } from "@/lib/time";
import type { Deps } from "@/server/http/deps";
import { acceptPrivacyNoticeHandler } from "@/server/http/handlers";
import { createAccount } from "../factories/accounts";
import { createRegistration, grantAdminRole, makeProvider } from "../factories/review";
import { buttonsOf, createTestBot, noRoleMenu } from "../helpers/bot";
import { testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { publishV4, restoreNoticeSeed, switchToV3, V3, V4 } from "../helpers/notice-v3";
import { readNoticeSource } from "../helpers/notice-source";
import { snapshotAll } from "../helpers/role-denial";
import { callbackUpdate, signInitData, textUpdate, tma } from "../helpers/telegram";

// F039, criterios 5, 6, 8, 11, 12, 13, 18 y 20: el bot ante "2026-11-v4".
const VISITOR = 900039001;
const PENDING = 900039002;
const PROVIDER = 900039003;
const ADMIN = 900039004;
const PRINCIPAL = 900039005;
const NEW_PERSON = 900039006;

let owner: Pool;
const t = createTestBot({ config: () => testConfig({ PRINCIPAL_ADMIN_TELEGRAM_ID: String(PRINCIPAL) }) });
const deps: Deps = { config: () => testConfig(), db: () => t.db, now: () => new Date() };

const rows = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;
const start = (fromId: number) => textUpdate("/start", { fromId });
const press = (fromId: number, data: string) => callbackUpdate(data, { fromId });
const keyboard = (payload: Record<string, unknown>) =>
  ((payload.reply_markup as { inline_keyboard?: { text: string; callback_data?: string }[][] } | undefined)?.inline_keyboard ?? []);
const visibleText = (html: string) =>
  html.replace(/<\/?(b|blockquote)( expandable)?>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

async function seedPeople(): Promise<void> {
  await createAccount(owner, VISITOR);
  await createRegistration(owner, await createAccount(owner, PENDING), { status: "pending", number: "1020304050" });
  await makeProvider(owner, PROVIDER);
  await createAccount(owner, ADMIN);
  await grantAdminRole(owner, ADMIN);
  await createAccount(owner, PRINCIPAL);
}

// El aviso v4 a una cuenta con versión anterior: 3 mensajes, botones solo en el tercero y la frase de D-023 al final.
function expectV4Notice(oldAccount: boolean) {
  expect(t.calls.filter((c) => c.method !== "answerCallbackQuery").map((c) => c.method)).toEqual(["sendMessage", "sendMessage", "sendMessage"]);
  const [first, second, third] = t.messages();
  expect(visibleText(String(first.payload.text))).toMatch(/^Eje Turismo\. Aviso de privacidad, versión 2026-11-v4\./);
  expect(first.payload.reply_markup).toBeUndefined();
  expect(second.payload.reply_markup).toBeUndefined();
  const choices = [{ text: es.notice.accept, callback_data: `consent:accept:${V4}` }, expect.objectContaining({ text: es.notice.decline })];
  expect(keyboard(third.payload).filter((row) => row.length > 0)).toEqual(
    oldAccount ? [choices, [expect.objectContaining({ text: es.selfRevoke.button })]] : [choices],
  );
  expect(String(third.payload.text).endsWith(`\n\n${es.selfRevoke.note}`)).toBe(oldAccount);
  expect(t.texts().join("")).not.toContain(es.menu.welcome);
}

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  t.clear();
});
afterEach(() => restoreNoticeSeed(owner));

describe("con v4 publicada sobre un entorno v3", () => {
  beforeEach(async () => {
    await seedPeople();
    await switchToV3(owner);
    publishV4();
  });

  it("5: /start de una cuenta con v3 envía solo el aviso v4 y no escribe nada", async () => {
    const before = await snapshotAll(owner);
    await t.send(start(VISITOR));
    expectV4Notice(true);
    expect(await snapshotAll(owner)).toEqual(before);
  });

  const blocked: [string, number, () => unknown][] = [
    ["/solicitudes", PROVIDER, () => textUpdate("/solicitudes", { fromId: PROVIDER })],
    ["un texto libre", VISITOR, () => textUpdate("hola, ¿qué destinos hay?", { fromId: VISITOR })],
    ["Explorar", VISITOR, () => press(VISITOR, "exp:m")],
    ["Registrarme como prestador", VISITOR, () => press(VISITOR, "provider:register")],
    ["Mis fichas", PROVIDER, () => press(PROVIDER, "ml:l")],
    ["Mis solicitudes", PROVIDER, () => press(PROVIDER, MY_REQUESTS)],
    ["Solicitar información", VISITOR, () => press(VISITOR, `exp:r:${pack("00000000-0000-4000-8000-000000000000")}:0`)],
  ];
  for (const [name, , update] of blocked) {
    it(`6: ${name} muestra el aviso v4, no ejecuta la acción y no escribe`, async () => {
      const before = await snapshotAll(owner);
      await t.send(update());
      expectV4Notice(true);
      expect(await snapshotAll(owner)).toEqual(before);
    });
  }

  it("8: los 3 mensajes a una persona sin cuenta son el Texto 1 y la declaración, solo con las transformaciones aprobadas", async () => {
    await t.send(start(NEW_PERSON));
    expectV4Notice(false);
    const source = readNoticeSource();
    const [{ published_at }] = await rows("select published_at from app.privacy_notice_versions where is_current");
    const body = noticePlainText(source.body.replace(DATE_PLACEHOLDER, formatBogotaDate(published_at)));
    expect(t.texts().map(visibleText).join("\n\n")).toBe(`${body}\n\n${source.declaration}`);
    expect(t.texts().join("")).not.toMatch(/2026-11-v3|\[(Confirmado|Inferido|Pendiente)|\[fecha de publicación/);
  });

  it("11: No acepto envía solo decline.text, no escribe, y Volver a ver el aviso y /start muestran v4", async () => {
    const before = await snapshotAll(owner);
    await t.send(press(VISITOR, "consent:decline"));
    expect(t.messages()).toHaveLength(1);
    expect(t.texts()).toEqual([es.decline.text]);
    expect(buttonsOf(t.messages()[0].payload)).toEqual([es.decline.showAgain]);
    expect(await snapshotAll(owner)).toEqual(before);
    const again = keyboard(t.messages()[0].payload)[0][0].callback_data!;
    for (const update of [press(VISITOR, again), start(VISITOR)]) {
      t.clear();
      await t.send(update);
      expectV4Notice(true);
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });

  const menus: [string, number, string[]][] = [
    ["visitante", VISITOR, [es.menu.registerButton, es.menu.exploreButton, es.selfRevoke.button]],
    ["prestador aprobado", PROVIDER, [es.menu.myListings, es.providerRequests.menuButton, es.menu.exploreButton, es.selfRevoke.button]],
    ["administrador", ADMIN, [es.admin.pendingButton, es.admin.authorizeButton, es.revoke.button, es.selfRevoke.button]],
  ];
  for (const [name, id, expected] of menus) {
    it(`12: ${name} pulsa Acepto: queda en v4 por el bot, con una constancia nueva, el mismo rol y su menú`, async () => {
      const access = async () => [await rows("select * from app.role_grants order by id"), await rows("select * from app.provider_registrations order by id")];
      const accessBefore = await access();
      const events = await rows("select * from app.consent_events order by id");
      const started = Date.now();
      await t.send(press(id, `consent:accept:${V4}`));
      const finished = Date.now();
      const [account] = await rows("select consent_notice_version, consent_channel, consent_accepted_at from app.accounts where telegram_user_id = $1", [id]);
      expect(account).toMatchObject({ consent_notice_version: V4, consent_channel: "bot" });
      expect(account.consent_accepted_at.getTime()).toBeGreaterThanOrEqual(started);
      expect(account.consent_accepted_at.getTime()).toBeLessThanOrEqual(finished);
      const after = await rows("select * from app.consent_events order by id");
      expect(after.slice(0, events.length)).toEqual(events);
      expect(after.slice(events.length)).toEqual([expect.objectContaining({ event: "accepted", channel: "bot", notice_version: V4 })]);
      expect(await access()).toEqual(accessBefore);
      expect(t.messages()).toHaveLength(1);
      expect(t.texts()).toEqual([noRoleMenu]);
      expect(buttonsOf(t.messages()[0].payload)).toEqual(expect.arrayContaining(expected));
    });
  }

  it("13: el botón Acepto de un aviso v3 no escribe y muestra v4; pulsar dos veces el de v4 deja una sola constancia", async () => {
    const before = await snapshotAll(owner);
    await t.send(press(VISITOR, `consent:accept:${V3}`));
    expectV4Notice(true);
    expect(await snapshotAll(owner)).toEqual(before);
    await t.send(press(VISITOR, `consent:accept:${V4}`));
    await t.send(press(VISITOR, `consent:accept:${V4}`));
    expect(await rows("select 1 from app.consent_events where event = 'accepted' and notice_version = $1", [V4])).toHaveLength(1);
  });

  it("18: tras aceptar en la Mini App, /start muestra el menú y no el aviso, sin constancias nuevas", async () => {
    const res = await acceptPrivacyNoticeHandler(deps)(
      new Request("http://localhost/api/v1/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...tma(signInitData({ userId: VISITOR })) },
        body: JSON.stringify({ noticeVersion: V4, accepted: true, channel: "mini_app" }),
      }),
    );
    expect(res.status).toBe(201);
    const events = await rows("select * from app.consent_events order by id");
    expect(events.filter((e) => e.notice_version === V4)).toEqual([expect.objectContaining({ event: "accepted", channel: "mini_app" })]);
    await t.send(start(VISITOR));
    expect(t.texts()).toEqual([noRoleMenu]);
    expect(await rows("select * from app.consent_events order by id")).toEqual(events);
  });
});

describe("20: con v4 aceptada, el inicio del bot ofrece revocar", () => {
  const people: [string, number][] = [
    ["persona sin rol", VISITOR],
    ["registro pendiente", PENDING],
    ["prestador", PROVIDER],
    ["administrador", ADMIN],
    ["administrador principal", PRINCIPAL],
  ];
  for (const [name, id] of people) {
    it(`20: ${name}`, async () => {
      await seedPeople();
      expect(await rows("select consent_notice_version from app.accounts where telegram_user_id = $1", [id])).toEqual([{ consent_notice_version: V4 }]);
      await t.send(start(id));
      expect(t.messages().flatMap((m) => buttonsOf(m.payload))).toContain(es.selfRevoke.button);
      expect(t.texts().join("")).not.toContain("Aviso de privacidad");
    });
  }
});
