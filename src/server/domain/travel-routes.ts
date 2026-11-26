import { z } from "zod";
import { checkTravelRouteText, TRAVEL_ROUTE_ERRORS, TRAVEL_ROUTE_LIMITS } from "@/lib/travel-route-rules";
import type { FieldError } from "@/server/errors";
import { listingErrorMessage } from "./listings";

export interface TravelRouteContent {
  name: string;
  description: string;
  municipalityId: string | null;
  stopListingIds: string[]; // en minúsculas y sin repetir
}

const KEYS = ["name", "description", "municipalityId", "stopListingIds", "confirmed"];
const isUuid = (value: unknown): value is string => z.uuid().safeParse(value).success;

export const stopError = (index: number, code: keyof typeof TRAVEL_ROUTE_ERRORS.stop): FieldError => ({
  field: `stopListingIds[${index}]`,
  code,
  message: TRAVEL_ROUTE_ERRORS.stop[code],
});

const stopsError = (code: keyof typeof TRAVEL_ROUTE_ERRORS.stops): FieldError => ({
  field: "stopListingIds",
  code,
  message: TRAVEL_ROUTE_ERRORS.stops[code],
});

// Los mensajes del cuerpo, del campo desconocido y de la confirmación son los mismos de las fichas.
const generic = (field: string, code: string): FieldError => ({ field, code, message: listingErrorMessage(field, code) });

// Forma del cuerpo de `createTravelRoute` y `updateTravelRoute`; reúne todos los errores. La existencia del municipio y de las
// paradas la comprueba el servicio contra la base.
export function parseTravelRouteInput(raw: unknown): { ok: true; content: TravelRouteContent } | { ok: false; errors: FieldError[] } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, errors: [generic("body", "invalid_json")] };
  const body = raw as Record<string, unknown>;
  const errors: FieldError[] = Object.keys(body).filter((key) => !KEYS.includes(key)).map((key) => generic(key, "unknown_field"));

  const text = { name: "", description: "" };
  for (const field of ["name", "description"] as const) {
    const checked = checkTravelRouteText(field, body[field]);
    if ("code" in checked) errors.push({ field, code: checked.code, message: TRAVEL_ROUTE_ERRORS[field][checked.code] });
    else text[field] = checked.text;
  }

  const municipality = body.municipalityId ?? null;
  if (municipality !== null && !isUuid(municipality)) {
    errors.push({ field: "municipalityId", code: "invalid", message: TRAVEL_ROUTE_ERRORS.municipalityId.invalid });
  }

  const stops = body.stopListingIds;
  const stopListingIds: string[] = [];
  if (stops === undefined || stops === null) errors.push(stopsError("required"));
  else if (!Array.isArray(stops)) errors.push(stopsError("invalid"));
  else if (stops.length < TRAVEL_ROUTE_LIMITS.minStops) errors.push(stopsError("too_few"));
  else if (stops.length > TRAVEL_ROUTE_LIMITS.maxStops) errors.push(stopsError("too_many"));
  else {
    stops.forEach((value: unknown, index) => {
      if (!isUuid(value)) return void errors.push(stopError(index, "invalid"));
      const id = value.toLowerCase();
      // El error es de cada repetición, no de la primera aparición (D-249, P3).
      if (stopListingIds.includes(id)) errors.push(stopError(index, "duplicate_item"));
      stopListingIds.push(id);
    });
  }

  if (body.confirmed !== true) errors.push(generic("confirmed", "confirmation_required"));
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, content: { ...text, municipalityId: municipality as string | null, stopListingIds } };
}
