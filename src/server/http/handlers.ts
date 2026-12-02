import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { components } from "@/shared/api/schema";
import type { Actor } from "@/server/auth/actor";
import { assertConsented } from "@/server/auth/consent-guard";
import { parseAuthorization, verifyInitData } from "@/server/auth/init-data";
import { scheduleDelivery, telegramSender } from "@/server/notifications";
import { runMaintenanceJob, runRetentionJob } from "@/server/jobs";
import { logError } from "@/server/observability/logger";
import { AppError } from "@/server/errors";
import {
  acceptPrivacyNotice,
  approveListingVersion,
  approveProviderRegistration,
  authorizeAdministrator,
  changeInformationRequestStatus,
  createInformationRequest,
  createListing,
  createMunicipality,
  createTravelRoute,
  getTravelRoute,
  listTravelRoutes,
  updateTravelRoute,
  createCatalogItem,
  createPhotoUpload,
  createProviderRegistration,
  getActiveRoles,
  getConsentState,
  getCurrentPrivacyNotice,
  getInformationRequest,
  getManagedListing,
  getMe,
  getMyProviderRegistration,
  getPublishedListing,
  getListingStatusHistory,
  getReview,
  listManagedListings,
  listMapMarkers,
  listMunicipalities,
  listMyBusinessInformationRequests,
  listPendingReviews,
  listPublishedListings,
  listCatalog,
  listProviderRegistrations,
  listRoleGrants,
  rejectListingVersion,
  registerPhoto,
  rejectProviderRegistration,
  removePhoto,
  replyToInformationRequest,
  revokeMyAuthorization,
  revokeRole,
  saveListingDraft,
  setAttractionCoordinates,
  submitListingForReview,
  updateMunicipality,
  renameCatalogItem,
} from "@/server/services";
import type { CatalogKind, ConsentState } from "@/server/services";
import { addTravelLogEntry, createTravelLogPhotoUpload, getMyTravelLog, getTravelLogEntry, getTravelLogPhotoPath,
  registerTravelLogPhoto, removeTravelLogEntry, removeTravelLogPhoto } from "@/server/services/travel-log";
import { getStorage, openPhoto } from "@/server/storage";
import type { Deps } from "./deps";
import { fromError, internalError, json, problem, unauthenticated } from "./problem";

type PrivacyNoticeBody = components["schemas"]["PrivacyNotice"];

// Valida `Authorization: tma <initData>` sin tocar la base (ADR 0003). Devuelve el actor o la respuesta 401.
export function authenticate(request: Request, deps: Deps): Actor | Response {
  const raw = parseAuthorization(request.headers.get("authorization"));
  if (!raw) return unauthenticated();
  const config = deps.config();
  const identity = verifyInitData(raw, config.botToken, config.initDataMaxAgeSeconds, deps.now());
  return identity ?? unauthenticated();
}

async function guarded(event: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    const known = fromError(error);
    if (known) return known;
    logError(event, error);
    return internalError();
  }
}

// GET /api/v1/privacy-notices/current (getCurrentPrivacyNotice): público, no guarda nada.
export function getCurrentPrivacyNoticeHandler(deps: Deps) {
  return () =>
    guarded("privacy_notice.get_failed", async () => {
      const notice = await getCurrentPrivacyNotice(deps.db());
      const body: PrivacyNoticeBody = {
        version: notice.version,
        bodyMarkdown: notice.bodyMarkdown,
        declarationText: notice.declarationText,
        ...(notice.revocationNote ? { revocationNote: notice.revocationNote } : {}),
        publishedAt: notice.publishedAt.toISOString(),
      };
      return json(body);
    });
}

// GET /api/v1/me (getMe): solo lectura.
export function getMeHandler(deps: Deps) {
  return (request: Request) =>
    guarded("me.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await getMe(deps.db(), actor, deps.config()));
    });
}

