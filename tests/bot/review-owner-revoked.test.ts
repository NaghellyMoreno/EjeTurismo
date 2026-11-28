import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { es } from "@/bot/texts/es";
import { createTestBot } from "../helpers/bot";
import { ownerPool, resetDb } from "../helpers/db";
import { createRoute, submitRoute } from "../helpers/experience-filter";
import { A6, ADMIN, makeReviewListingApi, seedWorld } from "../helpers/review-listing";
import { callbackUpdate } from "../helpers/telegram";

// D-263 (D-029, F014 P11): B10 tampoco aprueba la ruta o experiencia pendiente de un prestador revocado.
const afterTasks = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (task: () => unknown) => void afterTasks.push(task) }));

let owner: Pool;
const t = createTestBot();
const setup = makeReviewListingApi(t.db);
const rows = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;
const press = (data: string) => t.send(callbackUpdate(data, { fromId: ADMIN }));

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  afterTasks.length = 0;
  t.clear();
});

describe("B10 con la ruta o experiencia de un prestador sin permiso", () => {
  it("confirmar la aprobación responde review.ownerRevoked sin publicar ni avisar", async () => {
    const world = await seedWorld(owner);
    const type = (await rows("insert into app.experience_types (name, name_normalized) values ('Experiencia Ficticia', 'experiencia ficticia') returning id"))[0].id as string;
    const versionId = await submitRoute(setup, await createRoute(setup, world, "Ruta Ficticia Pendiente", type));
    await owner.query("update app.role_grants set revoked_at = now() where telegram_user_id = $1 and role = 'provider'", [A6]);
    await press(`rev:a:${versionId}`);
    t.clear();
    await press(`rev:ca:${versionId}`);
    expect(t.texts()).toEqual([es.review.ownerRevoked]);
    expect((await rows("select status from app.listing_versions where id = $1", [versionId]))[0].status).toBe("pending");
    expect(await rows("select * from app.notification_outbox")).toEqual([]);
    expect(afterTasks).toHaveLength(0);
  });
});
