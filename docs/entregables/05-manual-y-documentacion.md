# Manual breve de uso y documentación técnica básica: Eje Turismo

- **Entregable:** manual breve de uso y documentación técnica básica.
- **Fecha:** 2 de diciembre de 2026.
- **Fuentes:** `README.md`, `CLAUDE.md`, `init.sh`, `package.json`, `.env.example`, `vercel.json`, `scripts/`, `docs/05-aviso-privacidad.md`, `docs/historias-de-usuario.md`, los textos del bot (`src/bot/texts/es.ts`) y de la Mini App (`src/miniapp/texts.ts`), la barra de navegación (`src/miniapp/shell.tsx`), los contratos de `contracts/` y el registro de decisiones congeladas (citadas como D-NNN).
- **Documentos relacionados (no se copian aquí):** [Especificación funcional](01-especificacion-funcional.md) y [Especificación técnica](02-especificacion-tecnica.md).
- **Marcas:** **Confirmado** (sale del contexto, de una decisión congelada o del código), **Inferido** (deducción no aprobada como regla), **Pendiente** (falta información o no existe en el repositorio).
- Los textos entre comillas son los que el bot y la Mini App muestran tal cual.

---

# Parte A. Manual de uso por rol

## A.1. Antes de empezar (todos los roles)

### Cómo entrar

| Canal | Cómo se abre | Estado |
| --- | --- | --- |
| Bot de Telegram | Buscar el bot en Telegram y enviar `/start`. Es el único comando registrado ("Mostrar el menú") | Confirmado (`src/bot/commands.ts`) |
| Mini App desde el bot | Botón "Mapa" del menú de `/start` (todos los roles); "Abrir la Mini App" en "Mis fichas" (prestador); "Mi bitácora" tras agregar un lugar | Confirmado (`src/bot/forms/provider-registration.ts`, `review.ts`, `travel-log.ts`) |
| Botón de menú del bot (junto al campo de texto) | ADR 0008 lo prevé, pero el código no lo configura; se fija a mano en BotFather | **Pendiente** de confirmar en el bot de producción |

Dentro de la Mini App, la barra inferior cambia según el rol (Confirmado, `src/miniapp/shell.tsx`):

| Rol | Pestañas |
| --- | --- |
| Visitante | Inicio, Mapa, Mi bitácora, Cuenta |
| Prestador | Inicio, Fichas, Crear, Mapa, Mi bitácora, Cuenta |
| Administrador | Inicio, Catálogos, Crear (atractivo), Mapa, Mi bitácora, Cuenta |

### Aviso de privacidad

- La primera vez, el bot y la Mini App muestran el aviso de privacidad antes de cualquier otra opción, con los botones "Acepto" y "No acepto" (Confirmado, sección 3.15; D-039).
- "No acepto" no guarda ningún dato. El bot responde: "Sin tu autorización no podemos guardar ningún dato. Si cambias de opinión, envía /start para ver de nuevo el aviso."
- Al aceptar se registran la fecha y la hora (America/Bogota), el canal y la versión. La versión vigente es "2026-11-v4" (D-215). Si se publica una versión nueva, hay que aceptarla de nuevo (D-025).
- El texto completo está en [docs/05-aviso-privacidad.md](../05-aviso-privacidad.md). En la Mini App se puede releer en Cuenta, con "Ver aviso de privacidad".
- Para **consultar o corregir datos personales** no hay opción en el bot ni en la Mini App: se escribe al correo o se llama al teléfono del apartado 8 del aviso (Confirmado, D-025).

### Revocar mi autorización

- Está en el menú de `/start` del bot ("Revocar mi autorización") y en la pestaña Cuenta de la Mini App (Confirmado, F034 y F036).
- Pide confirmación. El mensaje explica qué se borra según el rol e incluye: «También se borrará tu bitácora viajera con sus fotos.» (D-272). "Cancelar" no cambia nada.
- Al confirmar se borran la vinculación del chat, los datos de la cuenta y la bitácora con sus fotos. Solo se conserva la prueba de que se autorizó y se revocó, sin número de identidad.
- Para volver a usar el bot hay que enviar `/start` y aceptar el aviso otra vez.
- No es lo mismo que "Revocar rol", que es una acción del administrador sobre otra persona (D-015).

### Cancelar un formulario del bot