// Estricto: campos desconocidos se rechazan (ADR 0006). `channel` se acepta pero la API HTTP siempre registra `mini_app`.
const acceptBody = z.strictObject({
  noticeVersion: z.string().min(1),
  accepted: z.literal(true),
  channel: z.enum(["bot", "mini_app"]).optional(),
});

// POST /api/v1/consents (acceptPrivacyNotice). El 401 va antes que el 422.
export function acceptPrivacyNoticeHandler(deps: Deps) {
  return (request: Request) =>
    guarded("consent.accept_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;

      const parsed = acceptBody.safeParse(await request.json().catch(() => undefined));
      if (!parsed.success) {
        const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "body")))];
        return problem(422, "validation_failed", "Revisa los campos marcados.",
          fields.map((field) => ({
            field,
            code: field === "body" ? "invalid_format" : "required",
            message: field === "accepted" ? "Debes aceptar el aviso." : "Revisa este campo.",
          })));
      }
      const me = await acceptPrivacyNotice(deps.db(), actor, { noticeVersion: parsed.data.noticeVersion, channel: "mini_app" }, deps.now(), deps.config());
      return json(me, 201);
    });
}

// Envuelve una operación que exige el aviso vigente aceptado (403 `consent_required`). F001 no lo usa en ninguna ruta:
// lo usarán las funcionalidades siguientes (se prueba sobre una ruta de ejemplo).
export function withConsentGuard(
  deps: Deps,
  handler: (actor: Actor, request: Request) => Promise<Response>,
  load: (actor: Actor) => Promise<ConsentState> = (actor) => getConsentState(deps.db(), actor.telegramUserId),
) {
  return (request: Request) =>
    guarded("consent.guard_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      assertConsented(await load(actor));
      return handler(actor, request);
    });
}

// POST /api/v1/provider-registrations (createProviderRegistration). Orden: 401, 403 `consent_required`,
// 403 `admin_cannot_register_as_provider`, 422, 429 y la inserción (409 o 201); lo aplica el servicio.
export function createProviderRegistrationHandler(deps: Deps) {
  return (request: Request) =>
    guarded("provider_registration.create_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createProviderRegistration(deps.db(), deps.config(), actor, body, deps.now()), 201);
    });
}

// GET /api/v1/provider-registrations/me (getMyProviderRegistration): solo lectura, sin tipo ni número.
export function getMyProviderRegistrationHandler(deps: Deps) {
  return (request: Request) =>
    guarded("provider_registration.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await getMyProviderRegistration(deps.db(), actor));
    });
}

// Guardián de rol `provider` (ADR 0003): 401, 403 `consent_required` y 403 `forbidden`. El rol se lee de `role_grants`
// en cada operación; nunca de la sesión del bot ni de `callback_data`. F002 no lo usa en ninguna ruta de prestador.
export function withProviderGuard(deps: Deps, handler: (actor: Actor, request: Request) => Promise<Response>) {
  return (request: Request) =>
    guarded("provider.guard_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      assertConsented(await getConsentState(deps.db(), actor.telegramUserId));
      if (!(await getActiveRoles(deps.db(), actor.telegramUserId)).includes("provider")) {
        throw new AppError("forbidden", 403, "Sin rol de prestador");
      }
      return handler(actor, request);
    });
}

// GET /api/v1/provider-registrations (listProviderRegistrations): solo administradores. 401, 403 y 422 los aplica el servicio.
export function listProviderRegistrationsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("provider_registration.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const params = new URL(request.url).searchParams;
      const query = { status: params.get("status"), page: params.get("page"), pageSize: params.get("pageSize") };
      return json(await listProviderRegistrations(deps.db(), deps.config(), actor, query));
    });
}

type RegistrationRoute = { params: Promise<{ registrationId: string }> };

