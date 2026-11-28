import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { pack, parseRecommendationOrigin, parseRouteOrigin, recommendationOrigin, requestStartData, routeOrigin } from "@/bot/callback-ids";
import { parseExploreCallback } from "@/bot/explore";
import { es } from "@/bot/texts/es";
import { buildListingDetailMessages, TELEGRAM_TEXT_LIMIT, type DetailFields } from "@/server/domain/listing-detail";

// F044, criterios 6, 16, 17 y 19: sección del detalle (función pura), origen en `callback_data` y textos en es.ts.
const TARGET = "ffffffff-ffff-4fff-bfff-ffffffffffff";
const START = "00000000-0000-4000-8000-000000000001";
const HEADER = "Lugares recomendados:";
const bytes = (value: string) => Buffer.byteLength(value);

const labels = es.listingDetail;
const fields = (extra: Partial<DetailFields> = {}): DetailFields => ({
  name: "Ficha Ficticia",
  municipality: "Municipio Ficticio",
  category: "Categoria Ficticia",
  description: "Descripción ficticia.",
  schedule: "Sábados",
  contact: "contacto@ejemplo.invalid",
  ...extra,
});
// 10 nombres de 100 caracteres con emojis: 198 unidades UTF-16 cada uno.
const NAMES = Array.from({ length: 10 }, (_, i) => `${String(i).padStart(2, "0")}${"😀".repeat(98)}`);
const SECTION = `${HEADER}\n${NAMES.join("\n")}`;
const hasLoneSurrogate = (text: string) => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text);
// Guías con las que el último mensaje del detalle sin recomendaciones, la línea en blanco y la sección suman `total`.
const guidesFor = (total: number) => {
  const empty = buildListingDetailMessages(fields({ guidesInfo: "g" }), labels)[0]!.length - 1;
  return "g".repeat(total - empty - 2 - SECTION.length);
};

describe("criterio 6: la sección en los mensajes del detalle", () => {
  it("va al final, separada por una línea en blanco, con un nombre por línea y en su orden", () => {
    const [base] = buildListingDetailMessages(fields(), labels);
    expect(buildListingDetailMessages(fields({ recommendations: ["Zeta", "Alfa <b>&\"1\"</b>"] }), labels)).toEqual([`${base}\n\n${HEADER}\nZeta\nAlfa <b>&"1"</b>`]);
  });

  it("sin recomendaciones los mensajes no cambian", () => {
    for (const guidesInfo of [null, "Guías ficticias.", "g".repeat(5000)]) {
      const base = buildListingDetailMessages(fields({ guidesInfo }), labels);
      expect(buildListingDetailMessages(fields({ guidesInfo, recommendations: [] }), labels)).toEqual(base);
      expect(base.join("")).not.toContain(HEADER);
    }
  });

  it("con total 4096 es un solo mensaje", () => {
    const guidesInfo = guidesFor(TELEGRAM_TEXT_LIMIT);
    const [base] = buildListingDetailMessages(fields({ guidesInfo }), labels);
    const messages = buildListingDetailMessages(fields({ guidesInfo, recommendations: NAMES }), labels);
    expect(messages).toEqual([`${base}\n\n${SECTION}`]);
    expect(messages[0]).toHaveLength(TELEGRAM_TEXT_LIMIT);
    expect(hasLoneSurrogate(messages[0]!)).toBe(false);
  });

  it("con total 4097 la sección va entera en un mensaje propio y el anterior no cambia", () => {
    const guidesInfo = guidesFor(TELEGRAM_TEXT_LIMIT + 1);
    const base = buildListingDetailMessages(fields({ guidesInfo }), labels);
    expect(base).toHaveLength(1);
    expect(buildListingDetailMessages(fields({ guidesInfo, recommendations: NAMES }), labels)).toEqual([...base, SECTION]);
  });

  it("con las guías repartidas en varios mensajes, los anteriores no cambian", () => {
    const guidesInfo = "😀".repeat(4000);
    const base = buildListingDetailMessages(fields({ guidesInfo }), labels);
    expect(base.length).toBeGreaterThan(2);
    const messages = buildListingDetailMessages(fields({ guidesInfo, recommendations: NAMES }), labels);
    expect(messages.slice(0, base.length - 1)).toEqual(base.slice(0, -1));
    expect(messages.join("")).toContain(SECTION);
    for (const message of messages) {
      expect(message.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT);
      expect(hasLoneSurrogate(message)).toBe(false);
    }
  });
});

