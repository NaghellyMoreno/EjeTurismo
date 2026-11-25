# Brief: Eje Turismo

Fuente: `docs/00-contexto-producto.md` (versión 1, estado Borrador). Reglas del proyecto: `docs/guia-agentes.md` (sección product-manager). Registro de decisiones congeladas: D-001 a D-058 (rondas 1 a 3 de la fase 1 y rondas 1 a 3 de la fase 3) y D-208 a D-229 (ampliación del visitante, 2026-11-25).

Marcas: **Confirmado** sale del contexto o de una decisión congelada; **Inferido** es una deducción que la usuaria debe aprobar; **Pendiente** falta información.

Actualización 2026-11-14 (ronda 3): se aplican D-029 a D-032 (efectos de la revocación del prestador, recortes de D-012, límite de fotos y nombre "administrador principal"), se registra D-033 como Pendiente y se anotan las tareas del architect (D-022 y D-031). Se revisó también la aplicación de D-002 a D-016 en requisitos y funcionalidades.

Actualización 2026-11-14 (tras el informe de preparación): se aplican D-034 a D-045 y se agrega F038 (eliminación de datos del 31 de enero de 2027). Quedan Pendiente el formato del número de identidad (D-045), el texto del aviso al visitante del apartado 2.5 y las experiencias gastronómicas en el directorio; se registra la contradicción entre D-038 y D-044.

Actualización 2026-11-14 (iteración 2 del informe de preparación): se aplican D-046 a D-051. D-046 cierra el formato del número de identidad (texto con tipo CC, CE, PPT o PA). D-047 confirma D-038 y cierra la contradicción con D-044. D-048 incluye en el directorio gastronómico un tipo de experiencia gastronómica; su nombre queda Pendiente. Por D-049, el product-manager redactó el aviso 2.5, que espera la aprobación de la usuaria. D-050 fija la versión del aviso en "2026-11-v3". D-051 deja para antes del 31 de enero de 2027 el plazo de los datos posteriores. F010 ya no crea Manizales, que viene de la semilla (M-17).

Actualización 2026-11-14 (iteración 3 del informe de preparación): se aplican D-052 a D-058. D-052 nombra "Sabores de Caldas" el tipo de experiencia gastronómica y D-053 lo carga en la semilla. D-054 hace que el duplicado del registro compare tipo y número de documento. D-055 aprueba la normalización del número, los nombres visibles de las siglas, la sigla en minúsculas y el máximo técnico de 4096 caracteres. D-056 agrega el tipo de documento al apartado 2 del aviso y D-057 aprueba el texto del apartado 2.5. D-058 hace que F017 dependa de F018 e intercambia sus prioridades (F018 = 6, F017 = 7). Se cierran las preguntas 25 a 28; la 29 sigue Pendiente (D-051).

Actualización 2026-11-25 (ampliación del visitante): se aplican D-208 a D-217. La entrega pasa al 1 de diciembre de 2026 (D-208, sustituye a D-026). Entran recomendaciones, rutas viajeras, mapa interactivo y bitácora viajera, sin revivir F019, F025 ni F026 (D-209). Se agregan HU-031 a HU-042 y F039 a F054 con la prioridad de D-217. La cuota de fotos se divide en 600 MB para fichas y 300 MB para la bitácora (D-216). Los textos del aviso "2026-11-v4" (D-215) no están en el repositorio: Pendiente. Las contradicciones detectadas están en "Contradicciones de la ampliación" y las preguntas nuevas en "Preguntas de la ampliación".

Actualización 2026-11-25 (segunda pasada de la ampliación): se aplican D-218 a D-229. Quedan resueltas las contradicciones C1 a C6 y las preguntas A1 a A12: canal de cada parte (D-218), marcador del mapa sin detalle de la ficha (D-219), rutas y bitácoras el 31 de enero de 2027 (D-220), "Cerca de mí" como lista sin centrar el mapa (D-221), datos de la ruta viajera (D-222), OpenStreetMap en el aviso (D-223), revocación en la pestaña Cuenta (D-224), reparto y prioridades (D-225), eliminar rutas fuera de esta entrega (D-226), reglas de coordenadas, radio y bitácora (D-227), orden de recorte (D-228) y textos del aviso "2026-11-v4" (D-229). Surgen la contradicción C7 y las preguntas A13 a A17.

Actualización 2026-11-25 (tercera pasada): D-231 a D-235 resuelven A13 a A17 y cierran C7 (D-234). D-236 actualiza los textos de HU-030 y F036 para que "Revocar mi autorización" figure en la pestaña Cuenta de la Mini App (D-206, D-224), sin cambiar `passes`; así se cierra el seguimiento de C3.

## Problema
La información turística de Manizales y los municipios del Eje Cafetero está dispersa en redes sociales, páginas y contactos individuales; el visitante necesita información organizada y confiable sobre lugares, actividades, servicios, ubicación y formas de contacto (sección 2.2). Eje Turismo la reúne y la ofrece por un bot de Telegram, con una Telegram Mini App como interfaz visual complementaria (secciones 2.1 y 3.10).