// POST .../{registrationId}/approval y .../rejection. Después de responder, `after()` envía el aviso (ADR 0007).
function decisionHandler(deps: Deps, event: string, decide: typeof approveProviderRegistration) {
  return (request: Request, context: RegistrationRoute) =>
    guarded(event, async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { registrationId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      const result = await decide(deps.db(), deps.config(), actor, registrationId, body, deps.now());
      scheduleDelivery(result.notificationIds, {
        db: deps.db,
        now: deps.now,
        send: deps.send ?? telegramSender(deps.config()),
      });
      return json(result.registration);
    });
}

export const approveProviderRegistrationHandler = (deps: Deps) =>
  decisionHandler(deps, "provider_registration.approve_failed", approveProviderRegistration);

export const rejectProviderRegistrationHandler = (deps: Deps) =>
  decisionHandler(deps, "provider_registration.reject_failed", rejectProviderRegistration);

// GET /api/v1/municipalities (listMunicipalities): cualquier cuenta con el aviso vigente (D-039).
export function listMunicipalitiesHandler(deps: Deps) {
  return (request: Request) =>
    guarded("municipality.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listMunicipalities(deps.db(), actor));
    });
}

// POST /api/v1/municipalities (createMunicipality): solo administradores. 403, 422 y 409 los aplica el servicio.
export function createMunicipalityHandler(deps: Deps) {
  return (request: Request) =>
    guarded("municipality.create_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createMunicipality(deps.db(), deps.config(), actor, body, deps.now()), 201);
    });
}

// PATCH /api/v1/municipalities/{municipalityId} (updateMunicipality): solo administradores.
export function updateMunicipalityHandler(deps: Deps) {
  return (request: Request, context: { params: Promise<{ municipalityId: string }> }) =>
    guarded("municipality.update_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { municipalityId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await updateMunicipality(deps.db(), deps.config(), actor, municipalityId, body, deps.now()));
    });
}

// POST /api/v1/role-grants (authorizeAdministrator). Orden (D-108): 401, 403 `consent_required`, 403 `forbidden`, 422,
// 409 `duplicate` y 409 `role_conflict`; los aplica el servicio.
export function authorizeAdministratorHandler(deps: Deps) {
  return (request: Request) =>
    guarded("role_grant.authorize_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await authorizeAdministrator(deps.db(), deps.config(), actor, body, deps.now()), 201);
    });
}

// GET /api/v1/role-grants (listRoleGrants): solo administradores. 401, 403 y 422 los aplica el servicio.
export function listRoleGrantsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("role_grant.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const params = new URL(request.url).searchParams;
      const query = { role: params.get("role"), page: params.get("page"), pageSize: params.get("pageSize") };
      return json(await listRoleGrants(deps.db(), deps.config(), actor, query));
    });
}

// POST /api/v1/consents/revocations (revokeMyAuthorization). Orden: 401, 403 sin cuenta, 422, 409 `principal_admin_protected` y luego `last_admin_protected` (F035).
// Por HTTP el canal siempre es `mini_app`; no exige la versión vigente del aviso (ADR 0005).
export function revokeMyAuthorizationHandler(deps: Deps) {
  return (request: Request) =>
    guarded("consent.revoke_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await revokeMyAuthorization(deps.db(), deps.config(), actor, body, "mini_app", deps.now(), (ids) =>
          scheduleDelivery(ids, { db: deps.db, now: deps.now, send: deps.send ?? telegramSender(deps.config()) }),
        deps.storage?.()),
      );
    });
}

type GrantRoute = { params: Promise<{ grantId: string }> };

// POST /api/v1/role-grants/{grantId}/revocation (revokeRole). Orden (contrato F006, criterio 31): 401, 403, 422, 404, 409.
// No avisa a la persona afectada (D-127).
export function revokeRoleHandler(deps: Deps) {
  return (request: Request, context: GrantRoute) =>
    guarded("role_grant.revoke_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { grantId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await revokeRole(deps.db(), deps.config(), actor, grantId, body, deps.now()));
    });
}

