import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestBot } from "../helpers/bot";
import { A, B, insertListing, insertVersion, PEOPLE, seedWorld, type Point, type World } from "../helpers/coordinates";
import { ownerPool, resetDb } from "../helpers/db";
import { MAPS_URL } from "../helpers/listing-data";
import { callbackUpdate } from "../helpers/telegram";

// F046, criterios 11 y 12: B10 muestra las coordenadas de la versión pendiente (P3).
vi.mock("next/server", () => ({ after: () => undefined }));

let owner: Pool;
let world: World;
const t = createTestBot();
beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  t.clear();
  await resetDb(owner);
  world = await seedWorld(owner);
});

async function open(published: Point | null | undefined, proposed: Point | null): Promise<string[]> {
  const name = "Establecimiento Con Revisión";
  const first = published === undefined;
  const listing = await insertListing(owner, world, { name, status: first ? "pending" : "published", coordinates: first ? proposed : published });
  const versionId = first ? listing.versionId : await insertVersion(owner, world, { listingId: listing.listingId, number: 2, status: "pending", name, coordinates: proposed });
  await t.send(callbackUpdate(`rev:o:${versionId}`, { fromId: PEOPLE.admin }));
  expect(t.texts()).toHaveLength(1);
  return t.texts()[0]!.split("\n");
}

const coordinateLines = (lines: string[]) => lines.filter((line) => line.startsWith("Coordenadas:"));
const changes = (lines: string[]) => lines.find((line) => line.startsWith("Cambios: ")) ?? null;

describe("criterio 11: de sin coordenadas a coordenadas A", () => {
  it("muestra la línea después del enlace y la lista de cambios es exactamente «Coordenadas»", async () => {
    const lines = await open(null, A);
    const maps = lines.indexOf(`Enlace de Google Maps: ${MAPS_URL}`);
    expect(maps).toBeGreaterThanOrEqual(0);
    expect(lines[maps + 1]).toBe("Coordenadas: 5.0689, -75.5174");
    expect(changes(lines)).toBe("Cambios: Coordenadas");
  });
});

describe("criterio 12: variantes", () => {
  it("una edición que quita las publicadas muestra «Sin coordenadas» y las cuenta como cambio", async () => {
    const lines = await open(A, null);
    expect(coordinateLines(lines)).toEqual(["Coordenadas: Sin coordenadas"]);
    expect(changes(lines)).toBe("Cambios: Coordenadas");
  });

  it("una edición que las conserva muestra la línea y no las cuenta", async () => {
    const lines = await open(A, A);
    expect(coordinateLines(lines)).toEqual(["Coordenadas: 5.0689, -75.5174"]);
    expect(changes(lines)).toBeNull();
  });

  it("una edición que las cambia muestra solo las propuestas", async () => {
    const lines = await open(A, B);
    expect(coordinateLines(lines)).toEqual(["Coordenadas: 40.4168, -3.7038"]);
    expect(lines.join("\n")).not.toContain("5.0689");
    expect(changes(lines)).toBe("Cambios: Coordenadas");
  });

  it("sin coordenadas en ninguna versión no hay línea ni cambio", async () => {
    const lines = await open(null, null);
    expect(coordinateLines(lines)).toEqual([]);
    expect(changes(lines)).toBeNull();
  });

  it("una primera revisión con coordenadas muestra la línea y «Coordenadas» entre los campos", async () => {
    const lines = await open(undefined, A);
    expect(coordinateLines(lines)).toEqual(["Coordenadas: 5.0689, -75.5174"]);
    expect(changes(lines)!.replace("Cambios: ", "").split(", ")).toContain("Coordenadas");
  });

  it("una primera revisión sin coordenadas no tiene línea ni cambio", async () => {
    const lines = await open(undefined, null);
    expect(coordinateLines(lines)).toEqual([]);
    expect(changes(lines)).not.toContain("Coordenadas");
  });

  it("los valores muy pequeños se muestran sin notación exponencial", async () => {
    const lines = await open(null, { latitude: 0.0000001, longitude: -0.0000001 });
    expect(coordinateLines(lines)).toEqual(["Coordenadas: 0.0000001, -0.0000001"]);
  });
});
