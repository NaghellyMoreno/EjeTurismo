import { expect, type Page, test } from "@playwright/test";
import type { Pool } from "pg";
import { ownerPool, resetDb } from "../helpers/db";
import { signInitData } from "../helpers/telegram";
import {
  insertPlace,
  insertRoute,
  MANIZALES,
  PEOPLE,
  PLACE_NAMES,
  routeRows,
  seedPeople,
  seedPlaces,
  snapshot,
  SUPIA,
  type People,
  type Places,
} from "../helpers/travel-routes";

// F040, criterios 1 a 3a, 5, 6, 9, 11, 13, 13a, 15, 17, 19, 20, 24, 25 y 30: pantalla M16 con Telegram.WebApp simulado.
// Los textos se escriben aquí letra por letra, como los aprueba el contrato (D-249, P6).
let owner: Pool;
let people: People;
let places: Places;
test.beforeAll(() => void (owner = ownerPool()));
test.afterAll(() => owner.end());
test.beforeEach(async () => {
  await resetDb(owner);
  people = await seedPeople(owner);
  places = await seedPlaces(owner, people.providerId);
});

const LABEL = {
  attraction: `${PLACE_NAMES.attraction} · ${MANIZALES.name}`,
  establishment: `${PLACE_NAMES.establishment} · ${SUPIA.name}`,
  routeExperience: `${PLACE_NAMES.routeExperience} · ${MANIZALES.name}`,
  withPending: `${PLACE_NAMES.withPending} · ${SUPIA.name}`,
};

