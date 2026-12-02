# Especificación funcional y criterios de aceptación: Eje Turismo

- **Entregable:** especificación funcional y criterios de aceptación (sección 3.13).
- **Fecha de consolidación:** 2 de diciembre de 2026.
- **Fuentes:** `docs/00-contexto-producto.md` (fuente de verdad), `docs/01-brief.md`, `docs/02-requisitos.md`, `docs/historias-de-usuario.md`, `feature_list.json`, `contracts/<id>.md`, `qa/<id>.md`, `qa/revision-final.md` y el registro de decisiones congeladas de la carpeta `docs/` (D-001 a D-284).
- **Naturaleza del documento:** consolida lo que ya consta en los archivos del proyecto. No agrega funciones, reglas ni cifras. Los criterios de cada funcionalidad se resumen; el texto completo y verificable está en su contrato, y la evidencia de la evaluación, en su informe de QA.

## 1. Convenciones

| Marca | Significado en este documento |
| --- | --- |
| **Confirmado** | Sale del contexto del producto o de una decisión congelada (se cita la sección o la decisión). |
| **Inferido** | Deducción del equipo de agentes que la usuaria no ha convertido en regla. Se mantiene como Inferido aunque la funcionalidad haya pasado QA. |
| **Pendiente** | Información que falta o comprobación que no se pudo hacer en el entorno de pruebas. |

- Las secciones del contexto se citan como "sección 3.4". Las decisiones, como "D-043".
- Los enlaces son relativos a esta carpeta: `../../contracts/F001.md` y `../../qa/F001.md`.
- **Estado de verificación (Confirmado, `feature_list.json`):** las 51 funcionalidades tienen `"passes": true`, y cada una tiene contrato e informe de QA con veredicto final PASA. Las salvedades de cada informe se anotan en la funcionalidad correspondiente.
- Los identificadores F019, F025 y F026 no existen: se retiraron por D-030 (ver la sección 6).

## 2. Producto y problema

- **Producto (Confirmado, sección 2.1):** plataforma para promocionar, consultar y descubrir destinos, atractivos, servicios y experiencias turísticas de Manizales y los municipios del Eje Cafetero. Su interfaz principal es un bot de Telegram, con una Telegram Mini App integrada (sección 3.10).
- **Problema (Confirmado, sección 2.2):** la información turística está dispersa en redes sociales, páginas y contactos individuales. El visitante necesita información organizada y confiable sobre lugares, actividades, servicios, ubicación y formas de contacto.
- **Proceso principal (Confirmado, sección 3.9):** el administrador o el prestador autorizado registra la información; la plataforma la organiza por municipio, categoría y tipo de experiencia; el visitante la consulta por Telegram, abre la ubicación, ve horarios y contacta al prestador; la plataforma registra las solicitudes de información o interés.
- **Municipios iniciales (Confirmado, D-027):** Manizales, Supía y Filadelfia, del departamento de Caldas, cargados por la semilla.

## 3. Roles y canales

| Rol | Cómo obtiene el rol | Canal | Responsabilidades | Fuente |
| --- | --- | --- | --- | --- |
| Administrador | El administrador principal se fija por su ID de Telegram en la configuración de la publicación. Los demás los autoriza un administrador, sin número de identidad | Bot: aprobaciones, autorizaciones, revocaciones y revisión de fichas. Mini App: municipios, listas cerradas, atractivos, coordenadas y rutas viajeras | Gestiona municipios, categorías, contenidos, publicaciones y usuarios autorizados. Es el único que aprueba o rechaza lo que registra un prestador | Secciones 2.3 y 3.16; D-002, D-007, D-020, D-032, D-041, D-218 (Confirmado) |
| Prestador u operador turístico | Se registra una vez en el bot con tipo y número de documento; un administrador autoriza su ID de Telegram | Bot: registro y solicitudes. Mini App: fichas, fotos, coordenadas y recomendaciones | Registra y actualiza la información de sus negocios (puede tener varios), sujeta a validación, y atiende las solicitudes | Secciones 2.3, 3.3 y 3.8; D-006, D-046 (Confirmado) |
| Visitante o turista | No necesita registro; solo acepta el aviso de privacidad | Bot: exploración, detalle de fichas, rutas viajeras, recomendaciones, solicitudes y "Agregar a mi bitácora". Mini App: aviso, pestaña Cuenta, mapa, "Cerca de mí" y bitácora con fotos | Explora destinos y ve fotografías, ubicación, horarios y contacto; envía solicitudes; lleva una bitácora privada | Secciones 2.3, 3.7 y 3.8; D-002, D-030, D-218 (Confirmado) |

Reglas comunes de roles (Confirmado):
- El rol de administrador o prestador existe solo si un administrador autorizó el ID de Telegram (secciones 2.3 y 3.16).
- Una cuenta con rol de administrador no puede registrarse también como prestador (D-038, D-047).
- El administrador principal y el único administrador no pueden revocar su propia autorización (D-020). Que "Revocar rol" tampoco se pueda aplicar al administrador principal es **Inferido** (pregunta 21, sin respuesta tras la ronda 3).
- Los guías no son usuarios: son datos de la ficha (D-014).

## 4. Mapa de módulos

| Módulo | Funcionalidades | Historias | Secciones del contexto |
| --- | --- | --- | --- |
| M1. Privacidad y aviso | F001, F036, F039, F027 | HU-001, HU-002, HU-020, HU-030, HU-031 | 3.15, 3.16 |
| M2. Registro, roles y autorización | F002, F003, F004, F005, F006, F007, F008, F009 | HU-002 a HU-006, HU-014 | 2.3, 3.11, 3.16 |
| M3. Organización del contenido | F010, F011 | HU-007, HU-008 | 2.3, 2.4, 3.1, 3.9 |
| M4. Registro de fichas | F012, F013, F016, F017, F018 | HU-009 a HU-012 | 2.4, 3.2 a 3.5, 3.12 |
| M5. Validación, versiones y trazabilidad | F014, F015, F029 | HU-014, HU-015, HU-016, HU-028 | 3.3, 3.12 |
| M6. Galería, ubicación y coordenadas | F020, F021, F046, F052 | HU-017, HU-018, HU-036, HU-041 | 3.7 |
| M7. Consulta del visitante en el bot | F022, F023, F024 | HU-019, HU-020, HU-021 | 3.5, 3.7, 3.9, 3.10 |
| M8. Solicitudes de información o interés | F030, F031, F032, F033 | HU-024, HU-025, HU-026 | 3.8, 3.14 |
| M9. Rutas viajeras | F040, F041, F042 | HU-032, HU-033 | 2.3, 3.5, 3.9, 3.12 |
| M10. Recomendaciones | F043, F044, F045 | HU-034, HU-035 | 2.3, 3.3, 3.9 |
| M11. Mapa y "Cerca de mí" | F047, F048 | HU-037, HU-038 | 3.7, 3.10, 3.15 |
| M12. Bitácora viajera | F049, F050, F051 | HU-039, HU-040, HU-041 | 3.7, 3.12, 3.15 |
| M13. Revocación y eliminación de datos | F034, F035, F037, F038, F053, F054 | HU-024, HU-030, HU-042 | 3.15 |
| M14. Formularios y errores del bot | F028 | HU-027 | 3.12 |

Total: 51 funcionalidades (35 de la entrega inicial y 16 de la ampliación del visitante, F039 a F054, aprobadas en D-230).

## 5. Requisitos funcionales y criterios de aceptación por funcionalidad

Formato de cada ficha: requisito funcional (RF), datos de la funcionalidad, criterios de aceptación resumidos, marcas y resultado de QA. "Categoría" y "prioridad" son los valores de `feature_list.json`.

### M1. Privacidad y aviso

**RF-M1.** Antes de pedir o guardar cualquier dato personal, y antes de cualquier uso del bot o la Mini App, la persona acepta el aviso de privacidad; si la versión del aviso cambia, lo acepta de nuevo. El número de identidad nunca se muestra al visitante (Confirmado, sección 3.15; D-008, D-025, D-039; invariante 7).

