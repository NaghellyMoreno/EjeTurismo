import type { ColumnType, Generated } from "kysely";

// Tipos del esquema `app`, escritos a mano mientras no se genere con kysely-codegen (ADR 0013). pg devuelve bigint como texto.
type Timestamp = ColumnType<Date, Date | string, Date | string>;
type DefaultedTimestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type Channel = "bot" | "mini_app";

export interface PrivacyNoticeVersionsTable {
  version: string;
  body_markdown: string;
  declaration_text: string;
  revocation_note: string | null;
  published_at: DefaultedTimestamp;
  is_current: boolean;
}

export interface AccountsTable {
  id: Generated<string>;
  telegram_user_id: ColumnType<string, string | number | bigint, string | number | bigint>;
  telegram_display_name: string | null;
  consent_notice_version: string;
  consent_accepted_at: Timestamp;
  consent_channel: Channel;
  created_at: DefaultedTimestamp;
}

export interface ConsentEventsTable {
  id: Generated<string>;
  event: "accepted" | "revoked";
  channel: Channel;
  notice_version: string;
  occurred_at: DefaultedTimestamp;
}

export interface ProcessedUpdatesTable {
  update_id: ColumnType<string, string | number | bigint, never>;
  received_at: ColumnType<Date, Date | string | undefined, never>;
}

export interface BotSessionsTable {
  account_id: string;
  data: unknown;
  updated_at: DefaultedTimestamp;
}

export interface RateLimitCountersTable {
  account_id: string;
  action: string;
  window_start: Timestamp;
  count: number;
}

export type IdentityDocumentTypeColumn = "CC" | "CE" | "PPT" | "PA";
export type ProviderRegistrationStatusColumn = "pending" | "approved" | "rejected";

export interface ProviderRegistrationsTable {
  id: Generated<string>;
  account_id: string;
  identity_document_type: IdentityDocumentTypeColumn;
  identity_number_encrypted: Buffer;
  identity_number_hash: Buffer;
  status: Generated<ProviderRegistrationStatusColumn>;
  created_at: DefaultedTimestamp;
  decided_at: Timestamp | null;
  decided_by_account_id: string | null;
  rejection_reason: string | null;
}

export interface RoleGrantsTable {
  id: Generated<string>;
  telegram_user_id: ColumnType<string, string | number | bigint, string | number | bigint>;
  role: "admin" | "provider";
  is_principal: boolean;
  provider_registration_id: string | null;
  granted_by_account_id: string | null;
  granted_at: DefaultedTimestamp;
  revoked_at: Timestamp | null;
  revoked_by_account_id: string | null;
}

export interface AuditEventsTable {
  id: Generated<string>;
  occurred_at: DefaultedTimestamp;
  actor_account_id: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: ColumnType<unknown, string | undefined, never>;
}

export interface NotificationOutboxTable {
  id: Generated<string>;
  recipient_telegram_user_id: ColumnType<string, string | number | bigint, string | number | bigint>;
  template: string;
  payload: ColumnType<unknown, string | undefined, never>;
  status: Generated<"pending" | "sent" | "failed">;
  attempts: Generated<number>;
  next_attempt_at: Timestamp | null;
  created_at: DefaultedTimestamp;
  sent_at: Timestamp | null;
}

export interface MunicipalitiesTable {
  id: Generated<string>;
  name: string;
  name_normalized: string;
  department: string;
  general_info: string | null;
  zone: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: DefaultedTimestamp;
  updated_at: DefaultedTimestamp;
}

interface CatalogColumns {
  id: Generated<string>;
  name: string;
  name_normalized: string;
  created_by_account_id: string | null;
  created_at: DefaultedTimestamp;
  updated_by_account_id: string | null;
  updated_at: DefaultedTimestamp;
}

export type CategoriesTable = CatalogColumns;

// `is_gastronomic` solo lo fija la semilla (ADR 0004, 0011): la aplicación no puede escribirla.
export interface TypeCatalogTable extends CatalogColumns {
  is_gastronomic: ColumnType<boolean, never, never>;
}

export type ListingKindValue = "attraction" | "establishment" | "route_experience";
export type ListingVersionStatusValue = "draft" | "pending" | "published" | "rejected" | "superseded";

export interface BusinessesTable {
  id: Generated<string>;
  provider_account_id: string | null;
  owner_removed_at: Timestamp | null;
  created_at: DefaultedTimestamp;
}

export interface InformationRequestsTable {
  id: Generated<string>;
  listing_id: string;
  business_id: string;
  visitor_account_id: string;
  requester_name: string;
  interest_date: ColumnType<Date | string, string, never>;
  party_size: number;
  message: string;
  status: Generated<"new" | "attended" | "closed">;
  created_at: DefaultedTimestamp;
  updated_at: DefaultedTimestamp;
}

export interface InformationRequestRepliesTable {
  id: Generated<string>;
  request_id: string;
  body: string;
  sent_by_account_id: string | null;
  sent_at: DefaultedTimestamp;
}

// Solo lo escribe el disparador de estado de `information_requests`; la aplicación únicamente lo lee.
export interface InformationRequestStatusEventsTable {
  id: Generated<number>;
  request_id: string;
  from_status: "new" | "attended";
  to_status: "attended" | "closed";
  actor_account_id: string | null;
  occurred_at: Timestamp;
}

