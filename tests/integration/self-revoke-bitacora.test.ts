import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptPrivacyNoticeHandler, getMyTravelLogHandler, getTravelLogEntryHandler, getTravelLogPhotoHandler, revokeMyAuthorizationHandler, revokeRoleHandler,
} from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { runMaintenanceJob } from "@/server/jobs";
import { revokeMyAuthorization } from "@/server/services";
import { memoryStorage } from "@/server/storage";
import { createAccount, PERSON_PRINCIPAL } from "../factories/accounts";
import { grantId } from "../factories/revocation";
import { grantAdminRole, makeProvider } from "../factories/review";
import { testConfig } from "../helpers/config";
import { appDb, NOTICE_VERSION, ownerPool, resetDb } from "../helpers/db";
import { PEOPLE } from "../helpers/map";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import { logRows, REVOKED_TEXT, seedLog, seedWorld, type SeededLog } from "../helpers/self-revoke-log";

// F053 (contrato): `revokeMyAuthorization` borra la bitácora con sus fotos y archivos; "Revocar rol" no la toca.
// Cubre los criterios 5 a 9, 14, 15, 17 a 20, 22 y 23 (la parte de la API del 19 se prueba aquí: el almacén en memoria es del proceso del servidor de Playwright).
const NOW = new Date("2026-12-01T15:30:00.000Z"); // las filas vencieron 5 minutos antes
const SEEDED_AT = new Date(NOW.getTime() - 20 * 60 * 1000);
const db = appDb();
const storage = memoryStorage();
const deps: Deps = { db: () => db, config: () => testConfig(), storage: () => storage, now: () => NOW, send: async () => {} };
const BOTH = 900053001;
const ADMIN_2 = 900053002;
const EMPTY = { travel_log_entries: 0, travel_log_photos: 0, travel_log_photo_uploads: 0 };

let owner: Pool;
let listings: [string, string];
let logs: Record<number, SeededLog>;

const headers = (id: number | null) => (id === null ? {} : tma(signInitData({ userId: id, authDate: NOW.getTime() / 1000 })));
const post = (url: string, id: number | null, body: unknown) =>
  new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers(id) }, body: JSON.stringify(body) });
const revoke = (id: number | null) => revokeMyAuthorizationHandler(deps)(post("https://example.test/api/v1/consents/revocations", id, { confirmed: true }));
const revokeRoleOf = (grant: string, id: number | null) =>
  revokeRoleHandler(deps)(post(`https://example.test/api/v1/role-grants/${grant}/revocation`, id, { confirmed: true }), { params: Promise.resolve({ grantId: grant }) });
const list = (id: number) => getMyTravelLogHandler(deps)(new Request("https://example.test/api/v1/me/travel-log", { headers: headers(id) }));
const entry = (id: number, entryId: string) => getTravelLogEntryHandler(deps)(new Request("https://example.test/x", { headers: headers(id) }), { params: Promise.resolve({ entryId }) });
const photo = (id: number, p: SeededLog["photos"][number]) =>
  getTravelLogPhotoHandler(deps)(new Request("https://example.test/x", { headers: headers(id) }), { params: Promise.resolve({ entryId: p.entryId, photoId: p.id }) });
const codeOf = async (response: Response) => ((await response.clone().json()) as { code?: string }).code;
const filesOf = (id: number) => logs[id].photos.map((item) => item.pathname);
const allFiles = () => [...storage.objects.keys()].filter((path) => path.startsWith("travel-log/")).sort();
const stamp = async () => ({ tables: await snapshotAll(owner), files: [...storage.objects.keys()].sort() });
async function same(before: Awaited<ReturnType<typeof stamp>>) {
  const after = await stamp();
  expect(changedTables(before.tables, after.tables).filter((table) => table !== "processed_updates")).toEqual([]);
  expect(after.files).toEqual(before.files);
}
async function stillReads(id: number) {
  expect((await list(id)).status).toBe(200);
  expect((await entry(id, logs[id].entries[0])).status).toBe(200);
  expect((await photo(id, logs[id].photos[0])).status).toBe(200);
}