- Todo formulario del bot tiene un botón "Cancelar" y acepta el comando `/cancelar`. Cancelar antes de confirmar no guarda nada (Confirmado, F028).
- Si se escribe texto cuando el bot espera un botón, responde: "Para continuar, usa los botones del mensaje anterior. Si prefieres salir, envía /cancelar."

## A.2. Visitante o turista

No necesita registro; solo acepta el aviso (sección 2.3).

### Qué puede hacer

| Acción | Dónde |
| --- | --- |
| Explorar por municipio y categoría | Bot: "Explorar" |
| Ver el directorio gastronómico de un municipio | Bot: "Explorar" > municipio > "Directorio gastronómico" |
| Filtrar rutas y experiencias por tipo | Bot: "Explorar" > municipio > "Rutas y experiencias" |
| Ver el detalle de una ficha (fotos, horarios, contacto, guías, lugares recomendados) | Bot |
| Abrir la ubicación en Google Maps | Bot: "Ver ubicación" en el detalle |
| Consultar las rutas viajeras (itinerarios con paradas en orden) | Bot: "Rutas viajeras" |
| Enviar una solicitud de información o interés | Bot: "Solicitar información" en el detalle |
| Agregar un lugar a su bitácora viajera | Bot: "Agregar a mi bitácora" en el detalle |
| Ver el mapa de lugares publicados y "Cerca de mí" | Mini App: pestaña Mapa |
| Ver su bitácora, subir y quitar fotos privadas | Mini App: pestaña Mi bitácora |
| Ver su cuenta y revocar su autorización | Mini App: pestaña Cuenta; bot: menú de `/start` |
| Registrarse como prestador | Bot: "Registrarme como prestador" (ver A.3) |

### Flujos principales

**Explorar y ver una ficha**
1. Enviar `/start` y pulsar "Explorar".
2. Elegir un municipio y luego una categoría. El bot lista solo fichas publicadas; "Ver más" muestra la siguiente página.
3. Pulsar una ficha para ver el detalle. "Volver" regresa a la lista con el mismo municipio y categoría.
4. "Ver ubicación" abre Google Maps. Cada lugar recomendado es un botón que abre su detalle.

**Enviar una solicitud de información**
1. En el detalle de una ficha, pulsar "Solicitar información".
2. El bot propone el nombre de Telegram: "Usar este nombre" o "Cambiar nombre".
3. Escribir la fecha de interés como DD/MM/AAAA (no puede ser anterior a hoy).
4. Escribir el número de personas (entero mayor que cero).
5. Escribir el mensaje para el prestador (máximo 4096 caracteres).
6. Revisar el resumen y pulsar "Confirmar". El bot responde: "Tu solicitud fue enviada al prestador. No es una reserva confirmada."
7. La respuesta del prestador llega como mensaje del bot.

**Consultar una ruta viajera**
1. En el menú, pulsar "Rutas viajeras" y elegir una ruta.
2. El bot muestra nombre, descripción, municipio (si lo tiene) y las paradas numeradas.
3. Cada parada abre su detalle; "Volver a la ruta" regresa al itinerario.

**Bitácora viajera**
1. En el detalle de una ficha, pulsar "Agregar a mi bitácora". No pide confirmación (D-237). Respuesta: "Agregaste este lugar a tu bitácora."
2. La bitácora es solo para lugares que la persona ya conoció, no una lista de deseos (D-214).
3. En la Mini App, "Mi bitácora" muestra cada lugar con nombre, municipio, fecha en que se marcó y número de fotos, del más reciente al más antiguo.
4. Cada lugar admite hasta 5 fotos de máximo 5 MB, JPEG o PNG (D-216, D-227). Las fotos son privadas: no aparecen en la ficha, el mapa ni la exploración. Junto al botón de subir hay un recordatorio sobre fotos con otras personas (D-233).
5. Quitar un lugar o una foto pide confirmación ("¿Quieres quitar este lugar y sus fotos de tu bitácora?").

**Mapa y "Cerca de mí"**
1. En el menú de `/start`, pulsar "Mapa" (o la pestaña Mapa de la Mini App).
2. Cada marcador es una ficha publicada con coordenadas y muestra nombre, municipio y enlace a Google Maps.
3. "Cerca de mí" pide permiso para usar la ubicación del teléfono. Con permiso, lista los lugares del más cercano al más lejano. La ubicación se usa solo en el dispositivo; no se envía ni se guarda (D-213).

