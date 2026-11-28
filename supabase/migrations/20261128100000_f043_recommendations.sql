-- F043: lugares que un prestador recomienda desde su ficha (HU-034; D-210, D-237, D-262; ADR 0018).
-- Migración aditiva: solo crea la tabla, su índice, su disparador y sus permisos. Las recomendaciones son parte de la versión,
-- así que pasan por la misma revisión que el resto de la ficha y la publicada conserva las suyas (invariante 3). Las claves
-- foráneas en cascada cumplen la eliminación del 31 de enero de 2027 sin cambiar su función.
create table app.listing_version_recommendations (
  version_id uuid not null references app.listing_versions (id) on delete cascade,
  position integer not null,
  recommended_listing_id uuid not null references app.listings (id) on delete cascade,
  primary key (version_id, position),
  constraint listing_version_recommendations_listing_key unique (version_id, recommended_listing_id),
  constraint listing_version_recommendations_position_check check (position between 1 and 10)
);
create index listing_version_recommendations_listing_id_idx on app.listing_version_recommendations (recommended_listing_id);

-- Insertar: solo en un borrador de una ficha de prestador, y un lugar distinto de ella con versión publicada. Borrar: solo
-- de un borrador (D-262, P8), salvo la cascada de un borrado, en la que la versión o el lugar ya no existen.
create function app.listing_version_recommendations_guard() returns trigger
language plpgsql
set search_path = app, pg_temp
as $$
declare
  version_status text;
  owner_listing uuid;
  owner_kind text;
begin
  select v.status, l.id, l.kind into version_status, owner_listing, owner_kind
    from app.listing_versions v join app.listings l on l.id = v.listing_id
    where v.id = case when tg_op = 'DELETE' then old.version_id else new.version_id end
    for update of v;
  if tg_op = 'DELETE' then
    if version_status <> 'draft' and exists (select 1 from app.listings l where l.id = old.recommended_listing_id) then
      raise exception 'las recomendaciones solo se cambian en un borrador' using errcode = '23514', constraint = 'listing_version_recommendations_editable_version';
    end if;
    return old;
  end if;
  if version_status is distinct from 'draft' or owner_kind = 'attraction' then
    raise exception 'las recomendaciones solo se cambian en un borrador de prestador' using errcode = '23514', constraint = 'listing_version_recommendations_editable_version';
  end if;
  if new.recommended_listing_id = owner_listing then
    raise exception 'una ficha no puede recomendarse a sí misma' using errcode = '23514', constraint = 'listing_version_recommendations_self';
  end if;
  if not exists (select 1 from app.listing_versions p where p.listing_id = new.recommended_listing_id and p.status = 'published') then
    raise exception 'el lugar recomendado no está publicado' using errcode = '23514', constraint = 'listing_version_recommendations_published';
  end if;
  return new;
end
$$;
create trigger listing_version_recommendations_guard before insert or delete on app.listing_version_recommendations
  for each row execute function app.listing_version_recommendations_guard();

revoke all on app.listing_version_recommendations from public, anon, authenticated, service_role;
grant select, insert, delete on app.listing_version_recommendations to eje_app;
alter table app.listing_version_recommendations enable row level security;
create policy eje_app_select on app.listing_version_recommendations for select to eje_app using (true);
create policy eje_app_insert on app.listing_version_recommendations for insert to eje_app with check (true);
create policy eje_app_delete on app.listing_version_recommendations for delete to eje_app using (true);

revoke all on function app.listing_version_recommendations_guard() from public, anon, authenticated, service_role;
