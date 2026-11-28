-- F046: coordenadas de una ficha (HU-036; D-003, D-212, D-227, D-257; ADR 0018).
-- Migración aditiva: dos columnas nulas en la versión, sus restricciones y el permiso de actualización de `eje_app`.
-- En PostgreSQL `NaN` es mayor que cualquier número, así que el rango también rechaza `NaN` e infinitos.
-- Sin disparador nuevo (P8): que en una ficha de prestador publicada no se cambien lo garantiza el servicio.
alter table app.listing_versions
  add column latitude double precision,
  add column longitude double precision,
  add constraint listing_versions_latitude_check check (latitude between -90 and 90),
  add constraint listing_versions_longitude_check check (longitude between -180 and 180),
  add constraint listing_versions_coordinates_pair_check check ((latitude is null) = (longitude is null));

grant update (latitude, longitude) on app.listing_versions to eje_app;
