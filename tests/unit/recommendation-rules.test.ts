import { describe, expect, it } from "vitest";
import { placeLabel, RECOMMENDATION_ERRORS, recommendationProblem } from "@/lib/recommendation-rules";
import { parseDraftSave } from "@/server/domain/listings";

// F043: reglas y mensajes compartidos por el servidor y la Mini App (D-210, D-262, P10 y P12).
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const place = (n: number) => ({ id: id(n), name: `Lugar ${n}`, municipality: { id: id(900), name: "Municipio" } });

describe("textos aprobados", () => {
  it("coinciden letra por letra con la tabla «Textos nuevos»", () => {
    expect(RECOMMENDATION_ERRORS).toEqual({
      invalid: "Las recomendaciones no son válidas.",
      too_many: "Puedes recomendar hasta 10 lugares.",
      item: {
        invalid: "Ese lugar no es válido.",
        duplicate_item: "Ese lugar ya está en tus recomendaciones.",
        self_reference: "Una ficha no puede recomendarse a sí misma.",
        not_found: "Ese lugar no existe.",
        not_published: "Ese lugar no está publicado.",
      },
    });
    expect(placeLabel(place(1))).toBe("Lugar 1 · Municipio");
  });
});

describe("agregar un lugar en pantalla", () => {
  const ten = Array.from({ length: 10 }, (_, i) => place(i + 1));
  it("admite uno nuevo hasta llegar a 10", () => {
    expect(recommendationProblem(ten.slice(0, 9), id(10))).toBeNull();
  });
  it("rechaza el repetido, también con la lista llena", () => {
    expect(recommendationProblem([place(1)], id(1))).toBe(RECOMMENDATION_ERRORS.item.duplicate_item);
    expect(recommendationProblem(ten, id(3))).toBe(RECOMMENDATION_ERRORS.item.duplicate_item);
  });
  it("rechaza el undécimo", () => {
    expect(recommendationProblem(ten, id(11))).toBe(RECOMMENDATION_ERRORS.too_many);
  });
});

describe("forma de content.recommendedListingIds", () => {
  const parse = (extra: Record<string, unknown>) => parseDraftSave({ content: { name: "Ficha", municipalityId: id(900), ...extra }, confirmed: true });

  it("sin la clave no aparece en el contenido; con lista conserva el orden en minúsculas", () => {
    const without = parse({});
    expect(without.ok && "recommendedListingIds" in without.content).toBe(false);
    const upper = "ABCDEF00-0000-4000-8000-00000000000A";
    const result = parse({ recommendedListingIds: [upper, id(1)] });
    expect(result.ok && result.content.recommendedListingIds).toEqual([upper.toLowerCase(), id(1)]);
  });

  it.each([null, "texto", 5, true, {}])("%j no es una lista", (value) => {
    expect(parse({ recommendedListingIds: value })).toEqual({
      ok: false,
      errors: [{ field: "recommendedListingIds", code: "invalid", message: "Las recomendaciones no son válidas." }],
    });
  });

  it("con 11 elementos solo informa el máximo", () => {
    expect(parse({ recommendedListingIds: [...Array(10).fill(id(1)), "x"] })).toEqual({
      ok: false,
      errors: [{ field: "recommendedListingIds", code: "too_many", message: "Puedes recomendar hasta 10 lugares." }],
    });
  });
});