### Qué NO puede hacer
- Reservar, pagar ni asegurar cupos: la solicitud no es una reserva (sección 3.14; invariante 5).
- Ver fichas en borrador, pendientes o rechazadas (invariante 3).
- Ver el número de identidad de ningún prestador (invariante 7).
- Ver la bitácora de otra persona (D-214).
- Consultar o corregir sus datos desde el bot o la Mini App (D-025).
- Consultar la agenda de eventos o un catálogo de fichas con fotos en la Mini App: están fuera de esta entrega (D-030).

### Mensajes de error comunes

| Mensaje | Qué significa | Qué hacer |
| --- | --- | --- |
| "No pude entender esa fecha. Escríbela como DD/MM/AAAA, por ejemplo 15/12/2026." | Formato de fecha inválido | Escribirla de nuevo con ese formato |
| "La fecha no puede ser anterior a hoy. …" | Fecha pasada | Escribir una fecha de hoy en adelante |
| "El número de personas debe ser un entero mayor que cero. …" | Cero, negativo o no numérico | Escribir un número entero, por ejemplo 3 |
| "Llegaste al límite de solicitudes de hoy. Intenta de nuevo mañana." | Límite de intentos por cuenta | Esperar al día siguiente |
| "Esta ficha ya no recibe solicitudes." | El prestador perdió el rol o revocó | Ninguna; la ficha sigue visible sin "Solicitar información" (D-043) |
| "Esa opción ya no está disponible. Empieza a explorar de nuevo." | El botón quedó viejo | Pulsar "Empezar de nuevo" |
| "Este lugar ya está en tu bitácora." | Lugar repetido | Ninguna; no se duplica |
| "No diste permiso para usar tu ubicación. Puedes seguir usando el mapa." | Permiso de ubicación negado | Dar el permiso en el teléfono si se quiere usar "Cerca de mí" |
| "No pudimos cargar las imágenes del mapa. …" | OpenStreetMap no respondió | Reintentar en unos minutos; el resto funciona |
| "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot." | Datos de inicio de la Mini App vencidos o inválidos | Cerrar y volver a abrir la Mini App desde el bot |
| "Ocurrió un error. Intenta de nuevo en unos minutos." | Error del sistema | Reintentar más tarde |

## A.3. Prestador u operador turístico

### Cómo obtiene el rol
1. Aceptar el aviso y, en el menú de `/start`, pulsar "Registrarme como prestador".
2. Elegir el tipo de documento: CC, CE, PPT o PA (D-046).
3. Escribir el número de identidad tal como aparece en el documento.
4. Pulsar "Confirmar". El bot responde: "Tu registro como prestador queda a la espera de autorización del administrador."
5. Cuando el administrador decide, llega un mensaje. Si lo autoriza: "Tu registro como prestador fue autorizado. Escribe /start para continuar."

El número de identidad se guarda cifrado, solo lo ven los administradores y nunca el visitante (sección 3.15; D-011). El registro se hace una sola vez (sección 2.3).

### Qué puede hacer

| Acción | Dónde |
| --- | --- |
| Ver el estado de sus fichas y el motivo de un rechazo | Bot: "Mis fichas"; Mini App: pestaña Fichas |
| Crear una ficha de establecimiento o de ruta o experiencia | Mini App: pestaña Crear |
| Editar un borrador, una ficha rechazada o una ficha publicada | Mini App: detalle de la ficha |
| Subir y quitar fotografías (hasta 10 por ficha, 5 MB cada una) | Mini App: paso "Fotografías" |
| Indicar coordenadas (opcionales) y hasta 10 lugares recomendados | Mini App: formulario de la ficha |
| Ver, responder y cambiar el estado de las solicitudes de sus negocios | Bot: "Mis solicitudes" |
| Todo lo del visitante (explorar, bitácora, mapa, solicitudes) | Bot y Mini App |

### Flujos principales

**Crear una ficha y enviarla a revisión**
1. En la Mini App, pulsar "Crear". El asistente tiene 5 pasos: "Tipo de ficha", "Información", "Guardar borrador", "Fotografías" y "Revisar".
2. Elegir "Establecimiento" o "Ruta o experiencia". La ruta o experiencia exige un tipo de experiencia de la lista; los datos del guía son opcionales.
3. Llenar nombre, municipio, categoría, descripción, horarios, contacto y enlace de Google Maps (obligatorios). Las coordenadas van en grados decimales: las dos o ninguna.
4. "Guardar borrador" y confirmar. El borrador no lo ve el visitante.
5. Subir fotografías (opcional).
6. Marcar la declaración "Declaro que tengo la autorización de los guías y contactos cuyos datos incluyo en esta ficha." y pulsar "Enviar a revisión". Mientras está pendiente no se puede editar.
7. El bot avisa si la ficha fue aprobada o rechazada, con el motivo. Una ficha rechazada se corrige con "Corregir y reenviar".

