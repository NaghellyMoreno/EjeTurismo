# Plan y evidencias de pruebas funcionales

Eje Turismo. Entregable 04. Fecha de redacción: 2026-12-02.

Documento relacionado: [Especificación funcional](01-especificacion-funcional.md). Las funcionalidades F001 a F054 que aquí se citan son las de `feature_list.json`; las decisiones se citan como D-nnn y están en el registro de decisiones congeladas.

Convención: **Confirmado** es lo observado en informes, pruebas o corridas citados; **Pendiente** es lo que nadie ha podido comprobar todavía. Este documento no inventa cifras: cada una cita su fuente.

## 1. Estrategia y niveles de prueba

Cada funcionalidad tiene un contrato (`contracts/<id>.md`) aprobado antes de codificar, con criterios comprobables y la columna "Tipo" que indica con qué se verifica. Un evaluador de QA independiente del desarrollador recorre cada criterio, prueba al menos un caso límite (datos vacíos, inválidos o sin permisos), revisa los invariantes de CLAUDE.md y escribe `qa/<id>.md`. Solo ese evaluador cambia `passes` a `true` en `feature_list.json`. Quien evalúa sin navegador es `qa-evaluator`; quien necesita pantalla (criterios Playwright) es `qa-evaluator-ui`. Un fallo es un fallo: no se aprueba por "poco grave".

| Nivel | Qué prueba | Carpeta | Comando (de `package.json`) |
| --- | --- | --- | --- |
| Unitarias | Lógica pura, validaciones, esquemas, filtros del registro de eventos, cobertura de operaciones protegidas | `tests/unit` | `pnpm test:unit` |
| Integración con PostgreSQL | Servicios, migraciones, restricciones y rutas API reales contra una base PostgreSQL de pruebas (se crea y se elimina por corrida; ver `tests/helpers/db.ts`, `drop-database.ts`) | `tests/integration` | `pnpm test:integration` |
| Bot | Flujos conversacionales de grammY con dobles de Telegram (`tests/helpers/telegram.ts`, `bot.ts`): comandos, botones, formularios, cancelación y alertas | `tests/bot` | `pnpm test:bot` |
| Playwright e2e | Criterios cuyo resultado se ve en una pantalla de la Mini App | `tests/e2e` (`playwright.config.ts`, 1 trabajador por defecto) | `pnpm test:e2e` (con carga alta se usó `--workers=1` o `--workers=2`) |
| Humo | Dependencias, contrato OpenAPI, base local, tipos y pruebas unitarias | `init.sh` | `./init.sh` (ejecuta `pnpm install --frozen-lockfile`, `pnpm api:check`, `db:bootstrap` y `db:reset` si hay PostgreSQL, `pnpm typecheck` y `pnpm test:smoke`) |

Suite completa de Vitest (unitarias, integración y bot): `pnpm test`; en el equipo del proyecto se corre con `pnpm test --maxWorkers=3` (o `pnpm vitest run --maxWorkers=3`). Comprobaciones estáticas complementarias: `pnpm typecheck`, `pnpm lint`, `pnpm api:lint` y `pnpm api:check` (el esquema `src/shared/api/schema.d.ts` debe coincidir con `api/openapi.yaml`). Reinicio de la base de pruebas: `pnpm db:test:clean`.

Estructura real (conteo al 2026-12-02): `tests/unit` 56 archivos, `tests/integration` 81, `tests/bot` 43 y `tests/e2e` con 26 especificaciones y un asistente (`wizard.ts`); las carpetas `tests/factories` y `tests/helpers` guardan fábricas y utilidades. Playwright cubre solo lo que se ve en pantalla; todo lo demás se prueba en la API y en el bot, porque el backend es quien decide permisos (invariante 1).

## 2. Pruebas obligatorias del dominio

Origen: sección "qa-evaluator" de `docs/guia-agentes.md` (marcadas allí como Inferido, por aprobar). La columna de evidencia indica las pruebas o informes que las cubren; las rutas se verificaron en el repositorio.

