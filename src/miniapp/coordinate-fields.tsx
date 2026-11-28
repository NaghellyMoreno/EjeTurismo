import { COORDINATE_AXES, type CoordinateAxis, type Coordinates, formatCoordinate } from "@/lib/coordinate-rules";
import type { components } from "@/shared/api/schema";
import { coordinateTexts as t } from "./texts";

export type CoordinateInputs = Record<CoordinateAxis, string>;
export type CoordinateErrors = Partial<Record<CoordinateAxis, string>>;

// Lo que muestran los campos para las coordenadas guardadas (vacíos si no hay).
export const coordinateInputs = (point?: Coordinates | null): CoordinateInputs =>
  point ? { latitude: formatCoordinate(point.latitude), longitude: formatCoordinate(point.longitude) } : { latitude: "", longitude: "" };

// Errores `errors[]` de un 422 sobre las coordenadas, cada uno en su campo; el del objeto entero va en la latitud.
export function coordinateServerErrors(errors: components["schemas"]["FieldError"][]): CoordinateErrors {
  const out: CoordinateErrors = {};
  for (const { field, message } of errors) {
    const axis = field === "coordinates" ? "latitude" : COORDINATE_AXES.find((item) => field === `coordinates.${item}`);
    if (axis) out[axis] ??= message;
  }
  return out;
}

// F046: "Latitud (opcional)" y "Longitud (opcional)" con su ayuda (M05, M09 y coordenadas de un atractivo). Son campos de
// texto sin `inputmode`, para que el teclado permita el signo menos.
export function CoordinateFields({
  prefix,
  values,
  errors,
  onChange,
}: {
  prefix: string;
  values: CoordinateInputs;
  errors: CoordinateErrors;
  onChange: (axis: CoordinateAxis, value: string) => void;
}) {
  const hintId = `${prefix}-coordinates-hint`;
  return (
    <>
      {COORDINATE_AXES.map((axis) => {
        const id = `${prefix}-field-${axis}`;
        const message = errors[axis];
        return (
          <div className="field" key={axis}>
            <label htmlFor={id}>{t.labels[axis]}</label>
            <input
              id={id}
              type="text"
              autoComplete="off"
              data-testid={`${prefix}-${axis}`}
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? `${id}-error ${hintId}` : hintId}
              value={values[axis]}
              onChange={(event) => onChange(axis, event.target.value)}
            />
            {message && (
              <p id={`${id}-error`} data-testid={`${prefix}-error-${axis}`} role="alert">
                {message}
              </p>
            )}
          </div>
        );
      })}
      <p id={hintId}>{t.hint}</p>
    </>
  );
}