async function open(page: Page, userId: number | null, path = "/rutas") {
  const initData = userId === null ? "" : signInitData({ userId });
  await page.unroute("https://telegram.org/js/telegram-web-app.js");
  await page.route("https://telegram.org/js/telegram-web-app.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `const back = []; window.__back = () => back.forEach((callback) => callback());
        window.Telegram = { WebApp: { initData: ${JSON.stringify(initData)}, ready() {}, BackButton: {
          show() {}, hide() {}, onClick(c) { back.push(c); }, offClick(c) { const i = back.indexOf(c); if (i >= 0) back.splice(i, 1); } } } };`,
    }),
  );
  await page.goto(path);
}

// Registra las peticiones a la API: método, ruta y cuerpo.
function requests(page: Page) {
  const log: { method: string; path: string; body: unknown }[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/")) log.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
  });
  return { log, saves: () => log.filter((r) => r.path.startsWith("/api/v1/travel-routes") && (r.method === "POST" || r.method === "PUT")) };
}

const screen = (page: Page) => page.getByTestId("travel-routes-screen");
const nameField = (page: Page) => page.getByLabel("Nombre", { exact: true });
const descriptionField = (page: Page) => page.getByLabel("Descripción", { exact: true });
const municipalityField = (page: Page) => page.getByLabel("Municipio (opcional)");
const placeField = (page: Page) => page.getByLabel("Ficha publicada");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const stops = (page: Page) => page.getByTestId("travel-route-stop-name");
const stopsError = (page: Page) => page.getByTestId("travel-route-error-stops");
const items = (page: Page) => page.getByTestId("travel-route-item");

async function addStop(page: Page, label: string) {
  await placeField(page).selectOption({ label });
  await button(page, "Agregar parada").click();
}
async function openNew(page: Page, userId: number = PEOPLE.adminA) {
  await open(page, userId);
  await button(page, "Nueva ruta").click();
}
async function fill(page: Page, name: string, description = "Recorrido ficticio.") {
  await nameField(page).fill(name);
  await descriptionField(page).fill(description);
}
const openRoute = (page: Page, name: string) => page.getByRole("button", { name, exact: false }).filter({ hasText: name }).click();
const errorFor = async (page: Page, field: ReturnType<typeof nameField>, message: string) => {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const id = await field.getAttribute("aria-describedby");
  const error = page.locator(`#${id}`);
  await expect(error).toHaveText(message);
  await expect(error).toHaveAttribute("role", "alert");
};

test("1: el administrador entra desde su inicio a la lista vacía y al formulario; otros no ven la tarjeta", async ({ page }) => {
  await open(page, PEOPLE.adminA, "/");
  const card = page.getByTestId("travel-routes-link");
  await expect(card).toContainText("Rutas viajeras");
  await expect(card).toContainText("Itinerarios con paradas en orden");
  await card.click();
  await expect(page).toHaveURL(/\/rutas$/);
  await expect(page.getByRole("heading", { name: "Rutas viajeras", level: 1 })).toBeVisible();
  await expect(page.getByText("Todavía no hay rutas viajeras.")).toBeVisible();
  await button(page, "Nueva ruta").click();
  await expect(page.getByRole("heading", { name: "Nueva ruta" })).toBeVisible();
  await expect(nameField(page)).toBeVisible();
  await expect(descriptionField(page)).toBeVisible();
  await expect(municipalityField(page)).toHaveValue("");
  await expect(municipalityField(page).locator("option:checked")).toHaveText("Sin municipio");
  await expect(placeField(page).locator("option:checked")).toHaveText("Elige una opción");
  await expect(page.getByText("Paradas", { exact: true })).toBeVisible();
  await expect(page.getByText("Todavía no hay paradas.")).toBeVisible();
  await expect(button(page, "Guardar")).toBeVisible();

  for (const userId of [PEOPLE.provider, PEOPLE.visitor]) {
    await open(page, userId, "/");
    await expect(page.getByTestId("miniapp-home")).toBeVisible();
    await expect(page.getByTestId(userId === PEOPLE.provider ? "role-provider" : "register-hint")).toBeVisible();
    await expect(page.getByTestId("travel-routes-link")).toHaveCount(0);
  }
});

test("1a: con 55 rutas pide todas las páginas, las muestra en orden con su resumen y abre las de 1 y 0 paradas", async ({ page }) => {
  const expected = ["ábaco", "Abeja", "ámbar", "Andes", "balcón", "Bambú", "éxito"];
  for (let i = 1; i <= 46; i++) expected.push(`Ruta ${String(i).padStart(2, "0")}`);
  const withOne = "Faro de una parada";
  const empty = "Zona sin paradas";
  expected.splice(7, 0, withOne);
  expected.push(empty);
  expect(expected).toHaveLength(55);
  for (const name of [...expected].reverse()) {
    if (name === withOne) await insertRoute(owner, { name, municipalityId: SUPIA.id, stops: [places.attraction] });
    else if (name === empty) await insertRoute(owner, { name });
    else if (name === "ábaco") await insertRoute(owner, { name, municipalityId: MANIZALES.id, stops: [places.attraction, places.establishment] });
    else await insertRoute(owner, { name, stops: [places.attraction, places.establishment] });
  }
  const before = await snapshot(owner);
  const calls = requests(page);
  const pages: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.pathname === "/api/v1/travel-routes") pages.push(url.searchParams.get("page") ?? "1");
  });
  await open(page, PEOPLE.adminA);
  await expect(items(page)).toHaveCount(55);
  expect(await page.getByTestId("travel-route-item-name").allTextContents()).toEqual(expected);
  expect([...new Set(pages)].sort()).toEqual(["1", "2"]);
  const summary = (name: string) => items(page).filter({ hasText: name }).getByTestId("travel-route-summary");
  await expect(summary("ábaco")).toHaveText("Manizales · 2 paradas");
  await expect(summary("Abeja")).toHaveText("2 paradas");
  await expect(summary(withOne)).toHaveText("Supía · 1 parada");
  await expect(summary(empty)).toHaveText("0 paradas");

  for (const [name, count] of [[withOne, 1], [empty, 0]] as const) {
    await openRoute(page, name);
    await expect(page.getByRole("heading", { name: "Editar ruta" })).toBeVisible();
    await expect(nameField(page)).toHaveValue(name);
    await expect(stops(page)).toHaveCount(count);
    await button(page, "Guardar").click();
    await expect(stopsError(page)).toHaveText("Elige al menos 2 paradas.");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await button(page, "Cancelar").click();
    await expect(items(page)).toHaveCount(55);
  }
  expect(calls.saves()).toEqual([]);
  expect(await snapshot(owner)).toEqual(before);
});

