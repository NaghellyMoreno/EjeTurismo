// Reglas de los datos de una ruta viajera (F040; D-222, D-239, D-249, D-251) que comparten el servidor y la Mini App M16,
// para que los dos midan igual y digan lo mismo. El servidor vuelve a validar siempre (invariante 1).
export const TRAVEL_ROUTE_LIMITS = { name: 100, description: 1500, minStops: 2, maxStops: 10 } as const;

export const TRAVEL_ROUTE_ERRORS = {
  name: {
    required: "El nombre es obligatorio.",
    too_long: "El nombre admite hasta 100 caracteres.",
    invalid_format: "El nombre tiene caracteres no permitidos.",
  },
  description: {
    required: "La descripción es obligatoria.",
    too_long: "La descripción admite hasta 1500 caracteres.",
    invalid_format: "La descripción tiene caracteres no permitidos.",
  },
  municipalityId: {
    invalid: "El municipio elegido no es válido.",
    not_found: "El municipio elegido ya no existe. Actualiza la pantalla.",
  },
  stops: {
    required: "Elige al menos 2 paradas.",
    too_few: "Elige al menos 2 paradas.",
    too_many: "Una ruta admite como máximo 10 paradas.",
    invalid: "El valor indicado no es válido.",
  },
  stop: {
    invalid: "Esa ficha no es válida.",
    not_found: "Esa ficha no existe.",
    not_published: "Esa ficha no está publicada.",
    duplicate_item: "Esa ficha ya está en la ruta.",
  },
  duplicateName: "Ya existe una ruta viajera con ese nombre.",
  notFound: "La ruta ya no existe.",
} as const;

export type TravelRouteTextField = "name" | "description";

// El nombre no admite caracteres de control; la descripción solo saltos de línea y tabulaciones (el retorno de carro no, D-251).
const FORBIDDEN_CHARACTERS: Record<TravelRouteTextField, RegExp> = { name: /\p{Cc}/u, description: /(?![\n\t])\p{Cc}/u };

// Recorta los extremos y devuelve el texto que se guarda o el código del error. El límite cuenta puntos de código.
export function checkTravelRouteText(
  field: TravelRouteTextField,
  raw: unknown,
): { text: string } | { code: keyof (typeof TRAVEL_ROUTE_ERRORS)["name"] } {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return { code: "required" };
  if (FORBIDDEN_CHARACTERS[field].test(text)) return { code: "invalid_format" };
  if ([...text].length > TRAVEL_ROUTE_LIMITS[field]) return { code: "too_long" };
  return { text };
}
