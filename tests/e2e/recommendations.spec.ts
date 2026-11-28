import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import type { Pool } from "pg";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { addVersion, insertListing, MUNICIPALITY_NAME, PEOPLE, places, seedWorld, stored, storedOfVersion, type World } from "../helpers/recommendations";
import { signInitData, tma } from "../helpers/telegram";
import { toStep } from "./wizard";

// F043: M05, M07 y M08 con Telegram.WebApp simulado. Los textos se escriben aquí letra por letra, como los aprueba el
// contrato (D-262, P10).
const T = {
  title: "Recomendaciones (opcional)",
  hint: "Elige hasta 10 lugares publicados para recomendar. Pasan por la revisión de la ficha.",
  place: "Lugar publicado",
  add: "Agregar recomendación",
  empty: "Todavía no hay recomendaciones.",
  choose: "Elige un lugar publicado.",
  noPlaces: "Todavía no hay otros lugares publicados para recomendar.",
  loadError: "No pudimos cargar los lugares publicados. Inténtalo de nuevo.",
  label: "Recomendaciones",
  none: "Sin recomendaciones",
  tooMany: "Puedes recomendar hasta 10 lugares.",
  duplicate: "Ese lugar ya está en tus recomendaciones.",
  notPublished: "Ese lugar no está publicado.",
  invalid: "Revisa los campos marcados.",
  saved: "Borrador guardado.",
  submitted: "Ficha enviada a revisión. El administrador la revisará.",
  declaration: "Debes declarar que tienes la autorización de los guías y contactos.",
  sessionExpired: "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.",
  forbidden: "No tienes permiso para gestionar fichas.",
};
const API = "/api/v1/managed-listings";
const PUBLIC = "/api/v1/public/listings";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

let owner: Pool;
let world: World & { revokedId: string };
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/fichas/nueva", `/fichas/${UNKNOWN}`, `/fichas/${UNKNOWN}/editar`, "/atractivos", `/atractivos/${UNKNOWN}`, "/api/v1/me"]) {
    await request.get(path, { timeout: 60_000 });
  }
});
test.afterAll(async () => {
  await resetDb(owner);
  await owner.end();
});
test.beforeEach(async () => {
  await resetDb(owner);
  world = await seedWorld(owner);
});

async function open(page: Page, userId: number, path: string) {
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({ contentType: "application/javascript", body: `window.Telegram = { WebApp: { initData: ${JSON.stringify(signInitData({ userId }))}, ready() {} } };` }),
  );
  await page.goto(path);
}

// Registra las peticiones a la API. "Solicitud de guardado": POST o PUT a `/api/v1/managed-listings` o bajo ella.
function requests(page: Page) {
  const log: { method: string; path: string; search: string; body: unknown }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/")) log.push({ method: request.method(), path: url.pathname, search: url.search, body: request.postDataJSON() });
  });
  const saves = () => log.filter((r) => r.path.startsWith(API) && (r.method === "POST" || r.method === "PUT"));
  return {
    log,
    saves,
    // Listas enviadas al crear o guardar (sin los envíos a revisión).
    lists: () => saves().filter((r) => !r.path.endsWith("/submission")).map((r) => (r.body as { content: { recommendedListingIds?: string[] } }).content.recommendedListingIds),
    submissions: () => saves().filter((r) => r.path.endsWith("/submission")),
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("alertdialog");
const selector = (page: Page) => page.getByLabel(T.place, { exact: true });
const section = (page: Page) => page.getByRole("group", { name: T.title, exact: true });
const names = (page: Page) => page.getByTestId("listing-recommendation-name");
const sectionError = (page: Page) => page.getByTestId("listing-error-recommendations");
const label = (name: string) => `${name} · ${MUNICIPALITY_NAME}`;
const optionTexts = async (page: Page) => (await selector(page).locator("option").allTextContents()).slice(1);

async function add(page: Page, listingId: string) {
  await selector(page).selectOption(listingId);
  await button(page, T.add).click();
}
async function saveDraft(page: Page) {
  await page.getByTestId("listing-save").click();
  await page.getByTestId("listing-confirm-yes").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText(T.saved)).toBeVisible();
}
async function openEdit(page: Page, listingId: string, userId: number = PEOPLE.provider) {
  await open(page, userId, `/fichas/${listingId}/editar`);
  await expect(section(page)).toBeVisible();
}
async function submit(page: Page) {
  await toStep(page, 5);
  await page.getByTestId("listing-submit").click();
  await page.getByTestId("listing-declaration").check();
  await page.getByTestId("listing-submit-yes").click();
  await expect(page.getByText(T.submitted)).toBeVisible();
}