beforeAll(() => { owner = ownerPool(); });
afterAll(async () => { await owner.end(); await db.destroy(); });
beforeEach(async () => {
  await resetDb(owner);
  storage.reset();
  vi.restoreAllMocks();
  listings = await seedWorld(owner);
  await makeProvider(owner, BOTH, "7700053001");
  await grantAdminRole(owner, BOTH);
  await createAccount(owner, ADMIN_2, "Administrador Dos Ficticio");
  await grantAdminRole(owner, ADMIN_2);
  await createAccount(owner, PERSON_PRINCIPAL, "Principal Ficticio");
  logs = {};
  const ids = [PEOPLE.visitor, PEOPLE.selfRevoked, PEOPLE.provider, PEOPLE.admin, BOTH, ADMIN_2, PERSON_PRINCIPAL, PEOPLE.oldNotice];
  for (const id of ids) logs[id] = await seedLog(owner, id, listings, SEEDED_AT, (path, bytes) => storage.put(path, bytes, "image/png"));
});

describe("criterios 5 y 6: confirmar borra la bitácora, las fotos, la reserva y los archivos", () => {
  it("borra las filas de la cuenta, deja la cola vacía y los 3 archivos fuera del almacén; la bitácora de otra cuenta no cambia", async () => {
    expect(filesOf(PEOPLE.visitor)).toHaveLength(3);
    expect(allFiles()).toHaveLength(3 * 8);
    const other = await logRows(owner, PEOPLE.selfRevoked);
    const otherFiles = filesOf(PEOPLE.selfRevoked);
    const otherSnapshot = (await owner.query("select md5(string_agg(row_to_json(t)::text, '|' order by row_to_json(t)::text)) m from (select e.* from app.travel_log_entries e join app.accounts a on a.id = e.account_id where a.telegram_user_id = $1) t", [PEOPLE.selfRevoked])).rows[0].m;
    const response = await revoke(PEOPLE.visitor);
    expect(response.status).toBe(200);
    expect((await response.json()).message).toBe(REVOKED_TEXT);
    expect((await owner.query("select 1 from app.accounts where telegram_user_id = $1", [PEOPLE.visitor])).rowCount).toBe(0);
    expect(await logRows(owner, PEOPLE.visitor)).toEqual(EMPTY);
    expect((await owner.query("select 1 from app.travel_log_entries where id = any($1)", [logs[PEOPLE.visitor].entries])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.travel_log_photo_uploads where id = $1", [logs[PEOPLE.visitor].reservation.id])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.travel_log_deletions")).rowCount).toBe(0);
    expect(filesOf(PEOPLE.visitor).some((path) => storage.objects.has(path))).toBe(false);
    expect(allFiles()).toHaveLength(3 * 7);
    // Criterio 6: la otra cuenta conserva filas y archivos.
    expect(await logRows(owner, PEOPLE.selfRevoked)).toEqual(other);
    expect(otherFiles.every((path) => storage.objects.has(path))).toBe(true);
    const after = (await owner.query("select md5(string_agg(row_to_json(t)::text, '|' order by row_to_json(t)::text)) m from (select e.* from app.travel_log_entries e join app.accounts a on a.id = e.account_id where a.telegram_user_id = $1) t", [PEOPLE.selfRevoked])).rows[0].m;
    expect(after).toBe(otherSnapshot);
    await stillReads(PEOPLE.selfRevoked);
  });
});

describe("criterio 7: el almacén falla al borrar", () => {
  it("responde 200, la base ya no tiene la bitácora, el archivo queda en la cola y el mantenimiento lo borra", async () => {
    vi.spyOn(storage, "delete").mockRejectedValueOnce(new Error("almacén caído"));
    const response = await revoke(PEOPLE.visitor);
    expect(response.status).toBe(200);
    expect(await logRows(owner, PEOPLE.visitor)).toEqual(EMPTY);
    const queued = (await owner.query("select pathname from app.travel_log_deletions")).rows.map((row) => row.pathname as string);
    expect(queued).toHaveLength(1);
    expect(filesOf(PEOPLE.visitor)).toContain(queued[0]);
    expect(storage.objects.has(queued[0])).toBe(true);
    await runMaintenanceJob(db, new Date(NOW.getTime() + 20 * 60_000), storage);
    expect(storage.objects.has(queued[0])).toBe(false);
    expect(filesOf(PEOPLE.visitor).some((path) => storage.objects.has(path))).toBe(false);
    expect((await owner.query("select 1 from app.travel_log_deletions")).rowCount).toBe(0);
  });
});

