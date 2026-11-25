# Revisión de preparación para la implementación

## Ampliación del visitante (revisión del 2026-11-25)

- **Fecha:** 2026-11-25
- **Iteración:** 1 (ampliación HU-031 a HU-042, F039 a F054; máximo 3). La revisión base cerró en la iteración 3 con PASS (ver más abajo).
- **Veredicto:** CONCERNS

Nota: en este informe, "registro de decisiones" es el archivo de decisiones congeladas del proyecto (D-001 a D-241).

### Resumen
La ampliación se puede construir. Las 12 historias tienen funcionalidad, las 16 funcionalidades tienen pasos verificables y aparecen en las dos tablas de trazabilidad, y las 13 operaciones nuevas de `api/openapi.yaml` 0.4.0 declaran `x-roles` (y `x-ownership` las de la bitácora). Cada operación sirve a una funcionalidad. Nada contradice el contexto ni las decisiones congeladas, y nada de lo que el contexto deja fuera de alcance se coló. D-030 no se revive: el marcador no abre el detalle (D-219), y ni el mapa ni la bitácora tienen filtros. Cada invariante y cada RNF nuevo (RNF-024 a RNF-028) tiene un mecanismo en la arquitectura.

No hay hallazgos críticos. Hay 3 mayores:
- La línea base está en rojo y D-241 no autoriza todo lo que hace falta para ponerla en verde.
- El recorte de D-228 deja cabos sueltos: el aviso v4, la cuota de D-216 y la parte de rutas de F054.
- No está definida la entrada a varias pantallas nuevas de la Mini App para el prestador y el administrador.

Los 9 menores son, sobre todo, desfases documentales: D-231 a D-240 ya resolvieron A13 a A17 y los Pendientes 8 a 11, pero varios documentos siguen marcándolos como Inferido o Pendiente. Este informe los señala y no los reabre.