// Un atractivo y la ficha publicada de otro prestador.
async function twoPlaces() {
  const attraction = (await insertListing(owner, world, { name: "Mirador Recomendado", kind: "attraction" })).listingId;
  const other = (await insertListing(owner, world, { name: "Posada de Otro Prestador", providerId: world.providerBId })).listingId;
  return [attraction, other] as const;
}
const TWO = [label("Mirador Recomendado"), label("Posada de Otro Prestador")];

type ProviderKind = "establishment" | "route_experience";
const KINDS: ProviderKind[] = ["establishment", "route_experience"];

test.describe("1: agregar y guardar", () => {
  for (const kind of KINDS) {
    test(kind, async ({ page }) => {
      const [attraction, other] = await twoPlaces();
      const own = await insertListing(owner, world, { name: "Mi Borrador", kind, status: "draft" });
      const calls = requests(page);
      await openEdit(page, own.listingId);
      await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
      await expect(section(page).getByText(T.empty)).toBeVisible();
      await add(page, attraction);
      await add(page, other);
      await expect(names(page)).toHaveText(TWO);
      await page.getByTestId("listing-save").click();
      await expect(dialog(page)).toBeVisible();
      expect(calls.saves()).toEqual([]);
      await page.getByTestId("listing-confirm-yes").click();
      await expect(page.getByText(T.saved)).toBeVisible();
      expect(calls.lists()).toEqual([[attraction, other]]);
      expect(await storedOfVersion(owner, own.versionId)).toEqual([{ position: 1, id: attraction }, { position: 2, id: other }]);
      await openEdit(page, own.listingId);
      await expect(names(page)).toHaveText(TWO);
    });
  }
});

test.describe("3: qué ofrece el selector", () => {
  test("todas las publicadas menos la que se edita, en el orden del servidor y con todas las páginas", async ({ page, request }) => {
    const expected: string[] = [];
    for (let i = 1; i <= 52; i++) {
      await insertListing(owner, world, { name: `Atractivo ${String(i).padStart(2, "0")}`, kind: "attraction" });
      expected.push(`Atractivo ${String(i).padStart(2, "0")}`);
    }
    await insertListing(owner, world, { name: "Establecimiento Publicado", providerId: world.providerBId });
    await insertListing(owner, world, { name: "Caminata Publicada", kind: "route_experience", providerId: world.providerBId });
    await insertListing(owner, world, { name: "Otra Ficha Propia" });
    await insertListing(owner, world, { name: "De Prestador Revocado", providerId: world.revokedId });
    const edited = await insertListing(owner, world, { name: "Ficha Que Edito" });
    const withPending = await insertListing(owner, world, { name: "Nombre Publicado", providerId: world.providerBId });
    await addVersion(owner, world, { listingId: withPending.listingId, number: 2, status: "pending", name: "Nombre Pendiente" });
    for (const status of ["draft", "pending", "rejected"] as const) await insertListing(owner, world, { name: `Oculta ${status}`, status, providerId: world.providerBId });
    await owner.query("insert into app.travel_routes (name, name_normalized, description) values ('Ruta Viajera Ficticia', 'ruta viajera ficticia', 'Descripción')");
    expected.push("Establecimiento Publicado", "Caminata Publicada", "Otra Ficha Propia", "De Prestador Revocado", "Nombre Publicado");

    const server: string[] = [];
    for (const number of [1, 2]) {
      const response = await request.get(`${PUBLIC}?page=${number}&pageSize=50`, { headers: tma(signInitData({ userId: PEOPLE.provider })) });
      const items = (await response.json()).items as { id: string; name: string }[];
      server.push(...items.filter((i) => i.id !== edited.listingId).map((i) => label(i.name)));
    }
    const calls = requests(page);
    await openEdit(page, edited.listingId);
    const options = await optionTexts(page);
    expect(options).toEqual(server);
    expect([...options].sort()).toEqual(expected.map(label).sort());
    const queries = calls.log.filter((r) => r.path === PUBLIC).map((r) => new URLSearchParams(r.search).get("page"));
    expect([...new Set(queries)].sort()).toEqual(["1", "2"]);
  });
});