## Actores
| Actor | Canal | Qué necesita del sistema | Fuente |
| --- | --- | --- | --- |
| Administrador de la plataforma | Bot de Telegram (aprobaciones, autorizaciones) y Mini App (formularios largos de fichas) (Confirmado, D-002) | Gestionar municipios, categorías, contenidos y usuarios autorizados; registrar atractivos sin validación; aprobar o rechazar lo que registra el prestador; autorizar IDs de Telegram y revocar roles. El administrador fijado en la configuración se llama "administrador principal" en los textos al usuario | Secciones 2.3, 3.3, 3.16; D-005, D-007, D-015, D-020, D-032 |
| Prestador u operador turístico | Bot de Telegram (registro, solicitudes) y Mini App (formularios largos de fichas) (Confirmado, D-002) | Registrarse una vez con su número de identidad, registrar y actualizar la información de sus negocios (puede tener varios) sujeta a validación, y atender solicitudes | Secciones 2.3, 3.3, 3.8; D-006 |
| Visitante o turista | Bot de Telegram (exploración, solicitudes) (Confirmado, D-002). El catálogo con fotos de la Mini App queda fuera de esta entrega (D-030, D-209); en la Mini App ve el aviso y su cuenta con la opción de revocar (D-025, D-018, D-206) y, con la ampliación, el mapa, "Cerca de mí" y su bitácora con fotos; en el bot consulta rutas viajeras, ve recomendaciones y agrega lugares a su bitácora (Confirmado, D-218) | Explorar por municipio, categoría y tipo de experiencia; ver fotografías, ubicación, horarios y contacto; enviar solicitudes de información o interés; consultar rutas viajeras y recomendaciones; ver el mapa y los lugares cercanos; llevar una bitácora privada con fotos. No necesita registro | Secciones 2.3, 3.7, 3.8, 3.9; D-209 a D-214 |

## Objetivos
El contexto no da cifras ni métricas; ningún objetivo lleva cifra.

| Objetivo | Cómo se comprueba | Estado |
| --- | --- | --- |
| El visitante encuentra oferta turística organizada por municipio, categoría y tipo de experiencia desde Telegram (sección 3.9) | En la demostración, un visitante sin registro llega desde el bot a una ficha publicada con fotos, horarios, contacto y enlace de ubicación | Confirmado (sin cifra) |
| Solo se muestra al visitante contenido validado por el administrador (sección 3.3) | Una ficha en borrador, pendiente o rechazada no aparece en ninguna consulta del visitante | Confirmado |
| El prestador mantiene la información de su negocio sin acceder a la de otros (secciones 3.11, 3.12) | Las pruebas de acceso cruzado entre prestadores son rechazadas por el backend | Confirmado |
| El prestador recibe y atiende solicitudes de información o interés (sección 3.8) | Una solicitud genera alerta en Telegram y recorre los estados nueva, atendida y cerrada | Confirmado |
| Los datos personales se tratan conforme a la Ley 1581 de 2012 (sección 3.15) | El aviso de privacidad se acepta antes de recolectar datos; el número de identidad no es visible al visitante; la persona puede revocar su autorización desde el bot y la Mini App (D-018) | Confirmado (texto del aviso aprobado, D-034, versión "2026-11-v3", D-050; tipo de documento en el apartado 2, D-056; texto del apartado 2.5, D-057; versión "2026-11-v4" con bitácora, ubicación y revocación, D-229) |
| Trazabilidad entre especificación, implementación y aceptación (sección 3.13) | Cada funcionalidad de `feature_list.json` remite a historias y cada historia a una sección del contexto | Confirmado |
| Entrega el 1 de diciembre de 2026 (D-208, sustituye a D-026) | Las funcionalidades de `feature_list.json` tienen `passes: true` en esa fecha | Confirmado (fecha); ver "Fecha de entrega y capacidad" |
| Métricas de uso o de éxito (visitas, tiempos, cantidad de fichas) | No definidas | Pendiente |