export interface ListingsTable {
  id: Generated<string>;
  kind: ListingKindValue;
  business_id: string | null;
  created_by_account_id: string | null;
  created_at: DefaultedTimestamp;
}

export interface ListingVersionsTable {
  id: Generated<string>;
  listing_id: string;
  version_number: number;
  status: ListingVersionStatusValue;
  name: string;
  name_normalized: string;
  municipality_id: string;
  category_id: string | null;
  establishment_type_id: string | null;
  experience_type_id: string | null;
  description: string | null;
  schedule: string | null;
  contact: string | null;
  maps_url: string | null;
  guides_info: string | null;
  latitude: number | null; // F046: las dos o ninguna
  longitude: number | null;
  third_party_declared_at: Timestamp | null;
  submitted_at: Timestamp | null;
  submitted_by: string | null;
  decided_at: Timestamp | null;
  decided_by: string | null;
  rejection_reason: string | null;
  created_at: DefaultedTimestamp;
  updated_at: DefaultedTimestamp;
}

// Solo la escribe el disparador de `listing_versions`; la aplicación la lee.
export interface ListingStatusEventsTable {
  id: Generated<number>;
  listing_id: string;
  version_id: string;
  from_status: string | null;
  to_status: string;
  actor_account_id: string | null;
  actor_role: "provider" | "admin" | "system";
  reason: string | null;
  occurred_at: DefaultedTimestamp;
}

export type PhotoContentType = "image/jpeg" | "image/png";

// F020: la versión se bloquea y se validan sus límites en el disparador (migración f020_photos).
export interface ListingPhotosTable {
  id: Generated<string>;
  version_id: string;
  blob_pathname: string;
  content_type: PhotoContentType;
  size_bytes: number;
  position: number;
  telegram_file_id: ColumnType<string | null, string | null | undefined, string | null>;
  uploaded_by: string | null;
  created_at: DefaultedTimestamp;
}

export interface PhotoUploadsTable {
  id: Generated<string>;
  version_id: string;
  requested_by_account_id: string | null;
  pathname: string;
  declared_size: number;
  content_type: PhotoContentType;
  expires_at: Timestamp;
  registered_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  created_at: DefaultedTimestamp;
}

// F040: solo las escribe `app.save_travel_route`; la aplicación las lee.
export interface TravelRoutesTable {
  id: Generated<string>;
  name: string;
  name_normalized: string;
  description: string;
  municipality_id: string | null;
  created_by_account_id: string | null;
  updated_by_account_id: string | null;
  created_at: DefaultedTimestamp;
  updated_at: DefaultedTimestamp;
}

export interface TravelRouteStopsTable {
  travel_route_id: string;
  position: number;
  listing_id: string;
}

// F043: lugares recomendados por una versión de una ficha de prestador, en orden. Solo se cambian en un borrador.
export interface ListingVersionRecommendationsTable {
  version_id: string;
  position: number;
  recommended_listing_id: string;
}

export interface TravelLogEntriesTable {
  id: Generated<string>;
  account_id: string;
  listing_id: string;
  created_at: DefaultedTimestamp;
  marked_on: ColumnType<string, never, never>;
}

export interface TravelLogPhotoUploadsTable {
  id: string;
  entry_id: string;
  pathname: string;
  content_type: "image/jpeg" | "image/png";
  declared_size: number;
  expires_at: Timestamp;
  registered_at: Timestamp | null;
}

export interface TravelLogPhotosTable {
  id: string;
  entry_id: string;
  blob_pathname: string;
  content_type: "image/jpeg" | "image/png";
  size_bytes: number;
  position: number;
  created_at: DefaultedTimestamp;
}

export interface TravelLogDeletionsTable {
  pathname: string;
  retry_until: Timestamp;
}

export interface Database {
  privacy_notice_versions: PrivacyNoticeVersionsTable;
  accounts: AccountsTable;
  consent_events: ConsentEventsTable;
  processed_updates: ProcessedUpdatesTable;
  bot_sessions: BotSessionsTable;
  rate_limit_counters: RateLimitCountersTable;
  provider_registrations: ProviderRegistrationsTable;
  role_grants: RoleGrantsTable;
  audit_events: AuditEventsTable;
  notification_outbox: NotificationOutboxTable;
  municipalities: MunicipalitiesTable;
  categories: CategoriesTable;
  experience_types: TypeCatalogTable;
  establishment_types: TypeCatalogTable;
  businesses: BusinessesTable;
  information_requests: InformationRequestsTable;
  information_request_replies: InformationRequestRepliesTable;
  information_request_status_events: InformationRequestStatusEventsTable;
  listings: ListingsTable;
  listing_versions: ListingVersionsTable;
  listing_status_events: ListingStatusEventsTable;
  listing_photos: ListingPhotosTable;
  listing_version_recommendations: ListingVersionRecommendationsTable;
  photo_uploads: PhotoUploadsTable;
  travel_log_entries: TravelLogEntriesTable;
  travel_log_photo_uploads: TravelLogPhotoUploadsTable;
  travel_log_photos: TravelLogPhotosTable;
  travel_log_deletions: TravelLogDeletionsTable;
  travel_routes: TravelRoutesTable;
  travel_route_stops: TravelRouteStopsTable;
}