test.describe("4: repetir, ordenar y quitar", () => {
  test("avisos, orden y lo guardado coincide con lo mostrado", async ({ page }) => {
    const ids = await places(owner, world, 3);
    const [a, b, c] = ["Lugar 01", "Lugar 02", "Lugar 03"].map(label);
    const own = await insertListing(owner, world, { name: "Mi Borrador", status: "draft" });
    const calls = requests(page);
    await openEdit(page, own.listingId);
    await button(page, T.add).click();
    await expect(sectionError(page)).toHaveText(T.choose);
    await expect(names(page)).toHaveCount(0);
    for (const id of ids) await add(page, id);
    await expect(sectionError(page)).toHaveCount(0);
    await add(page, ids[0]!);
    await expect(sectionError(page)).toHaveText(T.duplicate);
    await expect(names(page)).toHaveText([a!, b!, c!]);

    await expect(button(page, `Subir ${a}`)).toBeDisabled();
    await expect(button(page, `Bajar ${c}`)).toBeDisabled();
    await button(page, `Subir ${c}`).click();
    await expect(names(page)).toHaveText([a!, c!, b!]);
    await button(page, `Bajar ${a}`).click();
    await expect(names(page)).toHaveText([c!, a!, b!]);
    await button(page, `Quitar ${a}`).click();
    await expect(names(page)).toHaveText([c!, b!]);
    await saveDraft(page);
    expect(calls.lists()).toEqual([[ids[2], ids[1]]]);
    expect(await stored(owner, own.listingId, "draft")).toEqual([ids[2], ids[1]]);

    await button(page, `Quitar ${c}`).click();
    await button(page, `Quitar ${b}`).click();
    await expect(section(page).getByText(T.empty)).toBeVisible();
    await saveDraft(page);
    expect(calls.lists().at(-1)).toEqual([]);
    expect(await stored(owner, own.listingId, "draft")).toEqual([]);
  });
});

test("6: la undécima se rechaza en pantalla y se guardan las 10", async ({ page }) => {
  const ids = await places(owner, world, 11);
  const own = await insertListing(owner, world, { name: "Mi Borrador", status: "draft", recommendations: ids.slice(0, 10) });
  const calls = requests(page);
  await openEdit(page, own.listingId);
  await expect(names(page)).toHaveCount(10);
  await add(page, ids[10]!);
  await expect(sectionError(page)).toHaveText(T.tooMany);
  await expect(names(page)).toHaveCount(10);
  expect(calls.saves()).toEqual([]);
  await saveDraft(page);
  expect(await stored(owner, own.listingId, "draft")).toEqual(ids.slice(0, 10));
});

test("8: enviar a revisión exige declaración y confirmación, y la pendiente queda con la lista", async ({ page }) => {
  const [attraction, other] = await twoPlaces();
  const own = await insertListing(owner, world, { name: "Para Enviar", status: "draft" });
  const calls = requests(page);
  await openEdit(page, own.listingId);
  await add(page, other);
  await add(page, attraction);
  await toStep(page, 5);
  await page.getByTestId("listing-submit").click();
  const before = calls.saves().length;
  await page.getByTestId("listing-submit-yes").click();
  await expect(page.getByText(T.declaration)).toBeVisible();
  await page.getByTestId("listing-submit-no").click();
  await expect(dialog(page)).toHaveCount(0);
  expect(calls.saves()).toHaveLength(before);
  expect(calls.submissions()).toEqual([]);
  await submit(page);
  expect(calls.submissions()).toHaveLength(1);
  expect(await stored(owner, own.listingId, "pending")).toEqual([other, attraction]);
});

const working = (page: Page) => page.getByTestId("listing-recommendations").getByRole("listitem");
const published = (page: Page) => page.getByTestId("listing-published-recommendations").getByRole("listitem");