// ---- Listas cerradas (F011) ------------------------------------------------------------------------------------
// GET lee con el aviso vigente (D-039); POST y PATCH son solo del administrador (D-041). Orden de las escrituras:
// 401, 403 `consent_required`, 403 `forbidden`, 422, 404 y 409; lo aplica el servicio.
export function listCatalogHandler(deps: Deps, kind: CatalogKind) {
  return (request: Request) =>
    guarded(`${kind}.list_failed`, async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listCatalog(deps.db(), actor, kind));
    });
}

export function createCatalogItemHandler(deps: Deps, kind: CatalogKind) {
  return (request: Request) =>
    guarded(`${kind}.create_failed`, async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createCatalogItem(deps.db(), deps.config(), actor, kind, body, deps.now()), 201);
    });
}

// `idParam` es el nombre del parámetro de la ruta (categoryId, experienceTypeId, establishmentTypeId).
export function renameCatalogItemHandler<P extends string>(deps: Deps, kind: CatalogKind, idParam: P) {
  return (request: Request, context: { params: Promise<Record<P, string>> }) =>
    guarded(`${kind}.update_failed`, async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const id = (await context.params)[idParam];
      const body: unknown = await request.json().catch(() => undefined);
      return json(await renameCatalogItem(deps.db(), deps.config(), actor, kind, id, body, deps.now()));
    });
}

// ---- Fichas (F012) ---------------------------------------------------------------------------------------------
// POST /api/v1/managed-listings (createListing): atractivo del administrador (F012) o establecimiento del prestador (F013).
// Orden: 401, 403 `consent_required`, 403 `forbidden`, 422, 409 `duplicate`; los aplica el servicio.
export function createListingHandler(deps: Deps) {
  return (request: Request) =>
    guarded("listing.create_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createListing(deps.db(), deps.config(), actor, body, deps.now()), 201);
    });
}

// GET /api/v1/public/listings (listPublishedListings): cualquier cuenta con el aviso vigente (D-039).
export function listPublishedListingsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("listing.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listPublishedListings(deps.db(), actor, new URL(request.url).searchParams));
    });
}

// GET /api/v1/public/map-markers (listMapMarkers, F047): cualquier cuenta con el aviso vigente. No lee parámetros (D-268).
export function listMapMarkersHandler(deps: Deps) {
  return (request: Request) =>
    guarded("listing.map_markers_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listMapMarkers(deps.db(), actor));
    });
}

// GET /api/v1/managed-listings (listManagedListings): prestador (lo suyo) y administrador (desde que se envían).
export function listManagedListingsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("listing.list_managed_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listManagedListings(deps.db(), deps.config(), actor, new URL(request.url).searchParams));
    });
}

type ListingRoute = { params: Promise<{ listingId: string }> };

// GET /api/v1/managed-listings/{listingId} (getManagedListing). Una ficha ajena o inexistente responde 403.
export function getManagedListingHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      return json(await getManagedListing(deps.db(), deps.config(), actor, listingId));
    });
}

// PUT .../draft (saveListingDraft) y POST .../submission (submitListingForReview): solo prestador. Orden: 401, 403
// `consent_required`, 403 `forbidden` (rol o ficha ajena), 409 `invalid_state_transition`, 422 y 409 `duplicate`.
export function saveListingDraftHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing.save_draft_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await saveListingDraft(deps.db(), deps.config(), actor, listingId, body, deps.now()));
    });
}

export function submitListingForReviewHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing.submit_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await submitListingForReview(deps.db(), deps.config(), actor, listingId, body, deps.now()));
    });
}

// PUT .../coordinates (setAttractionCoordinates, F046): solo administrador y solo atractivos. Orden: 401, 403
// `consent_required`, 403 `forbidden`, 404, 403 `forbidden` (no es atractivo) y 422; lo aplica el servicio.
export function setAttractionCoordinatesHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing.set_coordinates_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await setAttractionCoordinates(deps.db(), deps.config(), actor, listingId, body, deps.now()));
    });
}

