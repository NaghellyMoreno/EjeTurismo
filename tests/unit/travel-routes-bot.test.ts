import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { pack, parseRouteOrigin, requestStartData, ROUTES_START, routeListData, routeOrigin, routeViewData } from "@/bot/callback-ids";
import { parseExploreCallback } from "@/bot/explore";
import { es } from "@/bot/texts/es";

// F042, criterios 19 y 21: textos de las rutas viajeras en es.ts y `callback_data` de la lista, la ruta y la parada.
const ID = "ffffffff-ffff-4fff-bfff-ffffffffffff";
const OTHER = "00000000-0000-4000-8000-000000000001";
const bytes = (value: string) => Buffer.byteLength(value);

describe("criterio 21: textos T1 a T7 letra por letra", () => {
  it("están en es.ts como se aprobaron (D-260)", () => {
    expect(es.travelRoutes.button).toBe("Rutas viajeras");
    expect(es.travelRoutes.listHeader).toBe("Rutas viajeras:");
    expect(es.travelRoutes.empty).toBe("Todavía no hay rutas viajeras.");
    expect(es.travelRoutes.stopsHeader).toBe("Paradas:");
    expect(es.travelRoutes.stop(10, "Mirador Ficticio")).toBe("10. Mirador Ficticio");
    expect(es.travelRoutes.backToRoute).toBe("Volver a la ruta");
    expect(es.travelRoutes.noStops).toBe("Esta ruta no tiene paradas disponibles.");
  });

  it("los textos reutilizados no cambian", () => {
    expect(es.listingDetail.municipality).toBe("Municipio");
    expect(es.listingDetail.description).toBe("Descripción");
    expect(es.explore.back).toBe("Volver");
    expect(es.explore.more).toBe("Ver más");
    expect(es.explore.stale).toBe("Esa opción ya no está disponible. Empieza a explorar de nuevo.");
    expect(es.explore.startOver).toBe("Empezar de nuevo");
    expect(es.errors.generic).toBe("Ocurrió un error. Intenta de nuevo en unos minutos.");
  });

  it("los archivos del bot tocados no tienen frases ni palabras con acentos fuera de es.ts", () => {
    for (const file of ["src/bot/travel-routes.ts", "src/bot/callback-ids.ts", "src/bot/listing-detail.ts"]) {
      const source = ts.createSourceFile(file, readFileSync(resolve(process.cwd(), file), "utf8"), ts.ScriptTarget.Latest, true);
      const literals: string[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) return;
        if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) literals.push(node.text);
        ts.forEachChild(node, visit);
      };
      visit(source);
      for (const literal of literals) {
        expect(literal, `${file}: ${literal}`).not.toMatch(/[áéíóúüñÁÉÍÓÚÜÑ]/);
        expect(literal, `${file}: ${literal}`).not.toMatch(/\p{L}{2,}\s+\p{L}{2,}/u);
      }
    }
  });
});

describe("criterio 19: callback_data con prefijo exp: y 64 bytes o menos", () => {
  it("también con página de 6 cifras", () => {
    const origin = routeOrigin(ID, 100000);
    const detail = `exp:d:${pack(OTHER)}:${origin}`;
    for (const data of [ROUTES_START, routeListData(100000), routeViewData(ID, 100000), detail, requestStartData(OTHER, origin)]) {
      expect(data.startsWith("exp:"), data).toBe(true);
      expect(bytes(data), data).toBeLessThanOrEqual(64);
      if (!data.startsWith("exp:r:")) expect(parseExploreCallback(data), data).not.toBeNull();
    }
    expect(parseRouteOrigin(origin)).toEqual({ routeId: ID, page: 100000 });
    expect(requestStartData(OTHER, origin)).toBe(`exp:r:${pack(OTHER)}:${origin}`);
  });

  it("un origen de ruta mal formado, truncado o alterado se rechaza", () => {
    const id = pack(ID);
    for (const origin of ["", "v", `v${id}`, `v${id}0`, `v${id}01`, `v${id}100001`, `v${id}1000000`, `v${id.slice(0, -1)}1`, `v${id.slice(0, -1)}!1`, `x${id}1`, `v${id}1a`, "1", "g1", "e1"]) {
      expect(parseRouteOrigin(origin), origin).toBeNull();
    }
  });
});
