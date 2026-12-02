# Guión de la demostración funcional de los principales flujos: Eje Turismo

- **Entregable:** guión de la demostración funcional, con una sesión por rol.
- **Fecha:** 2 de diciembre de 2026.
- **Fuentes:** `docs/00-contexto-producto.md` (roles, sección 2.3), `feature_list.json`, los textos del bot (`src/bot/texts/es.ts`) y de la Mini App (`src/miniapp/texts.ts`), los avisos del servidor (`src/server/domain/`), las semillas (`scripts/db/seed.sh`, `supabase/seed/`), los informes `qa/` y el registro de decisiones congeladas (citadas como D-NNN).
- **Documentos relacionados (no se copian aquí):** [Especificación funcional](01-especificacion-funcional.md) (criterios de aceptación por funcionalidad) y [Manual de uso, parte A](05-manual-y-documentacion.md#parte-a-manual-de-uso-por-rol) (qué puede y qué no puede hacer cada rol, y los mensajes de error). Este guión solo dice **qué se muestra, en qué orden y qué se dice**.
- **Marcas:** **Confirmado** (sale del contexto, de una decisión congelada, del código o de un informe de QA), **Inferido** (propuesta de este guión, no aprobada como regla), **Pendiente** (depende del despliegue, de una prueba manual en Telegram real o de una decisión de la usuaria).
- Los textos entre comillas son los que el bot y la Mini App muestran tal cual (Confirmado, Grep sobre los archivos de textos).
- Cada paso cita una funcionalidad de `feature_list.json`. Las 54 están en `"passes": true` según sus informes de QA, que se hicieron con pruebas automáticas y Playwright, **no en Telegram real**: por eso todo lo que se ejecute en el bot real durante la demostración queda **Pendiente** hasta el ensayo general.

---

## 1. Resumen de la demostración

| Bloque | Cuenta que actúa | Duración estimada (Inferido) |
| --- | --- | --- |
| 0. Preparación en sala | Todas | 10 min antes de empezar |
| Sesión 0. Visitante sin aviso aceptado | Visitante (V) | 3 min |
| Sesión 1. Visitante o turista | Visitante (V) | 8 min |
| Sesión 2. Prestador u operador turístico | Prestador 1 (P1) y Prestador 2 (P2) | 8 min |
| Sesión 3. Administrador | Administrador principal (A) y cuenta nueva (N) | 8 min |
| Recorrido integrado | A, P1, P2 y V | 8 min |
| Preguntas del jurado | Presentadora | 5 a 10 min |

Duración total de la parte en vivo: unos 35 minutos (Inferido; **Pendiente** de confirmar con el tiempo que asigne el jurado). Si el tiempo es corto, el orden de recorte está en la sección 9.

---

## 2. Preparación previa

### 2.1. Entorno

| Elemento | Qué preparar | Estado |
| --- | --- | --- |
| Entorno de la demostración | Decidir si se usa el bot de producción con el despliegue de Vercel o el bot de desarrollo con la aplicación local y un túnel (ver pregunta 1 de la sección 10) | **Pendiente** |
| Despliegue en Vercel | Variables cargadas, migraciones aplicadas con `pnpm db:push`, `GET /api/health` responde, webhook registrado con `pnpm bot:set-webhook` ([manual, B.8](05-manual-y-documentacion.md#b8-publicación-en-vercel-y-webhook-del-bot)) | **Pendiente** (no se ha desplegado) |
| Semilla de referencia en la nube | No hay script para la nube: `pnpm db:seed` solo corre en hosts locales y `db:seed:reference` no existe ([manual, B.4](05-manual-y-documentacion.md#b4-base-de-datos-y-migraciones)) | **Pendiente** |
| Aviso de privacidad "2026-11-v4" | Publicado en el entorno de la demostración (D-244) | **Pendiente** en producción; Confirmado en la semilla local |
| Botón de menú del bot | Fijarlo en BotFather si se quiere abrir la Mini App sin pasar por el menú de `/start` | **Pendiente** |
| Entorno local (si se elige) | `./init.sh`, `pnpm dev` y un túnel público en `APP_BASE_URL`; la herramienta de túnel no está fijada | **Pendiente** |
| Supabase activo | Usar el sistema en los días previos: el plan gratuito pausa el proyecto tras 7 días con poca actividad ([manual, B.10](05-manual-y-documentacion.md#b10-solución-de-problemas)) | Confirmado como riesgo |
| Fecha | La demostración debe ser antes del 31 de enero de 2027: ese día se eliminan cuentas, fichas de prestadores, solicitudes y bitácoras (F038, F054) | Confirmado |

### 2.2. Datos ficticios

**Qué trae la semilla (Confirmado):** `pnpm db:seed` carga `supabase/seed/reference.sql` y `supabase/seed/demo.sql`. La de referencia trae solo:
- El aviso de privacidad "2026-11-v4".
- Tres municipios: Manizales, Supía y Filadelfia (D-027).
- El tipo de experiencia gastronómica "Sabores de Caldas" (D-052).
- Cinco tipos de establecimiento: Hotel, Finca cafetera, Alojamiento rural, Restaurante y Café (D-040).

**Qué no trae (Confirmado):** `supabase/seed/demo.sql` está **vacío**. No hay categorías, prestadores, fichas, fotos, rutas viajeras ni solicitudes de prueba. Todo eso se crea a mano con la propia aplicación antes de la demostración (**Pendiente**). Los nombres que siguen son una propuesta (Inferido); la usuaria los elige.

| # | Dato que hay que crear | Quién lo crea y dónde | Para qué sesión | Funcionalidad |
| --- | --- | --- | --- | --- |
| D1 | Dos o tres categorías (por ejemplo, "Alojamiento", "Gastronomía", "Naturaleza") | A, Mini App, pestaña Catálogos | Todas | F011 |
| D2 | Un tipo de experiencia adicional a "Sabores de Caldas" (por ejemplo, "Senderismo") | A, Mini App, pestaña Catálogos | Sesión 1 | F011 |
| D3 | Un atractivo publicado en Manizales, con fotos y coordenadas | A, Mini App, pestaña Crear | Sesiones 1 y 3 | F012, F020, F046 |
| D4 | P1 registrado y autorizado | P1 en el bot; A en "Registros pendientes" | Sesión 2 | F002, F003 |
| D5 | Ficha de P1, tipo Restaurante, publicada, con fotos, coordenadas, enlace de Google Maps y una recomendación al atractivo D3 | P1, Mini App; A aprueba en el bot | Sesiones 1 y 2 | F013, F014, F017, F020, F021, F043, F046 |
| D6 | Ficha de ruta o experiencia de P1, tipo "Senderismo", con datos del guía, publicada | P1, Mini App; A aprueba | Sesión 1 | F018 |
| D7 | Una segunda ficha publicada de P1 que se usará para editar en vivo | P1, Mini App; A aprueba | Recorrido integrado | F015 |
| D8 | P2 registrado y autorizado, con una ficha publicada de otro negocio | P2 y A | Sesión 2 (aislamiento) | F013, F016 |
| D9 | Una ruta viajera en Manizales con 3 paradas: D3, D5 y D6 | A, Mini App, Inicio > "Rutas viajeras" | Sesiones 1 y 3 | F040 |
| D10 | Un borrador de P1 sin enviar, para enviarlo en vivo | P1, Mini App | Recorrido integrado | F013 |
| D11 | Una ficha de P1 rechazada con motivo, para mostrar el motivo | P1 envía; A rechaza | Sesión 2 | F014 |
| D12 | Fotos de prueba propias (sin personas reconocibles), en JPEG o PNG y de menos de 5 MB | Presentadora | Sesiones 1 y 2 | F020, F050 |

Reglas para los datos ficticios (Inferido, para cumplir el invariante 7 y la sección 3.15):
- Ningún nombre, teléfono, correo ni guía de una persona real en las fichas. Contactos como "Contacto de prueba" y un correo inventado que no exista.
- Número de identidad ficticio y evidente, por ejemplo tipo PA con el número "DEMO-0001" y "DEMO-0002". El bot acepta cualquier texto sin caracteres de control (Confirmado, `src/server/domain/identity.ts`), así que no hace falta usar un número que pueda coincidir con el de una persona.
- Enlaces de Google Maps a lugares públicos, no a domicilios.

### 2.3. Cuentas de prueba por rol

No se escriben aquí IDs de Telegram ni números de teléfono. Cada cuenta se identifica por su alias.

| Alias | Rol | Estado al empezar | Cómo se obtiene |
| --- | --- | --- | --- |
| A | Administrador principal | Con aviso aceptado | Su ID está en la variable `PRINCIPAL_ADMIN_TELEGRAM_ID` (F004, D-007) |
| P1 | Prestador | Autorizado, con las fichas D5, D6, D7, D10 y D11 | D4 |
| P2 | Prestador | Autorizado, con la ficha de D8 | D8 |
| V | Visitante | **Sin aviso aceptado** (para la sesión 0) | Si ya lo aceptó en un ensayo, usar "Revocar mi autorización" (F034) para volver al estado inicial |
| N | Cuenta nueva, sin rol | Con aviso aceptado y sin registro | Se usa en la sesión 3 para el registro en vivo como prestador; si no hay una cuarta cuenta, el paso se omite (sección 9) |

Requisito práctico: cada alias es una cuenta de Telegram distinta, con su propio número de teléfono (**Pendiente**: confirmar cuántas cuentas hay disponibles, pregunta 2 de la sección 10).

### 2.4. Pantalla y Telegram listos

| Dispositivo | Cuenta | Qué se proyecta |
| --- | --- | --- |
| Portátil con Telegram Desktop, conectado al proyector | A (y P1 en una segunda ventana o cuenta, si la versión lo permite: Inferido) | Bot y Mini App del administrador |
| Teléfono 1, compartido en pantalla o con cámara de documentos | V | Bot, Mapa, "Cerca de mí" y bitácora |
| Teléfono 2 | P1 | Alerta de solicitud y "Mis solicitudes" |
| Teléfono 3 (opcional) | P2 o N | Aislamiento entre negocios y registro en vivo |

- Chats del bot abiertos en cada cuenta, con el historial limpio para que se lea bien.
- Notificaciones de Telegram activadas en el teléfono de P1 (la alerta de solicitud es parte del guión).
- Permiso de ubicación del teléfono de V **sin conceder todavía**, para que el sistema lo pida en vivo.
- Tamaño de letra grande en Telegram Desktop.
- Modo "no molestar" del sistema operativo, para que no aparezcan notificaciones ajenas.

### 2.5. Plan B si falla la red

| Falla | Plan B | Estado |
| --- | --- | --- |
| No hay red en la sala | Punto de acceso desde un teléfono con datos móviles | Inferido |
| La red funciona pero Telegram o el webhook no responden | Video grabado del ensayo general con el recorrido completo | **Pendiente** (grabar en el ensayo) |
| No hay red ni video | Capturas del ensayo y evidencias de Playwright de los informes `qa/` (las de `qa/evidencia/` no están en git y viven solo en la máquina local) | Confirmado que existen informes; **Pendiente** reunir las capturas |
| Se quiere mostrar que la seguridad funciona sin red | Correr en local `pnpm test:bot` o una prueba de integración de seguridad (por ejemplo, la de F016) con PostgreSQL local | Inferido que no necesitan internet; **Pendiente** de comprobar sin red |
| El mapa no carga las imágenes de OpenStreetMap | Mostrar el mensaje "No pudimos cargar las imágenes del mapa. …" y seguir: el resto funciona (RNF-027) | Confirmado |
| Un mensaje del bot no llega | La bandeja de salida no reintenta (D-093, D-201). Repetir la acción o pasar al paso siguiente y explicarlo | Confirmado como riesgo aceptado |

---

## 3. Sesión 0. Visitante sin aviso de privacidad aceptado

- **Objetivo:** mostrar que nadie usa el bot ni la Mini App, ni siquiera para explorar, sin aceptar antes el aviso de privacidad, y que "No acepto" no guarda ningún dato (sección 3.15; invariante 7).
- **Cuenta:** V, sin aviso aceptado. **Duración:** 3 minutos (Inferido).
- **Estado de los pasos en Telegram real:** **Pendiente** hasta el ensayo general.

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| 0.1 | En la cuenta V, abrir el bot y enviar `/start` | "Es la primera vez que esta persona usa Eje Turismo." | El aviso de privacidad "2026-11-v4" y los botones "Acepto" y "No acepto"; no aparece ningún menú | F001, F039 |
| 0.2 | Pulsar "No acepto" | "Si no acepta, el sistema no guarda nada de ella." | "Sin tu autorización no podemos guardar ningún dato. Si cambias de opinión, envía /start para ver de nuevo el aviso." y el botón "Volver a ver el aviso" | F001 |
| 0.3 | Pulsar "Volver a ver el aviso" y luego "Acepto" | "Al aceptar se guardan la fecha, la hora, el canal y la versión del aviso." | Mensaje de bienvenida "Te damos la bienvenida a Eje Turismo." con el menú del visitante: "Explorar", "Rutas viajeras", "Mapa", "Registrarme como prestador" y "Revocar mi autorización" | F001, F005 |
| 0.4 | Señalar el menú | "Este es el menú de alguien sin rol: no tiene opciones de prestador ni de administrador." | No aparecen "Fichas por revisar", "Registros pendientes", "Mis fichas" ni "Mis solicitudes" | F005, F007 |
| 0.5 (opcional) | Con una cuenta que nunca aceptó, abrir la Mini App desde el botón de menú del bot | "La Mini App muestra el mismo aviso antes de cualquier otra cosa." | El mismo aviso y la misma declaración que en el bot | F036 (**Pendiente**: requiere el botón de menú configurado en BotFather) |

**Puntos de seguridad y privacidad que se muestran**
- Sin aceptar no hay menú ni exploración (F001).
- La aceptación queda con versión del aviso: si se publica una nueva, hay que aceptarla otra vez (F039).
- El menú depende del rol que tiene la cuenta en el backend, no de lo que elija la persona (F005, F007).

---

## 4. Sesión 1. Visitante o turista

- **Objetivo:** mostrar cómo un turista descubre destinos, servicios y experiencias del Eje Cafetero sin registrarse: exploración, detalle, ubicación, rutas viajeras, mapa y bitácora (secciones 2.3 y 3.4). La solicitud de información se muestra en el recorrido integrado (sección 7).
- **Cuenta:** V, ya con el aviso aceptado en la sesión 0. **Duración:** 8 minutos (Inferido).
- **Datos que necesita:** D1, D2, D3, D5, D6 y D9.
- **Estado de los pasos en Telegram real:** **Pendiente** hasta el ensayo general.

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| 1.1 | Pulsar "Explorar" y elegir "Manizales" | "Se explora con botones, primero el municipio." | "Elige una categoría en Manizales." con las categorías de D1, "Directorio gastronómico" y "Rutas y experiencias" | F022 |
| 1.2 | Elegir la categoría de D5 | "Solo aparecen fichas publicadas." | "Fichas publicadas en Manizales, categoría …:" con la ficha D5; no aparecen el borrador D10 ni la rechazada D11 | F022 |
| 1.3 | Abrir la ficha D5 | "Este es el detalle que ve el turista." | Fotos, "Municipio", "Categoría", "Descripción", "Horarios", "Contacto", "Lugares recomendados:" y los botones "Ver ubicación", "Solicitar información" y "Agregar a mi bitácora"; ningún número de identidad | F023, F020, F044, F027 |
| 1.4 | Pulsar "Ver ubicación" | "La ubicación es un enlace a Google Maps." | Se abre Google Maps en el lugar de la ficha | F021 |
| 1.5 | Volver al bot y pulsar el lugar recomendado (atractivo D3) | "El prestador recomienda otros lugares publicados de la plataforma." | Detalle del atractivo D3 | F044 |
| 1.6 | "Volver" hasta el municipio y pulsar "Directorio gastronómico" | "Restaurantes, cafés y experiencias Sabores de Caldas, en un solo lugar." | "Directorio gastronómico de Manizales" con la ficha D5 | F017 |
| 1.7 | Volver y pulsar "Rutas y experiencias", luego el tipo de D2 | "Las experiencias se filtran por tipo." | "Rutas y experiencias de tipo … en Manizales:" con la ficha D6; en su detalle, la sección "Guías" | F024, F018 |
| 1.8 | En el menú, pulsar "Rutas viajeras" y abrir la ruta D9 | "El administrador arma itinerarios con paradas en orden." | Nombre, descripción, municipio, "Paradas:" numeradas 1, 2 y 3 | F042 |
| 1.9 | Abrir la parada 2 y pulsar "Volver a la ruta" | "Cada parada lleva a su ficha publicada." | Detalle de la parada y regreso al itinerario | F042 |
| 1.10 | En el detalle de D3, pulsar "Agregar a mi bitácora"; pulsarlo otra vez | "La bitácora es para los lugares que ya conocí; no se duplican." | "Agregaste este lugar a tu bitácora." y luego "Este lugar ya está en tu bitácora." | F049 |
| 1.11 | En el menú, pulsar "Mapa" | "El mapa se abre en la Mini App, dentro de Telegram." | Mapa de OpenStreetMap con un marcador por cada ficha publicada con coordenadas (D3 y D5); al pulsar uno: nombre, municipio y enlace de Google Maps | F047 |
| 1.12 | Pulsar "Cerca de mí" y conceder el permiso | "La ubicación se usa solo en el teléfono: no se envía ni se guarda." | Lista de lugares del más cercano al más lejano | F048 (**Pendiente**: "Cerca de mí" en iOS, Android y Desktop, D-276) |
| 1.13 | Pestaña "Mi bitácora": abrir el lugar D3 y subir una foto de D12 | "Las fotos de la bitácora son privadas: no salen en la ficha ni en el mapa." | El lugar con municipio y fecha; el recordatorio sobre fotos con otras personas junto al botón de subir; la foto queda en el lugar | F049, F050 (**Pendiente**: Vercel Blob real) |
| 1.14 | Pestaña "Cuenta": pulsar "Ver aviso de privacidad" y señalar "Revocar mi autorización" sin ejecutarla | "Cualquier persona puede retirar su autorización desde aquí o desde el bot." | El aviso vigente y la opción de revocar | F036, F034 |

**Puntos de seguridad y privacidad que se muestran**
- El visitante solo ve fichas publicadas; borradores, pendientes y rechazadas no aparecen (paso 1.2; invariante 3; F022).
- El número de identidad del prestador no aparece en ninguna pantalla del visitante (paso 1.3; invariante 7; F027).
- La ubicación de "Cerca de mí" no sale del teléfono (paso 1.12; F048).
- La bitácora y sus fotos son privadas: ni otra cuenta, ni un prestador, ni un administrador pueden verlas, ni abrir una foto por su dirección. En vivo solo se afirma; la prueba está en `qa/F051.md` (F051). El acceso directo a Vercel Blob en producción es **Pendiente** (D-281).
- Lo que no se puede hacer (reservar, pagar, ver la bitácora de otros) está en el [manual, A.2](05-manual-y-documentacion.md#a2-visitante-o-turista).

---

## 5. Sesión 2. Prestador u operador turístico

- **Objetivo:** mostrar que el prestador gestiona sus fichas desde la Mini App y su estado desde el bot, que todo lo que registra pasa por el administrador y que solo ve lo de su negocio (secciones 3.3 y 3.12; invariantes 2 y 3).
- **Cuentas:** P1 (principal) y P2 (aislamiento). **Duración:** 8 minutos (Inferido).
- **Datos que necesita:** D5, D7, D8, D10, D11 y D12.
- **Estado de los pasos en Telegram real:** **Pendiente** hasta el ensayo general.

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| 2.1 | En P1, enviar `/start` | "El prestador ya autorizado entra directo a su menú, sin volver a registrarse." | Menú con "Mis fichas", "Mis solicitudes" y las opciones de visitante; sin "Fichas por revisar" ni "Registros pendientes" | F005, F008 |
| 2.2 | Pulsar "Mis fichas" | "Desde el bot ve el estado de cada ficha." | "Tus fichas" con líneas como «…»: Publicada, Borrador, Rechazada; en D11, "Motivo del rechazo: …" | F014 |
| 2.3 | Pulsar "Abrir la Mini App" y la pestaña "Fichas" | "En la Mini App solo aparecen las fichas de sus negocios." | Las fichas de P1; no aparece la ficha de P2 | F013, F016 |
| 2.4 | Pestaña "Crear": recorrer el asistente sin guardar | "Cinco pasos: tipo, información, borrador, fotos y revisión." | Pasos "Tipo de ficha", "Información", "Guardar borrador", "Fotografías" y "Revisar"; tipos "Establecimiento" y "Ruta o experiencia" | F013, F018 |
| 2.5 | En "Información", dejar campos obligatorios vacíos y continuar | "Los datos obligatorios se validan." | "Revisa los campos marcados." con los campos señalados | F013 |
| 2.6 | Abrir el borrador D10 > paso "Fotografías": subir una foto de D12 y luego intentar un archivo que no es imagen | "Hasta 10 fotos por ficha y 5 MB por foto; solo imágenes." | La foto queda; el archivo que no es imagen se rechaza | F020 (**Pendiente**: Vercel Blob real) |
| 2.7 | En el formulario de D10, mostrar las coordenadas y "Recomendaciones" | "Coordenadas opcionales, las dos o ninguna; hasta 10 lugares recomendados, solo publicados." | Campos de latitud y longitud; selector de lugares publicados | F046, F043 |
| 2.8 | Abrir la ficha rechazada D11 y señalar "Corregir y reenviar" | "Si el administrador rechaza, el prestador ve el motivo y corrige." | Motivo del rechazo y el botón "Corregir y reenviar" | F014 |
| 2.9 | En P2, abrir la pestaña "Fichas" y "Mis solicitudes" | "Otro prestador solo ve lo suyo." | Solo la ficha de P2; "No tienes solicitudes de información." (las de P1 no aparecen) | F016, F033 |

El envío a revisión de D10 y la edición de una ficha publicada (D7) se hacen en vivo en el recorrido integrado (sección 7), porque necesitan al administrador y al visitante.

**Puntos de seguridad que se muestran**
- El prestador no ve lo de otro negocio (pasos 2.3 y 2.9; invariante 2). En vivo se ve en la interfaz; que el backend rechace una petición directa a una ficha o solicitud ajena se prueba en `qa/F016.md`, `qa/F033.md` y `qa/F045.md` (F016, F033, F045).
- El prestador no tiene opciones de administrador, y el backend le rechaza esas acciones aunque las intente directamente (paso 2.1; `qa/F008.md`; F008).
- Nada de lo que registra el prestador se publica sin el administrador (invariante 3; F013, F014).
- Lo que no puede hacer (despublicar, recomendar su propia ficha, cobrar) está en el [manual, A.3](05-manual-y-documentacion.md#a3-prestador-u-operador-turístico).

---

## 6. Sesión 3. Administrador

- **Objetivo:** mostrar que el administrador controla quién tiene rol, organiza el contenido y es el único que aprueba, sin acceso a lo que no le corresponde (secciones 2.3, 3.3 y 3.16; invariantes 3 y 4).
- **Cuentas:** A y, para el registro en vivo, N. **Duración:** 8 minutos (Inferido).
- **Datos que necesita:** D1, D3 y D9.
- **Estado de los pasos en Telegram real:** **Pendiente** hasta el ensayo general.

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| 3.1 | En N, enviar `/start`, pulsar "Registrarme como prestador", elegir "PA: pasaporte" y escribir "DEMO-0003" | "Un prestador se registra una sola vez con su documento." | "Vas a registrarte como prestador con tu documento de tipo pasaporte. …" con "Confirmar" y "Cancelar" | F002 |
| 3.2 | En N, pulsar "Confirmar" | "Queda pendiente: no tiene rol hasta que el administrador lo autorice." | "Tu registro como prestador queda a la espera de autorización del administrador." | F002 |
| 3.3 | En A, enviar `/start` | "El administrador principal está fijado en la configuración; no se registra." | Menú con "Registros pendientes", "Autorizar administrador", "Revocar rol", "Fichas por revisar", "Historial de fichas" y "Mapa"; sin "Registrarme como prestador" ni "Mis solicitudes" | F004, F005 |
| 3.4 | Pulsar "Registros pendientes" | "Solo el administrador ve el número de identidad, y lo usa para verificar." | "Registro de prestador pendiente" con ID y nombre de Telegram, documento, número ficticio y fecha | F003, F027 |
| 3.5 | Pulsar "Autorizar" y luego "Confirmar" | "Toda operación importante pide confirmación." | "Registro autorizado. La persona recibirá un aviso."; en N llega "Tu registro como prestador fue autorizado. Escribe /start para continuar." | F003 |
| 3.6 | Pulsar "Revocar rol", elegir a N y pulsar "Cancelar" | "El administrador puede quitar un rol; aquí lo cancelamos." | "¿Confirmas que quitas el rol de prestador a …? Perderá el acceso de inmediato; sus fichas no se borran." y luego "No se hizo ningún cambio. La persona conserva su rol." | F006 |
| 3.7 | En la Mini App de A, Inicio > "Municipios": crear un municipio con el nombre "Manizales" | "Los municipios y las listas no se duplican." | "Ya existe un municipio con ese nombre." | F010 |
| 3.8 | Pestaña "Catálogos": mostrar categorías, tipos de experiencia y tipos de establecimiento | "Las fichas se clasifican con listas cerradas que solo maneja el administrador." | Las listas de D1, D2 y la semilla | F011 |
| 3.9 | Pestaña "Crear": mostrar el formulario de atractivo y abrir D3 en "Atractivos publicados" | "Los atractivos del administrador se publican sin validación." | Formulario de atractivo; D3 publicado con "Coordenadas" | F012, F046 |
| 3.10 | Inicio > "Rutas viajeras": abrir D9 y mostrar "Agregar parada", "Subir" y "Bajar" sin guardar | "Una ruta tiene de 2 a 10 paradas, solo fichas publicadas." | Editor con las 3 paradas en orden | F040 |
| 3.11 | En el bot, "Historial de fichas" > D11 | "Cada cambio de estado queda con fecha, responsable y motivo." | "Historial de «…»" con "Creada como borrador", "Pendiente de revisión", "Rechazada" y "Motivo" | F029 |

La aprobación de fichas ("Fichas por revisar") se hace en vivo en el recorrido integrado (sección 7).

**Puntos de seguridad que se muestran**
- El rol solo existe si el administrador autorizó el ID de Telegram (pasos 3.1 a 3.5; invariante 4; F002, F003, F004).
- El número de identidad solo lo ve el administrador (paso 3.4; invariante 7; F027). Advertencia: en pantalla se proyecta el número ficticio "DEMO-0003", nunca uno real.
- Las operaciones importantes piden confirmación y "Cancelar" no cambia nada (pasos 3.5 y 3.6; invariante 8).
- El administrador no ve las solicitudes de los prestadores: no tiene "Mis solicitudes" (paso 3.3; F033). Tampoco puede quitar el rol al administrador principal ni dejar el sistema sin administradores (F006; `qa/F006.md`).
- Un visitante o un registro pendiente no pueden ejecutar acciones de administrador ni con peticiones directas al backend, y la Mini App rechaza datos de inicio alterados (`qa/F007.md`, `qa/F009.md`; F007, F009).
- Lo que no puede hacer está en el [manual, A.4](05-manual-y-documentacion.md#a4-administrador).

---

## 7. Recorrido integrado: las tres sesiones conectadas

- **Objetivo:** mostrar en vivo, con las tres cuentas a la vez, el ciclo completo del producto: el prestador envía, el administrador aprueba y el visitante ve; el prestador edita y el visitante sigue viendo lo publicado hasta la aprobación; el visitante solicita y el prestador atiende (secciones 3.3, 3.8 y 3.14; invariantes 3 y 5).
- **Cuentas:** P1 (teléfono 2), A (portátil), V (teléfono 1) y P2 (teléfono 3, opcional). **Duración:** 8 minutos (Inferido).
- **Datos que necesita:** D5, D7 y D10.
- **Estado de los pasos en Telegram real:** **Pendiente** hasta el ensayo general.

### Parte A. El prestador envía, el administrador aprueba, el visitante ve

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| I.1 | En V, "Explorar" > municipio y categoría de D10 | "El borrador del prestador todavía no existe para el turista." | La lista no incluye D10 | F022 |
| I.2 | En P1, Mini App, abrir D10 > "Revisar": marcar "Declaro que tengo la autorización de los guías y contactos cuyos datos incluyo en esta ficha." y pulsar "Enviar a revisión"; confirmar | "Al enviar, declara que tiene la autorización de los terceros." | La ficha queda "Pendiente de revisión" y ya no se puede editar | F013 |
| I.3 | En A, pulsar "Fichas por revisar" y abrir D10 | "El administrador ve qué revisa." | "Es la primera revisión de esta ficha." con los datos de la ficha | F014 |
| I.4 | Pulsar "Aprobar" y luego "Sí, aprobar" | "Solo el administrador publica." | "Vas a aprobar «…». Quedará publicada y visible para los visitantes. ¿Confirmas?" y después "Ficha aprobada y publicada."; en P1 llega "Tu ficha «…» fue aprobada y ya es visible para los visitantes." | F014 |
| I.5 | En V, repetir la exploración de I.1 y abrir D10 | "Ahora sí la ve el turista." | D10 aparece en la lista con su detalle | F022, F023 |

### Parte B. La versión publicada sigue visible hasta la aprobación

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| I.6 | En P1, Mini App, editar los "Horarios" de D7 y enviar a revisión | "Editar una ficha publicada crea una versión pendiente." | "Los visitantes siguen viendo la versión publicada hasta que el administrador apruebe tu cambio." | F015 |
| I.7 | En V, abrir el detalle de D7 | "El turista sigue viendo el horario anterior." | Los horarios anteriores | F015 |
| I.8 | En A, "Fichas por revisar" > D7 | "El administrador ve exactamente qué cambió." | "Cambios: Horarios" | F015, F014 |
| I.9 | Pulsar "Aprobar" > "Sí, aprobar" | "Al aprobar, la versión nueva reemplaza a la publicada." | En P1: "Tu cambio a la ficha «…» fue aprobado y ya es visible para los visitantes." | F015 |
| I.10 | En V, abrir otra vez D7 | "Ahora ve el horario nuevo." | Los horarios nuevos | F015 |

Variante (si sobra tiempo): rechazar el cambio con motivo. P1 recibe "Tu cambio a la ficha «…» fue rechazado. Motivo: …. La versión publicada sigue visible. …" y V sigue viendo la versión anterior (F015, F014).

### Parte C. El visitante solicita, el prestador atiende

| N.º | Acción | Qué se dice | Qué se ve esperado | Funcionalidad |
| --- | --- | --- | --- | --- |
| I.11 | En V, abrir D5 y pulsar "Solicitar información" | "El turista pide información; no es una reserva." | "Usaré este nombre para tu solicitud: …" con "Usar este nombre" y "Cambiar nombre" | F030 |
| I.12 | Pulsar "Usar este nombre"; escribir una fecha futura (DD/MM/AAAA), el número 2 y un mensaje corto | "Se piden solo los datos necesarios." | Las preguntas de fecha, personas y mensaje, una por una | F030 |
| I.13 (opcional) | Escribir antes una fecha pasada | "Si un dato está mal, solo se repite ese paso." | "La fecha no puede ser anterior a hoy. …" | F030, F028 |
| I.14 | Revisar el resumen y pulsar "Confirmar" | "Queda claro que no es una reserva confirmada." | "Tu solicitud fue enviada al prestador. No es una reserva confirmada." | F030 |
| I.15 | Mostrar el teléfono de P1 | "El prestador recibe la alerta al instante." | Alerta "Nueva solicitud de información" con ficha, nombre, fecha de interés, personas, mensaje y el botón "Atender" | F031 |
| I.16 (opcional) | Mostrar el teléfono de P2 | "Otro prestador no recibe nada." | Ninguna alerta nueva | F031, F033 |
| I.17 | En P1, pulsar "Atender" y luego "Responder"; escribir la respuesta y pulsar "Enviar" | "El prestador responde por el mismo bot." | "Esta es tu respuesta: … ¿La envío al visitante?" y "Respuesta enviada." | F032 |
| I.18 | Mostrar el teléfono de V | "El turista recibe la respuesta sin salir de Telegram." | "Respuesta a tu solicitud de información" con la ficha y el mensaje del prestador | F032 |
| I.19 | En P1, "Marcar atendida" > "Sí, marcar"; luego "Marcar cerrada" > "Sí, marcar" | "Solo el prestador cambia el estado, y cada cambio pide confirmación." | "Solicitud marcada como atendida." y "Solicitud marcada como cerrada."; el detalle muestra el "Historial:" | F032 |
| I.20 | En A, señalar que el menú no tiene "Mis solicitudes" | "Ni el administrador ve los datos de la solicitud." | Menú sin esa opción | F033 |

**Puntos de seguridad del recorrido integrado**
- Nada del prestador se publica sin aprobación (I.1 a I.5; invariante 3).
- La versión publicada sigue visible hasta que se aprueba la nueva (I.6 a I.10; invariante 3; `qa/F015.md`).
- La solicitud no es reserva ni pago, y solo el prestador del negocio la recibe y cambia su estado (I.11 a I.20; invariante 5; `qa/F031.md`, `qa/F033.md`).

---

## 8. Riesgos de la demostración y preguntas frecuentes del jurado

### 8.1. Riesgos

| Riesgo | Efecto | Mitigación | Estado |
| --- | --- | --- | --- |
| No hay despliegue ni webhook en el momento de la demostración | El bot no responde | Desplegar y hacer el ensayo general al menos un día antes (lista de la sección 9) | **Pendiente** |
| La semilla no carga en la nube | No hay municipios, listas ni aviso | Definir el procedimiento de carga de la semilla de referencia ([manual, B.4](05-manual-y-documentacion.md#b4-base-de-datos-y-migraciones)) | **Pendiente** |
| Supabase pausado por inactividad | Errores en todo | Usar el sistema los días previos y revisarlo en el panel la mañana de la demostración | Confirmado como riesgo |
| Mensaje del bot que no llega | Falta la alerta o la respuesta en I.15 o I.18 | No hay reintento (D-093, D-201). Abrir "Mis solicitudes" en P1, que lee de la base | Confirmado como riesgo aceptado |
| Detalle de ficha muy largo | Telegram limita un mensaje a 4096 caracteres; el posible exceso con emojis está sin verificar (D-266) | Usar descripciones cortas y sin emojis en los datos ficticios | **Pendiente** de corrección |
| "Cerca de mí" no funciona en un dispositivo | Paso 1.12 falla | Probarlo en el teléfono de V en el ensayo; si falla, mostrar solo el mapa | **Pendiente** (D-276) |
| Fotos en Vercel Blob real | Pasos 1.13 y 2.6 fallan | Probarlas en el ensayo; las pruebas automáticas usaron un almacén en memoria | **Pendiente** |
| Se proyecta un dato personal real | Exposición de datos | Solo cuentas y datos ficticios; revisar los nombres de Telegram de las cuentas de prueba | Inferido |
| El "Mapa" o la Mini App dicen "Tu sesión venció o no se pudo verificar. …" | Pantalla de error en vivo | Cerrar la Mini App y abrirla de nuevo desde el bot | Confirmado |
| Demostración en el entorno de producción | Las fichas ficticias quedan visibles para visitantes reales | Ver pregunta 1 de la sección 10 | **Pendiente** |

### 8.2. Preguntas frecuentes del jurado

Cada respuesta se apoya en el contexto o en las decisiones congeladas; no se improvisan reglas.

| Pregunta | Respuesta breve | Fuente |
| --- | --- | --- |
| ¿Se puede reservar o pagar? | No. Es un producto de promoción y descubrimiento; la solicitud se remite al prestador y se aclara que no es una reserva | Sección 3.14; invariante 5; F030 |
| ¿Qué pasa si un prestador intenta ver o editar lo de otro? | El backend lo rechaza aunque la petición no venga del bot ni de la Mini App | Secciones 3.11 y 3.12; F016, F033; `qa/F016.md` |
| ¿Cómo se evita que cualquiera sea administrador? | El rol solo existe si un administrador autorizó el ID de Telegram; el principal está fijado en la configuración | Secciones 2.3 y 3.16; invariante 4; F004 |
| ¿Qué datos personales guardan y hasta cuándo? | Los del aviso de privacidad, apartado 2, hasta el 31 de enero de 2027, cuando se eliminan | Sección 3.15; F038, F054; `docs/05-aviso-privacidad.md` |
| ¿Puedo borrar mis datos? | Sí: "Revocar mi autorización" en el bot o en la pestaña Cuenta; para consultar o corregir, el correo o el teléfono del apartado 8 del aviso | F034, F036; D-025 |
| ¿Quién ve el número de identidad? | Solo los administradores; se guarda cifrado y nunca se muestra al visitante | Sección 3.15; invariante 7; F027 |
| ¿Mi ubicación se envía al servidor? | No: "Cerca de mí" ordena los lugares en el teléfono | F048; D-213 |
| ¿Por qué el administrador no ve las solicitudes? | Por decisión de privacidad: solo el prestador del negocio las ve y cambia su estado | D-011; F033 |
| ¿Qué pasa si el administrador rechaza una edición? | Se descarta y sigue visible la versión publicada | Sección 3.3; F015 |
| ¿Depende de otro sistema? | No; funciona sola, y Google Maps y OpenStreetMap son solo enlace e imágenes del mapa | Sección 3.11; invariante 6 |
| ¿Cómo saben que funciona? | Las 54 funcionalidades tienen contrato e informe de QA; las comprobaciones en Telegram real y en el despliegue están listadas como pendientes | [Plan y evidencias de pruebas](04-plan-y-evidencias-pruebas.md) |
| ¿Hay agenda de eventos o catálogo con fotos en la Mini App? | No están en esta entrega | D-030 |

---

## 9. Lista de comprobación previa

### 9.1. Una semana antes

- [ ] Decidir el entorno de la demostración (pregunta 1 de la sección 10). **Pendiente**
- [ ] Desplegar, cargar variables, aplicar migraciones, cargar la semilla de referencia y registrar el webhook. **Pendiente**
- [ ] Confirmar que el aviso "2026-11-v4" está publicado en el entorno elegido. **Pendiente**
- [ ] Conseguir las cuentas A, P1, P2, V y N, y revisar que sus nombres de Telegram no expongan datos reales.
- [ ] Crear los datos D1 a D12 (sección 2.2), con textos cortos y sin emojis.
- [ ] Ensayo general completo con cronómetro; anotar los pasos que fallen en Telegram real.
- [ ] Grabar el video del ensayo (plan B). **Pendiente**

### 9.2. El día anterior

- [ ] Abrir el bot con cada cuenta para mantener Supabase activo.
- [ ] Confirmar que D10 sigue en borrador, D7 publicada sin cambios pendientes y D11 rechazada.
- [ ] Dejar V sin aviso aceptado: "Revocar mi autorización" > "Sí, revocar" (F034). Ojo: esto borra también la bitácora y las solicitudes de V.
- [ ] Dejar N sin registro de prestador (si se usó en el ensayo, revocar su autorización y volver a aceptar el aviso).
- [ ] Revisar "Fichas por revisar": debe estar vacía para que en vivo solo aparezca D10.
- [ ] Cargar los teléfonos y el portátil; descargar las fotos de D12 en el teléfono de V.

### 9.3. En la sala, 10 minutos antes

- [ ] `GET /api/health` responde en el entorno elegido.
- [ ] Enviar `/start` con A y P1: el bot responde.
- [ ] Notificaciones activadas en el teléfono de P1; "no molestar" en el portátil.
- [ ] Permiso de ubicación de V sin conceder.
- [ ] Proyector y pantalla compartida de los teléfonos funcionando.
- [ ] Punto de acceso móvil listo; video y capturas a mano.
- [ ] Ninguna pestaña o ventana con `.env`, claves o IDs reales abierta.

### 9.4. Orden de recorte si falta tiempo (Inferido)

1. Omitir los pasos opcionales (0.5, I.13, I.16) y la variante de rechazo de la parte B.
2. Omitir 3.1 a 3.6 (registro en vivo) y decir que el flujo está en `qa/F002.md` y `qa/F003.md`.
3. Reducir la sesión 1 a 1.1, 1.3, 1.8 y 1.11.
4. Nunca omitir el recorrido integrado: es lo que muestra los invariantes 3 y 5.

---

## 10. Preguntas abiertas para la usuaria

| # | Pregunta | Opción recomendada |
| --- | --- | --- |
| 1 | ¿La demostración se hace con el bot de producción o con el de desarrollo? | Bot de desarrollo con su propio despliegue y base, para que las fichas ficticias no queden visibles a visitantes reales. Si solo hay un despliegue, usar producción antes de anunciarlo y retirar luego los datos ficticios |
| 2 | ¿Cuántas cuentas de Telegram hay para la demostración? | Cinco (A, P1, P2, V y N). Con tres (A, P1 y V) se omiten los pasos de P2 y el registro en vivo (sección 9.4) |
| 3 | ¿Cuánto tiempo da el jurado? | Unos 35 minutos de demostración más preguntas; si es menos, aplicar la sección 9.4 |
| 4 | ¿Qué nombres llevan las categorías y las fichas ficticias? | Los propuestos en la sección 2.2, con la marca "(demo)" en el nombre de cada ficha |
| 5 | ¿Se graba un video del ensayo como plan B? | Sí, grabarlo en el ensayo general |
