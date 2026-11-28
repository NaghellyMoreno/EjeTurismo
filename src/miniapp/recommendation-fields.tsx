import { useState } from "react";
import { placeLabel, recommendationProblem } from "@/lib/recommendation-rules";
import type { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { allPages, PAGE_SIZE } from "./all-pages";
import { listingTexts, recommendationTexts as t, travelRouteTexts as order } from "./texts";

export type Place = Pick<components["schemas"]["PlaceRef"], "id" | "name" | "municipality">;

export interface RecommendationErrors {
  section?: string; // sección y selector
  byIndex: Record<number, string>; // por posición en la lista enviada, desde 0
}
export const noRecommendationErrors: RecommendationErrors = { byIndex: {} };

// Errores `errors[]` de un 422: cada uno junto a su lugar o, el de la lista entera, en la sección.
export function recommendationServerErrors(errors: components["schemas"]["FieldError"][]): RecommendationErrors {
  const out: RecommendationErrors = { byIndex: {} };
  for (const { field, message } of errors) {
    const item = /^recommendedListingIds\[(\d+)\]$/.exec(field);
    if (item) out.byIndex[Number(item[1])] ??= message;
    else if (field === "recommendedListingIds") out.section ??= message;
  }
  return out;
}

// Todas las fichas publicadas, en el orden del servidor (D-262, P3).
export const loadPlaces = (api: ReturnType<typeof createApiClient>) =>
  allPages<Place>((page) => api.GET("/api/v1/public/listings", { params: { query: { page, pageSize: PAGE_SIZE } } }));

// M05 (F043, D-240): lugares que recomienda la ficha, dentro del paso "Información". El servidor vuelve a validar todo.
export function RecommendationFields({
  places,
  ownId,
  chosen,
  errors,
  onChange,
  onErrors,
}: {
  places: Place[] | null; // nulo si la carga falló
  ownId?: string;
  chosen: Place[];
  errors: RecommendationErrors;
  onChange: (chosen: Place[]) => void;
  onErrors: (errors: RecommendationErrors) => void;
}) {
  const [picked, setPicked] = useState("");
  const options = places?.filter((place) => place.id !== ownId?.toLowerCase()) ?? [];
  const errorId = "listing-recommendations-error";
  const hintId = "listing-recommendations-hint";

  const add = () => {
    const place = options.find((item) => item.id === picked);
    const problem = place ? recommendationProblem(chosen, place.id) : t.choose;
    if (!place || problem) return onErrors({ ...errors, section: problem ?? undefined });
    onChange([...chosen, place]);
    setPicked("");
  };
  const move = (index: number, offset: -1 | 1) => {
    const next = [...chosen];
    [next[index], next[index + offset]] = [next[index + offset]!, next[index]!];
    onChange(next);
  };
  const sectionError = errors.section && (
    <p id={errorId} data-testid="listing-error-recommendations" role="alert">
      {errors.section}
    </p>
  );

  return (
    <div className="field" role="group" aria-labelledby="listing-recommendations-title" data-testid="recommendation-section">
      <h2 id="listing-recommendations-title">{t.title}</h2>
      <p id={hintId}>{t.hint}</p>
      {chosen.length === 0 && <p>{t.empty}</p>}
      {chosen.length > 0 && (
        <ol>
          {chosen.map((place, index) => {
            const label = placeLabel(place);
            const message = errors.byIndex[index];
            const id = `listing-recommendation-${index}-error`;
            const described = message ? { "aria-describedby": id } : {};
            return (
              <li key={place.id} data-testid="listing-recommendation" {...described} {...(message ? { "aria-invalid": true } : {})}>
                <span data-testid="listing-recommendation-name">{label}</span>
                <div className="buttonrow">
                  <button type="button" aria-label={order.upLabel(label)} {...described} disabled={index === 0} onClick={() => move(index, -1)}>{order.up}</button>
                  <button type="button" aria-label={order.downLabel(label)} {...described} disabled={index === chosen.length - 1} onClick={() => move(index, 1)}>{order.down}</button>
                  <button type="button" aria-label={order.removeLabel(label)} {...described} onClick={() => onChange(chosen.filter((_, i) => i !== index))}>{order.remove}</button>
                </div>
                {message && (
                  <p id={id} data-testid={`listing-error-recommendation-${index}`} role="alert">
                    {message}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {places === null && <p data-testid="listing-recommendations-load-error" role="alert">{t.loadError}</p>}
      {places !== null && options.length === 0 && <p>{t.noPlaces}</p>}
      {options.length > 0 ? (
        <>
          <label htmlFor="listing-recommendation-place">{t.placeLabel}</label>
          <select
            id="listing-recommendation-place"
            aria-invalid={errors.section ? true : undefined}
            aria-describedby={errors.section ? `${errorId} ${hintId}` : hintId}
            value={picked}
            onChange={(event) => setPicked(event.target.value)}
          >
            <option value="">{listingTexts.form.selectPlaceholder}</option>
            {options.map((place) => (
              <option key={place.id} value={place.id}>{placeLabel(place)}</option>
            ))}
          </select>
          {sectionError}
          <button type="button" className="block" onClick={add}>{t.add}</button>
        </>
      ) : (
        sectionError
      )}
    </div>
  );
}
