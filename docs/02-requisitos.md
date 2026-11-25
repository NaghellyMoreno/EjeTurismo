# Requisitos: Eje Turismo

Fuentes: `docs/00-contexto-producto.md` (versión 1), `docs/01-brief.md`, `docs/05-aviso-privacidad.md` (versión "2026-11-v4") y el registro de decisiones congeladas (D-001 a D-058, D-206 y, para la ampliación del visitante, D-208 a D-229). Las preguntas "P<n>" remiten a la tabla de preguntas del brief; las decisiones "D-0XX", al registro.

Actualización 2026-11-14 (ronda 3): se aplicaron D-002 a D-016 donde faltaban y D-029 a D-032 (efectos de la revocación del prestador, recortes, límite de fotos y "administrador principal"). HU-013, HU-022, HU-023 y HU-029 quedan fuera de esta entrega (D-030).

Actualización 2026-11-14 (tras el informe de preparación): se aplican D-034 a D-045 (aviso aprobado, regiones, ID del administrador antes de aceptar, administrador no prestador, aviso antes de cualquier uso, tipos de establecimiento, catálogos en la Mini App, límites de fotos y caracteres, eliminación del 31 de enero de 2027 y "Revocar rol"). D-045 deja Pendiente el formato del número de identidad. Se agrega F038 (eliminación de datos, RNF-021).

Actualización 2026-11-14 (iteración 2 del informe de preparación): se aplican D-046 (número de identidad como texto, con tipo CC, CE, PPT o PA; HU-002, criterio 4), D-048 (tipo de experiencia gastronómica en el directorio; HU-011), D-049 (texto propuesto del aviso 2.5; HU-030, criterio 8), D-050 (versión del aviso "2026-11-v3"; HU-001) y D-051 (plazo posterior al 31 de enero de 2027). D-047 no exige cambios. HU-007, criterio 4, aclara que los municipios iniciales vienen de la semilla (M-17).

Actualización 2026-11-14 (iteración 3 del informe de preparación): se aplican D-052 (tipo de experiencia gastronómica "Sabores de Caldas"; HU-011), D-054 (el duplicado del registro compara tipo y número de documento; HU-002, criterio 3), D-055 (normalización del número, nombres visibles de las siglas, sigla en minúsculas y máximo técnico de 4096 caracteres; HU-002, criterio 4), D-056 (aviso, apartado 2, con el tipo de documento; HU-001), D-057 (texto del aviso 2.5 aprobado; HU-030, criterio 8) y D-058 (F017 depende de F018; prioridades F018 = 6 y F017 = 7). D-053 no exige cambios en estos documentos.

Actualización 2026-11-25 (ampliación del visitante): se aplican D-208 a D-217. Se agregan HU-031 a HU-042 (aviso "2026-11-v4", rutas viajeras, recomendaciones, coordenadas, mapa, "Cerca de mí" y bitácora viajera) y las funcionalidades F039 a F054, con la prioridad de D-217 (13 a 20, después de las existentes). La fecha de entrega pasa al 1 de diciembre de 2026 (D-208, sustituye a D-026). La cuota de fotos de fichas pasa a 600 MB y la bitácora tiene 300 MB (D-216, sustituye a D-042 en la cuota; RNF-024 actualizado). No se reviven F019, F025 ni F026 (D-209). El reparto de 12 historias entre los 8 temas de D-217 es Inferido (ver "Reparto de la ampliación").

Actualización 2026-11-25 (ampliación del visitante, segunda pasada): se aplican D-218 a D-229. `docs/05-aviso-privacidad.md` pasa a la versión "2026-11-v4" con los textos que entregó y aprobó la usuaria (D-229). Se cierran: textos del aviso (A1, D-229), canal (A2, D-218), marcador del mapa (A3, D-219), reparto y prioridades (A4, D-225), datos de la ruta viajera (A5, D-222), eliminar rutas (A6, D-226), 31 de enero de 2027 (A7, D-220), "Cerca de mí" sin centrar el mapa (A8, D-221), OpenStreetMap en el aviso (A9, D-223), reglas sin cifra (A10, D-227), recorte (A11, D-228) y pestaña Cuenta (A12, D-224). La bitácora guarda los lugares que la persona marca como conocidos (aviso, apartado 2). Quedan Pendiente: qué fecha guarda la bitácora, los textos de confirmación de la revocación por rol, la declaración al subir fotos con otras personas, las rutas que queden con menos de 2 paradas tras el 31 de enero de 2027 (contradicción C7 del brief) y la verificación del reparto del aviso en mensajes del bot.

Marcas: **Confirmado** sale del contexto o de una decisión congelada; **Inferido** requiere aprobación de la usuaria; **Pendiente** falta información. Cuando una historia mezcla estados, cada criterio lleva su marca.

Canal (Confirmado, D-002): el bot lleva privacidad, registro, exploración, solicitudes y aprobaciones; la Mini App lleva los formularios largos de fichas. El catálogo con fotos de la Mini App para el visitante queda fuera de esta entrega (D-030). En la ampliación, el bot lleva consultar rutas viajeras, ver recomendaciones y agregar lugares a la bitácora, y la Mini App los formularios, el mapa, "Cerca de mí" y la bitácora con fotos (Confirmado, D-218).

Textos al usuario: el administrador fijado en la configuración de la publicación se llama "administrador principal" (Confirmado, D-032).

## Historias de usuario

### Privacidad, registro y roles

### HU-001: Aceptar el aviso de privacidad
- **Historia:** Como usuario de Telegram (visitante, prestador o administrador), quiero leer y aceptar el aviso de privacidad y tratamiento de datos al empezar, para saber cómo se tratan mis datos.
- **Fuente:** sección 3.15
- **Criterios de aceptación:**
  1. Dado un usuario que abre el bot por primera vez, cuando inicia la conversación, entonces el bot muestra el aviso de privacidad con un botón para aceptarlo, antes de pedir o guardar cualquier dato personal. (Confirmado)
  2. Dado un usuario que acepta, cuando vuelve a abrir el bot, entonces no se le muestra el aviso de nuevo y queda registrada la fecha y hora de aceptación (America/Bogota). (Confirmado: aceptación, sección 3.15; registro de fecha, sección 3.12)
  3. Dado un usuario que no acepta, cuando intenta continuar, entonces el bot no guarda ningún dato y le explica que debe aceptar el aviso para seguir. (Confirmado, D-008)
  4. El texto del aviso es el de `docs/05-aviso-privacidad.md`, aprobado por la usuaria, en su versión vigente, desde la fecha de publicación en producción; la constancia de aceptación registra esa versión. El apartado 2 menciona "tu tipo y número de documento de identidad" y el apartado 2.5 tiene el texto aprobado. La versión fue "2026-11-v3" en la entrega original (D-050) y desde la ampliación es "2026-11-v4" (D-215, D-229; HU-031). (Confirmado, D-034, D-050, D-056, D-057, D-229)
  5. Dado un usuario que aceptó una versión anterior del aviso, cuando se publica una versión nueva y vuelve a abrir el bot o la Mini App, entonces se le muestra el aviso nuevo y debe aceptarlo de nuevo antes de seguir. (Confirmado, D-025)
  6. Dado un usuario que entra por primera vez por la Mini App, cuando se carga, entonces ve el mismo aviso y la misma declaración que en el bot antes de cualquier otro paso. (Confirmado, D-025)
  7. Las consultas y correcciones de datos personales se atienden solo por correo electrónico y teléfono; el bot y la Mini App no ofrecen opción para consultarlos o corregirlos. (Confirmado, D-025)
- **Estado:** Confirmado

### HU-002: Registro inicial del prestador
- **Historia:** Como prestador turístico, quiero registrarme una sola vez con mi número de identidad, para quedar vinculado a mi ID de Telegram y esperar la autorización del administrador.
- **Fuente:** sección 2.3
- **Criterios de aceptación:**
  1. Dado un usuario que aceptó el aviso de privacidad, cuando elige registrarse como prestador, elige el tipo de documento e ingresa su número de identidad, entonces el bot pide confirmación y, al confirmar, queda un registro pendiente que vincula ese número con su ID de Telegram. (Confirmado)
  2. Dado un registro pendiente, cuando el prestador intenta usar funciones de prestador, entonces el bot le informa que su registro espera autorización y el backend no le permite operar como prestador. (Confirmado)
  3. Dado un tipo y número de documento o un ID de Telegram ya registrado, cuando se intenta un nuevo registro con alguno de ellos, entonces el sistema lo rechaza con un mensaje claro y no crea un duplicado. El duplicado compara el tipo y el número de documento juntos: el mismo número con otro tipo no es duplicado. Para comparar, el número se normaliza sin espacios al inicio ni al final y con las letras en mayúsculas, sin quitar puntos ni espacios internos (por ejemplo, " ab123 " y "AB123" del mismo tipo son duplicados). (Confirmado: regla, sección 3.12; tipo y número, D-054; normalización, D-055)
  4. El número de identidad es un texto y va acompañado de un tipo de documento, que solo puede ser CC, CE, PPT o PA. (Confirmado, D-046) Los nombres que se muestran para cada sigla son cédula de ciudadanía, cédula de extranjería, Permiso por Protección Temporal y pasaporte, y el bot acepta la sigla escrita en minúsculas. (Confirmado, D-055) Dado un tipo de documento distinto de esos cuatro, o un número vacío, cuando se envía, entonces el sistema lo rechaza; en el bot, explica el motivo y vuelve a pedir solo ese dato. (Confirmado: validación, sección 3.12; tipos, D-046) El número admite un máximo técnico de 4096 caracteres (un mensaje de Telegram; no es regla del producto). (Confirmado, D-055) Reglas de caracteres o de longitud por tipo: no hay; D-046 no las fija. (Pendiente solo si la usuaria quiere agregarlas)
  5. Dado un usuario que no aceptó el aviso de privacidad, cuando intenta registrarse, entonces no se le pide el número de identidad. (Confirmado, sección 3.15)
  6. El número de identidad solo lo ven los administradores. (Confirmado, D-011)
- **Estado:** Confirmado (D-046, D-054, D-055)

### HU-003: Autorizar o rechazar el registro de un prestador
- **Historia:** Como administrador, quiero revisar los registros pendientes de prestadores y autorizarlos o rechazarlos, para que solo quien yo autorice tenga rol de prestador.
- **Fuente:** secciones 2.3, 3.16
- **Criterios de aceptación:**
  1. Dado un administrador autorizado, cuando consulta en el bot los registros pendientes, entonces ve cada uno con su ID de Telegram, nombre de Telegram, número de identidad y fecha de registro. (Confirmado; número de identidad visible solo para administradores, D-011)
  2. Dado un registro pendiente, cuando el administrador lo autoriza y confirma, entonces el usuario obtiene el rol de prestador y recibe un mensaje del bot que se lo informa. (Confirmado: autorización; mensaje Inferido)
  3. Dado un registro pendiente, cuando el administrador lo rechaza y confirma, entonces el usuario no obtiene el rol y recibe un mensaje del bot que se lo informa. (Inferido)
  4. Cada autorización o rechazo queda registrada con fecha, administrador responsable y resultado. (Confirmado, sección 3.12)