const LIST_ORIGINS = ["1", "g1", "e1", "100000", "g100000", "e100000"];
const ALL_ORIGINS = () => [...LIST_ORIGINS.map((origin) => recommendationOrigin(START, origin)), routeOrigin(START, 1), routeOrigin(START, 100000)];

describe("criterios 16 y 17: origen de un lugar recomendado", () => {
  it("guarda la ficha de partida, la lista y la página", () => {
    for (const listOrigin of LIST_ORIGINS) {
      const origin = recommendationOrigin(START, listOrigin);
      expect(parseRecommendationOrigin(origin), origin).toEqual({ startId: START, listOrigin });
      expect(origin).not.toContain(":");
      expect(origin[0]).not.toMatch(/[gevw]/);
      expect(parseRouteOrigin(origin), origin).toBeNull();
    }
  });

  it("los callback_data empiezan por exp: y miden 64 bytes o menos con cada origen y página 100000", () => {
    for (const origin of ALL_ORIGINS()) {
      const detail = `exp:d:${pack(TARGET)}:${origin}`;
      const request = requestStartData(TARGET, origin);
      expect(request).toBe(`exp:r:${pack(TARGET)}:${origin}`);
      for (const data of [detail, request]) {
        expect(data.startsWith("exp:"), data).toBe(true);
        expect(bytes(data), data).toBeLessThanOrEqual(64);
      }
      expect(parseExploreCallback(detail), detail).not.toBeNull();
    }
  });

  it("rechaza cada defecto del origen y del callback_data", () => {
    const id = pack(START);
    const short = id.slice(0, -1);
    const altered = `${id.slice(0, -1)}B`;
    const bad = [
      "r", "rc", `rc${id}`, `r${id}1`, `rx${id}1`, `rv${id}1`, `x${id}1`, `zc${id}1`,
      `rc${short}1`, `rc${id.slice(1)}1`, `rc${altered}1`, `rg${short}1`, `re${short}1`,
      `rc${id}0`, `rc${id}01`, `rc${id}100001`, `rc${id}1000000`, `rc${id}a`, `rc${id}1a`, `rc${id}-1`, `rcg${id}1`,
    ];
    for (const origin of bad) {
      expect(parseRecommendationOrigin(origin), origin).toBeNull();
      expect(parseExploreCallback(`exp:d:${pack(TARGET)}:${origin}`), origin).toBeNull();
    }
    const good = recommendationOrigin(START, "g2");
    for (const data of [`exp:d:${pack(TARGET).slice(0, -1)}:${good}`, `exp:d:${pack(TARGET)}`, `exp:d:${pack(TARGET)}:${good}:1`, `exp:d::${good}`, `exp:b:${id}:${good}`]) {
      expect(parseExploreCallback(data), data).toBeNull();
    }
  });
});

describe("criterio 19: textos en es.ts", () => {
  it("T1 está letra por letra", () => {
    expect(es.listingDetail.recommendations).toBe(HEADER);
  });

  it("los archivos tocados no tienen frases, tildes ni ñ fuera de es.ts", () => {
    const files = ["src/bot/listing-detail.ts", "src/bot/explore.ts", "src/bot/callback-ids.ts", "src/bot/information-request.ts", "src/server/domain/listing-detail.ts"];
    for (const file of files) {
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
        expect(literal, `${file}: ${literal}`).not.toMatch(/\p{L}+\s+\p{L}+/u);
      }
    }
  });
});
