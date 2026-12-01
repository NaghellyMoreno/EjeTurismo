"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { NearbyPlaces } from "./nearby-places";
import { codeOf } from "../all-pages";
import { mapTexts as t, miniappTexts } from "../texts";

type Marker = components["schemas"]["MapMarker"];
type State = { kind: "loading" } | { kind: "session-error" } | { kind: "load-error" } | { kind: "ready"; markers: Marker[] };

interface TelegramWebApp {
  initData?: string;
  ready?: () => void;
  disableVerticalSwipes?: () => void;
  enableVerticalSwipes?: () => void;
}

const telegram = (): TelegramWebApp | undefined => (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;

// Leaflet necesita `window`: se carga solo en el cliente (ADR 0017).
const MapView = dynamic(() => import("./map-view"), { ssr: false, loading: () => <p>{miniappTexts.loading}</p> });

// M14 (F047): decide solo con lo que responde `listMapMarkers` (D-268); el backend verifica la identidad y el aviso (invariantes
// 1 y 7). Sin lugares autorizados no se crea el mapa, así que no se pide nada al proveedor de las imágenes.
export function MapScreen() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  // Arrastrar el mapa no debe minimizar la Mini App; se restaura al salir (D-268, P9).
  useEffect(() => {
    const webApp = telegram();
    webApp?.ready?.();
    webApp?.disableVerticalSwipes?.();
    return () => webApp?.enableVerticalSwipes?.();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const initData = telegram()?.initData ?? "";
      // Sin initData no hay sesión que verificar: M12 sin llamar al servidor.
      if (!initData) return setState({ kind: "session-error" });
      const { data, error, response } = await createApiClient(initData).GET("/api/v1/public/map-markers");
      if (cancelled) return;
      if (data) return setState({ kind: "ready", markers: data.items });
      if (response.status === 401) return setState({ kind: "session-error" });
      // Sin el aviso vigente aceptado, el inicio muestra M01 (F039, D-248).
      if (response.status === 403 && codeOf(error) === "consent_required") return router.replace("/");
      setState({ kind: "load-error" });
    })().catch(() => {
      if (!cancelled) setState({ kind: "load-error" });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt, router]);

  const retry = () => {
    setState({ kind: "loading" });
    setAttempt((value) => value + 1);
  };

  return (
    <main className="screen map-screen" data-testid="map-screen">
      <header className="map-heading">
        <h1>{t.title}</h1>
        {state.kind === "ready" && <NearbyPlaces markers={state.markers} />}
      </header>
      {state.kind === "loading" && <p>{miniappTexts.loading}</p>}
      {state.kind === "session-error" && <p data-testid="session-error">{miniappTexts.sessionExpired}</p>}
      {state.kind === "load-error" && (
        <>
          <p className="notice" role="alert">
            {t.loadError}
          </p>
          <button type="button" className="primary" onClick={retry}>
            {t.retry}
          </button>
        </>
      )}
      {state.kind === "ready" && <MapView markers={state.markers} />}
    </main>
  );
}
