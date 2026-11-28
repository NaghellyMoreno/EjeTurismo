import { expect, type Locator, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { A, B, insertListing, insertVersion, MUNICIPALITY_NAME, PEOPLE, pointOf, seedWorld, type Point, type World } from "../helpers/coordinates";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { signInitData, tma } from "../helpers/telegram";
import { snapshot } from "../helpers/travel-routes";
import { toStep } from "./wizard";

// F046: M05, M08, M09 y la pantalla de coordenadas de un atractivo, con Telegram.WebApp simulado. Los textos se escriben aquí
// letra por letra, como los aprueba el contrato (D-257, P6).
const T = {
  latitude: "Latitud (opcional)",
  longitude: "Longitud (opcional)",
  hint: "En grados decimales, por ejemplo 5.0689 y -75.5174. Llena las dos o deja ambas vacías.",
  latRange: "La latitud debe ser un número entre -90 y 90.",
  lonRange: "La longitud debe ser un número entre -180 y 180.",
  latMissing: "Falta la latitud. Llena las dos coordenadas o deja ambas vacías.",
  lonMissing: "Falta la longitud. Llena las dos coordenadas o deja ambas vacías.",
  invalid: "Revisa los campos marcados.",
  mapsRequired: "El enlace de Google Maps es obligatorio.",
  forbidden: "No tienes permiso para cambiar coordenadas.",
  loadError: "No pudimos cargar el atractivo. Inténtalo de nuevo.",
  gone: "El atractivo ya no existe.",
  saveError: "No pudimos guardar las coordenadas. Inténtalo de nuevo.",
  saved: "Coordenadas guardadas.",
  removed: "Coordenadas quitadas.",
  confirmSave: (name: string) => `Vas a guardar las coordenadas de «${name}». Los visitantes las verán de inmediato, sin revisión. ¿Confirmas?`,
  confirmRemove: (name: string) => `Vas a quitar las coordenadas de «${name}». El cambio se aplica de inmediato, sin revisión. ¿Confirmas?`,
  sessionExpired: "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.",
  listTitle: "Atractivos publicados",
  listEmpty: "Todavía no hay atractivos publicados.",
  listError: "No pudimos cargar los atractivos. Inténtalo de nuevo.",
};
const API = "/api/v1/managed-listings";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const NAME = "Atractivo Con Coordenadas";

let owner: Pool;
let world: World;
test.beforeAll(async ({ request }) => {
  owner = ownerPool();
  for (const path of ["/", "/atractivos", `/atractivos/${UNKNOWN}`, "/fichas/nueva", "/api/v1/me"]) await request.get(path, { timeout: 60_000 });
});
test.afterAll(async () => {
  await resetDb(owner);
  await owner.end();
});
test.beforeEach(async () => {
  await resetDb(owner);
  world = await seedWorld(owner);
});

async function openWith(page: Page, initData: string, path: string) {
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `const back = []; window.__back = () => back.slice().forEach((callback) => callback());
        window.Telegram = { WebApp: { initData: ${JSON.stringify(initData)}, ready() {}, BackButton: {
          show() {}, hide() {}, onClick(c) { back.push(c); }, offClick(c) { const i = back.indexOf(c); if (i >= 0) back.splice(i, 1); } } } };`,
    }),
  );
  await page.goto(path);
}
const open = (page: Page, userId: number, path: string) => openWith(page, signInitData({ userId }), path);
const telegramBack = (page: Page) => page.evaluate(() => (window as unknown as { __back: () => void }).__back());

// Registra las peticiones a la API. "Solicitud de guardado": POST o PUT a `/api/v1/managed-listings` o bajo ella.
function requests(page: Page) {
  const log: { method: string; path: string; body: unknown }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/")) log.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
  });
  return {
    log,
    saves: () => log.filter((r) => r.path.startsWith(API) && (r.method === "POST" || r.method === "PUT")),
    managed: () => log.filter((r) => r.path.startsWith(API)),
  };
}

