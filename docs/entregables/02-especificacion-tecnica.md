# Especificación técnica y arquitectura: Eje Turismo

Entregable: especificación técnica y arquitectura, modelo de datos y componentes principales del aplicativo construido.

Fuentes: `docs/03-arquitectura.md`, `docs/adr/0001` a `docs/adr/0021`, `api/openapi.yaml`, las migraciones de `supabase/migrations/` y la estructura de `src/`. Fuente de verdad del producto: `docs/00-contexto-producto.md`. Las decisiones citadas como D-NNN están en el registro de decisiones congeladas del proyecto.

Marcas: **Confirmado** (contexto, decisión congelada o código), **Inferido** (requiere aprobación), **Pendiente** (falta información).

## 1. Stack y publicación

| Capa | Tecnología | Fuente |
| --- | --- | --- |
| Lenguaje | TypeScript 5.x | CLAUDE.md; D-062 |
| Interfaz conversacional | Bot de Telegram con grammY 1.x, por webhook (sin polling en producción) | CLAUDE.md; ADR 0008 |
| Interfaz visual | Telegram Mini App en Next.js 16 (App Router), `telegram-web-app.js`, cliente `openapi-fetch` | CLAUDE.md; ADR 0013 |
| Backend | Rutas API de Next.js (route handlers) y capa de servicios en TypeScript | ADR 0001 |
| Acceso a datos | Kysely 0.29 con `pg` 8, por el pooler de Supabase en modo transacción (puerto 6543) con el rol `eje_app` | ADR 0012, 0014 |
| Base de datos | PostgreSQL en Supabase Free, región `sa-east-1` (São Paulo), esquema `app` | CLAUDE.md; D-035 |
| Fotografías | Vercel Blob privado, región `gru1`, con `@vercel/blob` 2.x | CLAUDE.md; ADR 0009 |
| Mapa | Leaflet 1.9.4 con teselas de OpenStreetMap; ubicación de cada lugar por enlace a Google Maps | ADR 0016, 0017 |
| Publicación | Vercel Hobby, funciones Node.js 24.x con Fluid compute, región `gru1`, Vercel Cron diario | CLAUDE.md; D-035; ADR 0012 |
| Desarrollo local | PostgreSQL 17 de Homebrew, sin Docker | D-063 |

Restricciones de la plataforma (Confirmado): funciones serverless sin proceso permanente ni disco persistente. Por eso el bot usa webhook, la base de datos y las fotos viven en servicios externos y las tareas periódicas son Vercel Cron.

Entornos (ADR 0012): local, vista previa (Supabase y Blob de desarrollo, bot de desarrollo) y producción (Supabase, Blob y bot de producción). Todas las variables de entorno se validan al iniciar; las credenciales están solo en `.env` y en Vercel, y `.env.example` lleva los nombres sin valores.

## 2. Vista general

Un solo proyecto Next.js en Vercel contiene la Mini App, la API HTTP y el webhook del bot. El bot y la Mini App son adaptadores delgados que llaman a una única capa de servicios, donde viven las reglas de negocio y la autorización (ADR 0001). La base de datos repite como restricciones y disparadores los invariantes críticos (ADR 0002).

```mermaid
flowchart LR
  subgraph Telegram
    U[Persona: visitante, prestador o administrador]
    TG[Servidores de Telegram<br/>Bot API]
    WV[Mini App en el WebView de Telegram]
  end
  subgraph Vercel["Vercel Hobby, región gru1"]
    WH["/api/v1/telegram/webhook<br/>adaptador grammY"]
    API["/api/v1/...<br/>route handlers"]
    PAGES[Páginas de la Mini App]
    CRON["/api/v1/internal/cron/*<br/>Vercel Cron diario"]
    SVC[[Capa de servicios<br/>reglas + autorización]]
    OUT[Bandeja de salida<br/>envío con after]
  end
  DB[(Supabase PostgreSQL<br/>esquema app, rol eje_app)]
  BLOB[(Vercel Blob privado<br/>fotos de fichas y de la bitácora)]
  GM[Google Maps<br/>solo enlace]
  OSM[(OpenStreetMap<br/>teselas del mapa)]

  U -- mensajes y botones --> TG
  TG -- webhook + secreto --> WH
  U --> WV
  WV -- carga --> PAGES
  WV -- "Authorization: tma initData" --> API
  WV -- "PUT a URL firmada" --> BLOB
  WH --> SVC
  API --> SVC
  CRON --> SVC
  SVC --> DB
  SVC -- firma URLs, verifica, borra --> BLOB
  SVC --> OUT
  OUT -- sendMessage, sendMediaGroup --> TG
  U -. abre enlace .-> GM
  WV -- "teselas z/x/y, sin ubicación" --> OSM
```

Principios (Confirmado):
- El bot y la Mini App son solo interfaz; el backend concentra la lógica y la autorización (sección 3.11).
- La solución funciona sola: Google Maps es solo un enlace y OpenStreetMap solo aporta las imágenes del mapa; si no responde, el resto funciona (invariante 6; RNF-027).
- El aviso de privacidad se acepta antes de cualquier uso, incluida la exploración, en el bot y en la Mini App (D-039). La versión vigente es "2026-11-v4" (D-215).
- Reparto de canales (D-002, D-218): el bot atiende la exploración, las solicitudes de información, las rutas viajeras y la bitácora básica; la Mini App lleva los formularios largos (fichas, fotos, rutas, coordenadas, recomendaciones), el mapa, "Cerca de mí" y la bitácora con fotos.

## 3. Componentes principales

