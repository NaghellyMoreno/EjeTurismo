"use client";

import { useEffect, useRef, useState } from "react";
import type { components } from "@/shared/api/schema";
import { mapTexts as t } from "../texts";

type Marker = components["schemas"]["MapMarker"];
type Point = Marker["coordinates"];
type Result = { kind: "loading" | "denied" | "unavailable" } | { kind: "ready"; places: Marker[] };

const radians = (degrees: number) => degrees * Math.PI / 180;

// El valor intermedio de Haversine conserva el orden de la distancia sobre la esfera.
function distanceOrder(from: Point, to: Point): number {
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  return Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDifference / 2) ** 2;
}

export function NearbyPlaces({ markers }: { markers: Marker[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const [result, setResult] = useState<Result>({ kind: "loading" });

  useEffect(() => {
    if (result.kind !== "ready" || !navigator.permissions) return;

    let active = true;
    let permission: PermissionStatus | undefined;
    function checkPermission() {
      if (active && permission?.state !== "granted") setResult({ kind: "denied" });
    }

    void navigator.permissions.query({ name: "geolocation" }).then((status) => {
      if (!active) return;
      permission = status;
      permission.addEventListener("change", checkPermission);
      checkPermission();
    }).catch(() => {
      // Algunos WebViews solo permiten comprobar el permiso al solicitar la ubicación.
    });

    return () => {
      active = false;
      permission?.removeEventListener("change", checkPermission);
    };
  }, [result.kind]);

  function locate() {
    dialog.current?.showModal();
    if (!navigator.geolocation) {
      setResult({ kind: "unavailable" });
      return;
    }
    setResult({ kind: "loading" });
    const attempt = ++request.current;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request.current !== attempt || !dialog.current?.open) return;
        const places = markers
          .map((place) => ({ place, order: distanceOrder(coords, place.coordinates) }))
          .sort((a, b) => a.order - b.order)
          .map(({ place }) => place);
        setResult({ kind: "ready", places });
      },
      ({ code }) => {
        if (request.current !== attempt || !dialog.current?.open) return;
        setResult({ kind: code === 1 ? "denied" : "unavailable" });
      },
      { timeout: 10_000 },
    );
  }

  return (
    <>
      <button type="button" className="secondary" onClick={locate}>{t.nearby}</button>
      <dialog ref={dialog} className="nearby-dialog" aria-labelledby="nearby-title" onClose={() => setResult({ kind: "loading" })}>
        <h2 id="nearby-title">{t.nearby}</h2>
        {result.kind === "loading" && <p role="status">{t.nearbyLoading}</p>}
        {result.kind === "denied" && <p role="alert">{t.nearbyDenied}</p>}
        {result.kind === "unavailable" && <p role="alert">{t.nearbyUnavailable}</p>}
        {result.kind === "ready" && (
          result.places.length === 0 ? <p role="status">{t.empty}</p> : (
            <ol>
              {result.places.map((place) => <li key={place.listingId}>{place.name} · {place.municipality.name}</li>)}
            </ol>
          )
        )}
        <form method="dialog">
          <button type="submit" className="secondary">{t.close}</button>
        </form>
      </dialog>
    </>
  );
}
