create table app.travel_log_entries (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references app.accounts(id) on delete cascade,
  listing_id uuid not null references app.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  marked_on date generated always as ((created_at at time zone 'America/Bogota')::date) stored,
  unique (account_id, listing_id)
);
create index on app.travel_log_entries (listing_id);
create index on app.travel_log_entries (account_id, created_at desc, id desc);

create table app.travel_log_photo_uploads (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references app.travel_log_entries(id) on delete cascade,
  pathname text not null unique check (pathname like 'travel-log/%'),
  content_type text not null check (content_type in ('image/jpeg', 'image/png')),
  declared_size integer not null check (declared_size between 1 and 5000000),
  expires_at timestamptz not null,
  registered_at timestamptz,
  unique (id, entry_id, pathname, content_type)
);
create index on app.travel_log_photo_uploads (entry_id);
create index on app.travel_log_photo_uploads (expires_at) where registered_at is null;

create table app.travel_log_photos (
  id uuid primary key,
  entry_id uuid not null references app.travel_log_entries(id) on delete cascade,
  blob_pathname text not null unique check (blob_pathname like 'travel-log/%'),
  content_type text not null check (content_type in ('image/jpeg', 'image/png')),
  size_bytes integer not null check (size_bytes between 1 and 5000000),
  position integer not null check (position between 1 and 5),
  created_at timestamptz not null default now(),
  unique (entry_id, position),
  foreign key (id, entry_id, blob_pathname, content_type) references app.travel_log_photo_uploads(id, entry_id, pathname, content_type) on delete cascade
);

create table app.travel_log_deletions (
  pathname text primary key,
  retry_until timestamptz not null
);

alter table app.travel_log_entries enable row level security;
alter table app.travel_log_photo_uploads enable row level security;
alter table app.travel_log_photos enable row level security;
alter table app.travel_log_deletions enable row level security;
revoke all on app.travel_log_entries, app.travel_log_photo_uploads, app.travel_log_photos, app.travel_log_deletions from public, anon, authenticated, service_role;
grant select, delete on app.travel_log_entries to eje_app;
grant insert (account_id, listing_id, created_at), update (id) on app.travel_log_entries to eje_app;
grant select, insert, update (registered_at), delete on app.travel_log_photo_uploads to eje_app;
grant select, insert on app.travel_log_photos to eje_app;
grant select, delete on app.travel_log_deletions to eje_app;
create policy travel_log_entries_app on app.travel_log_entries to eje_app using (true) with check (true);
create policy travel_log_photo_uploads_app on app.travel_log_photo_uploads to eje_app using (true) with check (true);
create policy travel_log_photos_app on app.travel_log_photos to eje_app using (true) with check (true);
create policy travel_log_deletions_app on app.travel_log_deletions to eje_app using (true);

create function app.queue_travel_log_deletion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.travel_log_deletions (pathname, retry_until) values (old.pathname, old.expires_at)
  on conflict (pathname) do nothing;
  return old;
end;
$$;
revoke all on function app.queue_travel_log_deletion() from public, anon, authenticated, service_role;
create trigger queue_travel_log_deletion after delete on app.travel_log_photo_uploads
for each row execute function app.queue_travel_log_deletion();


create function app.check_travel_log_listing() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform id from app.listing_versions
    where listing_id = new.listing_id and status = 'published' for share;
  if not found then
    raise check_violation using message = 'La bitácora exige una ficha publicada';
  end if;
  return new;
end;
$$;
revoke all on function app.check_travel_log_listing() from public, anon, authenticated, service_role;
create trigger check_travel_log_listing before insert on app.travel_log_entries
for each row execute function app.check_travel_log_listing();

create or replace function app.purge_personal_data_at(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  settings app.retention_settings%rowtype;
  provider_versions uuid[];
  deleted jsonb := '{}'::jsonb;
  n bigint;
  pending_uploads bigint;
begin
  select * into settings from app.retention_settings where id for update;
  if settings.executed_at is not null then
    return jsonb_build_object('executed', false, 'skippedReason', 'retention_already_executed', 'deleted', deleted);
  end if;
  if (p_now at time zone 'America/Bogota')::date < settings.deadline then
    return jsonb_build_object('executed', false, 'skippedReason', 'retention_deadline_not_reached', 'deleted', deleted);
  end if;

  select coalesce(array_agg(v.id), '{}') into provider_versions
    from app.listing_versions v join app.listings l on l.id = v.listing_id
    where l.kind <> 'attraction';

  -- La guarda de fotos solo admite cambios en versiones editables; la eliminación la suspende dentro de esta transacción.
  alter table app.listing_photos disable trigger listing_photos_guard;

  -- Borrar primero la bitácora registra los archivos privados pendientes en la misma transacción.
  with removed as (delete from app.travel_log_photo_uploads returning registered_at)
  select count(*) filter (where registered_at is not null), count(*) filter (where registered_at is null)
    into n, pending_uploads from removed;
  deleted := deleted || jsonb_build_object('travel_log_photos', n, 'travel_log_photo_uploads', pending_uploads);
  delete from app.travel_log_entries;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('travel_log_entries', n);
  delete from app.travel_route_stops using app.listings
    where listing_id = app.listings.id and app.listings.kind <> 'attraction';
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('travel_route_stops', n);

  delete from app.information_request_replies;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('information_request_replies', n);
  delete from app.information_request_status_events;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('information_request_status_events', n);
  delete from app.information_requests;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('information_requests', n);
  delete from app.listing_status_events;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('listing_status_events', n);
  delete from app.listing_photos where version_id = any (provider_versions);
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('listing_photos', n);
  delete from app.photo_uploads where version_id = any (provider_versions);
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('photo_uploads', n);
  delete from app.listing_versions where id = any (provider_versions);
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('listing_versions', n);
  delete from app.listings where kind <> 'attraction';
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('listings', n);
  delete from app.businesses;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('businesses', n);
  delete from app.role_grants;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('role_grants', n);
  delete from app.provider_registrations;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('provider_registrations', n);
  delete from app.consent_events;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('consent_events', n);
  delete from app.audit_events;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('audit_events', n);
  delete from app.notification_outbox;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('notification_outbox', n);
  delete from app.processed_updates;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('processed_updates', n);
  delete from app.bot_sessions;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('bot_sessions', n);
  delete from app.rate_limit_counters;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('rate_limit_counters', n);
  -- Los responsables de lo conservado (municipios, listas, atractivos, subidas) quedan en nulo por sus claves foráneas.
  delete from app.accounts;
  get diagnostics n = row_count; deleted := deleted || jsonb_build_object('accounts', n);

  alter table app.listing_photos enable trigger listing_photos_guard;
  update app.retention_settings set executed_at = p_now where id;
  return jsonb_build_object('executed', true, 'skippedReason', null, 'deleted', deleted);
end;
$$;