| Componente | Ubicación | Responsabilidad | ADR |
| --- | --- | --- | --- |
| Bot de Telegram | `src/bot` | Comandos, menús, botones, formularios conversacionales (con `/cancelar`) y textos en español. Construye el actor a partir de la actualización autenticada (`update.from.id`) y llama a los servicios. Sin aviso vigente, solo muestra el aviso | 0001, 0008, 0015 |
| Webhook | `/api/v1/telegram/webhook` | Verifica `X-Telegram-Bot-Api-Secret-Token`, aplica idempotencia por `update_id` y entrega la actualización a grammY | 0003, 0008 |
| Mini App | `src/app/(miniapp)`, `src/miniapp` | Aviso, inicio por rol, formularios de fichas y fotos, municipios y listas cerradas del administrador, mapa, "Cerca de mí", rutas viajeras y bitácora | 0013, 0017 |
| API HTTP | `src/app/api/v1/**/route.ts` | Valida la entrada con Zod, autentica `initData`, construye el actor, llama al servicio y traduce errores a `application/problem+json` | 0003, 0006 |
| Salud | `/api/health` | Solo prueba de vida: responde `{ status, timestamp }` sin autenticación y sin consultar la base ni Blob (D-061, D-064) | 0012 |
| Capa de servicios | `src/server/services` | Casos de uso. Única puerta a los datos: verifica cuenta, aviso vigente, rol, negocio y permiso en cada operación y abre las transacciones | 0001, 0002 |
| Dominio | `src/server/domain` | Reglas puras: transiciones de estado, campos obligatorios, límites, normalización de nombres, validación de enlaces de Maps y del documento de identidad, armado de mensajes | 0002, 0004, 0016 |
| Autenticación | `src/server/auth` | Validación HMAC de `initData`, construcción del actor, roles desde la base, administrador principal | 0003 |
| Acceso a datos | `src/server/db` | Conexión por el pooler, transacciones con el actor en `set_config`, tipos generados | 0012, 0014 |
| Almacenamiento | `src/server/storage` | URLs firmadas de subida y lectura, verificación de tamaño y firma de imagen, borrado | 0009, 0020 |
| Notificaciones | `src/server/notifications` | Bandeja de salida transaccional (`notification_outbox`) y envío con `after()` tras responder, sin reintento automático (D-093, D-201) | 0007, 0008 |
| Tareas programadas | `src/server/jobs`, `/api/v1/internal/cron/*` | Mantenimiento diario de Blob y eliminación única de datos personales del 31 de enero de 2027 | 0007, 0021 |
| Observabilidad | `src/server/observability` | Logger estructurado con redacción de datos personales | 0005, 0006 |
| Mapa y "Cerca de mí" | `src/miniapp/map` | Marcadores de fichas publicadas con coordenadas, atribución de OpenStreetMap, distancia calculada en el dispositivo con `navigator.geolocation`; la ubicación no se envía ni se guarda (D-213, D-276) | 0017 |
| Base de datos | `supabase/migrations` | Persistencia, restricciones, disparadores de transición, historial y funciones de eliminación | 0002, 0004, 0006 |
| Fotografías | Vercel Blob privado | Fotos de fichas y, con el prefijo `travel-log/`, de la bitácora, con cuotas separadas (D-216) | 0009, 0019, 0020 |

### Tareas programadas y en segundo plano

| Tarea | Cuándo | Qué hace |
| --- | --- | --- |
| Envío de mensajes | Después de responder (`after()`) | Envía las filas de `notification_outbox` creadas en la misma transacción de la operación. Un fallo queda registrado y no se reintenta (D-201) |
| Mantenimiento (`runMaintenanceJob`) | Diario, `0 8 * * *` UTC | Borra de Blob los archivos que ninguna fila referencia (`listing_photos`, `travel_log_photos`) y conserva las subidas vigentes. No toca la base de datos (D-197) |
| Eliminación (`runRetentionJob`) | Diario, `0 5 * * *` UTC; actúa una sola vez, el 31 de enero de 2027 o el primer día siguiente | Llama a `app.purge_personal_data()`, que borra en una transacción cuentas, permisos, consentimientos, registros, solicitudes, bitácoras, fichas de prestadores y demás datos personales; conserva municipios, listas cerradas, atractivos, rutas viajeras con paradas de atractivos y el aviso (D-043, D-198, D-199, D-234) |

## 4. Modelo de datos

La base de datos se define con 23 migraciones en `supabase/migrations/` (de `20261115000000_init.sql` a `20261130120000_travel_log.sql`) y tiene 31 tablas. Todas están en el esquema `app`, que no se expone en la Data API de Supabase, con RLS activo y políticas solo para el rol de aplicación `eje_app` (ADR 0006). Las claves primarias son `uuid` salvo las tablas de historial y auditoría, que usan `bigint` de identidad. Las fechas son `timestamptz` en UTC y se muestran en America/Bogota.

### Diagrama entidad-relación