const latitude = (page: Page) => page.getByLabel(T.latitude, { exact: true });
const longitude = (page: Page) => page.getByLabel(T.longitude, { exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("alertdialog");
async function write(page: Page, lat: string, lon: string) {
  await latitude(page).fill(lat);
  await longitude(page).fill(lon);
}

// El mensaje de error enlazado al campo por `aria-describedby`.
async function fieldError(page: Page, field: Locator, message: string) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const ids = (await field.getAttribute("aria-describedby"))!.split(" ");
  const error = page.getByRole("alert").filter({ hasText: message });
  await expect(error).toHaveCount(1);
  expect(ids).toContain(await error.getAttribute("id"));
}
async function noError(field: Locator) {
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
}

interface Invalid {
  label: string;
  lat: string;
  lon: string;
  errors: { latitude?: string; longitude?: string };
}
const INVALID: Invalid[] = [
  { label: "latitud 91", lat: "91", lon: "-75.5174", errors: { latitude: T.latRange } },
  { label: "longitud -181", lat: "5.0689", lon: "-181", errors: { longitude: T.lonRange } },
  { label: "latitud abc", lat: "abc", lon: "-75.5174", errors: { latitude: T.latRange } },
  { label: "longitud abc", lat: "5.0689", lon: "abc", errors: { longitude: T.lonRange } },
  { label: "solo latitud", lat: "5.0689", lon: "", errors: { longitude: T.lonMissing } },
  { label: "solo longitud", lat: "", lon: "-75.5174", errors: { latitude: T.latMissing } },
];
async function expectInvalid(page: Page, item: Invalid) {
  for (const [axis, field] of [["latitude", latitude(page)], ["longitude", longitude(page)]] as const) {
    const message = item.errors[axis];
    if (message) await fieldError(page, field, message);
    else await noError(field);
  }
  await expect(latitude(page)).toHaveValue(item.lat);
  await expect(longitude(page)).toHaveValue(item.lon);
  await expect(dialog(page)).toHaveCount(0);
}

// ---- M05 y M08 -------------------------------------------------------------------------------------------------

type ProviderKind = "establishment" | "route_experience";
const KINDS: ProviderKind[] = ["establishment", "route_experience"];

async function fillListing(page: Page, kind: ProviderKind, name: string) {
  await page.getByTestId(`listing-kind-${kind}`).click();
  await toStep(page, 2);
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Municipio", { exact: true }).selectOption(world.municipalityId);
  await page.getByLabel("Categoría", { exact: true }).selectOption(world.categoryId);
  if (kind === "route_experience") await page.getByLabel("Tipo de experiencia", { exact: true }).selectOption(world.experienceTypeId);
  await page.getByLabel("Descripción", { exact: true }).fill("Descripción ficticia.");
  await page.getByLabel("Horarios", { exact: true }).fill("Todos los días de 8:00 a 17:00");
  await page.getByLabel("Contacto", { exact: true }).fill(CONTACT);
  await page.getByLabel("Enlace de Google Maps", { exact: true }).fill(MAPS_URL);
}
async function saveDraft(page: Page) {
  await page.getByTestId("listing-save").click();
  await page.getByTestId("listing-confirm-yes").click();
  await expect(dialog(page)).toHaveCount(0);
}
async function submit(page: Page) {
  await toStep(page, 5);
  await page.getByTestId("listing-submit").click();
  await page.getByTestId("listing-declaration").check();
  await page.getByTestId("listing-submit-yes").click();
  await expect(page.getByText("Ficha enviada a revisión. El administrador la revisará.")).toBeVisible();
}
const onlyListing = async () => (await owner.query("select id from app.listings")).rows[0].id as string;
const workingCoordinates = (page: Page) => page.getByTestId("listing-coordinates");
const publishedCoordinates = (page: Page) => page.getByTestId("listing-published-coordinates");
const coordinatesTerm = (page: Page) => page.locator("dt", { hasText: /^Coordenadas$/ });

test.describe("1: sin coordenadas", () => {
  for (const kind of KINDS) {
    test(`${kind}: se crea, se envía a revisión y M08 muestra «Sin coordenadas»`, async ({ page }) => {
      const calls = requests(page);
      await open(page, PEOPLE.provider, "/fichas/nueva");
      await fillListing(page, kind, "Ficha Sin Coordenadas");
      await expect(latitude(page)).toHaveValue("");
      await expect(longitude(page)).toHaveValue("");
      await submit(page);
      expect(calls.saves()[0]!.body).toMatchObject({ content: { coordinates: null }, confirmed: true });
      const id = await onlyListing();
      expect(await pointOf(owner, id, "pending")).toBeNull();
      await open(page, PEOPLE.provider, `/fichas/${id}`);
      await expect(coordinatesTerm(page)).toHaveCount(1);
      await expect(workingCoordinates(page)).toHaveText("Sin coordenadas");
    });
  }
});

test.describe("3: valores rechazados en M05", () => {
  for (const kind of KINDS) {
    for (const item of INVALID) {
      test(`${kind} con ${item.label}`, async ({ page }) => {
        const before = await snapshot(owner);
        const calls = requests(page);
        await open(page, PEOPLE.provider, "/fichas/nueva");
        await fillListing(page, kind, "Ficha Con Valor Inválido");
        await write(page, item.lat, item.lon);
        // Desde "Información".
        await page.getByTestId("listing-save").click();
        await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
        await expectInvalid(page, item);
        await expect(page.getByTestId("listing-error")).toHaveText(T.invalid);
        // Desde "Guardar borrador": no ofrece "Siguiente" y devuelve a "Información".
        await page.getByTestId("wizard-next").click();
        await expect(page.getByTestId("wizard-step")).toHaveText("Paso 3 de 5");
        await expect(page.getByTestId("wizard-next")).toHaveCount(0);
        await page.getByTestId("listing-save").click();
        await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
        await expectInvalid(page, item);
        await expect(page.getByTestId("listing-error")).toHaveText(T.invalid);
        expect(calls.saves()).toEqual([]);
        expect(await snapshot(owner)).toEqual(before);
      });
    }

    test(`${kind}: sobre un borrador ya guardado la base conserva lo anterior`, async ({ page }) => {
      const { listingId } = await insertListing(owner, world, { name: "Borrador Guardado", kind, status: "draft", coordinates: A });
      const before = await snapshot(owner);
      const calls = requests(page);
      await open(page, PEOPLE.provider, `/fichas/${listingId}/editar`);
      await expect(latitude(page)).toHaveValue("5.0689");
      for (const item of INVALID) {
        await write(page, item.lat, item.lon);
        await page.getByTestId("listing-save").click();
        await expectInvalid(page, item);
        await expect(page.getByTestId("listing-error")).toHaveText(T.invalid);
        await page.getByTestId("wizard-next").click();
        await expect(page.getByTestId("wizard-next")).toHaveCount(0);
        await page.getByTestId("listing-save").click();
        await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
        await expectInvalid(page, item);
      }
      expect(calls.saves()).toEqual([]);
      expect(await snapshot(owner)).toEqual(before);
    });
  }
});

// ---- M09 y la pantalla de coordenadas --------------------------------------------------------------------------

async function fillAttraction(page: Page, name: string) {
  await page.getByLabel("Nombre", { exact: true }).fill(name);
  await page.getByLabel("Municipio", { exact: true }).selectOption(world.municipalityId);
  await page.getByLabel("Categoría", { exact: true }).selectOption(world.categoryId);
  await page.getByLabel("Descripción", { exact: true }).fill("Descripción ficticia.");
  await page.getByLabel("Horarios", { exact: true }).fill("Todos los días de 8:00 a 17:00");
  await page.getByLabel("Contacto", { exact: true }).fill(CONTACT);
  await page.getByLabel("Enlace de Google Maps", { exact: true }).fill(MAPS_URL);
}
const attraction = (coordinates: Point | null = null, name = NAME) => insertListing(owner, world, { name, kind: "attraction", coordinates });
const attractionItems = (page: Page) => page.getByTestId("attraction-item");
async function openCoordinates(page: Page, listingId: string, userId: number = PEOPLE.admin) {
  await open(page, userId, `/atractivos/${listingId}`);
  await expect(latitude(page)).toBeVisible();
}

test.describe("4: los mismos casos en M09 y en la pantalla de coordenadas", () => {
  test("M09", async ({ page }) => {
    const before = await snapshot(owner);
    const calls = requests(page);
    await open(page, PEOPLE.admin, "/atractivos");
    await fillAttraction(page, "Atractivo Con Valor Inválido");
    for (const item of INVALID) {
      await write(page, item.lat, item.lon);
      await button(page, "Guardar").click();
      await expectInvalid(page, item);
    }
    expect(calls.saves()).toEqual([]);
    expect(await snapshot(owner)).toEqual(before);
  });

  test("pantalla de coordenadas", async ({ page }) => {
    const { listingId } = await attraction(A);
    const before = await snapshot(owner);
    const calls = requests(page);
    await openCoordinates(page, listingId);
    for (const item of INVALID) {
      await write(page, item.lat, item.lon);
      await button(page, "Guardar").click();
      await expectInvalid(page, item);
    }
    expect(calls.saves()).toEqual([]);
    expect(await snapshot(owner)).toEqual(before);
  });
});

test.describe("7: la coma decimal se envía como punto", () => {
  const sent = (body: unknown) => (body as { content?: { coordinates?: unknown }; coordinates?: unknown }).content?.coordinates ?? (body as { coordinates?: unknown }).coordinates;

  test("M05", async ({ page }) => {
    const calls = requests(page);
    await open(page, PEOPLE.provider, "/fichas/nueva");
    await fillListing(page, "establishment", "Ficha Con Coma");
    await write(page, "5,0689", "-75,5174");
    await saveDraft(page);
    await expect(page.getByText("Borrador guardado.")).toBeVisible();
    expect(sent(calls.saves()[0]!.body)).toEqual(A);
    const id = await onlyListing();
    expect(await pointOf(owner, id, "draft")).toEqual(A);
    await open(page, PEOPLE.provider, `/fichas/${id}/editar`);
    await expect(latitude(page)).toHaveValue("5.0689");
    await expect(longitude(page)).toHaveValue("-75.5174");
  });

  test("M09", async ({ page }) => {
    const calls = requests(page);
    await open(page, PEOPLE.admin, "/atractivos");
    await fillAttraction(page, "Atractivo Con Coma");
    await write(page, " 5,0689 ", "-75,5174");
    await button(page, "Guardar").click();
    await button(page, "Confirmar").click();
    await expect(page.getByText("Atractivo registrado y publicado.")).toBeVisible();
    expect(sent(calls.saves()[0]!.body)).toEqual(A);
    expect(await pointOf(owner, await onlyListing(), "published")).toEqual(A);
  });

  test("pantalla de coordenadas", async ({ page }) => {
    const { listingId } = await attraction();
    const calls = requests(page);
    await openCoordinates(page, listingId);
    await write(page, "5,0689", "-75,5174");
    await button(page, "Guardar").click();
    await button(page, "Confirmar").click();
    await expect(page.getByText(T.saved)).toBeVisible();
    expect(sent(calls.saves()[0]!.body)).toEqual(A);
    expect(await pointOf(owner, listingId, "published")).toEqual(A);
  });
});

test.describe("9: escribir, reabrir y ver en M08", () => {
  const values: [string, Point, string, string][] = [
    ["coordenadas B", B, "40.4168", "-3.7038"],
    ["valores muy pequeños", { latitude: 0.0000001, longitude: -0.0000001 }, "0.0000001", "-0.0000001"],
  ];
  for (const kind of KINDS) {
    for (const [label, point, lat, lon] of values) {
      test(`${kind} con ${label}`, async ({ page }) => {
        await open(page, PEOPLE.provider, "/fichas/nueva");
        await fillListing(page, kind, "Ficha Con Coordenadas");
        await write(page, lat, lon);
        await saveDraft(page);
        await expect(page.getByText("Borrador guardado.")).toBeVisible();
        const id = await onlyListing();
        expect(await pointOf(owner, id, "draft")).toEqual(point);

        await open(page, PEOPLE.provider, `/fichas/${id}/editar`);
        await expect(latitude(page)).toHaveValue(lat);
        await expect(longitude(page)).toHaveValue(lon);
        await saveDraft(page);
        await expect(page.getByText("Borrador guardado.")).toBeVisible();
        expect(await pointOf(owner, id, "draft")).toEqual(point);

        await open(page, PEOPLE.provider, `/fichas/${id}`);
        await expect(workingCoordinates(page)).toHaveText(`${lat}, ${lon}`);
      });
    }
  }
});

test.describe("9a: cambiar y quitar desde «Editar ficha»", () => {
  const cases: { label: string; write: [string, string] | null; sent: Point | null; stored: Point | null }[] = [
    { label: "(a) sin tocarlos", write: null, sent: A, stored: A },
    { label: "(b) cambiarlos a B", write: ["40.4168", "-3.7038"], sent: B, stored: B },
    { label: "(c) vaciarlos", write: ["", ""], sent: null, stored: null },
  ];
  for (const item of cases) {
    for (const existingDraft of item.label.startsWith("(c)") ? [false, true] : [false]) {
      test(`${item.label}${existingDraft ? " sobre un borrador existente" : ""}`, async ({ page }) => {
        const { listingId } = await insertListing(owner, world, { name: "Publicada Con A", coordinates: A });
        if (existingDraft) await insertVersion(owner, world, { listingId, number: 2, status: "draft", name: "Publicada Con A", coordinates: A });
        const calls = requests(page);
        await open(page, PEOPLE.provider, `/fichas/${listingId}`);
        await page.getByRole("link", { name: existingDraft ? "Editar borrador" : "Editar ficha", exact: true }).click();
        await expect(latitude(page)).toHaveValue("5.0689");
        await expect(longitude(page)).toHaveValue("-75.5174");
        if (item.write) await write(page, ...item.write);
        await saveDraft(page);
        await expect(page.getByText("Borrador guardado.")).toBeVisible();
        expect((calls.saves()[0]!.body as { content: { coordinates: unknown } }).content.coordinates).toEqual(item.sent);
        expect(await pointOf(owner, listingId, "draft")).toEqual(item.stored);
        expect(await pointOf(owner, listingId, "published")).toEqual(A);
        if (item.stored === null) {
          await open(page, PEOPLE.provider, `/fichas/${listingId}/editar`);
          await expect(latitude(page)).toHaveValue("");
          await expect(longitude(page)).toHaveValue("");
          await open(page, PEOPLE.provider, `/fichas/${listingId}`);
          await expect(workingCoordinates(page)).toHaveText("Sin coordenadas");
          await expect(publishedCoordinates(page)).toHaveText("5.0689, -75.5174");
        }
      });
    }
  }
});

test("10: de una publicada sin coordenadas a A: M08 muestra la versión de trabajo y la publicada", async ({ page }) => {
  const { listingId } = await insertListing(owner, world, { name: "Publicada Sin Coordenadas" });
  await open(page, PEOPLE.provider, `/fichas/${listingId}`);
  await page.getByRole("link", { name: "Editar ficha", exact: true }).click();
  await expect(latitude(page)).toHaveValue("");
  await write(page, "5.0689", "-75.5174");
  await submit(page);
  await open(page, PEOPLE.provider, `/fichas/${listingId}`);
  await expect(workingCoordinates(page)).toHaveText("5.0689, -75.5174");
  await expect(publishedCoordinates(page)).toHaveText("Sin coordenadas");
});

test.describe("18: el enlace de Google Maps sigue obligatorio", () => {
  for (const source of ["borrador nuevo", "edición de una publicada"] as const) {
    test(source, async ({ page }) => {
      const published = source === "edición de una publicada";
      const { listingId } = await insertListing(owner, world, { name: "Ficha Sin Enlace", status: published ? "published" : "draft", coordinates: A });
      const calls = requests(page);
      await open(page, PEOPLE.provider, `/fichas/${listingId}/editar`);
      await expect(latitude(page)).toHaveValue("5.0689");
      await page.getByLabel("Enlace de Google Maps", { exact: true }).fill("");
      await page.getByTestId("wizard-next").click();
      await saveDraft(page);
      await expect(page.getByText("Borrador guardado.")).toBeVisible();
      await toStep(page, 5);
      await page.getByRole("button", { name: "Enviar a revisión", exact: true }).click();
      await expect(page.getByTestId("wizard-step")).toHaveText("Paso 2 de 5");
      await fieldError(page, page.getByLabel("Enlace de Google Maps", { exact: true }), T.mapsRequired);
      await expect(latitude(page)).toHaveValue("5.0689");
      await expect(longitude(page)).toHaveValue("-75.5174");
      await expect(page.getByTestId("listing-submit-dialog")).toHaveCount(0);
      expect(calls.saves().filter((r) => r.path.endsWith("/submission"))).toEqual([]);
      expect(await pointOf(owner, listingId, "draft")).toEqual(A);
      if (published) {
        expect(await pointOf(owner, listingId, "published")).toEqual(A);
        expect((await owner.query("select maps_url from app.listing_versions where listing_id = $1 and status = 'published'", [listingId])).rows[0].maps_url).toBe(MAPS_URL);
      }
    });
  }
});

test.describe("20: «Atractivos publicados» en M09", () => {
  test("con 55 pide todas las páginas y los muestra en el orden del servidor", async ({ page, request }) => {
    for (let i = 1; i <= 55; i++) await attraction(null, `Atractivo ${String(i).padStart(2, "0")}`);
    await insertListing(owner, world, { name: "Establecimiento Publicado" });
    // El orden del servidor es por fecha de actualización: se barajan las fechas para que no coincida con la inserción.
    await owner.query("update app.listing_versions set updated_at = now() - ((('x' || substring(md5(name), 1, 4))::bit(16)::int) || ' seconds')::interval");
    const server: string[] = [];
    for (const number of [1, 2]) {
      const response = await request.get(`${API}?kind=attraction&displayStatus=published&page=${number}&pageSize=50`, { headers: tma(signInitData({ userId: PEOPLE.admin })) });
      server.push(...((await response.json()).items as { name: string }[]).map((i) => i.name));
    }
    expect(server).toHaveLength(55);
    const pages: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname === API) pages.push(url.search);
    });
    await open(page, PEOPLE.admin, "/atractivos");
    await expect(page.getByRole("heading", { name: T.listTitle })).toBeVisible();
    await expect(attractionItems(page)).toHaveCount(55);
    expect(await page.getByTestId("attraction-item-name").allTextContents()).toEqual(server);
    expect(await page.getByTestId("attraction-item-municipality").allTextContents()).toEqual(Array(55).fill(MUNICIPALITY_NAME));
    await expect(page.getByText("Establecimiento Publicado")).toHaveCount(0);
    const queries = pages.map((search) => new URLSearchParams(search));
    expect([...new Set(queries.map((q) => q.get("page")))].sort()).toEqual(["1", "2"]);
    for (const query of queries) expect([query.get("kind"), query.get("displayStatus")]).toEqual(["attraction", "published"]);
    for (const name of [server[0]!, server[54]!]) {
      const link = page.getByRole("link", { name: `Coordenadas de ${name}`, exact: true });
      await expect(link).toHaveText("Coordenadas");
    }
    // La lista va bajo el formulario.
    const form = await page.getByTestId("attraction-save").boundingBox();
    const list = await page.getByRole("heading", { name: T.listTitle }).boundingBox();
    expect(list!.y).toBeGreaterThan(form!.y);
  });

  test("sin atractivos muestra el vacío", async ({ page }) => {
    await insertListing(owner, world, { name: "Establecimiento Publicado" });
    await open(page, PEOPLE.admin, "/atractivos");
    await expect(page.getByText(T.listEmpty)).toBeVisible();
    await expect(attractionItems(page)).toHaveCount(0);
  });

  for (const failure of ["500", "corte"] as const) {
    test(`si la carga falla (${failure}) lo avisa y el formulario sigue disponible`, async ({ page }) => {
      await attraction();
      await page.route(`**${API}?**`, (route) => (failure === "500" ? route.fulfill({ status: 500, body: "{}" }) : route.abort()));
      await open(page, PEOPLE.admin, "/atractivos");
      await expect(page.getByText(T.listError)).toBeVisible();
      await expect(page.getByText(T.listEmpty)).toHaveCount(0);
      await expect(attractionItems(page)).toHaveCount(0);
      await fillAttraction(page, "Atractivo Registrado Sin Lista");
      await button(page, "Guardar").click();
      await button(page, "Confirmar").click();
      await expect(page.getByText("Atractivo registrado y publicado.")).toBeVisible();
    });
  }

  test("prestador y persona sin rol ven el mensaje de permiso y no se pide la lista", async ({ page }) => {
    for (const userId of [PEOPLE.provider, PEOPLE.visitor]) {
      const calls = requests(page);
      await open(page, userId, "/atractivos");
      await expect(page.getByTestId("attraction-forbidden")).toHaveText("No tienes permiso para registrar atractivos.");
      await expect(page.getByRole("heading", { name: T.listTitle })).toHaveCount(0);
      await page.waitForLoadState("networkidle");
      expect(calls.managed()).toEqual([]);
      page.removeAllListeners("request");
    }
  });
});

