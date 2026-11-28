import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as collectionRoute from "@/app/api/v1/travel-routes/route";
import * as itemRoute from "@/app/api/v1/travel-routes/[travelRouteId]/route";
import type { Deps } from "@/server/http/deps";
import { createTravelRouteHandler, revokeMyAuthorizationHandler, updateTravelRouteHandler } from "@/server/http/handlers";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";
import { insertPlace, insertRoute, PEOPLE, routeEvents, routeRows, seedPeople, seedPlaces, SUPIA, type People, type Places } from "../helpers/travel-routes";

// F040, criterios 18, 26 y 27: rutas HTTP exportadas, restricciones y permisos de la base y revocación del administrador.
let owner: Pool;
let app: Pool;
let people: People;
let places: Places;
const real = appDb();
const deps: Deps = { config: () => testConfig(), db: () => real, now: () => new Date() };

beforeAll(() => {
  owner = ownerPool();
  app = new Pool({ connectionString: process.env.TEST_APP_URL, max: 2 });
});
afterAll(async () => {
  await owner.end();
  await app.end();
  await real.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  people = await seedPeople(owner);
  places = await seedPlaces(owner, people.providerId);
});

const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const save = (routeId: string | null, name: string, stops: string[], client: Pool = app) =>
  client.query("select app.save_travel_route($1, $2, $3, 'Descripción ficticia.', null, $4::uuid[], $5, now()) as id", [
    routeId, name, name.toLowerCase(), stops, people.adminAId,
  ]);

describe("criterio 18: sin eliminar (D-226)", () => {
  it("las rutas exportan solo GET y POST, y GET y PUT; ninguna DELETE", () => {
    const methods = (module: object) => Object.keys(module).filter((key) => /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(key)).sort();
    expect(methods(collectionRoute)).toEqual(["GET", "POST"]);
    expect(methods(itemRoute)).toEqual(["GET", "PUT"]);
  });

  it("eje_app no puede borrar filas de travel_routes", async () => {
    await insertRoute(owner, { name: "Ruta Existente", stops: [places.attraction, places.establishment] });
    await expect(app.query("delete from app.travel_routes")).rejects.toMatchObject({ code: "42501" });
    expect(await routeRows(owner)).toHaveLength(1);
  });
});

describe("criterio 26: restricciones", () => {
  const raw = (name: string, normalized: string, description: string) =>
    owner.query("insert into app.travel_routes (name, name_normalized, description) values ($1, $2, $3)", [name, normalized, description]);

  it("rechaza longitudes, nombre normalizado repetido, posición fuera de rango, ficha repetida y parada sin publicar", async () => {
    await expect(raw("a".repeat(101), "a", "d")).rejects.toMatchObject({ code: "23514" });
    await expect(raw("a", "a", "d".repeat(1501))).rejects.toMatchObject({ code: "23514" });
    await raw("🌄".repeat(100), "b", "🌿".repeat(1500));
    await raw("Repetida", "repetida", "d");
    await expect(raw("REPETIDA", "repetida", "d")).rejects.toMatchObject({ code: "23505" });

    const id = await insertRoute(owner, { name: "Con paradas" });
    const stop = (position: number, listingId: string) =>
      owner.query("insert into app.travel_route_stops (travel_route_id, position, listing_id) values ($1, $2, $3)", [id, position, listingId]);
    await expect(stop(0, places.attraction)).rejects.toMatchObject({ code: "23514" });
    await expect(stop(11, places.attraction)).rejects.toMatchObject({ code: "23514" });
    await stop(1, places.attraction);
    await expect(stop(2, places.attraction)).rejects.toMatchObject({ code: "23505" });
    for (const listingId of [places.draft, places.pending, places.rejected, UNKNOWN]) {
      await expect(stop(3, listingId)).rejects.toMatchObject({ message: "stop_not_published" });
    }
    await expect(owner.query("update app.travel_route_stops set listing_id = $1", [places.draft])).rejects.toMatchObject({ message: "stop_not_published" });
  });

  it("la tabla no exige el mínimo de 2 paradas (D-234) y la función sí", async () => {
    await insertRoute(owner, { name: "Sin paradas" });
    await insertRoute(owner, { name: "Una parada", stops: [places.attraction] });
    for (const stops of [[], [places.attraction]]) await expect(save(null, "Nueva", stops)).rejects.toMatchObject({ code: "23514" });
    expect(await routeRows(owner)).toHaveLength(2);
  });

  it("ante cualquier rechazo la función deja la ruta y sus paradas como estaban", async () => {
    const id = (await save(null, "Original", [places.attraction, places.establishment])).rows[0].id as string;
    await save(null, "Otra", [places.attraction, places.establishment]);
    const before = await snapshotAll(owner);
    const eleven: string[] = [];
    for (let i = 0; i < 11; i++) eleven.push(await insertPlace(owner, { name: `Atractivo ${i}` }));
    const seeded = await snapshotAll(owner);
    expect(seeded.travel_routes).toEqual(before.travel_routes);
    const attempts = [[places.attraction], [places.attraction, places.draft], [places.attraction, places.attraction], eleven];
    for (const stops of attempts) await expect(save(id, "Cambiada", stops)).rejects.toThrow();
    await expect(save(id, "Otra", [places.establishment, places.attraction])).rejects.toMatchObject({ code: "23505" });
    expect(await snapshotAll(owner)).toEqual(seeded);
  });

  it("la función reemplaza las paradas en orden y devuelve nulo si la ruta no existe", async () => {
    const id = (await save(null, "Original", [places.attraction, places.establishment])).rows[0].id as string;
    await save(id, "Original", [places.routeExperience, places.attraction]);
    expect((await routeRows(owner))[0]!.stops).toEqual([{ position: 1, listing_id: places.routeExperience }, { position: 2, listing_id: places.attraction }]);
    expect((await save(UNKNOWN, "Fantasma", [places.routeExperience, places.attraction])).rows[0].id).toBeNull();
    expect(await routeRows(owner)).toHaveLength(1);
  });
});