```mermaid
erDiagram
  privacy_notice_versions ||--o{ accounts : "versión aceptada"
  privacy_notice_versions ||--o{ consent_events : "versión aceptada o revocada"
  accounts ||--o| provider_registrations : "registra (CASCADE)"
  accounts ||--o| bot_sessions : "tiene (CASCADE)"
  accounts ||--o{ rate_limit_counters : "cuenta intentos (CASCADE)"
  accounts ||--o{ businesses : "es dueño (SET NULL)"
  accounts ||--o{ information_requests : "envía (CASCADE)"
  accounts ||--o{ travel_log_entries : "bitácora (CASCADE)"
  provider_registrations ||--o{ role_grants : "origina permiso provider (CASCADE)"
  businesses ||--o| listings : "tiene (único)"
  listings ||--o{ listing_versions : "versiones"
  listings ||--o{ listing_status_events : "historial"
  municipalities ||--o{ listing_versions : "clasifica"
  categories ||--o{ listing_versions : "clasifica"
  establishment_types ||--o{ listing_versions : "clasifica establecimientos"
  experience_types ||--o{ listing_versions : "clasifica rutas y experiencias"
  listing_versions ||--o{ listing_photos : "fotos (CASCADE)"
  listing_versions ||--o{ photo_uploads : "subidas en curso (CASCADE)"
  listing_versions ||--o{ listing_version_recommendations : "recomienda (máx. 10)"
  listings ||--o{ listing_version_recommendations : "es recomendada"
  listings ||--o{ information_requests : "recibe"
  businesses ||--o{ information_requests : "separa"
  information_requests ||--o{ information_request_replies : "respuestas (CASCADE)"
  information_requests ||--o{ information_request_status_events : "historial (CASCADE)"
  municipalities ||--o{ travel_routes : "opcional"
  travel_routes ||--o{ travel_route_stops : "paradas 1 a 10 (CASCADE)"
  listings ||--o{ travel_route_stops : "es parada (CASCADE)"
  listings ||--o{ travel_log_entries : "lugar conocido (CASCADE)"
  travel_log_entries ||--o{ travel_log_photo_uploads : "subidas (CASCADE)"
  travel_log_entries ||--o{ travel_log_photos : "fotos 1 a 5 (CASCADE)"
  travel_log_photo_uploads ||--o| travel_log_photos : "registra (FK compuesta)"
```

Tablas sin relaciones de clave foránea: `processed_updates`, `notification_outbox`, `audit_events` (salvo el actor, `SET NULL`), `retention_settings` y `travel_log_deletions`.

### Entidades por dominio

**Consentimiento, cuentas y roles**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `privacy_notice_versions` | `version` (PK texto), `body_markdown`, `declaration_text`, `revocation_note`, `published_at`, `is_current` | Índice único parcial: una sola versión `is_current` |
| `accounts` | `id`, `telegram_user_id` (bigint, único), `telegram_display_name`, `consent_notice_version` (FK), `consent_accepted_at`, `consent_channel` (`bot`, `mini_app`), `created_at` | Existe solo tras aceptar el aviso (D-008); se borra al revocar y en la eliminación de 2027 |
| `consent_events` | `id` (bigint), `event` (`accepted`, `revoked`), `channel`, `notice_version` (FK), `occurred_at` | Sin identificador de la persona (D-036); `eje_app` solo inserta y lee |
| `provider_registrations` | `id`, `account_id` (FK `CASCADE`), `identity_document_type` (enum `CC`, `CE`, `PPT`, `PA`), `identity_number_encrypted` (bytea), `identity_number_hash` (bytea), `status` (`pending`, `approved`, `rejected`), `created_at`, `decided_at`, `decided_by_account_id`, `rejection_reason` | Únicos parciales por cuenta y por hash del documento cuando el estado es `pending` o `approved` (D-054); disparador que rechaza el registro si el ID tiene rol `admin` activo (D-038) |
| `role_grants` | `id`, `telegram_user_id`, `role` (`admin`, `provider`), `is_principal`, `provider_registration_id` (FK `CASCADE`), `granted_by_account_id`, `granted_at`, `revoked_at`, `revoked_by_account_id` | Único parcial `(telegram_user_id, role)` activo; un solo administrador principal activo; `provider` exige registro aprobado y no coexiste con `admin` (CHECK y disparadores; invariante 4) |
| `bot_sessions` | `account_id` (PK, FK `CASCADE`), `data` (jsonb), `updated_at` | Estado de formularios del bot; el número de identidad solo va sellado con vencimiento (ADR 0015) |
| `processed_updates` | `update_id` (PK bigint), `received_at` | Idempotencia del webhook; sin ID de Telegram |
| `rate_limit_counters` | `account_id` (FK `CASCADE`), `action`, `window_start`, `count` | Contadores solo por cuenta, sin IP (ADR 0006) |

**Catálogos**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `municipalities` | `id`, `name`, `name_normalized` (único), `department`, `general_info`, `zone`, `created_by`, `updated_by`, fechas | Nombre normalizado único; textos no vacíos |
| `categories` | `id`, `name` (≤ 100), `name_normalized`, responsables y fechas | Nombre normalizado único |
| `experience_types`, `establishment_types` | Igual que `categories`, más `is_gastronomic` (por defecto falso) | `eje_app` no puede escribir `is_gastronomic`; la marca la fija la semilla: restaurante y café (D-040) y "Sabores de Caldas" (D-048, D-052) |

