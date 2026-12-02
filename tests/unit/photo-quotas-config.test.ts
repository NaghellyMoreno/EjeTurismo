import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testConfig } from "../helpers/config";

// F052, criterios 1 y 2: dos cuotas independientes (D-216 sustituye los 900 MB de D-042).
describe("criterio 1: valores por defecto de las dos cuotas", () => {
  it("sin variables son 600 000 000 y 300 000 000, y ninguna vale 900 000 000", () => {
    const config = testConfig();
    expect(config.blobStorageQuotaBytes).toBe(600_000_000);
    expect(config.travelLogQuotaBytes).toBe(300_000_000);
    expect([config.blobStorageQuotaBytes, config.travelLogQuotaBytes]).not.toContain(900_000_000);
  });

  it("cambiar una variable no cambia la otra cuota", () => {
    const onlyTravel = testConfig({ BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" });
    expect(onlyTravel.travelLogQuotaBytes).toBe(20);
    expect(onlyTravel.blobStorageQuotaBytes).toBe(600_000_000);
    const onlyListings = testConfig({ BLOB_STORAGE_QUOTA_BYTES: "3000" });
    expect(onlyListings.blobStorageQuotaBytes).toBe(3000);
    expect(onlyListings.travelLogQuotaBytes).toBe(300_000_000);
  });
});

describe("criterio 2: .env.example y la tabla de cuotas de la arquitectura", () => {
  it(".env.example lista las dos variables sin valor", () => {
    const env = readFileSync("/Users/naghelly_morenoortiz/Universidad/EjeTurismo/.env.example", "utf8");
    expect(env).toMatch(/^BLOB_STORAGE_QUOTA_BYTES=\s*$/m);
    expect(env).toMatch(/^BLOB_TRAVEL_LOG_QUOTA_BYTES=\s*$/m);
  });

  it("la arquitectura declara 600 000 000 y 300 000 000, y 900 000 000 solo como sustituida", () => {
    const doc = readFileSync("/Users/naghelly_morenoortiz/Universidad/EjeTurismo/docs/03-arquitectura.md", "utf8");
    const table = doc.split("\n").filter((line) => line.startsWith("|"));
    expect(table.some((line) => line.includes("Cuota de fotos de fichas") && line.includes("600 000 000 bytes"))).toBe(true);
    expect(table.some((line) => line.includes("Cuota de la bitácora") && line.includes("300 000 000 bytes"))).toBe(true);
    const lines = doc.split("\n").filter((line) => line.includes("900 000 000"));
    for (const line of lines) expect(line).toMatch(/D-216|sustitu/i);
  });
});