**Editar una ficha publicada**
- Al editarla se crea una versión pendiente. "Los visitantes siguen viendo la versión publicada hasta que el administrador apruebe tu cambio." (invariante 3; F015).

**Atender una solicitud**
1. Llega una alerta en Telegram con nombre, fecha, número de personas, mensaje y el botón "Atender".
2. En "Mis solicitudes" se filtra por "Todas", "Nuevas", "Atendidas" o "Cerradas".
3. "Responder": escribir el texto (máximo 4096 caracteres), revisarlo y pulsar "Enviar". El visitante lo recibe en el bot.
4. "Marcar atendida" y después "Marcar cerrada", cada una con confirmación. Solo el prestador dueño cambia el estado (invariante 5).

### Qué NO puede hacer
- Ver, editar ni enviar fichas de otro negocio, ni leer sus solicitudes (invariante 2).
- Aprobar su propia ficha ni ejecutar acciones de administrador (invariante 3; F008).
- Despublicar o eliminar fichas (D-014).
- Recomendar su propia ficha, lugares no publicados o más de 10 lugares (F043, F045).
- Confirmar reservas, cobrar o bloquear cupos (sección 3.14).
- Registrarse si la cuenta ya es de administrador (D-038).

### Mensajes de error comunes

| Mensaje | Qué significa | Qué hacer |
| --- | --- | --- |
| "Solo se aceptan estos tipos de documento: CC, CE, PPT y PA. …" | Tipo de documento no válido | Elegir un botón o escribir la sigla |
| "Ese documento ya está registrado. …" | Tipo y número ya registrados | Comunicarse con el administrador |
| "El tiempo para confirmar venció y tu número de identidad se descartó. …" | Pasó el tiempo para confirmar el registro | Escribir el número de nuevo |
| "Hiciste demasiados intentos. Espera un momento y vuelve a intentarlo." | Límite de intentos | Esperar y reintentar |
| "Revisa los campos marcados." | Faltan campos obligatorios o hay valores inválidos | Corregir los campos señalados |
| "Ya existe una ficha con ese nombre en ese municipio." | Duplicado (D-042) | Cambiar el nombre o el municipio |
| "Debes declarar que tienes la autorización de los guías y contactos." | Falta la declaración | Marcarla antes de enviar |
| "Esta ficha está pendiente de revisión y no se puede editar hasta que el administrador decida." | Ficha en revisión | Esperar la decisión |
| "No tienes acceso a esta solicitud." | Solicitud de otro negocio | Ninguna |
| "Tu rol de prestador fue revocado …" | El administrador quitó el rol | Comunicarse con el administrador |

## A.4. Administrador

### Cómo obtiene el rol
- El **administrador principal** es el ID de Telegram fijado en la variable `PRINCIPAL_ADMIN_TELEGRAM_ID`; entra sin registro ni número de identidad (D-007).
- Los demás los autoriza un administrador con "Autorizar administrador", escribiendo el ID numérico de Telegram de la persona (D-032). No se pide número de identidad.

### Qué puede hacer

| Acción | Dónde |
| --- | --- |
| Autorizar o rechazar registros de prestadores | Bot: "Registros pendientes" |
| Autorizar administradores | Bot: "Autorizar administrador" |
| Quitar el rol a un prestador o administrador | Bot: "Revocar rol" |
| Aprobar o rechazar fichas (con motivo) y ver qué cambió | Bot: "Fichas por revisar" |
| Ver el historial de estados de una ficha | Bot: "Historial de fichas" |
| Crear y editar municipios | Mini App: Inicio > "Municipios" |
| Crear y editar categorías, tipos de experiencia y tipos de establecimiento | Mini App: pestaña Catálogos |
| Registrar atractivos, que se publican sin revisión (D-005) | Mini App: pestaña Crear |
| Poner o quitar coordenadas a un atractivo | Mini App: "Atractivos publicados" > "Coordenadas" |
| Crear y editar rutas viajeras (2 a 10 paradas) | Mini App: Inicio > "Rutas viajeras" |
| Todo lo del visitante | Bot y Mini App |

### Flujos principales