**Negocios y fichas**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `businesses` | `id`, `provider_account_id` (FK `SET NULL`), `owner_removed_at`, `created_at` | Unidad de separación de datos (invariante 2) |
| `listings` | `id`, `kind` (`attraction`, `establishment`, `route_experience`), `business_id` (FK, único), `created_by_account_id`, `created_at` | CHECK: atractivo si y solo si no tiene negocio (D-005) |
| `listing_versions` | `id`, `listing_id`, `version_number`, `status` (`draft`, `pending`, `published`, `rejected`, `superseded`), `name` (≤ 100), `name_normalized`, `municipality_id`, `category_id`, `establishment_type_id`, `experience_type_id`, `description`, `schedule`, `contact`, `maps_url`, `guides_info`, `latitude`, `longitude`, `third_party_declared_at`, `submitted_at`, `submitted_by`, `decided_at`, `decided_by`, `rejection_reason`, fechas | Una sola `published` y una sola abierta (`draft` o `pending`) por ficha (únicos parciales); exclusión de nombres duplicados por municipio entre fichas distintas; CHECK de campos obligatorios al enviar (D-003), longitudes (D-042), motivo de rechazo, coherencia de tipo con `kind`, rango de coordenadas y "las dos o ninguna"; disparadores: publicar o rechazar solo desde `pending` y por un administrador activo; una publicada solo pasa a `superseded` (invariante 3) |
| `listing_status_events` | `id` (bigint), `listing_id`, `version_id`, `from_status`, `to_status`, `actor_account_id`, `actor_role` (`provider`, `admin`, `system`), `reason`, `occurred_at` | Historial escrito por disparador |
| `listing_photos` | `id`, `version_id` (FK `CASCADE`), `blob_pathname`, `content_type`, `size_bytes`, `position`, `telegram_file_id`, `uploaded_by`, `created_at` | Disparador con bloqueo: máximo 10 por versión y solo en versiones editables (ADR 0009) |
| `photo_uploads` | `id`, `version_id` (FK `CASCADE`), `requested_by_account_id` (nulo, `SET NULL` desde F038), `pathname`, `declared_size`, `content_type` (`image/jpeg`, `image/png`), `expires_at`, `registered_at`, `created_at` | Subidas firmadas en curso; cuentan para la cuota de fichas |
| `listing_version_recommendations` | `version_id` (FK `CASCADE`), `position` (1 a 10), `recommended_listing_id` (FK `CASCADE`) | PK `(version_id, position)`; sin repetir ficha; disparador: solo en borradores de ficha de prestador, distinta de la propia y con versión publicada (D-210) |

**Solicitudes de información**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `information_requests` | `id`, `listing_id`, `business_id`, `visitor_account_id` (FK `CASCADE`), `requester_name`, `interest_date` (date), `party_size`, `message`, `status` (`new`, `attended`, `closed`), fechas | CHECK `party_size > 0`; disparador de inserción: ficha publicada de un negocio con prestador activo y fecha no pasada; disparador de actualización: solo `new → attended → closed` y solo el dueño del negocio (invariante 5) |
| `information_request_replies` | `id`, `request_id` (FK `CASCADE`), `body`, `sent_by_account_id`, `sent_at` | Disparador: solo el dueño del negocio responde |
| `information_request_status_events` | `id` (bigint), `request_id` (FK `CASCADE`), `from_status`, `to_status`, `actor_account_id`, `occurred_at` | Historial de cambios de estado |

**Rutas viajeras**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `travel_routes` | `id`, `name` (≤ 100), `name_normalized` (único), `description` (≤ 1500, obligatoria), `municipality_id` (opcional), `created_by_account_id`, `updated_by_account_id`, fechas | `eje_app` sin `DELETE` (D-226); se guarda con la función `app.save_travel_route(...)`, que exige de 2 a 10 paradas (D-234) |
| `travel_route_stops` | `travel_route_id` (FK `CASCADE`), `position` (1 a 10), `listing_id` (FK `CASCADE`) | PK `(travel_route_id, position)`; sin repetir ficha; disparador: solo fichas con versión publicada |

**Bitácora viajera (privada)**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `travel_log_entries` | `id`, `account_id` (FK `CASCADE`), `listing_id` (FK `CASCADE`), `created_at`, `marked_on` (columna generada: fecha de `created_at` en America/Bogota) | Único `(account_id, listing_id)`; disparador: solo fichas con versión publicada (D-214) |
| `travel_log_photo_uploads` | `id`, `entry_id` (FK `CASCADE`), `pathname` (único, prefijo `travel-log/`), `content_type` (`image/jpeg`, `image/png`), `declared_size` (1 a 5 000 000), `expires_at`, `registered_at` | Cuentan para la cuota de la bitácora (ADR 0020); al borrarse, un disparador encola el archivo en `travel_log_deletions` |
| `travel_log_photos` | `id`, `entry_id` (FK `CASCADE`), `blob_pathname` (único, prefijo `travel-log/`), `content_type`, `size_bytes` (1 a 5 000 000), `position` (1 a 5), `created_at` | Único `(entry_id, position)`: máximo 5 fotos por lugar; FK compuesta a la subida que la originó; sin `telegram_file_id` |
| `travel_log_deletions` | `pathname` (PK), `retry_until` | Cola de archivos de Blob por borrar tras quitar fotos o lugares; `eje_app` solo lee y borra |

**Operación y cumplimiento**

| Tabla | Columnas principales | Reglas en la base |
| --- | --- | --- |
| `notification_outbox` | `id`, `recipient_telegram_user_id`, `template`, `payload` (jsonb), `status` (`pending`, `sent`, `failed`), `attempts`, `next_attempt_at`, `created_at`, `sent_at` | Se inserta en la misma transacción que la operación (ADR 0007); sin número de identidad |
| `audit_events` | `id` (bigint), `occurred_at`, `actor_account_id` (`SET NULL`), `actor_role`, `action`, `entity_type`, `entity_id`, `details` (jsonb sin datos personales) | `eje_app` solo inserta y lee |
| `retention_settings` | `id` (booleano, una sola fila), `deadline` (2027-01-31), `executed_at` | Lo usa `app.purge_personal_data_at`, que se ejecuta una sola vez |