for (const { label, field, message, value } of [
  { label: "nombre vacío", field: "name", message: "El nombre es obligatorio.", value: "" },
  { label: "nombre con espacios", field: "name", message: "El nombre es obligatorio.", value: "   " },
  { label: "descripción vacía", field: "description", message: "La descripción es obligatoria.", value: "" },
  { label: "descripción con espacios", field: "description", message: "La descripción es obligatoria.", value: "  \n  " },
] as const) {
  test(`2: ${label} no pide confirmación ni guarda`, async ({ page }) => {
    const before = await snapshot(owner);
    const calls = requests(page);
    await openNew(page);
    await fill(page, field === "name" ? value : "Ruta Ficticia", field === "description" ? value : "Recorrido ficticio.");
    await addStop(page, LABEL.attraction);
    await addStop(page, LABEL.establishment);
    await button(page, "Guardar").click();
    await errorFor(page, field === "name" ? nameField(page) : descriptionField(page), message);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(nameField(page)).toHaveValue(field === "name" ? value : "Ruta Ficticia");
    await expect(descriptionField(page)).toHaveValue(field === "description" ? value : "Recorrido ficticio.");
    await expect(stops(page)).toHaveCount(2);
    expect(calls.saves()).toEqual([]);
    expect(await snapshot(owner)).toEqual(before);
  });
}

test("3: nombre de 101 y descripción de 1501 muestran los dos errores sin recortar", async ({ page }) => {
  const before = await snapshot(owner);
  const calls = requests(page);
  await openNew(page);
  const name = "n".repeat(101);
  const description = "d".repeat(1501);
  await fill(page, name, description);
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await errorFor(page, nameField(page), "El nombre admite hasta 100 caracteres.");
  await errorFor(page, descriptionField(page), "La descripción admite hasta 1500 caracteres.");
  await expect(nameField(page)).toHaveValue(name);
  await expect(descriptionField(page)).toHaveValue(description);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(calls.saves()).toEqual([]);
  expect(await snapshot(owner)).toEqual(before);
});

test("3a: 100 y 1500 puntos de código con tildes, emojis y saltos de línea se guardan completos", async ({ page }) => {
  const name = `Á${"🌄".repeat(98)}ñ`;
  const description = `Línea uno\nLínea dos\n${"🌿".repeat(1500 - 21)}é`;
  expect([...name]).toHaveLength(100);
  expect([...description]).toHaveLength(1500);
  const calls = requests(page);
  await openNew(page);
  await fill(page, name, description);
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(screen(page).getByRole("alert")).toHaveCount(0);
  await button(page, "Confirmar").click();
  await expect(page.getByText("Ruta viajera guardada.")).toBeVisible();
  expect(calls.saves()).toHaveLength(1);
  expect(calls.saves()[0]!.body).toMatchObject({ name, description });
  expect((await routeRows(owner))[0]).toMatchObject({ name, description });
});

for (const count of [0, 1]) {
  test(`5: guardar con ${count} paradas muestra el mínimo`, async ({ page }) => {
    const before = await snapshot(owner);
    const calls = requests(page);
    await openNew(page);
    await fill(page, "Ruta Ficticia");
    if (count === 1) await addStop(page, LABEL.attraction);
    await button(page, "Guardar").click();
    await expect(stopsError(page)).toHaveText("Elige al menos 2 paradas.");
    await expect(stopsError(page)).toHaveAttribute("role", "alert");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(calls.saves()).toEqual([]);
    expect(await snapshot(owner)).toEqual(before);
  });
}

test("6: crear con confirmación envía un solo POST con las paradas en orden", async ({ page }) => {
  const calls = requests(page);
  await openNew(page);
  await fill(page, "Ruta del Café Ficticia");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Vas a publicar la ruta «Ruta del Café Ficticia». Será visible para los visitantes de inmediato, sin revisión. ¿Confirmas?");
  await expect(dialog.getByRole("listitem")).toHaveText([`1. ${LABEL.attraction}`, `2. ${LABEL.establishment}`]);
  expect(calls.saves()).toEqual([]);
  await button(page, "Confirmar").dblclick();
  await expect(page.getByText("Ruta viajera guardada.")).toBeVisible();
  await expect(items(page).filter({ hasText: "Ruta del Café Ficticia" })).toHaveCount(1);
  await expect(items(page).getByTestId("travel-route-summary")).toHaveText("2 paradas");
  expect(calls.saves()).toEqual([
    {
      method: "POST",
      path: "/api/v1/travel-routes",
      body: { name: "Ruta del Café Ficticia", description: "Recorrido ficticio.", municipalityId: null, stopListingIds: [places.attraction, places.establishment], confirmed: true },
    },
  ]);
  const [row] = await routeRows(owner);
  expect(row!.municipality_id).toBeNull();
  expect(row!.stops).toEqual([{ position: 1, listing_id: places.attraction }, { position: 2, listing_id: places.establishment }]);
});

