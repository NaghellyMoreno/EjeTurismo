/* eslint-disable @typescript-eslint/no-explicit-any -- cuerpos JSON de respuesta sin tipar */
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPublishedListingHandler, revokeMyAuthorizationHandler, revokeRoleHandler } from "@/server/http/handlers";
import { ownerPool, resetDb } from "../helpers/db";
import { createRoute, routeContent, submitRoute } from "../helpers/experience-filter";
import { fullContent, SUBMIT_BODY } from "../helpers/listing-http";
import { seedListing } from "../helpers/listing-data";
import { A6, ADMIN, flush, makeReviewListingApi, NAME_ONE, REASON, seedWorld, VISITOR, type World } from "../helpers/review-listing";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// D-263 (D-029, F014 criterio 20 y P11): la ficha pendiente de un prestador revocado no se publica, sea cual sea su tipo.
const afterTasks = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (task: () => unknown) => void afterTasks.push(task) }));

const ROUTE_NAME = "Ruta Ficticia Pendiente";
const EDITED_NAME = "Nombre Editado Ficticio";

let owner: Pool;
let world: World;
let experienceTypeId: string;
const api = makeReviewListingApi();
const body = async (res: Response) => (await res.json()) as Record<string, any>;
const rows = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;
const headers = (userId: number) => ({ "Content-Type": "application/json", ...tma(signInitData({ userId })) });

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await api.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  afterTasks.length = 0;
  api.sent.length = 0;
  world = await seedWorld(owner);
  experienceTypeId = (await rows("insert into app.experience_types (name, name_normalized) values ('Experiencia Ficticia', 'experiencia ficticia') returning id"))[0].id;
});

type Kind = "establishment" | "route_experience";
const KINDS: Kind[] = ["establishment", "route_experience"];
const nameOf = (kind: Kind) => (kind === "establishment" ? NAME_ONE : ROUTE_NAME);

async function pendingOf(kind: Kind): Promise<{ listingId: string; versionId: string }> {
  if (kind === "establishment") return api.pending(world, NAME_ONE);
  const listingId = await createRoute(api, world, ROUTE_NAME, experienceTypeId);
  return { listingId, versionId: await submitRoute(api, listingId) };
}

async function publishedWithPendingEdit(kind: Kind): Promise<{ listingId: string; versionId: string }> {
  const first = await pendingOf(kind);
  expect((await api.approve(ADMIN, first.versionId)).status).toBe(200);
  const edited = kind === "establishment" ? fullContent(world, { name: EDITED_NAME }) : routeContent(world, EDITED_NAME, experienceTypeId);
  expect((await api.save(A6, first.listingId, { content: edited, confirmed: true })).status).toBe(200);
  const submitted = await body(await api.submit(A6, first.listingId, SUBMIT_BODY));
  await flush(afterTasks);
  api.sent.length = 0;
  return { listingId: first.listingId, versionId: submitted.working.id };
}

async function revokeProvider() {
  const grant = (await rows("select id from app.role_grants where telegram_user_id = $1 and role = 'provider'", [A6]))[0].id as string;
  const res = await revokeRoleHandler(api.deps)(
    new Request(`http://localhost/api/v1/role-grants/${grant}/revocation`, { method: "POST", headers: headers(ADMIN), body: JSON.stringify({ confirmed: true }) }),
    { params: Promise.resolve({ grantId: grant }) },
  );
  expect(res.status).toBe(200);
  await flush(afterTasks);
  api.sent.length = 0;
}

async function selfRevokeProvider() {
  const res = await revokeMyAuthorizationHandler(api.deps)(
    new Request("http://localhost/api/v1/me/consent/revocation", { method: "POST", headers: headers(A6), body: JSON.stringify({ confirmed: true }) }),
  );
  expect(res.status).toBe(200);
  await flush(afterTasks);
  api.sent.length = 0;
}

