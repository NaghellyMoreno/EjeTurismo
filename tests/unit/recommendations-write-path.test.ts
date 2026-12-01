import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import * as collectionRoute from "@/app/api/v1/managed-listings/route";
import * as draftRoute from "@/app/api/v1/managed-listings/[listingId]/draft/route";

// F045, criterio 18 (sección 3.11): las recomendaciones tienen un único camino de escritura: route.ts, manejador HTTP,
// createListing o saveListingDraft y sus dos funciones internas. Se lee el árbol sintáctico, así que los comentarios no cuentan.
const ROOT = process.cwd();
const SERVICE = "src/server/services/managed-listings.ts";
const TYPES = "src/server/db/types.ts";
const INDEX = "src/server/services/index.ts";
const HANDLERS = "src/server/http/handlers.ts";
const COLLECTION_ROUTE = "src/app/api/v1/managed-listings/route.ts";
const DRAFT_ROUTE = "src/app/api/v1/managed-listings/[listingId]/draft/route.ts";
const TABLE = "listing_version_recommendations";
const WRITERS = ["createListing", "saveListingDraft"];
const INTERNAL = ["replaceRecommendations", "copyRecommendations"];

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
// Quién toma alguno de los nombres desde alguno de los módulos (con `*` los toma todos).
const takers = (modules: string[], names: string[]) =>
  allReferences
    .filter((r) => modules.includes(r.to) && (r.names === "*" || r.names.some((n) => names.includes(n))))
    .map((r) => ({ from: r.from, to: r.to, kind: r.kind, names: r.names === "*" ? "*" : r.names.filter((n) => names.includes(n)).sort() }));

// Función de nivel superior que contiene el nodo.
function owner(node: ts.Node): string {
  let current = node;
  while (current.parent && !ts.isSourceFile(current.parent)) current = current.parent;
  return ts.isFunctionDeclaration(current) && current.name ? current.name.text : "(fuera de una función)";
}

function nodes(file: string): ts.Node[] {
  const out: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(parse(file));
  return out;
}

// Cada mención de la tabla en el servicio: [función, cómo la usa]. `sql` es una consulta escrita a mano; en otro caso, el
// método de Kysely que la recibe.
function tableUses(): [string, string][] {
  const uses: [string, string][] = [];
  for (const node of nodes(SERVICE)) {
    if (ts.isStringLiteralLike(node) && node.text.includes(TABLE)) {
      const call = node.parent;
      const method = ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : "otro";
      uses.push([owner(node), method]);
    } else if (ts.isTaggedTemplateExpression(node) && node.template.getText().includes(TABLE)) {
      uses.push([owner(node), "sql"]);
    } else if (ts.isTemplateExpression(node) && !ts.isTaggedTemplateExpression(node.parent) && node.getText().includes(TABLE)) {
      uses.push([owner(node), "plantilla"]);
    } else if (ts.isIdentifier(node) && node.text.includes(TABLE)) {
      uses.push([owner(node), "identificador"]);
    }
  }
  return uses;
}

describe("criterio 18: único camino de escritura de las recomendaciones", () => {
  it("en src/ solo el servicio y los tipos de la base nombran la tabla", () => {
    expect(files.filter((file) => withoutComments(file).includes(TABLE))).toEqual([TYPES, SERVICE]);
  });

  it("en el servicio, la tabla solo se escribe en replaceRecommendations y copyRecommendations", () => {
    // `selectFrom` es la única lectura; cualquier otro uso cuenta como escritura.
    expect(tableUses().filter(([, method]) => method !== "selectFrom")).toEqual([
      ["replaceRecommendations", "deleteFrom"],
      ["replaceRecommendations", "insertInto"],
      ["copyRecommendations", "sql"],
    ]);
  });

  it("las dos funciones que escriben no se exportan y solo las llaman createListing y saveListingDraft", () => {
    const all = nodes(SERVICE);
    for (const name of INTERNAL) {
      const declarations = all.filter((n): n is ts.FunctionDeclaration => ts.isFunctionDeclaration(n) && n.name?.text === name);
      expect(declarations, name).toHaveLength(1);
      expect(ts.getModifiers(declarations[0]!)?.map((m) => m.kind) ?? [], name).not.toContain(ts.SyntaxKind.ExportKeyword);
    }
    const uses = all
      .filter((n): n is ts.Identifier => ts.isIdentifier(n) && INTERNAL.includes(n.text) && !(ts.isFunctionDeclaration(n.parent) && n.parent.name === n))
      .map((n) => [n.text, owner(n), ts.isCallExpression(n.parent) && n.parent.expression === n ? "llamada" : "otro uso"]);
    expect([...new Set(uses.map((use) => use.join(" | ")))].sort()).toEqual([
      "copyRecommendations | saveListingDraft | llamada",
      "replaceRecommendations | createListing | llamada",
      "replaceRecommendations | saveListingDraft | llamada",
    ]);
  });

  it("createListing y saveListingDraft solo las toma el manejador HTTP; el índice solo las reexporta", () => {
    expect(takers([SERVICE, INDEX], WRITERS)).toEqual([
      { from: HANDLERS, to: INDEX, kind: "import", names: WRITERS },
      { from: INDEX, to: SERVICE, kind: "reexport", names: WRITERS },
    ]);
    expect(withoutComments(INDEX)).not.toMatch(/\b(createListing|saveListingDraft)\s*\(/);
    // El servicio no se llama a sí mismo: cada nombre aparece una sola vez, en su declaración.
    for (const writer of WRITERS) {
      expect(nodes(SERVICE).filter((n) => ts.isIdentifier(n) && n.text === writer), writer).toHaveLength(1);
      expect(withoutComments(HANDLERS)).toMatch(new RegExp(`\\b${writer}\\(`));
    }
  });

  it("los dos manejadores solo los toman sus route.ts, que exportan solo dynamic y sus métodos", () => {
    expect(takers([HANDLERS], ["createListingHandler", "saveListingDraftHandler"])).toEqual([
      { from: DRAFT_ROUTE, to: HANDLERS, kind: "import", names: ["saveListingDraftHandler"] },
      { from: COLLECTION_ROUTE, to: HANDLERS, kind: "import", names: ["createListingHandler"] },
    ]);
    // Dentro de `handlers.ts` nadie más los usa: solo su declaración.
    for (const handler of ["createListingHandler", "saveListingDraftHandler"]) {
      expect(nodes(HANDLERS).filter((n) => ts.isIdentifier(n) && n.text === handler), handler).toHaveLength(1);
    }
    expect(Object.keys(collectionRoute).sort()).toEqual(["GET", "POST", "dynamic"]);
    expect(Object.keys(draftRoute).sort()).toEqual(["PUT", "dynamic"]);
  });

  it("el bot no toma las escrituras ni nombra la tabla", () => {
    const bot = files.filter((file) => file.startsWith("src/bot/") && isCode(file));
    expect(bot.length).toBeGreaterThan(0);
    for (const file of bot) expect(withoutComments(file), file).not.toContain(TABLE);
    expect(takers([SERVICE, INDEX, HANDLERS], [...WRITERS, "createListingHandler", "saveListingDraftHandler"]).filter((r) => r.from.startsWith("src/bot/"))).toEqual([]);
  });
});