test("9: el selector ofrece solo las publicadas, ordenadas, como «Nombre · Municipio» y sin campo libre", async ({ page }) => {
  await openNew(page);
  await expect(placeField(page).locator("option")).toHaveText([
    "Elige una opción", LABEL.routeExperience, LABEL.establishment, LABEL.attraction, LABEL.withPending,
  ]);
  await expect(screen(page)).not.toContainText(PLACE_NAMES.pendingName);
  // Solo hay un campo de texto (nombre) y el área de la descripción: no se escribe una parada.
  await expect(page.getByTestId("travel-route-form").locator("input, textarea")).toHaveCount(2);
});

test("9: con 55 fichas publicadas ofrece las 55", async ({ page }) => {
  for (let i = 1; i <= 51; i++) await insertPlace(owner, { name: `Atractivo ${String(i).padStart(2, "0")}` });
  await openNew(page);
  await expect(placeField(page).locator("option")).toHaveCount(56);
});

test("11: una ficha repetida y agregar sin elegir muestran su aviso", async ({ page }) => {
  await openNew(page);
  await button(page, "Agregar parada").click();
  await expect(stopsError(page)).toHaveText("Elige una ficha publicada.");
  await errorFor(page, placeField(page), "Elige una ficha publicada.");
  await addStop(page, LABEL.attraction);
  await expect(stopsError(page)).toHaveCount(0);
  await addStop(page, LABEL.attraction);
  await expect(stopsError(page)).toHaveText("Esa ficha ya está en la ruta.");
  await expect(stops(page)).toHaveText([`1. ${LABEL.attraction}`]);
});

test("13: editar permite reordenar, quitar y agregar, y guarda con un solo PUT", async ({ page }) => {
  const id = await insertRoute(owner, { name: "Ruta Guardada", description: "Texto guardado.", municipalityId: SUPIA.id, stops: [places.attraction, places.establishment, places.withPending] });
  const calls = requests(page);
  await open(page, PEOPLE.adminA);
  await openRoute(page, "Ruta Guardada");
  await expect(nameField(page)).toHaveValue("Ruta Guardada");
  await expect(descriptionField(page)).toHaveValue("Texto guardado.");
  await expect(municipalityField(page)).toHaveValue(SUPIA.id);
  await expect(stops(page)).toHaveText([`1. ${LABEL.attraction}`, `2. ${LABEL.establishment}`, `3. ${LABEL.withPending}`]);
  await expect(button(page, `Subir ${PLACE_NAMES.attraction}`)).toBeDisabled();
  await expect(button(page, `Bajar ${PLACE_NAMES.withPending}`)).toBeDisabled();
  await expect(button(page, `Subir ${PLACE_NAMES.establishment}`)).toHaveText("Subir");

  await button(page, `Subir ${PLACE_NAMES.withPending}`).click();
  await expect(stops(page)).toHaveText([`1. ${LABEL.attraction}`, `2. ${LABEL.withPending}`, `3. ${LABEL.establishment}`]);
  await button(page, `Bajar ${PLACE_NAMES.attraction}`).click();
  await expect(stops(page)).toHaveText([`1. ${LABEL.withPending}`, `2. ${LABEL.attraction}`, `3. ${LABEL.establishment}`]);
  await button(page, `Quitar ${PLACE_NAMES.attraction}`).click();
  await expect(stops(page)).toHaveText([`1. ${LABEL.withPending}`, `2. ${LABEL.establishment}`]);
  await addStop(page, LABEL.routeExperience);
  await expect(stops(page)).toHaveText([`1. ${LABEL.withPending}`, `2. ${LABEL.establishment}`, `3. ${LABEL.routeExperience}`]);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  expect(calls.saves().map((r) => [r.method, r.path])).toEqual([["PUT", `/api/v1/travel-routes/${id}`]]);
  const expected = [places.withPending, places.establishment, places.routeExperience];
  expect((await routeRows(owner))[0]!.stops.map((s) => s.listing_id)).toEqual(expected);
  await page.reload();
  await openRoute(page, "Ruta Guardada");
  await expect(stops(page)).toHaveText([`1. ${LABEL.withPending}`, `2. ${LABEL.establishment}`, `3. ${LABEL.routeExperience}`]);
});

