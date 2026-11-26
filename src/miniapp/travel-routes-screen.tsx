"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { checkTravelRouteText, TRAVEL_ROUTE_ERRORS, TRAVEL_ROUTE_LIMITS } from "@/lib/travel-route-rules";
import { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { useBackHandler } from "./shell";
import { miniappTexts, travelRouteTexts as t } from "./texts";

type Municipality = components["schemas"]["Municipality"];
type RouteSummary = components["schemas"]["TravelRouteSummary"];
type FieldError = components["schemas"]["FieldError"];
type Api = ReturnType<typeof createApiClient>;
type Place = Pick<components["schemas"]["PlaceRef"], "id" | "name" | "municipality">;

interface Draft {
  id: string | null; // nulo al crear
  name: string;
  description: string;
  municipalityId: string; // "" es "Sin municipio"
  stops: Place[];
}
interface Errors {
  name?: string;
  description?: string;
  municipalityId?: string;
  stops?: string; // sección "Paradas" y selector
  byStop: Record<number, string>; // por índice de la parada enviada
}

const emptyDraft: Draft = { id: null, name: "", description: "", municipalityId: "", stops: [] };
const noErrors: Errors = { byStop: {} };
const placeLabel = (place: Place) => `${place.name} · ${place.municipality.name}`;
const PAGE_SIZE = 50;

type Access = "loading" | "ready" | "session-error" | "forbidden" | "load-error";
type Step = "list" | "form" | "confirm";
type Notice = { kind: "message" | "error"; text: string } | null;

interface TelegramWebApp {
  initData?: string;
  ready?: () => void;
}

class RequestFailure {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {}
}
const codeOf = (error: unknown): string | undefined => (error as { code?: string } | undefined)?.code;

// Las rutas y las fichas publicadas llegan por páginas; la pantalla las pide todas (D-249, P1 y P8).
async function allPages<T>(get: (page: number) => Promise<{ data?: { items: T[]; total: number }; error?: unknown; response: Response }>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const { data, error, response } = await get(page);
    if (!data) throw new RequestFailure(response.status, codeOf(error));
    items.push(...data.items);
    if (data.items.length === 0 || items.length >= data.total) return items;
  }
}

const loadRoutes = (api: Api) =>
  allPages<RouteSummary>((page) => api.GET("/api/v1/travel-routes", { params: { query: { page, pageSize: PAGE_SIZE } } }));
const loadPlaces = (api: Api) =>
  allPages<Place>((page) => api.GET("/api/v1/public/listings", { params: { query: { page, pageSize: PAGE_SIZE } } }));
async function loadMunicipalities(api: Api): Promise<Municipality[]> {
  const { data, error, response } = await api.GET("/api/v1/municipalities");
  if (!data) throw new RequestFailure(response.status, codeOf(error));
  return data;
}

// Errores `errors[]` de un 422, cada uno junto a su campo o a su parada.
function fromServer(errors: FieldError[]): Errors {
  const out: Errors = { byStop: {} };
  for (const { field, message } of errors) {
    const stop = /^stopListingIds\[(\d+)\]$/.exec(field);
    if (stop) out.byStop[Number(stop[1])] ??= message;
    else if (field === "stopListingIds") out.stops ??= message;
    else if (field === "name" || field === "description" || field === "municipalityId") out[field] ??= message;
  }
  return out;
}