- **Estado:** Confirmado (criterio 3 y mensaje del criterio 2 Inferido)

### HU-004: Autorizar a otro administrador
- **Historia:** Como administrador, quiero autorizar el ID de Telegram de otra persona como administrador, para compartir la gestión de la plataforma.
- **Fuente:** secciones 2.3, 3.16
- **Criterios de aceptación:**
  1. Dado un administrador autorizado, cuando ingresa un ID de Telegram para darle el rol de administrador y confirma, entonces esa persona, al abrir el bot, accede a las funciones de administrador. (Confirmado)
  2. Dado un ID que ya es administrador, cuando se intenta autorizar de nuevo, entonces el sistema informa que ya está autorizado y no crea un duplicado. (Confirmado, sección 3.12)
  3. El nuevo administrador no se registra con número de identidad: ni el bot ni la Mini App se lo piden. (Confirmado, D-007)
  4. El administrador principal es el que se fija por su ID de Telegram en la configuración de la publicación; al abrir el bot ve el menú de administrador sin registro previo. (Confirmado, D-007, D-032)
- **Estado:** Confirmado

### HU-005: Revocar el rol de un usuario autorizado ("Revocar rol")
- **Historia:** Como administrador, quiero revocar el rol de un administrador o prestador, para mantener al día los usuarios autorizados.
- **Fuente:** sección 2.3 ("gestiona usuarios autorizados"); D-015, D-020
- **Criterios de aceptación:**
  1. La opción del menú de administrador se llama "Revocar rol" y es distinta de "Revocar mi autorización" (HU-030). (Confirmado, D-020)
  2. Dado un usuario autorizado, cuando el administrador elige "Revocar rol" y confirma, entonces la siguiente operación de ese usuario como prestador o administrador es rechazada por el backend. (Confirmado, D-015)
  3. Dado el mensaje de confirmación, cuando el administrador cancela, entonces el usuario conserva el rol. (Confirmado, sección 3.12)
  4. La revocación queda registrada con fecha, responsable y usuario afectado. (Confirmado, sección 3.12)
  5. Un administrador no puede revocarse el rol a sí mismo si es el único administrador. (Confirmado, D-020)
  6. Nadie puede revocar el rol del administrador principal; el mensaje lo nombra "administrador principal". (Regla Inferida a partir de D-007 y D-020, pregunta 21 sin respuesta; nombre Confirmado, D-032)
  7. Dado un prestador, cuando el administrador le aplica "Revocar rol" y confirma, entonces solo pierde el rol y sus fichas publicadas dejan de aceptar solicitudes nuevas. (Confirmado, D-043)
- **Estado:** Confirmado (criterio 6 Inferido)

### HU-006: Ingresar sin repetir el registro
- **Historia:** Como prestador o administrador autorizado, quiero que el bot me reconozca por mi ID de Telegram, para entrar con facilidad sin repetir el registro.
- **Fuente:** sección 2.3
- **Criterios de aceptación:**
  1. Dado un prestador autorizado, cuando abre el bot, entonces ve su menú de prestador sin que se le pida de nuevo el número de identidad. (Confirmado)
  2. Dado un administrador autorizado, cuando abre el bot, entonces ve su menú de administrador. (Confirmado)
  3. Dado un usuario sin rol autorizado, cuando abre el bot, entonces solo ve las opciones de visitante y la opción de registrarse como prestador. (Inferido) Una cuenta con rol de administrador no puede registrarse también como prestador. (Confirmado, D-038)
  4. Dado un usuario que abre la Mini App, cuando se carga, entonces muestra las opciones que correspondan a su rol según el backend. (Inferido, sección 3.16)
- **Estado:** Confirmado (criterio 3 parcialmente Inferido; criterio 4 Inferido)

### Organización del contenido

### HU-007: Gestionar municipios
- **Historia:** Como administrador, quiero crear y editar municipios, para organizar el contenido turístico por territorio.
- **Fuente:** secciones 2.3, 3.1, 3.9
- **Criterios de aceptación:**
  1. Dado un administrador, cuando crea un municipio con su nombre e información general y confirma, entonces el municipio queda disponible para clasificar fichas y para la exploración del visitante. (Confirmado)
  2. Dado un municipio con el mismo nombre ya existente, cuando se intenta crear otro, entonces el sistema lo rechaza sin crear duplicado. (Confirmado, sección 3.12)
  3. Dado un municipio existente, cuando el administrador edita su información y confirma, entonces el cambio se refleja y queda registrado con fecha y responsable. (Confirmado, sección 3.12)
  4. Los municipios iniciales son Manizales, Supía y Filadelfia, del departamento de Caldas (Confirmado, D-027). Vienen cargados por la semilla de referencia en todos los entornos, así que el administrador no los crea; las pruebas de creación usan un municipio distinto (Confirmado: semilla, D-027 y ADR 0011). "Zona" es un dato opcional del municipio, no una entidad (Confirmado, D-013).
- **Estado:** Confirmado

### HU-008: Gestionar categorías y tipos de experiencia
- **Historia:** Como administrador, quiero gestionar las categorías y los tipos de experiencia, para que el contenido se organice y el visitante pueda filtrarlo.
- **Fuente:** secciones 2.3, 2.4, 3.9
- **Criterios de aceptación:**
  1. Dado un administrador, cuando crea una categoría o un tipo de experiencia y confirma, entonces queda disponible al registrar fichas y como filtro del visitante. (Confirmado, D-004)
  2. Las categorías y los tipos de experiencia son listas cerradas: al registrar una ficha solo se elige entre los que creó el administrador, sin escribir uno nuevo. (Confirmado, D-004)
  3. Dado un nombre ya existente, cuando se intenta crear otro igual, entonces el sistema lo rechaza. (Confirmado, sección 3.12)
  4. Dado un administrador, cuando edita una categoría o tipo y confirma, entonces el cambio se refleja en las fichas que la usan. (Inferido)
- **Estado:** Confirmado (criterio 4 Inferido)

### Registro de contenido

Campos obligatorios de toda ficha (Confirmado, D-003): nombre, municipio, categoría, descripción, horarios, contacto y enlace de Maps. Duplicado (Confirmado, D-003): mismo nombre en el mismo municipio. Los formularios largos de fichas están en la Mini App (Confirmado, D-002). Límites de caracteres (Confirmado, D-042): nombre 100, descripción 1500, horarios 300, contacto 200; los demás campos, Pendiente (arquitectura, Pendiente 4).

### HU-009: Registrar un atractivo turístico
- **Historia:** Como administrador, quiero registrar la ficha de un sitio natural, cultural, histórico o patrimonial, para que el visitante lo descubra.
- **Fuente:** secciones 3.2, 3.9
- **Criterios de aceptación:**
  1. Dado un administrador, cuando completa en la Mini App los campos obligatorios (nombre, municipio, categoría, descripción, horarios, contacto y enlace de Maps) y confirma, entonces el atractivo queda registrado. (Confirmado, D-002, D-003)
  2. Dado un formulario con campos obligatorios vacíos o inválidos, cuando se intenta guardar, entonces el sistema indica qué campo falla y no guarda. (Confirmado, sección 3.12)
  3. Dado un atractivo con el mismo nombre en el mismo municipio, cuando se intenta registrar, entonces el sistema lo rechaza como duplicado. (Confirmado, D-003)
  4. El atractivo registrado por el administrador queda publicado al confirmar, sin flujo de validación. (Confirmado, D-005)
- **Estado:** Confirmado

### HU-010: Registrar un establecimiento o alojamiento
- **Historia:** Como prestador autorizado, quiero registrar la ficha de mi establecimiento (hotel, finca cafetera, alojamiento rural u otro servicio), para que, una vez aprobada, la vean los visitantes.
- **Fuente:** secciones 2.3, 3.3
- **Criterios de aceptación:**
  1. Dado un prestador autorizado, cuando guarda en la Mini App una ficha nueva, entonces queda en estado borrador, asociada a su negocio, y no es visible al visitante. (Confirmado; canal, D-002)
  2. Dado una ficha en borrador, cuando el prestador la envía a revisión y confirma, entonces pasa a estado pendiente y deja de ser editable hasta que el administrador decida. (Confirmado: estado pendiente; bloqueo de edición Inferido)
  3. Dado un formulario con alguno de los campos obligatorios de D-003 vacío o inválido, cuando se intenta enviar a revisión, entonces el sistema indica qué falla y no la envía. (Confirmado, sección 3.12, D-003)
  4. Dado una ficha con el mismo nombre en el mismo municipio que otra, cuando se intenta registrar, entonces se rechaza como duplicado. (Confirmado, D-003)
  5. Un prestador puede tener varios negocios y registrar una ficha por cada uno. (Confirmado: varios negocios, D-006; una ficha por negocio, Inferido)
  6. Tipos de establecimiento: lista cerrada administrada por el administrador en la Mini App con hotel, finca cafetera, alojamiento rural, restaurante y café; dato opcional al enviar a revisión. (Confirmado, D-040, D-041)
  7. Dado una ficha que el prestador envía a revisión, cuando confirma el envío, entonces el sistema le pide declarar que tiene la autorización de los guías y contactos cuyos datos incluye, y sin esa declaración no la envía. Aplica también a las fichas de HU-011 y HU-012, que siguen el mismo flujo. (Confirmado, D-024)
- **Estado:** Confirmado (criterios 2 y 5 parcialmente Inferido)

### HU-011: Registrar un restaurante, café o experiencia gastronómica
- **Historia:** Como prestador autorizado, quiero registrar mi restaurante, café o experiencia gastronómica, para aparecer en el directorio gastronómico.
- **Fuente:** secciones 2.4, 3.3, 3.4
- **Criterios de aceptación:**
  1. Dado un prestador, cuando registra una ficha de tipo de establecimiento restaurante o café, entonces sigue el mismo flujo de estados y los mismos campos obligatorios que HU-010 (borrador, pendiente, publicada, rechazada). (Confirmado, D-003, D-004)
  2. Dado una ficha gastronómica publicada, cuando el visitante consulta el directorio gastronómico, entonces la ve. (Confirmado, sección 3.4)
  3. El directorio gastronómico lo forman las fichas publicadas de establecimiento con tipo restaurante o café y las fichas publicadas de experiencia con el tipo de experiencia gastronómica "Sabores de Caldas", que carga la semilla. (Confirmado, sección 3.4; D-040, D-048, D-052)
  4. Dado un prestador, cuando registra una experiencia con el tipo de experiencia "Sabores de Caldas", entonces sigue el mismo flujo de estados y los mismos campos obligatorios que HU-012. (Confirmado: flujo, sección 3.3; campos, D-003; tipo, D-048, D-052)
  5. Dado una ficha de establecimiento sin tipo, o de otro tipo de establecimiento, o una experiencia con un tipo de experiencia no gastronómico, cuando se publica, entonces no aparece en el directorio gastronómico. (Confirmado, D-040, D-048)
