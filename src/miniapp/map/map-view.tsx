"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { es } from "@/bot/texts/es";
import type { components } from "@/shared/api/schema";
import { mapTexts as t } from "../texts";
import { COPYRIGHT_URL, TILE_MAX_ZOOM, TILE_URL } from "./config";

type Marker = components["schemas"]["MapMarker"];

// Encuadre inicial (D-268, P3): todos los marcadores sin pasar de zoom 15; sin marcadores, Manizales con zoom 12.
const EMPTY_CENTER: L.LatLngTuple = [5.0689, -75.5174];
const EMPTY_ZOOM = 12;
const FIT_ZOOM = 15;
// Plazo sin que cargue ninguna imagen para avisar (D-268, P5).
const IMAGES_TIMEOUT_MS = 10_000;

interface TelegramWebApp {
  openLink?: (url: string) => void;
}

const externalLink = (url: string, text: string) => {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = text;
  return link;
};

const textElement = (tag: "strong" | "span", text: string) => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

// Ventana del marcador (D-219): nombre, municipio y enlace de Google Maps de cada ficha de ese punto, sin abrir el detalle.
// Se arma con `textContent`: los nombres nunca se interpretan como marcado.
function popupContent(places: Marker[]): HTMLElement {
  const list = document.createElement("ul");
  list.className = "map-popup";
  for (const place of places) {
    const item = document.createElement("li");
    item.append(textElement("strong", place.name), textElement("span", place.municipality.name), externalLink(place.mapsUrl, es.location.button));
    list.append(item);
  }
  return list;
}

const pointKey = ({ coordinates }: Marker) => `${coordinates.latitude},${coordinates.longitude}`;

const overlaps = (a: DOMRect, b: DOMRect) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

// M14 (F047): mapa de Leaflet con un marcador por ficha. Las imágenes son lo único que se pide al proveedor, solo las de la zona
// visible y con el origen como referente (ADR 0017, D-238).
export default function MapView({ markers }: { markers: Marker[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [imagesFailed, setImagesFailed] = useState(false);

  useEffect(() => {
    const element = container.current!;
    const map = L.map(element, { attributionControl: false, zoomControl: false, maxZoom: TILE_MAX_ZOOM });
    if (markers.length === 0) map.setView(EMPTY_CENTER, EMPTY_ZOOM);
    else {
      const points = markers.map(({ coordinates }) => L.latLng(coordinates.latitude, coordinates.longitude));
      // El margen deja los íconos enteros y fuera de los controles de zoom.
      map.fitBounds(L.latLngBounds(points), { padding: [72, 48], maxZoom: FIT_ZOOM, animate: false });
    }
    L.control.zoom({ zoomInTitle: t.zoomIn, zoomOutTitle: t.zoomOut }).addTo(map);
    // Sin el prefijo de la librería: solo la atribución del proveedor (D-268, P7).
    L.control.attribution({ prefix: false }).addTo(map);

    const tiles = L.tileLayer(TILE_URL, {
      maxZoom: TILE_MAX_ZOOM,
      referrerPolicy: "strict-origin",
      attribution: externalLink(COPYRIGHT_URL, t.attribution).outerHTML,
    });
    // Aviso de las imágenes (D-268, P5): aparece si falla alguna o si pasa el plazo sin que cargue ninguna, y se quita cuando
    // una vista posterior termina de cargar sin fallos: ni en esa carga ni en imágenes anteriores que sigan a la vista.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let viewFailed = false;
    const failed = new Map<HTMLElement, number>(); // imagen fallida y su zoom
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setImagesFailed(true), IMAGES_TIMEOUT_MS);
    };
    // El aviso encoge el mapa y puede dejar fuera la imagen que falló; por eso no basta con mirar las visibles.
    map.on("zoomstart", () => (viewFailed = false));
    tiles.on("loading", () => {
      viewFailed = false;
      wait();
    });
    tiles.on("tileload", () => clearTimeout(timer));
    tiles.on("tileerror", ({ tile, coords }) => {
      viewFailed = true;
      failed.set(tile, coords.z);
      setImagesFailed(true);
    });
    tiles.on("tileunload", ({ tile }) => void failed.delete(tile));
    tiles.on("load", () => {
      clearTimeout(timer);
      const view = element.getBoundingClientRect();
      const visible = [...failed].some(([tile, zoom]) => zoom === map.getZoom() && overlaps(tile.getBoundingClientRect(), view));
      if (!viewFailed && !visible) setImagesFailed(false);
    });
    tiles.addTo(map);
    // Una vista nueva mientras aún se carga la anterior reinicia el plazo.
    map.on("moveend", () => {
      if (tiles.isLoading()) wait();
    });

    const icon = L.icon({ iconUrl: "/map-marker.svg", iconSize: [32, 40], iconAnchor: [16, 40], popupAnchor: [0, -36] });
    // Sin `Map.groupBy`: no está en las vistas web de teléfonos antiguos.
    const places = new Map<string, Marker[]>();
    for (const marker of markers) places.set(pointKey(marker), [...(places.get(pointKey(marker)) ?? []), marker]);
    for (const marker of markers) {
      const { latitude, longitude } = marker.coordinates;
      L.marker([latitude, longitude], { icon, alt: marker.name })
        // Fichas en el mismo punto exacto: la ventana de cualquiera las lista todas (D-268, P4).
        .bindPopup(popupContent(places.get(pointKey(marker))!), { maxWidth: 190, autoPanPaddingTopLeft: [60, 10], autoPanPaddingBottomRight: [10, 30] })
        .addTo(map);
    }
    map.on("popupopen", ({ popup }) => popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", t.close));

    // Dentro de Telegram, los enlaces externos se abren con `openLink` (ADR 0017); sin él, en una pestaña nueva.
    const openExternal = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a[target='_blank']");
      const webApp = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
      if (!link || !webApp?.openLink) return;
      event.preventDefault();
      webApp.openLink(link.getAttribute("href")!);
    };
    element.addEventListener("click", openExternal);
    // Un aviso sobre el mapa cambia su tamaño.
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(element);

    return () => {
      observer.disconnect();
      element.removeEventListener("click", openExternal);
      // Leaflet 1.9.4 no cancela el final de una animación de zoom al quitar el mapa y falla 250 ms después: se descarta.
      (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
      map.remove();
      clearTimeout(timer);
    };
  }, [markers]);

  return (
    <>
      {markers.length === 0 && <p className="notice">{t.empty}</p>}
      {imagesFailed && (
        <p className="notice" role="alert">
          {t.imagesError}
        </p>
      )}
      <div ref={container} className="map-view" role="region" aria-label={t.label} />
    </>
  );
}
