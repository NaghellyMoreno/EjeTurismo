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

// Ventana del marcador (D-219): nombre, municipio y enlace de Google Maps de cada ficha del grupo, sin abrir el detalle.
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

type MapPlace = { place: Marker; layer: L.Marker };

function overlappingPlaces(markers: MapPlace[], selected: MapPlace): Marker[] {
  const boundsOf = ({ layer }: MapPlace) => layer.getElement()?.getBoundingClientRect();
  const selectedBounds = boundsOf(selected);
  if (!selectedBounds) return [selected.place];

  const remaining = new Map(markers.flatMap((marker) => {
    const bounds = boundsOf(marker);
    return marker !== selected && bounds ? [[marker, bounds] as const] : [];
  }));
  const group = new Set([selected]);
  const joined = [selectedBounds];

  // Sigue los solapamientos consecutivos para que tocar cualquier icono del grupo dé la misma lista.
  for (const bounds of joined) {
    for (const [marker, candidate] of remaining) {
      if (bounds.right <= candidate.left || candidate.right <= bounds.left ||
          bounds.bottom <= candidate.top || candidate.bottom <= bounds.top) continue;
      remaining.delete(marker);
      group.add(marker);
      joined.push(candidate);
    }
  }

  return markers.filter((marker) => group.has(marker)).map(({ place }) => place);
}

// M14 (F047): mapa de Leaflet con un marcador por ficha. Las imágenes son lo único que se pide al proveedor, solo las de la zona
// visible y con el origen como referente (ADR 0017, D-238).
export default function MapView({ markers }: { markers: Marker[] }) {
  const container = useRef<HTMLDivElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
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
    // Aviso de las imágenes (D-268, P5). Solo cuentan las imágenes de la vista actual: aparece si alguna falló o si pasa el plazo
    // desde que se pidieron las que faltan sin que cargue ninguna, y se quita cuando la vista las tiene todas cargadas.
    // `asked` y `loaded` son el turno en que cada imagen se pidió y cargó.
    const images = new Map<HTMLElement, { coords: L.Coords; asked: number; loaded?: number; failed?: boolean }>();
    let turn = 0;
    let overdue = 0; // las imágenes pedidas hasta este turno ya cumplieron el plazo
    const timers: ReturnType<typeof setTimeout>[] = [];
    let moving = false;
    // La vista es la zona que se ve sin el aviso. El aviso encoge el mapa sin mover su centro: si se juzgara el mapa encogido,
    // ponerlo dejaría fuera las imágenes que lo causaron.
    const inView = ({ x, y, z }: L.Coords) => {
      if (z !== map.getZoom()) return false;
      const alert = alertRef.current;
      // Alto del mapa sin el aviso: hasta el final de la pantalla, salvo que ya esté en su alto mínimo.
      const free = alert ? element.parentElement!.getBoundingClientRect().bottom - alert.getBoundingClientRect().top : 0;
      // Un píxel de margen por el redondeo con que Leaflet recentra el mapa al cambiar de tamaño.
      const half = L.point(element.clientWidth, Math.max(element.clientHeight, free)).divideBy(2).add([1, 1]);
      const center = map.project(map.getCenter(), z);
      const size = tiles.getTileSize();
      const corner = L.point(x, y).scaleBy(size);
      return L.bounds(center.subtract(half), center.add(half)).overlaps(L.bounds(corner, corner.add(size)));
    };
    // El píxel de margen de `inView` evita quitar y volver a poner el aviso, pero una imagen contigua que no asoma no se ve:
    // para el plazo solo cuentan las que se ven de verdad.
    const onScreen = (tile: HTMLElement) => {
      const [view, image] = [element.getBoundingClientRect(), tile.getBoundingClientRect()];
      return image.right > view.left && image.left < view.right && image.bottom > view.top && image.top < view.bottom;
    };
    const review = () => {
      const view = [...images].filter(([, { coords }]) => inView(coords));
      const pending = view.filter(([, image]) => image.loaded === undefined);
      if (pending.length === 0) {
        // Durante un gesto la vista todavía no ha pedido todas sus imágenes.
        if (!moving) setImagesFailed(false);
        return;
      }
      const seen = view.filter(([tile]) => onScreen(tile)).map(([, image]) => image);
      const waiting = seen.filter((image) => image.loaded === undefined);
      const asked = Math.max(...waiting.map((image) => image.asked));
      const silent = waiting.length > 0 && asked <= overdue && !seen.some((image) => (image.loaded ?? 0) > asked);
      if (silent || pending.some(([, image]) => image.failed)) setImagesFailed(true);
    };
    map.on("movestart zoomstart", () => {
      moving = true;
    });
    // Cada imagen cumple su propio plazo y la revisión usa las pendientes que se ven en ese momento: pedir otras que salen de
    // la vista, o mover el mapa sin pedir ninguna, no lo aplaza (D-270). Los plazos vencen en el orden en que se pidieron.
    tiles.on("tileloadstart", ({ tile, coords }) => {
      const asked = ++turn;
      images.set(tile, { coords, asked });
      timers.push(
        setTimeout(() => {
          overdue = asked;
          review();
        }, IMAGES_TIMEOUT_MS),
      );
    });
    tiles.on("tileload", ({ tile }) => {
      images.get(tile)!.loaded = ++turn;
      review();
    });
    tiles.on("tileerror", ({ tile, coords }) => {
      images.get(tile)!.failed = true;
      // Al acercar o alejar, las imágenes de la vista siguiente se piden y pueden fallar antes de que el mapa cambie de zoom.
      if (moving && coords.z !== map.getZoom()) setImagesFailed(true);
      else review();
    });
    tiles.on("tileunload", ({ tile }) => void images.delete(tile));
    tiles.on("tileabort", ({ tile }) => void images.delete(tile)); // descartada al cambiar de zoom
    tiles.addTo(map);
    // Se registra después de la capa, que en este evento pide las imágenes que le faltan a la vista.
    // El cambio de tamaño también emite `moveend`, sin que termine el gesto o el acercamiento en curso.
    let resizing = false;
    map.on("moveend", () => {
      if (!resizing) moving = false;
      review();
    });

    const icon = L.icon({ iconUrl: "/map-marker.svg", iconSize: [32, 40], iconAnchor: [16, 40], popupAnchor: [0, -36] });
    const places = markers.map((place) => {
      const { latitude, longitude } = place.coordinates;
      return { place, layer: L.marker([latitude, longitude], { icon, alt: place.name }).addTo(map) };
    });
    for (const marker of places) {
      // Se calcula al abrir la ventana, con el tamaño y el zoom actuales. Cada ficha conserva su marcador.
      marker.layer.bindPopup(() => popupContent(overlappingPlaces(places, marker)), {
        maxWidth: 190, autoPanPaddingTopLeft: [60, 10], autoPanPaddingBottomRight: [10, 30],
      });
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
    const observer = new ResizeObserver(() => {
      resizing = true;
      map.invalidateSize();
      resizing = false;
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      element.removeEventListener("click", openExternal);
      // Leaflet 1.9.4 no cancela el final de una animación de zoom al quitar el mapa y falla 250 ms después: se descarta.
      (map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
      map.remove();
      timers.forEach(clearTimeout);
    };
  }, [markers]);

  return (
    <>
      {markers.length === 0 && <p className="notice">{t.empty}</p>}
      {imagesFailed && (
        <p ref={alertRef} className="notice" role="alert">
          {t.imagesError}
        </p>
      )}
      <div ref={container} className="map-view" role="region" aria-label={t.label} />
    </>
  );
}
