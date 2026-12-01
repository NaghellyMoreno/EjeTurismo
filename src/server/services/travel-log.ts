import { randomUUID } from "node:crypto";
import { sql, type Selectable } from "kysely";
import { z } from "zod";
import type { Actor } from "@/server/auth/actor";
import { assertConsented } from "@/server/auth/consent-guard";
import type { Config } from "@/server/config";
import type { TravelLogEntriesTable, TravelLogPhotosTable } from "@/server/db/types";
import { detectImageType, parsePhotoRegistration, parsePhotoUpload, PHOTO_EXTENSION, PHOTO_UPLOAD_TTL_MS } from "@/server/domain/photos";
import { AppError } from "@/server/errors";
import { getStorage, type PhotoStorage } from "@/server/storage";
import type { components } from "@/shared/api/schema";
import { getConsentState } from "./consent";
import { consumeRateLimit } from "./rate-limit";
import type { Db } from "./types";

const MAX_BYTES = 5_000_000;
const MAX_PHOTOS = 5;
const QUOTA_LOCK = 214216;
const uuid = z.uuid();
const forbidden = () => new AppError("forbidden", 403, "Acceso denegado");
const missingUpload = () => new AppError("upload_not_found", 404, "Subida no disponible", undefined, { detail: "La subida venció o no está disponible. Vuelve a elegir la foto." });
const missingPhoto = () => new AppError("not_found", 404, "Foto no encontrada", undefined, { detail: "No se encontró esta foto." });
const limit = () => new AppError("photo_limit_exceeded", 409, "Límite de fotos", undefined, { detail: "Cada lugar admite hasta 5 fotos." });
const quota = () => new AppError("storage_quota_exceeded", 409, "Cuota de almacenamiento", undefined, { detail: "Se alcanzó la cuota de fotos de la bitácora." });
const invalid = (field: string, message: string, code = "invalid_format") =>
  new AppError("validation_failed", 422, "Datos inválidos", [{ field, message, code }]);

type Entry = Selectable<TravelLogEntriesTable>;
type Place = Summary["place"];

function placeFields(db: Db) {
  return db.selectFrom("listing_versions as v").innerJoin("listings as l", "l.id", "v.listing_id")
    .innerJoin("municipalities as m", "m.id", "v.municipality_id")
    .select(["l.id", "l.kind", "v.name", "m.id as municipality_id", "m.name as municipality_name"]);
}

const placeRef = (row: Awaited<ReturnType<ReturnType<typeof placeFields>["executeTakeFirstOrThrow"]>>): Place => ({
  id: row.id, kind: row.kind, name: row.name, municipality: { id: row.municipality_id, name: row.municipality_name },
});

function lastPublishedPlace(db: Db) {
  return placeFields(db).where("v.status", "in", ["published", "superseded"])
    .orderBy(sql`v.status = 'published'`, "desc").orderBy("v.version_number", "desc").limit(1);
}

async function loadPlace(db: Db, listingId: string) {
  const row = await lastPublishedPlace(db).where("l.id", "=", listingId).executeTakeFirst();
  if (!row) throw forbidden();
  return placeRef(row);
}

type Photo = Selectable<TravelLogPhotosTable>;
type Summary = components["schemas"]["TravelLogEntrySummary"];

async function accountId(db: Db, actor: Actor) {
  const consent = await getConsentState(db, actor.telegramUserId);
  assertConsented(consent);
  return consent.account!.id;
}

async function ownEntry(db: Db, actor: Actor, entryId: string, lock = false) {
  const account = await accountId(db, actor);
  if (!uuid.safeParse(entryId).success) throw forbidden();
  const query = db.selectFrom("travel_log_entries").selectAll().select(sql<string>`marked_on::text`.as("marked_on")).where("account_id", "=", account).where("id", "=", entryId);
  const entry = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (!entry) throw forbidden();
  return entry;
}

function summary(entry: Entry, place: Place, photoCount: number): Summary {
  return {
    id: entry.id,
    place,
    markedOn: entry.marked_on,
    photoCount,
  };
}