### Hallazgos
| ID | Severidad | Archivo y sección | Problema | Bloquea | Responsable |
| --- | --- | --- | --- | --- | --- |
| A-M1 | Mayor | `progress.md`, última línea (2026-11-25, D-241); registro de decisiones, D-241; `docs/03-arquitectura.md`, "Riesgos técnicos" (filas de `listing-edit-published`, cobertura de rutas y guardas) | La línea base no está en verde. `pnpm typecheck` falla en `src/bot/review.ts` porque `Review.changedFields` ahora incluye `coordinates` y `recommendations` y esas dos claves no tienen etiqueta, así que `./init.sh` no termina. Vitest marca 2291 de 2298: fallan 5 pruebas del aviso (los documentos ya están en la v4 y la semilla sigue en la v3), `role-routes-structure` (3 operaciones de administrador sin ruta) y `listing-edit-published`, criterio 12. D-241 solo autoriza 3 guardas. "Riesgos técnicos" no menciona ni las 5 pruebas del aviso ni el error de tipos. Según CLAUDE.md ("Flujo"), cada sesión de código empieza con `./init.sh`, y fuera de lo autorizado el developer debe detenerse | El inicio de F039 y, con él, de F039 a F054 | orchestrator (lleva la decisión a la usuaria); architect (completa "Riesgos técnicos"); developer (aplica lo autorizado) |
| A-M2 | Mayor | `docs/02-requisitos.md`, "Reparto de la ampliación" (recorte, D-228); `docs/03-arquitectura.md`, "Orden y dependencias de la ampliación"; `feature_list.json`, F052, F053 y F054; `docs/05-aviso-privacidad.md`, apartados 2, 3, 4, 5, 9, 12 y 2.2 | D-228 dice qué se recorta, pero no qué pasa con lo que depende del recorte. (a) El aviso v4 (D-229, congelado) describe la bitácora y "Cerca de mí", y el mapa (F047) necesita la v4 porque solo esa versión nombra a OpenStreetMap (apartado 5, D-223). Si se recorta la bitácora, el aviso publicado describiría tratamientos que no existen. (b) Los textos de revocación de D-232 (F053) mencionan la bitácora. (c) La cuota de 600 MB para fotos de fichas (D-216) solo la aplica F052, que entra en el recorte. (d) F054, pasos 3 y 4, verifica D-220 y D-234 sobre las rutas viajeras (F040), que no se recortan: si F054 sale, nadie lo verifica. (e) No hay una fecha ni un criterio para decidir el recorte | La publicación de F039 en producción; la verificación de D-220 y D-234 para F040; D-216 para F020 | La usuaria decide; el orchestrator lo registra; el product-manager ajusta los pasos |
| A-M3 | Mayor | `docs/03-arquitectura.md`, "Pantallas" (notas de D-206 y de la ampliación, M14, M16, M17 y M18), "Matriz de permisos" (filas del mapa y de la bitácora) y Pendiente 11; registro de decisiones, D-240; `docs/02-requisitos.md`, HU-039, criterio 7 | D-240 pone el mapa y la bitácora en el inicio y en la barra inferior **del visitante**. Pero la matriz y HU-039 (criterio 7) se los dan también al prestador y al administrador, y no se dice por dónde entran ellos a M14, M17 y M18. Tampoco está definida la entrada del administrador a M16 (rutas viajeras), que F040, paso 1, necesita para "abrir en la Mini App el formulario de ruta viajera". El developer tendría que suponer la navegación de dos roles | F040 (paso 1); F047, F049 y F050 para el prestador y el administrador; F053, pasos 6 y 7 | architect (propone); la usuaria aprueba, por ejemplo, en el contrato de F040 |
| A-m1 | Menor | `docs/03-arquitectura.md`: encabezado ("A13 a A17 figuran como Pendiente en requisitos..."), "Pendientes" 8 a 11 y la frase "el Pendiente 9 bloquea el cierre de F047", la fila de OpenStreetMap en "Seguridad", la fila de Teselas en "Riesgos técnicos", la nota de M05 ("Pendiente 11") y `rate_limit_counters` ("Pendiente 6"). `api/openapi.yaml`: `TravelRouteInput.description` ("Inferido; Pendiente 10"), `TravelRouteInput.name` y `stopListingIds`, `createTravelRoute`, `listTravelRoutes`, `addTravelLogEntry` y `revokeMyAuthorization` (marcados como Inferido). `docs/adr/0017` (tabla de condiciones, "Pendiente 9"), `0018` y `0021` (marcados como Inferido). `feature_list.json`: F040, F041 y F053 (marcados como Inferido) | Desfase documental, que no reabre nada. D-237 aprueba las reglas del Pendiente 8, entre ellas 30 enlaces de subida por hora y cuenta; D-238 cierra el Pendiente 9; D-239, el 10; y D-240, el 11. Los documentos los siguen tratando como Inferido o Pendiente. Así, la arquitectura dice que F047 no puede cerrar en QA por el Pendiente 9, aunque ya está resuelto | Ninguna, aunque QA podría retener F047 | architect (03, contrato y ADR); product-manager (`feature_list.json`) |
| A-m2 | Menor | `docs/03-arquitectura.md`: encabezado ("35 funcionalidades", "D-001 a D-064"), `privacy_notice_versions` ("versión vigente 2026-11-v3"), "Riesgos técnicos" ("35 funcionalidades hasta el 26 de noviembre de 2026 (D-026)" y "Cuota global de 900 MB (D-042)"). `docs/02-requisitos.md`, RNF-021 ("entrega del 26 de noviembre de 2026") | Quedan datos desactualizados. D-208 cambió la fecha de entrega (antes D-026), D-216 cambió la cuota (antes la de D-042) y ahora hay 51 funcionalidades | Ninguna | architect; product-manager |
| A-m3 | Menor | `feature_list.json`, F047, paso 6; `docs/02-requisitos.md`, HU-037, criterio 8 | El paso dice que las peticiones a OpenStreetMap van "sin datos de Eje Turismo". Por D-238, las imágenes del mapa envían el origen de la Mini App como `Referer`. QA podría leer eso como una falla | Ninguna (cierre de F047) | product-manager |
| A-m4 | Menor | `feature_list.json`, F040 y F041; `docs/02-requisitos.md`, HU-032, criterio 9 | Ningún paso prueba una descripción vacía (obligatoria por D-239) ni un municipio que no está registrado | Ninguna | product-manager |
| A-m5 | Menor | `feature_list.json`, F047, `depends_on`; `docs/03-arquitectura.md`, "Orden y dependencias de la ampliación" (cadena "Coordenadas y mapa") | El mapa hace que el teléfono pida imágenes a OpenStreetMap, y eso solo lo informa la v4 (apartado 5, D-223). Aun así, F047 no depende de F039; solo F048 depende de ella. Hoy no tiene efecto porque F039 tiene prioridad 13 | Ninguna | product-manager; architect |
| A-m6 | Menor | `feature_list.json`, F049, paso 6 | El paso verifica que se borran "sus fotos" al quitar un lugar, pero las fotos se construyen en F050, que depende de F049 | Ninguna | product-manager |
| A-m7 | Menor | `api/openapi.yaml`, `TravelRouteInput.stopListingIds` y `ListingContentInput.recommendedListingIds` (`uniqueItems: true`), frente a `createTravelRoute` y `docs/03-arquitectura.md`, "Manejo de errores" (`duplicate_item` por elemento) | Si el esquema rechaza los repetidos con `uniqueItems`, el error es genérico, mientras que la descripción promete un error por elemento (`stopListingIds[n]`, `duplicate_item`). El developer tendría que elegir | Ninguna | architect |
| A-m8 | Menor | `docs/02-requisitos.md`, HU-038, criterio 3; `docs/03-arquitectura.md`, M15 | No se dice qué muestra cada elemento de la lista de "Cerca de mí" (nombre, municipio, distancia, enlace de Google Maps) ni si abre algo. D-219 solo regula el marcador | Ninguna; se puede fijar en el contrato de F048 | product-manager; architect |
| A-m9 | Menor | `docs/adr/0017` a `0021`, "Estado"; registro de decisiones (D-230 es la compuerta 1) | Las cinco ADR siguen como "Propuesta" y no hay ninguna decisión que apruebe la compuerta de arquitectura de la ampliación | Ninguna | orchestrator; architect |

Conteo de la ampliación: 0 críticos, 3 mayores y 9 menores. Los menores m-08 a m-20 de la revisión base no se revisaron de nuevo.

