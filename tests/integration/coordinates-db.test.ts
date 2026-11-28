import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client, type Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runRetentionJobHandler } from "@/server/http/handlers";
import { MemoryStorage } from "@/server/storage";
import { A, insertListing, pointOf, seedWorld, type World } from "../helpers/coordinates";
import { ownerPool, resetDb } from "../helpers/db";
import { cronDeps, cronRequest, restoreRetention, setDeadline, todayInBogota } from "../helpers/retention";

// F046, criterios 32 y 33: columnas, restricciones y permisos de las coordenadas, la migración y la eliminación del plazo.
const dir = resolve(process.cwd(), "supabase/migrations");
const NAME = "20261127100000_f046_coordinates.sql";
const PREVIOUS = "20261126100000_f040_travel_routes.sql";

let owner: Pool;
let world: World;
beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await restoreRetention(owner);
  await resetDb(owner);
  await owner.end();
});
beforeEach(async () => {
  await resetDb(owner);
  await restoreRetention(owner);
  world = await seedWorld(owner);
});

describe("criterio 32: restricciones", () => {
  const set = (versionId: string, latitude: string | null, longitude: string | null) =>
    owner.query("update app.listing_versions set latitude = $2::double precision, longitude = $3::double precision where id = $1", [versionId, latitude, longitude]);

  it.each([
    ["90.000001", "0"],
    ["-90.000001", "0"],
    ["0", "180.000001"],
    ["0", "-180.000001"],
    ["91", "0"],
    ["0", "-181"],
    ["NaN", "0"],
    ["0", "NaN"],
    ["Infinity", "0"],
    ["0", "Infinity"],
    ["-Infinity", "0"],
    ["0", "-Infinity"],
    ["5", null],
    [null, "5"],
  ])("rechaza latitud %s y longitud %s", async (latitude, longitude) => {
    const { listingId, versionId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    await expect(set(versionId, latitude, longitude)).rejects.toMatchObject({ code: "23514" });
    expect(await pointOf(owner, listingId, "published")).toBeNull();
  });

  it.each([
    [null, null],
    ["90", "180"],
    ["-90", "-180"],
    ["0", "0"],
  ])("admite latitud %s y longitud %s", async (latitude, longitude) => {
    const { versionId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    await expect(set(versionId, latitude, longitude)).resolves.toMatchObject({ rowCount: 1 });
  });

  it("las columnas son double precision y nulas", async () => {
    const { rows } = await owner.query(
      "select column_name, data_type, is_nullable from information_schema.columns where table_schema = 'app' and table_name = 'listing_versions' and column_name in ('latitude', 'longitude') order by 1",
    );
    expect(rows).toEqual([
      { column_name: "latitude", data_type: "double precision", is_nullable: "YES" },
      { column_name: "longitude", data_type: "double precision", is_nullable: "YES" },
    ]);
  });
});

describe("criterio 32: permisos", () => {
  it("eje_app actualiza las dos columnas", async () => {
    for (const column of ["latitude", "longitude"]) {
      expect((await owner.query("select has_column_privilege('eje_app', 'app.listing_versions', $1, 'UPDATE') as ok", [column])).rows[0].ok, column).toBe(true);
    }
    const { versionId } = await insertListing(owner, world, { name: "Atractivo", kind: "attraction" });
    const app = new Client({ connectionString: process.env.TEST_APP_URL });
    await app.connect();
    try {
      await expect(app.query("update app.listing_versions set latitude = 1, longitude = 2 where id = $1", [versionId])).resolves.toMatchObject({ rowCount: 1 });
    } finally {
      await app.end();
    }
  });

  it("anon, authenticated, service_role y PUBLIC no tienen permisos sobre la tabla ni sobre las columnas nuevas", async () => {
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
        expect((await owner.query("select has_table_privilege($1, 'app.listing_versions', $2) as ok", [role, privilege])).rows[0].ok, `${role} ${privilege}`).toBe(false);
      }
      for (const column of ["latitude", "longitude"]) {
        for (const privilege of ["SELECT", "INSERT", "UPDATE", "REFERENCES"]) {
          expect((await owner.query("select has_column_privilege($1, 'app.listing_versions', $2, $3) as ok", [role, column, privilege])).rows[0].ok, `${role} ${column} ${privilege}`).toBe(false);
        }
      }
    }
    const table = await owner.query(
      "select 1 from pg_class c, lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = 'app.listing_versions'::regclass and a.grantee = 0",
    );
    const columns = await owner.query(
      "select 1 from pg_attribute t, lateral aclexplode(t.attacl) a where t.attrelid = 'app.listing_versions'::regclass and t.attname in ('latitude', 'longitude') and a.grantee = 0",
    );
    expect([table.rows, columns.rows]).toEqual([[], []]);
  });
});