### Reglas e invariantes protegidos en la base
- **Aprobación y versiones (invariante 3):** únicos parciales de `listing_versions`, disparadores de transición con actor administrador y CHECK de campos obligatorios. Editar una ficha publicada crea un borrador sin tocar la versión visible.
- **Roles (invariante 4):** únicos parciales y disparadores de `role_grants` y `provider_registrations`; administrador y prestador no coexisten en el mismo ID (D-038).
- **Solicitudes (invariante 5):** solo el dueño del negocio cambia el estado y responde; no hay tablas de cupos, reservas ni pagos.
- **Contenido publicado:** paradas de rutas, recomendaciones y lugares de la bitácora solo admiten fichas con versión publicada.
- **Datos personales (invariante 7):** número de identidad cifrado y con hash; `consent_events` sin identificador; cascadas desde `accounts` al revocar; eliminación única con `app.purge_personal_data()` (`SECURITY DEFINER`, sin parámetros) que llama a `app.purge_personal_data_at(p_now)`, que `eje_app` no puede ejecutar.
- **Actor en la base:** los servicios fijan `app.actor_account_id` con `set_config` dentro de cada transacción, y los disparadores lo usan para validar quién hace la transición.
- **Privilegios mínimos:** `eje_app` tiene privilegios por tabla y por columna (por ejemplo, sin escritura sobre `is_gastronomic` ni `DELETE` sobre `travel_routes`); las claves `anon` y `service_role` de Supabase no se usan.

### Límites de fotos
| Límite | Valor |
| --- | --- |
| Fotos por versión de ficha | 10 |
| Fotos por lugar de la bitácora | 5 |
| Tamaño por foto | 5 000 000 bytes, JPEG o PNG |
| Cuota de fotos de fichas | 600 000 000 bytes en producción, configurable (`BLOB_STORAGE_QUOTA_BYTES`) (D-216) |
| Cuota de la bitácora | 300 000 000 bytes en producción, configurable (`BLOB_TRAVEL_LOG_QUOTA_BYTES`) (D-216) |

Subida (ADR 0009): la Mini App pide una URL firmada al backend, que comprueba permisos y límites; sube el archivo directo a Blob; y lo registra. Al registrar, el backend verifica el tamaño real y la firma de imagen y vuelve a comprobar los límites con bloqueo.

## 5. Seguridad y autorización

### Autenticación (ADR 0003)
- **Bot:** Telegram llama al webhook con el secreto `X-Telegram-Bot-Api-Secret-Token`; sin la variable `TELEGRAM_WEBHOOK_SECRET` la aplicación no arranca. El actor sale de `update.from.id`, nunca de `chat_id`.
- **Mini App:** cada petición lleva `Authorization: tma <initData>`, validado con HMAC-SHA256 oficial, comparación en tiempo constante y vigencia de `auth_date`. `initDataUnsafe` nunca se usa en el servidor. Firma inválida: 401 sin consultar la base.
- **Sin sesiones ni cookies:** cada petición se autentica sola; por eso no aplica CSRF.
- **Actor:** `{ telegramUserId, accountId, consentVersion, roles, isPrincipalAdmin }`, construido en el backend. Los roles se leen de `role_grants` en cada operación, de modo que una revocación es inmediata.
- **Administrador principal:** el ID de `PRINCIPAL_ADMIN_TELEGRAM_ID` (D-007); nadie le revoca el rol ni puede revocar su autorización (D-020, D-044).

### Roles y matriz de permisos (resumen)
| Operación | Sin aviso vigente | Visitante | Prestador | Administrador |
| --- | --- | --- | --- | --- |
| Leer y aceptar el aviso | Sí | Sí | Sí | Sí |
| Explorar fichas publicadas, municipios, rutas, recomendaciones y mapa | No (`consent_required`) | Sí | Sí | Sí |
| Revocar mi autorización | Solo si hay cuenta | Sí | Sí | Sí, salvo el principal o el único administrador |
| Registrarse como prestador | No | Sí | No (duplicado) | No (D-038) |
| Enviar solicitud de información | No | Sí | Sí | Sí |
| Fichas, fotos, coordenadas y recomendaciones de su negocio | No | No | Solo sus negocios | No (solo atractivos) |
| Ver y gestionar solicitudes | No | No | Solo sus negocios | No (D-011) |
| Ver tipo y número de documento | No | No | No | Sí |
| Aprobar registros y fichas; autorizar administradores; revocar roles | No | No | No | Sí |
| Municipios, categorías y tipos | No | Leer | Leer | Crear y editar |
| Atractivos y rutas viajeras (sin eliminar rutas, D-226) | No | No | No | Sí |
| Bitácora viajera | No | Solo la propia | Solo la propia | Solo la propia |

En `api/openapi.yaml`, la extensión `x-roles` indica los roles de cada operación (`public`, `telegram_user`, `account_holder`, `consented_user`, `provider`, `admin`) y `x-ownership` la verificación de negocio.