#### F001. Aceptar el aviso de privacidad en el bot
- **Categoría / prioridad:** privacy / 1. **Historias:** HU-001. **Depende de:** ninguna.
- **Origen:** sección 3.15; D-008, D-025, D-034, D-050.
- **Criterios resumidos:**
  - Con una cuenta nueva, `/start` muestra el aviso con un botón para aceptarlo antes de cualquier otra opción.
  - Si no acepta, el bot explica que debe aceptar y no guarda ningún dato (D-008).
  - Al aceptar se registra fecha y hora en America/Bogota, canal y versión del aviso (D-050) y el aviso no se vuelve a mostrar.
  - Al publicar una versión nueva del aviso, se pide aceptarla otra vez (D-025).
- **Marcas:** Confirmado. Texto del aviso aprobado (D-034) en `docs/05-aviso-privacidad.md`.
- **QA:** PASA. [Contrato](../../contracts/F001.md) · [Informe](../../qa/F001.md)

#### F036. Aviso y revocación en la Mini App
- **Categoría / prioridad:** privacy / 1. **Historias:** HU-001, HU-030. **Depende de:** F034, F005, F009.
- **Origen:** sección 3.15; D-018, D-025, D-206, D-224, D-236.
- **Criterios resumidos:**
  - Quien entra primero por la Mini App ve el mismo aviso y la misma declaración que en el bot, antes de cualquier otro paso; "No acepto" no guarda datos.
  - La aceptación queda con canal Mini App.
  - La pestaña Cuenta ofrece "Revocar mi autorización", con confirmación y los mismos efectos que en el bot (F034).
- **Marcas:** Confirmado. Que el bot no vuelva a pedir el aviso a quien lo aceptó en la Mini App es **Inferido**.
- **QA:** PASA. [Contrato](../../contracts/F036.md) · [Informe](../../qa/F036.md)

#### F039. Aviso versión "2026-11-v4"
- **Categoría / prioridad:** privacy / 13. **Historias:** HU-031. **Depende de:** F001, F036.
- **Origen:** sección 3.15; D-025, D-039, D-215, D-223, D-224, D-229, D-235.
- **Criterios resumidos:**
  - Quien aceptó la versión "2026-11-v3" ve el aviso "2026-11-v4" antes de cualquier otro paso, en el bot o en la Mini App (incluidos el mapa y la bitácora).
  - El texto es el de `docs/05-aviso-privacidad.md`, sin cambios de redacción (bitácora, ubicación, OpenStreetMap y revocación en la pestaña Cuenta).
  - Cada uno de los 3 mensajes del bot tiene como máximo 4096 caracteres (D-066, D-072, D-235).
  - "No acepto" no deja usar el bot ni guarda datos nuevos; "Acepto" registra fecha, canal y versión "2026-11-v4".
- **Marcas:** Confirmado. Publicación en producción solo en el despliegue final (D-244): **Pendiente** de verificar en ese despliegue.
- **QA:** PASA (25 de 25 criterios). [Contrato](../../contracts/F039.md) · [Informe](../../qa/F039.md)

#### F027. El número de identidad no se expone
- **Categoría / prioridad:** privacy / 10. **Historias:** HU-002, HU-020. **Depende de:** F023.
- **Origen:** secciones 3.15 y 3.16; D-011.
- **Criterios resumidos:**
  - La ficha publicada del prestador no muestra su número de identidad al visitante, ni en el bot ni en las respuestas del backend.
  - Otro prestador tampoco lo recibe; solo lo ven los administradores (D-011).
  - Los mensajes de error y los registros técnicos no lo contienen.
- **Marcas:** Confirmado.
- **QA:** PASA, en reevaluación. La primera evaluación falló solo por la redacción del contrato; el sistema no filtraba el número. [Contrato](../../contracts/F027.md) · [Informe](../../qa/F027.md)

### M2. Registro, roles y autorización

**RF-M2.** El prestador se registra una vez con su número de identidad vinculado a su ID de Telegram y espera la autorización del administrador. El administrador autoriza o revoca roles. Cada operación verifica en el backend usuario, rol, negocio y permisos (Confirmado, secciones 2.3, 3.11 y 3.16; invariantes 1 y 4).

#### F002. Registro inicial del prestador
- **Categoría / prioridad:** functional / 1. **Historias:** HU-002. **Depende de:** F001.
- **Origen:** sección 2.3; D-046, D-054, D-055.
- **Criterios resumidos:**
  - Solo se aceptan los tipos de documento CC, CE, PPT y PA, con su nombre visible; la sigla se acepta en minúsculas; un tipo distinto o un número vacío se rechazan, también en el backend.
  - Se pide confirmación antes de registrar, y el registro queda pendiente de autorización; mientras tanto, el backend rechaza las funciones de prestador.
  - El duplicado compara tipo y número, con el número normalizado (sin espacios en los extremos y en mayúsculas). El mismo número con otro tipo se acepta.
  - Sin aceptar el aviso no se pide el número.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F002.md) · [Informe](../../qa/F002.md)

#### F003. Autorizar o rechazar el registro de un prestador
- **Categoría / prioridad:** functional / 1. **Historias:** HU-003. **Depende de:** F002.
- **Origen:** secciones 2.3 y 3.16; D-011.
- **Criterios resumidos:**
  - El administrador ve los registros pendientes con ID y nombre de Telegram, número de identidad y fecha.
  - Autorizar o rechazar pide confirmación; cancelar deja el registro pendiente.
  - El usuario recibe el resultado por el bot; si se autoriza, ve el menú de prestador.
  - Cada decisión queda registrada con fecha, administrador y resultado.
- **Marcas:** Confirmado. Sin reintento de notificaciones fallidas (D-093, D-201).
- **QA:** PASA (42 de 42 criterios). [Contrato](../../contracts/F003.md) · [Informe](../../qa/F003.md)

#### F004. Administrador principal y autorización de administradores
- **Categoría / prioridad:** functional / 1. **Historias:** HU-004. **Depende de:** F001.
- **Origen:** secciones 2.3 y 3.16; D-007, D-032.
- **Criterios resumidos:**
  - La cuenta fijada en la configuración entra como administrador sin registro ni número de identidad.
  - Un administrador autoriza el ID de Telegram de otra persona como administrador, con confirmación y sin pedirle número de identidad.
  - Un ID ya autorizado no se duplica y un ID no numérico se rechaza con un mensaje claro.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F004.md) · [Informe](../../qa/F004.md)

#### F005. Ingreso según el rol, sin repetir el registro
- **Categoría / prioridad:** functional / 1. **Historias:** HU-006. **Depende de:** F003, F004.
- **Origen:** sección 2.3; D-038.
- **Criterios resumidos:**
  - El prestador y el administrador autorizados ven el menú de su rol sin repetir el registro.
  - Una cuenta sin rol solo ve las opciones de visitante y la de registrarse como prestador.
  - Una cuenta de administrador no puede registrarse como prestador, ni en el bot ni por petición directa (D-038).
  - La Mini App muestra solo las opciones del rol que informa el backend.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F005.md) · [Informe](../../qa/F005.md)

#### F006. "Revocar rol"
- **Categoría / prioridad:** functional / 1. **Historias:** HU-005. **Depende de:** F005.
- **Origen:** sección 2.3; D-015, D-020, D-032, D-043.
- **Criterios resumidos:**
  - La opción se llama "Revocar rol" y es distinta de "Revocar mi autorización".
  - Pide confirmación; al confirmar, el prestador o el administrador afectado pierde el acceso de inmediato, también en el backend.
  - A un prestador solo le quita el rol; sus fichas publicadas dejan de aceptar solicitudes nuevas (D-043).
  - Cada revocación queda registrada con fecha, responsable y usuario afectado.
  - El único administrador no puede quitarse el rol (D-020).
- **Marcas:** Confirmado, salvo el bloqueo de "Revocar rol" sobre el administrador principal: **Inferido** (pregunta 21).
- **QA:** PASA. [Contrato](../../contracts/F006.md) · [Informe](../../qa/F006.md)