- **Estado:** Confirmado (D-048, D-052). La funcionalidad F017 depende de F018 y se construye después (D-058).

### HU-012: Registrar una ruta o experiencia
- **Historia:** Como prestador autorizado, quiero registrar un recorrido, actividad o experiencia con su tipo de experiencia, para que los visitantes la encuentren.
- **Fuente:** secciones 3.5, 3.9
- **Criterios de aceptación:**
  1. Dado un prestador, cuando registra una ruta o experiencia con su tipo de experiencia, elegido de la lista cerrada, entonces sigue el flujo de estados y los campos obligatorios de HU-010. (Confirmado: flujo, sección 3.3; lista cerrada, D-004; campos, D-003)
  2. Los datos de guías se registran como datos de la ficha, no como usuarios. (Confirmado, D-014)
- **Estado:** Confirmado

### HU-013: Registrar un evento (fuera de esta entrega, D-030)
- **Historia:** Como administrador, quiero registrar festividades, actividades culturales, ferias y eventos turísticos con su fecha, para que aparezcan en la agenda.
- **Fuente:** sección 3.6
- **Criterios de aceptación** (para una entrega posterior):
  1. Dado un administrador, cuando registra un evento con municipio, fecha y hora de inicio y fin y los demás campos obligatorios, y confirma, entonces queda en la agenda sin validación. (Confirmado: agenda, sección 3.6; registro por el administrador sin validación, D-005; campos propios del evento Pendiente)
  2. Dado una fecha de fin anterior a la de inicio, cuando se intenta guardar, entonces el sistema la rechaza. (Confirmado, sección 3.12)
  3. Las fechas se registran y muestran en hora de America/Bogota. (Inferido, convención del proyecto)
- **Estado:** Fuera de esta entrega (D-030); sin funcionalidad en `feature_list.json`

### Validación y versiones

### HU-014: Aprobar o rechazar una ficha
- **Historia:** Como administrador, quiero aprobar o rechazar las fichas pendientes de los prestadores, para que solo el contenido validado llegue al visitante.
- **Fuente:** sección 3.3
- **Criterios de aceptación:**
  1. Dado una ficha pendiente, cuando el administrador la aprueba en el bot y confirma, entonces pasa a publicada y aparece en las consultas del visitante. (Confirmado; canal, D-002)
  2. Dado una ficha pendiente, cuando el administrador la rechaza, entonces el sistema le exige escribir un motivo y, al confirmar, la ficha pasa a rechazada. (Confirmado)
  3. Dado un prestador, cuando intenta cambiar el estado de su ficha a publicada o rechazada (incluso enviando la petición directamente al backend), entonces el backend lo rechaza. (Confirmado)
  4. Cada aprobación o rechazo queda registrado con fecha, responsable y motivo. (Confirmado, sección 3.12)
  5. El prestador recibe un mensaje del bot con el resultado. (Inferido)
- **Estado:** Confirmado (criterio 5 Inferido)

### HU-015: Consultar estado y motivo de rechazo
- **Historia:** Como prestador, quiero ver el estado de mis fichas y el motivo de rechazo, para corregirlas.
- **Fuente:** sección 3.3
- **Criterios de aceptación:**
  1. Dado un prestador, cuando consulta sus fichas, entonces ve el estado de cada una (borrador, pendiente, publicada, rechazada). (Confirmado)
  2. Dado una ficha rechazada, cuando el prestador la abre, entonces ve el motivo escrito por el administrador. (Confirmado)
  3. Dado una ficha rechazada que nunca se publicó, cuando el prestador la corrige y la reenvía, entonces vuelve a pendiente. (Inferido)
- **Estado:** Confirmado (criterio 3 Inferido)

### HU-016: Editar una ficha publicada sin ocultarla
- **Historia:** Como prestador, quiero editar una ficha ya publicada sin que desaparezca mientras se revisa, para no perder visibilidad.
- **Fuente:** sección 3.3
- **Criterios de aceptación:**
  1. Dado una ficha publicada, cuando el prestador guarda cambios y los envía a revisión, entonces se crea una versión pendiente y el visitante sigue viendo la versión publicada anterior. (Confirmado)
  2. Dado una versión pendiente, cuando el administrador la aprueba, entonces el visitante pasa a ver la nueva versión. (Confirmado)
  3. Dado una versión pendiente, cuando el administrador la rechaza con motivo, entonces se descarta, se conserva la versión publicada y el prestador ve el motivo. (Confirmado)
  4. El administrador ve, al revisar, qué cambia entre la versión publicada y la pendiente. (Inferido)
  5. Despublicar o eliminar una ficha no está disponible en esta entrega. (Confirmado, D-014)
- **Estado:** Confirmado (criterio 4 Inferido)

### Galería y ubicación

### HU-017: Agregar fotografías a una ficha
- **Historia:** Como prestador o administrador, quiero agregar fotografías a una ficha, para que el visitante vea el lugar.
- **Fuente:** sección 3.7
- **Criterios de aceptación:**
  1. Dado una ficha propia, cuando el usuario sube una fotografía, entonces queda asociada a la ficha y se muestra al visitante solo cuando la versión que la contiene está publicada. (Confirmado: fotografías, sección 3.7; visibilidad según estado, sección 3.3)
  2. Dado un archivo que no es imagen, cuando se sube, entonces se rechaza con un mensaje claro. (Confirmado, sección 3.12)
  3. Dado una ficha que se enviará a aprobación con 10 fotografías, cuando se intenta agregar otra, entonces se rechaza con un mensaje claro. (Confirmado, D-031)
  4. Dado una ficha cuyas fotografías suman 2 GB, cuando se intenta agregar una que supera ese total, entonces se rechaza con un mensaje claro. (Confirmado, D-031; se verifica con la prueba de integración de límites, porque con 10 fotos de 5 MB una ficha llega como máximo a 50 MB)
  5. Los mismos límites aplican a las fichas de atractivos del administrador, que no pasan por aprobación. (Inferido)
  6. Dado una fotografía de más de 5 MB, o una que haría superar la cuota global de 900 MB del almacén de fotos, cuando se sube, entonces se rechaza con un mensaje claro. (Confirmado, D-042) Nota 2026-11-25: D-216 sustituye la cuota de 900 MB por 600 MB para fotos de fichas y 300 MB para la bitácora; el cambio se verifica en F052 (HU-041, criterio 6).
  7. Dado una foto de una ficha propia, cuando el usuario elige quitarla, entonces el sistema pide confirmación y, al confirmar, la foto deja de estar asociada a la ficha. (Confirmado: confirmación, sección 3.12)
- **Estado:** Confirmado (criterio 5 Inferido)

### HU-018: Indicar y abrir la ubicación
- **Historia:** Como prestador o administrador, quiero registrar la ubicación de una ficha con un enlace a Google Maps, para que el visitante sepa cómo llegar.
- **Fuente:** sección 3.7
- **Criterios de aceptación:**
  1. Dado una ficha, cuando se registra un enlace de ubicación de Google Maps válido, entonces queda guardado. El enlace es campo obligatorio. (Confirmado, sección 3.7, D-003)
  2. Dado un enlace que no es de Google Maps, cuando se intenta guardar, entonces se rechaza con un mensaje claro. (Inferido)
  3. Dado una ficha publicada con ubicación, cuando el visitante pulsa el botón de ubicación, entonces se abre el enlace de Google Maps. (Confirmado)
- **Estado:** Confirmado (criterio 2 Inferido)

### Consulta del visitante

### HU-019: Explorar por municipio y categoría en el bot
- **Historia:** Como visitante, quiero explorar la oferta por municipio y categoría con botones en el bot, para encontrar qué hacer sin registrarme.
- **Fuente:** secciones 2.3, 3.9, 3.10
- **Criterios de aceptación:**
  1. Dado un visitante sin registro, cuando elige explorar, entonces el bot muestra los municipios disponibles como botones. (Confirmado)
  2. Dado un municipio elegido, cuando el visitante elige una categoría, entonces el bot lista solo las fichas publicadas de ese municipio y categoría. (Confirmado)
  3. Dado un municipio y categoría sin fichas publicadas, cuando el visitante los elige, entonces el bot lo informa y ofrece volver. (Confirmado, sección 3.12)
  4. Ninguna ficha en borrador, pendiente o rechazada aparece en la lista. (Confirmado, sección 3.3)
- **Estado:** Confirmado

### HU-020: Ver la ficha de detalle en el bot
- **Historia:** Como visitante, quiero ver el detalle de una ficha, para conocer fotos, horarios, contacto y ubicación.
- **Fuente:** secciones 2.3, 3.7, 3.9
- **Criterios de aceptación:**
  1. Dado una ficha publicada, cuando el visitante la abre, entonces el bot muestra sus fotografías, horarios, datos de contacto y un botón de ubicación. (Confirmado)
  2. La ficha no muestra el número de identidad del prestador ni otros datos personales no destinados al público. (Confirmado, sección 3.15, D-011)
- **Estado:** Confirmado

### HU-021: Filtrar por tipo de experiencia
- **Historia:** Como visitante, quiero filtrar rutas y experiencias por tipo de experiencia, para encontrar las que me interesan.
- **Fuente:** secciones 3.5, 3.9
- **Criterios de aceptación:**
  1. Dado un visitante, cuando elige un tipo de experiencia, entonces el bot lista solo las rutas y experiencias publicadas de ese tipo, opcionalmente dentro del municipio elegido. (Confirmado: organización por tipo de experiencia; combinación con municipio Inferido)
- **Estado:** Confirmado

### HU-022: Consultar la agenda de eventos (fuera de esta entrega, D-030)
- **Historia:** Como visitante, quiero ver la agenda de eventos, para planear mi visita.
- **Fuente:** sección 3.6
- **Criterios de aceptación** (para una entrega posterior):
  1. Dado eventos registrados, cuando el visitante abre la agenda, entonces el bot muestra los eventos que no han terminado, ordenados por fecha de inicio, con fecha, hora y municipio. (Confirmado: agenda; regla de "no terminados" y orden Inferido)
  2. Dado un municipio elegido, cuando el visitante filtra la agenda, entonces ve solo los eventos de ese municipio. (Inferido)