test("17: «Editar ficha» copia la lista publicada y M08 muestra las dos versiones", async ({ page }) => {
  const [attraction, other] = await twoPlaces();
  const own = await insertListing(owner, world, { name: "Publicada", recommendations: [attraction, other] });
  await open(page, PEOPLE.provider, `/fichas/${own.listingId}`);
  await expect(working(page)).toHaveText(TWO);
  await page.getByRole("link", { name: "Editar ficha", exact: true }).click();
  await expect(names(page)).toHaveText(TWO);
  await saveDraft(page);
  expect(await stored(owner, own.listingId, "draft")).toEqual([attraction, other]);
  await button(page, `Subir ${TWO[1]}`).click();
  await submit(page);
  await open(page, PEOPLE.provider, `/fichas/${own.listingId}`);
  await expect(working(page)).toHaveText([TWO[1]!, TWO[0]!]);
  await expect(published(page)).toHaveText(TWO);
  expect(await stored(owner, own.listingId, "pending")).toEqual([other, attraction]);
  expect(await stored(owner, own.listingId, "published")).toEqual([attraction, other]);
});

test("19: tras el rechazo M08 muestra las dos listas y «Corregir y reenviar» precarga la rechazada", async ({ page }) => {
  const [attraction, other] = await twoPlaces();
  const own = await insertListing(owner, world, { name: "Rechazada", recommendations: [attraction] });
  await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "rejected", name: "Rechazada", recommendations: [other, attraction] });
  await open(page, PEOPLE.provider, `/fichas/${own.listingId}`);
  await expect(page.getByTestId("listing-rejection-reason")).toHaveText("Motivo ficticio");
  await expect(published(page)).toHaveText([TWO[0]!]);
  await expect(page.getByTestId("listing-working").getByRole("heading", { name: "Versión de trabajo" })).toBeVisible();
  await expect(working(page)).toHaveText([TWO[1]!, TWO[0]!]);
  await page.getByRole("link", { name: "Corregir y reenviar", exact: true }).click();
  await expect(names(page)).toHaveText([TWO[1]!, TWO[0]!]);
});

test.describe("21: son opcionales", () => {
  for (const kind of KINDS) {
    test(`${kind}: se envía sin elegir y M08 muestra «Sin recomendaciones»`, async ({ page }) => {
      await twoPlaces();
      const calls = requests(page);
      await open(page, PEOPLE.provider, "/fichas/nueva");
      await page.getByTestId(`listing-kind-${kind}`).click();
      await toStep(page, 2);
      await page.getByLabel("Nombre", { exact: true }).fill("Sin Lugares");
      await page.getByLabel("Municipio", { exact: true }).selectOption(world.municipalityId);
      await page.getByLabel("Categoría", { exact: true }).selectOption(world.categoryId);
      if (kind === "route_experience") await page.getByLabel("Tipo de experiencia", { exact: true }).selectOption(world.experienceTypeId);
      await page.getByLabel("Descripción", { exact: true }).fill("Descripción ficticia.");
      await page.getByLabel("Horarios", { exact: true }).fill("Todos los días de 8:00 a 17:00");
      await page.getByLabel("Contacto", { exact: true }).fill(CONTACT);
      await page.getByLabel("Enlace de Google Maps", { exact: true }).fill(MAPS_URL);
      await submit(page);
      expect(calls.lists()[0]).toEqual([]);
      const id = (await owner.query("select l.id from app.listings l join app.listing_versions v on v.listing_id = l.id where v.name = 'Sin Lugares'")).rows[0].id as string;
      expect(await stored(owner, id, "pending")).toEqual([]);
      await open(page, PEOPLE.provider, `/fichas/${id}`);
      await expect(page.locator("dt", { hasText: /^Recomendaciones$/ })).toHaveCount(1);
      await expect(page.getByTestId("listing-recommendations")).toHaveText(T.none);
    });
  }
});