### Verificaciones con resultado favorable
- **Cobertura:** HU-031 a HU-042 aparecen en "Trazabilidad" de `docs/02-requisitos.md`, y F039 a F054, en "Trazabilidad" de `docs/03-arquitectura.md`, con entidades, operaciones y pantallas. Cada historia cita su sección del contexto y su rol. El reparto y las prioridades 13 a 20 coinciden con D-217 y D-225.
- **Contrato:** las 13 operaciones nuevas son `setAttractionCoordinates`, las cuatro de rutas viajeras, `listMapMarkers` y las siete de la bitácora. Todas tienen respuestas 401, 403 y 422 o 409 con `Problem`. Las que escriben exigen `confirmed: true`, salvo `addTravelLogEntry` y las subidas de fotos (D-237). `listMapMarkers` no acepta parámetros, así que la ubicación no puede llegar al backend (D-213). Ninguna funcionalidad depende de una operación que no exista.
- **Invariantes:** las rutas viajeras solo las escribe `admin` (invariante 1). Las recomendaciones y las coordenadas pasan por el filtro de negocio (invariante 2) y viven en la versión de la ficha, de modo que la versión publicada no cambia hasta que se aprueba la nueva (invariante 3; ADR 0018). La ruta viajera no es una ficha y no tiene negocio. La bitácora se rige por `account_id = actor`, sin excepción para administradores (RNF-026). Se borra en la misma transacción de la revocación, y sus archivos se borran en Blob con el mantenimiento como respaldo (RNF-028; ADR 0021). `PlaceRef` no expone datos del prestador (invariante 7).
- **Contexto:** la sección 3.7 confirma "mapas", y el enlace de Google Maps sigue siendo obligatorio (D-003, HU-036, criterio 6). OpenStreetMap no es un requisito para que la solución funcione: si falla, el resto sigue (RNF-027; invariante 6). No hay reservas, pagos ni catálogo del visitante (D-030, D-209).
- **Stack y publicación:** Leaflet 1.9.4 está confirmado por D-212 y Lucide por D-206, y no hay servicios nuevos. Las fotos de la bitácora van en el mismo Blob privado, con prefijo y cuota propios (ADR 0020). No hay crons nuevos: el mantenimiento y la eliminación se amplían. Todo es compatible con Vercel serverless.
- **Riesgo técnico bien cubierto:** el mantenimiento borraría todas las fotos de la bitácora si no se cambia. Ese cambio va dentro de F050 y tiene una prueba propia (`docs/03-arquitectura.md`, "Tareas programadas" y "Riesgos técnicos").

### Matriz de trazabilidad de la ampliación
| Funcionalidad | Historias | Endpoints | Pantallas | Estado |
| --- | --- | --- | --- | --- |
| F039 | HU-031 | `getCurrentPrivacyNotice`, `acceptPrivacyNotice`, `getMe` | B01, B02, M01, M13 | Bloqueada por A-M1; publicación en producción, A-M2 |
| F040 | HU-032 | `createTravelRoute`, `updateTravelRoute`, `listTravelRoutes`, `getTravelRoute`, `listPublishedListings` | M16 | A-M1, A-M3, A-m4 |
| F041 | HU-032 | `createTravelRoute`, `updateTravelRoute` | M16 | A-M1, A-m4 |
| F042 | HU-033 | `listTravelRoutes`, `getTravelRoute`, `getPublishedListing` | B15, B22, B16 | A-M1 |
| F043 | HU-034 | `saveListingDraft`, `submitListingForReview`, `getManagedListing`, `getReview`, `approveListingVersion`, `rejectListingVersion` | M05, M07, M08, B10 | A-M1 (`src/bot/review.ts`), A-m7 |
| F044 | HU-035 | `getPublishedListing` | B16 | A-M1 |
| F045 | HU-034 | `saveListingDraft` | — | A-M1, A-m7 |
| F046 | HU-036 | `saveListingDraft`, `submitListingForReview`, `getReview`, `approveListingVersion`, `createListing`, `setAttractionCoordinates` | M05, M08, M09, B10 | A-M1 |
| F047 | HU-037 | `listMapMarkers` | B02 o B15, M14 | A-M1, A-M3, A-m1, A-m3, A-m5 |
| F048 | HU-038 | `listMapMarkers` (sin parámetros) | M14, M15 | A-M1, A-m8; recorte en segundo lugar (D-228) |
| F049 | HU-039, HU-040 | `addTravelLogEntry`, `getMyTravelLog`, `removeTravelLogEntry` | B16, B23, M17 | A-M1, A-M3, A-m6; recorte en primer lugar (D-228) |
| F050 | HU-041 | `createTravelLogPhotoUpload`, `registerTravelLogPhoto`, `getTravelLogEntry`, `removeTravelLogPhoto` | M18 | A-M1, A-M3; recorte |
| F051 | HU-040, HU-041 | Todas las de la bitácora, con otra identidad | — | A-M1; recorte |
| F052 | HU-041, HU-017 | `createPhotoUpload`, `registerPhoto`, `createTravelLogPhotoUpload`, `registerTravelLogPhoto` | M06, M18 | A-M1, A-M2 (c); recorte |
| F053 | HU-042 | `revokeMyAuthorization`, `revokeRole` | B02, B03, M03, M13 | A-M1, A-M2 (b), A-M3; recorte |
| F054 | HU-042 | `runRetentionJob`, `runMaintenanceJob` | Vercel Cron, `pnpm purge:run` | A-M1, A-M2 (d); recorte |