#### F007. Acceso denegado sin rol o sin identidad válida
- **Categoría / prioridad:** security / 1. **Historias:** HU-003, HU-006. **Depende de:** F005.
- **Origen:** secciones 3.11 y 3.16.
- **Criterios resumidos:**
  - Una petición sin identidad de Telegram, de un visitante o de un registro pendiente que intenta acciones de administrador o de prestador recibe acceso denegado (401 o 403).
  - Ninguna de esas peticiones crea ni modifica datos.
- **Marcas:** Confirmado.
- **QA:** PASA, con la cobertura de "crear una ficha" diferida a F012 y F013, aceptada en D-137. [Contrato](../../contracts/F007.md) · [Informe](../../qa/F007.md)

#### F008. El prestador no ejecuta acciones de administrador
- **Categoría / prioridad:** security / 1. **Historias:** HU-004, HU-014. **Depende de:** F005.
- **Origen:** secciones 3.11 y 3.16.
- **Criterios resumidos:**
  - Con identidad de prestador, el backend rechaza autorizar IDs, crear municipios o categorías y aprobar su propia ficha.
  - Los menús del prestador en el bot y en la Mini App no muestran opciones de administrador.
- **Marcas:** Confirmado.
- **QA:** PASA, con el paso de aprobar la propia ficha cubierto en F014 (D-138). [Contrato](../../contracts/F008.md) · [Informe](../../qa/F008.md)

#### F009. Firma de los datos de inicio de la Mini App
- **Categoría / prioridad:** security / 1. **Historias:** HU-006. **Depende de:** F005.
- **Origen:** sección 3.16.
- **Criterios resumidos:**
  - El backend rechaza las peticiones de la Mini App sin datos de inicio de Telegram o con la firma alterada.
  - Las peticiones de la Mini App abierta normalmente desde Telegram se aceptan.
- **Marcas:** **Inferido** en el contexto (sección 3.16: validar la firma de `initData`), implementado y verificado.
- **QA:** PASA. [Contrato](../../contracts/F009.md) · [Informe](../../qa/F009.md)

### M3. Organización del contenido

**RF-M3.** El administrador gestiona municipios y las listas cerradas (categorías, tipos de experiencia y tipos de establecimiento) con las que se clasifican las fichas, sin duplicados y con trazabilidad (Confirmado, secciones 2.3, 3.1, 3.9 y 3.12; D-004, D-013, D-040, D-041).

#### F010. Gestionar municipios
- **Categoría / prioridad:** functional / 2. **Historias:** HU-007. **Depende de:** F005.
- **Origen:** secciones 2.3, 3.1 y 3.9; D-013, D-027.
- **Criterios resumidos:**
  - Manizales, Supía y Filadelfia vienen de la semilla.
  - El administrador crea y edita municipios con confirmación; la zona es opcional.
  - Un nombre repetido se rechaza como duplicado.
  - El municipio nuevo aparece en la exploración del visitante.
  - Creación y edición quedan registradas con fecha y responsable.
- **Marcas:** Confirmado.
- **QA:** PASA en la evaluación 2. La evaluación 1 falló por una prueba de Playwright intermitente, que luego se corrigió. [Contrato](../../contracts/F010.md) · [Informe](../../qa/F010.md)

#### F011. Gestionar categorías y tipos de experiencia
- **Categoría / prioridad:** functional / 2. **Historias:** HU-008. **Depende de:** F005.
- **Origen:** secciones 2.3, 2.4 y 3.9; D-004.
- **Criterios resumidos:**
  - El administrador crea y edita categorías y tipos de experiencia con confirmación, sin duplicados.
  - El formulario de ficha solo ofrece las opciones de la lista; no permite escribir una nueva.
- **Marcas:** Confirmado. Que el nombre editado se vea en las fichas que lo usan es **Inferido**.
- **QA:** PASA. [Contrato](../../contracts/F011.md) · [Informe](../../qa/F011.md)

### M4. Registro de fichas

**RF-M4.** El administrador registra atractivos, que se publican sin validación. El prestador registra establecimientos, alojamientos, gastronomía y rutas o experiencias de sus negocios, que pasan por validación. Toda ficha tiene nombre, municipio, categoría, descripción, horarios, contacto y enlace de Maps, y el duplicado es el mismo nombre en el mismo municipio (Confirmado, secciones 3.2 a 3.5; D-003, D-005, D-006, D-042; invariante 2).

#### F012. Registrar un atractivo turístico
- **Categoría / prioridad:** functional / 3. **Historias:** HU-009. **Depende de:** F010, F011, F009.
- **Origen:** secciones 3.2 y 3.9; D-003, D-005.
- **Criterios resumidos:**
  - En la Mini App, un campo obligatorio vacío se señala y no se guarda.
  - Con los campos completos y confirmación, el atractivo queda publicado sin validación y aparece al visitante en su municipio y categoría.
  - El mismo nombre en el mismo municipio se rechaza; en otro municipio se acepta.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F012.md) · [Informe](../../qa/F012.md)

#### F013. Registrar un establecimiento o alojamiento y enviarlo a revisión
- **Categoría / prioridad:** functional / 4. **Historias:** HU-010. **Depende de:** F005, F010, F011, F009.
- **Origen:** secciones 2.3, 3.3 y 3.12; D-003, D-006, D-024.
- **Criterios resumidos:**
  - La ficha se guarda en borrador, asociada al negocio del prestador, y no la ve el visitante.
  - Para enviarla a revisión exige los campos obligatorios, la declaración de autorización de guías y contactos (D-024) y la confirmación; luego queda pendiente y sigue sin verse.
  - Un nombre repetido en el mismo municipio se rechaza; el prestador puede tener varios negocios (D-006).
  - Cancelar antes de guardar no crea nada. Un error del backend muestra un mensaje claro sin datos técnicos, y con datos de inicio vencidos se pide reabrir la Mini App (pantalla M12).
- **Marcas:** Confirmado. **Inferido:** la ficha pendiente no se edita hasta que el administrador decida, y cada negocio tiene una ficha.
- **QA:** PASA. [Contrato](../../contracts/F013.md) · [Informe](../../qa/F013.md)

#### F016. Separación de fichas entre negocios
- **Categoría / prioridad:** security / 4. **Historias:** HU-010. **Depende de:** F013.
- **Origen:** secciones 3.11 y 3.12; invariante 2.
- **Criterios resumidos:**
  - El prestador A no ve las fichas del prestador B en el bot ni en la Mini App.
  - El backend rechaza que A lea, edite o envíe a revisión una ficha de B, y la ficha de B no cambia.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F016.md) · [Informe](../../qa/F016.md)

#### F018. Registrar una ruta, recorrido, actividad o experiencia
- **Categoría / prioridad:** functional / 6. **Historias:** HU-012. **Depende de:** F014.
- **Origen:** secciones 3.5 y 3.9; D-004, D-014, D-024.
- **Criterios resumidos:**
  - La ficha exige un tipo de experiencia de la lista cerrada.
  - Los datos del guía son datos de la ficha; el guía no recibe usuario ni rol (D-014).
  - Sigue el flujo de validación: pendiente, no visible, y publicada tras la aprobación.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F018.md) · [Informe](../../qa/F018.md)

#### F017. Restaurante, café o experiencia gastronómica
- **Categoría / prioridad:** functional / 7. **Historias:** HU-011. **Depende de:** F014, F018.
- **Origen:** secciones 2.4, 3.3 y 3.4; D-040, D-048, D-052, D-053, D-058.
- **Criterios resumidos:**
  - Un establecimiento de tipo restaurante o café, o una experiencia del tipo "Sabores de Caldas", sigue el flujo de validación.
  - Al publicarse aparece en el directorio gastronómico del municipio; mientras está pendiente, no.
  - Un hotel o una experiencia no gastronómica no aparecen en el directorio.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F017.md) · [Informe](../../qa/F017.md)

### M5. Validación, versiones y trazabilidad

**RF-M5.** Solo el administrador cambia una ficha de pendiente a publicada o rechazada. El rechazo lleva un motivo que el prestador lee. Al editar una ficha publicada, el visitante sigue viendo la versión anterior hasta que se apruebe la nueva. Cada cambio guarda fecha, estado y responsable (Confirmado, secciones 3.3 y 3.12; invariante 3).