## Alcance
- Aviso de privacidad y tratamiento de datos aceptado al inicio del uso, en el bot y en la Mini App, antes de cualquier uso, incluida la exploración de fichas, con nueva aceptación al cambiar de versión; si no se acepta no se guarda ningún dato, salvo el ID de Telegram de un administrador ya autorizado, que el aviso menciona (sección 3.15; D-008, D-025, D-034, D-037, D-039).
- Eliminación de datos el 31 de enero de 2027, una sola vez, con el alcance de D-043 (sección 3.15; D-021, D-043; F038). D-220 lo complementa: las rutas viajeras se conservan sin las paradas que sean fichas de prestadores y las bitácoras se borran (F054). Una ruta que queda con menos de 2 paradas se conserva visible con las que le queden; el mínimo de 2 paradas se exige solo al guardar (D-234, cierra C7 y A16). El plazo para los datos recogidos después de esa fecha se decide antes del 31 de enero de 2027; si el sistema sigue en uso, se publica una versión nueva del aviso (D-051).
- Revocación de la autorización por la propia persona ("Revocar mi autorización") en el inicio del bot y en la pestaña Cuenta de la Mini App, con los efectos de D-019 a D-021 y D-029, más el borrado inmediato de la bitácora con sus fotos (sección 3.15; D-018, D-023, D-206, D-214, D-224, D-229).
- Registro inicial del prestador con número de identidad vinculado a su ID de Telegram, a la espera de autorización (sección 2.3). El número es un texto con tipo de documento CC, CE, PPT o PA (D-046); el duplicado compara tipo y número (D-054), con la normalización de D-055. El administrador no se registra con número de identidad (D-007).
- Autorización por el administrador del ID de Telegram de administradores y prestadores, y revocación con la opción "Revocar rol"; el administrador principal se fija por su ID de Telegram en la configuración de la publicación. "Revocar rol" a un prestador solo le quita el rol y sus fichas publicadas dejan de aceptar solicitudes nuevas. Una cuenta con rol de administrador no puede registrarse también como prestador (secciones 2.3, 3.16; D-007, D-015, D-020, D-032, D-038, D-043).
- Ingreso posterior del usuario autorizado sin repetir el registro (sección 2.3).
- Gestión de municipios, categorías, tipos de experiencia y tipos de establecimiento por el administrador en la Mini App; las tres últimas son listas cerradas (secciones 2.3, 3.1, 3.9; D-004, D-040, D-041). Municipios iniciales: Manizales, Supía y Filadelfia, departamento de Caldas; zona es dato opcional (D-013, D-027).
- Fichas de atractivos turísticos, registradas por el administrador y publicadas sin validación (sección 3.2; D-005).
- Fichas de establecimientos y alojamientos (sección 3.3). Un prestador puede tener varios negocios (D-006). Tipos de establecimiento: hotel, finca cafetera, alojamiento rural, restaurante y café; dato opcional al enviar a revisión (D-040).
- Directorio gastronómico: establecimientos de tipo restaurante o café y experiencias del tipo de experiencia gastronómica "Sabores de Caldas", que carga la semilla (sección 3.4; D-004, D-040, D-048, D-052, D-053).
- Rutas, recorridos, actividades y experiencias; los guías son datos de la ficha, no usuarios (sección 3.5; D-014).
- Campos obligatorios de toda ficha: nombre, municipio, categoría, descripción, horarios, contacto y enlace de Maps; duplicado = mismo nombre en el mismo municipio (D-003). Límites de caracteres: nombre 100, descripción 1500, horarios 300, contacto 200 (D-042).
- Validación del contenido del prestador: borrador, pendiente, publicada, rechazada, con motivo de rechazo y versión pendiente sobre versión publicada; al enviar a revisión el prestador declara tener la autorización de guías y contactos (sección 3.3; D-024).
- Fotografías y ubicación mediante enlace a Google Maps (sección 3.7). Límite de fotos: 10 por ficha enviada a aprobación y 2 GB en total por ficha (D-031); 5 MB por foto (D-042); cuota de 600 MB para fotos de fichas y 300 MB para la bitácora, que sustituye la cuota global de 900 MB (D-216).
- Ampliación del visitante (D-208 a D-229; HU-031 a HU-042; reparto en F039 a F054 y prioridades 13 a 20, D-225):
  - Canal: en el bot, consultar rutas viajeras, ver recomendaciones y agregar lugares a la bitácora; en la Mini App, los formularios, el mapa, "Cerca de mí" y la bitácora con fotos (D-218, complementa D-002 sin revivir F026).
  - Aviso de privacidad versión "2026-11-v4" con los textos de bitácora, ubicación, OpenStreetMap y revocación en la pestaña Cuenta, con nueva aceptación (D-215, D-025, D-223, D-224). Textos aprobados (D-229) en `docs/05-aviso-privacidad.md`.
  - Rutas viajeras: itinerario con paradas en orden que arma el administrador; nombre de máximo 100 caracteres, descripción de máximo 1500, municipio no obligatorio y de 2 a 10 paradas; el visitante lo consulta en el bot (D-211, D-222).
  - Recomendaciones: el prestador recomienda desde su ficha hasta 10 lugares publicados; son parte de la ficha y pasan por la aprobación del administrador (D-210).
  - Coordenadas opcionales en la ficha, en grados decimales con rangos válidos y sin limitar al territorio; las del prestador pasan por la aprobación y las de los atractivos se publican sin validación (D-212, D-227, D-005).
  - Mapa con OpenStreetMap y Leaflet, donde no salen las fichas sin coordenadas; el marcador muestra nombre, municipio y enlace a Google Maps, sin abrir el detalle (D-212, D-219).
  - "Cerca de mí": con permiso, la ubicación se usa solo en el dispositivo, sin enviarla ni guardarla; muestra una lista ordenada por distancia, sin radio y sin centrar el mapa en el visitante (D-213, D-221, D-227).
  - Bitácora viajera: solo lugares de la plataforma, fotos privadas, 5 fotos por lugar, 5 MB por foto, cuota de 300 MB sin cuota por usuario y sin máximo de lugares; se borra al revocar la autorización y el 31 de enero de 2027 (D-214, D-216, D-220, D-227).
  - Recorte si no alcanza el tiempo: primero la bitácora (F049 a F054) y después "Cerca de mí" (F048) (D-228).
