# 0019. Bitácora viajera privada por cuenta, con fotos en Vercel Blob privado

- **Estado:** Propuesta
- **Fecha:** 2026-11-25
- **Fuente:** secciones 3.11, 3.15 y 3.16; HU-039 a HU-041; RNF-026; D-214, D-218, D-227, D-229, D-231, D-233; aviso "2026-11-v4", apartados 2, 3, 4, 5 y 12; invariantes 1 y 7. Complementa la ADR 0009 (mecanismo de subida) sin modificarla.

## Contexto
La bitácora guarda lugares de la plataforma que la persona marca como conocidos, con una fecha y hasta 5 fotos privadas de 5 MB por lugar (D-214), sin máximo de lugares ni cuota por persona (D-227). La fecha es la del día en que se marca, puesta por el sistema en America/Bogota (D-231). Solo la persona ve su bitácora: ni prestadores, ni otros visitantes, ni administradores (aviso, apartado 4). Para fotos con otras personas basta la declaración del apartado 2.1 del aviso y un recordatorio visible junto al botón de subir, sin casilla (D-233). En el bot se agregan lugares; en la Mini App se consulta, se quitan lugares y se suben fotos (D-218).

## Decisión
**Modelo.**
- `travel_log_entries`: `id`, `account_id` (FK `accounts`, `ON DELETE CASCADE`), `listing_id` (FK `listings`, `ON DELETE CASCADE`), `marked_on` (`date`, generada desde `created_at` en `America/Bogota`, sin privilegio de columna `INSERT` ni `UPDATE` para `eje_app`, así que la API no puede fijarla, D-231), `created_at`. Único `(account_id, listing_id)` (sin duplicados). Disparador al insertar: la ficha tiene versión `published` (D-214).
- `travel_log_photos`: `id`, `entry_id` (FK `CASCADE`), `blob_pathname` (único), `content_type` (`image/jpeg`, `image/png`), `size_bytes` (CHECK de 1 a 5 000 000), `position`, `created_at`. Disparador con bloqueo de la entrada: como máximo 5 por entrada (D-214).
- `travel_log_photo_uploads`: `id`, `entry_id` (FK `CASCADE`), `pathname`, `declared_size`, `content_type`, `expires_at`, `registered_at`. Cuenta para la cuota de la bitácora mientras no vence (ADR 0020).
- Ninguna de las tres tablas guarda el ID de Telegram ni datos de la ficha; la dueña es la cuenta por `travel_log_entries.account_id`.

**Autorización (invariante 1; RNF-026).**
- Todas las operaciones están bajo `/api/v1/me/travel-log` con `x-roles: [consented_user]` (aviso vigente aceptado; un aviso anterior responde 403 `consent_required`, F049 paso 8).
- El servicio filtra siempre por `account_id = actor.accountId`. Una entrada ajena o inexistente responde 403 `forbidden` sin revelar si existe; una foto inexistente dentro de una entrada propia responde 404 `not_found` (como D-162). No hay excepción para administradores ni prestadores (aviso, apartado 4; F051).
- Agregar un lugar no pide confirmación; quitar un lugar o una foto exige `confirmed=true` (invariante 8; F049, F050).

**Fotos privadas.**
- Mismo almacén privado de Vercel Blob y mismo mecanismo que las fichas (ADR 0009): URL firmada de subida emitida tras verificar la dueña, la entrada, el límite de 5, el tamaño y la cuota; registro con verificación del tamaño real y la firma de bytes; borrado del archivo si el registro falla.
- Prefijo propio `travel-log/<entry_id>/<uuid>.<ext>`, sin ID de Telegram ni nombre del lugar. La lectura pasa por la API, que vuelve a verificar el consentimiento y la propiedad en cada solicitud. La URL firmada de Blob queda en el servidor, y la respuesta de imagen usa `Cache-Control: private, no-store` (F051, paso 5).
- Las fotos de la bitácora no aparecen en la ficha, el mapa, la exploración ni la revisión (D-214): ninguna consulta pública lee estas tablas, y ningún esquema público tiene campos de la bitácora.
- No se envían a Telegram: el bot no muestra la bitácora (D-218), así que no hay `telegram_file_id`.
- La subida no lleva un campo de declaración; la Mini App muestra el recordatorio junto al botón (D-233; texto en el contrato de F050).

**Mantenimiento.** La tarea diaria de mantenimiento (ADR 0007, ADR 0021) debe considerar referenciados los archivos de `travel_log_photos` y las subidas vigentes de `travel_log_photo_uploads`. Hoy solo mira `listing_photos` y `photo_uploads`, así que, sin este cambio, borraría cada día todas las fotos de la bitácora. El cambio es parte de F050.

## Alternativas consideradas
| Alternativa | A favor | En contra |
| --- | --- | --- |
| Reutilizar `listing_photos` y `photo_uploads` con una columna nueva | Menos tablas | Mezcla fotos públicas y privadas; las consultas públicas y las cuotas tendrían que filtrar siempre; riesgo de fuga |
| Almacén de Blob separado para la bitácora | Aislamiento total | Otro almacén y otro token por entorno; la región ya está fijada y el plan incluye un solo GB |
| Fecha de visita escrita por la persona | Más información | Descartada por D-231 |
| RLS por cuenta en PostgreSQL | Defensa adicional en la base | La aplicación usa un solo rol (`eje_app`) por el pooler; el filtro por cuenta va en el servicio, igual que la separación por negocio (ADR 0002) |

## Consecuencias
- Más fácil: borrar la cuenta borra en cascada toda la bitácora en la base (revocación y eliminación del 31 de enero de 2027, ADR 0021).
- Más difícil: los archivos de Blob no se borran en cascada; los servicios los borran después de confirmar la transacción y el mantenimiento recoge los que queden.
- La lectura de cada foto pasa por el servidor y requiere la sesión de su dueña. La aplicación nunca entrega a la Mini App la firma de lectura de Blob. Al quitar un lugar o una foto, la transacción registra las rutas de Blob pendientes de borrar. El mantenimiento conserva ese trabajo hasta que venza cualquier enlace de subida emitido.
