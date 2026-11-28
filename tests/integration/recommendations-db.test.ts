import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client, type Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runRetentionJobHandler } from "@/server/http/handlers";
import { MemoryStorage } from "@/server/storage";
import { ownerPool, resetDb } from "../helpers/db";
import { addVersion, insertListing, places, seedWorld, storedOfVersion, type World } from "../helpers/recommendations";
import { cronDeps, cronRequest, restoreRetention, setDeadline, todayInBogota } from "../helpers/retention";

// F043, criterios 26 a 28: tabla, restricciones y permisos de las recomendaciones, la migración y la eliminación del plazo.
const dir = resolve(process.cwd(), "supabase/migrations");
const NAME = "20261128100000_f043_recommendations.sql";
const TABLE = "app.listing_version_recommendations";

let owner: Pool;
let app: Client;
let world: World;
beforeAll(async () => {
  owner = ownerPool();
  app = new Client({ connectionString: process.env.TEST_APP_URL });
  await app.connect();
});
afterAll(async () => {
  await app.end();
  await restoreRetention(owner);
  await resetDb(owner);
  await owner.end();
});
beforeEach(async () => {
  await resetDb(owner);
  await restoreRetention(owner);
  world = await seedWorld(owner);
});

const insert = (versionId: string, position: number, listingId: string, client: Pool | Client = app) =>
  client.query(`insert into ${TABLE} (version_id, position, recommended_listing_id) values ($1, $2, $3)`, [versionId, position, listingId]);
const draft = (name = "Borrador") => insertListing(owner, world, { name, status: "draft" });