describe("criterio 26: permisos y RLS", () => {
  const TABLES = ["travel_routes", "travel_route_stops"];
  const OTHERS = ["anon", "authenticated", "service_role"];

  it("las dos tablas tienen RLS y eje_app solo lee", async () => {
    for (const table of TABLES) {
      expect((await owner.query("select relrowsecurity from pg_class where oid = $1::regclass", [`app.${table}`])).rows[0].relrowsecurity, table).toBe(true);
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        for (const role of OTHERS) {
          expect((await owner.query("select has_table_privilege($1, $2, $3) as ok", [role, `app.${table}`, privilege])).rows[0].ok, `${role} ${table} ${privilege}`).toBe(false);
        }
        expect((await owner.query("select has_table_privilege('eje_app', $1, $2) as ok", [`app.${table}`, privilege])).rows[0].ok, `eje_app ${table} ${privilege}`).toBe(privilege === "SELECT");
      }
      const open = await owner.query(
        "select 1 from pg_class c, lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = $1::regclass and a.grantee = 0",
        [`app.${table}`],
      );
      expect(open.rows, `PUBLIC ${table}`).toEqual([]);
    }
  });

  it("ninguno de anon, authenticated, service_role y PUBLIC ejecuta las funciones de la migración; eje_app ejecuta save_travel_route", async () => {
    const migration = readFileSync(resolve(process.cwd(), "supabase/migrations/20261126100000_f040_travel_routes.sql"), "utf8");
    const names = [...migration.matchAll(/create function app\.(\w+)/g)].map((m) => m[1]!);
    expect(names).toContain("save_travel_route");
    for (const name of names) {
      const { rows } = await owner.query("select oid from pg_proc where pronamespace = 'app'::regnamespace and proname = $1", [name]);
      expect(rows, name).toHaveLength(1);
      for (const role of OTHERS) {
        expect((await owner.query("select has_function_privilege($1, $2::oid, 'EXECUTE') as ok", [role, rows[0].oid])).rows[0].ok, `${role} ${name}`).toBe(false);
      }
      const open = await owner.query(
        "select 1 from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::oid and a.grantee = 0",
        [rows[0].oid],
      );
      expect(open.rows, `PUBLIC ${name}`).toEqual([]);
      if (name === "save_travel_route") expect((await owner.query("select has_function_privilege('eje_app', $1::oid, 'EXECUTE') as ok", [rows[0].oid])).rows[0].ok).toBe(true);
    }
  });
});