**Autorizar un prestador**
1. "Registros pendientes" muestra ID y nombre de Telegram, tipo y número de documento y fecha.
2. "Autorizar" o "Rechazar", y luego "Confirmar". "Cancelar" deja el registro pendiente.
3. La persona recibe el resultado por el bot.

**Revisar una ficha**
1. "Fichas por revisar" lista las pendientes, con los campos cambiados ("Cambios: …") o "Es la primera revisión de esta ficha."
2. "Aprobar" > "Sí, aprobar": la ficha queda publicada.
3. "Rechazar": escribir el motivo (obligatorio, máximo 4096 caracteres) > "Sí, rechazar". El prestador recibe el motivo.

**Armar una ruta viajera**
1. En "Rutas viajeras", pulsar "Nueva ruta".
2. Nombre (obligatorio, máximo 100 caracteres, único), descripción (obligatoria, máximo 1500), municipio opcional.
3. Agregar de 2 a 10 paradas con "Agregar parada"; solo fichas publicadas, sin repetir. Ordenarlas con "Subir" y "Bajar".
4. "Guardar" y confirmar. La ruta se ve de inmediato.

### Qué NO puede hacer
- Leer las solicitudes de información de los prestadores ni cambiar su estado (D-011; invariante 5).
- Registrarse también como prestador (D-038).
- Eliminar rutas viajeras (D-226) ni despublicar fichas (D-014).
- Ver la bitácora de otra persona (D-214).
- Quitar el rol al administrador principal o dejar el sistema sin administradores (D-020). Si es el principal o el único, tampoco puede revocar su propia autorización.

### Mensajes de error comunes

| Mensaje | Qué significa |
| --- | --- |
| "Ese ID no es válido. Debe ser un número de Telegram, solo con dígitos y sin espacios. …" | El ID escrito no es numérico |
| "Ese ID ya está autorizado como administrador." | ID duplicado |
| "Ese ID ya tiene un rol de prestador o un registro de prestador pendiente, y no puede ser administrador." | Conflicto de roles (valor por defecto Inferido; ver la especificación técnica, sección 8) |
| "No se puede quitar el rol al administrador principal." | Protección del principal |
| "No se puede quitar el rol porque el sistema se quedaría sin administradores." | Protección del último administrador |
| "El prestador ya no tiene el permiso, así que esta ficha no se puede aprobar." | El dueño perdió el rol |
| "Esa ficha ya fue decidida. Vuelve a abrir «Fichas por revisar»." | Otro administrador ya la decidió |
| "Ya existe un municipio con ese nombre." / "Ya existe un elemento con ese nombre." | Duplicado en municipios o listas |
| "Ya existe un atractivo con ese nombre en ese municipio." | Duplicado de atractivo |

---

# Parte B. Documentación técnica básica

La arquitectura, el modelo de datos, la seguridad y la API están en la [Especificación técnica](02-especificacion-tecnica.md). Esta parte explica cómo instalar, ejecutar, probar y publicar.

## B.1. Requisitos previos

| Requisito | Versión o detalle | Fuente |
| --- | --- | --- |
| Node.js | 24.x (`engines` de `package.json`) | Confirmado |
| pnpm | 10.33.0 (`packageManager`), activado con `corepack enable` | Confirmado |
| PostgreSQL local | 17, de Homebrew, sin Docker (D-063) | Confirmado |
| Cuentas externas | Dos bots en BotFather (desarrollo y producción), proyecto de Supabase, proyecto de Vercel con un almacén de Vercel Blob (D-035) | Confirmado |
| CLI de Supabase | Incluida como dependencia de desarrollo; se usa con `pnpm supabase` y `pnpm db:push` | Confirmado |

## B.2. Instalación en una copia nueva

```bash
corepack enable
pnpm install
cp .env.example .env   # luego completar los valores; .env nunca se sube
./init.sh
```

`init.sh` se puede repetir y no deja procesos en segundo plano. Hace, en orden (Confirmado):
1. Avisa si falta `.env` (la prueba de humo no lo necesita; la aplicación y el bot sí).
2. `pnpm install --frozen-lockfile`.
3. `pnpm api:check`: verifica que los tipos generados desde `api/openapi.yaml` estén al día.
4. Si PostgreSQL local responde (`scripts/db/status.sh`), `pnpm db:bootstrap` y `pnpm db:reset`; si no, avisa y los omite.
5. `pnpm typecheck` y `pnpm test:smoke`.

## B.3. Variables de entorno