// ---- Revisión de fichas (F014) ---------------------------------------------------------------------------------
// Solo administradores. Orden: 401, 403 `consent_required`, 403 `forbidden`, 404, 422 y 409; lo aplica el servicio.
export function listPendingReviewsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("review.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listPendingReviews(deps.db(), deps.config(), actor, new URL(request.url).searchParams));
    });
}

// GET .../status-history (F029): solo administrador y solo lectura. Orden: 401, 403 `consent_required`, 403 `forbidden`, 404.
export function getListingStatusHistoryHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing_history.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      return json(await getListingStatusHistory(deps.db(), deps.config(), actor, listingId));
    });
}

type VersionRoute ={ params: Promise<{ versionId: string }> };

export function getReviewHandler(deps: Deps) {
  return (request: Request, context: VersionRoute) =>
    guarded("review.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { versionId } = await context.params;
      return json(await getReview(deps.db(), deps.config(), actor, versionId));
    });
}

// POST .../{versionId}/approval y .../rejection. Después de responder, `after()` envía el aviso al prestador (ADR 0007).
function reviewDecisionHandler(deps: Deps, event: string, decide: typeof approveListingVersion) {
  return (request: Request, context: VersionRoute) =>
    guarded(event, async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { versionId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      const result = await decide(deps.db(), deps.config(), actor, versionId, body, deps.now());
      scheduleDelivery(result.notificationIds, { db: deps.db, now: deps.now, send: deps.send ?? telegramSender(deps.config()) });
      return json(result.listing);
    });
}

export const approveListingVersionHandler = (deps: Deps) => reviewDecisionHandler(deps, "review.approve_failed", approveListingVersion);
export const rejectListingVersionHandler = (deps: Deps) => reviewDecisionHandler(deps, "review.reject_failed", rejectListingVersion);

// ---- Fotografías (F020) -----------------------------------------------------------------------------------------
// Prestador (su borrador) y administrador (atractivos). Orden: 401, 403 `consent_required`, 403 `forbidden`, 409
// `invalid_state_transition`, 422 y 409 de límites; lo aplica el servicio. El almacén sale de `deps.storage` o del entorno.
type VersionPhotoRoute = { params: Promise<{ listingId: string; versionId: string }> };
type PhotoRoute = { params: Promise<{ listingId: string; versionId: string; photoId: string }> };

export function createPhotoUploadHandler(deps: Deps) {
  return (request: Request, context: VersionPhotoRoute) =>
    guarded("photo.upload_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId, versionId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createPhotoUpload(deps.db(), deps.config(), actor, listingId, versionId, body, deps.now(), deps.storage?.()), 201);
    });
}

export function registerPhotoHandler(deps: Deps) {
  return (request: Request, context: VersionPhotoRoute) =>
    guarded("photo.register_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId, versionId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await registerPhoto(deps.db(), deps.config(), actor, listingId, versionId, body, deps.now(), deps.storage?.()), 201);
    });
}

export function removePhotoHandler(deps: Deps) {
  return (request: Request, context: PhotoRoute) =>
    guarded("photo.remove_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId, versionId, photoId } = await context.params;
      await removePhoto(deps.db(), deps.config(), actor, listingId, versionId, photoId, new URL(request.url).searchParams, deps.now(), deps.storage?.());
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    });
}

// GET /api/v1/public/listings/{listingId} (getPublishedListing): cualquier cuenta con el aviso vigente (D-039). 404 sin versión publicada.
export function getPublishedListingHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("listing.get_published_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      return json(await getPublishedListing(deps.db(), actor, listingId, deps.now(), deps.storage?.()));
    });
}