test("22: los atractivos no muestran recomendaciones ni las envían", async ({ page }) => {
  const [attraction] = await twoPlaces();
  const absent = async () => {
    // Texto por texto: los nombres sembrados (lugar, municipio, categoría) también contienen «Recomend…».
    for (const text of [T.title, T.hint, T.empty, T.noPlaces, T.loadError, T.label, T.none]) await expect(page.getByText(text, { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("recommendation-section")).toHaveCount(0);
    await expect(page.getByTestId("listing-recommendations")).toHaveCount(0);
    await expect(selector(page)).toHaveCount(0);
    await expect(button(page, T.add)).toHaveCount(0);
  };
  const calls = requests(page);
  await open(page, PEOPLE.admin, `/atractivos/${attraction}`);
  await expect(page.getByLabel("Latitud (opcional)", { exact: true })).toBeVisible();
  await absent();
  await open(page, PEOPLE.admin, "/atractivos");
  await expect(page.getByLabel("Nombre", { exact: true })).toBeVisible();
  await absent();
  await page.getByLabel("Nombre", { exact: true }).fill("Atractivo Nuevo");
  await page.getByLabel("Municipio", { exact: true }).selectOption(world.municipalityId);
  await page.getByLabel("Categoría", { exact: true }).selectOption(world.categoryId);
  await page.getByLabel("Descripción", { exact: true }).fill("Descripción ficticia.");
  await page.getByLabel("Horarios", { exact: true }).fill("Todos los días de 8:00 a 17:00");
  await page.getByLabel("Contacto", { exact: true }).fill(CONTACT);
  await page.getByLabel("Enlace de Google Maps", { exact: true }).fill(MAPS_URL);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("Atractivo registrado y publicado.")).toBeVisible();
  expect(calls.saves()).toHaveLength(1);
  expect((calls.saves()[0]!.body as { content: object }).content).not.toHaveProperty("recommendedListingIds");
});

// ---- Errores ---------------------------------------------------------------------------------------------------

const problem = (status: number, code: string, errors?: unknown) => ({
  status,
  contentType: "application/problem+json",
  body: JSON.stringify({ type: "about:blank", title: "Error", status, code, ...(errors ? { errors } : {}) }),
});
const PUBLIC_PATTERN = `**${PUBLIC}?**`;

test.describe("25: carga y errores del selector", () => {
  const failures: [string, (route: Route) => Promise<void>][] = [
    ["un 500", (route) => route.fulfill(problem(500, "internal_error"))],
    ["un corte de red", (route) => route.abort()],
  ];
  for (const [name, failure] of failures) {
    test(`con ${name} avisa, el formulario sigue usable y guardar conserva la lista`, async ({ page }) => {
      const [attraction, other] = await twoPlaces();
      const own = await insertListing(owner, world, { name: "Con Lista", status: "draft", recommendations: [other, attraction] });
      await page.route(PUBLIC_PATTERN, failure);
      const calls = requests(page);
      await openEdit(page, own.listingId);
      await expect(page.getByRole("alert").filter({ hasText: T.loadError })).toHaveCount(1);
      await expect(section(page).getByText(T.noPlaces)).toHaveCount(0);
      await expect(names(page)).toHaveText([TWO[1]!, TWO[0]!]);
      await page.getByLabel("Horarios", { exact: true }).fill("Lunes a viernes");
      await saveDraft(page);
      expect(calls.lists()).toEqual([[other, attraction]]);
      expect(await stored(owner, own.listingId, "draft")).toEqual([other, attraction]);
    });
  }

  test("si falla una página posterior tampoco ofrece una lista a medias", async ({ page }) => {
    await places(owner, world, 51);
    const own = await insertListing(owner, world, { name: "Mi Borrador", status: "draft" });
    await page.route(PUBLIC_PATTERN, (route) => (new URL(route.request().url()).searchParams.get("page") === "2" ? route.fulfill(problem(500, "internal_error")) : route.fallback()));
    await openEdit(page, own.listingId);
    await expect(page.getByText(T.loadError)).toBeVisible();
    await expect(selector(page)).toHaveCount(0);
  });

  test("sin otros lugares publicados lo dice", async ({ page }) => {
    const own = await insertListing(owner, world, { name: "La Única" });
    await openEdit(page, own.listingId);
    await expect(section(page).getByText(T.noPlaces)).toBeVisible();
    await expect(section(page).getByText(T.empty)).toBeVisible();
    await expect(selector(page)).toHaveCount(0);
    await expect(page.getByText(T.loadError)).toHaveCount(0);
  });

  for (const [status, code, message] of [[401, "unauthenticated", T.sessionExpired], [403, "forbidden", T.forbidden]] as const) {
    test(`un ${status} al cargar los lugares muestra el mensaje de siempre`, async ({ page }) => {
      const own = await insertListing(owner, world, { name: "Mi Borrador", status: "draft" });
      await page.route(PUBLIC_PATTERN, (route) => route.fulfill(problem(status, code)));
      await open(page, PEOPLE.provider, `/fichas/${own.listingId}/editar`);
      await expect(page.getByText(message)).toBeVisible();
      await expect(section(page)).toHaveCount(0);
    });
  }

  const errors = [
    { field: "recommendedListingIds[1]", code: "not_published", message: T.notPublished },
    { field: "recommendedListingIds", code: "too_many", message: T.tooMany },
  ];
  const expectServerErrors = async (page: Page) => {
    await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
    await expect(page.getByTestId("listing-error")).toHaveText(T.invalid);
    const second = page.getByTestId("listing-recommendation").nth(1);
    await expect(second.getByRole("alert")).toHaveText(T.notPublished);
    await expect(second).toHaveAttribute("aria-describedby", (await second.getByRole("alert").getAttribute("id"))!);
    await expect(page.getByTestId("listing-recommendation").nth(0).getByRole("alert")).toHaveCount(0);
    await expect(sectionError(page)).toHaveText(T.tooMany);
    expect((await selector(page).getAttribute("aria-describedby"))!.split(" ")).toContain(await sectionError(page).getAttribute("id"));
  };

  for (const moment of ["al guardar", "al enviar"] as const) {
    test(`un 422 ${moment} muestra «Información» con cada error en su lugar`, async ({ page }) => {
      const [attraction, other] = await twoPlaces();
      const own = await insertListing(owner, world, { name: "Con Errores", status: "draft", recommendations: [attraction, other] });
      await page.route(moment === "al guardar" ? `**${API}/*/draft` : `**${API}/*/submission`, (route) => route.fulfill(problem(422, "validation_failed", errors)));
      const calls = requests(page);
      await openEdit(page, own.listingId);
      if (moment === "al guardar") {
        await page.getByTestId("listing-save").click();
        await page.getByTestId("listing-confirm-yes").click();
      } else {
        await toStep(page, 5);
        await page.getByTestId("listing-submit").click();
        await page.getByTestId("listing-declaration").check();
        await page.getByTestId("listing-submit-yes").click();
      }
      await expectServerErrors(page);
      await expect(names(page)).toHaveText(TWO);
      expect(calls.submissions()).toHaveLength(moment === "al enviar" ? 1 : 0);
      // Al cambiar la lista, los errores dejan de corresponder.
      await button(page, `Subir ${TWO[1]}`).click();
      await expect(page.getByText(T.notPublished)).toHaveCount(0);
      await expect(sectionError(page)).toHaveCount(0);
    });
  }

  test("un lugar que dejó de estar publicado no se muestra y se puede enviar sin él", async ({ page }) => {
    const [attraction, other] = await twoPlaces();
    const own = await insertListing(owner, world, { name: "Sin El Retirado", status: "draft", recommendations: [attraction, other] });
    await owner.query("update app.listing_versions set status = 'superseded' where listing_id = $1", [attraction]);
    await openEdit(page, own.listingId);
    await expect(names(page)).toHaveText([TWO[1]!]);
    await submit(page);
    expect(await stored(owner, own.listingId, "pending")).toEqual([other]);
  });
});

// ---- Accesibilidad e identidad visual --------------------------------------------------------------------------

async function expectPaletteOnly(page: Page) {
  const values = await page.locator("body *").evaluateAll((elements) => {
    const out: { tag: string; prop: string; value: string }[] = [];
    for (const el of elements) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || (rect.width === 0 && rect.height === 0)) continue;
      for (const prop of ["color", "backgroundColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor"] as const) {
        out.push({ tag: el.tagName.toLowerCase() + (el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""), prop, value: style[prop] });
      }
    }
    return out;
  });
  const hex = (css: string) => {
    const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) return css;
    if (m[4] !== undefined && Number(m[4]) === 0) return "transparent";
    return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("").toUpperCase();
  };
  const palette = new Set(["#659287", "#3F6B5F", "#88BDA4", "#B1D3B9", "#E6F2DD", "#C1FF72", "#1F3A33", "#FFFFFF", "transparent"]);
  expect(values.filter((c) => !palette.has(hex(c.value))).map((c) => `${c.tag} ${c.prop} ${c.value}`)).toEqual([]);
}