describe("criterio 8: dos revocaciones simultáneas de la misma cuenta", () => {
  it("una responde 200 y la otra 403 forbidden (sin cuenta); no quedan filas ni archivos", async () => {
    const responses = await Promise.all([revoke(PEOPLE.visitor), revoke(PEOPLE.visitor)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 403]);
    const failed = await (responses[0].status === 403 ? responses[0] : responses[1]).json();
    // La API publica el título genérico del código `forbidden`; "Sin cuenta" es el título interno del servicio (se comprueba abajo).
    expect([failed.code, failed.title]).toEqual(["forbidden", "Acceso denegado"]);
    await expect(revokeMyAuthorization(db, testConfig(), { telegramUserId: String(PEOPLE.visitor), displayName: null }, { confirmed: true }, "mini_app", NOW, undefined, storage))
      .rejects.toMatchObject({ status: 403, code: "forbidden", message: "Sin cuenta" });
    expect(await logRows(owner, PEOPLE.visitor)).toEqual(EMPTY);
    expect(filesOf(PEOPLE.visitor).some((path) => storage.objects.has(path))).toBe(false);
  });
});

describe("criterios 9 y 19: después de revocar y volver a aceptar el aviso", () => {
  it("la bitácora anterior no vuelve: 403 consent_required, luego lista vacía y 403 con las entradas anteriores", async () => {
    expect((await revoke(PEOPLE.visitor)).status).toBe(200);
    const denied = await list(PEOPLE.visitor);
    expect([denied.status, await codeOf(denied)]).toEqual([403, "consent_required"]);
    const accepted = await acceptPrivacyNoticeHandler(deps)(post("https://example.test/api/v1/consents", PEOPLE.visitor, { noticeVersion: NOTICE_VERSION, accepted: true }));
    expect(accepted.status).toBe(201);
    const again = await list(PEOPLE.visitor);
    expect(again.status).toBe(200);
    expect((await again.json()).items).toEqual([]);
    for (const entryId of logs[PEOPLE.visitor].entries) expect((await entry(PEOPLE.visitor, entryId)).status).toBe(403);
    for (const item of logs[PEOPLE.visitor].photos) expect((await photo(PEOPLE.visitor, item)).status).toBe(403);
    expect(await logRows(owner, PEOPLE.visitor)).toEqual(EMPTY);
  });

  it("19: por la misma petición de la Mini App no queda fila ni archivo de la cuenta y la cola queda vacía", async () => {
    const before = allFiles().length;
    expect((await revoke(PEOPLE.selfRevoked)).status).toBe(200);
    expect((await owner.query("select 1 from app.accounts where telegram_user_id = $1", [PEOPLE.selfRevoked])).rowCount).toBe(0);
    expect(await logRows(owner, PEOPLE.selfRevoked)).toEqual(EMPTY);
    expect((await owner.query("select 1 from app.travel_log_deletions")).rowCount).toBe(0);
    expect(allFiles()).toHaveLength(before - 3);
  });
});