// POST /api/v1/public/listings/{listingId}/information-requests (createInformationRequest, F030): cualquier cuenta con el aviso
// vigente (D-039, D-183). Orden: 401, 403 `consent_required`, 429, 422, 404 y 409; lo aplica el servicio. El negocio sale de la ficha.
export function createInformationRequestHandler(deps: Deps) {
  return (request: Request, context: ListingRoute) =>
    guarded("information_request.create_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { listingId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      const receipt = await createInformationRequest(deps.db(), deps.config(), actor, listingId, body, deps.now(), (ids) =>
        scheduleDelivery(ids, { db: deps.db, now: deps.now, send: deps.send ?? telegramSender(deps.config()) }),
      );
      return json(receipt, 201);
    });
}

// ---- Solicitudes del prestador (F032) ---------------------------------------------------------------------------
// Solo el prestador dueño del negocio. Orden: 401, 403 (aviso, rol, solicitud ajena, inexistente o con id mal formado), 422 y 409;
// lo aplica el servicio, que lee el rol de la base en cada llamada.
type RequestRoute = { params: Promise<{ requestId: string }> };

export function listMyBusinessInformationRequestsHandler(deps: Deps) {
  return (request: Request) =>
    guarded("information_request.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listMyBusinessInformationRequests(deps.db(), actor, new URL(request.url).searchParams));
    });
}

export function getInformationRequestHandler(deps: Deps) {
  return (request: Request, context: RequestRoute) =>
    guarded("information_request.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { requestId } = await context.params;
      return json(await getInformationRequest(deps.db(), actor, requestId));
    });
}

// Después de responder, `after()` envía la respuesta al visitante (ADR 0007); un fallo de envío no deshace nada.
export function replyToInformationRequestHandler(deps: Deps) {
  return (request: Request, context: RequestRoute) =>
    guarded("information_request.reply_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { requestId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      const reply = await replyToInformationRequest(deps.db(), actor, requestId, body, deps.now(), (ids) =>
        scheduleDelivery(ids, { db: deps.db, now: deps.now, send: deps.send ?? telegramSender(deps.config()) }),
      );
      return json(reply, 201);
    });
}

export function changeInformationRequestStatusHandler(deps: Deps) {
  return (request: Request, context: RequestRoute) =>
    guarded("information_request.change_status_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { requestId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await changeInformationRequestStatus(deps.db(), actor, requestId, body, deps.now()));
    });
}

// ---- Rutas viajeras (F040) -------------------------------------------------------------------------------------
// GET lee con el aviso vigente; POST y PUT son solo del administrador (D-211). No hay operación para eliminar (D-226).
// Orden de las escrituras: 401, 403 `consent_required`, 403 `forbidden`, 422, 404 y 409; lo aplica el servicio.
type TravelRouteRoute = { params: Promise<{ travelRouteId: string }> };

export function listTravelRoutesHandler(deps: Deps) {
  return (request: Request) =>
    guarded("travel_route.list_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      return json(await listTravelRoutes(deps.db(), actor, new URL(request.url).searchParams));
    });
}

export function createTravelRouteHandler(deps: Deps) {
  return (request: Request) =>
    guarded("travel_route.create_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await createTravelRoute(deps.db(), deps.config(), actor, body, deps.now()), 201);
    });
}

export function getTravelRouteHandler(deps: Deps) {
  return (request: Request, context: TravelRouteRoute) =>
    guarded("travel_route.get_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { travelRouteId } = await context.params;
      return json(await getTravelRoute(deps.db(), actor, travelRouteId));
    });
}

export function updateTravelRouteHandler(deps: Deps) {
  return (request: Request, context: TravelRouteRoute) =>
    guarded("travel_route.update_failed", async () => {
      const actor = authenticate(request, deps);
      if (actor instanceof Response) return actor;
      const { travelRouteId } = await context.params;
      const body: unknown = await request.json().catch(() => undefined);
      return json(await updateTravelRoute(deps.db(), deps.config(), actor, travelRouteId, body, deps.now()));
    });
}