#### F014. Aprobar o rechazar una ficha
- **Categoría / prioridad:** functional / 4. **Historias:** HU-014, HU-015. **Depende de:** F013.
- **Origen:** sección 3.3; D-002.
- **Criterios resumidos:**
  - El administrador ve en el bot las fichas pendientes.
  - Rechazar exige un motivo; la ficha pasa a rechazada y el prestador ve el estado y el motivo.
  - Aprobar, con confirmación, la publica y la hace visible al visitante.
  - Rechazo y aprobación quedan registrados con fecha, responsable y motivo.
- **Marcas:** Confirmado. **Inferido:** el mensaje al prestador y el reenvío de una ficha rechazada que vuelve a pendiente.
- **QA:** PASA. [Contrato](../../contracts/F014.md) · [Informe](../../qa/F014.md)

#### F015. Editar una ficha publicada sin ocultarla
- **Categoría / prioridad:** functional / 4. **Historias:** HU-016. **Depende de:** F014.
- **Origen:** sección 3.3; D-014.
- **Criterios resumidos:**
  - Editar una ficha publicada crea una versión pendiente; el visitante sigue viendo la publicada.
  - Si la versión pendiente se rechaza, se descarta y se conserva la publicada; si se aprueba, la reemplaza.
  - El prestador no tiene opción para despublicar ni eliminar (D-014).
- **Marcas:** Confirmado. Que el administrador vea qué cambió es **Inferido**.
- **QA:** PASA. [Contrato](../../contracts/F015.md) · [Informe](../../qa/F015.md)

#### F029. Historial de estados de una ficha
- **Categoría / prioridad:** functional / 4. **Historias:** HU-028. **Depende de:** F014.
- **Origen:** sección 3.12.
- **Criterios resumidos:**
  - El administrador ve en orden los cambios de estado de una ficha, con fecha y hora en America/Bogota y responsable.
  - Los rechazos muestran su motivo.
- **Marcas:** La trazabilidad es Confirmada (sección 3.12); la consulta como pantalla es **Inferida**.
- **QA:** PASA. [Contrato](../../contracts/F029.md) · [Informe](../../qa/F029.md)

### M6. Galería, ubicación y coordenadas

**RF-M6.** Las fichas tienen fotografías con límites fijos, ubicación por enlace de Google Maps y coordenadas opcionales (Confirmado, sección 3.7; D-031, D-042, D-212, D-216, D-227).

#### F020. Fotografías de una ficha
- **Categoría / prioridad:** functional / 5. **Historias:** HU-017. **Depende de:** F013.
- **Origen:** sección 3.7; D-031, D-042.
- **Criterios resumidos:**
  - Se rechazan los archivos que no son imagen, la foto número 11 de una ficha, las fotos de más de 5 MB y lo que supere la cuota.
  - El tope de 2 GB por ficha se verifica con una prueba de integración, porque 10 fotos de 5 MB suman como máximo 50 MB.
  - Quitar una foto pide confirmación.
  - El visitante solo ve las fotos de la versión publicada.
- **Marcas:** Confirmado. El mismo límite en los atractivos es **Inferido**. La cuota global de 900 MB de D-042 la sustituye D-216 (ver F052).
- **QA:** PASA. [Contrato](../../contracts/F020.md) · [Informe](../../qa/F020.md)

#### F021. Ubicación por enlace de Google Maps
- **Categoría / prioridad:** functional / 5. **Historias:** HU-018. **Depende de:** F013.
- **Origen:** sección 3.7; D-003.
- **Criterios resumidos:**
  - El enlace de Google Maps es obligatorio.
  - El visitante pulsa el botón de ubicación y se abre Google Maps en el lugar.
- **Marcas:** Confirmado. Rechazar enlaces que no son de Google Maps es **Inferido**.
- **QA:** PASA. El criterio de abrir Maps en un teléfono se cerró con evidencia de la usuaria en un dispositivo Android (D-163). [Contrato](../../contracts/F021.md) · [Informe](../../qa/F021.md)

#### F046. Coordenadas de una ficha
- **Categoría / prioridad:** functional / 16. **Historias:** HU-036. **Depende de:** F015, F012.
- **Origen:** sección 3.7; D-003, D-005, D-212, D-218, D-227, D-257.
- **Criterios resumidos:**
  - Las coordenadas son opcionales, en grados decimales, con latitud de -90 a 90 y longitud de -180 a 180, sin límite de territorio.
  - Valores fuera de rango o no numéricos se rechazan.
  - Las del prestador pasan por la aprobación (la versión publicada no cambia hasta aprobar); las de los atractivos se publican sin validación (D-005, D-227).
  - El enlace de Google Maps sigue siendo obligatorio.
- **Marcas:** Confirmado. Exigir las dos coordenadas o ninguna es **Inferido**.
- **QA:** PASA. [Contrato](../../contracts/F046.md) · [Informe](../../qa/F046.md)

#### F052. Cuotas de fotos separadas
- **Categoría / prioridad:** functional / 20. **Historias:** HU-041, HU-017. **Depende de:** F050.
- **Origen:** sección 3.7; D-216, D-282.
- **Criterios resumidos:**
  - La cuota es de 600 MB para fotos de fichas y 300 MB para la bitácora, y una no consume la otra.
  - Siguen vigentes los límites de F020.
- **Marcas:** Confirmado. El valor configurado en Vercel lo comprueba la usuaria al desplegar (D-282): **Pendiente**.
- **QA:** PASA, con dos desvíos menores de redacción juzgados en el informe. [Contrato](../../contracts/F052.md) · [Informe](../../qa/F052.md)

### M7. Consulta del visitante en el bot

**RF-M7.** El visitante, sin registro, explora por municipio, categoría y tipo de experiencia en el bot, y ve solo fichas publicadas con fotografías, horarios, contacto y ubicación (Confirmado, secciones 2.3, 3.9 y 3.10; D-002, D-016).

#### F022. Explorar por municipio y categoría
- **Categoría / prioridad:** functional / 5. **Historias:** HU-019. **Depende de:** F012, F014.
- **Origen:** secciones 2.3, 3.9 y 3.10.
- **Criterios resumidos:**
  - El bot muestra los municipios y las categorías como botones.
  - Lista solo las fichas publicadas; nunca muestra fichas en borrador, pendientes ni rechazadas.
  - Si no hay resultados, lo informa y ofrece volver.
- **Marcas:** Confirmado.
- **QA:** PASA, con desviaciones menores de cómo se implementó el aislamiento de las pruebas. [Contrato](../../contracts/F022.md) · [Informe](../../qa/F022.md)

#### F023. Detalle de una ficha publicada
- **Categoría / prioridad:** functional / 5. **Historias:** HU-020. **Depende de:** F022, F020, F021.
- **Origen:** secciones 2.3, 3.7 y 3.9.
- **Criterios resumidos:**
  - El detalle muestra fotografías, horarios, contacto y el botón de ubicación, que abre Google Maps.
  - Volver conserva el municipio y la categoría elegidos.
- **Marcas:** Confirmado.
- **QA:** PASA (18 criterios). El criterio de Maps en un teléfono se cerró con evidencia de la usuaria. [Contrato](../../contracts/F023.md) · [Informe](../../qa/F023.md)

#### F024. Filtrar rutas y experiencias por tipo
- **Categoría / prioridad:** functional / 10. **Historias:** HU-021. **Depende de:** F018, F022.
- **Origen:** secciones 3.5 y 3.9.
- **Criterios resumidos:**
  - En un municipio, la opción de rutas y experiencias filtra las fichas publicadas por tipo de experiencia.
  - Si un tipo no tiene fichas, el bot lo informa.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F024.md) · [Informe](../../qa/F024.md)

### M8. Solicitudes de información o interés