const overflow = (page: Page, selector: string) =>
  page.evaluate((query) => {
    const root = document.documentElement;
    const inner = [...document.querySelectorAll<HTMLElement>(query)];
    return {
      page: root.scrollWidth - root.clientWidth,
      found: inner.length > 0,
      inner: inner.filter((el) => el.tagName !== "OPTION" && (el.getBoundingClientRect().right > root.clientWidth + 1 || (el.tagName !== "SELECT" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1))).length,
    };
  }, selector);
const NO_OVERFLOW = { page: 0, found: true, inner: 0 };

const describedTexts = async (page: Page, field: Locator) => {
  const ids = (await field.getAttribute("aria-describedby"))!.split(" ");
  return Promise.all(ids.map((id) => page.locator(`#${id}`).innerText()));
};

test.describe("29: accesibilidad e identidad visual", () => {
  test("etiqueta, ayuda y errores enlazados, y los botones se usan con teclado", async ({ page }) => {
    await places(owner, world, 3);
    const own = await insertListing(owner, world, { name: "Mi Borrador", status: "draft" });
    await openEdit(page, own.listingId);
    await expect(selector(page)).toHaveCount(1);
    expect(await describedTexts(page, selector(page))).toEqual([T.hint]);
    await expectPaletteOnly(page);
    await button(page, T.add).click();
    await expect(page.getByRole("alert").filter({ hasText: T.choose })).toHaveCount(1);
    await expect(selector(page)).toHaveAttribute("aria-invalid", "true");
    expect(await describedTexts(page, selector(page))).toEqual([T.choose, T.hint]);
    await expectPaletteOnly(page);

    for (const name of ["Lugar 01", "Lugar 02", "Lugar 03"]) {
      await selector(page).selectOption({ label: label(name) });
      await button(page, T.add).focus();
      await page.keyboard.press("Enter");
    }
    const [a, b, c] = ["Lugar 01", "Lugar 02", "Lugar 03"].map(label);
    await expect(names(page)).toHaveText([a!, b!, c!]);
    for (const place of [a, b, c]) {
      for (const action of ["Subir", "Bajar", "Quitar"]) await expect(page.getByRole("button", { name: `${action} ${place}`, exact: true })).toHaveCount(1);
    }
    await button(page, `Subir ${c}`).focus();
    await page.keyboard.press("Enter");
    await expect(names(page)).toHaveText([a!, c!, b!]);
    await button(page, `Bajar ${a}`).focus();
    await page.keyboard.press("Space");
    await expect(names(page)).toHaveText([c!, a!, b!]);
    await button(page, `Quitar ${a}`).focus();
    await page.keyboard.press("Enter");
    await expect(names(page)).toHaveText([c!, b!]);
    // El orden de tabulación recorre los botones habilitados de cada lugar.
    await button(page, `Bajar ${c}`).focus();
    await page.keyboard.press("Tab");
    await expect(button(page, `Quitar ${c}`)).toBeFocused();
    await expectPaletteOnly(page);
    await saveDraft(page);
    await open(page, PEOPLE.provider, `/fichas/${own.listingId}`);
    await expect(working(page)).toHaveText([c!, b!]);
    await expectPaletteOnly(page);
  });

  test("a 320 px, 10 lugares de nombre de 100 caracteres sin espacios no desbordan M05 ni M08", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      ids.push((await insertListing(owner, world, { name: `${String(i).padStart(2, "0")}${"N".repeat(98)}`, kind: "attraction" })).listingId);
    }
    const own = await insertListing(owner, world, { name: "Publicada", recommendations: ids });
    await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "draft", name: "Publicada", recommendations: [...ids].reverse() });
    await openEdit(page, own.listingId);
    await expect(names(page)).toHaveCount(10);
    const form = "main, main section, [data-testid='recommendation-section'], [data-testid='recommendation-section'] *";
    expect(await overflow(page, form)).toEqual(NO_OVERFLOW);
    await selector(page).selectOption(ids[0]!);
    await button(page, T.add).click();
    await expect(sectionError(page)).toHaveText(T.duplicate);
    expect(await overflow(page, form)).toEqual(NO_OVERFLOW);
    await expectPaletteOnly(page);
    await open(page, PEOPLE.provider, `/fichas/${own.listingId}`);
    await expect(working(page)).toHaveCount(10);
    await expect(published(page)).toHaveCount(10);
    expect(await overflow(page, "main, main section, main dl, main dl *")).toEqual(NO_OVERFLOW);
    await expectPaletteOnly(page);
  });
});