### Plazo (D-208) y orden de recorte (D-228)
- **Margen:** quedan del 26 de noviembre al 1 de diciembre de 2026 (unos 5 días de trabajo) para 16 funcionalidades, cada una con contrato, implementación y QA. Según `progress.md`, el ritmo más alto fue de 6 a 7 funcionalidades por día (19 y 21 de noviembre), así que el plazo es alcanzable, pero sin holgura. Además, la línea base está en rojo (A-M1). Cuatro pasos necesitan pruebas de la usuaria en sus dispositivos: F047 y F048 en iOS, Android y Desktop, según "Riesgos técnicos", y las subidas del WebView en F050. Y hay dos textos que aprobar en contratos: el reparto del aviso (D-235) y los mensajes por rol (D-232).
- **Orden de recorte:** D-228 es coherente con el riesgo. La bitácora es la cadena más larga (F049 a F054) y la de mayor exposición de datos personales. "Cerca de mí" depende de cómo cada cliente de Telegram entrega la ubicación. Las cadenas son independientes en el código ("Orden y dependencias de la ampliación"), así que recortar al final no rompe lo construido. Lo que falta definir es lo que señala A-M2: el aviso, la cuota de 600 MB, la parte de rutas de F054 y el momento de decidir.

### Pendientes: cuáles bloquean y cuáles no
| Pendiente | ¿Bloquea? | Prioridad afectada |
| --- | --- | --- |
| A-M1: línea base en rojo | Sí, el inicio de cualquier funcionalidad, porque `./init.sh` falla en `typecheck` | 13 a 20 |
| A-M2: reglas de salida del recorte | No para construir. Sí para publicar la v4 en producción y para cerrar la entrega si se recorta | 13, 14 y 20 |
| A-M3: entradas de la Mini App por rol | No para empezar. Sí para el paso 1 de F040 y para la bitácora del prestador y del administrador | 14, 17, 19 y 20 |
| Texto final de los mensajes por rol (D-232) y reparto del aviso (D-235) | No. Se resuelven en los contratos de F053 y F039 | 13 y 20 |
| Menores A-m1 a A-m9 | No. Los corrigen el architect y el product-manager sin preguntar a la usuaria (A-m9, con la compuerta del orchestrator) | Varias |

### Preguntas que debe responder la usuaria
1. **Línea base en rojo (A-M1).** ¿Autorizas al developer, como corrección previa a F039, a agregar en `src/bot/review.ts` las etiquetas de `coordinates` y `recommendations`? Esos textos los ve el administrador en B10. ¿Y a ajustar `listing-edit-published`, criterio 12, para que admita `removeTravelLogEntry` y `removeTravelLogPhoto`? **Recomendación:** sí, con los textos "Coordenadas" y "Recomendaciones". Con eso `./init.sh` vuelve a terminar. Las 5 pruebas del aviso las cierra F039 al cargar la v4, y `role-routes-structure` la cierran F040 y F046 al crear sus rutas, con autorización por funcionalidad, como en D-197.
2. **Momento del recorte (A-M2 e).** ¿Cuándo se decide si se aplica D-228? **Recomendación:** al terminar el 29 de noviembre de 2026. Si F047 no ha pasado QA para ese día, se recorta la bitácora (F049 a F054); si F048 tampoco cierra el 30 de noviembre, se recorta "Cerca de mí".
3. **Aviso v4 si se recorta la bitácora (A-M2 a y b).** ¿Se publica igual la v4 en producción? **Recomendación:** construir F039 de primero, pero publicar la v4 en producción solo en el despliegue final. Si hay recorte, publicarla tal como está, porque el mapa la necesita (D-223) y una v5 exigiría textos nuevos y otra aceptación de todos. Quedaría registrado en decisiones que la bitácora y "Cerca de mí" no estarán disponibles en esta entrega. Si la bitácora se recorta, la frase de D-232 no se agrega.
4. **Cuota y rutas si se recorta la bitácora (A-M2 c y d).** **Recomendación:** aplicar de todos modos la cuota de 600 MB para fotos de fichas (D-216), que es solo el valor de `BLOB_STORAGE_QUOTA_BYTES`. Y verificar la parte de rutas de F054 (pasos 3 y 4) dentro del contrato de F040, que ya debe tener `travel_route_stops` con borrado en cascada y responsables en nulo.
5. **Entradas por rol en la Mini App (A-M3).** **Recomendación:** que el mapa y "Mi bitácora" estén también en el inicio y en la barra inferior del prestador y del administrador, como da la matriz de permisos. Y que "Rutas viajeras" quede en el inicio del administrador, junto a municipios y catálogos (M10 y M11). Se aprueba en los contratos de F040, F047 y F049.

---

## Revisión base (2026-11-14, iteración 3)

- **Fecha:** 2026-11-14
- **Iteración:** 3 (máximo 3)
- **Veredicto:** PASS

## Resumen
Los cinco hallazgos mayores de la iteración 2 están resueltos. D-046, D-054 y D-055 fijan el documento de identidad, y F002 ya tiene criterio de aprobación en QA. D-047 cierra la contradicción entre D-038 y D-044. D-048, D-052 y D-053 meten "Sabores de Caldas" en el directorio gastronómico. F010 ya no choca con la semilla, y D-057 aprueba el texto del aviso 2.5. D-046 a D-059 están aplicadas sin contradicción en la arquitectura, el contrato (0.3.1), las ADR, el aviso, los requisitos y `feature_list.json`. Ningún documento contradice el contexto, nada fuera de alcance se coló, y cada invariante tiene RNF y mecanismo. Quedan 11 hallazgos menores. Ninguno bloquea la construcción ni el cierre en QA de las funcionalidades de prioridad 1.

