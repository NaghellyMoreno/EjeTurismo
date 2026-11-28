"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { coordinateTexts, miniappTexts } from "./texts";

const t = coordinateTexts.list;
type Attraction = components["schemas"]["ManagedListingSummary"];
const PAGE_SIZE = 50;

// F046 (P1): bajo el formulario de M09, todos los atractivos publicados en el orden del servidor, cada uno con el enlace a
// sus coordenadas. `reload` cambia tras registrar uno. Si la carga falla se avisa y el formulario sigue disponible (D-259).
export function PublishedAttractions({
  client,
  reload,
  onSessionExpired,
}: {
  client: ReturnType<typeof createApiClient>;
  reload: number;
  onSessionExpired: () => void;
}) {
  const [items, setItems] = useState<Attraction[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const all: Attraction[] = [];
      for (let page = 1; ; page++) {
        const { data, response } = await client.GET("/api/v1/managed-listings", {
          params: { query: { kind: "attraction", displayStatus: "published", page, pageSize: PAGE_SIZE } },
        });
        if (cancelled) return;
        if (response.status === 401) return onSessionExpired();
        if (!data) return setFailed(true);
        all.push(...data.items);
        if (data.items.length === 0 || all.length >= data.total) break;
      }
      setItems(all);
      setFailed(false);
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [client, reload, onSessionExpired]);

  return (
    <section className="published-attractions" aria-labelledby="published-attractions-title">
      <h2 id="published-attractions-title">{t.title}</h2>
      {failed && <p data-testid="attraction-list-error" role="alert">{t.loadError}</p>}
      {!failed && items === null && <p>{miniappTexts.loading}</p>}
      {!failed && items?.length === 0 && <p>{t.empty}</p>}
      {items && items.length > 0 && (
        <ul data-testid="attraction-list">
          {items.map((item) => (
            <li key={item.id} data-testid="attraction-item">
              <b data-testid="attraction-item-name">{item.name}</b>
              <span data-testid="attraction-item-municipality">{item.municipality.name}</span>
              <Link href={`/atractivos/${item.id}`} aria-label={t.linkLabel(item.name)}>{t.link}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
