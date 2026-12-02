import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SELF_REVOKE_ASK, SELF_REVOKE_CANCEL, SELF_REVOKE_CONFIRM } from "@/bot/self-revoke";
import { getMyTravelLogHandler, getTravelLogPhotoHandler } from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { memoryStorage } from "@/server/storage";
import { createAccount, PERSON_PRINCIPAL } from "../factories/accounts";
import { grantAdminRole, makeProvider } from "../factories/review";
import { buttonsOf, createTestBot } from "../helpers/bot";
import { testConfig } from "../helpers/config";
import { ownerPool, resetDb } from "../helpers/db";
import { PEOPLE } from "../helpers/map";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { callbackUpdate, signInitData, tma } from "../helpers/telegram";
import { APPROVED_TEXTS, CANCELLED_TEXT, logRows, REVOKED_TEXT, seedLog, seedWorld, type SeededLog } from "../helpers/self-revoke-log";
import { es } from "@/bot/texts/es";

// F053, criterios 1, 2, 4, 5 (por el bot), 13, 14 y 15 (bot): la confirmación de B03 menciona la bitácora y confirmar o cancelar la respeta.
const BOTH = 900053001;
const storage = memoryStorage();
const t = createTestBot();
const deps: Deps = { db: () => t.db, config: () => testConfig(), now: () => new Date(), storage: () => storage };
const press = (id: number, data: string) => callbackUpdate(data, { fromId: id });

let owner: Pool;
let listings: [string, string];
let logOf: Record<number, SeededLog>;
// Las filas de la bitácora vencieron hace 20 minutos: tras revocar, la cola de borrado queda vacía.
const past = () => new Date(Date.now() - 20 * 60 * 1000);

const stamp = async () => ({ tables: await snapshotAll(owner), files: [...storage.objects.keys()].sort() });
async function same(before: Awaited<ReturnType<typeof stamp>>) {
  const after = await stamp();
  expect(changedTables(before.tables, after.tables).filter((table) => table !== "processed_updates")).toEqual([]);
  expect(after.files).toEqual(before.files);
}
const reads = async (id: number, photo: SeededLog["photos"][number]) => {
  const headers = tma(signInitData({ userId: id }));
  const list = await getMyTravelLogHandler(deps)(new Request("https://example.test/x", { headers }));
  expect(list.status).toBe(200);
  expect((await list.json()).items).toHaveLength(2);
  const file = await getTravelLogPhotoHandler(deps)(new Request("https://example.test/x", { headers }), { params: Promise.resolve({ entryId: photo.entryId, photoId: photo.id }) });
  expect(file.status).toBe(200);
};
const seedAccounts = async () => {
  await makeProvider(owner, BOTH, "7700053001");
  await grantAdminRole(owner, BOTH);
  await createAccount(owner, PERSON_PRINCIPAL, "Principal Ficticio");
  logOf = {};
  for (const id of [PEOPLE.visitor, PEOPLE.provider, PEOPLE.admin, BOTH, PERSON_PRINCIPAL]) logOf[id] = await seedLog(owner, id, listings, past(), (p, b) => storage.put(p, b, "image/png"));
};