test.describe("21 a 23: la pantalla de coordenadas", () => {
  test("21: de la lista a la pantalla, confirmar (dos veces) envía un solo PUT y publica", async ({ page }) => {
    const { listingId } = await attraction();
    const calls = requests(page);
    await open(page, PEOPLE.admin, "/atractivos");
    await page.getByRole("link", { name: `Coordenadas de ${NAME}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/atractivos/${listingId}$`));
    await expect(page.getByRole("heading", { name: "Coordenadas del atractivo" })).toBeVisible();
    await expect(page.getByText(NAME)).toBeVisible();
    await expect(page.getByText(MUNICIPALITY_NAME)).toBeVisible();
    await expect(page.getByRole("link", { name: "Enlace de Google Maps" })).toHaveAttribute("href", MAPS_URL);
    await expect(latitude(page)).toHaveValue("");
    await expect(longitude(page)).toHaveValue("");
    await write(page, "5.0689", "-75.5174");
    await button(page, "Guardar").click();
    await expect(dialog(page)).toContainText(T.confirmSave(NAME));
    expect(calls.saves()).toEqual([]);
    await button(page, "Confirmar").evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
    await expect(page.getByText(T.saved)).toBeVisible();
    expect(calls.saves()).toEqual([{ method: "PUT", path: `${API}/${listingId}/coordinates`, body: { coordinates: A, confirmed: true } }]);
    await page.reload();
    await expect(latitude(page)).toHaveValue("5.0689");
    await expect(longitude(page)).toHaveValue("-75.5174");
    expect(await pointOf(owner, listingId, "published")).toEqual(A);
    expect((await owner.query("select status from app.listing_versions")).rows).toEqual([{ status: "published" }]);
  });

  test("22: cambiar, quitar y quitar cuando no hay", async ({ page }) => {
    const { listingId } = await attraction(A);
    const calls = requests(page);
    await openCoordinates(page, listingId);
    await write(page, "40.4168", "-3.7038");
    await button(page, "Guardar").click();
    await expect(dialog(page)).toContainText(T.confirmSave(NAME));
    await button(page, "Confirmar").click();
    await expect(page.getByText(T.saved)).toBeVisible();
    await page.reload();
    await expect(latitude(page)).toHaveValue("40.4168");
    await expect(longitude(page)).toHaveValue("-3.7038");
    expect(await pointOf(owner, listingId, "published")).toEqual(B);

    for (let i = 0; i < 2; i++) {
      // La segunda vuelta es "quitar cuando no hay" (P4).
      await write(page, "", "  ");
      await button(page, "Guardar").click();
      await expect(dialog(page)).toContainText(T.confirmRemove(NAME));
      await button(page, "Confirmar").click();
      await expect(page.getByText(T.removed)).toBeVisible();
      expect(calls.saves().at(-1)!.body).toEqual({ coordinates: null, confirmed: true });
      expect(await pointOf(owner, listingId, "published")).toBeNull();
      await expect(latitude(page)).toHaveValue("");
      await expect(longitude(page)).toHaveValue("");
      await page.reload();
      await expect(latitude(page)).toHaveValue("");
    }
    expect(calls.saves()).toHaveLength(3);
  });

  test("23: cancelar, el botón de volver y «Volver a atractivos» no guardan nada", async ({ page }) => {
    const { listingId } = await attraction(A);
    const before = await snapshot(owner);
    const calls = requests(page);
    await openCoordinates(page, listingId);
    await write(page, "40,4168", "-3,7038");
    await button(page, "Guardar").click();
    await button(page, "Cancelar").click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(latitude(page)).toHaveValue("40,4168");
    await expect(longitude(page)).toHaveValue("-3,7038");

    await button(page, "Guardar").click();
    await expect(dialog(page)).toBeVisible();
    await telegramBack(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/atractivos/${listingId}$`));
    await expect(latitude(page)).toHaveValue("40,4168");

    await page.getByRole("link", { name: "Volver a atractivos" }).click();
    await expect(page).toHaveURL(/\/atractivos$/);
    await expect(attractionItems(page)).toHaveCount(1);
    expect(calls.saves()).toEqual([]);
    expect(await snapshot(owner)).toEqual(before);
  });
});

test("24: registrar con coordenadas publica, actualiza la lista sin recargar y vacía los campos", async ({ page }) => {
  await open(page, PEOPLE.admin, "/atractivos");
  await expect(page.getByText(T.listEmpty)).toBeVisible();
  await page.evaluate(() => void ((window as unknown as { __same?: boolean }).__same = true));
  await fillAttraction(page, "Atractivo Nuevo");
  await write(page, "5.0689", "-75.5174");
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("Atractivo registrado y publicado.")).toBeVisible();
  await expect(page.getByTestId("attraction-item-name")).toHaveText(["Atractivo Nuevo"]);
  await expect(latitude(page)).toHaveValue("");
  await expect(longitude(page)).toHaveValue("");
  expect(await page.evaluate(() => (window as unknown as { __same?: boolean }).__same)).toBe(true);
  expect(await pointOf(owner, await onlyListing(), "published")).toEqual(A);
});

// ---- Acceso y errores ------------------------------------------------------------------------------------------

async function expectNoForm(page: Page) {
  await expect(latitude(page)).toHaveCount(0);
  await expect(longitude(page)).toHaveCount(0);
  await expect(button(page, "Guardar")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enlace de Google Maps" })).toHaveCount(0);
}

test.describe("31: acceso a la pantalla", () => {
  test("prestador y persona sin rol ven el mensaje de permiso sin pedir la ficha", async ({ page }) => {
    const { listingId } = await attraction(A);
    for (const userId of [PEOPLE.provider, PEOPLE.visitor]) {
      const calls = requests(page);
      await open(page, userId, `/atractivos/${listingId}`);
      await expect(page.getByText(T.forbidden)).toBeVisible();
      await expectNoForm(page);
      await page.waitForLoadState("networkidle");
      expect(calls.managed()).toEqual([]);
      page.removeAllListeners("request");
    }
  });

  test("con aviso anterior termina en M01", async ({ page }) => {
    const { listingId } = await attraction(A);
    const calls = requests(page);
    await open(page, PEOPLE.oldNotice, `/atractivos/${listingId}`);
    await expect(page.getByTestId("notice-body")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    expect(calls.managed()).toEqual([]);
  });

  test("sin initData, alterado o vencido muestra la sesión vencida sin pedir la ficha", async ({ page }) => {
    const { listingId } = await attraction(A);
    for (const initData of ["", signInitData({ userId: PEOPLE.admin, token: "9:otro" }), signInitData({ userId: PEOPLE.admin, authDate: Math.floor(Date.now() / 1000) - 3 * 86400 })]) {
      const calls = requests(page);
      await openWith(page, initData, `/atractivos/${listingId}`);
      await expect(page.getByText(T.sessionExpired)).toBeVisible();
      await expectNoForm(page);
      await expect(page.getByText(NAME)).toHaveCount(0);
      expect(calls.managed()).toEqual([]);
      page.removeAllListeners("request");
    }
  });

  test("el administrador con otro identificador u otra ficha ve solo el mensaje de permiso", async ({ page }) => {
    const ids: string[] = [(await insertListing(owner, world, { name: "Borrador Ajeno", status: "draft" })).listingId, UNKNOWN, "no-es-un-id"];
    for (const kind of KINDS) {
      for (const status of ["pending", "published", "rejected"] as const) {
        ids.push((await insertListing(owner, world, { name: `Ajena ${kind} ${status}`, kind, status, coordinates: A })).listingId);
      }
    }
    for (const id of ids) {
      const calls = requests(page);
      await open(page, PEOPLE.admin, `/atractivos/${id}`);
      await expect(page.getByText(T.forbidden)).toBeVisible();
      await expectNoForm(page);
      await expect(page.getByText(/Ajena|Borrador Ajeno/)).toHaveCount(0);
      expect(calls.saves()).toEqual([]);
      page.removeAllListeners("request");
    }
  });

  for (const failure of ["500", "corte"] as const) {
    test(`al cargar, ${failure}: avisa sin formulario`, async ({ page }) => {
      const { listingId } = await attraction(A);
      await page.route(`**${API}/${listingId}`, (route) => (failure === "500" ? route.fulfill({ status: 500, body: "{}" }) : route.abort()));
      await open(page, PEOPLE.admin, `/atractivos/${listingId}`);
      await expect(page.getByText(T.loadError)).toBeVisible();
      await expectNoForm(page);
    });
  }

  const problem = (status: number, body: Record<string, unknown>) => ({
    status,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: "about:blank", title: "Error", status, ...body }),
  });
  async function saveWith(page: Page, answer: ReturnType<typeof problem> | "abort") {
    const { listingId } = await attraction(A);
    await page.route(`**${API}/${listingId}/coordinates`, (route) => (answer === "abort" ? route.abort() : route.fulfill(answer)));
    await openCoordinates(page, listingId);
    await write(page, "40.4168", "-3.7038");
    await button(page, "Guardar").click();
    await button(page, "Confirmar").click();
  }

  test("al guardar, 401: sesión vencida", async ({ page }) => {
    await saveWith(page, problem(401, { code: "unauthenticated" }));
    await expect(page.getByText(T.sessionExpired)).toBeVisible();
    await expectNoForm(page);
  });

  test("al guardar, 403 forbidden: mensaje de permiso", async ({ page }) => {
    await saveWith(page, problem(403, { code: "forbidden" }));
    await expect(page.getByText(T.forbidden)).toBeVisible();
    await expectNoForm(page);
  });

  test("al guardar, 404: el atractivo ya no existe", async ({ page }) => {
    await saveWith(page, problem(404, { code: "not_found" }));
    await expect(page.getByRole("alert").filter({ hasText: T.gone })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });

  test("al guardar, 422: cada mensaje junto a su campo", async ({ page }) => {
    const errors = [
      { field: "coordinates.latitude", code: "out_of_range", message: T.latRange },
      { field: "coordinates.longitude", code: "out_of_range", message: T.lonRange },
    ];
    await saveWith(page, problem(422, { code: "validation_failed", errors }));
    await fieldError(page, latitude(page), T.latRange);
    await fieldError(page, longitude(page), T.lonRange);
    await expect(page.getByRole("alert").filter({ hasText: T.invalid })).toBeVisible();
    await expect(latitude(page)).toHaveValue("40.4168");
    await expect(dialog(page)).toHaveCount(0);
  });

  for (const failure of ["500", "corte"] as const) {
    test(`al guardar, ${failure}: avisa y conserva los datos`, async ({ page }) => {
      await saveWith(page, failure === "500" ? problem(500, { code: "internal_error" }) : "abort");
      await expect(page.getByRole("alert").filter({ hasText: T.saveError })).toBeVisible();
      await expect(latitude(page)).toHaveValue("40.4168");
      await expect(longitude(page)).toHaveValue("-3.7038");
      await expect(button(page, "Guardar")).toBeEnabled();
    });
  }
});

test.describe("31a: aviso nuevo con la pantalla abierta", () => {
  async function publishNotice() {
    await owner.query("update app.privacy_notice_versions set is_current = false");
    await owner.query(
      "insert into app.privacy_notice_versions (version, body_markdown, declaration_text, revocation_note, is_current) select '2026-12-v1', body_markdown, declaration_text, revocation_note, true from app.privacy_notice_versions where version = '2026-11-v4'",
    );
  }
  const audits = async () => Number((await owner.query("select count(*) from app.audit_events")).rows[0].count);
  async function expectNotice(page: Page) {
    await expect(page.getByTestId("notice-body")).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    for (const text of [T.forbidden, T.loadError, T.saveError, T.gone, T.invalid]) await expect(page.getByText(text)).toHaveCount(0);
  }

  test("(a) al cargar, entre la consulta de la cuenta y la de la ficha", async ({ page }) => {
    const { listingId } = await attraction(A);
    const calls = requests(page);
    const answers: string[] = [];
    page.on("response", async (response) => {
      if (new URL(response.url()).pathname === `${API}/${listingId}`) answers.push(`${response.status()} ${(await response.json()).code}`);
    });
    await page.route(`**${API}/${listingId}`, async (route) => {
      await publishNotice();
      await route.continue();
    });
    await open(page, PEOPLE.admin, `/atractivos/${listingId}`);
    await expectNotice(page);
    expect(answers).toEqual(["403 consent_required"]);
    expect(calls.saves()).toEqual([]);
    expect(await pointOf(owner, listingId, "published")).toEqual(A);
    expect(await audits()).toBe(0);
  });

  for (const [label, values, body] of [["con coordenadas", ["40.4168", "-3.7038"], B], ["con null", ["", ""], null]] as const) {
    test(`(b) al guardar ${label}`, async ({ page }) => {
      const { listingId } = await attraction(A);
      const calls = requests(page);
      await openCoordinates(page, listingId);
      await write(page, values[0], values[1]);
      await button(page, "Guardar").click();
      await expect(dialog(page)).toBeVisible();
      await publishNotice();
      const answer = page.waitForResponse((r) => new URL(r.url()).pathname === `${API}/${listingId}/coordinates`);
      await button(page, "Confirmar").click();
      const response = await answer;
      expect([response.status(), (await response.json()).code]).toEqual([403, "consent_required"]);
      await expectNotice(page);
      expect(calls.saves().map((r) => r.body)).toEqual([{ coordinates: body, confirmed: true }]);
      expect(await pointOf(owner, listingId, "published")).toEqual(A);
      expect(await audits()).toBe(0);
    });
  }
});

// ---- Accesibilidad e identidad visual --------------------------------------------------------------------------

async function expectAccessibleFields(page: Page) {
  for (const field of [latitude(page), longitude(page)]) {
    await expect(field).toHaveAttribute("type", "text");
    await expect(field).not.toHaveAttribute("inputmode");
    const ids = (await field.getAttribute("aria-describedby"))!.split(" ");
    const described = await Promise.all(ids.map((id) => page.locator(`#${id}`).innerText()));
    expect(described).toContain(T.hint);
    await noError(field);
  }
}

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
      inner: inner.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > root.clientWidth + 1).length,
    };
  }, selector);