| # | Prueba obligatoria | Evidencia (pruebas) | Informes |
| --- | --- | --- | --- |
| 1 | Un prestador no puede ver ni editar el contenido de otro negocio | `tests/integration/listing-isolation.test.ts`, `tests/bot/listing-isolation.test.ts`, `tests/e2e/listing-isolation.spec.ts`, `tests/bot/provider-requests.test.ts` | `qa/F016.md`, `qa/F033.md` |
| 2 | Un visitante no puede ejecutar acciones de administrador ni de prestador (verificado contra el backend) | `tests/bot/role-access-denied.test.ts`, `tests/bot/provider-no-admin.test.ts`, `tests/e2e/provider-no-admin.spec.ts`, `tests/unit/init-data-coverage.test.ts` (operaciones protegidas) | `qa/F007.md`, `qa/F008.md`, `qa/F009.md`, `qa/F041.md` |
| 3 | Contenido sin validar no se presenta como confiable al visitante | `tests/bot/explore-detail.test.ts`, `tests/bot/explore-listings.test.ts`, `tests/bot/recommendations-review.test.ts`, `tests/bot/coordinates-review.test.ts` | `qa/F014.md`, `qa/F022.md`, `qa/F023.md`, `qa/F043.md`, `qa/F046.md` |
| 4 | Al editar una ficha publicada, el visitante sigue viendo la versión anterior hasta la aprobación | `tests/bot/listing-edit-published.test.ts`, `tests/e2e/listing-edit-published.spec.ts` | `qa/F015.md` |
| 5 | El prestador recibe la alerta de Telegram al llegar una solicitud y esta pasa por nueva, atendida y cerrada | `tests/bot/information-request-alert.test.ts`, `tests/integration/information-request-alert.test.ts`, `tests/bot/information-request.test.ts`, `tests/integration/information-request-http.test.ts` | `qa/F030.md`, `qa/F031.md`, `qa/F032.md`, `qa/F033.md` |
| 6 | Registro duplicado o inconsistente es rechazado | `tests/bot/authorize-admin-conflict.test.ts`, `tests/bot/session-conflict.test.ts`, `tests/bot/provider-registration.test.ts`, `tests/integration/catalogs-http.test.ts` | `qa/F002.md`, `qa/F004.md`, `qa/F010.md`, `qa/F011.md` |
| 7 | Flujo del visitante: explorar por municipio y categoría, ver ficha, abrir ubicación, ver horarios y contacto | `tests/bot/explore.test.ts`, `tests/bot/explore-listings.test.ts`, `tests/bot/explore-detail.test.ts`, `tests/bot/map-button.test.ts`, `tests/e2e/map.spec.ts`, `tests/e2e/maps-location.spec.ts` | `qa/F022.md`, `qa/F023.md`, `qa/F021.md`, `qa/F024.md`, `qa/F047.md` |
| 8 | Cancelación de formularios conversacionales y manejo de entradas inválidas | `tests/bot/form-cancel-errors.test.ts` | `qa/F028.md` |
| 9 | Datos personales solo accesibles a quien está autorizado | `tests/bot/identity-privacy-bot.test.ts`, `tests/integration/identity-privacy-http.test.ts`, `tests/integration/identity-privacy-errors.test.ts`, `tests/bot/travel-log-photos-private.test.ts`, `tests/e2e/travel-log-privacy.spec.ts` | `qa/F027.md`, `qa/F051.md` |
| 10 | Evidencias de pruebas guardadas | `qa/<id>.md` de cada funcionalidad, `qa/revision-final.md` y `qa/evidencia/` (ver sección 4) | Este documento |

Estado de la cobertura de invariantes: `qa/revision-final.md` (2026-11-21, commit 70b383f) verificó los 8 invariantes de CLAUDE.md con veredicto PASA para las 35 funcionalidades de entonces; las funcionalidades F037 a F054 se evaluaron después y cada informe repite la revisión de los invariantes que toca.

## 3. Matriz de funcionalidades (F001 a F054)

Son 51 funcionalidades: F019, F025 y F026 no existen en `feature_list.json` (retiradas por D-030, según `qa/revision-final.md`). Las 51 tienen `passes: true` en `feature_list.json` y su informe en `qa/`.

"Tipo de pruebas" indica los niveles donde hay archivos de prueba que citan la funcionalidad (búsqueda del identificador en `tests/`); es una referencia de cobertura, no un conteo exacto de casos. Los criterios de cada funcionalidad están en `contracts/<id>.md`.

