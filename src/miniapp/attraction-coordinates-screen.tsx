"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { checkCoordinateInputs, type CoordinateAxis, type Coordinates } from "@/lib/coordinate-rules";
import { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { CoordinateFields, coordinateInputs, type CoordinateErrors, coordinateServerErrors } from "./coordinate-fields";
import { useBackHandler } from "./shell";
import { attractionTexts, coordinateTexts, miniappTexts } from "./texts";

const t = coordinateTexts.screen;
type FieldError = components["schemas"]["FieldError"];
type Place = Pick<components["schemas"]["ListingContentView"], "name" | "municipality" | "mapsUrl">;
type Screen =
  | { kind: "loading" }
  | { kind: "session-error" }
  | { kind: "forbidden" }
  | { kind: "load-error" }
  | { kind: "ready"; place: Place };

interface TelegramWebApp {
  initData?: string;
  ready?: () => void;
}

const codeOf = (error: unknown): string | undefined => (error as { code?: string } | undefined)?.code;

// F046 (P1): hace de M08 de un atractivo para poner, cambiar o quitar sus coordenadas publicadas. Solo administrador: la
// ficha no se pide sin el rol y el backend vuelve a decidir en cada petición (invariante 1). Guardar o quitar pide
// confirmación antes de llamar a la API (invariante 8). Sin el aviso vigente lleva a M01, al cargar o al guardar (P9).
export function AttractionCoordinatesScreen({ id }: { id: string }) {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [values, setValues] = useState(coordinateInputs());
  const [errors, setErrors] = useState<CoordinateErrors>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Lo que se va a enviar; no nulo mientras la confirmación está abierta.
  const [pending, setPending] = useState<{ coordinates: Coordinates | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const clientRef = useRef<ReturnType<typeof createApiClient> | null>(null);
  const router = useRouter();

  useEffect(() => {
    const webApp = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
    webApp?.ready?.();
    const initData = webApp?.initData ?? "";
    let cancelled = false;
    (async () => {
      // Sin initData no hay sesión que verificar: M12 sin llamar al servidor.
      if (!initData) return setScreen({ kind: "session-error" });
      const client = createApiClient(initData);
      clientRef.current = client;
      const me = await client.GET("/api/v1/me");
      if (cancelled) return;
      if (!me.data) return setScreen({ kind: me.response.status === 401 ? "session-error" : "load-error" });
      if (me.data.consent.required) return router.replace("/");
      if (!me.data.roles.includes("admin")) return setScreen({ kind: "forbidden" });
      const { data, error, response } = await client.GET("/api/v1/managed-listings/{listingId}", { params: { path: { listingId: id } } });
      if (cancelled) return;
      if (response.status === 401) return setScreen({ kind: "session-error" });
      if (response.status === 403 && codeOf(error) === "consent_required") return router.replace("/");
      // El administrador puede leer fichas de prestador ya enviadas, pero aquí solo se cambian atractivos.
      if (response.status === 403 || (data && data.kind !== "attraction")) return setScreen({ kind: "forbidden" });
      if (!data?.published) return setScreen({ kind: "load-error" });
      setValues(coordinateInputs(data.published.content.coordinates));
      setScreen({ kind: "ready", place: data.published.content });
    })().catch(() => {
      if (!cancelled) setScreen({ kind: "load-error" });
    });
    return () => {
      cancelled = true;
    };
  }, [id, router]);

  const change = (axis: CoordinateAxis, value: string) => {
    setValues((current) => ({ ...current, [axis]: value }));
    setPending(null);
    setMessage(null);
  };

  // Las mismas reglas del servidor antes de pedir la confirmación; el servidor vuelve a validar.
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = checkCoordinateInputs(values);
    setMessage(null);
    setErrors(checked.ok ? {} : checked.errors);
    setAlert(checked.ok ? null : attractionTexts.invalid);
    if (checked.ok) setPending({ coordinates: checked.coordinates });
  };

  async function confirm() {
    const client = clientRef.current;
    if (!client || !pending || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const { data, error, response } = await client.PUT("/api/v1/managed-listings/{listingId}/coordinates", {
        params: { path: { listingId: id } },
        body: { coordinates: pending.coordinates, confirmed: true },
      });
      if (data) {
        setValues(coordinateInputs(data.published?.content.coordinates));
        return setMessage(pending.coordinates ? t.saved : t.removed);
      }
      if (response.status === 401) return setScreen({ kind: "session-error" });
      if (response.status === 403 && codeOf(error) === "consent_required") return router.replace("/");
      if (response.status === 403) return setScreen({ kind: "forbidden" });
      // El formulario conserva lo escrito.
      if (response.status === 422) {
        setErrors(coordinateServerErrors((error as { errors?: FieldError[] } | undefined)?.errors ?? []));
        return setAlert(attractionTexts.invalid);
      }
      setAlert(response.status === 404 ? t.gone : t.saveError);
    } catch {
      setAlert(t.saveError);
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPending(null);
    }
  }

  // El gesto de volver cierra la confirmación sin guardar.
  useBackHandler(screen.kind === "ready" && pending !== null, () => {
    if (!busyRef.current) setPending(null);
    return true;
  });

  return (
    <main className="screen attraction-coordinates">
      <Link href="/atractivos" className="back-link">
        <ArrowLeft size={14} aria-hidden="true" /> {t.back}
      </Link>
      <h1>{t.title}</h1>
      <div aria-live="polite">
        {screen.kind === "loading" && <p>{miniappTexts.loading}</p>}
        {screen.kind === "session-error" && <p data-testid="session-error">{miniappTexts.sessionExpired}</p>}
        {screen.kind === "forbidden" && <p data-testid="coordinates-forbidden" role="alert">{t.forbidden}</p>}
        {screen.kind === "load-error" && <p data-testid="coordinates-load-error" role="alert">{t.loadError}</p>}
        {screen.kind === "ready" && (
          <section className="attraction-form">
            <h2>{screen.place.name}</h2>
            <p>{screen.place.municipality.name}</p>
            {screen.place.mapsUrl && (
              <p>
                <a href={screen.place.mapsUrl} target="_blank" rel="noopener noreferrer">{attractionTexts.mapsUrlLabel}</a>
              </p>
            )}
            {message && <p data-testid="coordinates-message" role="status">{message}</p>}
            <form onSubmit={submit} noValidate>
              <CoordinateFields prefix="coordinates" values={values} errors={errors} onChange={change} />
              {alert && <p data-testid="coordinates-error" role="alert">{alert}</p>}
              {!pending && <button type="submit" className="primary">{attractionTexts.save}</button>}
            </form>
            {pending && (
              <div role="alertdialog" aria-labelledby="coordinates-confirm-text">
                <p id="coordinates-confirm-text">{(pending.coordinates ? t.confirmSave : t.confirmRemove)(screen.place.name)}</p>
                <div className="actions">
                  <button type="button" className="primary" disabled={busy} onClick={confirm}>{attractionTexts.confirm}</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => setPending(null)}>{attractionTexts.cancel}</button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
