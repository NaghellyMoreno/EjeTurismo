// F043 (D-210, D-237, D-262): reglas y mensajes de las recomendaciones que comparten el servidor, la Mini App y el bot.
// El servidor y la base vuelven a validar siempre (invariante 1).
export const RECOMMENDATION_LIMIT = 10;

export const RECOMMENDATION_ERRORS = {
  invalid: "Las recomendaciones no son válidas.",
  too_many: "Puedes recomendar hasta 10 lugares.",
  item: {
    invalid: "Ese lugar no es válido.",
    duplicate_item: "Ese lugar ya está en tus recomendaciones.",
    self_reference: "Una ficha no puede recomendarse a sí misma.",
    not_found: "Ese lugar no existe.",
    not_published: "Ese lugar no está publicado.",
  },
} as const;

// Error `errors[]` de un elemento; `index` cuenta desde 0.
export const recommendationError = (index: number, code: keyof typeof RECOMMENDATION_ERRORS.item) => ({
  field: `recommendedListingIds[${index}]`,
  code,
  message: RECOMMENDATION_ERRORS.item[code],
});

export const placeLabel = (place: { name: string; municipality: { name: string } }): string => `${place.name} · ${place.municipality.name}`;

// Por qué no se puede agregar `id` a la lista elegida; nulo si se puede.
export function recommendationProblem(chosen: readonly { id: string }[], id: string): string | null {
  if (chosen.some((place) => place.id === id)) return RECOMMENDATION_ERRORS.item.duplicate_item;
  return chosen.length >= RECOMMENDATION_LIMIT ? RECOMMENDATION_ERRORS.too_many : null;
}