- **Estado:** Fuera de esta entrega (D-030); sin funcionalidad en `feature_list.json`

### HU-023: Explorar el catálogo en la Mini App (fuera de esta entrega, D-030)
- **Historia:** Como visitante, quiero abrir desde el bot un catálogo visual con fotos, para comparar opciones con más comodidad.
- **Fuente:** sección 3.10; D-002
- **Criterios de aceptación** (para una entrega posterior):
  1. Dado un visitante en el bot, cuando pulsa el botón del catálogo, entonces se abre la Mini App dentro de Telegram con las fichas publicadas filtrables por municipio y categoría. (Confirmado: catálogo con fotos en la Mini App, D-002; filtros Inferido)
  2. Dado una ficha en la Mini App, cuando el visitante la abre, entonces ve fotografías, horarios, contacto y el enlace de ubicación. (Inferido)
- **Estado:** Fuera de esta entrega (D-030); sin funcionalidad en `feature_list.json`

### Solicitudes

### HU-024: Enviar una solicitud de información o interés
- **Historia:** Como visitante, quiero enviar una solicitud de información o de interés en una reserva desde una ficha, para que el prestador me contacte.
- **Fuente:** sección 3.8
- **Criterios de aceptación:**
  1. Dado una ficha publicada de un prestador, cuando el visitante elige "Solicitar información", entonces el bot le pide nombre, fecha de interés, número de personas y mensaje, en ese formulario conversacional. (Confirmado)
  2. Dado un visitante que no aceptó el aviso de privacidad, cuando envía /start o cualquier mensaje, entonces el bot le muestra el aviso antes de mostrar fichas o recolectar datos; sin aceptarlo no puede explorar ni enviar solicitudes. (Confirmado, sección 3.15, D-039)
  3. Dado una fecha pasada o inválida o un número de personas que no es un entero mayor que cero, cuando se envía, entonces el bot lo rechaza y vuelve a pedir el dato. (Confirmado: validación, sección 3.12; regla concreta Inferido)
  4. Dado el formulario completo, cuando el visitante confirma, entonces la solicitud queda en estado nueva, dirigida al negocio de la ficha, y el visitante recibe confirmación de envío que aclara que no es una reserva confirmada. (Confirmado: estado nueva, secciones 3.8 y 3.14; texto aclaratorio Inferido)
  5. El bot propone como nombre el de la cuenta de Telegram del visitante, y el visitante puede cambiarlo. (Confirmado, D-010)
  6. Las fichas de atractivos registrados por el administrador no ofrecen solicitud, porque no tienen prestador. (Inferido a partir de D-005)
  7. Las fichas publicadas de un prestador que revocó su autorización no ofrecen "Solicitar información". (Confirmado, D-029)
- **Estado:** Confirmado (criterio 3 y 4 parcialmente Inferido; criterio 6 Inferido)

### HU-025: Recibir la alerta de una solicitud
- **Historia:** Como prestador, quiero recibir una alerta en Telegram al llegar una solicitud, para atenderla a tiempo.
- **Fuente:** sección 3.8
- **Criterios de aceptación:**
  1. Dado una solicitud nueva, cuando se registra, entonces el prestador del negocio recibe un mensaje del bot con los datos de la solicitud y un botón para atenderla. (Confirmado: alerta; botón Inferido)
  2. Ningún otro prestador recibe la alerta. (Confirmado, sección 3.12, D-011)
- **Estado:** Confirmado

### HU-026: Responder y gestionar el estado de una solicitud
- **Historia:** Como prestador, quiero responder la solicitud y marcarla como atendida o cerrada, para llevar control de lo que atiendo.
- **Fuente:** sección 3.8
- **Criterios de aceptación:**
  1. Dado una solicitud nueva, cuando el prestador escribe una respuesta en texto libre y confirma, entonces el visitante la recibe por el bot. (Confirmado, D-010)
  2. Dado una solicitud, cuando el prestador la marca atendida y luego cerrada, confirmando cada cambio, entonces el estado cambia en ese orden y queda registrado con fecha y responsable. (Confirmado: estados y que solo el prestador los cambia; registro, sección 3.12)
  3. Dado un visitante o un administrador, cuando intenta cambiar el estado de una solicitud, entonces el backend lo rechaza. (Confirmado)
  4. Dado un administrador u otro prestador, cuando pide los datos de una solicitud, entonces el backend los niega: solo los ve el prestador del negocio. (Confirmado, D-011)
  5. Dado una solicitud cerrada, cuando el prestador intenta volver a nueva, entonces el sistema lo impide. (Inferido)
  6. Dado un prestador, cuando consulta sus solicitudes, entonces las ve filtrables por estado, solo las de su negocio. (Confirmado: separación, sección 3.12; filtro Inferido)
- **Estado:** Confirmado (criterios 5 y 6 parcialmente Inferido)

### Transversales

### HU-027: Cancelar formularios y corregir entradas inválidas
- **Historia:** Como usuario del bot, quiero cancelar un formulario en cualquier paso y recibir mensajes claros ante errores, para no quedar atrapado ni guardar datos a medias.
- **Fuente:** sección 3.12
- **Criterios de aceptación:**
  1. Dado un formulario conversacional en curso, cuando el usuario elige cancelar, entonces el bot confirma la cancelación, no guarda nada del formulario y vuelve al menú. (Confirmado)
  2. Dado una entrada inválida en un paso, cuando se envía, entonces el bot explica el error y repite solo ese paso. (Confirmado)
  3. Dado un error del sistema, cuando ocurre, entonces el bot muestra un mensaje claro sin detalles técnicos ni datos personales. (Confirmado; detalle Inferido)
- **Estado:** Confirmado

### HU-028: Consultar la trazabilidad de una ficha
- **Historia:** Como administrador, quiero ver el historial de estados de una ficha con fechas y responsables, para auditar la publicación.
- **Fuente:** sección 3.12
- **Criterios de aceptación:**
  1. Dado una ficha, cuando el administrador consulta su historial, entonces ve cada cambio de estado con fecha y hora (America/Bogota), responsable y motivo cuando hubo rechazo. (Confirmado: registro; consulta por el administrador Inferido)
- **Estado:** Inferido

### HU-029: Reportes básicos (fuera de esta entrega, D-030)
- **Historia:** Como administrador, quiero consultar reportes básicos de la operación, para apoyar decisiones.
- **Fuente:** sección 3.12; D-009
- **Criterios de aceptación** (para una entrega posterior): los reportes son fichas por estado y municipio, y solicitudes por estado (Confirmado, D-009). Los criterios detallados se escriben cuando la historia vuelva al alcance.
- **Estado:** Fuera de esta entrega (D-030); no se crea su funcionalidad

### HU-030: Revocar mi autorización
- **Historia:** Como usuario de Telegram (visitante, prestador o administrador), quiero revocar la autorización que di para el tratamiento de mis datos desde el inicio del bot o desde la pestaña Cuenta de la Mini App, para retirar mi consentimiento y que se eliminen mis datos.
- **Fuente:** sección 3.15; D-018, D-019, D-020, D-021, D-023, D-029, D-032; lugar en la Mini App, D-206, D-224 (textos actualizados por D-236)
- **Criterios de aceptación:**
  1. Dado un usuario que aceptó el aviso, cuando abre el inicio del bot o la pestaña Cuenta de la Mini App, entonces ve la opción "Revocar mi autorización" y, junto a ella, la frase "El número de identidad se usa solo para verificar tu identidad y atender tu solicitud de registro como prestador". (Confirmado, D-018, D-023; en la Mini App la opción está en la pestaña Cuenta, D-206, y así lo dice el aviso "2026-11-v4", D-224, D-229)
  2. Dado que el usuario elige la opción, cuando el sistema pide confirmación y el usuario cancela, entonces no cambia nada. (Confirmado, sección 3.12)
  3. Dado que el usuario confirma, entonces se borra de inmediato la vinculación de su chat de Telegram y solo se conserva, sin número de identidad, la prueba de que autorizó y revocó (fecha y hora en America/Bogota, canal y versión del aviso). (Confirmado: borrador del aviso, D-008; plazo, D-021)
  4. Dado un usuario que revocó, cuando vuelve a abrir el bot o la Mini App, entonces se le muestra de nuevo el aviso y debe aceptarlo para seguir; no se pide ni se envía ningún código. (Confirmado, D-018)
  5. Dado un visitante que revoca, entonces conserva el uso del bot como visitante tras aceptar de nuevo el aviso, sus solicitudes se borran de inmediato y el prestador de cada una recibe un aviso de que ya no está disponible. (Confirmado, D-019)
  6. Dado un prestador que revoca, entonces se borran su número de identidad y su registro, pierde el rol de prestador y sus fichas publicadas siguen visibles hasta el 31 de enero de 2027, pero dejan de ofrecer "Solicitar información". (Confirmado, D-019, D-021, D-029; despublicar está fuera de alcance, D-014)
  7. Dado un prestador que revoca, entonces sus fichas no publicadas (borrador, pendiente, rechazada) quedan en el estado en que estaban y no son visibles al visitante. (Confirmado, D-029)
  8. Dado un prestador que revoca, entonces las solicitudes que recibieron sus negocios se borran y cada visitante que las envió recibe por el bot el aviso del apartado 2.5 de `docs/05-aviso-privacidad.md`: "Una solicitud que enviaste ya no está disponible porque el prestador que la recibió retiró su autorización." (Confirmado: regla, D-029; redacción encargada al product-manager, D-049; texto aprobado, D-057)
  9. Dado un administrador que revoca, entonces pierde el rol de administrador. Si es el administrador principal o el único administrador, el sistema no le permite revocar y le explica el motivo, nombrándolo "administrador principal" cuando corresponde. (Confirmado, D-020, D-032)
- **Estado:** Confirmado

## Ampliación del visitante (HU-031 a HU-042)

Fuente: D-208 a D-229 y `docs/05-aviso-privacidad.md`, versión "2026-11-v4" (D-229). El contexto (`docs/00-contexto-producto.md`) da el marco: georreferenciación y mapas (sección 3.7), exploración por Telegram (sección 3.9), Mini App para una interfaz visual más amplia (sección 3.10; el contexto ya marca como Inferido "catálogo con fotos y mapa" en la Mini App), datos personales (sección 3.15) y backend (secciones 3.11, 3.16). Las contradicciones C1 a C7 y las preguntas A1 a A17 que se citan abajo están en `docs/01-brief.md`; C1 a C6 y A1 a A12 están resueltas por D-218 a D-229; A13 a A17 y C7, por D-231 a D-235.