| Id | Funcionalidad (resumen) | Veredicto QA (vigente) | Informe | Tipo de pruebas |
| --- | --- | --- | --- | --- |
| F001 | Al iniciar el bot por primera vez, el usuario ve el aviso de privacidad y tratamiento de… | PASA | `qa/F001.md` | unitaria, integración, bot |
| F002 | Un usuario que aceptó el aviso se registra en el bot como prestador con su número de… | PASA | `qa/F002.md` | unitaria, integración |
| F003 | El administrador consulta en el bot los registros pendientes de prestadores, con su… | PASA | `qa/F003.md` | unitaria, integración, bot |
| F004 | El administrador principal, fijado por su ID de Telegram en la configuración de la… | PASA | `qa/F004.md` | integración |
| F005 | Un prestador o administrador autorizado abre el bot y ve el menú de su rol sin repetir el… | PASA | `qa/F005.md` | integración, bot, Playwright |
| F006 | Con la opción "Revocar rol" del menú de administrador, el administrador quita, con… | PASA | `qa/F006.md` | unitaria, integración, bot, Playwright |
| F007 | Un visitante, un usuario con registro pendiente o una petición sin identidad de Telegram… | PASA (cobertura diferida, D-137) | `qa/F007.md` | unitaria, integración, bot |
| F008 | Un prestador autorizado no puede ejecutar acciones de administrador (autorizar IDs,… | PASA (cobertura parcial diferida a F014) | `qa/F008.md` | integración, bot, Playwright |
| F009 | El backend rechaza toda petición de la Mini App cuyos datos de inicio de Telegram no… | PASA | `qa/F009.md` | unitaria, integración, Playwright |
| F010 | El administrador crea y edita municipios con confirmación, sin duplicados y con registro… | PASA | `qa/F010.md` | unitaria, integración, Playwright |
| F011 | El administrador crea y edita categorías y tipos de experiencia, sin duplicados; son… | PASA | `qa/F011.md` | unitaria, integración, Playwright |
| F012 | El administrador registra en la Mini App la ficha de un atractivo turístico (natural,… | PASA | `qa/F012.md` | unitaria, integración, Playwright |
| F013 | El prestador registra en la Mini App la ficha de su establecimiento o alojamiento con los… | PASA | `qa/F013.md` | unitaria, integración, Playwright |
| F014 | El administrador aprueba en el bot una ficha pendiente (pasa a publicada y la ve el… | PASA | `qa/F014.md` | unitaria, integración, bot, Playwright |
| F015 | Al editar una ficha publicada se crea una versión pendiente; el visitante sigue viendo la… | PASA | `qa/F015.md` | unitaria, integración, bot, Playwright |
| F016 | Un prestador no puede ver, editar ni enviar a revisión las fichas de otro negocio,… | PASA | `qa/F016.md` | unitaria, integración, bot, Playwright |
| F017 | El prestador registra una ficha de tipo de establecimiento restaurante o café, o una… | PASA | `qa/F017.md` | unitaria, integración, bot, Playwright |
| F018 | El prestador registra una ruta, recorrido, actividad o experiencia con su tipo de… | PASA | `qa/F018.md` | unitaria, integración, bot, Playwright |
| F020 | El prestador o el administrador agrega fotografías a una ficha propia; se rechazan… | PASA | `qa/F020.md` | unitaria, integración, bot, Playwright |
| F021 | El prestador o el administrador registra la ubicación de una ficha con un enlace de… | PASA | `qa/F021.md` | unitaria, integración, bot, Playwright |
| F022 | El visitante, sin registro, explora en el bot por municipio y categoría con botones y ve… | PASA | `qa/F022.md` | unitaria, bot |
| F023 | El visitante abre en el bot la ficha de detalle de un elemento publicado y ve… | PASA | `qa/F023.md` | unitaria, bot |
| F024 | El visitante filtra en el bot las rutas y experiencias publicadas por tipo de… | PASA | `qa/F024.md` | unitaria, integración, bot |
| F027 | El número de identidad del prestador nunca se muestra al visitante ni a otros… | PASA (1.ª evaluación FALLA por redacción del contrato; reevaluada PASA) | `qa/F027.md` | unitaria, integración, bot |
| F028 | En cualquier formulario conversacional del bot, el usuario puede cancelar sin que se… | PASA | `qa/F028.md` | unitaria, bot |
| F029 | El administrador consulta el historial de estados de una ficha con fecha y hora,… | PASA | `qa/F029.md` | unitaria, integración, bot |
| F030 | Desde una ficha publicada de un prestador, el visitante envía por el bot una solicitud de… | PASA | `qa/F030.md` | unitaria, integración, bot |
| F031 | Al registrarse una solicitud, el prestador del negocio recibe una alerta en Telegram con… | PASA | `qa/F031.md` | unitaria, integración, bot |
| F032 | El prestador responde una solicitud por el bot en texto libre (D-010), el visitante… | PASA | `qa/F032.md` | unitaria, integración, bot |
| F033 | Solo el prestador del negocio ve los datos de sus solicitudes y cambia su estado; otro… | PASA | `qa/F033.md` | integración, bot |
| F034 | En el inicio del bot, un usuario que aceptó el aviso usa la opción "Revocar mi… | PASA (3 observaciones) | `qa/F034.md` | unitaria, integración, bot |
| F035 | Cuando un prestador revoca su autorización en el bot, se borran su número de identidad y… | PASA | `qa/F035.md` | unitaria, integración, bot |
| F036 | Quien entra primero por la Mini App ve el mismo aviso de privacidad y la misma… | PASA | `qa/F036.md` | unitaria, integración, bot, Playwright |
| F037 | Cuando un visitante revoca su autorización, sus solicitudes se borran de inmediato y el… | PASA | `qa/F037.md` | integración, bot |
| F038 | Eliminación de datos del 31 de enero de 2027: ese día se borran cuentas, permisos,… | PASA | `qa/F038.md` | unitaria, integración |
| F039 | Al publicarse el aviso de privacidad "2026-11-v4" de docs/05-aviso-privacidad.md, con los… | PASA | `qa/F039.md` | unitaria, integración, bot, Playwright |
| F040 | El administrador arma en la Mini App (D-218) una ruta viajera: itinerario con nombre de… | PASA | `qa/F040.md` | unitaria, integración, Playwright |
| F041 | Solo un administrador crea o edita rutas viajeras: el backend rechaza las peticiones sin… | PASA | `qa/F041.md` | unitaria, integración |
| F042 | El visitante consulta en el bot (D-218) las rutas viajeras: elige "Rutas viajeras" en la… | PASA | `qa/F042.md` | unitaria, bot |
| F043 | El prestador agrega en la Mini App (D-218) hasta 10 recomendaciones de lugares publicados… | PASA | `qa/F043.md` | unitaria, integración, bot, Playwright |
| F044 | En el detalle de una ficha publicada en el bot (D-218), el visitante ve los lugares… | PASA | `qa/F044.md` | unitaria, integración, bot |
| F045 | El backend valida las recomendaciones: un prestador no cambia las de una ficha de otro… | PASA | `qa/F045.md` | unitaria, integración |
| F046 | El prestador o el administrador registra en la Mini App (D-218) coordenadas opcionales de… | PASA | `qa/F046.md` | unitaria, integración, bot, Playwright |
| F047 | El visitante abre en la Mini App (D-218) un mapa de OpenStreetMap con Leaflet que muestra… | PASA (3 evaluaciones FALLA previas; 4.ª del 2026-12-01 PASA) | `qa/F047.md` | unitaria, integración, bot, Playwright |
| F048 | En el mapa de la Mini App (D-218), "Cerca de mí" pide permiso para usar la ubicación y,… | PASA | `qa/F048.md` | unitaria, integración, bot, Playwright |
| F049 | El usuario marca como conocidos en su bitácora viajera lugares de la plataforma desde el… | PASA | `qa/F049.md` | unitaria, integración, bot, Playwright |
| F050 | En la Mini App (D-218), el usuario sube fotos privadas a cada lugar de su bitácora,… | PASA | `qa/F050.md` | unitaria, integración, bot, Playwright |
| F051 | La bitácora y sus fotos son privadas: otra cuenta, un prestador o un administrador no… | PASA | `qa/F051.md` | integración, Playwright |
| F052 | Las cuotas de fotos quedan separadas: 600 MB para fotos de fichas y 300 MB para la… | PASA | `qa/F052.md` | unitaria, integración, Playwright |
| F053 | Al revocar su autorización en el inicio del bot o en la pestaña Cuenta de la Mini App… | PASA (con desvíos del contrato) | `qa/F053.md` | unitaria, integración, bot, Playwright |
| F054 | La eliminación de datos del 31 de enero de 2027 (F038) borra también las bitácoras, sus… | PASA (con desvíos del contrato) | `qa/F054.md` | integración, bot |

## 4. Evidencias

### 4.1 Cifras de la última corrida registrada

| Dato | Cifra | Fuente |
| --- | --- | --- |
| `./init.sh` | termina bien: 56 archivos y 550 pruebas de humo | `qa/F054.md`, sección Ejecución |
| `pnpm vitest run --maxWorkers=3` (suite completa), 3.ª corrida de F054 | 180 de 180 archivos y 3593 de 3593 pruebas pasan | `qa/F054.md`, sección Ejecución; `progress.md`, línea de F054 (2026-12-02) |
| 1.ª y 2.ª corridas de F054 | 3592 de 3593 en ambas; fallo por tiempo agotado de 60 s en `travel-routes-db.test.ts` (criterio 26) y un caso sin identificar, probablemente `tests/bot/retention-routes.test.ts` | `qa/F054.md` |
| Archivos de retención y rutas juntos | 56 de 56 | `qa/F054.md` |
| Playwright (`pnpm test:e2e`) | 482 de 482 (no se corrió en F054, ningún criterio lo usa; la cifra es la de F053) | `progress.md`, línea de F053 (2026-12-02) |
| `pnpm typecheck`, `pnpm lint`, `pnpm api:check` | 0 errores | `progress.md`, líneas de F053 y F054 |
| Suite completa del 2026-11-21 (35 funcionalidades) | 134 archivos y 2298 de 2298 pruebas; humo 411 de 411; 19 migraciones | `qa/revision-final.md` |

### 4.2 Corrida de esta redacción

El 2026-12-02 (06:08 a 06:14, hora local del equipo) se ejecutó una vez `pnpm test --maxWorkers=3` sobre el árbol del repositorio (solo estaba sin rastrear `docs/entregables/`). Resultado real: **180 de 180 archivos y 3593 de 3593 pruebas pasan**, duración 388,70 s, código de salida 0. Coincide con la 3.ª corrida de `qa/F054.md`. No se ejecutaron Playwright ni `./init.sh` en esta redacción.

### 4.3 Hallazgos relevantes de QA

| Funcionalidad | Hallazgo | Estado | Fuente |
| --- | --- | --- | --- |
| Revisión final | H1 (media): `vercel.json` programaba `/api/v1/internal/cron/outbox`, ruta que no existe (solo `maintenance` y `retention`); el OpenAPI y la ADR 0007 aún la describían | Hallazgo confirmado el 2026-11-21; este documento no verifica si se corrigió después | `qa/revision-final.md` |
| Revisión final | H2 (menor): `.gitignore` excluye `qa/evidencia/`, por lo que las evidencias locales no se rastrean en git | Pendiente de decisión de la usuaria (puede ser a propósito por tamaño o privacidad) | `qa/revision-final.md` |
| F027 | 1.ª evaluación FALLA por desajuste de redacción del contrato (el sistema no filtraba el número de identidad); contrato ajustado y reevaluada PASA | Corregido | `qa/F027.md` |
| F037 | Fallos en los criterios 5 y 28, corregidos tras el commit 024e5d5 | Corregido, reevaluada PASA | `qa/F037.md` |
| F047 | Criterio 5 (volver en el historial de la Mini App) y criterio 20 partes a, b y c (aviso de imágenes del mapa); 3 intentos de corrección (D-270 fue el último) | Corregido; 4.ª evaluación del 2026-12-01 PASA con los 33 criterios | `qa/F047.md`; `progress.md` (F047, corregir) |
| F032 | Reevaluada el 2026-11-21 con D-193; 25 criterios pasan | Corregido | `qa/F032.md` |
| F052, F053, F054 | Tiempos agotados intermitentes bajo carga en la suite completa y en Playwright | Abierto como riesgo (sección 6) | `qa/F052.md`, `qa/F053.md`, `qa/F054.md` |
| F053 | Desvíos del texto del contrato (criterios 5, 8, 19 y 22) | Aceptados; el código cumple (sección 6) | `qa/F053.md` |
| F054 | Desvío del criterio 6 (hueco en las posiciones de la ruta) | Aceptado (sección 6) | `qa/F054.md` |

### 4.4 Carpeta `qa/evidencia/`

Contiene salidas y capturas locales de 20 funcionalidades: F003, F005, F006, F007, F011, F012, F013, F014, F028, F034, F039, F040, F041, F042, F043, F044, F045, F046, F047 y F051. Ejemplos: `qa/evidencia/F003/pnpm-test.txt`, `qa/evidencia/F005/trazas` y `qa/evidencia/F047/*.png` (capturas del mapa y del aviso de imágenes). Las demás funcionalidades citan en su informe los archivos de prueba por nombre. Advertencia: según `qa/revision-final.md` (H2), `.gitignore` excluye esta carpeta, así que no viaja con el repositorio; hay que entregarla aparte si se quiere como evidencia.

## 5. Pruebas manuales y comprobaciones de despliegue (Pendiente)

Todo lo siguiente sigue Pendiente: no se ha ejecutado y no se da por aprobado.

| # | Pendiente | Origen | Quién |
| --- | --- | --- | --- |
| 1 | Publicar el aviso de privacidad "2026-11-v4" en producción solo en el despliegue final | D-244 | Usuaria, al desplegar |
| 2 | Comprobar en Vercel el valor de las cuotas de fotos (600 MB fichas y 300 MB bitácora) | D-282, F052 | Usuaria, al desplegar |
| 3 | Probar que el acceso directo a Vercel Blob a una foto de la bitácora no es posible desde fuera de la app | D-281, F051 | Prueba manual de despliegue |
| 4 | Pruebas con Vercel Blob real (hasta ahora solo almacén de pruebas): subida y borrado de fotos de la bitácora y borrado por la eliminación del 31 de enero de 2027 | F050 (N1, D-278) y F054 (D5) | Con Blob de desarrollo antes de publicar |
| 5 | Probar "Cerca de mí" con Telegram real en iOS, Android y Desktop (permiso de ubicación) | F048 | Usuaria |
| 6 | Probar el mapa con OpenStreetMap real | F047 | Usuaria |
| 7 | Corrección del posible exceso del límite de mensaje de Telegram en el detalle del bot con textos largos con emojis: sin verificar | D-266 | Aparte, antes del despliegue final |
| 8 | Corrección de las cabeceras de seguridad (ADR 0006) y de la CSP (ADR 0017): sin verificar | D-268 | Aparte, antes del despliegue final |
| 9 | Webhook del bot, `CRON_SECRET` y tareas cron en la plataforma | `qa/revision-final.md` (Pendiente) | Al desplegar |
| 10 | Rendimiento y accesibilidad (RNF-019): cifras sin definir | `qa/revision-final.md` | Usuaria define |

Nota sobre dispositivos: F021/F023 sí tienen una confirmación real de la usuaria en un teléfono Android (Xiaomi Redmi Note 14 Pro) para abrir Google Maps (`qa/F021.md`, `qa/F023.md`, D-163); no cubre el resto de los pendientes anteriores.

## 6. Limitaciones

- **Pruebas intermitentes por tiempo agotado bajo carga.** Con `--maxWorkers=3` la suite completa falla a veces un caso por tiempo agotado de 60 s, distinto en cada corrida, que desaparece al repetir (F052, F053 y F054). En Playwright con 2 trabajadores fallaron unas 10 en una corrida de F053 por carga y pasaron 85 de 85 con `--workers=1`. No se ha reproducido ninguna en aislado ni atribuido a una funcionalidad, pero una cayó en una prueba de F054; se registra como riesgo y merece revisión aparte (`qa/F053.md`, `qa/F054.md`).
- **Desvíos del contrato de F053** (aceptados por QA; el código cumple): criterio 22, revocar con aviso anterior responde 200 y no 403 (ADR 0005, OpenAPI, F034), y lo que se protege es `getMyTravelLog` con 403 `consent_required`; criterio 8, el título "Sin cuenta" es solo interno y la API responde 403 "Acceso denegado"; criterios 5 y 19, la cola `travel_log_deletions` queda vacía solo con filas vencidas, y el criterio 19 se prueba en integración y no en Playwright (`qa/F053.md`, "Desvíos").
- **Desvío del contrato de F054:** criterio 6, "numeradas 1 y 2 sin hueco" no se cumple en la base: la ruta R1 queda en las posiciones 1 y 3 (D-234 no exige renumerar); la API sí las numera 1 y 2 (criterio 7). También hay una fila del criterio 13 sin cierre `|` (`qa/F054.md`).
- **Almacén de archivos simulado.** Las pruebas usan un almacén en memoria en lugar de Vercel Blob; por eso Blob real es Pendiente (sección 5). El almacén en memoria vive en el proceso del servidor de Playwright, razón por la que algunos criterios de borrado se prueban en integración (`qa/F053.md`).
- **Sin Telegram, Vercel ni navegador de dispositivo real**, salvo la confirmación en Android citada. La corrida con navegador automatizado no sustituye las pruebas en iOS, Android y Desktop.
- **Cobertura diferida:** F007 (crear una ficha, D-137) y F008 (literal del paso 3 hasta F014) tienen cobertura diferida declarada en su informe.
- **Evidencias fuera de git:** `qa/evidencia/` está ignorada (sección 4.4).
- **Alcance de esta matriz:** el veredicto es el vigente de cada informe; un informe puede conservar evaluaciones previas con FALLA ya corregidas (F027, F047). La columna "Tipo de pruebas" es aproximada.