Solo nombres y propósito; los valores van en `.env` (local) y en las variables de Vercel. La lista completa está en `.env.example`.

| Variable | Propósito |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token del bot (de BotFather) |
| `TELEGRAM_WEBHOOK_SECRET` | Secreto que Telegram envía al webhook; sin él la aplicación no arranca |
| `TELEGRAM_BOT_USERNAME` | Nombre de usuario del bot |
| `PRINCIPAL_ADMIN_TELEGRAM_ID` | ID de Telegram del administrador principal (D-007) |
| `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` | Vigencia de los datos de inicio de la Mini App |
| `DATABASE_URL` | Conexión de la aplicación (rol `eje_app`, pooler de Supabase) |
| `DATABASE_CA_CERT` | Certificado raíz de Supabase (PEM) para verificar SSL en la nube; en local no se usa |
| `DATABASE_MIGRATIONS_URL` | Conexión del rol propietario, para migraciones y scripts en la nube |
| `PG_BIN`, `LOCAL_PG_SUPERUSER_URL`, `LOCAL_DB_NAME`, `LOCAL_DATABASE_MIGRATIONS_URL` | Solo desarrollo: PostgreSQL 17 local (valores típicos en `docs/adr/0014`) |
| `E2E_PORT` | Opcional: puerto del servidor de pruebas e2e (3100 por defecto) |
| `BLOB_READ_WRITE_TOKEN`, `BLOB_STORE_ID`, `VERCEL_OIDC_TOKEN` | Acceso a Vercel Blob |
| `BLOB_STORAGE_QUOTA_BYTES` | Cuota de fotos de fichas (600 000 000 bytes, D-216) |
| `BLOB_TRAVEL_LOG_QUOTA_BYTES` | Cuota de fotos de la bitácora (300 000 000 bytes, D-216) |
| `PHOTO_MAX_BYTES` | Tamaño máximo por foto |
| `IDENTITY_ENCRYPTION_KEY`, `IDENTITY_HASH_KEY` | Cifrado y hash del número de identidad; base64 de 32 bytes (D-078). Guardar copia fuera de Vercel: si se pierde, los números quedan ilegibles |
| `BOT_SENSITIVE_DRAFT_TTL_SECONDS` | Vigencia del número de identidad mientras se confirma el registro en el bot |
| `RATE_LIMITS` | JSON opcional con límites de intentos por acción (D-077) |
| `CRON_SECRET` | Secreto de las tareas programadas; sin él, las rutas internas rechazan todo |
| `APP_BASE_URL` | URL pública de la aplicación; arma los botones de la Mini App y la URL del webhook |
| `PORT` | Puerto de `pnpm dev` y `pnpm start` (3000 por defecto) |
| `STORAGE_DRIVER` | Solo pruebas: con `memory` y fuera de producción, las fotos van a un almacén en memoria |

## B.4. Base de datos y migraciones

- Las migraciones están en `supabase/migrations/` y las semillas en `supabase/seed/` (`reference.sql`, `reference-gastronomic-experience-type.sql` y `demo.sql`).
- La semilla de referencia carga los municipios iniciales (Manizales, Supía y Filadelfia, D-027), las listas cerradas y el aviso vigente.

| Comando | Qué hace | Dónde actúa |
| --- | --- | --- |
| `pnpm db:bootstrap` | Comprueba servidor, versión y extensiones y aplica `supabase/local/bootstrap.sql` (idempotente) | Local |
| `pnpm db:migrate` | Crea la base si no existe y aplica las migraciones que falten | Local |
| `pnpm db:seed` | Carga `reference.sql` y `demo.sql` (con `SEED_DEMO=0` omite `demo.sql`) | Solo local |
| `pnpm db:reset` | Bootstrap, recrea la base de desarrollo, migra y carga semillas | Solo hosts locales |
| `pnpm db:test:clean` | Borra las bases `eje_turismo_test_*` y `eje_turismo_e2e_*` con más de una hora | Local |
| `pnpm db:push` | Aplica las migraciones en Supabase con `DATABASE_MIGRATIONS_URL` | Nube |
| `pnpm notice:publish -- --version <versión> --from-doc docs/05-aviso-privacidad.md` | Publica una versión nueva del aviso; la anterior se conserva y todos deben aceptarla otra vez | Usa `DATABASE_MIGRATIONS_URL` del entorno de la terminal (no lee `.env`) |

