import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as collectionRoute from "@/app/api/v1/travel-routes/route";
import * as itemRoute from "@/app/api/v1/travel-routes/[travelRouteId]/route";

// F041, criterio 18 (sección 3.11): las rutas viajeras tienen un único camino de escritura: route.ts, manejador HTTP,
// servicio y `app.save_travel_route`. Se lee el árbol sintáctico, así que los comentarios no cuentan.
const ROOT = process.cwd();
const SERVICE = "src/server/services/travel-routes.ts";
const INDEX = "src/server/services/index.ts";
const HANDLERS = "src/server/http/handlers.ts";
const WRITERS = ["createTravelRoute", "updateTravelRoute"];

const files = readdirSync(resolve(ROOT, "src"), { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .sort();
const isCode = (file: string) => /\.(c|m)?(t|j)sx?$/.test(file);
const read = (file: string) => readFileSync(resolve(ROOT, file), "utf8");
const parse = (file: string) => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
const withoutComments = (file: string) => (isCode(file) ? ts.createPrinter({ removeComments: true }).printFile(parse(file)) : read(file));

// Archivo de `src/` al que apunta un especificador (`@/…` o relativo); nulo si es un paquete.
function target(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? `src/${specifier.slice(2)}`
    : specifier.startsWith(".")
      ? relative(ROOT, resolve(ROOT, dirname(from), specifier)).split(sep).join("/")
      : null;
  if (base === null) return null;
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((candidate) => files.includes(candidate) && isCode(candidate)) ?? base;
}

interface Reference {
  from: string;
  to: string;
  kind: "import" | "reexport" | "dynamic";
  names: string[] | "*"; // `*`: espacio de nombres, `export *` o import dinámico
}

// Importaciones y reexportaciones de valores (las de solo tipos no permiten llamar nada).
function references(from: string): Reference[] {
  const found: Reference[] = [];
  const add = (specifier: ts.Expression, kind: Reference["kind"], names: Reference["names"]) => {
    if (!ts.isStringLiteralLike(specifier)) return;
    const to = target(from, specifier.text);
    if (to) found.push({ from, to, kind, names });
  };
  const imported = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>) =>
    elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text);
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (clause && clause.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
        const bindings = clause.namedBindings;
        if (bindings) add(node.moduleSpecifier, "import", ts.isNamespaceImport(bindings) ? "*" : imported(bindings.elements));
        if (clause.name) add(node.moduleSpecifier, "import", ["default"]);
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      const clause = node.exportClause;
      add(node.moduleSpecifier, "reexport", clause && ts.isNamedExports(clause) ? imported(clause.elements) : "*");
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require")) &&
      node.arguments[0]
    ) {
      add(node.arguments[0], "dynamic", "*");
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(from));
  return found;
}

const allReferences = files.filter(isCode).flatMap(references);
const takesWriter = (r: Reference) => (r.to === SERVICE || r.to === INDEX) && (r.names === "*" || r.names.some((n) => WRITERS.includes(n)));

describe("criterio 18: único camino de escritura de las rutas viajeras", () => {
  it("solo el servicio de rutas viajeras invoca app.save_travel_route", () => {
    expect(files.filter((file) => withoutComments(file).includes("save_travel_route"))).toEqual([SERVICE]);
  });

  it("createTravelRoute y updateTravelRoute solo las toma el manejador HTTP; el índice solo las reexporta", () => {
    const takers = allReferences.filter(takesWriter).map((r) => ({ from: r.from, to: r.to, kind: r.kind, writers: r.names === "*" ? "*" : r.names.filter((n) => WRITERS.includes(n)).sort() }));
    expect(takers).toEqual([
      { from: HANDLERS, to: INDEX, kind: "import", writers: WRITERS },
      { from: INDEX, to: SERVICE, kind: "reexport", writers: WRITERS },
    ]);
    // El servicio no se llama a sí mismo ni exporta la función común que guarda.
    expect(withoutComments(SERVICE)).not.toMatch(/export\s+(async\s+)?(function|const)\s+saveTravelRoute\b/);
    expect(withoutComments(INDEX)).not.toMatch(/\b(createTravelRoute|updateTravelRoute)\s*\(/);
    const handlers = withoutComments(HANDLERS);
    for (const writer of WRITERS) expect(handlers).toMatch(new RegExp(`\\b${writer}\\(`));
  });

  it("los dos route.ts de rutas viajeras exportan solo dynamic y sus métodos", () => {
    expect(files.filter((file) => file.startsWith("src/app/api/v1/travel-routes/"))).toEqual([
      "src/app/api/v1/travel-routes/[travelRouteId]/route.ts",
      "src/app/api/v1/travel-routes/route.ts",
    ]);
    expect(Object.keys(collectionRoute).sort()).toEqual(["GET", "POST", "dynamic"]);
    expect(Object.keys(itemRoute).sort()).toEqual(["GET", "PUT", "dynamic"]);
  });

  it("el bot no tiene ningún camino de escritura", () => {
    const bot = files.filter((file) => file.startsWith("src/bot/") && isCode(file));
    expect(bot.length).toBeGreaterThan(0);
    for (const file of bot) {
      expect(withoutComments(file), file).not.toMatch(/save_travel_route|createTravelRoute|updateTravelRoute/);
    }
    expect(allReferences.filter((r) => r.from.startsWith("src/bot/") && (r.to === SERVICE || takesWriter(r)))).toEqual([]);
  });
});