test("13a: editar municipio, nombre y descripción, y volver a «Sin municipio»", async ({ page }) => {
  await insertRoute(owner, { name: "Ruta Sin Municipio", stops: [places.attraction, places.establishment] });
  const calls = requests(page);
  await open(page, PEOPLE.adminA);
  await openRoute(page, "Ruta Sin Municipio");
  await municipalityField(page).selectOption({ label: SUPIA.name });
  await fill(page, "Ruta Renombrada", "Descripción nueva.");
  await button(page, "Guardar").click();
  await expect(page.getByRole("alertdialog")).toContainText("Vas a guardar los cambios de la ruta «Ruta Renombrada». Los visitantes los verán de inmediato. ¿Confirmas?");
  expect(calls.saves()).toEqual([]);
  await button(page, "Confirmar").dblclick();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  expect(calls.saves()).toHaveLength(1);
  expect(calls.saves()[0]).toMatchObject({ method: "PUT", body: { confirmed: true, municipalityId: SUPIA.id } });
  expect((await routeRows(owner))[0]).toMatchObject({ name: "Ruta Renombrada", description: "Descripción nueva.", municipality_id: SUPIA.id });
  await page.reload();
  await openRoute(page, "Ruta Renombrada");
  await expect(nameField(page)).toHaveValue("Ruta Renombrada");
  await expect(descriptionField(page)).toHaveValue("Descripción nueva.");
  await expect(municipalityField(page).locator("option:checked")).toHaveText(SUPIA.name);

  await municipalityField(page).selectOption({ label: "Sin municipio" });
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  expect((await routeRows(owner))[0]!.municipality_id).toBeNull();
  await openRoute(page, "Ruta Renombrada");
  await expect(municipalityField(page).locator("option:checked")).toHaveText("Sin municipio");
});

test("15: la undécima parada se rechaza y con 10 se guarda", async ({ page }) => {
  const labels = [LABEL.attraction, LABEL.establishment];
  for (let i = 1; i <= 9; i++) {
    await insertPlace(owner, { name: `Atractivo ${i}` });
    labels.push(`Atractivo ${i} · ${MANIZALES.name}`);
  }
  await openNew(page);
  await fill(page, "Ruta Larga");
  for (const label of labels.slice(0, 10)) await addStop(page, label);
  await expect(stops(page)).toHaveCount(10);
  await addStop(page, labels[10]!);
  await expect(stopsError(page)).toHaveText("Una ruta admite como máximo 10 paradas.");
  await expect(stops(page)).toHaveCount(10);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("Ruta viajera guardada.")).toBeVisible();
  expect((await routeRows(owner))[0]!.stops).toHaveLength(10);
});

test("17: ni la lista, ni el formulario ni la confirmación permiten eliminar la ruta", async ({ page }) => {
  await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
  const noDelete = async () => {
    for (const role of ["button", "link"] as const) await expect(page.getByRole(role, { name: /eliminar|borrar|suprimir/i })).toHaveCount(0);
  };
  await open(page, PEOPLE.adminA);
  await expect(items(page)).toHaveCount(1);
  await noDelete();
  await openRoute(page, "Ruta Guardada");
  await expect(stops(page)).toHaveCount(2);
  await noDelete();
  await expect(screen(page).getByRole("button")).toHaveText(["Subir", "Bajar", "Quitar", "Subir", "Bajar", "Quitar", "Agregar parada", "Guardar", "Cancelar"]);
  await button(page, "Guardar").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await noDelete();
  await expect(screen(page).getByRole("button")).toHaveText(["Confirmar", "Cancelar"]);
});