// Tareas programadas (`Authorization: Bearer <CRON_SECRET>`, ADR 0007). Si el secreto no está definido, se niega todo (falla cerrado).
function isCronAuthorized(request: Request, deps: Deps): boolean {
  const secret = (deps.cronSecret ? deps.cronSecret() : process.env.CRON_SECRET) ?? "";
  const match = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "");
  if (!secret || !match) return false;
  const given = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// GET /api/v1/internal/cron/retention (runRetentionJob): eliminación del 31 de enero de 2027 (D-043).
export function runRetentionJobHandler(deps: Deps) {
  return (request: Request) =>
    guarded("job.retention_failed", async () => {
      if (!isCronAuthorized(request, deps)) return unauthenticated();
      return json(await runRetentionJob(deps.db(), deps.now(), deps.storage?.()));
    });
}

// GET /api/v1/internal/cron/maintenance (runMaintenanceJob): borra de Blob los archivos sin referencia.
export function runMaintenanceJobHandler(deps: Deps) {
  return (request: Request) =>
    guarded("job.maintenance_failed", async () => {
      if (!isCronAuthorized(request, deps)) return unauthenticated();
      return json(await runMaintenanceJob(deps.db(), deps.now(), deps.storage?.()));
    });
}

// Bitácora privada (F049–F051). El servicio comprueba consentimiento y pertenencia en cada operación.
type TravelLogRoute = { params?: Promise<{ entryId?: string; photoId?: string }> };
type TravelLogCall = (request: Request, actor: Actor, params: { entryId: string; photoId?: string }) => Promise<Response>;

const travelLogHandler = (deps: Deps, call: TravelLogCall) => (request: Request, context?: TravelLogRoute) =>
  guarded("travel_log.request_failed", async () => {
    const actor = authenticate(request, deps);
    if (actor instanceof Response) return actor;
    const { entryId = "", photoId } = await context?.params ?? {};
    return call(request, actor, { entryId, photoId });
  });

export const getMyTravelLogHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor) =>
  json(await getMyTravelLog(deps.db(), actor, new URL(request.url).searchParams)));

export const addTravelLogEntryHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor) =>
  json(await addTravelLogEntry(deps.db(), actor, await request.json().catch(() => undefined), deps.now()), 201));

export const getTravelLogEntryHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor, { entryId }) =>
  json(await getTravelLogEntry(deps.db(), actor, entryId, deps.config().appBaseUrl ?? request.url)));

export const removeTravelLogEntryHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor, { entryId }) => {
  await removeTravelLogEntry(deps.db(), actor, entryId, new URL(request.url).searchParams, deps.now(), deps.storage?.());
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});

export const createTravelLogPhotoUploadHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor, { entryId }) =>
  json(await createTravelLogPhotoUpload(deps.db(), deps.config(), actor, entryId, await request.json().catch(() => undefined), deps.now(), deps.storage?.()), 201));

export const registerTravelLogPhotoHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor, { entryId }) =>
  json(await registerTravelLogPhoto(deps.db(), deps.config(), actor, entryId, await request.json().catch(() => undefined), deps.config().appBaseUrl ?? request.url, deps.now(), deps.storage?.()), 201));

export const getTravelLogPhotoHandler = (deps: Deps) => travelLogHandler(deps, async (_request, actor, { entryId, photoId }) => {
  const photo = await getTravelLogPhotoPath(deps.db(), actor, entryId, photoId ?? "");
  const storage = deps.storage?.() ?? getStorage();
  const signed = await storage.createReadUrl(photo.blob_pathname, new Date(deps.now().getTime() + 60_000));
  const file = await openPhoto(signed);
  return new Response(file.body as BodyInit, {
    headers: { "Cache-Control": "private, no-store", "Content-Type": photo.content_type, "X-Content-Type-Options": "nosniff" },
  });
});

export const removeTravelLogPhotoHandler = (deps: Deps) => travelLogHandler(deps, async (request, actor, { entryId, photoId }) => {
  await removeTravelLogPhoto(deps.db(), actor, entryId, photoId ?? "", new URL(request.url).searchParams, deps.now(), deps.storage?.());
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
});