describe("criterios 14 y 20: prestador, administrador y ambos", () => {
  it("el prestador pierde su número de identidad, su registro, su permiso y su bitácora", async () => {
    expect((await revoke(PEOPLE.provider)).status).toBe(200);
    expect(await logRows(owner, PEOPLE.provider)).toEqual(EMPTY);
    expect((await owner.query("select 1 from app.provider_registrations r join app.accounts a on a.id = r.account_id where a.telegram_user_id = $1", [PEOPLE.provider])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.role_grants where telegram_user_id = $1 and revoked_at is null", [PEOPLE.provider])).rowCount).toBe(0);
    expect(filesOf(PEOPLE.provider).some((path) => storage.objects.has(path))).toBe(false);
  });

  it.each([["administrador", PEOPLE.admin], ["prestador y administrador", BOTH]] as const)("%s pierde el rol y su bitácora", async (_name, id) => {
    expect((await revoke(id)).status).toBe(200);
    expect(await logRows(owner, id)).toEqual(EMPTY);
    expect((await owner.query("select 1 from app.role_grants where telegram_user_id = $1 and revoked_at is null", [id])).rowCount).toBe(0);
    expect(filesOf(id).some((path) => storage.objects.has(path))).toBe(false);
  });
});

describe("criterio 15: administrador principal y único administrador", () => {
  it("el principal por configuración y por fila reciben 409 principal_admin_protected sin cambios", async () => {
    // La primera interacción del principal por configuración le crea su fila de permiso (F006); se parte de ahí.
    await revoke(PERSON_PRINCIPAL);
    await owner.query("update app.role_grants set is_principal = true where telegram_user_id = $1 and role = 'admin'", [PEOPLE.admin]);
    const before = await stamp();
    for (const id of [PERSON_PRINCIPAL, PEOPLE.admin]) {
      const response = await revoke(id);
      expect([response.status, await codeOf(response)]).toEqual([409, "principal_admin_protected"]);
      expect((await response.json()).detail).toBe("Eres el administrador principal, por eso no puedes revocar tu autorización. No se borró ni se cambió nada");
    }
    await same(before);
    await stillReads(PERSON_PRINCIPAL);
    await stillReads(PEOPLE.admin);
  });

  it("el único administrador activo recibe 409 last_admin_protected sin cambios", async () => {
    await owner.query("delete from app.role_grants where role = 'admin' and telegram_user_id <> $1", [PEOPLE.admin]);
    const before = await stamp();
    const response = await revoke(PEOPLE.admin);
    expect([response.status, await codeOf(response)]).toEqual([409, "last_admin_protected"]);
    await same(before);
    await stillReads(PEOPLE.admin);
  });
});

describe("criterio 22: acceso a revokeMyAuthorization", () => {
  it("sin sesión responde 401 sin cambios y la bitácora de la cuenta con aviso anterior sigue protegida por consent_required", async () => {
    const before = await stamp();
    const response = await revoke(null);
    expect([response.status, await codeOf(response)]).toEqual([401, "unauthenticated"]);
    await same(before);
    await stillReads(PEOPLE.visitor);
    // La cuenta con aviso anterior no lee su bitácora hasta aceptar el aviso vigente.
    await owner.query("update app.accounts set consent_notice_version = '2026-10-v1' where telegram_user_id = $1", [PEOPLE.visitor]);
    await owner.query("insert into app.privacy_notice_versions (version, body_markdown, declaration_text, is_current) values ('2026-10-v1', 'b', 'd', false) on conflict do nothing");
    const stale = await list(PEOPLE.visitor);
    expect([stale.status, await codeOf(stale)]).toEqual([403, "consent_required"]);
  });
});

describe("criterio 23: revokeRole no se abre a quien no es administrador", () => {
  it("sin sesión 401, con una visitante 403 y con un prestador 403: sin cambios, el rol sigue activo y la bitácora se lee", async () => {
    const grant = await grantId(owner, PEOPLE.provider, "provider");
    const before = await stamp();
    const statuses = await Promise.all([revokeRoleOf(grant, null), revokeRoleOf(grant, PEOPLE.visitor), revokeRoleOf(grant, PEOPLE.provider)]);
    expect(statuses.map((response) => response.status)).toEqual([401, 403, 403]);
    await same(before);
    expect((await owner.query("select 1 from app.role_grants where id = $1 and revoked_at is null", [grant])).rowCount).toBe(1);
    await stillReads(PEOPLE.provider);
  });
});

describe("criterios 17 y 18: Revocar rol no borra la bitácora", () => {
  it("el administrador revoca el permiso de un prestador: pierde el rol, conserva la cuenta, la bitácora y los archivos", async () => {
    const grant = await grantId(owner, PEOPLE.provider, "provider");
    const tablesBefore = await snapshotAll(owner);
    const filesBefore = [...storage.objects.keys()].sort();
    const response = await revokeRoleOf(grant, PEOPLE.admin);
    expect(response.status).toBe(200);
    expect((await owner.query("select 1 from app.role_grants where id = $1 and revoked_at is null", [grant])).rowCount).toBe(0);
    expect((await owner.query("select 1 from app.accounts where telegram_user_id = $1", [PEOPLE.provider])).rowCount).toBe(1);
    const changed = changedTables(tablesBefore, await snapshotAll(owner)).filter((table) => table.startsWith("travel_log"));
    expect(changed).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(filesBefore);
    await stillReads(PEOPLE.provider);
    expect((await (await list(PEOPLE.provider)).json()).items).toHaveLength(2);
  });

  it("a otro administrador al que se le revoca el rol le queda su bitácora", async () => {
    const grant = await grantId(owner, ADMIN_2, "admin");
    const filesBefore = [...storage.objects.keys()].sort();
    const tablesBefore = await snapshotAll(owner);
    expect((await revokeRoleOf(grant, PEOPLE.admin)).status).toBe(200);
    expect(changedTables(tablesBefore, await snapshotAll(owner)).filter((table) => table.startsWith("travel_log"))).toEqual([]);
    expect([...storage.objects.keys()].sort()).toEqual(filesBefore);
    await stillReads(ADMIN_2);
  });
});