### Reparto de la ampliación (Confirmado, D-225)
D-217 da 8 temas en orden para 12 historias. Reparto aprobado (D-225):

| Orden D-217 | Tema | Historias | Prioridad en `feature_list.json` |
| --- | --- | --- | --- |
| 1 | Aviso "2026-11-v4" | HU-031 | 13 |
| 2 | Rutas viajeras | HU-032 (el administrador la arma), HU-033 (el visitante la consulta) | 14 |
| 3 | Recomendaciones | HU-034 (el prestador recomienda), HU-035 (el visitante las ve) | 15 |
| 4 | Coordenadas | HU-036 | 16 |
| 5 | Mapa | HU-037 | 17 |
| 6 | Cerca de mí | HU-038 | 18 |
| 7 | Bitácora de lugares | HU-039 (agregar), HU-040 (consultar y quitar) | 19 |
| 8 | Bitácora de fotos | HU-041 (fotos privadas y cuotas), HU-042 (borrado al revocar y al 31 de enero de 2027) | 20 |

HU-042 va con las fotos porque el borrado cubre lugares y fotos y solo se puede probar completo cuando existen ambos (Confirmado con el reparto, D-225).

Recorte si no alcanza el tiempo hasta el 1 de diciembre de 2026: primero la bitácora (F049 a F054) y después "Cerca de mí" (F048). (Confirmado, D-228)

### Canal de la ampliación (Confirmado, D-218)
- Bot (complementa D-002): consultar rutas viajeras, ver recomendaciones en el detalle de la ficha y agregar lugares a la bitácora. (Confirmado, D-218)
- Mini App: los formularios (rutas viajeras del administrador y recomendaciones y coordenadas en el formulario de ficha), el mapa, "Cerca de mí" y la bitácora con fotos. (Confirmado, D-218)
- El mapa y la bitácora en la Mini App no son el catálogo del visitante recortado por D-030 (F026 no se revive, D-209, D-218): el marcador del mapa no abre el detalle de la ficha (D-219), y ni el mapa ni la bitácora listan o filtran fichas por municipio y categoría. (Confirmado, D-218, D-219; ausencia de filtros, Inferido)

### Privacidad

### HU-031: Aceptar el aviso de privacidad versión "2026-11-v4"
- **Historia:** Como usuario de Telegram (visitante, prestador o administrador), quiero leer y aceptar la nueva versión del aviso, que explica la bitácora, la ubicación y la revocación, para saber cómo se tratan esos datos antes de usarlos.
- **Fuente:** sección 3.15; D-025, D-039, D-215, D-223, D-224, D-229; `docs/05-aviso-privacidad.md`, versión "2026-11-v4"
- **Criterios de aceptación:**
  1. Dado un usuario que aceptó la versión "2026-11-v3", cuando se publica la versión "2026-11-v4" y abre el bot o la Mini App, entonces se le muestra el aviso nuevo y debe aceptarlo antes de cualquier otro paso; la constancia de aceptación registra fecha y hora, canal y versión "2026-11-v4". (Confirmado, D-025, D-215; constancia, HU-001)
  2. Dado un usuario que no ha aceptado la versión "2026-11-v4", cuando intenta usar el bot o la Mini App, incluidos el mapa, "Cerca de mí" y la bitácora, entonces no puede seguir y no se guarda ningún dato nuevo. (Confirmado, D-008, D-039)
  3. Dado un usuario que entra por primera vez por la Mini App, cuando se carga, entonces ve el mismo aviso "2026-11-v4" y la misma declaración que en el bot. (Confirmado, D-025)
  4. El texto mostrado es el de `docs/05-aviso-privacidad.md`, versión "2026-11-v4", sin cambios de redacción: frente a la v3 cambian el encabezado y los apartados 2 (bitácora viajera y "Cerca de mí"), 3 (finalidad de la bitácora), 4 (quién ve la bitácora), 5 (Vercel Blob con las fotos de la bitácora y párrafo de OpenStreetMap), 9 (pestaña Cuenta y borrado de la bitácora al revocar) y 12 (fotos con otras personas); los demás apartados quedan igual. (Confirmado, D-215, D-223, D-224, D-229)
  5. La declaración del apartado 2.1 cita la versión "2026-11-v4". (Confirmado, D-229)
  6. El reparto del aviso en 3 mensajes del bot (D-066, D-072, D-143) se mantiene si cada mensaje queda dentro del límite de 4096 caracteres de Telegram. Estimación del product-manager: el mensaje 2 (apartados 5 a 9) es el que más crece y queda cerca de 3900 caracteres. (Regla, Confirmado, D-066, D-072; estimación, Inferido.) Se verifica en el contrato de F039; si algún mensaje no cabe, la usuaria aprueba el nuevo reparto. (Confirmado, D-235, resuelve A17)
  7. La opción "Revocar mi autorización" que nombra el aviso está en el inicio del bot y en la pestaña Cuenta de la Mini App. (Confirmado, D-206, D-224)
- **Estado:** Confirmado (criterio 6: la verificación se hace en el contrato de F039, D-235)

### Rutas viajeras

### HU-032: Armar una ruta viajera
- **Historia:** Como administrador, quiero armar una ruta viajera con paradas en orden, para proponer al visitante un itinerario por la región.
- **Fuente:** secciones 2.3, 3.5, 3.12; D-211, D-218, D-220, D-222, D-226
- **Criterios de aceptación:**
  1. Dado un administrador, cuando crea en la Mini App una ruta viajera con nombre, descripción, municipio opcional y paradas en orden, y confirma, entonces la ruta queda guardada y visible al visitante sin flujo de validación. (Arma el administrador y paradas en orden, Confirmado, D-211; canal Mini App, Confirmado, D-218; nombre, descripción y municipio no obligatorio, Confirmado, D-222; publicación sin validación, Inferido por analogía con D-005)
  2. Cada parada es una ficha publicada de la plataforma (atractivo, establecimiento o experiencia); no se escriben paradas libres. Dado un identificador de ficha no publicada o inexistente, cuando se envía al backend como parada, entonces se rechaza. (Paradas que son fichas, Inferido con apoyo en D-220, que habla de "paradas que sean fichas de prestadores"; "publicada", Inferido)
  3. Dado una ruta existente, cuando el administrador agrega, quita o cambia el orden de las paradas o edita sus datos y confirma, entonces el visitante ve el cambio. (Orden, Confirmado, D-211; edición, Inferido)
  4. Dado un formulario con un campo obligatorio vacío o inválido, cuando se intenta guardar, entonces el sistema indica qué falla y no guarda; si se cancela antes de confirmar, no se guarda nada. (Confirmado, sección 3.12)
  5. Dado una ruta con el mismo nombre que otra existente, cuando se intenta crear, entonces se rechaza como duplicado. (Regla de duplicados, Confirmado, sección 3.12; criterio "mismo nombre", Inferido)
  6. La misma ficha no aparece dos veces en una ruta. (Inferido, sección 3.12)
  7. La creación y cada edición quedan registradas con fecha y administrador responsable. (Confirmado, sección 3.12)
  8. Dado un prestador, un visitante o una petición sin sesión, cuando intenta crear o editar una ruta, incluso directamente en el backend, entonces se rechaza. (Confirmado, D-211, secciones 3.11 y 3.16)
  9. Dado un nombre de más de 100 caracteres, una descripción de más de 1500, menos de 2 paradas o más de 10, cuando se intenta guardar, entonces el sistema indica el error y no guarda, también si la petición llega directamente al backend. (Confirmado, D-222; backend, sección 3.11) Si se indica municipio, debe ser uno de los municipios registrados. (Inferido, sección 3.12)
  10. No hay opción para eliminar una ruta viajera en esta entrega; el administrador puede editarla. (Confirmado, D-226)
  11. El 31 de enero de 2027 la ruta se conserva y se le quitan las paradas que sean fichas de prestadores; las paradas que son atractivos se conservan. (Confirmado, D-220) Una ruta que queda con menos de 2 paradas se conserva visible con las que le queden; el mínimo de 2 paradas de D-222 se exige solo al guardar. (Confirmado, D-234; cierra C7 y A16)
- **Estado:** Confirmado (criterios 2, 3, 5 y 6 parcialmente Inferido)

### HU-033: Consultar una ruta viajera
- **Historia:** Como visitante, quiero ver las rutas viajeras y sus paradas en orden, para planear mi recorrido.
- **Fuente:** secciones 3.5, 3.9; D-002, D-211, D-218, D-222
- **Criterios de aceptación:**
  1. Dado un visitante que aceptó el aviso, cuando elige "Rutas viajeras" en el menú de exploración del bot, entonces ve la lista de rutas viajeras como botones. (Canal bot, Confirmado, D-218; ubicación del botón y nombre, Inferido)
  2. Dado una ruta elegida, cuando el visitante la abre, entonces ve su nombre, su descripción, su municipio si lo tiene y las paradas numeradas en el orden que fijó el administrador. (Confirmado, D-211, D-222; mostrar el municipio, Inferido)
  3. Dado una parada, cuando el visitante la pulsa, entonces se abre el detalle de la ficha publicada (el mismo de HU-020) con un botón para volver a la ruta. (Inferido)
  4. Dado una parada cuya ficha tiene una versión pendiente, cuando el visitante la abre, entonces ve la versión publicada. (Confirmado, sección 3.3)
  5. Dado que no hay rutas viajeras, cuando el visitante elige la opción, entonces el bot lo informa y ofrece volver. (Confirmado, sección 3.12)
  6. "Rutas viajeras" (itinerarios del administrador) se distingue en el bot de "Rutas y experiencias" (fichas de prestadores, HU-021). (Inferido)
- **Estado:** Confirmado (criterios 1, 2, 3 y 6 parcialmente Inferido)

### Recomendaciones