**Pendiente:** cargar la semilla de referencia en un proyecto de Supabase en la nube. `docs/adr/0011`, `docs/adr/0014` y `docs/03-arquitectura.md` citan `pnpm db:seed:reference`, pero ese script **no existe** en `package.json`, y `pnpm db:seed` se niega a correr fuera de hosts locales. Hay que definir el procedimiento (por ejemplo, agregar el script) antes del despliegue en una base nueva.

## B.5. Cómo correr la aplicación

```bash
./init.sh     # preparar y verificar
pnpm dev      # http://localhost:3000 (o el PORT definido)
```

- Estado de salud: `GET /api/health` responde `{ status, timestamp }` sin consultar la base ni Blob (D-061).
- Compilar y ejecutar en modo producción: `pnpm build` y `pnpm start`.
- Para que el bot de desarrollo reciba mensajes en local se necesita una URL pública (túnel) en `APP_BASE_URL` y registrar el webhook con `pnpm bot:set-webhook` (ADR 0012). La herramienta de túnel no está fijada en el repositorio: **Pendiente**.

## B.6. Pruebas

| Comando | Qué corre |
| --- | --- |
| `pnpm test:smoke` / `pnpm test:unit` | Pruebas unitarias (`tests/unit`); no necesitan `.env` |
| `pnpm test:integration` | Pruebas de integración (`tests/integration`) contra una base temporal `eje_turismo_test_*` que se crea y se borra en cada ejecución |
| `pnpm test:bot` | Pruebas del bot (`tests/bot`) |
| `pnpm test` | Todas las pruebas de Vitest |
| `pnpm test:e2e` | Pruebas de Playwright: compila y levanta la aplicación en `E2E_PORT` (3100 por defecto) |
| `pnpm typecheck` / `pnpm lint` | Tipos y estilo |
| `pnpm api:types` / `pnpm api:lint` / `pnpm api:check` | Generar, validar y verificar el contrato `api/openapi.yaml` |

Las pruebas de integración y e2e necesitan PostgreSQL 17 local. El plan y las evidencias están en [04-plan-y-evidencias-pruebas.md](04-plan-y-evidencias-pruebas.md).

## B.7. Estructura del repositorio

| Ruta | Contenido |
| --- | --- |
| `src/app/(miniapp)/` | Páginas de la Mini App (inicio, fichas, fotos, municipios, catálogos, atractivos, rutas, mapa, bitácora, cuenta) |
| `src/app/api/` | Rutas API (`/api/health`, `/api/v1/...`, webhook y tareas programadas) |
| `src/bot/` | Bot de grammY: menús, formularios y textos (`texts/es.ts`) |
| `src/miniapp/` | Pantallas, textos (`texts.ts`) y mapa de la Mini App |
| `src/server/` | Servicios, dominio, autenticación, base de datos, almacenamiento, notificaciones, tareas y registros técnicos |
| `src/shared/api/schema.d.ts` | Tipos generados desde el contrato |
| `api/openapi.yaml` | Contrato entre frontend y backend |
| `supabase/` | Migraciones, semillas y `local/bootstrap.sql` |
| `scripts/` | Scripts de base de datos, aviso, eliminación y webhook |
| `tests/` | `unit`, `integration`, `bot`, `e2e`, `factories`, `helpers` |
| `docs/` | Contexto, requisitos, arquitectura, ADR, aviso de privacidad y entregables |
| `contracts/`, `qa/` | Contrato e informe de QA de cada funcionalidad |
| `feature_list.json`, `progress.md` | Funcionalidades con su estado y bitácora de trabajo |
| `vercel.json` | Región y tareas programadas |

## B.8. Publicación en Vercel y webhook del bot

Pasos (Confirmado en ADR 0012 y en los scripts; el orden es **Inferido**):
1. Crear el proyecto en Vercel desde el repositorio. La región `gru1` la fija `vercel.json`.
2. Cargar las variables de B.3 en Vercel (sin las de PostgreSQL local, `E2E_PORT` ni `STORAGE_DRIVER`).
3. Aplicar las migraciones en Supabase desde la máquina de la responsable: `pnpm db:push` (requiere `DATABASE_MIGRATIONS_URL` en el entorno).
4. Cargar la semilla de referencia: **Pendiente** (ver B.4).
5. Desplegar y comprobar `https://<dominio>/api/health`.
6. Registrar el webhook y los comandos con `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` y `APP_BASE_URL` definidos en la terminal:

   ```bash
   pnpm bot:set-webhook                  # registra <APP_BASE_URL>/api/v1/telegram/webhook y /start
   pnpm bot:set-webhook -- --drop-pending   # además descarta las actualizaciones pendientes
   ```

