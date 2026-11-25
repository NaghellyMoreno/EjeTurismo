# 0018. Coordenadas y recomendaciones dentro de la versión de la ficha; rutas viajeras como entidad del administrador

- **Estado:** Propuesta
- **Fecha:** 2026-11-25
- **Fuente:** sección 3.3; HU-032 a HU-036; D-003, D-005, D-210, D-211, D-212, D-220, D-222, D-226, D-227, D-234; invariantes 1, 2, 3 y 8. Complementa la ADR 0002 y la ADR 0004 sin modificarlas.

## Contexto
Las recomendaciones son parte de la ficha y pasan por la aprobación del administrador (D-210); las coordenadas son opcionales y siguen el mismo flujo, salvo en atractivos, que se publican sin validación (D-212, D-227, D-005). En los dos casos la versión publicada debe seguir visible hasta aprobar la nueva (invariante 3). Las rutas viajeras son itinerarios del administrador con 2 a 10 paradas en orden (D-211, D-222), sin opción de eliminar (D-226), que la eliminación del 31 de enero de 2027 conserva sin las paradas de prestadores, aunque queden con menos de 2 (D-220, D-234).

## Decisión
**Coordenadas (F046).**
- Columnas `latitude` y `longitude` (`double precision`, nulas) en `listing_versions`. CHECK de rango (-90 a 90 y -180 a 180, D-227) que también rechaza `NaN` e infinitos, y CHECK de ambas o ninguna (Inferido, F046). No se limitan al territorio (D-227). Como viven en la versión, el borrador y la publicada son independientes, igual que el resto del contenido (ADR 0004).
- Contrato: `ListingContentInput.coordinates` (objeto con las dos o `null`). Prestador: en `saveListingDraft`; el enlace de Google Maps sigue siendo obligatorio al enviar (D-003). Administrador: en `createListing` de un atractivo, y para atractivos ya creados, `setAttractionCoordinates` (`PUT /api/v1/managed-listings/{listingId}/coordinates`), que cambia la versión publicada del atractivo con confirmación, como las fotos de atractivos (ADR 0009), y deja un `audit_events`. Es la única edición de atractivos publicados de esta entrega (Pendiente 6 de la arquitectura).

**Recomendaciones (F043 a F045).**
- Tabla `listing_version_recommendations (version_id, position, recommended_listing_id)`, con FK a la versión (`CASCADE`) y a la ficha recomendada (`CASCADE`, solo actúa en la eliminación del 31 de enero de 2027). PK `(version_id, position)`; CHECK `position BETWEEN 1 AND 10` (máximo de D-210 en la base); único `(version_id, recommended_listing_id)` (sin repetir). Disparador al insertar: la versión es `draft` de una ficha de prestador; la ficha recomendada no es la propia y tiene versión `published` (D-210).
- Al crear un borrador desde la publicada o la rechazada se copian sus recomendaciones, como las fotos. Al aprobar, la versión publicada nueva lleva las suyas y la anterior pasa a `superseded` con las suyas, así que el visitante nunca ve recomendaciones de una versión no publicada.
- Contrato: `ListingContentInput.recommendedListingIds` (máximo 10, sin repetir). Si el campo no llega, el borrador conserva su lista; si llega, la reemplaza en el orden recibido (Inferido). No se admite en atractivos (422; F043, paso 9). Las respuestas lo muestran como `recommendations` (en `ListingContentView` y en `PublicListingDetail`, este último solo con lugares que siguen publicados). `Review.changedFields` agrega `recommendations` y `coordinates`.
- Separación por negocio (invariante 2): la escritura sigue entrando por `saveListingDraft`, que ya verifica el negocio del actor.

**Rutas viajeras (F040 a F042).**
- Tablas `travel_routes` (`name` ≤ 100, `name_normalized` único, `description` ≤ 1500, `municipality_id` nulo, `created_by_account_id` y `updated_by_account_id` con `SET NULL`, `created_at`, `updated_at`) y `travel_route_stops (travel_route_id, position, listing_id)` con PK `(travel_route_id, position)`, CHECK `position BETWEEN 1 AND 10`, único `(travel_route_id, listing_id)`, FK a la ruta (`CASCADE`) y a la ficha (`CASCADE`).
- El mínimo de 2 paradas se exige solo al guardar (D-234), en el servicio y en una función de la base `app.save_travel_route(...)` que reemplaza las paradas en una sola transacción y rechaza menos de 2. La tabla no lleva una restricción de mínimo, para que la eliminación del 31 de enero de 2027 pueda dejar rutas con 0 o 1 parada (D-220, D-234). El disparador de paradas exige que la ficha tenga versión `published` al insertar.
- Solo el administrador escribe (`createTravelRoute`, `updateTravelRoute`, con `confirmed: true`); cualquier persona con el aviso vigente lee (`listTravelRoutes`, `getTravelRoute`). No hay operación de eliminar (D-226). Cada creación y edición deja un `audit_events` con fecha y administrador (sección 3.12). La respuesta pública no muestra quién creó la ruta.
- Al mostrar una ruta, las paradas se numeran 1, 2, 3… por el orden de `position`, aunque la eliminación del 31 de enero de 2027 haya dejado huecos.

## Alternativas consideradas
| Alternativa | A favor | En contra |
| --- | --- | --- |
| Recomendaciones como columna `uuid[]` en la versión | Una sola columna | Sin FK ni unicidad por elemento; la validación quedaría solo en el servicio |
| Coordenadas en `listings` | Una sola fila | Saltaría el flujo de aprobación e incumpliría el invariante 3 |
| CHECK diferido de 2 a 10 paradas en la base | Regla completa en la base | Rompe la eliminación del 31 de enero de 2027 (D-234) |
| Rutas viajeras como un nuevo `kind` de ficha | Reutiliza versiones | Las rutas no pasan por aprobación ni pertenecen a un negocio; mezclaría reglas distintas |

## Consecuencias
- Más fácil: la aprobación, el rechazo y la versión publicada visible funcionan igual para coordenadas y recomendaciones, sin estados nuevos.
- Más difícil: `saveListingDraft`, `getReview` y la copia del borrador cambian en F043 y en F046, que tocan los mismos archivos; conviene construirlas una después de la otra.
- Las fichas nunca se despublican en esta entrega, así que una recomendación o parada no puede quedar apuntando a una ficha sin versión publicada, salvo por la eliminación del 31 de enero de 2027, que las borra en cascada. Aun así, las lecturas públicas filtran por versión publicada.
