-- F040: rutas viajeras que arma el administrador (HU-032; D-211, D-222, D-226, D-234, D-237, D-245, D-249; ADR 0018).
-- Migración aditiva: solo crea las dos tablas, sus funciones, su disparador y sus permisos. La ruta no es una ficha: no tiene
-- negocio, versiones ni aprobación. `eje_app` solo lee: la única escritura es `app.save_travel_route`, así que no puede borrar
-- rutas (D-226) ni dejarlas con menos de 2 paradas. La eliminación del 31 de enero de 2027 se cumple con las claves foráneas
-- (D-249): las paradas de fichas borradas se van en cascada y los responsables quedan en nulo.
create table app.travel_routes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_normalized text not null,
  description text not null,
  municipality_id uuid references app.municipalities (id),
  created_by_account_id uuid references app.accounts (id) on delete set null,
  updated_by_account_id uuid references app.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint travel_routes_name_normalized_key unique (name_normalized),
  constraint travel_routes_name_check check (btrim(name) <> '' and char_length(name) <= 100),
  constraint travel_routes_description_check check (btrim(description) <> '' and char_length(description) <= 1500)
);

-- Sin mínimo de paradas en la tabla (D-234): la eliminación puede dejar una ruta con 1 o con 0.
create table app.travel_route_stops (
  travel_route_id uuid not null references app.travel_routes (id) on delete cascade,
  position integer not null,
  listing_id uuid not null references app.listings (id) on delete cascade,
  primary key (travel_route_id, position),
  constraint travel_route_stops_listing_key unique (travel_route_id, listing_id),
  constraint travel_route_stops_position_check check (position between 1 and 10)
);
create index travel_route_stops_listing_id_idx on app.travel_route_stops (listing_id);

create function app.travel_route_stops_check_published() returns trigger
language plpgsql
set search_path = app, pg_temp
as $$
begin
  if not exists (select 1 from app.listing_versions v where v.listing_id = new.listing_id and v.status = 'published') then
    raise exception 'stop_not_published' using errcode = 'P0001';
  end if;
  return new;
end
$$;
create trigger travel_route_stops_check_published before insert or update on app.travel_route_stops
  for each row execute function app.travel_route_stops_check_published();

-- Crea (`p_route_id` nulo) o reemplaza la ruta y sus paradas en el orden recibido, en una sola transacción. Rechaza menos de
-- 2 paradas; el máximo, las repetidas y las no publicadas las rechazan las restricciones. Devuelve nulo si la ruta no existe.
create function app.save_travel_route(
  p_route_id uuid,
  p_name text,
  p_name_normalized text,
  p_description text,
  p_municipality_id uuid,
  p_listing_ids uuid[],
  p_actor_account_id uuid,
  p_now timestamptz
) returns uuid
language plpgsql
security definer
set search_path = app, pg_temp
as $$
declare
  route_id uuid;
begin
  if coalesce(cardinality(p_listing_ids), 0) < 2 then
    raise exception 'travel_route_too_few_stops' using errcode = '23514', constraint = 'travel_routes_min_stops';
  end if;
  if p_route_id is null then
    insert into app.travel_routes (name, name_normalized, description, municipality_id, created_by_account_id, updated_by_account_id, created_at, updated_at)
    values (p_name, p_name_normalized, p_description, p_municipality_id, p_actor_account_id, p_actor_account_id, p_now, p_now)
    returning id into route_id;
  else
    -- La actualización bloquea la fila: dos ediciones simultáneas se atienden una tras otra y gana la última.
    update app.travel_routes
       set name = p_name, name_normalized = p_name_normalized, description = p_description, municipality_id = p_municipality_id,
           updated_by_account_id = p_actor_account_id, updated_at = p_now
     where id = p_route_id
    returning id into route_id;
    if route_id is null then
      return null;
    end if;
    delete from app.travel_route_stops s where s.travel_route_id = route_id;
  end if;
  insert into app.travel_route_stops (travel_route_id, position, listing_id)
  select route_id, stop.position, stop.listing_id
    from unnest(p_listing_ids) with ordinality as stop (listing_id, position);
  return route_id;
end
$$;

revoke all on app.travel_routes, app.travel_route_stops from public, anon, authenticated, service_role;
grant select on app.travel_routes, app.travel_route_stops to eje_app;
alter table app.travel_routes enable row level security;
alter table app.travel_route_stops enable row level security;
create policy eje_app_select on app.travel_routes for select to eje_app using (true);
create policy eje_app_select on app.travel_route_stops for select to eje_app using (true);

revoke all on function app.travel_route_stops_check_published() from public, anon, authenticated, service_role;
revoke all on function app.save_travel_route(uuid, text, text, text, uuid, uuid[], uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function app.save_travel_route(uuid, text, text, text, uuid, uuid[], uuid, timestamptz) to eje_app;