7. Si hay una versión nueva del aviso, publicarla con `pnpm notice:publish` (ver B.4). En producción se ejecuta con el certificado raíz de Supabase en `NODE_EXTRA_CA_CERTS`, según el README (por comprobar en el despliegue final).

Comprobaciones manuales del despliegue que siguen **Pendientes**: aviso "2026-11-v4" en producción (D-244), cuotas de Blob configuradas (D-282), acceso directo a fotos de la bitácora (D-281), "Cerca de mí" en iOS, Android y Desktop (D-276) y botón de menú del bot en BotFather.

## B.9. Tareas programadas

Definidas en `vercel.json` (Vercel Cron, horario UTC). Las rutas exigen `Authorization: Bearer <CRON_SECRET>` (ADR 0007).

| Ruta | Horario | Qué hace |
| --- | --- | --- |
| `/api/v1/internal/cron/maintenance` | `0 8 * * *` (3:00 a. m. en America/Bogota) | Borra de Blob los archivos que ninguna fila referencia; no toca la base (D-197) |
| `/api/v1/internal/cron/retention` | `0 5 * * *` (12:00 a. m. en America/Bogota) | Elimina los datos personales una sola vez, el 31 de enero de 2027 o el primer día activo siguiente (D-043) |

Comandos de apoyo de la eliminación:
- `pnpm purge:dry-run`: informa cuántas filas se borrarían, sin cambiar nada. Usa `DATABASE_MIGRATIONS_URL` o `LOCAL_DATABASE_MIGRATIONS_URL`.
- `pnpm purge:run`: **solo desarrollo**. Fija el plazo en hoy y ejecuta la eliminación en una base local; se niega con `NODE_ENV=production` o con un host remoto.

## B.10. Solución de problemas

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| `init.sh` dice "PostgreSQL local no está listo" | PostgreSQL 17 no está instalado o no responde | Instalar o iniciar `postgresql@17` de Homebrew y revisar `PG_BIN` y `LOCAL_PG_SUPERUSER_URL`; volver a correr `./init.sh` |
| `pnpm api:check` falla | Los tipos no coinciden con `api/openapi.yaml` | `pnpm api:types` y volver a verificar |
| La aplicación no arranca | Falta una variable obligatoria (por ejemplo `TELEGRAM_WEBHOOK_SECRET`); todas se validan al iniciar | Completar `.env` o las variables de Vercel |
| El bot no responde | Webhook no registrado, `APP_BASE_URL` equivocada o secreto distinto | `pnpm bot:set-webhook` con las variables correctas |
| `bot:set-webhook` dice "faltan TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET o APP_BASE_URL" | El script lee el entorno de la terminal, no `.env` (Inferido del código) | Exportar las tres variables antes de ejecutarlo |
| La Mini App dice "Tu sesión venció o no se pudo verificar" | `initData` vencido o abierta fuera de Telegram | Cerrar y abrir de nuevo desde el bot |
| El mapa no carga las imágenes | OpenStreetMap no responde o bloqueó las teselas | Esperar; el resto de la aplicación funciona (RNF-027) |
| Error SSL al conectar a Supabase | Falta el certificado raíz | Definir `DATABASE_CA_CERT`; en scripts, `NODE_EXTRA_CA_CERTS` |
| La base de Supabase no responde | Supabase Free pausa el proyecto tras 7 días con poca actividad | Reactivarlo en el panel de Supabase y usar el sistema en los días previos a una demostración |
| Un mensaje del bot no llegó | La bandeja de salida no reintenta (D-093, D-201) | Riesgo aceptado; repetir la acción si aplica |
| Quedan bases `eje_turismo_test_*` | Una ejecución de pruebas se interrumpió | `pnpm db:test:clean` |

## B.11. Observaciones sobre el README

El `README.md` no se modificó en este entregable. Le falta, frente a `package.json` y `.env.example`:
- Las variables `DATABASE_CA_CERT`, `E2E_PORT` y `STORAGE_DRIVER`.
- Los comandos `pnpm db:bootstrap`, `pnpm db:test:clean`, `pnpm test:smoke`, `pnpm purge:dry-run`, `pnpm purge:run` y `pnpm supabase` en la tabla de comandos útiles.
- Las tareas programadas de `vercel.json` y el procedimiento para cargar la semilla de referencia en la nube (Pendiente, ver B.4).
