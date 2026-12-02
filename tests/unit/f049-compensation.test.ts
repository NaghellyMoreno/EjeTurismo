import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// F049, criterio 24 (b) y (c): compensan los límites de "hasta 880e4b4" que 6c4084f dejó en otras pruebas.
// Si cambian a propósito, la persona que lo autoriza actualiza el valor aquí (D-278 para `api/openapi.yaml`).
const sha256 = (file: string) => createHash("sha256").update(readFileSync(resolve(process.cwd(), file))).digest("hex");

describe("criterio 24(b): la migración de la bitácora", () => {
  const files = readdirSync(resolve(process.cwd(), "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  const NAME = "20261130120000_travel_log.sql";

  it("sigue a 20261128100000_f043_recommendations.sql y no hay otra migración posterior sin autorizar", () => {
    expect(files.indexOf(NAME)).toBeGreaterThan(0);
    expect(files[files.indexOf(NAME) - 1]).toBe("20261128100000_f043_recommendations.sql");
    expect(files.at(-1)).toBe(NAME);
  });

  it("su contenido no cambia sin autorización", () => {
    expect(sha256(`supabase/migrations/${NAME}`)).toBe("802c1cd464e9e3d7d2f2a677ec6c1a7ab8d11c20759a5c7a82d42070ad556fca");
  });
});

describe("criterio 24(c): el contrato de la API", () => {
  // Contenido de `api/openapi.yaml` con la bitácora (6c4084f) y los ajustes ratificados por D-278.
  it("api/openapi.yaml no cambia sin autorización", () => {
    expect(sha256("api/openapi.yaml")).toBe("095dafee2f8f5523504cdb03026f447f47060aad8955cdf675aad4da4d655a0f");
  });
});