Nota de numeración: la arquitectura renumeró sus Pendientes (antiguo 2 → 1, 3 → 2, 5 → 3, 6 → 4, 7 → 5 y lo que queda del 8 → 6). Este informe usa solo la numeración nueva de `docs/03-arquitectura.md`, "Pendientes". Las referencias del informe de la iteración 2 se corrigieron así: m-08 "Pendientes 2, 3, 5, 6, 7 y 8" pasa a "1, 2, 3, 4, 5 y 6"; M-14 "Pendiente 6" pasa a "Pendiente 4"; F004 "Pendiente 2" pasa a "Pendiente 1"; F038 "Pendiente 5" pasa a "Pendiente 3". El "Pendiente 4" que citaba M-16 se retiró en la iteración 2 (D-048), y el antiguo Pendiente 1 se retiró con D-052.

## Estado de los hallazgos de la iteración 2
| ID | Estado | Evidencia |
| --- | --- | --- |
| M-01 | Resuelto | D-046, D-054, D-055. `docs/02-requisitos.md`, HU-002, criterios 3 y 4. `feature_list.json`, F002, pasos 2, 6, 7 y 8. `api/openapi.yaml`, `createProviderRegistration`, `IdentityDocumentType`, `ProviderRegistrationCreate`. `docs/adr/0005-datos-personales-consentimiento-y-revocacion.md`, "Documento de identidad: tipo y número". `docs/adr/0015-formularios-conversacionales-del-bot.md`, "Registro de prestador". `docs/03-arquitectura.md`, "Entidades" (`provider_registrations`, enum y hash por tipo y número). El aviso, apartado 2, menciona el tipo (D-056) |
| M-15 | Resuelto | D-047 confirma D-038. `docs/03-arquitectura.md`, "Riesgos técnicos" (última fila) y "Relaciones clave". `docs/01-brief.md`, "Resueltas", 23 |
| M-16 | Resuelto | D-048, D-052, D-053. `docs/adr/0011-datos-semilla.md`, "Decisión" y "Tipo de experiencia gastronómica". `docs/adr/0004-modelo-de-fichas-versiones-y-negocios.md`, "Directorio gastronómico". `docs/03-arquitectura.md`, "Entidades" (`experience_types.is_gastronomic`) y B18. `api/openapi.yaml`, `listPublishedListings` (`gastronomic=true`). `feature_list.json`, F017, pasos 5 y 6. HU-011, criterios 3 a 5. D-058 resuelve la dependencia de F017 respecto de F018 |
| M-17 | Resuelto | `feature_list.json`, F010, pasos 1 y 3: verifica los tres municipios de la semilla, crea uno de prueba y espera el rechazo de "Manizales" como duplicado. HU-007, criterio 4 |
| M-18 | Resuelto | D-057. `docs/05-aviso-privacidad.md`, apartado 2.5 y Pendiente 4 (resuelto). `feature_list.json`, F037, paso 7. HU-030, criterio 8. ADR 0005, "Aviso y aceptación" (plantilla en `src/bot/texts/es.ts`) |
| m-08 | Parcial, sigue menor | D-055 cubre los valores del documento de identidad, D-051 fija el criterio del Pendiente 3 y D-059 deja el resto del Pendiente 6 como Inferido no bloqueante. Siguen abiertos los Pendientes 1, 2, 4, 5 y 6 de la arquitectura (ver m-08 abajo) |
| m-09 | Resuelto | `docs/03-arquitectura.md`: el encabezado dice "35 funcionalidades", "Tareas programadas" cita F038 y "Trazabilidad" tiene la fila de F038. `docs/adr/0007-tareas-programadas-y-en-segundo-plano.md`, "Consecuencias" |
| m-10 | No resuelto (menor) | Ver m-10 abajo |
| m-11 | No resuelto (menor) | Ver m-11 abajo |
| m-12 | No resuelto (menor) | Ver m-12 abajo |
| m-13 | No resuelto (menor) | Ver m-13 abajo |
| m-14 | No resuelto (menor) | Ver m-14 abajo |
| m-15 | No resuelto (menor) | Ver m-15 abajo |
| m-16 | No resuelto (menor) | Ver m-16 abajo |
| m-17 | Resuelto | D-050. `docs/05-aviso-privacidad.md`, encabezado del Texto 1 ("versión 2026-11-v3. Vigente desde [fecha de publicación en producción]") y Pendiente 5 (resuelto). `feature_list.json`, F001, paso 5. ADR 0005, "Aviso y aceptación" |

Los hallazgos de la iteración 1 quedaron cerrados en la iteración 2, salvo los que siguieron como M-01, m-08 y siguientes, que se tratan arriba.