export async function addTravelLogEntry(db: Db, actor: Actor, raw: unknown, now: Date) {
  const account = await accountId(db, actor);
  const parsed = z.strictObject({ listingId: uuid }).safeParse(raw);
  if (!parsed.success) throw invalid("listingId", "Elige una ficha válida.");
  const { listingId } = parsed.data;
  return db.transaction().execute(async (trx) => {
    const listing = await trx.selectFrom("listings").select("id").where("id", "=", listingId).executeTakeFirst();
    if (!listing) throw invalid("listingId", "La ficha no existe.", "not_found");
    const place = await placeFields(trx).where("v.listing_id", "=", listingId)
      .where("v.status", "=", "published").forShare("v").executeTakeFirst();
    if (!place) throw invalid("listingId", "La ficha no está publicada.", "not_published");
    const entry = await trx.insertInto("travel_log_entries")
      .values({ account_id: account, listing_id: listingId, created_at: now })
      .onConflict((conflict) => conflict.columns(["account_id", "listing_id"]).doNothing())
      .returningAll().returning(sql<string>`marked_on::text`.as("marked_on")).executeTakeFirst();
    if (!entry) throw new AppError("duplicate", 409, "Este lugar ya está en tu bitácora");
    return summary(entry, placeRef(place), 0);
  });
}

const pageNumber = (value: string | null, fallback: number, max: number, field: string) => {
  if (value === null) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < 1 || number > max) throw invalid(field, "Indica un número válido.");
  return number;
};

export async function getMyTravelLog(db: Db, actor: Actor, query: URLSearchParams) {
  const account = await accountId(db, actor);
  const page = pageNumber(query.get("page"), 1, 2_147_483_647, "page");
  const pageSize = pageNumber(query.get("pageSize"), 20, 50, "pageSize");
  const entries = db.selectFrom("travel_log_entries as e").where("e.account_id", "=", account);
  const [rows, count] = await Promise.all([
    entries.innerJoinLateral(
      () => lastPublishedPlace(db).whereRef("l.id", "=", sql.ref("e.listing_id")).as("place"),
      (join) => join.onTrue(),
    ).selectAll("e").select([
      "place.id as place_id", "place.kind", "place.name", "place.municipality_id", "place.municipality_name",
      sql<string>`e.marked_on::text`.as("marked_on"),
      (eb) => eb.selectFrom("travel_log_photos as p").select((q) => q.fn.countAll<number>().as("count"))
        .whereRef("p.entry_id", "=", "e.id").as("photo_count"),
    ]).orderBy("e.created_at", "desc").orderBy("e.id", "desc").limit(pageSize).offset((page - 1) * pageSize).execute(),
    entries.select((eb) => eb.fn.countAll<number>().as("count")).executeTakeFirstOrThrow(),
  ]);
  const items = rows.map((row) => summary(row, placeRef({ ...row, id: row.place_id }), Number(row.photo_count)));
  return { items, page, pageSize, total: Number(count.count) };
}

function photoView(row: Photo, origin: string): components["schemas"]["TravelLogPhoto"] {
  return {
    id: row.id, contentType: row.content_type, sizeBytes: row.size_bytes, createdAt: row.created_at.toISOString(),
    url: new URL(`/api/v1/me/travel-log/entries/${row.entry_id}/photos/${row.id}`, origin).href,
  };
}

export async function getTravelLogEntry(db: Db, actor: Actor, entryId: string, origin: string) {
  const entry = await ownEntry(db, actor, entryId);
  const photos = await db.selectFrom("travel_log_photos").selectAll().where("entry_id", "=", entryId)
    .orderBy("created_at").orderBy("position").execute();
  return { ...summary(entry, await loadPlace(db, entry.listing_id), photos.length), photos: photos.map((photo) => photoView(photo, origin)) };
}