- Consulta del visitante por el bot de Telegram (secciones 3.9, 3.10; D-002, D-016).
- Solicitudes de información o interés: formulario con nombre (tomado de Telegram y editable), fecha de interés, número de personas y mensaje; alerta al prestador; estados nueva, atendida, cerrada; respuesta en texto libre al visitante por el bot (sección 3.8; D-010). Los datos de una solicitud solo los ve el prestador del negocio; el número de identidad solo lo ven administradores (D-011).
- Controles transversales: autorización en el backend, separación por negocio, prevención de duplicados, trazabilidad de fechas, estados y responsables, confirmaciones, manejo de errores y cancelaciones (secciones 3.11, 3.12, 3.16).

## Fuera de alcance
Todo lo que el contexto declara fuera de alcance (sección 3.14):
- Motor de reservas: una solicitud de interés en una reserva no reserva, no bloquea cupos ni confirma nada por sí misma; solo se remite al prestador (secciones 3.8, 3.14).
- Pagos.
- Administración hotelera.
- Integraciones obligatorias con otros aplicativos: la solución funciona sola (sección 3.11).
- Interfaz web como canal principal (guía de agentes, product-manager).

Fuera de esta entrega por decisión de la usuaria:
- Despublicar o eliminar fichas, notificaciones de eventos a visitantes y guías como usuarios del sistema (D-014).
- Opción en el bot o la Mini App para consultar o corregir datos personales; se atiende solo por correo y teléfono (D-025).
- Recortes de D-012 aplicados por D-030:
  - Catálogo de la Mini App para el visitante (HU-023; se retira F026).
  - Agenda de eventos: registro de eventos por el administrador y consulta de la agenda por el visitante (HU-013 y HU-022; se retiran F019 y F025).
  - Reportes básicos (HU-029; no se crea su funcionalidad). La definición de D-009 queda registrada para una entrega posterior.
  - La ampliación del visitante no revive F026, F019 ni F025 (D-209, D-218): el mapa y la bitácora no son un catálogo de fichas en la Mini App ni una agenda de eventos; el marcador no abre el detalle de la ficha (D-219).
- Eliminar rutas viajeras (D-226); el administrador puede editarlas.