## Hallazgos
| ID | Severidad | Archivo y sección | Problema | Responsable |
| --- | --- | --- | --- | --- |
| m-08 | Menor | `docs/03-arquitectura.md`, "Pendientes", 1, 2, 4, 5 y 6 | Estos valores por defecto siguen Inferidos y sin aprobar: `role_conflict` al autorizar como administrador a un prestador (1); "Revocar mi autorización" en B01 y M01 (2); 4096 caracteres en los campos que D-042 no cubre (4); semillas sin categorías ni otros tipos de experiencia (5); y la lista de valores técnicos (6, que D-059 declara no bloqueante). Ningún paso de F004 prueba el 1. El Pendiente 3 no bloquea la entrega, pero hay que decidirlo antes del 31 de enero de 2027 (D-051), porque después de esa fecha el aviso (apartado 6) ya no describiría lo que hace el sistema | usuaria (sin pregunta nueva: las rondas de la fase 3 se agotaron) |
| m-10 | Menor | `docs/02-requisitos.md`, HU-005, criterio 6, y "Pendientes" (tercera viñeta); `feature_list.json`, F006, paso 7; `docs/01-brief.md`, "Supuestos y riesgos" (fila de "Revocar rol" sobre el administrador principal) y "Sin respuesta tras la ronda 3", 21; frente a `docs/adr/0003-autenticacion-sesiones-roles-y-autorizacion.md`, "Revocar rol", `docs/03-arquitectura.md`, "Autenticación, roles y autorización", y `api/openapi.yaml`, `revokeRole` | La arquitectura y el contrato dicen que la protección del administrador principal es una "regla aprobada en D-044". Los requisitos, F006 y el brief la siguen marcando "Inferida, pregunta 21 sin respuesta". Lo mismo pasa con otras reglas que la arquitectura cita como aprobadas en D-044, como el bloqueo de edición en pendiente (F013, paso 6), la transición rechazada a pendiente (F014, paso 5), los enlaces que no son de Maps (F021, paso 1) y cerrada a nueva (F032, paso 5). QA no sabría si esos pasos son reglas o supuestos. El comportamiento no cambia | orchestrator (confirma qué incluía el antiguo Pendiente 22); product-manager (marcas) |
| m-11 | Menor | `docs/01-brief.md`, "Nota para el orquestador"; "Supuestos y riesgos" (filas de varios negocios y de "Revocar rol" a un prestador); "Tareas del architect y pendientes de la usuaria" (filas D-052/D-053, D-054/D-055 y D-058) | La nota dice que F001 y F002 citan D-033 y que F006 marca D-043 como Pendiente; `feature_list.json` ya no lo hace. La fila de varios negocios da por Pendiente la asociación entre ficha y negocio, que la ADR 0004 resuelve (una ficha por negocio, Inferido). Las tres tareas del architect siguen "Pendiente (verificar)", aunque `docs/03-arquitectura.md`, la ADR 0005 y la ADR 0011 ya las aplican | product-manager |
| m-12 | Menor | `feature_list.json`, F011; `docs/02-requisitos.md`, HU-008 y HU-010, criterio 6 | Ningún paso verifica crear o editar tipos de establecimiento (D-040, D-041), ni que un tipo nuevo creado en M11 quede fuera del directorio gastronómico (`isGastronomic` falso), aunque los endpoints y la pantalla M11 existen | product-manager |
| m-13 | Menor | `feature_list.json`, F020, pasos 5 y 6 | El paso 5 quita una de las 10 fotos, y el paso 6 envía "la ficha con 10 fotos". La secuencia no cuadra | product-manager |
| m-14 | Menor | `feature_list.json`, F006, paso 8, y F035, paso 6; `docs/adr/0003-autenticacion-sesiones-roles-y-autorizacion.md`, "Revocar rol" | El administrador principal siempre existe y no se puede revocar. Por eso la única forma de que haya "un solo administrador" es que sea el principal, y entonces el error es `principal_admin_protected`. Con los pasos actuales, `last_admin_protected` no se alcanza. Falta decir cómo se prepara ese escenario en pruebas (por ejemplo, sin `PRINCIPAL_ADMIN_TELEGRAM_ID` en la base de pruebas), o aceptar que lo cubre una prueba de integración | architect (escenario); product-manager (pasos) |
| m-15 | Menor | `docs/adr/0014-herramientas-migraciones-y-pruebas.md`, "Estado" | Dice "Propuesta", pero D-044 la aprobó y `docs/03-arquitectura.md`, "Herramientas y comandos", la da por aprobada | architect |
| m-16 | Menor | `docs/adr/0009-fotografias-en-vercel-blob-y-limites.md`, "Límites vigentes", "Verificación" y "Consecuencias" | La ADR mezcla unidades: MB en decimal (5 000 000 bytes) y 2 GB en binario (2 147 483 648 bytes). Además, dos frases todavía piden cambiar el paso 4 de F020, que ya está cambiado | architect |
| m-18 (nuevo) | Menor | `docs/02-requisitos.md`, HU-003, criterio 1, y RNF-008/RNF-009; `feature_list.json`, F003, paso 1, y F027; frente a `api/openapi.yaml`, `AdminProviderRegistration`, y `docs/03-arquitectura.md`, B07 y "Matriz de permisos" | Con D-046, el administrador ve el tipo y el número de documento (B07 y el contrato). Pero HU-003, criterio 1, y F003, paso 1, solo verifican el número. La arquitectura oculta el tipo a visitantes y prestadores, y el logger lo redacta (riesgo de PPT), pero F027 solo verifica el número. QA no comprobaría que el tipo se ve ni que no se filtra | product-manager |
| m-19 (nuevo) | Menor | `feature_list.json`, F017, paso 6; `docs/02-requisitos.md`, HU-011, criterio 5 | El criterio 5 (Confirmado) excluye del directorio la ficha de establecimiento sin tipo. El tipo es opcional (D-040), pero el paso 6 solo prueba un hotel y una experiencia no gastronómica | product-manager |
| m-20 (nuevo) | Menor | `docs/adr/0005-datos-personales-consentimiento-y-revocacion.md`, "Aviso y aceptación" (fecha de vigencia); `docs/03-arquitectura.md`, "Pendientes" y encabezado | La interfaz reemplaza el marcador "[fecha de publicación en producción]" por `published_at`. La ADR lo marca como Inferido, pero no está en la lista de Pendientes de la arquitectura. Además, el Pendiente 6 no cita D-059, y el encabezado dice "D-001 a D-058" | architect |