// M16 (F040): el administrador lista, crea y edita rutas viajeras; no hay opción de eliminarlas (D-226). La Mini App oculta
// la pantalla a quien no es administrador, pero el backend decide en cada operación (invariante 1). Guardar pide
// confirmación antes de llamar a la API (invariante 8) y "Cancelar" no envía nada.
export function TravelRoutesScreen() {
  const [access, setAccess] = useState<Access>("loading");
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [staleRoutes, setStaleRoutes] = useState(false); // falló la recarga tras guardar
  const [municipalities, setMunicipalities] = useState<Municipality[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [step, setStep] = useState<Step>("list");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [picked, setPicked] = useState("");
  const [errors, setErrors] = useState<Errors>(noErrors);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const apiRef = useRef<Api | null>(null);
  const router = useRouter();

  // 401: sesión vencida; 403: sin permiso, o M01 si falta aceptar el aviso vigente (D-248). Devuelve si ya se atendió.
  const denied = useCallback(
    (status: number, code?: string): boolean => {
      if (status === 401) setAccess("session-error");
      else if (status === 403 && code === "consent_required") router.replace("/");
      else if (status === 403) setAccess("forbidden");
      else return false;
      return true;
    },
    [router],
  );

  useEffect(() => {
    const webApp = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
    webApp?.ready?.();
    const initData = webApp?.initData ?? "";
    let cancelled = false;
    (async () => {
      // Sin initData no hay sesión que verificar: M12 sin llamar al servidor.
      if (!initData) return setAccess("session-error");
      const api = createApiClient(initData);
      apiRef.current = api;
      const me = await api.GET("/api/v1/me");
      if (cancelled) return;
      if (!me.data) return setAccess(me.response.status === 401 ? "session-error" : "load-error");
      // Sin el aviso vigente aceptado, el inicio muestra M01 (F039, D-248).
      if (me.data.consent.required) return router.replace("/");
      // Sin el rol no se piden rutas ni fichas.
      if (!me.data.roles.includes("admin")) return setAccess("forbidden");
      const [loadedRoutes, loadedMunicipalities, loadedPlaces] = await Promise.all([loadRoutes(api), loadMunicipalities(api), loadPlaces(api)]);
      if (cancelled) return;
      setRoutes(loadedRoutes);
      setMunicipalities(loadedMunicipalities);
      setPlaces(loadedPlaces);
      setAccess("ready");
    })().catch((failure: unknown) => {
      if (cancelled) return;
      if (!(failure instanceof RequestFailure && denied(failure.status, failure.code))) setAccess("load-error");
    });
    return () => {
      cancelled = true;
    };
  }, [router, denied]);

  // Una sola petición a la vez: un segundo clic no envía nada.
  async function exclusive(action: (api: Api) => Promise<void>) {
    const api = apiRef.current;
    if (!api || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action(api);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const show = (next: Draft) => {
    setDraft(next);
    setPicked("");
    setErrors(noErrors);
    setNotice(null);
    setStep("form");
    window.scrollTo?.({ top: 0 });
  };

  const backToList = () => {
    setNotice(null);
    setStep("list");
  };

  const openRoute = (id: string) =>
    exclusive(async (api) => {
      setNotice(null);
      try {
        const { data, error, response } = await api.GET("/api/v1/travel-routes/{travelRouteId}", { params: { path: { travelRouteId: id } } });
        if (data) {
          return show({
            id: data.id,
            name: data.name,
            description: data.description,
            municipalityId: data.municipality?.id ?? "",
            stops: data.stops.map((stop) => stop.place),
          });
        }
        if (denied(response.status, codeOf(error))) return;
        setNotice({ kind: "error", text: response.status === 404 ? TRAVEL_ROUTE_ERRORS.notFound : t.loadError });
      } catch {
        setNotice({ kind: "error", text: t.loadError });
      }
    });

  const edit = (patch: Partial<Pick<Draft, "name" | "description" | "municipalityId">>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) }));
  };

  // Al cambiar las paradas, los errores por parada dejan de corresponder a su posición.
  const setStops = (stops: Place[]) => {
    setDraft((current) => ({ ...current, stops }));
    setErrors((current) => ({ ...current, stops: undefined, byStop: {} }));
  };
  const move = (index: number, offset: -1 | 1) => {
    const stops = [...draft.stops];
    [stops[index], stops[index + offset]] = [stops[index + offset]!, stops[index]!];
    setStops(stops);
  };
  const addStop = () => {
    const place = places.find((item) => item.id === picked);
    const problem = !place
      ? t.choosePlace
      : draft.stops.some((stop) => stop.id === place.id)
        ? TRAVEL_ROUTE_ERRORS.stop.duplicate_item
        : draft.stops.length >= TRAVEL_ROUTE_LIMITS.maxStops
          ? TRAVEL_ROUTE_ERRORS.stops.too_many
          : null;
    if (problem || !place) return setErrors((current) => ({ ...current, stops: problem ?? undefined }));
    setStops([...draft.stops, place]);
    setPicked("");
  };

  // Las mismas reglas del servidor, antes de pedir la confirmación; el servidor vuelve a validar.
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = { byStop: {} };
    for (const field of ["name", "description"] as const) {
      const checked = checkTravelRouteText(field, draft[field]);
      if ("code" in checked) next[field] = TRAVEL_ROUTE_ERRORS[field][checked.code];
    }
    if (draft.stops.length < TRAVEL_ROUTE_LIMITS.minStops) next.stops = TRAVEL_ROUTE_ERRORS.stops.too_few;
    else if (draft.stops.length > TRAVEL_ROUTE_LIMITS.maxStops) next.stops = TRAVEL_ROUTE_ERRORS.stops.too_many;
    setErrors(next);
    setNotice(null);
    if (!next.name && !next.description && !next.stops) setStep("confirm");
  };

  const confirm = () =>
    exclusive(async (api) => {
      const creating = draft.id === null;
      const body = {
        name: draft.name,
        description: draft.description,
        municipalityId: draft.municipalityId || null,
        stopListingIds: draft.stops.map((stop) => stop.id),
        confirmed: true as const,
      };
      const failed = (text: string) => {
        setStep("form");
        setNotice({ kind: "error", text });
      };
      try {
        const { data, error, response } = creating
          ? await api.POST("/api/v1/travel-routes", { body })
          : await api.PUT("/api/v1/travel-routes/{travelRouteId}", { params: { path: { travelRouteId: draft.id! } }, body });
        if (data) {
          try {
            setRoutes(await loadRoutes(api));
            setStaleRoutes(false);
          } catch (failure) {
            // La ruta ya se guardó: se avisa que la lista no se pudo cargar y se conserva la anterior sin inventar datos.
            if (failure instanceof RequestFailure && denied(failure.status, failure.code)) return;
            setStaleRoutes(true);
          }
          setNotice({ kind: "message", text: creating ? t.created : t.updated });
          return setStep("list");
        }
        if (denied(response.status, codeOf(error))) return;
        // El formulario conserva lo escrito para corregirlo.
        if (response.status === 409) {
          setErrors({ name: TRAVEL_ROUTE_ERRORS.duplicateName, byStop: {} });
          return setStep("form");
        }
        if (response.status === 422) {
          setErrors(fromServer((error as { errors?: FieldError[] } | undefined)?.errors ?? []));
          return failed(t.invalid);
        }
        failed(response.status === 404 ? TRAVEL_ROUTE_ERRORS.notFound : t.saveError);
      } catch {
        failed(t.saveError);
      }
    });

  // El gesto de volver retrocede un paso sin guardar (D-206).
  useBackHandler(access === "ready" && step !== "list", () => {
    if (busyRef.current) return true;
    if (step === "confirm") setStep("form");
    else backToList();
    return true;
  });

  // Atributos que enlazan un campo (o una parada) con su mensaje de error.
  const invalid = (id: string, message?: string) => (message ? { "aria-invalid": true as const, "aria-describedby": `${id}-error` } : {});
  const errorText = (id: string, message: string | undefined, testId: string) =>
    message && (
      <p id={`${id}-error`} data-testid={testId} role="alert">
        {message}
      </p>
    );

  const confirmText = (draft.id === null ? t.confirmCreate : t.confirmEdit)(draft.name.trim());

  return (
    <main className="screen travel-routes" data-testid="travel-routes-screen">
      <h1>{t.title}</h1>
      <div aria-live="polite">
        {access === "loading" && <p>{miniappTexts.loading}</p>}
        {access === "session-error" && <p data-testid="session-error">{miniappTexts.sessionExpired}</p>}
        {access === "forbidden" && <p data-testid="travel-route-forbidden">{t.forbidden}</p>}
        {access === "load-error" && <p data-testid="travel-route-load-error" role="alert">{t.loadError}</p>}

        {access === "ready" && (
          <section>
            {notice?.kind === "message" && <p data-testid="travel-route-message" role="status">{notice.text}</p>}

            {step === "list" && (
              <>
                {notice?.kind === "error" && <p data-testid="travel-route-error" role="alert">{notice.text}</p>}
                <button type="button" className="primary" data-testid="travel-route-new" disabled={busy} onClick={() => show(emptyDraft)}>
                  {t.newButton}
                </button>
                {staleRoutes && <p data-testid="travel-route-load-error" role="alert">{t.loadError}</p>}
                {!staleRoutes && routes.length === 0 && <p>{t.empty}</p>}
                <ul data-testid="travel-route-list">
                  {routes.map((route) => (
                    <li key={route.id} data-testid="travel-route-item">
                      <button type="button" disabled={busy} onClick={() => openRoute(route.id)}>
                        <span className="item-name" data-testid="travel-route-item-name">{route.name}</span>
                        <span className="item-meta" data-testid="travel-route-summary">{t.summary(route.municipality?.name, route.stopCount)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {step === "form" && (
              <form data-testid="travel-route-form" onSubmit={onSubmit} noValidate>
                <h2>{draft.id === null ? t.newButton : t.editTitle}</h2>
                <div className="field">
                  <label htmlFor="travel-route-name">{t.nameLabel}</label>
                  <input id="travel-route-name" {...invalid("travel-route-name", errors.name)} value={draft.name} onChange={(e) => edit({ name: e.target.value })} />
                  {errorText("travel-route-name", errors.name, "travel-route-error-name")}
                </div>
                <div className="field">
                  <label htmlFor="travel-route-description">{t.descriptionLabel}</label>
                  <textarea
                    id="travel-route-description"
                    rows={5}
                    {...invalid("travel-route-description", errors.description)}
                    value={draft.description}
                    onChange={(e) => edit({ description: e.target.value })}
                  />
                  {errorText("travel-route-description", errors.description, "travel-route-error-description")}
                </div>
                <div className="field">
                  <label htmlFor="travel-route-municipality">{t.municipalityLabel}</label>
                  <select
                    id="travel-route-municipality"
                    {...invalid("travel-route-municipality", errors.municipalityId)}
                    value={draft.municipalityId}
                    onChange={(e) => edit({ municipalityId: e.target.value })}
                  >
                    <option value="">{t.noMunicipality}</option>
                    {municipalities.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                  {errorText("travel-route-municipality", errors.municipalityId, "travel-route-error-municipality")}
                </div>

                <div className="field" role="group" aria-labelledby="travel-route-stops-title">
                  <h3 id="travel-route-stops-title">{t.stopsLabel}</h3>
                  {draft.stops.length === 0 && <p>{t.noStops}</p>}
                  <ol data-testid="travel-route-stops">
                    {draft.stops.map((stop, index) => {
                      const id = `travel-route-stop-${index}`;
                      return (
                        <li key={stop.id} data-testid="travel-route-stop" {...invalid(id, errors.byStop[index])}>
                          <span data-testid="travel-route-stop-name">{`${index + 1}. ${placeLabel(stop)}`}</span>
                          <div className="buttonrow">
                            <button type="button" aria-label={t.upLabel(stop.name)} disabled={index === 0} onClick={() => move(index, -1)}>{t.up}</button>
                            <button type="button" aria-label={t.downLabel(stop.name)} disabled={index === draft.stops.length - 1} onClick={() => move(index, 1)}>{t.down}</button>
                            <button type="button" aria-label={t.removeLabel(stop.name)} onClick={() => setStops(draft.stops.filter((_, i) => i !== index))}>{t.remove}</button>
                          </div>
                          {errorText(id, errors.byStop[index], `travel-route-error-stop-${index}`)}
                        </li>
                      );
                    })}
                  </ol>
                  <label htmlFor="travel-route-place">{t.placeLabel}</label>
                  <select id="travel-route-place" {...invalid("travel-route-place", errors.stops)} value={picked} onChange={(e) => setPicked(e.target.value)}>
                    <option value="">{t.selectPlaceholder}</option>
                    {places.map((place) => (
                      <option key={place.id} value={place.id}>{placeLabel(place)}</option>
                    ))}
                  </select>
                  {errorText("travel-route-place", errors.stops, "travel-route-error-stops")}
                  <button type="button" className="block" onClick={addStop}>{t.addStop}</button>
                </div>

                {notice?.kind === "error" && <p data-testid="travel-route-error" role="alert">{notice.text}</p>}
                <div className="actions">
                  <button type="submit" className="primary">{t.save}</button>
                  <button type="button" className="secondary" onClick={backToList}>{t.cancel}</button>
                </div>
              </form>
            )}

            {step === "confirm" && (
              <div role="alertdialog" aria-labelledby="travel-route-confirm-text">
                <p id="travel-route-confirm-text">{confirmText}</p>
                <ol>
                  {draft.stops.map((stop, index) => (
                    <li key={stop.id}>{`${index + 1}. ${placeLabel(stop)}`}</li>
                  ))}
                </ol>
                <div className="actions">
                  <button type="button" className="primary" disabled={busy} onClick={confirm}>{t.confirm}</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => setStep("form")}>{t.cancel}</button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