### Medidas de seguridad (ADR 0005 y 0006)
| Requisito | Cómo se cumple |
| --- | --- |
| Verificación en el backend de usuario, rol, negocio y permiso (sección 3.11) | Actor construido en el servidor; servicios como única puerta; una regla de ESLint impide a los adaptadores importar la base; disparadores que comprueban el actor en las transiciones |
| Separación por negocio (sección 3.12) | Filtro por `businesses.provider_account_id`; respuesta 403 sin revelar existencia |
| Datos personales (Ley 1581 de 2012) | Número de identidad cifrado con AES-256-GCM y con hash para detectar duplicados; nunca se muestra al visitante; prueba de autorización (`consent_events`) sin identificador de la persona (D-036); logger con redacción |
| Aviso antes de recolectar (invariante 7) | Sin cuenta no se escribe nada (ni sesión, ni contador, ni idempotencia), salvo el ID de un administrador autorizado (D-037) |
| Confirmación previa (invariante 8) | Campo `confirmed: true` obligatorio en el cuerpo de las operaciones importantes |
| Validación y duplicados | Zod estricto en la API y en el bot; CHECK, índices únicos y restricciones de exclusión en la base |
| Límites de intentos | Tabla `rate_limit_counters` por cuenta y acción; 429 al superarlos |
| Cabeceras | CSP con `frame-ancestors` de Telegram, `nosniff`, `no-referrer`, HSTS; sin CORS (mismo origen) |
| Base de datos no expuesta | Esquema `app` fuera de la Data API, RLS con política solo para `eje_app`; las claves `anon` y `service_role` no se usan |
| Bitácora privada (D-214) | Filtro `account_id = actor` sin excepción para administradores; fotos servidas en flujo por una ruta autenticada con `Cache-Control: private, no-store`; la dirección de Blob no sale del servidor |
| Ubicación del visitante (D-213) | Ninguna operación recibe coordenadas de la persona; "Cerca de mí" calcula en el dispositivo |
| Trazabilidad | `listing_status_events`, `information_request_status_events` y `audit_events` con fecha y responsable |

### Garantía de los invariantes
| Invariante | Servicio y API | Base de datos |
| --- | --- | --- |
| 1. Verificación en cada operación | Actor desde identidad verificada; roles por consulta; 401 y 403 | Rol `eje_app`, RLS, disparadores con actor |
| 2. Separación por negocio | Filtro por el negocio del actor | FK a `businesses`; disparadores |
| 3. Solo el administrador aprueba; el visitante ve solo publicadas | Revisión solo para `admin`; lecturas públicas solo de `published`; borrador separado | Únicos parciales (una publicada y una abierta por ficha), disparador de transiciones, CHECK de motivo y campos |
| 4. Rol solo con ID autorizado | Permiso `provider` solo al aprobar; `admin` solo por autorización | CHECK y disparadores en `role_grants` y `provider_registrations` |
| 5. Sin reservas ni pagos; solo el prestador cambia el estado | No existen endpoints de cupos ni pagos | Enum y disparador `new → attended → closed` con actor dueño |
| 6. Funciona sola | Sin integraciones requeridas | — |
| 7. Ley 1581 | 403 `consent_required`; esquemas sin identidad; revocación transaccional | Cifrado, prueba sin identificador, cascadas al revocar |
| 8. Confirmación previa | `confirmed: true` obligatorio | — |

### Manejo de errores
Formato único `application/problem+json` (RFC 9457) con `code` estable, `detail` en español y `errors[]` por campo. Códigos: 401 sin identidad; 403 sin permiso, recurso ajeno o `consent_required`; 404 inexistente; 409 duplicado, transición inválida o regla protegida; 422 validación o falta de `confirmed`; 429 límite de intentos; 500 error del sistema. Los servicios traducen los errores de PostgreSQL (`23505`, `23P01`, `23514`, `P0001`) a errores de dominio. El bot muestra textos en español sin detalles técnicos.

## 6. Resumen de la API

El contrato es `api/openapi.yaml` (OpenAPI 3.1, versión 0.4.0). Define 62 operaciones; cada una tiene su ruta en `src/app/api/**/route.ts`. Los tipos de la Mini App se generan desde el contrato en `src/shared/api/schema.d.ts` (`pnpm api:types`) y `pnpm api:check` comprueba que no estén desfasados (ADR 0013). Salvo `getHealth`, el webhook y las tareas programadas, todas las operaciones se autentican con `Authorization: tma <initData>`.

| Grupo | Rutas | Operaciones | Quién |
| --- | --- | --- | --- |
| Salud | `/api/health` | `getHealth` | Público |
| Aviso y cuenta | `/api/v1/privacy-notices/current`, `/api/v1/me`, `/api/v1/consents`, `/api/v1/consents/revocations` | `getCurrentPrivacyNotice`, `getMe`, `acceptPrivacyNotice`, `revokeMyAuthorization` | Cualquier persona de Telegram; revocar requiere cuenta |
| Registro de prestadores | `/api/v1/provider-registrations`, `.../me`, `.../{registrationId}/approval`, `.../{registrationId}/rejection` | `createProviderRegistration`, `getMyProviderRegistration`, `listProviderRegistrations`, `approveProviderRegistration`, `rejectProviderRegistration` | Visitante registra; administrador decide |
| Roles | `/api/v1/role-grants`, `.../{grantId}/revocation` | `listRoleGrants`, `authorizeAdministrator`, `revokeRole` | Administrador |
| Municipios y listas cerradas | `/api/v1/municipalities`, `/api/v1/categories`, `/api/v1/experience-types`, `/api/v1/establishment-types` (y `/{id}`) | `list*`, `create*` y `update*` de cada lista (12 operaciones) | Leer: con aviso vigente; crear y editar: administrador |
| Fichas gestionadas | `/api/v1/managed-listings`, `.../{listingId}`, `.../draft`, `.../submission`, `.../status-history`, `.../coordinates` | `listManagedListings`, `createListing`, `getManagedListing`, `saveListingDraft`, `submitListingForReview`, `getListingStatusHistory`, `setAttractionCoordinates` | Prestador (sus negocios) y administrador (atractivos) |
| Fotos de fichas | `/api/v1/managed-listings/{listingId}/versions/{versionId}/photo-uploads`, `.../photos`, `.../photos/{photoId}` | `createPhotoUpload`, `registerPhoto`, `removePhoto` | Prestador (sus negocios) y administrador (atractivos) |
| Revisión | `/api/v1/reviews`, `.../{versionId}`, `.../approval`, `.../rejection` | `listPendingReviews`, `getReview`, `approveListingVersion`, `rejectListingVersion` | Administrador |
| Exploración pública | `/api/v1/public/listings`, `.../{listingId}`, `/api/v1/public/map-markers` | `listPublishedListings`, `getPublishedListing`, `listMapMarkers` | Con aviso vigente; solo versiones publicadas |
| Solicitudes de información | `/api/v1/public/listings/{listingId}/information-requests`, `/api/v1/information-requests`, `.../{requestId}`, `.../replies`, `.../status-changes` | `createInformationRequest`, `listMyBusinessInformationRequests`, `getInformationRequest`, `replyToInformationRequest`, `changeInformationRequestStatus` | Visitante envía; solo el prestador dueño lee, responde y cambia el estado |
| Rutas viajeras | `/api/v1/travel-routes`, `.../{travelRouteId}` | `listTravelRoutes`, `getTravelRoute`, `createTravelRoute`, `updateTravelRoute` | Leer: con aviso vigente; escribir: administrador (sin eliminar) |
| Bitácora viajera | `/api/v1/me/travel-log`, `.../entries`, `.../entries/{entryId}`, `.../photo-uploads`, `.../photos`, `.../photos/{photoId}` | `getMyTravelLog`, `addTravelLogEntry`, `getTravelLogEntry`, `removeTravelLogEntry`, `createTravelLogPhotoUpload`, `registerTravelLogPhoto`, `getTravelLogPhoto`, `removeTravelLogPhoto` | Solo la dueña |
| Telegram | `/api/v1/telegram/webhook` | `receiveTelegramUpdate` | Servidores de Telegram, con secreto |
| Tareas internas | `/api/v1/internal/cron/maintenance`, `/api/v1/internal/cron/retention` | `runMaintenanceJob`, `runRetentionJob` | Vercel Cron, con secreto |