Conteo: 0 críticos, 0 mayores y 11 menores.

## Verificaciones con resultado favorable
- **Cobertura:** las 35 funcionalidades tienen pasos verificables y aparecen en "Trazabilidad" de `docs/02-requisitos.md` y de `docs/03-arquitectura.md`. HU-013, HU-022, HU-023 y HU-029 quedan fuera por D-030. Las prioridades de F017 (7) y F018 (6) y la dependencia F017 → F018 coinciden con D-058.
- **Contrato:** las 48 operaciones de `api/openapi.yaml` (0.3.1, sin cambios de operaciones respecto de 0.3.0) declaran `x-roles` y usan `Problem`. Cada una sirve a una funcionalidad: `receiveTelegramUpdate` al bot, `runOutboxRetryJob` a F031, F032 y F037, y `runMaintenanceJob` y `runRetentionJob` a F038. Ninguna funcionalidad depende de un endpoint inexistente. Solo la vista de administrador expone el tipo y el número de documento (`AdminProviderRegistration`); `OwnProviderRegistration` y las vistas públicas no los incluyen.
- **Invariantes 1 a 8:** cada uno tiene RNF (RNF-001 a RNF-010) y mecanismo en el servicio, la API y la base de datos (`docs/03-arquitectura.md`, "Mecanismo de cada invariante en el backend"). Para el invariante 4, D-038 y D-047 se aplican con disparadores en `provider_registrations` y `role_grants`.
- **Seguridad del contexto (sección 3.16):** `initData` con HMAC y vigencia, secreto del webhook con fail closed, esquema `app` fuera de la Data API y RLS. El número va cifrado y sellado, y el tipo de documento es un enum visible solo para administradores y redactado en el logger. Los contadores solo cuentan cuentas (`docs/03-arquitectura.md`, "Seguridad").
- **Contexto:** la sección 3.4 (restaurantes, cafés y experiencias gastronómicas) se cumple con D-040, D-048 y D-052. La sección 2.3 (registro con número de identidad) se cumple con D-046. Nada de la sección 3.14 se coló: sin cupos, pagos ni confirmación automática, y Google Maps es solo un enlace (ADR 0016).
- **Publicación:** Vercel Hobby en `gru1`, webhook, sin disco, Supabase Free en `sa-east-1` y Blob privado (D-035). Los crons son diarios. La semilla de referencia es igual en todos los entornos (ADR 0011; D-053 sin efecto tras D-052).
- **Decisiones D-046 a D-059:** reflejadas sin contradicción. Ninguna decisión de stack queda sin confirmar (D-035, D-044).
- **Guía (readiness-reviewer):** cada historia cita su sección del contexto. Hay reglas de separación por negocio, validación del prestador, duplicados (D-003, D-054), errores y cancelaciones (F028, F013). Ningún requisito exige reservas, pagos ni integraciones.