## Supuestos y riesgos
| Supuesto o riesgo | Impacto | Mitigación | Estado |
| --- | --- | --- | --- |
| El bot lleva privacidad, registro, exploración, solicitudes y aprobaciones; la Mini App lleva los formularios largos de fichas (sección 3.10) | Define el canal de cada funcionalidad | — | Confirmado (D-002; catálogo del visitante recortado por D-030) |
| El contenido que registra el administrador (atractivos) se publica sin validación (sección 3.3) | Define F012 | — | Confirmado (D-005) |
| Restaurantes y cafés son tipos de establecimiento y siguen el mismo flujo de validación (sección 2.4) | Define campos y filtros | — | Confirmado (D-004, D-040) |
| Las experiencias gastronómicas que nombra la sección 3.4 entran al directorio gastronómico | F017 | La semilla agrega un tipo de experiencia gastronómica marcado como gastronómico; D-040 queda como la lista de tipos de establecimiento del directorio | Confirmado (D-048; nombre "Sabores de Caldas", D-052) |
| Un prestador puede tener varios negocios; "negocio" es la unidad de separación (sección 2.4) | Afecta la separación de datos y las solicitudes | Cómo se asocia cada ficha a uno de sus negocios lo concreta el architect sin contradecir D-006 | Confirmado (D-006); asociación ficha-negocio Pendiente |
| Una ficha rechazada que nunca se publicó puede corregirse y reenviarse a revisión (sección 3.3) | Define transiciones de estado | Aprobación de la usuaria al revisar requisitos | Inferido |
| Campos obligatorios comunes: nombre, municipio, categoría, descripción, horarios, contacto y enlace de Maps; duplicado = mismo nombre en el mismo municipio | Hace verificables los criterios de ficha completa | — | Confirmado (D-003) |
| Límite de fotos: 10 por ficha enviada a aprobación, 2 GB en total por ficha, 5 MB por foto y cuota global de 900 MB | F020 bloquea F023, y F023 bloquea las solicitudes (F030 a F033, F037) | Con 10 fotos de 5 MB una ficha llega como máximo a 50 MB; el tope de 2 GB se verifica con la prueba de integración de límites | Confirmado (D-031, D-042); la cuota global de 900 MB la sustituyen 600 MB para fichas y 300 MB para la bitácora (D-216, F052) |
| Si el mismo límite de fotos aplica a los atractivos del administrador, que no pasan por aprobación | Define un paso de F020 | Se aplica el mismo límite hasta que la usuaria diga otra cosa | Inferido |
| Formato válido del número de identidad (HU-002, criterio 4) | F002 y su cadena de dependencias | Texto con tipo de documento CC, CE, PPT o PA; sin reglas de caracteres ni de longitud por tipo; duplicado por tipo y número; número normalizado sin espacios en los extremos y con letras en mayúsculas; nombres visibles de las siglas; sigla aceptada en minúsculas; máximo técnico de 4096 caracteres | Confirmado (D-046, cierra D-045; D-054, D-055) |
| Texto del aviso de privacidad (`docs/05-aviso-privacidad.md`) | F001, F034, F036, F037 | Aprobado (D-034), versión "2026-11-v3" (D-050); el apartado 2 menciona el tipo y número de documento (D-056) y el texto del apartado 2.5 está aprobado (D-057) | Confirmado |
| "Revocar rol" a un prestador solo le quita el rol y sus fichas publicadas dejan de aceptar solicitudes nuevas | F006 | F006 todavía describe este punto como Pendiente; el orquestador decide si se actualiza | Confirmado (D-043) |
| Una cuenta con rol de administrador no puede registrarse también como prestador | F002, F005 | Se aplica D-038, confirmada por D-047 | Confirmado (D-038, D-047) |
| "Revocar rol" sobre el administrador principal: el sistema lo impide (pregunta 21, sin respuesta en la ronda 3) | Un paso de F006 | Se mantiene como Inferido | Inferido |
| Convertir las solicitudes en un motor de reservas | Contradice la sección 3.14 | Las solicitudes solo se remiten al prestador; sin cupos ni confirmación automática | Confirmado (riesgo) |
| Confiar en el bot o en la Mini App para el control de rol | Rompe las secciones 3.11 y 3.16 | Funcionalidades de seguridad verificadas contra el backend; validación de los datos de inicio de la Mini App (sección 3.16, Inferido) | Confirmado (riesgo) |
| Alcance mayor que la capacidad hasta el 26 de noviembre de 2026 (sección 3.13; D-026) | Puede impedir terminar a tiempo | Recortes de D-030 aplicados; ver "Fecha de entrega y capacidad" | Superado: las 35 funcionalidades tienen `passes: true`; la fecha pasó al 1 de diciembre (D-208) |
| 16 funcionalidades nuevas (F039 a F054) en 6 días calendario, hasta el 1 de diciembre de 2026 (D-208) | Puede impedir terminar la ampliación | Construir en el orden de D-217 y recortar primero la bitácora (F049 a F054) y después "Cerca de mí" (F048) (D-228) | Confirmado (riesgo) |
| Los textos del aviso "2026-11-v4" no estaban en el repositorio (D-215) | Sin ellos no se podía publicar el aviso ni recolectar datos de bitácora ni usar la ubicación (D-008, D-039) | La usuaria entregó y aprobó los textos (D-229) | Resuelto (D-229) |
| El aviso "2026-11-v4" no cabe en los 3 mensajes del bot (límite de 4096 caracteres de Telegram; D-066, D-072) | Habría que cambiar el reparto de mensajes | Se verifica en el contrato de F039; si no cabe, la usuaria aprueba el nuevo reparto (A17, D-235) | Confirmado (riesgo; tratamiento fijado por D-235) |
| El aviso, apartado 5, dice que el teléfono descarga las imágenes del mapa desde OpenStreetMap; el architect revisa las condiciones de uso (D-223) | Si propone otro origen de las imágenes, el aviso deja de ser exacto | Una versión nueva del aviso aprobada por la usuaria antes de cambiar el origen | Inferido (riesgo) |
| El mapa usa un servicio externo (OpenStreetMap) | Si falla, el mapa no carga; la sección 3.11 exige que la solución funcione sola | El resto del bot y de la Mini App funciona sin el mapa (RNF-027) | Confirmado (riesgo) |