Fuera del contrato existen dos rutas de apoyo a pruebas, `src/app/api/test-storage/upload/[token]` y `read/[token]`, que simulan Blob con un almacén en memoria. Solo responden con `STORAGE_DRIVER=memory` fuera de producción; en cualquier otro caso devuelven 404.

Convenciones del contrato: `confirmed: true` obligatorio en las operaciones importantes (invariante 8); errores en `application/problem+json`; extensiones `x-roles` y `x-ownership` por operación.

## 7. Decisiones clave (ADR)

| ADR | Decisión |
| --- | --- |
| [0001](../adr/0001-monolito-nextjs-con-capa-de-servicios.md) | Monolito Next.js con capa de servicios compartida por bot y Mini App |
| [0002](../adr/0002-garantia-de-invariantes-en-base-de-datos-y-api.md) | Los invariantes se garantizan en la base de datos y en la API, no solo en la interfaz |
| [0003](../adr/0003-autenticacion-sesiones-roles-y-autorizacion.md) | Autenticación por `initData` y secreto del webhook, sin sesiones; roles leídos en cada operación |
| [0004](../adr/0004-modelo-de-fichas-versiones-y-negocios.md) | Prestador, negocio y ficha separados; versiones de ficha con borrador y publicada coexistentes |
| [0005](../adr/0005-datos-personales-consentimiento-y-revocacion.md) | Datos personales, consentimiento, cifrado del documento y revocación |
| [0006](../adr/0006-seguridad-transversal.md) | Seguridad transversal: validación, límites de intentos, cabeceras, RLS y rol `eje_app` |
| [0007](../adr/0007-tareas-programadas-y-en-segundo-plano.md) | Bandeja de salida con `after()` y Vercel Cron diario |
| [0008](../adr/0008-integracion-con-telegram.md) | Integración con Telegram por webhook con grammY e idempotencia |
| [0009](../adr/0009-fotografias-en-vercel-blob-y-limites.md) | Fotos en Vercel Blob privado con URLs firmadas y límites |
| [0010](../adr/0010-region-de-los-servidores.md) | Región São Paulo para base, funciones y fotos |
| [0011](../adr/0011-datos-semilla.md) | Datos semilla y su carga |
| [0012](../adr/0012-publicacion-entornos-y-variables.md) | Publicación, entornos y variables de entorno |
| [0013](../adr/0013-estructura-del-repositorio-y-tipos-compartidos.md) | Estructura del repositorio y tipos compartidos generados desde `api/openapi.yaml` |
| [0014](../adr/0014-herramientas-migraciones-y-pruebas.md) | Herramientas, migraciones y pruebas |
| [0015](../adr/0015-formularios-conversacionales-del-bot.md) | Formularios conversacionales del bot con sesión en base de datos |
| [0016](../adr/0016-ubicacion-por-enlace-de-google-maps.md) | Ubicación por enlace de Google Maps |
| [0017](../adr/0017-mapa-openstreetmap-leaflet-y-cerca-de-mi.md) | Mapa con Leaflet y OpenStreetMap; "Cerca de mí" en el dispositivo |
| [0018](../adr/0018-coordenadas-recomendaciones-y-rutas-viajeras.md) | Coordenadas y recomendaciones en la versión de ficha; rutas viajeras del administrador |
| [0019](../adr/0019-bitacora-viajera-y-privacidad-de-sus-fotos.md) | Bitácora viajera privada y protección de sus fotos |
| [0020](../adr/0020-cuotas-separadas-de-vercel-blob.md) | Cuotas separadas de Vercel Blob para fichas y bitácora |
| [0021](../adr/0021-revocacion-y-eliminacion-con-bitacora-y-rutas.md) | Revocación y eliminación con bitácora y rutas viajeras |

## 8. Limitaciones y pendientes

Estado de construcción (Confirmado): las 51 funcionalidades de `feature_list.json` tienen `passes: true`.