describe("criterio 32: migración aditiva", () => {
  const files = () => readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const urlFor = (db: string) => {
    const url = new URL(process.env.TEST_OWNER_URL!);
    url.pathname = `/${db}`;
    return url.toString();
  };

  it("va después de F040 y no borra ni cambia nada existente", () => {
    expect(files().indexOf(NAME)).toBe(files().indexOf(PREVIOUS) + 1);
    const body = readFileSync(resolve(dir, NAME), "utf8").split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
    expect(body).not.toMatch(/\b(drop|delete|truncate|insert into|alter\s+column)\b/i);
    expect(body).not.toMatch(/\bupdate\s+app\./i);
  });

  it("se aplica sobre una base vacía y sobre una migrada hasta F040 con datos, que quedan igual y con las columnas nulas", async () => {
    const name = `eje_turismo_test_mig_${randomBytes(4).toString("hex")}`;
    const admin = new Client({ connectionString: urlFor("postgres") });
    await admin.connect();
    const withDatabase = async (run: (client: Client) => Promise<void>) => {
      await admin.query(`create database "${name}"`);
      const client = new Client({ connectionString: urlFor(name) });
      await client.connect();
      try {
        await run(client);
      } finally {
        await client.end();
      }
      await admin.query(`drop database "${name}"`);
    };
    try {
      await withDatabase(async (client) => {
        for (const f of files().filter((f) => f < NAME)) await client.query(readFileSync(resolve(dir, f), "utf8"));
        await client.query("insert into app.privacy_notice_versions (version, body_markdown, declaration_text, is_current) values ('2026-11-v4', 'texto', 'declaración', true)");
        const accountId = (
          await client.query(
            `insert into app.accounts (telegram_user_id, telegram_display_name, consent_notice_version, consent_accepted_at, consent_channel)
             select 900046001, 'Persona Ficticia', version, now(), 'bot' from app.privacy_notice_versions where is_current returning id`,
          )
        ).rows[0].id as string;
        const municipalityId = (await client.query("insert into app.municipalities (name, name_normalized, department) values ('Municipio', 'municipio', 'Caldas') returning id")).rows[0].id;
        const categoryId = (await client.query("insert into app.categories (name, name_normalized) values ('Categoria', 'categoria') returning id")).rows[0].id;
        const listingId = (await client.query("insert into app.listings (kind, created_by_account_id) values ('attraction', $1) returning id", [accountId])).rows[0].id;
        await client.query(
          `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url)
           values ($1, 1, 'published', 'Atractivo', 'atractivo', $2, $3, 'D', 'H', 'C', 'https://maps.app.goo.gl/AbCdEf123')`,
          [listingId, municipalityId, categoryId],
        );
        const snapshot = async () => {
          const tables = (await client.query("select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => r.table_name as string);
          const out: Record<string, unknown> = {};
          for (const table of tables) {
            out[table] = (await client.query(`select (to_jsonb(t) - 'latitude' - 'longitude')::text as row from app."${table}" t order by 1`)).rows;
          }
          return out;
        };
        const before = await snapshot();
        await client.query(readFileSync(resolve(dir, NAME), "utf8"));
        expect(await snapshot()).toEqual(before);
        expect((await client.query("select latitude, longitude from app.listing_versions")).rows).toEqual([{ latitude: null, longitude: null }]);
      });
      await withDatabase(async (client) => {
        for (const f of files()) await client.query(readFileSync(resolve(dir, f), "utf8"));
        expect((await client.query("select count(*)::int as n from information_schema.columns where table_schema = 'app' and table_name = 'listing_versions' and column_name in ('latitude', 'longitude')")).rows[0].n).toBe(2);
      });
    } finally {
      await admin.query(`drop database if exists "${name}"`);
      await admin.end();
    }
  });
});

describe("criterio 33: la eliminación del plazo conserva las coordenadas de los atractivos", () => {
  it("tras la tarea, el atractivo conserva sus coordenadas publicadas y la ficha de prestador desaparece", async () => {
    const attraction = await insertListing(owner, world, { name: "Atractivo Con Coordenadas", kind: "attraction", coordinates: A });
    await insertListing(owner, world, { name: "Establecimiento Con Coordenadas", coordinates: A });
    await setDeadline(owner, await todayInBogota(owner));
    const deps = cronDeps(new MemoryStorage());
    try {
      const response = await runRetentionJobHandler(deps)(cronRequest("retention"));
      expect(response.status).toBe(200);
      expect((await response.json()).skippedReason).toBeNull();
    } finally {
      await deps.destroy();
    }
    expect(await pointOf(owner, attraction.listingId, "published")).toEqual(A);
    expect((await owner.query("select count(*)::int as n from app.listing_versions")).rows[0].n).toBe(1);
  });
});