test("19: cancelar no guarda, ni en la confirmación, ni en el formulario, ni con el botón de volver", async ({ page }) => {
  await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
  const before = await snapshot(owner);
  const calls = requests(page);
  await open(page, PEOPLE.adminA);
  await openRoute(page, "Ruta Guardada");
  await nameField(page).fill("Ruta Cambiada");
  await button(page, `Bajar ${PLACE_NAMES.attraction}`).click();
  await button(page, "Guardar").click();
  await button(page, "Cancelar").click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(nameField(page)).toHaveValue("Ruta Cambiada");
  await expect(stops(page)).toHaveText([`1. ${LABEL.establishment}`, `2. ${LABEL.attraction}`]);
  await button(page, "Cancelar").click();
  await expect(items(page)).toHaveCount(1);
  await openRoute(page, "Ruta Guardada");
  await expect(nameField(page)).toHaveValue("Ruta Guardada");
  await expect(stops(page)).toHaveText([`1. ${LABEL.attraction}`, `2. ${LABEL.establishment}`]);

  await nameField(page).fill("Ruta Cambiada");
  await page.evaluate(() => (window as unknown as { __back: () => void }).__back());
  await expect(items(page)).toHaveCount(1);
  await expect(page).toHaveURL(/\/rutas$/);

  await button(page, "Nueva ruta").click();
  await fill(page, "Ruta Que No Se Crea");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await button(page, "Cancelar").click();
  await button(page, "Cancelar").click();
  await expect(items(page)).toHaveCount(1);
  expect(calls.saves()).toEqual([]);
  expect(await snapshot(owner)).toEqual(before);
});

test("20: un nombre repetido muestra el error junto al nombre y conserva lo escrito", async ({ page }) => {
  await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
  await openNew(page);
  await fill(page, "ruta guardada", "Otra descripción.");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await errorFor(page, nameField(page), "Ya existe una ruta viajera con ese nombre.");
  await expect(nameField(page)).toHaveValue("ruta guardada");
  await expect(descriptionField(page)).toHaveValue("Otra descripción.");
  await expect(stops(page)).toHaveCount(2);
  await button(page, "Cancelar").click();
  await expect(items(page)).toHaveCount(1);
});

for (const [label, userId, kind] of [
  ["prestador", PEOPLE.provider, "forbidden"],
  ["persona sin rol", PEOPLE.visitor, "forbidden"],
  ["aviso anterior", PEOPLE.oldNotice, "notice"],
  ["sin cuenta", PEOPLE.noAccount, "notice"],
  ["sin initData", null, "session"],
] as const) {
  test(`24: ${label} no ve rutas ni formulario y no se piden`, async ({ page }) => {
    await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
    const calls = requests(page);
    await open(page, userId);
    if (kind === "forbidden") await expect(page.getByText("No tienes permiso para administrar rutas viajeras.")).toBeVisible();
    else if (kind === "notice") {
      await expect(page.getByTestId("notice")).toBeVisible();
      await expect(page).toHaveURL(/\/$/);
    } else await expect(page.getByTestId("session-error")).toHaveText("Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.");
    await expect(page.getByText("Ruta Guardada")).toHaveCount(0);
    await expect(page.getByTestId("travel-route-form")).toHaveCount(0);
    await expect(button(page, "Nueva ruta")).toHaveCount(0);
    expect(calls.log.filter((r) => r.path.startsWith("/api/v1/travel-routes") || r.path.startsWith("/api/v1/public/listings"))).toEqual([]);
  });
}

const problem = (status: number, code: string, errors?: { field: string; code: string; message: string }[]) => ({
  status,
  contentType: "application/problem+json",
  body: JSON.stringify({ type: "about:blank", title: "Error", status, code, detail: "Detalle de prueba.", ...(errors ? { errors } : {}) }),
});
const SESSION = "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.";

// Llena una ruta válida y la confirma, con la respuesta de guardado interceptada.
async function saveWith(page: Page, respond: Parameters<Page["route"]>[1]) {
  await page.route("**/api/v1/travel-routes", (route, request) => (request.method() === "POST" ? respond(route, request) : route.continue()));
  await openNew(page);
  await fill(page, "Ruta Ficticia");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
}

for (const path of ["travel-routes", "municipalities", "public/listings"]) {
  test(`25: si falla la carga de ${path} lo dice, y un 401 muestra la sesión vencida`, async ({ page }) => {
    const pattern = new RegExp(`/api/v1/${path}(\\?.*)?$`);
    await page.route(pattern, (route) => route.fulfill(problem(500, "internal_error")));
    await open(page, PEOPLE.adminA);
    await expect(page.getByText("No pudimos cargar las rutas. Inténtalo de nuevo.")).toBeVisible();
    await expect(page.getByTestId("travel-route-form")).toHaveCount(0);
    await page.unroute(pattern);
    await page.route(pattern, (route) => route.abort());
    await page.reload();
    await expect(page.getByText("No pudimos cargar las rutas. Inténtalo de nuevo.")).toBeVisible();
    await page.unroute(pattern);
    await page.route(pattern, (route) => route.fulfill(problem(401, "unauthenticated")));
    await page.reload();
    await expect(page.getByTestId("session-error")).toHaveText(SESSION);
  });
}

