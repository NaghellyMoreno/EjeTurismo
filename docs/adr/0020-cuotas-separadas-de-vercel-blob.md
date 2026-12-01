# 0020. Cuotas separadas de Vercel Blob: 600 MB para fichas y 300 MB para la bitácora

- **Estado:** Propuesta; ajustada por D-278 (tope por foto de la bitácora y contadores de subida)
- **Fecha:** 2026-11-25; actualizada el 2026-12-01 (D-278)
- **Fuente:** HU-017, HU-041; RNF-024; D-031, D-042, D-214, D-216, D-227, D-237, D-278. Sustituye, solo en la cuota global, lo que dice la ADR 0009 (900 MB, D-042); el resto de la ADR 0009 sigue vigente y no se edita.

## Contexto
D-216 sustituye la cuota global de 900 MB de D-042 por dos cuotas: 600 MB para las fotos de fichas y 300 MB para la bitácora; una no consume la otra. No hay cuota por persona (D-227). El plan Hobby de Vercel Blob incluye 1 GB, y si se supera, el almacén queda inaccesible (riesgo ya registrado). Los dos tipos de foto viven en el mismo almacén privado (ADR 0019).

## Decisión
- **Fichas:** la variable existente `BLOB_STORAGE_QUOTA_BYTES` pasa a ser la cuota de fotos de fichas, con valor de producción `600000000` y valor por defecto en el código `600000000`. Se calcula igual que hoy: suma de `size_bytes` de `listing_photos` (por archivo distinto) más las subidas vigentes de `photo_uploads`. No cuenta la bitácora, porque vive en otras tablas. Conservar el nombre evita cambiar la configuración de Vercel y las pruebas de F020 (Inferido).
- **Bitácora:** variable nueva `BLOB_TRAVEL_LOG_QUOTA_BYTES`, con valor de producción `300000000` y valor por defecto en el código `300000000`, validada al iniciar como las demás: un valor no numérico, cero o negativo impide arrancar. Se calcula como la suma de `size_bytes` de `travel_log_photos` más las subidas vigentes de `travel_log_photo_uploads` de todas las cuentas (una sola cuota global, sin cuota por persona, D-227). Las subidas vencidas no cuentan.
- Cada cuota se comprueba al emitir la URL de subida y otra vez al registrar, con bloqueo (`pg_advisory_xact_lock` con una clave por cuota), para que dos subidas simultáneas no la superen. Al superarla se responde 409 `storage_quota_exceeded` con un `detail` distinto para fichas y bitácora ("Se alcanzó la cuota de fotos de la bitácora." en la bitácora).
- **Tamaño por foto (D-278).** El máximo es 5 000 000 bytes en los dos tipos de foto, pero se fija distinto: en las fichas lo da `PHOTO_MAX_BYTES` (5 000 000 por defecto, configurable por entorno); en la bitácora es una constante de 5 000 000 en el servidor y en la Mini App, que no lee `PHOTO_MAX_BYTES` (D-214 fija 5 MB por foto). Cambiar `PHOTO_MAX_BYTES` no cambia el tope de la bitácora. El CHECK de `travel_log_photos.size_bytes` (1 a 5 000 000) y el `maximum: 5000000` de `PhotoUploadRequest.sizeBytes` lo respaldan en la base y en el contrato.
- **Contadores de subida independientes (D-278).** El límite de intentos de URLs de subida de la bitácora es de 30 por hora y cuenta (D-237) y usa su propia acción en `rate_limit_counters`, `travel_log_photo_upload`; el de las fichas usa `photo_upload` (ADR 0006, F020). Reservas de un tipo no restan a las del otro, aunque compartan el mismo valor de regla.
- Siguen vigentes 10 fotos y 2 GB por versión de ficha (D-031, D-042) y 5 fotos por lugar de la bitácora (D-214).
- En vista previa y en pruebas, las dos variables se bajan para probar el rechazo (F052).

## Alternativas consideradas
| Alternativa | A favor | En contra |
| --- | --- | --- |
| Renombrar a `BLOB_LISTING_QUOTA_BYTES` | Nombre más claro | Cambia la configuración ya desplegada y las pruebas de F020 |
| Medir el uso real con `list()` de Blob | Refleja el almacén | No separa por tipo sin recorrer prefijos, es más lento y cuenta archivos sin referencia |
| Cuota por persona en la bitácora | Reparto justo | Descartada por D-227 |
| Leer `PHOTO_MAX_BYTES` también en la bitácora | Un solo parámetro | D-214 fija 5 MB por foto en la bitácora; un cambio pensado para las fichas la alteraría sin decisión. Descartada por D-278 |
| Un solo contador `photo_upload` para fichas y bitácora | Menos acciones | Las subidas de un tipo agotarían las del otro. Descartada por D-278 |

## Consecuencias
- La suma de las dos cuotas (900 MB) deja el mismo margen que antes respecto al GB del plan.
- Una persona puede llenar la cuota de la bitácora para todas (D-227 no fija cuota por persona). Se mitiga con el límite de intentos de URLs de subida (ADR 0006) y se registra como riesgo.
- `PHOTO_MAX_BYTES` solo rige las fichas; la descripción de `PhotoUploadRequest.sizeBytes` en `api/openapi.yaml` lo dice, y `src/shared/api/schema.d.ts` se regenera para reflejarlo (`pnpm api:types`).