**RF-M8.** Desde una ficha publicada, el visitante envía una solicitud con nombre, fecha de interés, número de personas y mensaje. El prestador recibe una alerta en Telegram, responde por el bot y es el único que cambia el estado entre nueva, atendida y cerrada. No es una reserva (Confirmado, secciones 3.8 y 3.14; D-010, D-011; invariante 5).

#### F030. Enviar una solicitud
- **Categoría / prioridad:** functional / 11. **Historias:** HU-024. **Depende de:** F023.
- **Origen:** sección 3.8; D-010, D-039, D-182.
- **Criterios resumidos:**
  - Sin aceptar el aviso, el bot no muestra fichas ni pide datos.
  - El nombre se propone desde Telegram y se puede cambiar (D-010).
  - Una fecha pasada o 0 personas se rechazan y se vuelven a pedir.
  - Al confirmar, la solicitud queda nueva, dirigida al negocio de la ficha, y el bot aclara que no es una reserva confirmada.
  - No hay pagos, cupos ni confirmación automática.
- **Marcas:** Confirmado.
- **QA:** PASA (el criterio 25 pasa tras D-187). [Contrato](../../contracts/F030.md) · [Informe](../../qa/F030.md)

#### F031. Alerta al prestador
- **Categoría / prioridad:** notification / 11. **Historias:** HU-025. **Depende de:** F030.
- **Origen:** sección 3.8.
- **Criterios resumidos:**
  - El prestador del negocio recibe un mensaje con nombre, fecha, número de personas, mensaje y un botón para atender la solicitud.
  - Ningún otro prestador recibe la alerta.
- **Marcas:** Confirmado. Una alerta fallida no se reintenta (D-093, D-201): es un riesgo aceptado.
- **QA:** PASA. [Contrato](../../contracts/F031.md) · [Informe](../../qa/F031.md)

#### F032. Responder y cambiar el estado de una solicitud
- **Categoría / prioridad:** functional / 11. **Historias:** HU-026. **Depende de:** F031.
- **Origen:** sección 3.8; D-010.
- **Criterios resumidos:**
  - El prestador responde en texto libre y el visitante recibe la respuesta en el bot.
  - El estado pasa de nueva a atendida y a cerrada, con confirmación y registro de fecha, hora y responsable.
- **Marcas:** Confirmado. **Inferido:** impedir volver de cerrada a nueva y el filtro por estado.
- **QA:** PASA en la reevaluación (el criterio 24 pasó tras D-193). [Contrato](../../contracts/F032.md) · [Informe](../../qa/F032.md)

#### F033. Privacidad y control de las solicitudes
- **Categoría / prioridad:** security / 11. **Historias:** HU-026. **Depende de:** F032.
- **Origen:** secciones 3.8 y 3.12; D-011.
- **Criterios resumidos:**
  - El backend rechaza que otro prestador o un administrador lean una solicitud ajena (D-011).
  - El backend rechaza que otro prestador, el visitante o un administrador cambien su estado, y el estado no cambia.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F033.md) · [Informe](../../qa/F033.md)

### M9. Rutas viajeras

**RF-M9.** El administrador arma en la Mini App itinerarios con paradas en orden, que son fichas publicadas, y el visitante los consulta en el bot (Confirmado, D-209, D-211, D-218, D-222, D-226, D-237, D-239).

#### F040. Armar una ruta viajera
- **Categoría / prioridad:** functional / 14. **Historias:** HU-032. **Depende de:** F012, F014, F009.
- **Origen:** secciones 2.3, 3.5 y 3.12; D-211, D-218, D-222, D-226, D-237, D-239, D-249.
- **Criterios resumidos:**
  - La ruta tiene un nombre obligatorio de máximo 100 caracteres, una descripción obligatoria (D-239) de máximo 1500, un municipio opcional y de 2 a 10 paradas en orden.
  - Las paradas solo pueden ser fichas publicadas, sin repetir, y el nombre de la ruta es único (D-237).
  - Crear y editar piden confirmación; cancelar no cambia nada; ambas acciones quedan registradas con fecha y responsable.
  - No hay opción para eliminar rutas (D-226).
- **Marcas:** Confirmado. Que la ruta quede visible sin validación es **Inferido** a partir de D-005.
- **QA:** PASA. [Contrato](../../contracts/F040.md) · [Informe](../../qa/F040.md)

#### F041. Solo el administrador gestiona rutas viajeras
- **Categoría / prioridad:** security / 14. **Historias:** HU-032. **Depende de:** F040.
- **Origen:** secciones 3.11 y 3.16; D-222, D-237, D-256.
- **Criterios resumidos:**
  - El backend rechaza crear o editar rutas sin sesión, como visitante o como prestador.
  - Rechaza las rutas fuera de límites (101 caracteres, 1501, 1 parada, 11 paradas) y las paradas que no son fichas publicadas o no existen.
  - Ninguna petición rechazada cambia datos.
- **Marcas:** Confirmado. Queda **Pendiente** el sustituto UTF-16 sin pareja (D-256).
- **QA:** PASA. [Contrato](../../contracts/F041.md) · [Informe](../../qa/F041.md)

#### F042. Consultar una ruta viajera en el bot
- **Categoría / prioridad:** functional / 14. **Historias:** HU-033. **Depende de:** F040, F023.
- **Origen:** secciones 3.5 y 3.9; D-211, D-218, D-222, D-260.
- **Criterios resumidos:**
  - "Rutas viajeras" lista las rutas, o informa si no hay ninguna.
  - Una ruta muestra nombre, descripción, municipio (si lo tiene) y paradas numeradas en orden.
  - Cada parada abre el detalle publicado, con un botón para volver a la ruta; si hay una versión pendiente, se ve la publicada.
  - "Rutas y experiencias" (F024) sigue igual.
- **Marcas:** Confirmado. La presentación (botones y navegación) es **Inferida** y la aprobó D-260.
- **QA:** PASA. [Contrato](../../contracts/F042.md) · [Informe](../../qa/F042.md)

### M10. Recomendaciones

**RF-M10.** El prestador recomienda desde su ficha hasta 10 lugares publicados. La recomendación es parte de la ficha y pasa por la aprobación del administrador (Confirmado, D-210, D-218).

#### F043. Recomendar lugares desde la ficha
- **Categoría / prioridad:** functional / 15. **Historias:** HU-034. **Depende de:** F015.
- **Origen:** secciones 2.3 y 3.3; D-210, D-237, D-262.
- **Criterios resumidos:**
  - El prestador agrega en la Mini App hasta 10 lugares publicados, sin repetir y sin su propia ficha; el número 11 se rechaza.
  - El administrador ve las recomendaciones al revisar la ficha en el bot.
  - Al editar una ficha publicada, la versión publicada conserva las recomendaciones anteriores hasta que se apruebe la nueva.
  - Una ficha sin recomendaciones se acepta.
- **Marcas:** Confirmado. Que el formulario de atractivo no ofrezca recomendaciones es **Inferido**.
- **QA:** PASA (31 de 31 criterios). [Contrato](../../contracts/F043.md) · [Informe](../../qa/F043.md)

#### F044. Ver las recomendaciones en el bot
- **Categoría / prioridad:** functional / 15. **Historias:** HU-035. **Depende de:** F043, F023.
- **Origen:** secciones 3.9 y 3.10; D-210, D-218, D-264.
- **Criterios resumidos:**
  - El detalle publicado muestra un botón por cada lugar recomendado, en el orden del prestador, y cada botón abre el detalle de ese lugar.
  - Solo se muestran las recomendaciones de la versión publicada.
- **Marcas:** Confirmado. La presentación es **Inferida** y la aprobó D-264.
- **QA:** PASA (20 de 20 criterios). [Contrato](../../contracts/F044.md) · [Informe](../../qa/F044.md)

#### F045. Validación de recomendaciones en el backend
- **Categoría / prioridad:** security / 15. **Historias:** HU-034. **Depende de:** F043, F016.
- **Origen:** secciones 3.11 y 3.12; D-210, D-273.
- **Criterios resumidos:**
  - El backend rechaza cambiar las recomendaciones de la ficha de otro negocio.
  - Rechaza más de 10 recomendaciones y los lugares no publicados o inexistentes.
  - Rechaza las peticiones sin rol o sin sesión.