describe("criterio 26: restricciones", () => {
  it("eje_app inserta y borra en un borrador de prestador, hasta las posiciones 1 y 10", async () => {
    const [a, b] = await places(owner, world, 2);
    const own = await draft();
    await insert(own.versionId, 1, a!);
    await insert(own.versionId, 10, b!);
    expect(await storedOfVersion(owner, own.versionId)).toEqual([{ position: 1, id: a }, { position: 10, id: b }]);
    await expect(app.query(`delete from ${TABLE} where version_id = $1`, [own.versionId])).resolves.toMatchObject({ rowCount: 2 });
  });

  it.each([0, 11])("rechaza la posición %i", async (position) => {
    const [a] = await places(owner, world, 1);
    const own = await draft();
    await expect(insert(own.versionId, position, a!)).rejects.toMatchObject({ constraint: "listing_version_recommendations_position_check" });
    expect(await storedOfVersion(owner, own.versionId)).toEqual([]);
  });

  it("rechaza la posición y el lugar repetidos en la versión", async () => {
    const [a, b] = await places(owner, world, 2);
    const own = await draft();
    await insert(own.versionId, 1, a!);
    await expect(insert(own.versionId, 1, b!)).rejects.toMatchObject({ code: "23505", constraint: "listing_version_recommendations_pkey" });
    await expect(insert(own.versionId, 2, a!)).rejects.toMatchObject({ code: "23505", constraint: "listing_version_recommendations_listing_key" });
    expect(await storedOfVersion(owner, own.versionId)).toHaveLength(1);
  });

  it("rechaza el lugar inexistente, la propia ficha y un lugar sin versión publicada", async () => {
    const own = await insertListing(owner, world, { name: "Propia" });
    const versionId = await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "draft", name: "Propia" });
    await expect(insert(versionId, 1, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ constraint: "listing_version_recommendations_published" });
    await expect(insert(versionId, 1, own.listingId)).rejects.toMatchObject({ constraint: "listing_version_recommendations_self" });
    for (const status of ["draft", "pending", "rejected", "superseded"] as const) {
      const hidden = await insertListing(owner, world, { name: `Sin Publicar ${status}`, status });
      await expect(insert(versionId, 1, hidden.listingId), status).rejects.toMatchObject({ constraint: "listing_version_recommendations_published" });
    }
    expect(await storedOfVersion(owner, versionId)).toEqual([]);
  });

  it("rechaza insertar en una versión de atractivo, aun en borrador", async () => {
    const [a] = await places(owner, world, 1);
    for (const status of ["draft", "published"] as const) {
      const attraction = await insertListing(owner, world, { name: `Atractivo ${status}`, kind: "attraction", status });
      for (const client of [app, owner]) {
        await expect(insert(attraction.versionId, 1, a!, client), status).rejects.toMatchObject({ constraint: "listing_version_recommendations_editable_version" });
      }
    }
  });

  it.each(["pending", "published", "rejected", "superseded"] as const)("en una versión %s no se insertan ni se borran recomendaciones", async (status) => {
    const [a, b] = await places(owner, world, 2);
    const own = await insertListing(owner, world, { name: "Decidida", status, recommendations: [a!] });
    for (const client of [app, owner]) {
      await expect(insert(own.versionId, 2, b!, client)).rejects.toMatchObject({ constraint: "listing_version_recommendations_editable_version" });
      await expect(client.query(`delete from ${TABLE} where version_id = $1`, [own.versionId])).rejects.toMatchObject({ constraint: "listing_version_recommendations_editable_version" });
    }
    expect(await storedOfVersion(owner, own.versionId)).toEqual([{ position: 1, id: a }]);
  });

  it("eje_app tiene solo SELECT, INSERT y DELETE; los demás roles, ninguno; con RLS activado", async () => {
    const has = async (role: string, privilege: string) =>
      (await owner.query("select has_table_privilege($1, $2, $3) as ok", [role, TABLE, privilege])).rows[0].ok as boolean;
    const privileges = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
    const granted: string[] = [];
    for (const privilege of privileges) if (await has("eje_app", privilege)) granted.push(privilege);
    expect(granted).toEqual(["SELECT", "INSERT", "DELETE"]);
    for (const role of ["anon", "authenticated", "service_role"]) {
      for (const privilege of privileges) expect(await has(role, privilege), `${role} ${privilege}`).toBe(false);
    }
    expect((await owner.query(`select 1 from pg_class c, lateral aclexplode(c.relacl) a where c.oid = '${TABLE}'::regclass and a.grantee = 0`)).rows).toEqual([]);
    expect((await owner.query("select 1 from pg_attribute where attrelid = $1::regclass and attacl is not null", [TABLE])).rows).toEqual([]);
    expect((await owner.query(`select relrowsecurity from pg_class where oid = '${TABLE}'::regclass`)).rows[0].relrowsecurity).toBe(true);
    await expect(app.query(`update ${TABLE} set position = 1`)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("criterio 27: migración aditiva", () => {
  const files = () => readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const urlFor = (db: string) => {
    const url = new URL(process.env.TEST_OWNER_URL!);
    url.pathname = `/${db}`;
    return url.toString();
  };

  it("va después de F046 y solo crea objetos nuevos", () => {
    expect(files().indexOf(NAME)).toBe(files().indexOf("20261127100000_f046_coordinates.sql") + 1);
    const statements = readFileSync(resolve(dir, NAME), "utf8")
      .split("\n").filter((line) => !line.trim().startsWith("--")).join("\n")
      .replace(/\$\$[\s\S]*?\$\$/g, "$$$$")
      .split(";").map((s) => s.trim()).filter(Boolean);
    for (const statement of statements) {
      expect(statement).toMatch(/^(create (table|index|function|trigger|policy)\b|revoke\b|grant\b|alter table app\.listing_version_recommendations enable row level security$)/);
      if (/^(revoke|grant|create policy|create index|create trigger)/.test(statement)) expect(statement).toContain("listing_version_recommendations");
    }
  });

  it("se aplica sobre una base vacía y sobre una migrada hasta F046 con datos, que quedan iguales", async () => {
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
             select 900043001, 'Persona Ficticia', version, now(), 'bot' from app.privacy_notice_versions where is_current returning id`,
          )
        ).rows[0].id as string;
        const municipalityId = (await client.query("insert into app.municipalities (name, name_normalized, department) values ('Municipio', 'municipio', 'Caldas') returning id")).rows[0].id;
        const categoryId = (await client.query("insert into app.categories (name, name_normalized) values ('Categoria', 'categoria') returning id")).rows[0].id;
        const listingId = (await client.query("insert into app.listings (kind, created_by_account_id) values ('attraction', $1) returning id", [accountId])).rows[0].id;
        await client.query(
          `insert into app.listing_versions (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, description, schedule, contact, maps_url, latitude, longitude)
           values ($1, 1, 'published', 'Atractivo', 'atractivo', $2, $3, 'D', 'H', 'C', 'https://maps.app.goo.gl/AbCdEf123', 5, -75)`,
          [listingId, municipalityId, categoryId],
        );
        const tables = async () => (await client.query("select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => r.table_name as string);
        const previous = await tables();
        const snapshot = async () => {
          const out: Record<string, unknown> = {};
          for (const table of previous) out[table] = (await client.query(`select to_jsonb(t)::text as row from app."${table}" t order by 1`)).rows;
          return out;
        };
        const before = await snapshot();
        await client.query(readFileSync(resolve(dir, NAME), "utf8"));
        expect(await snapshot()).toEqual(before);
        expect(await tables()).toEqual([...previous, "listing_version_recommendations"].sort());
      });
      await withDatabase(async (client) => {
        for (const f of files()) await client.query(readFileSync(resolve(dir, f), "utf8"));
        expect((await client.query(`select count(*)::int as n from ${TABLE}`)).rows[0].n).toBe(0);
      });
    } finally {
      await admin.query(`drop database if exists "${name}"`);
      await admin.end();
    }
  });
});

describe("criterio 28: la eliminación del plazo borra las recomendaciones", () => {
  it("con recomendaciones publicadas y pendientes termina sin error, vacía la tabla y conserva el atractivo", async () => {
    const attraction = await insertListing(owner, world, { name: "Atractivo Conservado", kind: "attraction" });
    const other = await insertListing(owner, world, { name: "De Otro Prestador", providerId: world.providerBId });
    const own = await insertListing(owner, world, { name: "Con Recomendaciones", recommendations: [attraction.listingId, other.listingId] });
    await addVersion(owner, world, { listingId: own.listingId, number: 2, status: "pending", name: "Con Recomendaciones", recommendations: [other.listingId, attraction.listingId] });
    await insertListing(owner, world, { name: "Recomienda De Vuelta", providerId: world.providerBId, status: "pending", recommendations: [own.listingId] });
    expect((await owner.query(`select count(*)::int as n from ${TABLE}`)).rows[0].n).toBe(5);
    await setDeadline(owner, await todayInBogota(owner));
    const deps = cronDeps(new MemoryStorage());
    try {
      const response = await runRetentionJobHandler(deps)(cronRequest("retention"));
      expect(response.status).toBe(200);
      expect((await response.json()).skippedReason).toBeNull();
    } finally {
      await deps.destroy();
    }
    expect((await owner.query(`select count(*)::int as n from ${TABLE}`)).rows[0].n).toBe(0);
    expect((await owner.query("select id from app.listings")).rows).toEqual([{ id: attraction.listingId }]);
    expect((await owner.query("select status from app.listing_versions")).rows).toEqual([{ status: "published" }]);
  });
});