### HU-034: Recomendar lugares desde mi ficha
- **Historia:** Como prestador, quiero recomendar desde mi ficha otros lugares publicados de la plataforma, para orientar al visitante sobre qué más visitar.
- **Fuente:** secciones 2.3, 3.3; D-210
- **Criterios de aceptación:**
  1. Dado un prestador que edita su ficha en la Mini App, cuando elige lugares publicados de la plataforma como recomendaciones y guarda, entonces quedan como parte de la ficha. (Confirmado, D-210; canal Mini App, Confirmado, D-218)
  2. Dado una ficha con 10 recomendaciones, cuando el prestador intenta agregar otra, entonces se rechaza con un mensaje claro, también si la petición llega directamente al backend. (Confirmado, D-210; backend, sección 3.11)
  3. Dado un lugar que no está publicado o no existe, cuando se intenta guardar como recomendación, entonces el backend lo rechaza. (Confirmado, D-210: "lugares publicados")
  4. Una ficha no se recomienda a sí misma y un mismo lugar no se repite en sus recomendaciones. (Inferido, sección 3.12)
  5. Las recomendaciones viajan con la ficha por el flujo de aprobación: se envían a revisión con ella, el administrador las ve al revisarla en el bot y solo las ve el visitante cuando la versión se aprueba; si la versión se rechaza, se descartan con ella. (Confirmado, D-210, sección 3.3; canal del administrador, D-002)
  6. Dado una ficha publicada, cuando el prestador cambia sus recomendaciones y envía a revisión, entonces el visitante sigue viendo las recomendaciones de la versión publicada hasta que el administrador apruebe la nueva. (Confirmado, sección 3.3, D-210)
  7. Dado un prestador, cuando intenta cambiar las recomendaciones de una ficha de otro negocio, incluso directamente en el backend, entonces se rechaza. (Confirmado, sección 3.12)
  8. Las recomendaciones son opcionales: una ficha sin recomendaciones se envía a revisión como antes. (Inferido; D-003 no las incluye entre los campos obligatorios)
  9. Los atractivos que registra el administrador no tienen recomendaciones. (Inferido; D-210 habla solo del prestador)
  10. El orden de las recomendaciones es el que fija el prestador. (Inferido)
- **Estado:** Confirmado (criterios 4, 8, 9 y 10 Inferido)

### HU-035: Ver las recomendaciones de una ficha
- **Historia:** Como visitante, quiero ver en el detalle de una ficha los lugares que recomienda el prestador, para descubrir más opciones cerca.
- **Fuente:** secciones 3.9, 3.10; D-002, D-210, D-218
- **Criterios de aceptación:**
  1. Dado una ficha publicada con recomendaciones, cuando el visitante abre su detalle en el bot, entonces ve las recomendaciones como botones con el nombre de cada lugar. (Recomendaciones visibles, Confirmado, D-210; canal bot, Confirmado, D-218; presentación, Inferido)
  2. Dado una recomendación, cuando el visitante la pulsa, entonces se abre el detalle de esa ficha publicada. (Inferido)
  3. Dado una ficha sin recomendaciones en su versión publicada, cuando el visitante la abre, entonces no aparece la sección de recomendaciones. (Inferido)
  4. El visitante solo ve las recomendaciones de la versión publicada, nunca las de una versión pendiente o rechazada. (Confirmado, sección 3.3)
- **Estado:** Confirmado (presentación Inferido)

### Ubicación y mapa

### HU-036: Registrar las coordenadas de una ficha
- **Historia:** Como prestador o administrador, quiero registrar las coordenadas de una ficha, para que aparezca en el mapa.
- **Fuente:** sección 3.7; D-212, D-218, D-227
- **Criterios de aceptación:**
  1. Dado el formulario de ficha en la Mini App, cuando el usuario deja vacías las coordenadas, entonces la ficha se guarda y se envía a revisión igual que antes. (Confirmado, D-212: coordenadas opcionales; canal, D-218)
  2. Dado unas coordenadas con latitud y longitud en grados decimales, cuando se guardan, entonces quedan en la ficha. (Confirmado, D-212, D-227)
  3. Dado una latitud fuera de -90 a 90, una longitud fuera de -180 a 180 o un valor no numérico, cuando se intenta guardar, entonces el sistema indica el error y no guarda. (Validación, Confirmado, sección 3.12; rangos válidos, Confirmado, D-227) Dado solo una de las dos, se rechaza igual. (Regla de "las dos o ninguna", Inferido) Las coordenadas no se limitan al territorio de los municipios. (Confirmado, D-227, que aprueba la opción recomendada de la pregunta A10)
  4. Dado una ficha de prestador, cuando agrega, cambia o quita coordenadas y la envía a revisión, entonces el cambio pasa por la aprobación del administrador, que lo ve al revisar, y el visitante sigue viendo las coordenadas publicadas hasta que se apruebe. (Confirmado, D-212, sección 3.3)
  5. Dado un atractivo del administrador, cuando registra o cambia sus coordenadas y confirma, entonces quedan publicadas sin validación. (Confirmado, D-227, con D-005; cierra la contradicción C6)
  6. El enlace de Google Maps sigue siendo obligatorio; las coordenadas no lo reemplazan. (Confirmado, D-003, sección 3.7)
- **Estado:** Confirmado (regla de "las dos o ninguna" del criterio 3, Inferido)

### HU-037: Explorar el mapa
- **Historia:** Como visitante, quiero ver en un mapa los lugares publicados, para ubicarlos y planear cómo moverme.
- **Fuente:** secciones 3.7, 3.10; D-212, D-218, D-219, D-223; aviso "2026-11-v4", apartado 5
- **Criterios de aceptación:**
  1. Dado un visitante que aceptó el aviso, cuando abre el mapa en la Mini App (desde un botón del bot o desde la Mini App), entonces ve un mapa de OpenStreetMap con Leaflet. (OpenStreetMap y Leaflet, Confirmado, D-212; Mini App, Confirmado, D-218; puntos de entrada, Inferido)
  2. El mapa muestra un marcador por cada ficha publicada con coordenadas (atractivos, establecimientos y experiencias). (Confirmado, D-212; todos los tipos, Inferido)
  3. Las fichas sin coordenadas no salen en el mapa. (Confirmado, D-212) Las fichas en borrador, pendiente o rechazada tampoco. (Confirmado, sección 3.3)
  4. Dado una ficha publicada con un cambio de coordenadas pendiente, cuando el visitante abre el mapa, entonces el marcador está en las coordenadas publicadas. (Confirmado, sección 3.3)
  5. Dado un marcador, cuando el visitante lo pulsa, entonces ve el nombre de la ficha, su municipio y el enlace de ubicación de Google Maps, sin opción para abrir el detalle de la ficha. (Confirmado, D-219)
  6. Dado que el servicio de mapas de OpenStreetMap no responde, cuando el visitante abre el mapa, entonces la Mini App muestra un mensaje claro y el resto del bot y de la Mini App sigue funcionando. (Confirmado, secciones 3.11 y 3.12; comportamiento, Inferido)
  7. El mapa no tiene filtros por municipio ni categoría en esta entrega. (Inferido, para no rehacer el catálogo de D-030)
  8. Las imágenes del mapa las descarga el teléfono desde los servidores de OpenStreetMap; la Mini App no les envía la ubicación del visitante ni datos de Eje Turismo. (Confirmado, aviso "2026-11-v4", apartado 5, D-229) Si el architect, al revisar las condiciones de uso de OpenStreetMap (D-223), propone otro origen de las imágenes, el aviso deja de ser exacto y requiere una versión nueva aprobada por la usuaria. (Inferido; riesgo registrado en el brief)
- **Estado:** Confirmado (criterios 1, 6 y 7 parcialmente Inferido)

### HU-038: Ver lugares cerca de mí
- **Historia:** Como visitante, quiero ver los lugares publicados más cercanos a donde estoy, sin que mi ubicación salga de mi celular, para decidir qué visitar.
- **Fuente:** secciones 3.7, 3.15; D-213, D-215, D-218, D-221, D-227; aviso "2026-11-v4", apartado 2
- **Criterios de aceptación:**
  1. Dado un visitante en el mapa, cuando pulsa "Cerca de mí", entonces el sistema le pide permiso para usar la ubicación de su teléfono antes de leerla. (Confirmado, D-213; aviso, apartado 2)
  2. Dado que el visitante niega o retira el permiso, o el dispositivo no da la ubicación, cuando sigue en el mapa, entonces ve un mensaje claro y el mapa sigue funcionando sin su ubicación. (Confirmado, aviso "2026-11-v4", apartado 2: "Puedes negar o retirar el permiso cuando quieras y el mapa sigue funcionando"; mensaje claro, sección 3.12)
  3. Dado que el visitante da el permiso, entonces ve una lista de las fichas publicadas con coordenadas ordenadas de la más cercana a la más lejana, con la distancia calculada en el dispositivo, sin radio máximo; el mapa no se centra en la posición del visitante. (Confirmado, D-213, D-221, D-227) La lista incluye todas las fichas publicadas con coordenadas. (Inferido: consecuencia de no tener radio, D-227)
  4. La ubicación del visitante no se envía al backend, a OpenStreetMap ni a ningún otro servicio, no se guarda en la base de datos ni en registros técnicos y no se comparte con otros usuarios. (Confirmado, D-213; aviso, apartados 2 y 5)
  5. El bot no pide compartir la ubicación de Telegram para esta función: "Cerca de mí" está en la Mini App. (Confirmado, D-218, D-213)
  6. Usar "Cerca de mí" exige haber aceptado el aviso "2026-11-v4", que trae el texto de ubicación. (Confirmado, D-215, D-039)
- **Estado:** Confirmado (criterio 3 parcialmente Inferido)

### Bitácora viajera

Reglas (Confirmado, D-214): solo lugares de la plataforma, fotos privadas, 5 fotos por lugar, 5 MB por foto; se borra al revocar la autorización. Cuota de 300 MB para la bitácora (Confirmado, D-216). Canal: agregar lugares en el bot y la bitácora con fotos en la Mini App (Confirmado, D-218). Lo que guarda la bitácora, según el aviso "2026-11-v4", apartado 2: los lugares de Eje Turismo que la persona marca como conocidos, la fecha y las fotos que sube; solo ella los ve y puede borrar cualquier lugar o foto cuando quiera (Confirmado, D-229).

### HU-039: Marcar un lugar como conocido en mi bitácora
- **Historia:** Como visitante, quiero marcar en mi bitácora viajera los lugares de la plataforma que ya conocí, para llevar mi propio registro de viaje.
- **Fuente:** sección 3.15; D-214, D-215, D-218, D-227, D-229; aviso "2026-11-v4", apartados 2 y 3
- **Criterios de aceptación:**
  1. Dado un usuario que aceptó el aviso "2026-11-v4" y abre en el bot el detalle de una ficha publicada, cuando pulsa el botón para marcarla como conocida en su bitácora, entonces el lugar queda en su bitácora como conocido, con su fecha, y el bot se lo confirma. (Regla y lugares "que marcas como conocidos", Confirmado, D-214, D-229; canal bot, Confirmado, D-218; nombre del botón, Inferido: hoy "Agregar a mi bitácora", que el contrato de F049 propone a la usuaria)
  2. La bitácora guarda una fecha por cada lugar marcado. (Confirmado, aviso, apartado 2: "la fecha") Es la fecha del día en que la persona marca el lugar, puesta por el sistema en America/Bogota; la persona no la escribe. (Confirmado, D-231, resuelve A13)
  3. La bitácora es un registro de lugares conocidos, no una lista de lugares por visitar: no existe la opción de guardar un lugar como "quiero visitar". (Confirmado, aviso, apartados 2 y 3: "que marcas como conocidos", "los lugares que conociste")
  4. Solo se agregan lugares de la plataforma: no hay campo para escribir un lugar libre, y dado un identificador de ficha no publicada o inexistente enviado al backend, entonces se rechaza. (Confirmado, D-214; "publicada", Inferido)
  5. Dado un lugar que ya está en la bitácora, cuando se intenta agregar de nuevo, entonces el sistema informa que ya está y no crea un duplicado. (Confirmado, sección 3.12)
  6. Dado un usuario que no ha aceptado el aviso "2026-11-v4", cuando intenta agregar un lugar, entonces se le muestra el aviso y no se guarda nada. (Confirmado, D-039, D-215)
  7. Cualquier cuenta que aceptó el aviso puede tener bitácora, también un prestador o un administrador. (Inferido)
  8. La bitácora no tiene número máximo de lugares. (Confirmado, D-227)