- **Marcas:** Confirmado. Limitaciones conocidas aceptadas en D-273.
- **QA:** PASA (criterios 1 a 21). [Contrato](../../contracts/F045.md) · [Informe](../../qa/F045.md)

### M11. Mapa y "Cerca de mí"

**RF-M11.** La Mini App muestra un mapa de OpenStreetMap con las fichas publicadas que tienen coordenadas. "Cerca de mí" ordena los lugares por distancia usando la ubicación solo en el dispositivo (Confirmado, sección 3.7; D-212, D-213, D-219, D-221, D-223).

#### F047. Mapa de fichas publicadas
- **Categoría / prioridad:** functional / 17. **Historias:** HU-037. **Depende de:** F046, F036.
- **Origen:** secciones 3.7, 3.10 y 3.11; D-212, D-219, D-223, D-238, D-268, D-269.
- **Criterios resumidos:**
  - El mapa muestra un marcador por cada ficha publicada con coordenadas, en las coordenadas publicadas; no muestra fichas sin coordenadas ni fichas no publicadas.
  - El marcador muestra nombre, municipio y enlace a Google Maps, sin abrir el detalle (D-219). Si los íconos se superponen, la ventana lista todas las fichas del grupo (D-269).
  - Las peticiones a OpenStreetMap solo piden imágenes, sin datos de Eje Turismo.
  - Si OpenStreetMap no responde, aparece un mensaje claro y el resto sigue funcionando.
  - No hay filtros ni catálogo con fotos.
- **Marcas:** Confirmado. **Inferido:** el botón de entrada desde el bot y la ausencia de filtros.
- **QA:** PASA en la reevaluación (33 criterios). La primera evaluación falló en el criterio 20c, que se corrigió con D-270. [Contrato](../../contracts/F047.md) · [Informe](../../qa/F047.md)

#### F048. "Cerca de mí"
- **Categoría / prioridad:** privacy / 18. **Historias:** HU-038. **Depende de:** F047, F039.
- **Origen:** secciones 3.7 y 3.15; D-213, D-215, D-221, D-227, D-276.
- **Criterios resumidos:**
  - Se pide permiso antes de leer la ubicación; si se niega, aparece un mensaje claro y el mapa sigue funcionando.
  - Con permiso, la lista muestra todas las fichas publicadas con coordenadas, de la más cercana a la más lejana, sin radio y sin centrar el mapa.
  - Ninguna petición de red, ni la base de datos ni los registros técnicos contienen la ubicación; el bot no la pide.
  - Exige el aviso "2026-11-v4".
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F048.md) · [Informe](../../qa/F048.md)

### M12. Bitácora viajera

**RF-M12.** Cada persona lleva una bitácora privada de lugares de la plataforma que conoció, con fotos privadas (Confirmado, sección 3.15; D-214, D-216, D-227, D-231, D-233; aviso "2026-11-v4", apartados 2, 3, 4, 5 y 12).

#### F049. Marcar, consultar y quitar lugares de la bitácora
- **Categoría / prioridad:** functional / 19. **Historias:** HU-039, HU-040. **Depende de:** F039, F023, F036.
- **Origen:** secciones 3.12 y 3.15; D-214, D-218, D-231, D-237, D-275, D-277.
- **Criterios resumidos:**
  - "Agregar a mi bitácora" en el detalle del bot agrega un lugar publicado, sin pedir confirmación (D-237); un lugar repetido se informa y no se duplica, y un lugar no publicado o inexistente se rechaza.
  - La bitácora solo registra lugares conocidos, no "quiero visitar".
  - En la Mini App, "Mi bitácora" muestra cada lugar con nombre, municipio, fecha del día en que se marcó (America/Bogota, D-231) y número de fotos, de lo más reciente a lo más antiguo.
  - Quitar un lugar pide confirmación y borra su fecha y sus fotos; con la bitácora vacía, se explica cómo agregar lugares.
  - Exige el aviso "2026-11-v4".
- **Marcas:** Confirmado. El nombre del botón lo confirmó D-277. Los datos de la lista, salvo la fecha, son **Inferidos**.
- **QA:** PASA. [Contrato](../../contracts/F049.md) · [Informe](../../qa/F049.md)

#### F050. Fotos privadas en la bitácora
- **Categoría / prioridad:** functional / 20. **Historias:** HU-041. **Depende de:** F049, F020.
- **Origen:** secciones 3.7 y 3.15; D-214, D-216, D-227, D-233, D-278, D-279.
- **Criterios resumidos:**
  - Se admiten hasta 5 fotos por lugar y 5 MB por foto, con una cuota de 300 MB para todas las bitácoras y sin cuota por usuario.
  - Se rechazan los archivos que no son imagen.
  - Quitar una foto pide confirmación y borra el archivo del almacén.
  - La foto no aparece en la ficha, el mapa ni la exploración.
  - Junto al botón de subir hay un recordatorio sobre fotos con otras personas, sin casilla adicional (D-233).
- **Marcas:** Confirmado. Rechazar archivos que no son imagen es **Inferido**. Queda **Pendiente** la prueba manual con Vercel Blob de desarrollo (N1, D-278).
- **QA:** PASA. [Contrato](../../contracts/F050.md) · [Informe](../../qa/F050.md)

#### F051. Privacidad de la bitácora
- **Categoría / prioridad:** security / 20. **Historias:** HU-040, HU-041. **Depende de:** F050.
- **Origen:** secciones 3.11, 3.15 y 3.16; D-214, D-281.
- **Criterios resumidos:**
  - Otra cuenta, un prestador o un administrador no pueden ver, agregar ni quitar lugares ni fotos de la bitácora ajena; el backend lo rechaza y nada cambia.
  - Sin sesión no se obtiene una foto por su dirección.
- **Marcas:** Confirmado. El acceso directo al almacén se comprueba como prueba manual en el despliegue (D-281): **Pendiente**.
- **QA:** PASA. [Contrato](../../contracts/F051.md) · [Informe](../../qa/F051.md)

### M13. Revocación y eliminación de datos

**RF-M13.** La persona revoca su autorización en el inicio del bot o en la pestaña Cuenta de la Mini App, con los efectos fijados por rol. Los datos personales se eliminan una sola vez el 31 de enero de 2027 (Confirmado, sección 3.15; D-018 a D-021, D-029, D-043, D-214, D-220, D-234).

#### F034. "Revocar mi autorización" en el bot
- **Categoría / prioridad:** privacy / 1. **Historias:** HU-030. **Depende de:** F001.
- **Origen:** sección 3.15; D-018, D-019, D-021, D-023, D-036.
- **Criterios resumidos:**
  - La opción aparece en el inicio, junto a la frase de D-023, y pide confirmación explicando qué se borra; cancelar no cambia nada.
  - Al confirmar se borran los datos y la vinculación del chat. Solo queda la prueba de autorización y revocación (fecha, canal y versión, sin número de identidad).
  - Para volver a usar el bot hay que aceptar el aviso de nuevo; no se pide ningún código.
- **Marcas:** Confirmado.
- **QA:** PASA, con 3 observaciones que no incumplen criterios. [Contrato](../../contracts/F034.md) · [Informe](../../qa/F034.md)

#### F035. Revocación del prestador y del administrador
- **Categoría / prioridad:** privacy / 1. **Historias:** HU-030. **Depende de:** F034, F003, F004.
- **Origen:** sección 3.15; D-019, D-020, D-032.
- **Criterios resumidos:**
  - El prestador que revoca pierde su número de identidad, su registro y su rol, y la confirmación se lo advierte.
  - El administrador que revoca pierde el rol.
  - El administrador principal y el único administrador no pueden revocar, y el bot explica el motivo.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F035.md) · [Informe](../../qa/F035.md)