test("25: un 401 al guardar muestra la sesión vencida", async ({ page }) => {
  await saveWith(page, (route) => route.fulfill(problem(401, "unauthenticated")));
  await expect(page.getByTestId("session-error")).toHaveText(SESSION);
  await expect(page.getByTestId("travel-route-form")).toHaveCount(0);
});

test("25: con el permiso revocado y el formulario abierto, al guardar se niega el acceso", async ({ page }) => {
  await openNew(page);
  await fill(page, "Ruta Ficticia");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await owner.query("update app.role_grants set revoked_at = now() where telegram_user_id = $1", [PEOPLE.adminA]);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByText("No tienes permiso para administrar rutas viajeras.")).toBeVisible();
  await expect(page.getByTestId("travel-route-form")).toHaveCount(0);
  expect(await routeRows(owner)).toEqual([]);
});

test("25: cada error de un 422 se muestra junto a su campo", async ({ page }) => {
  const errors = [
    { field: "name", code: "invalid_format", message: "El nombre tiene caracteres no permitidos." },
    { field: "description", code: "invalid_format", message: "La descripción tiene caracteres no permitidos." },
    { field: "municipalityId", code: "not_found", message: "El municipio elegido ya no existe. Actualiza la pantalla." },
    { field: "stopListingIds", code: "too_many", message: "Una ruta admite como máximo 10 paradas." },
    { field: "stopListingIds[1]", code: "not_published", message: "Esa ficha no está publicada." },
  ];
  await saveWith(page, (route) => route.fulfill(problem(422, "validation_failed", errors)));
  await expect(page.getByText("Revisa los campos marcados.")).toBeVisible();
  await errorFor(page, nameField(page), errors[0]!.message);
  await errorFor(page, descriptionField(page), errors[1]!.message);
  await errorFor(page, municipalityField(page), errors[2]!.message);
  await expect(stopsError(page)).toHaveText(errors[3]!.message);
  const second = page.getByTestId("travel-route-stop").nth(1);
  await expect(second).toContainText(`2. ${LABEL.establishment}`);
  await expect(second.getByRole("alert")).toHaveText(errors[4]!.message);
  await expect(second).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(`#${await second.getAttribute("aria-describedby")}`)).toHaveText(errors[4]!.message);
  await expect(page.getByTestId("travel-route-stop").nth(0).getByRole("alert")).toHaveCount(0);
});

test("25: un 404 al guardar una edición dice que la ruta ya no existe", async ({ page }) => {
  await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
  await open(page, PEOPLE.adminA);
  await openRoute(page, "Ruta Guardada");
  await page.route("**/api/v1/travel-routes/*", (route) => route.fulfill(problem(404, "not_found")));
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(page.getByTestId("travel-route-error")).toHaveText("La ruta ya no existe.");
});

for (const [label, respond] of [
  ["un 500", (route) => route.fulfill(problem(500, "internal_error"))],
  ["un corte de red", (route) => route.abort()],
] as [string, Parameters<Page["route"]>[1]][]) {
  test(`25: ${label} al guardar conserva los datos`, async ({ page }) => {
    await saveWith(page, respond);
    await expect(page.getByTestId("travel-route-error")).toHaveText("No pudimos guardar la ruta. Inténtalo de nuevo.");
    await expect(nameField(page)).toHaveValue("Ruta Ficticia");
    await expect(descriptionField(page)).toHaveValue("Recorrido ficticio.");
    await expect(stops(page)).toHaveCount(2);
    await expect(button(page, "Guardar")).toBeEnabled();
  });
}

// La ruta se guarda, pero la recarga de la lista (la única petición con parámetros de consulta) falla.
const RELOAD = /\/api\/v1\/travel-routes\?.*$/;
const LOAD_ERROR = "No pudimos cargar las rutas. Inténtalo de nuevo.";
const EMPTY = "Todavía no hay rutas viajeras.";