### Limitaciones conocidas
| Limitación | Efecto | Mitigación o decisión |
| --- | --- | --- |
| Sin reintento de la bandeja de salida (D-093, D-201) | Un mensaje que Telegram rechaza no se vuelve a enviar | Envío inmediato con `after()`; riesgo aceptado |
| Supabase Free pausa el proyecto tras 7 días con poca actividad | Puede fallar una demostración o retrasarse la eliminación del 31 de enero de 2027 | Usar el sistema en los días previos; la eliminación corre el primer día en que el proyecto esté activo |
| Datos alojados fuera de Colombia (São Paulo) | Transferencia internacional de datos | Informada en el aviso de privacidad (D-034) |
| Registros de plataforma de Vercel (IP y metadatos) | Datos técnicos fuera del control de la aplicación | La aplicación no los escribe ni los lee; su retención la fija el proveedor |
| `PRINCIPAL_ADMIN_TELEGRAM_ID` vive en las variables de Vercel | La eliminación de 2027 no lo borra | La responsable lo quita o cambia a mano al llegar el plazo |
| Pérdida de `IDENTITY_ENCRYPTION_KEY` | Números de identidad ilegibles | Guardar la clave también fuera de Vercel |
| Sin cuota por persona en la bitácora (D-227) | Una persona podría agotar los 300 MB de la bitácora | Límite de URLs de subida por cuenta; riesgo aceptado |
| Fotos de la bitácora servidas por una función | Más consumo del plan Hobby; respuestas de más de 4,5 MB solo funcionan en flujo | Respuesta en flujo desde Blob (D-278) |
| Borrado en Blob tras la revocación | Si Blob falla, los archivos tardan hasta un día en borrarse | Mantenimiento diario como respaldo (ADR 0021) |
| OpenStreetMap puede bloquear las teselas sin aviso | El mapa no carga | Mensaje claro; "Cerca de mí" y el resto siguen funcionando (RNF-027) |
| `navigator.geolocation` varía según el cliente de Telegram | "Cerca de mí" puede no obtener la ubicación en algún cliente | Mensaje de error y el mapa sigue funcionando |
| La base local (PostgreSQL 17 de Homebrew) no replica el pooler ni los roles de Supabase | Un error exclusivo de la nube no se detecta en local | Cada migración se aplica primero al proyecto de desarrollo |
| La eliminación de datos se ejecuta una sola vez | Los datos recogidos después del 31 de enero de 2027 no tienen plazo de borrado | Pendiente 3 (D-051) |

### Pendientes (abiertos, no bloquean el funcionamiento; el código aplica un valor por defecto)
Tomados de la sección "Pendientes" de `docs/03-arquitectura.md`; la decisión es de la usuaria.

1. **Autorizar como administrador a un prestador activo o con registro pendiente:** por defecto, 409 `role_conflict` (Inferido).
2. **Plazo de conservación de datos recogidos después del 31 de enero de 2027 (D-051):** se decide antes de esa fecha, con una versión nueva del aviso.
3. **Límites de caracteres no cubiertos por D-042:** por defecto, máximo técnico de 4096 caracteres.
4. **Contenido de las semillas** distinto de "Sabores de Caldas": por defecto ninguno; el administrador los crea.
5. **Valores técnicos por defecto para aprobar en conjunto:** "Usuario eliminado" en la trazabilidad, nuevo registro tras un rechazo, vigencia de `initData` de 24 h, límites de intentos por cuenta (registro 5 por hora, solicitudes 10 por día, URLs de subida 30 por hora, actualizaciones del bot 30 por minuto), normalización de nombres, formatos JPEG y PNG, sin acceso del administrador a borradores de prestadores, edición de atractivos publicados limitada a las fotos y vigencia de 10 minutos del número sellado en el bot.
6. **Base local sin Docker (D-063):** confirmar con `SHOW server_version;` que los dos proyectos de Supabase usan PostgreSQL 17.
7. **Valores Inferidos de la ampliación:** "Revocar rol" no borra la bitácora; agregar a la bitácora no pide confirmación (quitar sí); lugar repetido 409; `listMapMarkers` sin paginar; orden de rutas y bitácora; nombre de ruta único; límite de 30 URLs de subida por hora en la bitácora.
8. **OpenStreetMap (D-223):** aceptar el envío del origen de la Mini App como `Referer` y el texto de atribución "© OpenStreetMap contributors".
9. **Descripción de la ruta viajera:** por defecto obligatoria; la base de datos lo exige (`travel_routes_description_check`).
10. **Ubicación en la Mini App de coordenadas, recomendaciones, mapa y bitácora:** por defecto, dentro de los pasos aprobados en D-206 y como entradas del inicio del visitante.
11. **Verificación manual de "Cerca de mí"** en iOS, Android y Desktop antes del despliegue (D-276).

### Diferencias detectadas entre `docs/03-arquitectura.md` y las migraciones
Este entregable describe lo que existe en las migraciones. Para mantener alineado el documento de arquitectura, se registran estas diferencias (Confirmado en el código; el ajuste del documento queda para el architect o la usuaria):
- `travel_log_entries.marked_on` es una columna generada a partir de `created_at` en America/Bogota, no un valor por defecto.
- `travel_log_photos` limita el máximo de 5 fotos con `position between 1 and 5` y el único `(entry_id, position)`, y referencia a su subida con una clave foránea compuesta.
- La tabla `travel_log_deletions` (cola de borrado de archivos de la bitácora, llenada por un disparador) no figura en el modelo de `docs/03-arquitectura.md`.
- `retention_settings.id` es un booleano que fuerza una sola fila.
