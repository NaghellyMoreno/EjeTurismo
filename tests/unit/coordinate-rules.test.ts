import { describe, expect, it } from "vitest";
import { checkCoordinateInputs, formatCoordinate, formatCoordinates } from "@/lib/coordinate-rules";

// F046, criterios 6, 9 y 12: reglas de lo escrito en pantalla (P2) y formato sin notación exponencial (P5).
const LAT_RANGE = "La latitud debe ser un número entre -90 y 90.";
const LON_RANGE = "La longitud debe ser un número entre -180 y 180.";
const LAT_MISSING = "Falta la latitud. Llena las dos coordenadas o deja ambas vacías.";
const LON_MISSING = "Falta la longitud. Llena las dos coordenadas o deja ambas vacías.";
const check = (latitude: string, longitude: string) => checkCoordinateInputs({ latitude, longitude });

describe("criterio 6: textos aceptados", () => {
  it.each([
    ["5.0689", "-75.5174", 5.0689, -75.5174],
    ["5,0689", "-75,5174", 5.0689, -75.5174],
    ["  5.0689  ", "\t-75.5174 ", 5.0689, -75.5174],
    ["0", "0", 0, 0],
    ["5", "-90", 5, -90],
    ["-90", "-180", -90, -180],
    ["90", "180", 90, 180],
    ["40.4168", "-3.7038", 40.4168, -3.7038],
    ["0.0000001", "-0.0000001", 0.0000001, -0.0000001],
  ])("acepta «%s» y «%s»", (latitude, longitude, lat, lon) => {
    expect(check(latitude, longitude)).toEqual({ ok: true, coordinates: { latitude: lat, longitude: lon } });
  });

  it.each([
    ["", ""],
    ["   ", ""],
    ["\t", "  "],
  ])("dos campos vacíos o con espacios equivalen a null («%s», «%s»)", (latitude, longitude) => {
    expect(check(latitude, longitude)).toEqual({ ok: true, coordinates: null });
  });
});

describe("criterio 6: textos rechazados", () => {
  const REJECTED = ["abc", "5°", "+5", "5.", ".5", "1e2", "1.000,5", "Infinity", "NaN", "5.0689, -75.5174", "- 5", "5,06,89", "٥", "9".repeat(400)];

  it.each(REJECTED)("«%s» no es una latitud", (value) => {
    expect(check(value, "-75.5174")).toEqual({ ok: false, errors: { latitude: LAT_RANGE } });
  });

  it.each(REJECTED)("«%s» no es una longitud", (value) => {
    expect(check("5.0689", value)).toEqual({ ok: false, errors: { longitude: LON_RANGE } });
  });

  it.each(["91", "-91", "90.000001", "-90.000001"])("latitud fuera de rango «%s»", (value) => {
    expect(check(value, "0")).toEqual({ ok: false, errors: { latitude: LAT_RANGE } });
  });

  it.each(["181", "-181", "180.000001", "-180.000001"])("longitud fuera de rango «%s»", (value) => {
    expect(check("0", value)).toEqual({ ok: false, errors: { longitude: LON_RANGE } });
  });

  it("una coordenada vacía y la otra llena: el error va en el campo vacío", () => {
    expect(check("5.0689", "")).toEqual({ ok: false, errors: { longitude: LON_MISSING } });
    expect(check("  ", "-75.5174")).toEqual({ ok: false, errors: { latitude: LAT_MISSING } });
  });

  it("un campo inválido y el otro vacío: los dos errores", () => {
    expect(check("abc", "")).toEqual({ ok: false, errors: { latitude: LAT_RANGE, longitude: LON_MISSING } });
    expect(check("", "-181")).toEqual({ ok: false, errors: { latitude: LAT_MISSING, longitude: LON_RANGE } });
  });

  it("los dos inválidos: los dos errores", () => {
    expect(check("91", "181")).toEqual({ ok: false, errors: { latitude: LAT_RANGE, longitude: LON_RANGE } });
  });
});

describe("criterios 9 y 12: formato sin redondeo ni notación exponencial", () => {
  it.each([
    [5.0689, "5.0689"],
    [-75.5174, "-75.5174"],
    [0, "0"],
    [90, "90"],
    [-180, "-180"],
    [0.0000001, "0.0000001"],
    [-0.0000001, "-0.0000001"],
    [1.5e-10, "0.00000000015"],
    [12.345678901234, "12.345678901234"],
  ])("%s se muestra como «%s»", (value, text) => {
    expect(formatCoordinate(value)).toBe(text);
    expect(Number(formatCoordinate(value))).toBe(value);
  });

  it("el valor mínimo de doble precisión no usa exponente y se puede volver a escribir", () => {
    const text = formatCoordinate(Number.MIN_VALUE);
    expect(text).not.toMatch(/e/i);
    expect(check(text, text)).toEqual({ ok: true, coordinates: { latitude: Number.MIN_VALUE, longitude: Number.MIN_VALUE } });
  });

  it("el par es «latitud, longitud»", () => {
    expect(formatCoordinates({ latitude: 40.4168, longitude: -3.7038 })).toBe("40.4168, -3.7038");
  });
});