async function saveAndFailReload(page: Page, mode: "crear" | "editar", respond: Parameters<Page["route"]>[1]) {
  if (mode === "crear") {
    await openNew(page);
    await fill(page, "Ruta Ficticia");
    await addStop(page, LABEL.attraction);
    await addStop(page, LABEL.establishment);
  } else {
    await insertRoute(owner, { name: "Ruta Guardada", stops: [places.attraction, places.establishment] });
    await open(page, PEOPLE.adminA);
    await openRoute(page, "Ruta Guardada");
    await nameField(page).fill("Ruta Ficticia");
  }
  await page.route(RELOAD, respond);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
}

for (const mode of ["crear", "editar"] as const) {
  const saved = mode === "crear" ? "Ruta viajera guardada." : "Cambios guardados.";
  for (const [label, respond] of [
    ["un 500", (route) => route.fulfill(problem(500, "internal_error"))],
    ["un corte de red", (route) => route.abort()],
  ] as [string, Parameters<Page["route"]>[1]][]) {
    test(`25: al ${mode}, ${label} al recargar la lista lo dice sin ocultar que se guardó`, async ({ page }) => {
      await saveAndFailReload(page, mode, respond);
      await expect(page.getByTestId("travel-route-message")).toHaveText(saved);
      await expect(page.getByRole("alert").filter({ hasText: LOAD_ERROR })).toBeVisible();
      await expect(page.getByText(EMPTY)).toHaveCount(0);
      expect(await routeRows(owner)).toHaveLength(1);
      // El aviso sigue mientras la lista siga desactualizada.
      await button(page, "Nueva ruta").click();
      await button(page, "Cancelar").click();
      await expect(page.getByText(LOAD_ERROR)).toBeVisible();
      await expect(page.getByText(EMPTY)).toHaveCount(0);
    });
  }

  test(`25: al ${mode}, un 401 al recargar la lista muestra la sesión vencida`, async ({ page }) => {
    await saveAndFailReload(page, mode, (route) => route.fulfill(problem(401, "unauthenticated")));
    await expect(page.getByTestId("session-error")).toHaveText(SESSION);
    await expect(page.getByText(saved)).toHaveCount(0);
    await expect(items(page)).toHaveCount(0);
    await expect(button(page, "Nueva ruta")).toHaveCount(0);
    expect(await routeRows(owner)).toHaveLength(1);
  });
}

test("25: cuando una recarga posterior funciona, el aviso de carga desaparece y la lista queda al día", async ({ page }) => {
  await saveAndFailReload(page, "crear", (route) => route.fulfill(problem(500, "internal_error")));
  await expect(page.getByText(LOAD_ERROR)).toBeVisible();
  await page.unroute(RELOAD);
  await button(page, "Nueva ruta").click();
  await fill(page, "Otra Ruta Ficticia");
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await button(page, "Confirmar").click();
  await expect(items(page)).toHaveCount(2);
  await expect(page.getByText(LOAD_ERROR)).toHaveCount(0);
});

// D-254: la confirmación repite el nombre, que admite 100 caracteres sin ningún espacio donde partir la línea.
test("30: a 320 px, un nombre de 100 caracteres sin espacios no desborda la confirmación", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const name = "N".repeat(100);
  await openNew(page);
  await fill(page, name);
  await addStop(page, LABEL.attraction);
  await addStop(page, LABEL.establishment);
  await button(page, "Guardar").click();
  await expect(page.getByRole("alertdialog")).toContainText(name);
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    const text = document.getElementById("travel-route-confirm-text")!;
    return { page: root.scrollWidth - root.clientWidth, text: text.scrollWidth - text.clientWidth };
  });
  expect(overflow).toEqual({ page: 0, text: 0 });
});

test("30: cada campo tiene etiqueta y los botones de cada parada nombran su ficha", async ({ page }) => {
  await openNew(page);
  for (const field of [nameField(page), descriptionField(page), municipalityField(page), placeField(page)]) await expect(field).toHaveCount(1);
  await addStop(page, LABEL.attraction);
  for (const action of ["Subir", "Bajar", "Quitar"]) await expect(page.getByRole("button", { name: `${action} ${PLACE_NAMES.attraction}`, exact: true })).toHaveCount(1);
});
