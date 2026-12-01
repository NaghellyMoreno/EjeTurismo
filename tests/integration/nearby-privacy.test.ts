import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listMapMarkersHandler } from "@/server/http/handlers";
import type { Deps } from "@/server/http/deps";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { watchConsole } from "../helpers/identity-leak";
import { A, addPlace, PEOPLE, seedMapWorld } from "../helpers/map";
import { changedTables, snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F048, criterios 13 y 14: la ubicación de la persona no llega al servidor, a la base ni a los registros.
vi.mock("next/server", () => ({ after: () => undefined }));

const LATITUDE = 5.068912374;
const LONGITUDE = -75.517412374;
const FORMS = [LATITUDE, LONGITUDE].flatMap((v) => {
  const text = String(v);
  return [text, text.replace(".", ","), ...[4, 3, 2].flatMap((d) => [v.toFixed(d), v.toFixed(d).replace(".", ",")])];
});

let owner: Pool;
const db = appDb();
const deps: Deps = { config: () => testConfig(), db: () => db, now: () => new Date(), send: async () => undefined };

beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await db.destroy();
});
beforeEach(async () => {
  await resetDb(owner);
  const world = await seedMapWorld(owner);
  await addPlace(owner, world, { name: "Ficha Del Mapa", kind: "attraction", coordinates: A });
});
afterEach(() => vi.restoreAllMocks());

describe("criterio 13: sin escrituras ni registros", () => {
  it("pedir listMapMarkers con la ubicación como parámetros y cabeceras no cambia ninguna tabla ni se registra", async () => {
    const logs = watchConsole();
    const before = await snapshotAll(owner);
    const request = new Request(`http://localhost/api/v1/public/map-markers?latitude=${LATITUDE}&longitude=${LONGITUDE}&lat=${LATITUDE}&lng=${LONGITUDE}`, {
      headers: { ...tma(signInitData({ userId: PEOPLE.visitor })), "X-Latitude": String(LATITUDE), "X-Longitude": String(LONGITUDE), "X-Location": `${LATITUDE},${LONGITUDE}` },
    });
    const response = await listMapMarkersHandler(deps)(request);
    expect(response.status).toBe(200);
    const body = await response.text();
    // La ficha de prueba está en 5.0689, que coincide con la ubicación redondeada a 4 decimales: en la respuesta solo se busca el valor exacto.
    expect(body).not.toContain(String(LATITUDE));
    expect(body).not.toContain(String(LONGITUDE));
    expect(changedTables(before, await snapshotAll(owner))).toEqual([]);
    for (const line of logs.lines) for (const form of FORMS) expect(line).not.toContain(form);
  });
});

describe("criterio 14: ninguna ruta, manejador ni esquema acepta la ubicación", () => {
  const walk = (path: string): string[] => (statSync(path).isDirectory() ? readdirSync(path).flatMap((name) => walk(join(path, name))) : [path]);
  const roots = ["api/openapi.yaml", "src/app/api", "src/server", "supabase/migrations"];

  it("los directorios del servidor no contienen geolocation, LocationManager ni parámetros de ubicación del visitante", () => {
    const files = roots.flatMap((root) => walk(join(process.cwd(), root)));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, relative(process.cwd(), file).split(sep).join("/")).not.toMatch(/geolocation|LocationManager|user_latitude|user_longitude|visitor_location|userLocation/i);
    }
  });

  it("listMapMarkers ignora ?latitude=…&longitude=… y responde igual", async () => {
    const headers = tma(signInitData({ userId: PEOPLE.visitor }));
    const plain = await (await listMapMarkersHandler(deps)(new Request("http://localhost/api/v1/public/map-markers", { headers }))).json();
    const located = await (await listMapMarkersHandler(deps)(new Request(`http://localhost/api/v1/public/map-markers?latitude=${LATITUDE}&longitude=${LONGITUDE}`, { headers }))).json();
    expect(located).toEqual(plain);
  });
});
