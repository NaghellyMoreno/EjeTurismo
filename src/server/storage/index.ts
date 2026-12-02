import { BlobStorage } from "./blob";
import { memoryStorage } from "./memory";
import type { PhotoStorage } from "./types";

export type { PhotoStorage, StoredFile } from "./types";
export { BlobStorage } from "./blob";
export { MemoryStorage, memoryStorage } from "./memory";

let blob: BlobStorage | undefined;

// El doble en memoria solo se activa con `STORAGE_DRIVER=memory` fuera de producción (F020, criterio 39); en producción
// siempre es Vercel Blob, aunque la variable esté puesta.
export function getStorage(env: Record<string, string | undefined> = process.env): PhotoStorage {
  if (env.STORAGE_DRIVER === "memory" && env.NODE_ENV !== "production") return memoryStorage();
  return (blob ??= new BlobStorage());
}

export const isMemoryStorageEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  env.STORAGE_DRIVER === "memory" && env.NODE_ENV !== "production";

// Descarga una foto a partir de su URL firmada de lectura (respaldo del envío de fotos del bot, F023, ADR 0008). Con el doble en memoria
// la lee del propio almacén; con Vercel Blob pide la URL firmada.
export async function downloadPhoto(url: string, env: Record<string, string | undefined> = process.env): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (isMemoryStorageEnabled(env)) {
    const object = memoryStorage().readByToken(new URL(url).pathname.split("/").pop() ?? "");
    if (!object) throw new Error("photo_not_found");
    return object;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error("photo_download_failed");
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get("content-type") ?? "image/jpeg" };
}

// Lectura en flujo para la bitácora (D-279): con Vercel Blob la respuesta de la API reenvía el cuerpo sin armarlo entero en memoria,
// porque Vercel Functions limita a 4,5 MB las respuestas que no van en flujo y las fotos llegan a 5 000 000 bytes.
export async function openPhoto(url: string, env: Record<string, string | undefined> = process.env): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; contentType: string }> {
  if (isMemoryStorageEnabled(env)) return downloadPhoto(url, env).then(({ bytes, contentType }) => ({ body: bytes, contentType }));
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error("photo_download_failed");
  return { body: response.body, contentType: response.headers.get("content-type") ?? "image/jpeg" };
}