- **Estado:** Confirmado (criterios 1, 4 y 7 parcialmente Inferido)

### HU-040: Consultar y quitar lugares de mi bitácora
- **Historia:** Como visitante, quiero ver mi bitácora y quitar lugares, para mantenerla al día.
- **Fuente:** secciones 3.12, 3.15; D-214, D-218, D-229; aviso "2026-11-v4", apartados 2 y 4
- **Criterios de aceptación:**
  1. Dado un usuario con lugares en su bitácora, cuando abre "Mi bitácora" en la Mini App, entonces ve cada lugar con su nombre, su municipio, la fecha guardada y el número de fotos. (Bitácora en la Mini App, Confirmado, D-218; fecha guardada, Confirmado, aviso, apartado 2; datos de la lista, Inferido)
  2. Dado una bitácora vacía, cuando la abre, entonces ve un mensaje claro que explica cómo agregar lugares. (Confirmado, sección 3.12; texto, Inferido)
  3. Dado un lugar de la bitácora, cuando el usuario elige borrarlo, entonces el sistema pide confirmación; si cancela no cambia nada, y si confirma se borran el lugar, su fecha y sus fotos, incluidos los archivos del almacén de fotos. (Borrar cualquier lugar cuando quiera, Confirmado, aviso, apartado 2; confirmación, Confirmado, sección 3.12; borrado de las fotos con el lugar, Inferido)
  4. La bitácora solo la ve su dueño: otro visitante, un prestador o un administrador no la ven ni la cambian desde el bot o la Mini App, ni con peticiones directas al backend. (Confirmado, D-214 y aviso, apartados 2 y 4; backend, sección 3.11)
  5. Dado un lugar de la bitácora cuya ficha tiene una versión pendiente, cuando el usuario lo abre, entonces ve la versión publicada. (Confirmado, sección 3.3)
- **Estado:** Confirmado (criterios 1 y 3 parcialmente Inferido)

### HU-041: Guardar fotos privadas en mi bitácora
- **Historia:** Como visitante, quiero subir mis propias fotos a cada lugar de mi bitácora, sin que nadie más las vea, para recordar mi viaje.
- **Fuente:** secciones 3.7, 3.15; D-214, D-216, D-218, D-227, D-229; aviso "2026-11-v4", apartados 2, 4, 5 y 12
- **Criterios de aceptación:**
  1. Dado un lugar de la bitácora, cuando el usuario sube una foto en la Mini App, entonces queda asociada a ese lugar y solo él la ve. (Confirmado, D-214; canal, Confirmado, D-218)
  2. Dado un lugar con 5 fotos, cuando el usuario intenta subir otra, entonces se rechaza con un mensaje claro. (Confirmado, D-214)
  3. Dado una foto de más de 5 MB, cuando se sube, entonces se rechaza con un mensaje claro. (Confirmado, D-214)
  4. Dado un archivo que no es imagen, cuando se sube, entonces se rechaza con un mensaje claro. (Inferido, igual que HU-017, criterio 2)
  5. Dado que las fotos de todas las bitácoras suman 300 MB, cuando se sube una que superaría ese total, entonces se rechaza con un mensaje claro. (Confirmado, D-216) No hay cuota por usuario. (Confirmado, D-227)
  6. La cuota de fotos de fichas es de 600 MB y la de la bitácora de 300 MB, independientes: las fotos de la bitácora no cuentan para la cuota de fichas ni al revés. (Confirmado, D-216, que sustituye la cuota de 900 MB de D-042)
  7. Dado una foto propia, cuando el usuario elige borrarla, entonces el sistema pide confirmación y, al confirmar, se borra, también del almacén de fotos. (Confirmado, sección 3.12; aviso, apartado 2: "Puedes borrar cualquier lugar o foto cuando quieras")
  8. Las fotos de la bitácora nunca aparecen en fichas, mapa ni exploración, y ni otro usuario, ni un prestador, ni un administrador pueden abrirlas desde el bot o la Mini App, ni con su dirección o con peticiones directas al backend. (Confirmado, D-214 y aviso, apartado 4; dirección y backend, sección 3.11)
  9. Las fotos de la bitácora se guardan en Vercel Blob, como las de las fichas. (Confirmado, aviso, apartado 5, D-229)
  10. Quien sube a su bitácora fotos en las que aparecen otras personas declara que tiene su autorización. (Confirmado, aviso, apartado 12, D-229) Basta la declaración del apartado 2.1 del aviso, ya aceptada ("Si entrego datos de otra persona, declaro que tengo su autorización"); la Mini App muestra un recordatorio visible junto al botón de subir, sin casilla adicional. (Confirmado, D-233, resuelve A15)
- **Estado:** Confirmado (criterio 4 Inferido)

### HU-042: Borrar mi bitácora al revocar la autorización
- **Historia:** Como usuario, quiero que mi bitácora y mis fotos se borren cuando revoco mi autorización, para que no quede ningún dato mío.
- **Fuente:** sección 3.15; D-018, D-019, D-020, D-043, D-206, D-214, D-215, D-220, D-224, D-229; aviso "2026-11-v4", apartado 9 y punto 2.2
- **Criterios de aceptación:**
  1. Dado un usuario con lugares y fotos en su bitácora, cuando usa "Revocar mi autorización" en el inicio del bot o en la pestaña Cuenta de la Mini App y confirma, entonces se borran de inmediato todos sus lugares, sus fechas y sus fotos, incluidos los archivos del almacén de fotos. (Confirmado, D-214; "de inmediato" y lugar de la opción, aviso, apartado 9, D-224, D-229)
  2. El mensaje de confirmación de la revocación menciona el borrado de la bitácora con sus fotos. (Confirmado, D-229: el punto 2.2 del aviso empieza "¿Quieres revocar tu autorización? Se borrarán de inmediato tus solicitudes, tu bitácora viajera con sus fotos y la vinculación de tu chat.") El bot y la Mini App usan hoy cuatro mensajes de confirmación por rol (`selfRevoke.confirm`, `confirmProvider`, `confirmAdmin` y `confirmProviderAdmin` en `src/bot/texts/es.ts`), con otra redacción y sin la bitácora. A cada uno se le agrega la frase del punto 2.2 del aviso sobre la bitácora con sus fotos, y la usuaria aprueba el texto en el contrato de F053. (Confirmado, D-232, resuelve A14)
  3. Dado que el usuario cancela en la confirmación, entonces no se borra nada de su bitácora. (Confirmado, sección 3.12)
  4. Dado un usuario que revocó y vuelve a aceptar el aviso, cuando abre su bitácora, entonces está vacía. (Confirmado, consecuencia de D-214)
  5. Dado el administrador principal o el único administrador, cuando intenta revocar, entonces el sistema lo impide (D-020) y su bitácora no cambia. (Confirmado, D-020)
  6. "Revocar rol" aplicado por un administrador no borra la bitácora de la persona afectada: no es una revocación de la autorización. (Inferido, D-043 y D-214)
  7. El 31 de enero de 2027 la eliminación de datos borra también las bitácoras, sus lugares y sus fotos, incluidos los archivos del almacén. (Confirmado, D-220, que complementa D-043; cierra la contradicción C1)
- **Estado:** Confirmado (criterio 2: texto final por rol aprobado en el contrato de F053, D-232; criterio 6 Inferido)