#### F037. Efectos de la revocación sobre solicitudes y fichas
- **Categoría / prioridad:** privacy / 11. **Historias:** HU-030, HU-024. **Depende de:** F035, F031.
- **Origen:** secciones 3.8 y 3.15; D-019, D-029, D-049, D-057.
- **Criterios resumidos:**
  - Si un visitante revoca, sus solicitudes se borran de inmediato y el prestador recibe un aviso.
  - Si un prestador revoca, las solicitudes que recibió se borran y cada visitante recibe el texto aprobado del apartado 2.5 del aviso (D-057).
  - Sus fichas publicadas siguen visibles sin "Solicitar información", y sus fichas no publicadas conservan su estado sin ser visibles.
- **Marcas:** Confirmado. **Inferido** a partir de D-029: el backend rechaza una solicitud directa a esas fichas.
- **QA:** PASA en la reevaluación (los criterios 5 y 28 se corrigieron). [Contrato](../../contracts/F037.md) · [Informe](../../qa/F037.md)

#### F053. Borrar la bitácora al revocar
- **Categoría / prioridad:** privacy / 20. **Historias:** HU-042. **Depende de:** F050, F035, F036.
- **Origen:** sección 3.15; D-020, D-214, D-229, D-232, D-272, D-283.
- **Criterios resumidos:**
  - Los cuatro mensajes de confirmación por rol incluyen la frase aprobada «También se borrará tu bitácora viajera con sus fotos.» (D-272); cancelar no cambia nada.
  - Al confirmar, en el bot o en la pestaña Cuenta, se borran lugares, fechas y fotos, también los archivos del almacén.
  - El administrador principal o el único administrador no pueden revocar, y su bitácora no cambia.
  - "Revocar rol" no borra la bitácora.
- **Marcas:** Confirmado. "Revocar rol no borra la bitácora" era Inferido y lo confirmaron D-237 y D-283.
- **QA:** PASA, con cuatro criterios cuyo texto del contrato es impreciso (criterios 5, 8, 19 y 22, ver "Desvíos"). [Contrato](../../contracts/F053.md) · [Informe](../../qa/F053.md)

#### F038. Eliminación de datos del 31 de enero de 2027
- **Categoría / prioridad:** privacy / 12. **Historias:** HU-030. **Depende de:** F037.
- **Origen:** sección 3.15; D-021, D-043, D-051; RNF-021.
- **Criterios resumidos:**
  - Ese día se borran cuentas, permisos, consentimientos, registros, solicitudes, auditoría y fichas de prestadores con sus fotos.
  - Se conservan municipios, listas cerradas, atractivos y el aviso.
  - Una segunda ejecución no cambia nada.
- **Marcas:** Confirmado. El plazo para los datos recogidos después de esa fecha es **Pendiente** (D-051).
- **QA:** PASA. [Contrato](../../contracts/F038.md) · [Informe](../../qa/F038.md)

#### F054. Eliminación de bitácoras y ajuste de rutas viajeras
- **Categoría / prioridad:** privacy / 20. **Historias:** HU-042. **Depende de:** F053, F038, F040.
- **Origen:** sección 3.15; D-043, D-220, D-222, D-234, D-284.
- **Criterios resumidos:**
  - La eliminación borra todas las bitácoras, sus lugares y sus fotos, incluidos los archivos.
  - Las rutas viajeras se conservan sin las paradas que sean fichas de prestadores, en el mismo orden.
  - Una ruta que queda con menos de 2 paradas sigue visible (D-234).
  - Una segunda ejecución no cambia nada.
- **Marcas:** Confirmado. Queda **Pendiente** la prueba manual con Vercel Blob de desarrollo.
- **QA:** PASA, con un desvío del texto del contrato en el criterio 6 (numeración de paradas en la base; en la API sí se cumple) e inestabilidad del entorno bajo carga. [Contrato](../../contracts/F054.md) · [Informe](../../qa/F054.md)

### M14. Formularios y errores del bot

**RF-M14.** Los formularios conversacionales permiten cancelar, explican las entradas inválidas y muestran errores claros sin datos técnicos (Confirmado, sección 3.12; invariante 8).

#### F028. Cancelación, entradas inválidas y errores
- **Categoría / prioridad:** ui / 1. **Historias:** HU-027. **Depende de:** F002.
- **Origen:** sección 3.12.
- **Criterios resumidos:**
  - Cancelar antes de confirmar no guarda nada y vuelve al menú.
  - Una entrada inválida se explica y se repite solo ese paso.
  - Si se envía texto cuando se espera un botón, el bot da una indicación clara.
  - Un error del backend muestra un mensaje en español, sin detalles técnicos ni datos personales.
- **Marcas:** Confirmado.
- **QA:** PASA. [Contrato](../../contracts/F028.md) · [Informe](../../qa/F028.md)

## 6. Fuera de alcance

| Elemento | Motivo | Fuente |
| --- | --- | --- |
| Motor de reservas: la solicitud no reserva, no bloquea cupos ni confirma | Fuera de alcance del producto | Sección 3.14; invariante 5 (Confirmado) |
| Pagos y administración hotelera | Fuera de alcance del producto | Sección 3.14 (Confirmado) |
| Integraciones obligatorias con otros aplicativos (Google Maps es solo un enlace) | La solución funciona sola | Sección 3.11 (Confirmado) |
| Interfaz web como canal principal | El canal es Telegram | Sección 3.10; guía de agentes (Confirmado) |
| Agenda de eventos: registro y consulta (HU-013, HU-022; se retiraron F019 y F025) | Recorte de la entrega | D-012, D-030 (Confirmado). La sección 3.6 los describe, pero la usuaria los recortó |
| Notificaciones de eventos a visitantes | Fuera de esta entrega | D-014 (Confirmado) |
| Catálogo de fichas con fotos en la Mini App para el visitante (HU-023; se retiró F026) | Recorte; el mapa y la bitácora no lo reemplazan | D-030, D-209, D-219 (Confirmado) |
| Reportes básicos (HU-029) | Recorte; la definición de D-009 queda para otra entrega | D-009, D-030 (Confirmado). La sección 3.12 los menciona |
| Despublicar o eliminar fichas | Fuera de esta entrega | D-014 (Confirmado) |
| Guías como usuarios del sistema | Son datos de la ficha | D-014 (Confirmado) |
| Consultar o corregir datos personales desde el bot o la Mini App | Se atiende por correo y teléfono | D-025; RNF-022 (Confirmado) |
| Eliminar rutas viajeras | Fuera de esta entrega | D-226 (Confirmado) |
| Reintento de notificaciones fallidas (tarea cron/outbox) | No se construye; riesgo aceptado | D-093, D-197, D-201 (Confirmado) |

## 7. Requisitos no funcionales y su verificación

Resumen de `docs/02-requisitos.md`. El texto completo de cada RNF está en ese archivo.

| RNF | Tema | Verificado en | Estado |
| --- | --- | --- | --- |
| RNF-001 | Autorización en el backend (invariante 1) | F007, F008, F009, F041, F045, F051 | Confirmado; PASA |
| RNF-002 | Separación por negocio (invariante 2) | F016, F033, F045 | Confirmado; PASA |
| RNF-003 | Validación y versiones (invariante 3) | F014, F015, F022, F043, F046 | Confirmado; PASA |
| RNF-004 | Rol solo con ID autorizado (invariante 4) | F002, F004, F007 | Confirmado; PASA |
| RNF-005 | Sin reservas ni pagos (invariante 5) | F030, F032, F033 | Confirmado; PASA |
| RNF-006 | Funciona sola (invariante 6) | F047 (mapa sin servicio externo); revisión final | Confirmado; PASA |
| RNF-007 | Aviso antes de recolectar datos (invariante 7) | F001, F036, F039 | Confirmado; PASA |
| RNF-008, RNF-009 | Número de identidad y datos de solicitudes | F027, F033 | Confirmado; PASA |
| RNF-010 | Confirmación de operaciones importantes (invariante 8) | Todas las funcionalidades con confirmación; F028 | Confirmado; PASA |
| RNF-011 | Validación y duplicados | F002, F010, F011, F012, F013, F040 | Confirmado; PASA |
| RNF-012 | Trazabilidad de fechas, estados y responsables | F003, F014, F029, F032, F040 | Confirmado; PASA |
| RNF-013 | Mensajes claros y manejo de errores | F028, F013 | Confirmado; PASA |
| RNF-014 | Firma de datos de inicio de la Mini App | F009 | Inferido en el contexto (sección 3.16); PASA |
| RNF-015 | Credenciales solo en variables de entorno | Revisión final (secretos y `.env`) | Confirmado |
| RNF-016 | Zona horaria America/Bogota | F001, F029, F034, F049 | Confirmado (CLAUDE.md) |
| RNF-017, RNF-018 | Textos en español; Telegram como canal principal | Recorridos de QA | Confirmado |
| RNF-019 | Rendimiento y accesibilidad | Sin cifras en el contexto | **Pendiente** |
| RNF-020 | Trazabilidad de especificaciones | Sección 8 de este documento | Confirmado |
| RNF-021 | Eliminación del 31 de enero de 2027 | F038, F054 | Confirmado; el plazo posterior es Pendiente (D-051) |
| RNF-022 | Sin opción para consultar o corregir datos en las interfaces | Recorridos de QA | Confirmado |
| RNF-023 | Transferencia internacional en el aviso | Apartado 5 del aviso | Confirmado (D-034, D-035) |
| RNF-024 | Límites de fotos | F020, F050, F052 | Confirmado; PASA |
| RNF-025 | Ubicación solo en el dispositivo | F048 | Confirmado; PASA |
| RNF-026 | Bitácora privada | F051 | Confirmado; PASA |
| RNF-027 | Falla del mapa sin afectar el resto | F047 | Confirmado; PASA |
| RNF-028 | Bitácora borrada al revocar | F053 | Confirmado; PASA |