const publicDetail = (listingId: string) =>
  getPublishedListingHandler(api.deps)(new Request(`http://localhost/api/v1/public/listings/${listingId}`, { headers: headers(VISITOR) }), {
    params: Promise.resolve({ listingId }),
  });

const statusOf = async (versionId: string) => (await rows("select status from app.listing_versions where id = $1", [versionId]))[0].status as string;

async function expectApprovalRejected(versionId: string) {
  const before = await snapshotAll(owner);
  const res = await api.approve(ADMIN, versionId);
  expect(res.status).toBe(409);
  expect((await body(res)).code).toBe("invalid_state_transition");
  expect(afterTasks).toHaveLength(0);
  await flush(afterTasks);
  expect(api.sent).toEqual([]);
  expect(await statusOf(versionId)).toBe("pending");
  expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
}

describe.each(KINDS)("prestador revocado: ficha pendiente de tipo %s", (kind) => {
  it("aprobar responde 409 sin publicar ni avisar", async () => {
    const fp = await pendingOf(kind);
    await revokeProvider();
    await expectApprovalRejected(fp.versionId);
    expect((await publicDetail(fp.listingId)).status).toBe(404);
    expect(JSON.stringify(await body(await api.published(VISITOR)))).not.toContain(nameOf(kind));
  });

  it("aprobar la edición de una ficha publicada responde 409 y la versión publicada sigue igual", async () => {
    const fp = await publishedWithPendingEdit(kind);
    await revokeProvider();
    await expectApprovalRejected(fp.versionId);
    const visible = await body(await publicDetail(fp.listingId));
    expect(visible.name).toBe(nameOf(kind));
  });

  it("aprobar tras revocar el prestador su propia autorización responde 409 sin publicar ni avisar", async () => {
    const fp = await pendingOf(kind);
    await selfRevokeProvider();
    await expectApprovalRejected(fp.versionId);
    expect((await publicDetail(fp.listingId)).status).toBe(404);
  });

  it("rechazar responde 200 sin crear aviso y solo cambia versión, historial y traza", async () => {
    const fp = await pendingOf(kind);
    await revokeProvider();
    const before = await snapshotAll(owner);
    const res = await api.reject(ADMIN, fp.versionId, { confirmed: true, reason: REASON });
    expect(res.status).toBe(200);
    expect(afterTasks).toHaveLength(0);
    expect(api.sent).toEqual([]);
    expect(await statusOf(fp.versionId)).toBe("rejected");
    expect(changedTables(before, await snapshotAll(owner))).toEqual(["audit_events", "listing_status_events", "listing_versions"]);
  });
});

describe("sin cambios para el prestador activo y los atractivos", () => {
  it.each(KINDS)("la ficha pendiente de tipo %s de un prestador activo se publica y le avisa", async (kind) => {
    const fp = await pendingOf(kind);
    expect((await api.approve(ADMIN, fp.versionId)).status).toBe(200);
    await flush(afterTasks);
    expect(await statusOf(fp.versionId)).toBe("published");
    expect((await publicDetail(fp.listingId)).status).toBe(200);
    expect(await rows("select recipient_telegram_user_id::text as recipient, template from app.notification_outbox")).toEqual([{ recipient: String(A6), template: "listing_approved" }]);
    expect(api.sent.map((m) => String(m.chatId))).toEqual([String(A6)]);
  });

  it("una versión pendiente de un atractivo (sin prestador dueño) se aprueba y no avisa a nadie", async () => {
    const admin = (await rows("select id from app.accounts where telegram_user_id = $1", [ADMIN]))[0].id as string;
    const fp = await seedListing(owner, { accountId: admin, municipalityId: world.municipalityOne, categoryId: world.categoryOne, name: "Atractivo Ficticio", kind: "attraction", status: "pending" });
    await revokeProvider();
    expect((await api.approve(ADMIN, fp.versionId)).status).toBe(200);
    expect(await statusOf(fp.versionId)).toBe("published");
    expect(await rows("select * from app.notification_outbox")).toEqual([]);
    expect(afterTasks).toHaveLength(0);
  });
});
