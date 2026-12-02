"use client";

/* eslint-disable @next/next/no-img-element -- Las fotos se leen con autorización y se muestran mediante una URL de objeto local. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatBogotaDate } from "@/lib/time";
import { createApiClient } from "@/shared/api/client";
import type { components } from "@/shared/api/schema";
import { allPages, codeOf, RequestFailure } from "./all-pages";
import { miniappTexts } from "./texts";

type Summary = components["schemas"]["TravelLogEntrySummary"];
type Entry = components["schemas"]["TravelLogEntry"];
type Photo = components["schemas"]["TravelLogPhoto"];
type State = { kind: "loading" | "session-error" | "error" } | { kind: "list"; entries: Summary[] } | { kind: "entry"; entry: Entry; initData: string };

const ROOT = "/api/v1/me/travel-log";
const REMOVE_ENTRY = "place";
const MAX_BYTES = 5_000_000;
const MAX_PHOTOS = 5;
const dayOf = (markedOn: string) => formatBogotaDate(new Date(`${markedOn}T12:00:00-05:00`));
const PAGE_SIZE = 20;
const failed = "No pudimos completar la operación. Inténtalo de nuevo.";
const loadFailed = "No pudimos cargar tu bitácora. Inténtalo de nuevo.";

function PrivatePhoto({ entryId, photo, initData }: { entryId: string; photo: Photo; initData: string }) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    const path = `${ROOT}/entries/${encodeURIComponent(entryId)}/photos/${encodeURIComponent(photo.id)}`;
    void fetch(path, {
      headers: { Authorization: `tma ${initData}` },
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("photo_load_failed");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setImage(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [entryId, photo.id, initData]);

  if (image) return <img src={image} alt="Foto privada de este lugar" />;
  return <p>{failed ? "No pudimos mostrar esta foto." : miniappTexts.loading}</p>;
}

export function TravelLogScreen({ entryId }: { entryId?: string }) {
  const router = useRouter();
  const initData = useRef("");
  const busy = useRef(false);
  const [working, setWorking] = useState(false);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);
  const [confirmation, setConfirmation] = useState<string>();
  const [message, setMessage] = useState("");

  useEffect(() => {
    const app = (window as unknown as { Telegram?: { WebApp?: { initData?: string; ready?: () => void } } }).Telegram?.WebApp;
    app?.ready?.();
    const session = app?.initData ?? "";
    initData.current = session;
    let active = true;
    const api = createApiClient(session);
    async function load(): Promise<State> {
      if (!session) return { kind: "session-error" };
      if (entryId) {
        const { data, error, response } = await api.GET("/api/v1/me/travel-log/entries/{entryId}", { params: { path: { entryId } } });
        if (!data) throw new RequestFailure(response.status, codeOf(error));
        return { kind: "entry", entry: data, initData: session };
      }
      const entries = await allPages<Summary>((page) => api.GET("/api/v1/me/travel-log", { params: { query: { page, pageSize: PAGE_SIZE } } }));
      return { kind: "list", entries };
    }
    void load().then((next) => {
      if (active) setState(next);
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof RequestFailure && error.status === 401) setState({ kind: "session-error" });
      else if (error instanceof RequestFailure && error.code === "consent_required") router.replace("/");
      else setState({ kind: "error" });
    });
    return () => { active = false; };
  }, [entryId, refresh, router]);

  async function run(action: (api: ReturnType<typeof createApiClient>) => Promise<void>) {
    if (busy.current || !initData.current) return;
    busy.current = true;
    setWorking(true);
    setMessage("");
    try {
      await action(createApiClient(initData.current));
    } catch {
      setMessage(failed);
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  function handleError(status: number, error: { detail?: string } | undefined) {
    if (status === 401) setState({ kind: "session-error" });
    else if (codeOf(error) === "consent_required") router.replace("/");
    else setMessage(error?.detail ?? (status >= 500 ? failed : "No pudimos completar la operación."));
  }

  function remove(entryId: string, target: string) {
    return run(async (api) => {
      const query = { confirmed: true as const };
      const result = target === REMOVE_ENTRY
        ? await api.DELETE("/api/v1/me/travel-log/entries/{entryId}", { params: { query, path: { entryId } } })
        : await api.DELETE("/api/v1/me/travel-log/entries/{entryId}/photos/{photoId}", { params: { query, path: { entryId, photoId: target } } });
      if (!result.response.ok) return handleError(result.response.status, result.error);
      setConfirmation(undefined);
      if (target === REMOVE_ENTRY) router.replace("/bitacora");
      else setRefresh((value) => value + 1);
    });
  }

  function upload(entryId: string, file: File) {
    return run(async (api) => {
      if ((file.type !== "image/jpeg" && file.type !== "image/png") || file.size < 1 || file.size > MAX_BYTES) {
        setMessage("Elige una imagen JPEG o PNG de hasta 5 MB.");
        return;
      }
      const path = { entryId };
      const issued = await api.POST("/api/v1/me/travel-log/entries/{entryId}/photo-uploads", {
        params: { path }, body: { fileName: file.name, contentType: file.type, sizeBytes: file.size },
      });
      if (!issued.data) return handleError(issued.response.status, issued.error);
      const put = await fetch(issued.data.uploadUrl, {
        method: issued.data.method, headers: { "Content-Type": issued.data.contentType }, body: file,
      }).catch(() => undefined);
      if (!put?.ok) {
        setMessage("No pudimos subir la foto. Inténtalo de nuevo.");
        return;
      }
      const registered = await api.POST("/api/v1/me/travel-log/entries/{entryId}/photos", {
        params: { path }, body: { uploadId: issued.data.uploadId },
      });
      if (!registered.data) return handleError(registered.response.status, registered.error);
      setRefresh((value) => value + 1);
    });
  }

  return (
    <main className="screen" data-testid="travel-log-screen">
      <h1>{state.kind === "entry" ? state.entry.place.name : "Mi bitácora"}</h1>
      {state.kind === "loading" && <p>{miniappTexts.loading}</p>}
      {state.kind === "session-error" && <p>{miniappTexts.sessionExpired}</p>}
      {state.kind === "error" && (
        <>
          <p role="alert">{loadFailed}</p>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}>Reintentar</button>
        </>
      )}
      {message && <p className="notice" role="alert">{message}</p>}
      {state.kind === "list" && (
        state.entries.length === 0 ? <p>Tu bitácora está vacía. Agrega un lugar a tu bitácora desde el bot.</p> :
          <div className="list">
            {state.entries.map((entry) => (
              <Link key={entry.id} className="item-card" href={`/bitacora/${entry.id}`}>
                <span className="item-copy">
                  <span className="item-name">{entry.place.name}</span>
                  <span className="item-meta">{entry.place.municipality.name} · <time dateTime={entry.markedOn}>{dayOf(entry.markedOn)}</time> · {entry.photoCount} {entry.photoCount === 1 ? "foto" : "fotos"}</span>
                </span>
              </Link>
            ))}
          </div>
      )}
      {state.kind === "entry" && (
        <>
          <Link href="/bitacora" className="textlink">Volver a mi bitácora</Link>
          <p>{state.entry.place.municipality.name} · <time dateTime={state.entry.markedOn}>{dayOf(state.entry.markedOn)}</time></p>
          <section className="settings-card">
            <h2>Fotos privadas</h2>
            <p>{state.entry.photoCount} de {MAX_PHOTOS} fotos. Hasta 5 MB por foto.</p>
            {state.entry.photoCount >= MAX_PHOTOS && <p>Ya tienes 5 fotos en este lugar. Quita una para subir otra.</p>}
            <p id="travel-log-photo-note">Si subes una foto en la que aparece otra persona, debes contar con su autorización.</p>
            <label htmlFor="travel-log-upload">Subir una foto</label>
            <input id="travel-log-upload" type="file" accept="image/jpeg,image/png" aria-describedby="travel-log-photo-note"
              disabled={working || state.entry.photoCount >= MAX_PHOTOS} onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void upload(state.entry.id, file);
              }} />
          </section>
          <div className="photo-grid">
            {state.entry.photos.map((photo) => (
              <div className="settings-card travel-log-photo" key={photo.id}>
                <PrivatePhoto entryId={state.entry.id} photo={photo} initData={state.initData} />
                <button type="button" disabled={working} onClick={() => setConfirmation(photo.id)}>Quitar foto</button>
              </div>
            ))}
          </div>
          <button type="button" disabled={working} onClick={() => setConfirmation(REMOVE_ENTRY)}>Quitar lugar</button>
          {confirmation && (
            <div className="settings-card" role="alertdialog" aria-labelledby="travel-log-confirm">
              <p id="travel-log-confirm">
                {confirmation === REMOVE_ENTRY ? "¿Quieres quitar este lugar y sus fotos de tu bitácora?" : "¿Quieres quitar esta foto de tu bitácora?"}
              </p>
              <div className="actions">
                <button type="button" disabled={working} onClick={() => setConfirmation(undefined)}>Cancelar</button>
                <button type="button" className="primary" disabled={working} onClick={() => void remove(state.entry.id, confirmation)}>Confirmar</button>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