## Tareas del architect y pendientes de la usuaria
| Id | Qué falta | A quién corresponde | Bloquea | Estado |
| --- | --- | --- | --- | --- |
| D-052, D-053 | Semilla con el tipo de experiencia "Sabores de Caldas" marcado `is_gastronomic` (ADR 0004, ADR 0011; antiguo Pendiente 1 de la arquitectura, ya retirado) | Architect | F017 | Pendiente (el nombre ya está decidido) |
| D-054, D-055 | Duplicado por tipo y número de documento y valores de D-055 como Confirmados en la arquitectura, el contrato y la ADR 0005 | Architect | F002 | Pendiente (verificar) |
| D-058 | Dependencia F017 de F018 y prioridades nuevas en la arquitectura, si las cita | Architect | Orden de construcción | Pendiente (verificar) |
| D-051 | Plazo para los datos recogidos después del 31 de enero de 2027 | Usuaria | Nada en esta entrega; se decide antes del 31 de enero de 2027 | Pendiente |
| — | Límites de caracteres de los campos que no cubre D-042 (arquitectura, Pendiente 4) | Usuaria | Validaciones de longitud de esos campos | Pendiente |
| D-223 | Revisar las condiciones de uso y atribución de OpenStreetMap | Architect | F047 | Pendiente |
| D-218 a D-227 | Actualizar la arquitectura y el contrato de la API con la ampliación: canal (D-218), marcador (D-219), eliminación del 31 de enero de 2027 sobre rutas y bitácoras (D-220, F038), "Cerca de mí" (D-221), ruta viajera (D-222), coordenadas, radio y bitácora (D-227) | Architect | F040 a F054 | Pendiente |
| A13, A16 | Fecha de la bitácora y rutas con menos de 2 paradas tras el 31 de enero de 2027 | Usuaria | Arquitectura del dato de F049 y de la eliminación de F054 | Resuelto (D-231, D-234); el architect lo refleja en la arquitectura |

Resueltas y retiradas de esta tabla: región de los servidores y transferencia internacional (D-022, D-034, D-035), viabilidad y límites de fotos (D-031, D-042), texto del aviso (D-034), límites de caracteres de la ficha (D-042), lista de tipos de establecimiento y quién la administra (D-040, D-041), efectos de "Revocar rol" sobre un prestador y alcance de la eliminación (D-043); formato del número de identidad (D-046), contradicción entre D-038 y D-044 (D-047), experiencias gastronómicas en el directorio (D-048, salvo el nombre), encargo del aviso 2.5 (D-049) y versión del aviso (D-050); en la iteración 3, nombre del tipo de experiencia gastronómica (D-052), duplicado del registro (D-054), valores Inferidos de la arquitectura, antiguo Pendiente 8 (D-055; el resto quedó como Pendiente 6, D-059), tipo de documento en el aviso (D-056) y texto del aviso 2.5 (D-057).

Nota para el orquestador (m-01 del informe de preparación): la nota anterior quedó superada. `docs/05-aviso-privacidad.md` ya no pone los reportes como finalidad, recoge D-029 y D-032 y, tras esta actualización, también D-034 (transferencia internacional), D-037 (ID del administrador antes de aceptar) y D-039 (sin aceptar no se usa el bot ni la Mini App). Quedan por actualizar, fuera de lo que pidió esta orden, las descripciones de F001 y F002, que todavía citan D-033, y la de F006, que todavía marca como Pendiente lo que resolvió D-043.

## Fecha de entrega y capacidad
- **Fecha (actualizada 2026-11-25):** 1 de diciembre de 2026 (D-208, sustituye a D-026). Desde hoy, 2026-11-25, quedan 6 días calendario. [Confirmado]
- **Alcance de la ampliación:** 16 funcionalidades nuevas, F039 a F054, con prioridades 13 a 20 en el orden de D-217. En total, 51 funcionalidades activas; las 35 anteriores tienen `passes: true`. [Confirmado]
- **Evaluación de la ampliación (Inferido):** 16 ciclos de contrato, código y QA en 6 días, más la actualización de la arquitectura y del contrato de la API, es un riesgo alto. F039 ya tiene los textos del aviso (D-229); el orden de recorte está fijado (D-228).

Datos de la evaluación original (2026-11-14), conservados como historia:
- **Fecha:** 26 de noviembre de 2026 (D-026). Desde hoy, 2026-11-14, quedan 12 días calendario. [Confirmado]
- **Alcance actual:** 35 funcionalidades en `feature_list.json` (33 aprobadas en D-001, más 4 de privacidad de D-018 a D-020 (F034 a F037), menos F019, F025 y F026, retiradas por D-030, más F038, eliminación de datos de D-043). [Confirmado]
- **Evaluación (Inferido):** el contexto no da una velocidad de trabajo, así que no hay cifra de capacidad. 35 ciclos de contrato, código y QA en 12 días, después de la arquitectura, siguen siendo un riesgo alto. D-046 ya desbloquea el cierre de F002, al inicio de la ruta principal.

## Preguntas abiertas
Cada pregunta lleva la opción recomendada por el product-manager; la usuaria decide.