const NO_OVERFLOW = { page: 0, found: true, inner: 0 };

test.describe("34: accesibilidad e identidad visual", () => {
  test("M05: etiqueta, ayuda y errores enlazados", async ({ page }) => {
    await open(page, PEOPLE.provider, "/fichas/nueva");
    await toStep(page, 2);
    await expectAccessibleFields(page);
    await write(page, "abc", "");
    await page.getByTestId("listing-save").click();
    for (const [field, message] of [[latitude(page), T.latRange], [longitude(page), T.lonMissing]] as const) {
      await fieldError(page, field, message);
      const ids = (await field.getAttribute("aria-describedby"))!.split(" ");
      expect(await Promise.all(ids.map((id) => page.locator(`#${id}`).innerText()))).toContain(T.hint);
    }
    await expectPaletteOnly(page);
  });

  test("M09: etiqueta, ayuda, errores, enlaces con nombre accesible y colores", async ({ page }) => {
    await attraction(A, "Mirador Uno");
    await attraction(null, "Mirador Dos");
    await open(page, PEOPLE.admin, "/atractivos");
    await expect(attractionItems(page)).toHaveCount(2);
    await expectAccessibleFields(page);
    for (const name of ["Mirador Uno", "Mirador Dos"]) await expect(page.getByRole("link", { name: `Coordenadas de ${name}`, exact: true })).toHaveCount(1);
    await write(page, "91", "181");
    await button(page, "Guardar").click();
    await fieldError(page, latitude(page), T.latRange);
    await fieldError(page, longitude(page), T.lonRange);
    await expectPaletteOnly(page);
  });

  test("pantalla de coordenadas: etiqueta, ayuda, errores y colores", async ({ page }) => {
    const { listingId } = await attraction(A);
    await openCoordinates(page, listingId);
    await expectAccessibleFields(page);
    await expectPaletteOnly(page);
    await write(page, "91", "181");
    await button(page, "Guardar").click();
    await fieldError(page, latitude(page), T.latRange);
    await fieldError(page, longitude(page), T.lonRange);
    await expectPaletteOnly(page);
    await write(page, "1", "2");
    await button(page, "Guardar").click();
    await expect(dialog(page)).toBeVisible();
    await expectPaletteOnly(page);
    await button(page, "Confirmar").click();
    await expect(page.getByText(T.saved)).toBeVisible();
    await expectPaletteOnly(page);
  });

  test("a 320 px un nombre de 100 caracteres sin espacios no desborda la lista, la pantalla ni las confirmaciones", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const name = "N".repeat(100);
    const { listingId } = await attraction(A, name);
    await open(page, PEOPLE.admin, "/atractivos");
    await expect(attractionItems(page)).toHaveCount(1);
    expect(await overflow(page, "[data-testid='attraction-list'], [data-testid='attraction-item'], [data-testid='attraction-item'] *")).toEqual(NO_OVERFLOW);
    await openCoordinates(page, listingId);
    await expect(page.getByText(name)).toBeVisible();
    const whole = "main, main section, main section p, main a, main input";
    expect(await overflow(page, whole)).toEqual(NO_OVERFLOW);
    for (const [lat, lon, text] of [["1", "2", T.confirmSave(name)], ["", "", T.confirmRemove(name)]] as const) {
      await write(page, lat, lon);
      await button(page, "Guardar").click();
      await expect(dialog(page)).toContainText(text);
      expect(await overflow(page, "[role='alertdialog'], [role='alertdialog'] *")).toEqual(NO_OVERFLOW);
      expect(await overflow(page, whole)).toEqual(NO_OVERFLOW);
      await button(page, "Cancelar").click();
    }
  });
});
