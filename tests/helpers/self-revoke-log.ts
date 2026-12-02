import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { addPlace, seedMapWorld } from "./map";

// F053: bitácora ficticia de una cuenta, sembrada con el rol propietario (solo `pg`, para usarla también en Playwright).
// Dos lugares: el primero con dos fotos y el segundo con una, más una reserva sin registrar (solo fila, sin archivo subido, como en F054).
// Las filas vencen `at + 15 minutos`: una revocación posterior a ese momento deja la cola de borrado vacía.
export const PNG_1X1 = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0]);
export const TTL_MS = 15 * 60 * 1000;

export interface SeededLog {
  entries: string[];
  photos: { id: string; entryId: string; pathname: string }[];
  reservation: { id: string; pathname: string };
}

export async function seedLog(
  owner: Pool, telegramUserId: number, listingIds: [string, string], at: Date, putFile: (pathname: string, bytes: Uint8Array) => void = () => {},
): Promise<SeededLog> {
  const entries: string[] = [];
  for (const listingId of listingIds) {
    const { rows } = await owner.query(
      "insert into app.travel_log_entries (account_id, listing_id) select id, $1 from app.accounts where telegram_user_id = $2 returning id",
      [listingId, telegramUserId],
    );
    entries.push(rows[0].id as string);
  }
  const photos: SeededLog["photos"] = [];
  const expires = new Date(at.getTime() + TTL_MS);
  for (const [entryId, position] of [[entries[0], 1], [entries[0], 2], [entries[1], 1]] as const) {
    const id = randomUUID();
    const pathname = `travel-log/${entryId}/${id}.png`;
    await owner.query(
      "insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, $5, $6)",
      [id, entryId, pathname, PNG_1X1.length, expires, at],
    );
    await owner.query(
      "insert into app.travel_log_photos (id, entry_id, blob_pathname, content_type, size_bytes, position) values ($1, $2, $3, 'image/png', $4, $5)",
      [id, entryId, pathname, PNG_1X1.length, position],
    );
    putFile(pathname, PNG_1X1);
    photos.push({ id, entryId, pathname });
  }
  const reservationId = randomUUID();
  const reservationPath = `travel-log/${entries[1]}/${reservationId}.png`;
  await owner.query(
    "insert into app.travel_log_photo_uploads (id, entry_id, pathname, content_type, declared_size, expires_at, registered_at) values ($1, $2, $3, 'image/png', $4, $5, null)",
    [reservationId, entries[1], reservationPath, PNG_1X1.length, expires],
  );
  return { entries, photos, reservation: { id: reservationId, pathname: reservationPath } };
}

type LogTable = "travel_log_entries" | "travel_log_photos" | "travel_log_photo_uploads";
const OWNED: Record<LogTable, string> = {
  travel_log_entries: "select count(*)::int n from app.travel_log_entries e join app.accounts a on a.id = e.account_id where a.telegram_user_id = $1",
  travel_log_photos:
    "select count(*)::int n from app.travel_log_photos p join app.travel_log_entries e on e.id = p.entry_id join app.accounts a on a.id = e.account_id where a.telegram_user_id = $1",
  travel_log_photo_uploads:
    "select count(*)::int n from app.travel_log_photo_uploads u join app.travel_log_entries e on e.id = u.entry_id join app.accounts a on a.id = e.account_id where a.telegram_user_id = $1",
};

// Filas de la bitácora de una cuenta (por su ID de Telegram) en las tres tablas.
export async function logRows(owner: Pool, telegramUserId: number): Promise<Record<LogTable, number>> {
  const out = {} as Record<LogTable, number>;
  for (const table of Object.keys(OWNED) as LogTable[]) out[table] = (await owner.query(OWNED[table], [telegramUserId])).rows[0].n;
  return out;
}

// Aprobados por D-272 (registro de decisiones); se comparan letra por letra en las pruebas.
const TAIL = "También se borrará tu bitácora viajera con sus fotos. Para volver a usar el bot tendrás que aceptar de nuevo el aviso de privacidad";
export const APPROVED_TEXTS = {
  T1: `¿Confirmas que revocas tu autorización? Se borrarán la vinculación de este chat, los datos de tu cuenta y, si tienes, tu registro como prestador con su número de identidad. Solo se conservará la prueba de que autorizaste y revocaste, sin tu número de identidad. ${TAIL}`,
  T2: `¿Confirmas que revocas tu autorización? Se borrarán tu número de identidad, tu registro como prestador y la vinculación de este chat, y perderás el rol de prestador. Solo se conservará la prueba de que autorizaste y revocaste, sin tu número de identidad. ${TAIL}`,
  T3: `¿Confirmas que revocas tu autorización? Perderás el rol de administrador y se borrarán la vinculación de este chat y los datos de tu cuenta. Solo se conservará la prueba de que autorizaste y revocaste, sin datos que te identifiquen. ${TAIL}`,
  T4: `¿Confirmas que revocas tu autorización? Se borrarán tu número de identidad, tu registro como prestador y la vinculación de este chat, y perderás tus dos roles: el de prestador y el de administrador. Solo se conservará la prueba de que autorizaste y revocaste, sin tu número de identidad. ${TAIL}`,
} as const;
export const CANCELLED_TEXT = "No se hizo ningún cambio. Tu autorización sigue vigente";
export const REVOKED_TEXT = "Revocaste tu autorización. Tus datos fueron eliminados. Si quieres volver a usar el bot, envía /start y acepta de nuevo el aviso de privacidad";

// Mundo de F053: las cuentas de `seedMapWorld` y dos atractivos publicados para sembrar bitácoras.
export async function seedWorld(owner: Pool): Promise<[string, string]> {
  const world = await seedMapWorld(owner);
  const first = (await addPlace(owner, world, { name: "Mirador ficticio", kind: "attraction" })).listingId;
  const second = (await addPlace(owner, world, { name: "Cascada ficticia", kind: "attraction" })).listingId;
  return [first, second];
}