describe("criterio 26: migración aditiva", () => {
  const dir = resolve(process.cwd(), "supabase/migrations");
  const NAME = "20261126100000_f040_travel_routes.sql";
  const files = () => readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const urlFor = (db: string) => {
    const url = new URL(process.env.TEST_OWNER_URL!);
    url.pathname = `/${db}`;
    return url.toString();
  };

  it("va justo antes de la de F046 y fuera de las funciones no borra ni cambia nada existente", () => {
    // D-258 (fila 12): F046 agrega la migración siguiente.
    expect(files()[files().indexOf(NAME) + 1]).toBe("20261127100000_f046_coordinates.sql");
    const body = readFileSync(resolve(dir, NAME), "utf8")
      .split("\n").filter((line) => !line.trim().startsWith("--")).join("\n")
      .replace(/\$\$[\s\S]*?\$\$/g, "$$$$");
    expect(body.replace(/on delete (cascade|set null)/gi, "")).not.toMatch(/\b(drop|delete|truncate|update app\.|insert into)\b/i);
    for (const table of [...body.matchAll(/alter table app\.(\w+)/g)].map((m) => m[1])) expect(table).toMatch(/^travel_route/);
  });

  it("se aplica sobre una base vacía y sobre una migrada hasta F038 con datos, sin cambiarlos", async () => {
    const name = `eje_turismo_test_mig_${randomBytes(4).toString("hex")}`;
    const admin = new Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    try {
      await admin.query(`create database "${name}"`);
      const client = new Client({ connectionString: urlFor(name) });
      await client.connect();
      try {
        for (const f of files().filter((f) => f < NAME)) await client.query(readFileSync(resolve(dir, f), "utf8"));
        await client.query("insert into app.privacy_notice_versions (version, body_markdown, declaration_text, is_current) values ('2026-11-v4', 'texto', 'declaración', true)");
        const accountId = (
          await client.query(
            `insert into app.accounts (telegram_user_id, telegram_display_name, consent_notice_version, consent_accepted_at, consent_channel)
             select 900040001, 'Persona Ficticia', version, now(), 'bot' from app.privacy_notice_versions where is_current returning id`,
          )
        ).rows[0].id as string;
        await client.query("insert into app.audit_events (actor_account_id, actor_role, action, entity_type, entity_id) values ($1, 'admin', 'prueba', 'prueba', $1)", [accountId]);
        await client.query("insert into app.listings (kind, created_by_account_id) values ('attraction', $1)", [accountId]);
        const snapshot = async () => {
          const tables = (await client.query("select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => r.table_name as string);
          const out: Record<string, unknown> = {};
          for (const table of tables.filter((t) => !t.startsWith("travel_route"))) {
            out[table] = (await client.query(`select row_to_json(t)::text as row from app."${table}" t order by 1`)).rows;
          }
          return out;
        };
        const before = await snapshot();
        await expect(client.query(readFileSync(resolve(dir, NAME), "utf8"))).resolves.toBeDefined();
        expect(await snapshot()).toEqual(before);
        for (const table of ["travel_routes", "travel_route_stops"]) expect((await client.query(`select count(*)::int as n from app.${table}`)).rows[0].n).toBe(0);
      } finally {
        await client.end();
      }
      await admin.query(`drop database "${name}"`);
      await admin.query(`create database "${name}"`);
      const empty = new Client({ connectionString: urlFor(name) });
      await empty.connect();
      try {
        for (const f of files()) await empty.query(readFileSync(resolve(dir, f), "utf8"));
        expect((await empty.query("select to_regclass('app.travel_routes') is not null as ok")).rows[0].ok).toBe(true);
      } finally {
        await empty.end();
      }
    } finally {
      await admin.query(`drop database if exists "${name}"`);
      await admin.end();
    }
  });
});

describe("criterio 27: revocar al administrador que creó y editó", () => {
  it("conserva la ruta y sus paradas y deja en nulo los responsables y el actor de sus eventos", async () => {
    const headers = () => ({ "Content-Type": "application/json", ...tma(signInitData({ userId: PEOPLE.adminB })) });
    const body = { name: "Ruta de B", description: "Recorrido.", municipalityId: SUPIA.id, stopListingIds: [places.attraction, places.establishment], confirmed: true };
    const created = await createTravelRouteHandler(deps)(new Request("http://localhost/api/v1/travel-routes", { method: "POST", headers: headers(), body: JSON.stringify(body) }));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const updated = await updateTravelRouteHandler(deps)(
      new Request(`http://localhost/api/v1/travel-routes/${id}`, { method: "PUT", headers: headers(), body: JSON.stringify(body) }),
      { params: Promise.resolve({ travelRouteId: id }) },
    );
    expect(updated.status).toBe(200);
    const [before] = await routeRows(owner);
    expect(before).toMatchObject({ created_by_account_id: people.adminBId, updated_by_account_id: people.adminBId });

    const revoked = await revokeMyAuthorizationHandler(deps)(
      new Request("http://localhost/api/v1/consents/revocations", { method: "POST", headers: headers(), body: JSON.stringify({ confirmed: true }) }),
    );
    expect(revoked.status).toBe(200);
    const [after] = await routeRows(owner);
    expect(after).toEqual({ ...before, created_by_account_id: null, updated_by_account_id: null });
    const events = await routeEvents(owner, id);
    expect(events.map((e) => [e.action, e.actor_account_id])).toEqual([["travel_route.created", null], ["travel_route.updated", null]]);
  });
});