### Resueltas
| # | Pregunta | Resolución |
| --- | --- | --- |
| 1 | Reparto de flujos entre Mini App y bot | D-002 (catálogo del visitante recortado por D-030) |
| 2 | Campos obligatorios de ficha y regla de duplicado | D-003 |
| 3 | Categorías y tipos de experiencia; tipos de establecimiento | D-004, D-040, D-041, D-048 y D-052 ("Sabores de Caldas") |
| 4 | Quién registra atractivos y eventos, y si se validan | D-005 (eventos fuera de esta entrega, D-030) |
| 5 | Varios negocios por prestador | D-006 |
| 6 | Registro con número de identidad para administradores | D-007 (no) |
| 7 | Primer administrador | D-007 (fijado por su ID de Telegram en la configuración) y D-032 ("administrador principal") |
| 8 | Aviso de privacidad y qué pasa si no se acepta | D-008, D-018 a D-025, D-034, D-036, D-037, D-039, D-049, D-050, D-056 y D-057 |
| 9 | Reportes básicos | D-009 (fuera de esta entrega, D-030) |
| 10 | Nombre de la solicitud y respuesta del prestador | D-010 |
| 11 | Quién ve el número de identidad y los datos de solicitudes | D-011 |
| 12 | Fecha de entrega y módulos recortables | D-012, D-026 y D-030 |
| 13 | Límites de fotos | D-028 aclarado por D-031 y D-042 (5 MB por foto, cuota de 900 MB y caracteres de la ficha) |
| 14 | Municipios iniciales y "zona" | D-013 y D-027 |
| 15 | Despublicar o eliminar fichas | D-014 (fuera de esta entrega) |
| 16 | Revocar autorizaciones por el administrador | D-015 y D-020 (opción "Revocar rol") |
| 17 | Notificaciones de eventos | D-014 (fuera de esta entrega) |
| 18 | Guías como usuarios | D-014 (solo datos de la ficha) |
| 19 | Orden de prioridades | D-016 y D-017 |
| 20 | Efectos de la revocación del prestador sobre fichas no publicadas y solicitudes | D-029; "Revocar rol" sobre un prestador, D-043 |
| 22 | Aplicar los recortes de D-012 | D-030 |
| — | Región de los servidores y transferencia internacional | D-034 y D-035 |
| — | Eliminación del 31 de enero de 2027 | D-043 (F038); plazo posterior, D-051 |
| — | Formato del número de identidad | D-046 (cierra D-045) |
| 23 | Administrador que se registra como prestador (D-038 frente a D-044) | D-047 (vale D-038) |
| 24 | Experiencias gastronómicas en el directorio | D-048 y D-052 ("Sabores de Caldas") |
| — | Versión del aviso | D-050 ("2026-11-v3") |
| 25 | Texto del aviso 2.5 | D-057 (aprobado tal como se propuso) |
| 26 | Nombre del tipo de experiencia gastronómica de la semilla | D-052 ("Sabores de Caldas") y D-053 (semilla) |
| 27 | Duplicado del registro de prestador | D-054 (tipo y número de documento) |
| 28 | Tipo de documento en el apartado 2 del aviso | D-056 ("tu tipo y número de documento de identidad", versión "2026-11-v3") |
| — | Valores Inferidos de la arquitectura, antiguo Pendiente 8 | D-055 (el resto queda como Pendiente 6, D-059) |
| — | Orden de F017 y F018 | D-058 (F017 depende de F018; F018 = 6, F017 = 7) |

### Sin respuesta tras la ronda 3
Las dudas se resuelven en máximo 3 rondas; estas quedan como Pendiente o Inferido, sin pregunta nueva.

| # | Tema | Estado |
| --- | --- | --- |
| 21 | "Revocar rol" sobre el administrador principal: el sistema lo impide | Inferido (F006) |

### Pendientes tras el informe de preparación
| # | Pregunta | Opción recomendada | Estado |
| --- | --- | --- | --- |
| 29 | Plazo para los datos recogidos después del 31 de enero de 2027 (D-051) | Decidirlo antes de esa fecha, como dice D-051 | Pendiente; no bloquea la entrega |

## Contradicciones de la ampliación
El product-manager no las resuelve; las señala para que la usuaria decida.