## 8. Trazabilidad

### 8.1. Sección del contexto, historias y funcionalidades

| Sección del contexto | Historias | Funcionalidades |
| --- | --- | --- |
| 2.3 Actores | HU-002 a HU-007, HU-010, HU-019, HU-020, HU-032, HU-034 | F002 a F008, F010, F013, F016, F022, F023, F040, F043 |
| 2.4 Glosario | HU-008, HU-011 | F011, F017 |
| 3.1 Municipios y destinos | HU-007 | F010 |
| 3.2 Atractivos turísticos | HU-009 | F012 |
| 3.3 Establecimientos y validación | HU-010, HU-011, HU-014, HU-015, HU-016, HU-034 | F013, F014, F015, F016, F017, F043 |
| 3.4 Gastronomía | HU-011 | F017 |
| 3.5 Rutas y experiencias | HU-012, HU-021, HU-032, HU-033 | F018, F024, F040, F042 |
| 3.6 Eventos | HU-013, HU-022 (fuera de esta entrega) | Ninguna (D-030) |
| 3.7 Galería y georreferenciación | HU-017, HU-018, HU-020, HU-036, HU-037, HU-038, HU-041 | F020, F021, F023, F046, F047, F048, F050, F052 |
| 3.8 Contacto y solicitudes | HU-024, HU-025, HU-026 | F030, F031, F032, F033, F037 |
| 3.9 Flujo general | HU-007 a HU-009, HU-012, HU-019 a HU-021, HU-033, HU-035 | F010, F011, F012, F018, F022, F023, F024, F042, F044 |
| 3.10 Telegram como interfaz | HU-019, HU-023 (fuera), HU-035, HU-037 | F022, F044, F047 |
| 3.11 Responsabilidades del backend | HU-003, HU-006 (seguridad) | F007, F008, F009, F016, F041, F045, F051 |
| 3.12 Criterios comunes de diseño | HU-027, HU-028, HU-029 (fuera), HU-032, HU-040 | F028, F029, F040, F049 y las confirmaciones de todas |
| 3.13 Restricciones (trazabilidad, SDD) | Todas | Este documento; contratos e informes de QA |
| 3.14 Fuera de alcance | HU-024 | F030 (aclara que no es una reserva) |
| 3.15 Contexto normativo | HU-001, HU-030, HU-031, HU-038 a HU-042 | F001, F027, F034 a F039, F048 a F051, F053, F054 |
| 3.16 Seguridad | HU-003, HU-004, HU-006 | F004, F007, F008, F009, F027, F041, F051 |
| 3.17 Publicación | — | Sin funcionalidad propia; restricciones técnicas del stack |

### 8.2. Historia y funcionalidad

| Historia | Funcionalidades | Historia | Funcionalidades |
| --- | --- | --- | --- |
| HU-001 | F001, F036 | HU-022 | Ninguna (D-030) |
| HU-002 | F002, F027 | HU-023 | Ninguna (D-030) |
| HU-003 | F003, F007 | HU-024 | F030, F037 |
| HU-004 | F004, F008 | HU-025 | F031 |
| HU-005 | F006 | HU-026 | F032, F033 |
| HU-006 | F005, F007, F009 | HU-027 | F028 |
| HU-007 | F010 | HU-028 | F029 |
| HU-008 | F011 | HU-029 | Ninguna (D-030) |
| HU-009 | F012 | HU-030 | F034, F035, F036, F037, F038 |
| HU-010 | F013, F016 | HU-031 | F039 |
| HU-011 | F017 | HU-032 | F040, F041 |
| HU-012 | F018 | HU-033 | F042 |
| HU-013 | Ninguna (D-030) | HU-034 | F043, F045 |
| HU-014 | F014, F008 | HU-035 | F044 |
| HU-015 | F014 | HU-036 | F046 |
| HU-016 | F015 | HU-037 | F047 |
| HU-017 | F020, F052 | HU-038 | F048 |
| HU-018 | F021 | HU-039 | F049 |
| HU-019 | F022 | HU-040 | F049, F051 |
| HU-020 | F023, F027 | HU-041 | F050, F051, F052 |
| HU-021 | F024 | HU-042 | F053, F054 |

### 8.3. Cadena requisito, implementación y aceptación

Para cada funcionalidad, la cadena verificable es: sección del contexto, historia de usuario (`docs/02-requisitos.md`), entrada de `feature_list.json` con sus pasos, contrato de terminado aprobado (`contracts/<id>.md`, con criterios numerados, invariantes y datos de prueba) e informe de QA (`qa/<id>.md`, con veredicto y evidencia). Las 51 funcionalidades de la sección 5 enlazan su contrato y su informe.

## 9. Pendientes y observaciones

| # | Tema | Estado | Fuente |
| --- | --- | --- | --- |
| 1 | Cifras de rendimiento y nivel de accesibilidad (RNF-019) | Pendiente | `docs/02-requisitos.md` |
| 2 | Plazo para los datos recogidos después del 31 de enero de 2027 | Pendiente; no bloquea la entrega | D-051 |
| 3 | "Revocar rol" sobre el administrador principal: el sistema lo impide | Inferido (pregunta 21, sin respuesta tras 3 rondas) | F006 |
| 4 | Límites de caracteres de los campos que no cubre D-042 | Pendiente | `docs/02-requisitos.md` |
| 5 | Comprobaciones de despliegue: aviso "2026-11-v4" en producción (D-244), cuotas configuradas en Vercel (D-282), acceso directo a Vercel Blob (D-281) y pruebas manuales con Blob de desarrollo (F050, F054) | Pendiente hasta el despliegue final | Informes de QA de F039, F050, F051, F052 y F054 |
| 6 | Correcciones previstas antes del despliegue final: posible exceso del límite de mensaje de Telegram con textos largos con emojis (D-266) y cabeceras de seguridad y CSP (D-268) | Pendiente de verificar: este documento no comprueba si se cerraron | Registro de decisiones congeladas |
| 7 | La revisión final transversal (`qa/revision-final.md`, 2026-11-21) cubre las 35 funcionalidades iniciales. En el repositorio no hay una revisión transversal posterior que incluya F039 a F054 | Inferido a partir de los archivos de `qa/` | `qa/revision-final.md` |
| 8 | Nombres de ruta formados solo por caracteres invisibles y sustituto UTF-16 sin pareja | Pendiente | D-255, D-256 |
| 9 | Texto de los contratos de F053 y F054 con desvíos de redacción señalados por QA | Observación; no cambia el veredicto | `qa/F053.md`, `qa/F054.md` |
