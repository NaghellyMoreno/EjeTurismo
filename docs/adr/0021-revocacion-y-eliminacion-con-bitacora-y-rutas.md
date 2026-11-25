# 0021. Revocación y eliminación del 31 de enero de 2027 con bitácora y rutas viajeras

- **Estado:** Propuesta
- **Fecha:** 2026-11-25
- **Fuente:** sección 3.15; HU-042; RNF-021, RNF-028; D-019, D-020, D-043, D-197 a D-199, D-206, D-214, D-220, D-224, D-232, D-234; aviso "2026-11-v4", apartados 6 y 9. Complementa la ADR 0005 y la ADR 0007 sin modificarlas.

## Contexto
Al revocar, en el inicio del bot o en la pestaña Cuenta de la Mini App (D-206, D-224), se borran de inmediato los lugares, fechas y fotos de la bitácora, también los archivos del almacén (D-214). Los cuatro mensajes de confirmación por rol agregan la frase del punto 2.2 del aviso; su texto se aprueba en el contrato de F053 (D-232). El administrador principal y el único administrador no pueden revocar (D-020). La eliminación del 31 de enero de 2027 borra las bitácoras y conserva las rutas viajeras sin las paradas que sean fichas de prestadores (D-220); una ruta con menos de 2 paradas se conserva visible (D-234). El inicio de la Mini App (M02) ya no tiene "Revocar mi autorización": está solo en Cuenta (D-206).

## Decisión
**Revocación (`revokeMyAuthorization`, F053).**
- En la misma transacción de hoy (ADR 0005, F034 a F037), antes de borrar la cuenta, se leen los `blob_pathname` de `travel_log_photos` y los `pathname` de `travel_log_photo_uploads` de sus entradas. El borrado de la cuenta elimina en cascada entradas, fotos y subidas.
- Después de confirmar la transacción y antes de responder, el servicio borra esos archivos de Blob con `del()` en lotes. Si Blob falla, la respuesta sigue siendo 200 (la base ya no tiene datos de la bitácora y los archivos quedan sin referencia ni forma de obtener una URL firmada), se registra el error sin datos personales y la tarea de mantenimiento los borra en su siguiente ejecución, como máximo al día siguiente (riesgo registrado).
- Las reglas por rol no cambian: si el administrador principal o el único administrador intenta revocar, responde 409 y la bitácora queda igual (D-020).
- "Revocar rol" (`revokeRole`) no toca la bitácora: la cuenta sigue existiendo (Inferido, F053).
- Los textos de los cuatro mensajes (`selfRevoke.confirm`, `confirmProvider`, `confirmAdmin`, `confirmProviderAdmin`) los usan el bot y la Mini App; su redacción la aprueba la usuaria en el contrato de F053 (D-232). La API no cambia de forma: `RevocationResult` sigue igual.

**Quitar un lugar o una foto (F049, F050).** Mismo patrón: transacción en la base, borrado en Blob después de confirmar y respaldo en el mantenimiento.

**Eliminación del 31 de enero de 2027 (F054).**
- `app.purge_personal_data_at(p_now)` sigue siendo una sola transacción que se ejecuta una vez (ADR 0007, D-197, D-198). Al borrar las cuentas se borran en cascada las bitácoras. Al borrar las fichas de prestadores se borran en cascada sus paradas en `travel_route_stops` y sus recomendaciones. Las rutas viajeras se conservan con las paradas que queden (atractivos), en su orden, aunque queden con 0 o 1 parada (D-234). `travel_routes.created_by_account_id` y `updated_by_account_id` quedan en nulo.
- Para que la cascada no dependa del orden, la función borra explícitamente, en este orden: `travel_log_photo_uploads`, `travel_log_photos`, `travel_log_entries` y luego las paradas de fichas de prestadores, antes de lo que ya borraba.
- Una segunda ejecución no cambia nada (`executed_at`, D-043).
- Los archivos de Blob de la bitácora los borra la tarea de mantenimiento, igual que las fotos de fichas de prestadores (D-197). Por eso F054, paso 2, se verifica después de ejecutar el mantenimiento.

**Mantenimiento (`runMaintenanceJob`).** Considera referenciados los archivos de `listing_photos`, `travel_log_photos` y las subidas vigentes de `photo_uploads` y `travel_log_photo_uploads`. Sigue sin tocar la base de datos (D-197).

## Alternativas consideradas
| Alternativa | A favor | En contra |
| --- | --- | --- |
| Borrar en Blob dentro de la transacción | El archivo y la fila desaparecen juntos | Una llamada de red dentro de la transacción alarga los bloqueos; un fallo de Blob impediría revocar, contra el derecho de la persona |
| Borrar en Blob solo con el mantenimiento | Más simple | No cumple "de inmediato" (D-214, aviso, apartado 9) |
| Borrar las rutas que queden con menos de 2 paradas | Respeta el mínimo de D-222 | Descartada por D-234 |

## Consecuencias
- Más fácil: la revocación no puede quedar a medias en la base; lo único que puede tardar es el borrado del archivo, que ya es inaccesible.
- Más difícil: las pruebas de F053 deben verificar el almacén después de la respuesta, y las de F054 después del mantenimiento.
- La migración de F054 reemplaza `app.purge_personal_data_at`; las guardas de pruebas sobre el orden de las migraciones de F038 se verán afectadas (riesgo).
