// F046 (D-227, D-257): reglas y mensajes de las coordenadas que comparten la Mini App y el servidor.
export interface Coordinates {
  latitude: number;
  longitude: number;
}
export type CoordinateAxis = keyof Coordinates;

export const COORDINATE_AXES: readonly CoordinateAxis[] = ["latitude", "longitude"];
// Grados decimales, sin límite de territorio.
const COORDINATE_LIMITS: Record<CoordinateAxis, number> = { latitude: 90, longitude: 180 };

export const COORDINATE_ERRORS = {
  invalid: "Las coordenadas no son válidas.",
  required: "Faltan las coordenadas.",
  latitude: {
    required: "Falta la latitud. Llena las dos coordenadas o deja ambas vacías.",
    range: "La latitud debe ser un número entre -90 y 90.",
  },
  longitude: {
    required: "Falta la longitud. Llena las dos coordenadas o deja ambas vacías.",
    range: "La longitud debe ser un número entre -180 y 180.",
  },
} as const;

// `NaN` e infinitos quedan fuera de rango.
export const isCoordinateInRange = (axis: CoordinateAxis, value: number): boolean => Math.abs(value) <= COORDINATE_LIMITS[axis];

// P2: signo menos, dígitos y un solo punto o coma decimal con dígitos a ambos lados.
const TYPED = /^-?\d+(?:[.,]\d+)?$/;

export type CoordinateCheck =
  | { ok: true; coordinates: Coordinates | null }
  | { ok: false; errors: Partial<Record<CoordinateAxis, string>> };

// Lo escrito en pantalla: se recortan los extremos, la coma pasa a punto y dos campos vacíos equivalen a `null`.
export function checkCoordinateInputs(input: Record<CoordinateAxis, string>): CoordinateCheck {
  const text = { latitude: input.latitude.trim(), longitude: input.longitude.trim() };
  if (text.latitude === "" && text.longitude === "") return { ok: true, coordinates: null };
  const errors: Partial<Record<CoordinateAxis, string>> = {};
  const coordinates: Coordinates = { latitude: 0, longitude: 0 };
  for (const axis of COORDINATE_AXES) {
    const value = text[axis] === "" || !TYPED.test(text[axis]) ? NaN : Number(text[axis].replace(",", "."));
    if (text[axis] === "") errors[axis] = COORDINATE_ERRORS[axis].required;
    else if (!isCoordinateInRange(axis, value)) errors[axis] = COORDINATE_ERRORS[axis].range;
    else coordinates[axis] = value;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, coordinates };
}

// P5: el número tal cual, sin redondeo ni notación exponencial. Con valores de hasta 180 solo hay exponentes negativos.
export function formatCoordinate(value: number): string {
  const text = String(value);
  const match = /^(-?)(\d)(?:\.(\d+))?e-(\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, first, rest = "", exponent] = match;
  return `${sign}0.${"0".repeat(Number(exponent) - 1)}${first}${rest}`;
}

export const formatCoordinates = ({ latitude, longitude }: Coordinates): string => `${formatCoordinate(latitude)}, ${formatCoordinate(longitude)}`;
