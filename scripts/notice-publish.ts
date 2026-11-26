// pnpm notice:publish -- --version 2026-11-v4 --from-doc docs/05-aviso-privacidad.md
// pnpm notice:publish -- --version 2026-12-v1 --body aviso.md --declaration declaracion.md [--revocation-note frase.md]
// Publica una versión nueva del aviso de privacidad (ADR 0005, D-025): la nueva queda vigente y la anterior pasa a no
// vigente, sin borrarla ni borrar sus pruebas de aceptación. Es una operación de la responsable, no de la interfaz.
// `--from-doc` (D-248) toma del documento aprobado el Texto 1 sin marcas, la declaración (2.1) y la frase (2.2).
// Usa DATABASE_MIGRATIONS_URL (rol propietario). Para local: DATABASE_MIGRATIONS_URL=$LOCAL_DATABASE_MIGRATIONS_URL.
// Node ejecuta este archivo directamente (sin alias de rutas); por eso solo importa pg y módulos de Node.
import { readFileSync } from "node:fs";
import pg from "pg";

function fail(message: string): never {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

const UNREADABLE_DOC = "no se pudo leer el Texto 1, la declaración o la frase del documento.";

// Lee las tres partes de un documento con la forma de docs/05-aviso-privacidad.md y comprueba que sean de la versión pedida.
function readDocument(file: string, version: string): { body: string; declaration: string; revocationNote: string } {
  let lines: string[];
  try {
    lines = readFileSync(file, "utf8").split(/\r?\n/);
  } catch {
    fail(UNREADABLE_DOC);
  }
  // Texto 1: desde el encabezado hasta la primera línea "---", sin las marcas de anotación.
  const start = lines.findIndex((line) => line.startsWith("**Eje Turismo. Aviso de privacidad"));
  const end = lines.findIndex((line, i) => i > start && line.trim() === "---");
  const body = start < 0 || end < 0 ? "" : lines.slice(start, end).join("\n").replace(/ \[(?:Confirmado|Inferido|Pendiente)[^\]]*\]/g, "").trim();
  // Cita de un punto del Texto 2, buscada solo dentro de ese punto: la primera o, si se da un rótulo, la que va en la línea
  // siguiente a él. El punto 2.2 trae también la cita del mensaje de confirmación, que nunca debe tomarse como la frase.
  const quote = (heading: string, label?: string) => {
    const from = lines.findIndex((line) => line.startsWith(`### ${heading}`));
    if (from < 0) return "";
    const next = lines.findIndex((line, i) => i > from && /^#{1,3} /.test(line));
    const section = lines.slice(from + 1, next < 0 ? undefined : next);
    const first = section.findIndex((line, i) => line.startsWith("> ") && (!label || section[i - 1]?.startsWith(label)));
    if (first < 0) return "";
    const rest = section.slice(first);
    const length = rest.findIndex((line) => !line.startsWith("> "));
    return rest.slice(0, length < 0 ? undefined : length).map((line) => line.slice(2)).join("\n").trim();
  };
  const declaration = quote("2.1.");
  const revocationNote = quote("2.2.", "Frase que se muestra junto a la opción");
  if (!body || !declaration || !revocationNote) fail(UNREADABLE_DOC);
  const cited = (text: string) => /versión (\d{4}-\d{2}-v\d+)/.exec(text)?.[1];
  if (cited(body.split("\n")[0]) !== version || cited(declaration) !== version) {
    fail("el documento no corresponde a la versión pedida (revisa el encabezado y la declaración).");
  }
  return { body, declaration, revocationNote };
}

function readFiles(args: Map<string, string>): { body: string; declaration: string; revocationNote: string | null } {
  const bodyFile = args.get("body");
  const declarationFile = args.get("declaration");
  if (!bodyFile || !declarationFile) fail("--body y --declaration son obligatorias (rutas a archivos de texto).");
  const body = readFileSync(bodyFile, "utf8").trim();
  const declaration = readFileSync(declarationFile, "utf8").trim();
  const revocationNote = args.get("revocation-note") ? readFileSync(args.get("revocation-note")!, "utf8").trim() : null;
  if (!body || !declaration) fail("el cuerpo y la declaración no pueden estar vacíos.");
  return { body, declaration, revocationNote };
}

const args = new Map<string, string>();
const argv = process.argv.slice(2);
// pnpm entrega al script el "--" que separa sus argumentos.
if (argv[0] === "--") argv.shift();
for (let i = 0; i < argv.length; i += 2) {
  const key = argv[i];
  if (!key?.startsWith("--") || argv[i + 1] === undefined) fail(`argumento no válido: ${key ?? ""}`);
  args.set(key.slice(2), argv[i + 1]);
}

const version = args.get("version");
if (!version || !/^\d{4}-\d{2}-v\d+$/.test(version)) fail("--version es obligatoria y tiene la forma AAAA-MM-vN (por ejemplo, 2026-12-v1).");
const fromDoc = args.get("from-doc");
if (fromDoc !== undefined && ["body", "declaration", "revocation-note"].some((key) => args.has(key))) {
  fail("usa --from-doc o las opciones --body y --declaration, no ambas.");
}
const { body, declaration, revocationNote } = fromDoc !== undefined ? readDocument(fromDoc, version) : readFiles(args);
const connectionString = process.env.DATABASE_MIGRATIONS_URL;
if (!connectionString) fail("falta DATABASE_MIGRATIONS_URL.");

const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(connectionString) || /^[a-z]+:\/\/(localhost|127\.0\.0\.1)[:/]/.test(connectionString);
const client = new pg.Client({ connectionString, ssl: local ? false : true });
await client.connect();
try {
  await client.query("begin");
  await client.query("update app.privacy_notice_versions set is_current = false where is_current");
  await client.query(
    "insert into app.privacy_notice_versions (version, body_markdown, declaration_text, revocation_note, published_at, is_current) values ($1, $2, $3, $4, now(), true)",
    [version, body, declaration, revocationNote],
  );
  await client.query("commit");
  console.log(`Versión ${version} publicada y vigente. Las cuentas con una versión anterior verán el aviso nuevo.`);
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  const code = (error as { code?: string }).code;
  fail(code === "23505" ? `la versión ${version} ya existe.` : "no se pudo publicar la versión (se deshizo todo).");
} finally {
  await client.end();
}