## Requisitos no funcionales
| ID | Requisito | Cómo se verifica | Fuente |
| --- | --- | --- | --- |
| RNF-001 | Cada operación verifica en el backend el usuario, su rol, el negocio al que pertenece y los permisos; nunca se confía solo en el bot ni en la Mini App (invariante 1) | Peticiones directas al backend sin rol o con otro rol son rechazadas (F007, F008) | Secciones 3.11, 3.16 |
| RNF-002 | La información de cada negocio está separada; un prestador solo ve y edita lo suyo, incluidas sus solicitudes (invariante 2) | Prestador A intenta leer o editar fichas y solicitudes del prestador B y es rechazado (F016, F033) | Secciones 3.11, 3.12 |
| RNF-003 | Solo el administrador aprueba o rechaza; el visitante solo ve fichas publicadas; al editar una ficha publicada la versión anterior sigue visible hasta aprobar la nueva (invariante 3) | F014, F015 y verificación de que ninguna consulta del visitante devuelve borradores, pendientes ni rechazadas | Sección 3.3 |
| RNF-004 | El rol de administrador o prestador existe solo si el administrador autorizó el ID de Telegram (invariante 4); la única excepción es el administrador principal, fijado en la configuración de la publicación | Un ID no autorizado no accede a funciones de rol, aunque haya completado el registro (F002, F007); el administrador principal accede sin autorización previa (F004) | Secciones 2.3, 3.16; D-007, D-032 |
| RNF-005 | Sin motor de reservas, pagos ni administración hotelera; las solicitudes se remiten al prestador, único que cambia su estado (invariante 5) | No existe ninguna opción de pago, cupo o confirmación automática; F032 y F033 | Secciones 3.8, 3.14 |
| RNF-006 | La solución funciona sola; ninguna integración con otros aplicativos es requisito (invariante 6). El enlace a Google Maps es un enlace, no una integración obligatoria | Demostración completa con solo los componentes del proyecto | Sección 3.11 |
| RNF-007 | Los datos personales se tratan conforme a la Ley 1581 de 2012, con aviso de privacidad aceptado antes de recolectarlos; sin aceptación no se guarda ningún dato (invariante 7) | F001, F036; intentar registrar o enviar solicitud sin aceptar el aviso no recolecta datos | Sección 3.15; D-008 |
| RNF-008 | El número de identidad del prestador nunca se muestra al visitante ni a otros prestadores, ni aparece en registros técnicos (logs) ni en mensajes de error | F027; revisión de los registros técnicos durante QA | Sección 3.15; D-011; guía de agentes (architect) |
| RNF-009 | El número de identidad solo lo ven administradores; los datos de una solicitud solo los ve el prestador del negocio | Pruebas de acceso con otros roles (F027, F033) | Secciones 3.12, 3.16; D-011 |
| RNF-010 | Las operaciones importantes (enviar a revisión, aprobar, rechazar, autorizar, revocar, editar, enviar solicitud, cambiar estado) piden confirmación antes de ejecutarse (invariante 8) | Cada funcionalidad incluye el paso de confirmación; cancelar en la confirmación no ejecuta nada | Sección 3.12 |
| RNF-011 | Validación de datos y prevención de registros duplicados o inconsistentes; duplicado de ficha = mismo nombre en el mismo municipio | Pruebas de duplicado y de datos inválidos en F002, F010, F011, F012, F013 | Sección 3.12; D-003 |
| RNF-012 | Trazabilidad: fechas, estados y responsables de cada cambio relevante | F029 y registros de F003, F014, F032 | Sección 3.12 |
| RNF-013 | Mensajes claros, manejo de errores, cancelaciones y situaciones excepcionales en bot y Mini App | F028 (bot) y F013, últimos dos pasos (Mini App, pantalla M12) | Sección 3.12 |
| RNF-014 | En la Mini App, el backend valida la firma de los datos de inicio de Telegram en cada petición y rechaza las que no la tienen o la tienen alterada | F009 | Sección 3.16 (Inferido) |
| RNF-015 | Credenciales (token del bot, claves de base de datos y de almacenamiento de fotos) solo en variables de entorno; nunca en el repositorio | Revisión del repositorio: no hay credenciales; existe la plantilla de variables sin valores | CLAUDE.md, sección Seguridad; sección 3.17 |
| RNF-016 | Fechas y horas se registran y muestran en la zona horaria America/Bogota | Las fechas de aceptación, revocación y cambios de estado se muestran en hora de Colombia | CLAUDE.md, Convenciones (Inferido en la guía de agentes) |
| RNF-017 | Textos visibles para el usuario en español; el administrador fijado en la configuración se nombra "administrador principal" | Recorrido de QA por bot y Mini App | Sección 1, regla 1; D-032 |
| RNF-018 | Telegram es el canal principal; no hay interfaz web como canal principal | La Mini App solo se abre desde Telegram | Sección 3.10; guía de agentes |
| RNF-019 | Rendimiento y accesibilidad: el contexto no fija cifras de tiempo de respuesta ni nivel de accesibilidad | No verificable hasta definir cifras | Pendiente (no hay sección que lo defina) |
| RNF-020 | Trazabilidad de especificaciones: cada funcionalidad remite a historias y cada historia a una sección del contexto | Tabla de trazabilidad de este documento | Sección 3.13 |
| RNF-021 | Los datos personales se conservan hasta el 31 de enero de 2027 y ese día se eliminan, una sola vez: cuentas, permisos, consentimientos (incluida la prueba de autorización y revocación), registros, solicitudes, auditoría y fichas de prestadores con sus fotos, y también las bitácoras con sus fotos (D-220); se conservan municipios, listas cerradas, atractivos, el aviso y las rutas viajeras, a las que se quitan las paradas que sean fichas de prestadores (D-220). El plazo para los datos recogidos después de esa fecha se decide antes del 31 de enero de 2027 y, si el sistema sigue en uso, se publica una versión nueva del aviso con el plazo nuevo; no bloquea la entrega del 26 de noviembre de 2026 | F038 y F054; procedimiento descrito en la ADR 0007 | Sección 3.15; D-021, D-043, D-051, D-220 |
| RNF-022 | Las consultas y correcciones de datos personales se atienden solo por correo electrónico y teléfono; el bot y la Mini App no ofrecen esa opción | Recorrido de QA por los menús del bot y de la Mini App: no existe opción para consultar o corregir datos personales | Sección 3.15; D-025 |
| RNF-023 | El aviso de privacidad menciona la transferencia internacional de datos: base de datos, funciones y fotos en São Paulo (Brasil); la CDN de Vercel puede guardar copias en caché en otros países | Revisión del apartado 5 de `docs/05-aviso-privacidad.md` | Sección 3.15; D-022, D-034, D-035 (resuelto) |
| RNF-024 | Las fotografías de fichas respetan estos límites: 10 por ficha enviada a aprobación, 2 GB en total por ficha, 5 MB por foto y cuota de 600 MB para fotos de fichas (D-216 sustituye la cuota global de 900 MB de D-042). Las fotos de la bitácora: 5 por lugar, 5 MB por foto y cuota de 300 MB, independiente de la de fichas | F020 (límites de ficha), F052 (cuotas de D-216), F050 (bitácora); el tope de 2 GB por ficha se verifica con la prueba de integración de límites | Sección 3.7; D-031, D-042, D-214, D-216 |
| RNF-025 | La ubicación del visitante en "Cerca de mí" se usa solo en el dispositivo: no se envía al backend ni a OpenStreetMap, no se guarda en la base de datos ni en registros técnicos, y se pide permiso antes de leerla | F048: inspección de las peticiones de red de la Mini App y de la base de datos y los registros durante la prueba | Sección 3.15; D-213, D-221; aviso "2026-11-v4", apartados 2 y 5 |
| RNF-026 | La bitácora viajera y sus fotos son privadas: solo las ve y cambia su dueño; el backend lo verifica en cada operación y las fotos no son accesibles sin la sesión del dueño | F051 | Secciones 3.11, 3.15, 3.16; D-214 |
| RNF-027 | El mapa depende de un servicio externo (OpenStreetMap): si no responde, el resto de la solución funciona y el visitante ve un mensaje claro | F047 | Secciones 3.11, 3.12; D-212 |
| RNF-028 | Al revocar la autorización se borra la bitácora con sus fotos, también en el almacén de fotos | F053 | Sección 3.15; D-214 |

## Trazabilidad
| Historia | Funcionalidades |
| --- | --- |
| HU-001 | F001, F036 |
| HU-002 | F002, F027 |
| HU-003 | F003, F007 |
| HU-004 | F004, F008 |
| HU-005 | F006 |
| HU-006 | F005, F007, F009 |
| HU-007 | F010 |
| HU-008 | F011 |
| HU-009 | F012 |
| HU-010 | F013, F016 |
| HU-011 | F017 |
| HU-012 | F018 |
| HU-013 | Ninguna (fuera de esta entrega, D-030; se retiró F019) |
| HU-014 | F014, F008 |
| HU-015 | F014 |
| HU-016 | F015 |
| HU-017 | F020, F052 (cuota de D-216) |
| HU-018 | F021 |
| HU-019 | F022 |
| HU-020 | F023, F027 |
| HU-021 | F024 |
| HU-022 | Ninguna (fuera de esta entrega, D-030; se retiró F025) |
| HU-023 | Ninguna (fuera de esta entrega, D-030; se retiró F026) |
| HU-024 | F030, F037 |
| HU-025 | F031 |
| HU-026 | F032, F033 |
| HU-027 | F028 |
| HU-028 | F029 |
| HU-029 | Ninguna (fuera de esta entrega, D-030) |
| HU-030 | F034, F035, F036, F037, F038 |
| HU-031 | F039 |
| HU-032 | F040, F041 |
| HU-033 | F042 |
| HU-034 | F043, F045 |
| HU-035 | F044 |
| HU-036 | F046 |
| HU-037 | F047 |
| HU-038 | F048 |
| HU-039 | F049 |
| HU-040 | F049, F051 |
| HU-041 | F050, F051, F052 |
| HU-042 | F053, F054 |

## Pendientes
- Reglas de caracteres o de longitud por tipo de documento (HU-002, criterio 4): D-046 no las fija; no se aplican. Pendiente solo si la usuaria quiere agregarlas.
- Plazo para los datos recogidos después del 31 de enero de 2027 (RNF-021): se decide antes de esa fecha (D-051). No bloquea la entrega.
- "Revocar rol" sobre el administrador principal (HU-005, criterio 6): Inferido, pregunta 21 sin respuesta tras la ronda 3.
- Límites de caracteres de los campos que no cubre D-042 (arquitectura, Pendiente 4).
- Cifras de rendimiento y nivel de accesibilidad (RNF-019).
- Ampliación del visitante: las preguntas A13 a A17 del brief quedaron resueltas por D-231 a D-235 (fecha de la bitácora, D-231; mensajes de revocación por rol, D-232; declaración de fotos con otras personas, D-233; rutas con menos de 2 paradas, D-234, que cierra C7; reparto del aviso en el bot, D-235). Siguen dependiendo de un contrato: el texto final de los mensajes por rol (F053, D-232) y la verificación del reparto del aviso (F039, D-235).

Resueltos en la segunda pasada de la ampliación y retirados de esta lista: textos del aviso "2026-11-v4" (D-229), campos, límites y número de paradas de una ruta viajera (D-222), eliminar rutas (D-226, fuera de esta entrega), conservación de rutas y bitácoras el 31 de enero de 2027 (D-220), contenido del marcador del mapa (D-219), "Cerca de mí" sin centrar el mapa y sin radio (D-221, D-227), máximo de lugares de la bitácora y cuota por usuario (D-227: no hay), y coordenadas sin límite de territorio (D-227).

Resueltos tras el informe de preparación y retirados de esta lista: texto del aviso (D-034), región de los servidores (D-034, D-035), viabilidad y límites de fotos y límites de caracteres de la ficha (D-042), lista de tipos de establecimiento y quién la administra (D-040, D-041), efectos de "Revocar rol" sobre un prestador y procedimiento de eliminación del 31 de enero de 2027 (D-043; ADR 0007, F038).

Resueltos en la iteración 2 del informe de preparación y retirados de esta lista: formato del número de identidad (D-046, cierra D-045), experiencias gastronómicas en el directorio (D-048; queda Pendiente solo el nombre del tipo), redacción del aviso 2.5 por el product-manager (D-049; queda Pendiente su aprobación), versión del aviso (D-050), contradicción entre D-038 y D-044 (D-047: vale D-038) y municipios iniciales frente a la semilla en F010 (M-17).

Resueltos en la iteración 3 del informe de preparación y retirados de esta lista: nombre del tipo de experiencia gastronómica, "Sabores de Caldas" (D-052, D-053), duplicado del registro por tipo y número de documento (D-054), valores Inferidos de normalización, nombres de las siglas, sigla en minúsculas y máximo técnico de 4096 caracteres (D-055), tipo de documento en el apartado 2 del aviso (D-056) y texto del aviso 2.5 (D-057).