| # | Contradicción | Dónde se refleja | Pregunta | Resolución |
| --- | --- | --- | --- | --- |
| C1 | D-043 fija qué se borra y qué se conserva el 31 de enero de 2027, pero no nombra las rutas viajeras (contenido del administrador, como los atractivos que se conservan) ni la bitácora (dato personal). Las rutas pueden tener como paradas fichas de prestadores, que D-043 borra. | HU-032, criterio 11; HU-042, criterio 7; F054 | A7 | Resuelta (D-220): las rutas se conservan sin las paradas que sean fichas de prestadores y las bitácoras se borran. Abre C7 |
| C2 | D-002 pone la exploración del visitante en el bot y D-030 recortó el catálogo del visitante en la Mini App (F026, que D-209 no revive). El mapa con Leaflet (D-212), "Cerca de mí" solo en el dispositivo (D-213) y las fotos de la bitácora llevan al visitante a la Mini App. | Canal de la ampliación en `docs/02-requisitos.md`; F047 a F051 | A2, A3 | Resuelta (D-218, D-219) |
| C3 | El aviso "2026-11-v3", apartado 9, HU-030, criterio 1, y F036 ubican "Revocar mi autorización" en la pantalla inicial de la Mini App; D-206 la movió a la pestaña Cuenta. | HU-030; F053, paso 5 | A12 | Resuelta (D-224, D-229): el aviso "2026-11-v4" dice pestaña Cuenta. Seguimiento cerrado (D-236): los textos de HU-030 y F036 dicen pestaña Cuenta, sin cambiar `passes` |
| C4 | D-213: la ubicación no se envía. Si "Cerca de mí" centra el mapa en la posición del visitante, el mapa pide a OpenStreetMap las imágenes de esa zona, lo que revela a ese servicio la zona aproximada. | HU-038, criterio 3; F048 | A8 | Resuelta (D-221): solo lista por distancia, sin centrar el mapa |
| C5 | D-216 cambia la cuota de 900 MB que F020 verificó (`passes: true`). No se modifica F020; el cambio se prueba en F052 y se anotó en HU-017, criterio 6, y RNF-024. | F020, F052 | Ninguna | Resuelta (D-216) |
| C6 | D-212 dice que las coordenadas siguen "el flujo de aprobación", pero los atractivos del administrador se publican sin validación (D-005). | HU-036, criterio 5; F046 | A10 | Resuelta (D-227): las coordenadas de atractivos se publican sin validación |
| C7 | D-222 exige de 2 a 10 paradas por ruta viajera, pero D-220 quita el 31 de enero de 2027 las paradas que sean fichas de prestadores: una ruta puede quedar con 0 o 1 parada. | HU-032, criterio 11; F054 | A16 | Resuelta (D-234): la ruta se conserva visible con las paradas que le queden; el mínimo de 2 se exige solo al guardar |

## Preguntas de la ampliación
Cada pregunta lleva la opción recomendada; la usuaria decide. "Bloquea" indica si frena la arquitectura o la implementación.

### Resueltas (D-218 a D-229)
| # | Pregunta | Resolución |
| --- | --- | --- |
| A1 | Textos aprobados del aviso "2026-11-v4" | D-229: la usuaria los entregó y aprobó; están en `docs/05-aviso-privacidad.md`. No incluyen los mensajes de confirmación de la revocación por rol (ver A14) |
| A2 | Canal de cada parte (C2) | D-218: bot para rutas, recomendaciones y agregar a la bitácora; Mini App para formularios, mapa, "Cerca de mí" y bitácora con fotos |
| A3 | Contenido del marcador del mapa | D-219: nombre, municipio y enlace a Google Maps, sin abrir el detalle de la ficha |
| A4 | Reparto de las 12 historias y prioridades 13 a 20 | D-225 |
| A5 | Datos de una ruta viajera | D-222: nombre de máximo 100 caracteres, descripción de máximo 1500, municipio no obligatorio, de 2 a 10 paradas |
| A6 | Eliminar una ruta viajera | D-226: fuera de esta entrega |
| A7 | Rutas y bitácoras el 31 de enero de 2027 (C1) | D-220: las rutas se conservan sin las paradas que sean fichas de prestadores; las bitácoras se borran. Queda abierta C7 (A16) |
| A8 | "Cerca de mí" y el centrado del mapa (C4) | D-221: solo lista ordenada por distancia, sin centrar el mapa |
| A9 | OpenStreetMap como proveedor | D-223: el aviso "2026-11-v4" lo nombra y el architect revisa sus condiciones de uso |
| A10 | Reglas de coordenadas, radio y bitácora (C6) | D-227: grados decimales con rangos válidos, atractivos sin validación (D-005), sin radio, sin máximo de lugares ni cuota por usuario |
| A11 | Orden de recorte | D-228: primero la bitácora (F049 a F054) y después "Cerca de mí" (F048) |
| A12 | Ubicación de "Revocar mi autorización" en la Mini App (C3) | D-224: pestaña Cuenta (D-206); textos de HU-030 y F036 actualizados por D-236 |

### Resueltas (D-231 a D-235)
| # | Pregunta | Resolución |
| --- | --- | --- |
| A13 | Qué fecha guarda la bitácora por cada lugar (HU-039, criterio 2) | D-231: la fecha del día en que se marca, puesta por el sistema en America/Bogota |
| A14 | Textos de los cuatro mensajes de confirmación de la revocación por rol (HU-042, criterio 2) | D-232: a cada mensaje se le agrega la frase del punto 2.2 del aviso sobre la bitácora con sus fotos; la usuaria aprueba el texto en el contrato de F053 |
| A15 | Declaración al subir a la bitácora fotos con otras personas (HU-041, criterio 10) | D-233: basta la declaración del apartado 2.1 del aviso, con un recordatorio visible junto al botón de subir y sin casilla adicional |
| A16 | Ruta viajera que queda con menos de 2 paradas tras el 31 de enero de 2027 (C7) | D-234 (complementa D-220 y D-222): se conserva visible con las paradas que le queden; el mínimo de 2 paradas se exige solo al guardar |
| A17 | Reparto del aviso "2026-11-v4" en los 3 mensajes del bot (D-066, D-072) | D-235: se verifica en el contrato de F039; si no cabe, la usuaria aprueba el nuevo reparto |