function confirm(query: URLSearchParams) {
  if (query.getAll("confirmed").length !== 1 || query.get("confirmed") !== "true") throw invalid("confirmed", "Debes confirmar la operación.", "required");
}

export async function drainTravelLogDeletions(db: Db, now: Date, storage: PhotoStorage, paths?: string[]) {
  if (paths?.length === 0) return 0;
  const query = db.selectFrom("travel_log_deletions").selectAll();
  const rows = await (paths ? query.where("pathname", "in", paths) : query).execute();
  let deleted = 0;
  for (const row of rows) {
    try {
      await storage.delete(row.pathname);
      deleted++;
      if (row.retry_until <= now) await db.deleteFrom("travel_log_deletions").where("pathname", "=", row.pathname).execute();
    } catch {
      // La cola conserva el archivo si Blob o la base fallan.
    }
  }
  return deleted;
}

export async function removeTravelLogEntry(db: Db, actor: Actor, entryId: string, query: URLSearchParams, now: Date, storage = getStorage()) {
  const paths = await db.transaction().execute(async (trx) => {
    await ownEntry(trx, actor, entryId, true);
    confirm(query);
    const photos = await trx.selectFrom("travel_log_photo_uploads").select("pathname").where("entry_id", "=", entryId).execute();
    await trx.deleteFrom("travel_log_entries").where("id", "=", entryId).execute();
    return photos.map((photo) => photo.pathname);
  });
  await drainTravelLogDeletions(db, now, storage, paths);
}

async function checkCapacity(db: Db, config: Config, entryId: string, now: Date, size: number, except?: string) {
  const pending = db.selectFrom("travel_log_photo_uploads").where("registered_at", "is", null).where("expires_at", ">", now);
  const reservations = except ? pending.where("id", "!=", except) : pending;
  const photos = db.selectFrom("travel_log_photos");
  const [reserved, saved, reservedBytes, savedBytes] = await Promise.all([
    reservations.where("entry_id", "=", entryId).select((eb) => eb.fn.countAll<number>().as("count")).executeTakeFirstOrThrow(),
    photos.where("entry_id", "=", entryId).select((eb) => eb.fn.countAll<number>().as("count")).executeTakeFirstOrThrow(),
    reservations.select((eb) => eb.fn.sum<number>("declared_size").as("size")).executeTakeFirstOrThrow(),
    photos.select((eb) => eb.fn.sum<number>("size_bytes").as("size")).executeTakeFirstOrThrow(),
  ]);
  const count = Number(reserved.count) + Number(saved.count);
  if (count >= MAX_PHOTOS) throw limit();
  if (Number(reservedBytes.size) + Number(savedBytes.size) + size > config.travelLogQuotaBytes) throw quota();
  return MAX_PHOTOS - count - 1;
}

export async function createTravelLogPhotoUpload(db: Db, config: Config, actor: Actor, entryId: string, raw: unknown, now: Date, storage = getStorage()) {
  const entry = await ownEntry(db, actor, entryId);
  await consumeRateLimit(db, entry.account_id, "travel_log_photo_upload", config.rateLimits.photo_upload!, now);
  const parsed = parsePhotoUpload(raw, MAX_BYTES);
  if (!parsed.ok) throw new AppError("validation_failed", 422, "Datos inválidos", parsed.errors, { detail: parsed.detail });
  return db.transaction().execute(async (trx) => {
    await ownEntry(trx, actor, entryId, true);
    await sql`select pg_advisory_xact_lock(${QUOTA_LOCK})`.execute(trx);
    const { contentType, sizeBytes } = parsed;
    const remainingPhotos = await checkCapacity(trx, config, entryId, now, sizeBytes);
    const uploadId = randomUUID();
    const pathname = `travel-log/${entryId}/${uploadId}.${PHOTO_EXTENSION[contentType]}`;
    const expiresAt = new Date(now.getTime() + PHOTO_UPLOAD_TTL_MS);
    await trx.insertInto("travel_log_photo_uploads").values({ id: uploadId, entry_id: entryId, pathname, content_type: contentType,
      declared_size: sizeBytes, expires_at: expiresAt, registered_at: null }).execute();
    const uploadUrl = await storage.createUploadUrl({ pathname, contentType, maxSizeBytes: sizeBytes, expiresAt });
    return { uploadId, uploadUrl, method: "PUT" as const, expiresAt: expiresAt.toISOString(), maxSizeBytes: sizeBytes, contentType, remainingPhotos };
  });
}