beforeAll(() => { owner = ownerPool(); });
afterAll(async () => { await owner.end(); await t.db.destroy(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  t.clear();
  listings = await seedWorld(owner);
  await seedAccounts();
});

const ROLES = [
  ["sin rol", PEOPLE.visitor, APPROVED_TEXTS.T1],
  ["prestador", PEOPLE.provider, APPROVED_TEXTS.T2],
  ["administrador", PEOPLE.admin, APPROVED_TEXTS.T3],
  ["prestador y administrador", BOTH, APPROVED_TEXTS.T4],
] as const;

describe("criterios 1, 2, 13 y 14 (confirmación): el texto por rol y los botones, sin cambios", () => {
  it.each(ROLES)("%s: pedir muestra el texto aprobado con 'Sí, revocar' y 'Cancelar' y no borra nada", async (_name, id, approved) => {
    const before = await stamp();
    expect(storage.objects.size).toBe(3 * 5);
    await t.send(press(id, SELF_REVOKE_ASK));
    expect(t.texts()).toEqual([approved]);
    expect(approved.endsWith("También se borrará tu bitácora viajera con sus fotos. Para volver a usar el bot tendrás que aceptar de nuevo el aviso de privacidad")).toBe(true);
    expect(buttonsOf(t.messages()[0].payload)).toEqual(["Sí, revocar", "Cancelar"]);
    await same(before);
  });
});

describe("criterio 4: cancelar", () => {
  it("responde el texto exacto, no cambia nada y la bitácora y las fotos siguen leyéndose", async () => {
    const before = await stamp();
    await t.send(press(PEOPLE.visitor, SELF_REVOKE_ASK));
    t.clear();
    await t.send(press(PEOPLE.visitor, SELF_REVOKE_CANCEL));
    expect(t.texts()[0]).toBe(CANCELLED_TEXT);
    await same(before);
    expect(await logRows(owner, PEOPLE.visitor)).toEqual({ travel_log_entries: 2, travel_log_photos: 3, travel_log_photo_uploads: 4 });
    await reads(PEOPLE.visitor, logOf[PEOPLE.visitor].photos[0]);
  });
});

describe("criterios 5, 14 y 13 (confirmar por el bot): borra la bitácora y los archivos de esa cuenta", () => {
  it.each(ROLES)("%s: responde el mensaje exacto, borra sus filas y sus 3 archivos y deja intacta la bitácora de las demás cuentas", async (_name, id) => {
    const mine = Object.values(logOf[id].photos).map((photo) => photo.pathname);
    expect(mine.every((path) => storage.objects.has(path))).toBe(true);
    const others = Object.keys(logOf).map(Number).filter((other) => other !== id);
    const otherRows = await Promise.all(others.map((other) => logRows(owner, other)));
    await t.send(press(id, SELF_REVOKE_ASK));
    t.clear();
    await t.send(press(id, SELF_REVOKE_CONFIRM));
    expect(t.texts()).toEqual([REVOKED_TEXT]);
    expect(await logRows(owner, id)).toEqual({ travel_log_entries: 0, travel_log_photos: 0, travel_log_photo_uploads: 0 });
    expect((await owner.query("select 1 from app.accounts where telegram_user_id = $1", [id])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.role_grants where telegram_user_id = $1", [id])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.travel_log_deletions")).rowCount).toBe(0);
    expect(mine.some((path) => storage.objects.has(path))).toBe(false);
    expect([...storage.objects.keys()].filter((path) => path.startsWith("travel-log/"))).toHaveLength(3 * 4);
    expect(await Promise.all(others.map((other) => logRows(owner, other)))).toEqual(otherRows);
  });
});

describe("criterio 15 (bot): administrador principal y único administrador", () => {
  it("el principal por configuración recibe principalProtected al pedir y al confirmar, sin cambios", async () => {
    // La primera interacción del principal por configuración le crea su fila de permiso (efecto previo de F006, no de revocar).
    await t.send(press(PERSON_PRINCIPAL, SELF_REVOKE_ASK));
    const before = await stamp();
    await t.send(press(PERSON_PRINCIPAL, SELF_REVOKE_CONFIRM));
    expect(t.texts()).toEqual([es.selfRevoke.principalProtected, es.selfRevoke.principalProtected]);
    await same(before);
    await reads(PERSON_PRINCIPAL, logOf[PERSON_PRINCIPAL].photos[0]);
  });

  it("el principal por fila recibe principalProtected y su bitácora sigue", async () => {
    await owner.query("update app.role_grants set is_principal = true where telegram_user_id = $1 and role = 'admin'", [PEOPLE.admin]);
    const before = await stamp();
    await t.send(press(PEOPLE.admin, SELF_REVOKE_CONFIRM));
    expect(t.texts()).toEqual([es.selfRevoke.principalProtected]);
    await same(before);
    await reads(PEOPLE.admin, logOf[PEOPLE.admin].photos[0]);
  });

  it("el único administrador recibe lastAdminProtected y su bitácora sigue", async () => {
    await owner.query("delete from app.role_grants where role = 'admin' and telegram_user_id not in ($1)", [PEOPLE.admin]);
    const before = await stamp();
    await t.send(press(PEOPLE.admin, SELF_REVOKE_CONFIRM));
    expect(t.texts()).toEqual([es.selfRevoke.lastAdminProtected]);
    await same(before);
    await reads(PEOPLE.admin, logOf[PEOPLE.admin].photos[0]);
  });
});
