import { expect, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { es } from "@/bot/texts/es";
import { buildNoticeMessages } from "@/lib/notice";
import { homeViewText } from "@/miniapp/home";
import { miniappTexts } from "@/miniapp/texts";
import { createAccount } from "../factories/accounts";
import { grantAdminRole, makeProvider } from "../factories/review";
import { ownerPool, resetDb } from "../helpers/db";
import { seedListing } from "../helpers/listing-data";
import { publishV4, restoreNoticeSeed, switchToV3, V3, V4 } from "../helpers/notice-v3";
import { signInitData } from "../helpers/telegram";

// F039, criterios 14 a 17 y 21: la Mini App ante "2026-11-v4", con `Telegram.WebApp` simulado.
const VISITOR = 900039001;
const PROVIDER = 900039003;
const ADMIN = 900039004;
const ADMIN_TWO = 900039007;
const NO_ACCOUNT = 900039006;
const NAME = "Persona Prueba";

let owner: Pool;
let listings: { provider: string; attraction: string };

const rows = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;

async function snapshot(): Promise<Record<string, string>> {
  const tables = (await rows("select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by 1")).map((r) => r.table_name as string);
  const out: Record<string, string> = {};
  for (const table of tables) {
    out[table] = (await rows(`select coalesce(string_agg(row_to_json(t)::text, '|' order by row_to_json(t)::text), '') as s from app."${table}" t`))[0].s;
  }
  return out;
}

// Cuentas ficticias (visitante, prestador aprobado y dos administradores) y una ficha de cada clase.
async function seedPeople(): Promise<void> {
  await createAccount(owner, VISITOR, NAME);
  await makeProvider(owner, PROVIDER);
  for (const id of [ADMIN, ADMIN_TWO]) {
    await createAccount(owner, id, NAME);
    await grantAdminRole(owner, id);
  }
  const [{ id: municipalityId }] = await rows("select id from app.municipalities order by name limit 1");
  const [{ id: categoryId }] = await rows("insert into app.categories (name, name_normalized) values ('Categoria Ficticia Uno', 'categoria ficticia uno') returning id");
  const accountOf = async (id: number) => (await rows("select id from app.accounts where telegram_user_id = $1", [id]))[0].id as string;
  const seed = async (kind: "establishment" | "attraction", userId: number, name: string) =>
    (await seedListing(owner, { kind, accountId: await accountOf(userId), municipalityId, categoryId, name })).listingId;
  listings = {
    provider: await seed("establishment", PROVIDER, "Establecimiento Ficticio Uno"),
    attraction: await seed("attraction", ADMIN, "Atractivo Ficticio Uno"),
  };
}

test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/cuenta", "/fichas", "/fichas/nueva", "/atractivos", "/catalogos", "/municipios", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(() => owner.end());
test.beforeEach(async () => {
  await resetDb(owner);
  await seedPeople();
});
test.afterEach(() => restoreNoticeSeed(owner));

// Abre la ruta con el `initData` de la persona y devuelve las peticiones a la API hechas desde la página.
async function open(page: Page, userId: number, path = "/") {
  const requests: { line: string; body: unknown }[] = [];
  page.removeAllListeners("request");
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/")) requests.push({ line: `${r.method()} ${url.pathname}`, body: r.postData() ? r.postDataJSON() : null });
  });
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  const initData = signInitData({ userId, firstName: NAME });
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(initData)}, ready() {} } };` }),
  );
  await page.goto(path);
  return requests;
}
const settled = async (page: Page) => {
  await expect(page.getByTestId("miniapp-home")).toBeVisible();
  await expect(page.getByText(miniappTexts.loading)).toHaveCount(0);
};
const lines = (requests: { line: string }[]) => requests.map((r) => r.line);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const NOTICE_REQUESTS = ["GET /api/v1/me", "GET /api/v1/privacy-notices/current"];

async function currentNoticeText(): Promise<string> {
  const [row] = await rows("select body_markdown, declaration_text, published_at from app.privacy_notice_versions where is_current");
  return buildNoticeMessages({ bodyMarkdown: row.body_markdown, declarationText: row.declaration_text, publishedAt: row.published_at }).join("\n\n");
}

// M01 completo y nada más: sin barra de navegación, opciones de rol ni enlaces dentro de la sección.
async function expectOnlyNotice(page: Page, withRevoke: boolean) {
  await settled(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("notice-body")).toHaveText(await currentNoticeText());
  await expect(page.getByTestId("notice-body")).toContainText(`versión ${V4}, y autorizo`);
  await expect(button(page, es.notice.accept)).toBeVisible();
  await expect(button(page, es.notice.decline)).toBeVisible();
  await expect(button(page, es.selfRevoke.button)).toHaveCount(withRevoke ? 1 : 0);
  if (withRevoke) await expect(page.getByTestId("self-revoke-note")).toHaveText(es.selfRevoke.note);
  await expect(page.getByTestId("bottom-nav")).toHaveCount(0);
  for (const id of ["register-hint", "role-admin", "role-provider", "registration-pending", "municipalities-link", "listings-link", "attractions-link"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
  await expect(page.getByTestId("miniapp-home").getByRole("link")).toHaveCount(0);
  await expect(page.getByTestId("brand-home")).toBeVisible();
}

test.describe("con v4 publicada sobre un entorno v3", () => {
  test.beforeEach(async () => {
    await switchToV3(owner);
    publishV4();
  });

  test("14: el prestador con v3 abre / y solo ve M01, sin escribir", async ({ page }) => {
    const before = await snapshot();
    const requests = await open(page, PROVIDER);
    await expectOnlyNotice(page, true);
    expect([...new Set(lines(requests))].sort()).toEqual(NOTICE_REQUESTS);
    expect(await snapshot()).toEqual(before);
  });

  const routes: [string, (kind: "provider" | "attraction") => string][] = [
    ["/cuenta", () => "/cuenta"],
    ["/fichas", () => "/fichas"],
    ["/fichas/nueva", () => "/fichas/nueva"],
    ["/fichas/[id]", (kind) => `/fichas/${listings[kind]}`],
    ["/fichas/[id]/editar", (kind) => `/fichas/${listings[kind]}/editar`],
    ["/fichas/[id]/fotos", (kind) => `/fichas/${listings[kind]}/fotos`],
    ["/atractivos", () => "/atractivos"],
    ["/catalogos", () => "/catalogos"],
    ["/municipios", () => "/municipios"],
  ];
  for (const [route, path] of routes) {
    test(`15: ${route} lleva a M01 sin datos, sin otras peticiones y sin escrituras`, async ({ page }) => {
      const before = await snapshot();
      for (const [userId, kind] of [[PROVIDER, "provider"], [ADMIN, "attraction"], [NO_ACCOUNT, "provider"]] as const) {
        const requests = await open(page, userId, path(kind));
        await expect(page.getByTestId("notice-body"), `${userId}`).toBeVisible();
        await expectOnlyNotice(page, userId !== NO_ACCOUNT);
        await expect(page.locator("main form, main input, main select, main textarea")).toHaveCount(0);
        await expect(page.getByText(/Ficticio Uno/)).toHaveCount(0);
        expect([...new Set(lines(requests))].sort(), `${userId} ${route}`).toEqual(NOTICE_REQUESTS);
      }
      expect(await snapshot()).toEqual(before);
    });
  }

  test("16: No acepto muestra declined sin escribir y recargar vuelve a M01", async ({ page }) => {
    const before = await snapshot();
    const requests = await open(page, PROVIDER);
    await settled(page);
    await button(page, es.notice.decline).click();
    await expect(page.getByTestId("declined")).toHaveText(miniappTexts.declined);
    await expect(button(page, es.decline.showAgain)).toBeVisible();
    expect(lines(requests).filter((r) => !r.startsWith("GET "))).toEqual([]);
    expect(await snapshot()).toEqual(before);
    await page.reload();
    await expectOnlyNotice(page, true);
    expect(lines(requests).filter((r) => !r.startsWith("GET "))).toEqual([]);
    expect(await snapshot()).toEqual(before);
  });

  for (const [name, userId, view] of [["prestador aprobado", PROVIDER, "role-provider"], ["administrador", ADMIN, "role-admin"]] as const) {
    test(`17: ${name} acepta v4 en M01, conserva su rol y ve M02`, async ({ page }) => {
      const grants = await rows("select * from app.role_grants order by id");
      const events = await rows("select * from app.consent_events order by id");
      const requests = await open(page, userId);
      await settled(page);
      const started = Date.now();
      await button(page, es.notice.accept).click();
      await expect(page.getByTestId(view)).toHaveText(homeViewText[view]);
      const finished = Date.now();
      const posts = requests.filter((r) => !r.line.startsWith("GET "));
      expect(posts.map((r) => r.line)).toEqual(["POST /api/v1/consents"]);
      expect(posts[0].body).toMatchObject({ noticeVersion: V4 });
      expect(await rows("select consent_notice_version, consent_channel from app.accounts where telegram_user_id = $1", [userId])).toEqual([
        { consent_notice_version: V4, consent_channel: "mini_app" },
      ]);
      const after = await rows("select * from app.consent_events order by id");
      expect(after.slice(0, events.length)).toEqual(events);
      expect(after.slice(events.length)).toHaveLength(1);
      expect(after.at(-1)).toMatchObject({ event: "accepted", channel: "mini_app", notice_version: V4 });
      expect(after.at(-1).occurred_at.getTime()).toBeGreaterThanOrEqual(started);
      expect(after.at(-1).occurred_at.getTime()).toBeLessThanOrEqual(finished);
      expect(await rows("select 1 from app.accounts where consent_notice_version = $1", [V3])).toHaveLength(3);
      expect(await rows("select * from app.role_grants order by id")).toEqual(grants);
    });
  }
});

test.describe("21: con v4 aceptada, revocar está en la pestaña Cuenta", () => {
  for (const [name, userId, view] of [["visitante", VISITOR, "register-hint"], ["prestador aprobado", PROVIDER, "role-provider"], ["administrador", ADMIN, "role-admin"]] as const) {
    test(`21: ${name}`, async ({ page }) => {
      await open(page, userId);
      await expect(page.getByTestId(view)).toBeVisible();
      await expect(button(page, es.selfRevoke.button)).toHaveCount(0);
      await page.getByTestId("nav-cuenta").click();
      await expect(button(page, es.selfRevoke.button)).toBeVisible();
      await expect(page.getByTestId("self-revoke-note")).toHaveText(es.selfRevoke.note);
      const [account] = await rows("select consent_notice_version, consent_accepted_at from app.accounts where telegram_user_id = $1", [userId]);
      expect(account.consent_notice_version).toBe(V4);
      const date = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "America/Bogota" }).format(account.consent_accepted_at);
      await expect(page.getByTestId("account-notice")).toHaveText(`Versión ${V4}, ${date}`);
      await page.getByTestId("account-notice-toggle").click();
      await expect(page.getByTestId("account-notice-body")).toHaveText(await currentNoticeText());
      await expect(page.getByTestId("account-notice-body")).toContainText(`versión ${V4}`);
    });
  }
});
