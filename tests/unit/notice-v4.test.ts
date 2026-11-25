import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { es } from "@/bot/texts/es";
import { buildNoticeHtmlMessages, buildNoticeMessages, TELEGRAM_MESSAGE_LIMIT } from "@/lib/notice";

// F039, criterios 9, 10 y 25: lo que se muestra sale de la semilla (`reference.sql`), igual al documento aprobado.
const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const [bodyMarkdown, declarationText, revocationNote] = [...read("supabase/seed/reference.sql").matchAll(/\$aviso\$([\s\S]*?)\$aviso\$/g)].map((m) => m[1]);
// "30 de septiembre de 2026" es la fecha de vigencia más larga posible.
const notice = { bodyMarkdown, declarationText, publishedAt: new Date("2026-09-30T12:00:00Z") };

// Texto de un apartado del aviso ya preparado para mostrar (sin "###" ni "**"), hasta el apartado siguiente.
function section(messages: string[], number: number): string {
  const text = messages.join("\n\n").replace(declarationText, "").trim();
  const from = text.search(new RegExp(`^${number}\\. [A-ZÁÉÍÓÚ¿]`, "m"));
  const next = text.search(new RegExp(`^${number + 1}\\. [A-ZÁÉÍÓÚ¿]`, "m"));
  expect(from, `apartado ${number}`).toBeGreaterThanOrEqual(0);
  return text.slice(from, next < 0 ? undefined : next).trim();
}

describe("9: cambios de la versión 2026-11-v4", () => {
  const changes: [number, string][] = [
    [2, "- Si usas la bitácora viajera: guardamos los lugares de Eje Turismo que marcas como conocidos, la fecha y las fotos que subes. Solo tú los ves; ni los prestadores ni otros visitantes tienen acceso. Puedes borrar cualquier lugar o foto cuando quieras."],
    [2, "- Si activas \"Cerca de mí\": te pedimos permiso para usar la ubicación de tu teléfono. La usamos solo en tu dispositivo para mostrarte los lugares cercanos; no la enviamos ni la guardamos. Puedes negar o retirar el permiso cuando quieras y el mapa sigue funcionando."],
    [3, "- Guardar tu bitácora viajera, con los lugares que conociste y sus fotos, para que solo tú la consultes."],
    [4, "- Tu bitácora viajera y sus fotos solo las ves tú. No las ven los prestadores, los demás visitantes ni los administradores desde el bot o la Mini App."],
    [5, "- Vercel Blob, donde se guardan las fotografías de las fichas y las de tu bitácora viajera."],
    [5, "El mapa de la Mini App usa OpenStreetMap. Para dibujarlo, tu teléfono descarga las imágenes del mapa desde los servidores de OpenStreetMap, que reciben tu dirección IP y la zona del mapa que estás mirando, y aplican su propia política de privacidad. No les enviamos tu ubicación ni tus datos de Eje Turismo."],
    [9, "En el inicio del bot y en la pestaña Cuenta de la Mini App encontrarás la opción \"Revocar mi autorización\"."],
    [9, "- Se borran de inmediato tus solicitudes, tu bitácora viajera con sus fotos y la vinculación de tu chat de Telegram."],
  ];
  for (const [number, phrase] of changes) {
    it(`apartado ${number}: ${phrase.slice(0, 60)}`, () => {
      expect(section(buildNoticeMessages(notice), number)).toContain(phrase);
    });
  }

  it("apartado 12: la viñeta de fotos con otras personas es la última (P5)", () => {
    expect(section(buildNoticeMessages(notice), 12).split("\n").at(-1)).toBe("- Si subes a tu bitácora fotos en las que aparecen otras personas, declaras que tienes su autorización.");
  });

  it("encabezado y declaración citan v4; no queda v3, marcas ni el marcador de fecha", () => {
    const messages = buildNoticeMessages(notice);
    expect(messages[0].split("\n")[0]).toBe("Eje Turismo. Aviso de privacidad, versión 2026-11-v4. Vigente desde 30 de septiembre de 2026.");
    expect(messages[2]).toContain("Leí el aviso de privacidad de Eje Turismo, versión 2026-11-v4,");
    for (const message of messages) expect(message).not.toMatch(/2026-11-v3|\[(Confirmado|Inferido|Pendiente)|\[fecha de publicación|###|\*\*/);
  });
});

describe("10: largo y reparto de los 3 mensajes (D-066, D-072, D-235)", () => {
  const visible = (html: string) => html.replace(/<\/?(b|blockquote)( expandable)?>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  const numbers = (message: string) => [...message.matchAll(/^(\d+)\. [A-ZÁÉÍÓÚ¿]/gm)].map((m) => Number(m[1]));

  it("con la fecha más larga son 3 mensajes con el reparto de D-072 y ninguno pasa de 4096 caracteres", () => {
    const messages = buildNoticeMessages(notice);
    expect(messages).toHaveLength(3);
    expect(messages[0].startsWith("Eje Turismo. Aviso de privacidad, versión 2026-11-v4.")).toBe(true);
    expect(messages.map(numbers)).toEqual([[1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13]]);
    expect(messages[2].endsWith(declarationText)).toBe(true);
    for (const message of messages) expect(message.length).toBeLessThanOrEqual(TELEGRAM_MESSAGE_LIMIT);
    for (const message of buildNoticeHtmlMessages(notice)) expect(visible(message).length).toBeLessThanOrEqual(TELEGRAM_MESSAGE_LIMIT);
  });

  it("el tercero cabe con la frase de D-023 de las cuentas con versión anterior", () => {
    expect(revocationNote).toBe(es.selfRevoke.note);
    const third = visible(buildNoticeHtmlMessages(notice, es.selfRevoke.note)[2]);
    expect(third.endsWith(es.selfRevoke.note)).toBe(true);
    expect(third.length).toBeLessThanOrEqual(TELEGRAM_MESSAGE_LIMIT);
  });
});

describe("25: README documenta la publicación del aviso", () => {
  it("indica el comando con --version y --from-doc, la variable de conexión y el certificado en producción", () => {
    const readme = read("README.md");
    expect(readme).toContain("pnpm notice:publish -- --version 2026-11-v4 --from-doc docs/05-aviso-privacidad.md");
    expect(readme).toContain("DATABASE_MIGRATIONS_URL");
    expect(readme).toContain("NODE_EXTRA_CA_CERTS=<ruta del certificado raíz de Supabase>");
    expect(readme).toMatch(/por comprobar en el despliegue final/i);
  });
});