export async function registerTravelLogPhoto(db: Db, config: Config, actor: Actor, entryId: string, raw: unknown, origin: string, now: Date, storage = getStorage()) {
  const result = await db.transaction().execute(async (trx) => {
    await ownEntry(trx, actor, entryId, true);
    const parsed = parsePhotoRegistration(raw);
    if (!parsed.ok) throw new AppError("validation_failed", 422, "Datos inválidos", parsed.errors);
    const upload = await trx.selectFrom("travel_log_photo_uploads").selectAll().where("id", "=", parsed.uploadId).where("entry_id", "=", entryId).executeTakeFirst();
    if (!upload) throw missingUpload();
    if (upload.registered_at) return { photo: await ownPhoto(trx, entryId, upload.id) };
    const file = upload.expires_at > now ? await storage.inspect(upload.pathname) : null;
    try {
      if (!file) throw missingUpload();
      if (file.size > MAX_BYTES) throw new AppError("photo_too_large", 422, "Tamaño de foto", undefined, { detail: "La foto supera los 5 MB." });
      if (file.size < 1 || file.contentType !== upload.content_type || detectImageType(file.firstBytes) !== upload.content_type) {
        throw invalid("uploadId", "El archivo debe ser una imagen JPEG o PNG válida.");
      }
      await sql`select pg_advisory_xact_lock(${QUOTA_LOCK})`.execute(trx);
      await checkCapacity(trx, config, entryId, now, file.size, upload.id);
      const positions = await trx.selectFrom("travel_log_photos").select("position").where("entry_id", "=", entryId).execute();
      const position = [1, 2, 3, 4, 5].find((value) => !positions.some((row) => row.position === value))!;
      const photo = await trx.insertInto("travel_log_photos").values({
        id: upload.id, entry_id: entryId, blob_pathname: upload.pathname, content_type: upload.content_type,
        size_bytes: file.size, position, created_at: now,
      }).returningAll().executeTakeFirstOrThrow();
      await trx.updateTable("travel_log_photo_uploads").set({ registered_at: now }).where("id", "=", upload.id).execute();
      return { photo };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      await trx.deleteFrom("travel_log_photo_uploads").where("id", "=", upload.id).execute();
      return { error, pathname: upload.pathname };
    }
  });
  if (result.error) {
    await drainTravelLogDeletions(db, now, storage, [result.pathname]);
    throw result.error;
  }
  return photoView(result.photo, origin);
}

async function ownPhoto(db: Db, entryId: string, photoId: string) {
  if (!uuid.safeParse(photoId).success) throw missingPhoto();
  const photo = await db.selectFrom("travel_log_photos").selectAll().where("entry_id", "=", entryId)
    .where("id", "=", photoId).executeTakeFirst();
  if (!photo) throw missingPhoto();
  return photo;
}

export async function getTravelLogPhotoPath(db: Db, actor: Actor, entryId: string, photoId: string) {
  await ownEntry(db, actor, entryId);
  return ownPhoto(db, entryId, photoId);
}

export async function removeTravelLogPhoto(db: Db, actor: Actor, entryId: string, photoId: string, query: URLSearchParams, now: Date, storage = getStorage()) {
  const photo = await db.transaction().execute(async (trx) => {
    await ownEntry(trx, actor, entryId, true);
    confirm(query);
    const row = await ownPhoto(trx, entryId, photoId);
    await trx.deleteFrom("travel_log_photo_uploads").where("id", "=", row.id).execute();
    return row;
  });
  await drainTravelLogDeletions(db, now, storage, [photo.blob_pathname]);
}