## Matriz de trazabilidad
| Funcionalidad | Historias | Endpoints | Pantallas o comandos | Estado |
| --- | --- | --- | --- | --- |
| F001 | HU-001 | `getCurrentPrivacyNotice`, `acceptPrivacyNotice`, `getMe` | B01, B02 | Lista (m-20) |
| F002 | HU-002 | `createProviderRegistration`, `getMyProviderRegistration` | B04, B05, B21 | Lista |
| F003 | HU-003 | `listProviderRegistrations`, `approveProviderRegistration`, `rejectProviderRegistration` | B06, B07, B20 | Lista (m-18) |
| F004 | HU-004 | `authorizeAdministrator`, `listRoleGrants`, `getMe` | B02, B06, B08 | Lista (m-08, Pendiente 1) |
| F005 | HU-006 | `getMe`, `createProviderRegistration` (403) | B02, B06, B12, M02 | Lista |
| F006 | HU-005 | `listRoleGrants`, `revokeRole` | B09 | Lista (m-10, m-14) |
| F007 | HU-003, HU-006 | Operaciones `provider` y `admin` (401 y 403) | B02 | Lista |
| F008 | HU-004, HU-014 | `authorizeAdministrator`, `createMunicipality`, `createCategory`, `approveListingVersion` | B12, M02 | Lista |
| F009 | HU-006 | Todas las de `telegramInitData` | M01 a M12 | Lista |
| F028 | HU-027 | `createProviderRegistration` | B04, B21 | Lista |
| F034 | HU-030 | `revokeMyAuthorization` | B01, B02, B03 | Lista (m-08, Pendiente 2) |
| F035 | HU-030 | `revokeMyAuthorization` | B03 | Lista (m-14) |
| F036 | HU-001, HU-030 | `getCurrentPrivacyNotice`, `acceptPrivacyNotice`, `getMe`, `revokeMyAuthorization` | M01, M02, M03 | Lista |
| F010 | HU-007 | `listMunicipalities`, `createMunicipality`, `updateMunicipality` | M10, B15 | Lista |
| F011 | HU-008 | `list/create/update` de categorías, tipos de experiencia y tipos de establecimiento | M11, M05 | Lista (m-12) |
| F012 | HU-009 | `createListing` (`attraction`), `listPublishedListings` | M09, B15 | Lista |
| F013 | HU-010 | `createListing`, `saveListingDraft`, `submitListingForReview`, `listManagedListings`, `getManagedListing` | M04, M05, M07, M08, M12, B12 | Lista (m-10) |
| F014 | HU-014, HU-015 | `listPendingReviews`, `getReview`, `approveListingVersion`, `rejectListingVersion` | B10, B12, B20, M08 | Lista (m-10) |
| F015 | HU-016 | `saveListingDraft`, `submitListingForReview`, `getReview`, `approveListingVersion`, `rejectListingVersion`, `getPublishedListing` | M05, M08, B10, B16 | Lista |
| F016 | HU-010 | `listManagedListings`, `getManagedListing`, `saveListingDraft`, `submitListingForReview` | M04, B12 | Lista |
| F029 | HU-028 | `getListingStatusHistory` | B11 | Lista |
| F020 | HU-017 | `createPhotoUpload`, `registerPhoto`, `removePhoto` | M06, B16 | Lista (m-13, m-16) |
| F021 | HU-018 | `createListing`, `saveListingDraft`, `getPublishedListing` | M05, M09, B16 | Lista (m-10) |
| F022 | HU-019 | `listMunicipalities`, `listCategories`, `listPublishedListings` | B15 | Lista |
| F023 | HU-020 | `getPublishedListing` | B16 | Lista |
| F018 | HU-012 | `createListing` (`route_experience`), `saveListingDraft`, `submitListingForReview`, `approveListingVersion` | M05, M07, B15, B16 | Lista |
| F017 | HU-011 | `listEstablishmentTypes`, `listExperienceTypes`, `createListing`, `submitListingForReview`, `approveListingVersion`, `listPublishedListings` (`gastronomic=true`) | M05, M07, B18 | Lista (m-19) |
| F024 | HU-021 | `listExperienceTypes`, `listPublishedListings` | B17 | Lista |
| F027 | HU-002, HU-020 | `getPublishedListing`, `listPublishedListings`, `getManagedListing`, `createProviderRegistration` | B16, B04 | Lista (m-18) |
| F030 | HU-024 | `createInformationRequest` | B01, B16, B19 | Lista (m-08, Pendiente 6) |
| F031 | HU-025 | `createInformationRequest` (bandeja de salida), `runOutboxRetryJob` | B14 | Lista |
| F032 | HU-026 | `listMyBusinessInformationRequests`, `getInformationRequest`, `replyToInformationRequest`, `changeInformationRequestStatus` | B13, B14, B20 | Lista (m-10) |
| F033 | HU-026 | `getInformationRequest`, `changeInformationRequestStatus` | B13 | Lista |
| F037 | HU-030, HU-024 | `revokeMyAuthorization`, `getPublishedListing`, `createInformationRequest` | B03, B16, B20 | Lista |
| F038 | HU-030 (RNF-021) | `runRetentionJob`, `runMaintenanceJob` | Vercel Cron, `pnpm purge:dry-run`, `pnpm purge:run` | Lista (m-08, Pendiente 3) |

## Pendientes: cuáles bloquean y cuáles no
| Pendiente | ¿Bloquea? | Prioridad afectada |
| --- | --- | --- |
| Arquitectura, Pendientes 1, 2, 4, 5 y 6 (m-08; el 6, por D-059) | No. Se implementan con el valor por defecto, que es configurable | Varias |
| Arquitectura, Pendiente 3: datos posteriores al 31 de enero de 2027 (D-051) | No para el 26 de noviembre de 2026; sí hay que decidirlo antes del 31 de enero de 2027 | 12 |
| Requisitos, reglas de caracteres o longitud por tipo de documento | No. Solo si la usuaria quiere agregarlas; cambiaría solo `validateIdentityNumber` | 1 |
| RNF-019 (rendimiento y accesibilidad) | No | — |
| Hallazgos menores m-10 a m-20 | No. Los corrigen el product-manager y el architect sin preguntar a la usuaria (m-10 requiere que el orchestrator confirme qué incluía D-044) | Varias |

## Preguntas que debe responder la usuaria
No hay ninguna pregunta obligatoria para empezar a construir ni para cerrar en QA. Las rondas de la fase 3 se agotaron. Los valores Inferidos quedan como valores por defecto no bloqueantes (D-059) y no se reabren.

Lo único que queda para la usuaria, sin ronda nueva:
1. **Antes del 31 de enero de 2027:** decidir el plazo para los datos recogidos después de esa fecha y, si el sistema sigue en uso, publicar una versión nueva del aviso (D-051; arquitectura, Pendiente 3).
2. **Al llegar el plazo:** quitar o cambiar a mano `PRINCIPAL_ADMIN_TELEGRAM_ID` en las variables de Vercel, porque la eliminación no lo borra (`docs/03-arquitectura.md`, "Riesgos técnicos").
3. **Opcional, cuando quiera:** aprobar en conjunto los valores por defecto de la arquitectura (Pendientes 1, 2, 4, 5 y 6) y la sustitución técnica de la fecha de vigencia del aviso (m-20). Mientras tanto, el código los aplica como están.
