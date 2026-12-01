# 0017. Mapa con OpenStreetMap y Leaflet, y "Cerca de mí" calculado en el dispositivo

- **Estado:** Propuesta
- **Fecha:** 2026-11-25. Revisión del 2026-12-01 por D-276 (F048, dudas D1 y D2): "Cerca de mí" es un cuadro de diálogo dentro de M14 y usa solo `navigator.geolocation`.
- **Fuente:** secciones 3.11 y 3.15; HU-037, HU-038; RNF-025, RNF-027; D-212, D-213, D-218, D-219, D-221, D-223, D-227, D-229; aviso "2026-11-v4", apartados 2 y 5; invariantes 6 y 7. Complementa la ADR 0016 (la ubicación publicada sigue siendo el enlace de Google Maps) y la ADR 0006 (cabeceras).

## Contexto
La ampliación agrega un mapa en la Mini App con OpenStreetMap y Leaflet (D-212), cuyos marcadores muestran solo nombre, municipio y enlace de Google Maps (D-219), y "Cerca de mí", que pide permiso y usa la ubicación solo en el dispositivo, sin enviarla ni guardarla (D-213), como lista ordenada por distancia sin radio y sin centrar el mapa (D-221, D-227). El aviso "2026-11-v4", apartado 5, dice que el teléfono descarga las imágenes del mapa de los servidores de OpenStreetMap, que reciben la IP y la zona mirada, y que no se les envía la ubicación ni "tus datos de Eje Turismo" (D-229). D-223 pide revisar las condiciones de uso.

### Revisión de las condiciones de uso de OpenStreetMap (D-223), consultada el 2026-11-25
Fuentes: política de uso de teselas de la OSMF (https://operations.osmfoundation.org/policies/tiles/) y página de derechos de autor (https://www.openstreetmap.org/copyright).

| Condición de la OSMF | Cómo se cumple | Estado |
| --- | --- | --- |
| Usar exactamente `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; no codificarla de forma fija | La URL va en una sola constante de configuración del módulo del mapa (`src/miniapp/map/config.ts`); cambiarla no exige cambios en otros módulos | Confirmado (política) |
| Mostrar la atribución sobre el mapa, normalmente abajo a la derecha, sin ocultarla tras menús ni fuera de la pantalla; dejar claro que los datos están bajo la licencia ODbL (puede enlazarse a la página de derechos de autor) | Control de atribución de Leaflet siempre visible, con el texto de atribución enlazado a `https://www.openstreetmap.org/copyright` | Confirmado (política); texto visible, decisión de la usuaria (Pendiente 9) |
| Los navegadores deben enviar un `Referer` válido; no fijar una política de referente que lo bloquee | La aplicación usa `Referrer-Policy: no-referrer` (ADR 0006). Para no cambiar esa cabecera, solo las imágenes del mapa usan la opción `referrerPolicy` de `TileLayer` (existe desde Leaflet 1.8.0, según su CHANGELOG) con el valor `strict-origin`: OpenStreetMap recibe solo el origen de la Mini App (`https://<dominio>`), sin ruta, sin parámetros y sin datos de la persona | Inferido; decisión de la usuaria (Pendiente 9), porque el paso 6 de F047 dice "sin datos de Eje Turismo" |
| `User-Agent` claro que nombre la aplicación | En un navegador el `User-Agent` lo pone el WebView de Telegram y la aplicación no puede cambiarlo; la política identifica a las aplicaciones web por el `Referer` | Confirmado (limitación del navegador) |
| No enviar cabeceras que impidan la caché; respetar `Cache-Control`, `Expires` y `Etag` | Las imágenes las pide el WebView con su caché estándar; la aplicación no agrega cabeceras | Confirmado |
| Prohibido descargar por adelantado, en bloque o para uso sin conexión | Solo se piden las imágenes de la zona visible; sin precarga, sin modo sin conexión y sin `keepBuffer` mayor que el de Leaflet por defecto | Confirmado |
| No enviar datos personales ni confidenciales a la OSMF | Las peticiones a OpenStreetMap solo llevan coordenadas de teselas (zoom, x, y); nunca la ubicación de "Cerca de mí" ni datos de Eje Turismo (D-213) | Confirmado |
| Servicio sin garantía; puede bloquearse o retirarse sin aviso | La Mini App muestra un mensaje claro en español si las imágenes no cargan y el resto de la solución sigue funcionando (RNF-027); cambiar de proveedor exige una versión nueva del aviso aprobada por la usuaria (brief, riesgo del apartado 5) | Confirmado (riesgo aceptado por D-212) |
| Recomendado, no obligatorio: enlace "reportar un problema del mapa" y correo de contacto publicado | No se incluyen en esta entrega | Inferido |

La OSMF no cobra por las teselas y no exige registro ni clave. La política no fija un límite numérico; el uso previsto (una Mini App de turismo regional) es interactivo y de bajo volumen.

## Decisión
- **Librería:** Leaflet 1.9.4 (etiqueta `latest` en el registro de npm, consultado el 2026-11-25; versión publicada el 2023-05-18), sin envoltorio de React, cargada solo en el cliente con `next/dynamic` y `ssr: false`. Las versiones 2.0.0 están en `alpha` y `beta` y no se usan. Tipos: `@types/leaflet` en la versión 1.9.x que corresponda (el developer la verifica en npm al instalarla). Los íconos de marcador se incluyen como recursos estáticos propios, sin pedirlos a otro origen.
- **Datos del mapa:** la Mini App llama a `listMapMarkers` (`GET /api/v1/public/map-markers`), que devuelve solo fichas con versión publicada y coordenadas, con id, nombre, municipio, coordenadas y enlace de Google Maps. No acepta parámetros de consulta. El marcador abre una ventana con nombre, municipio y el enlace de Google Maps (`Telegram.WebApp.openLink`), sin enlace al detalle (D-219). Sin filtros (D-030, D-209; Inferido).
- **Cerca de mí (revisado por D-276):** es un cuadro de diálogo dentro de la pantalla del mapa (M14), no una pantalla ni una ruta propia; se abre con el botón "Cerca de mí". La ubicación se lee solo con `navigator.geolocation.getCurrentPosition`, una vez por toque y nunca antes de él, con tiempo límite de 10 segundos y sin `watchPosition`; el permiso lo pide la plataforma antes de leer. No se usa `Telegram.WebApp.LocationManager`. Las distancias las calcula una función pura del semiverseno en el módulo del mapa (`src/miniapp/map`), sin red, sobre la lista ya descargada de `listMapMarkers`; solo se usan para ordenar, no se muestran (D-276). La ubicación vive solo en memoria del componente: no se envía al backend ni a OpenStreetMap, y no se escribe en `localStorage`, `sessionStorage`, cookies, IndexedDB, Cache Storage, `CloudStorage` de Telegram, registros ni URLs; no hay service worker. Ninguna operación de `api/openapi.yaml` ni tabla acepta la ubicación de la persona. El mapa no se mueve ni se centra en la persona (D-221). El bot no pide compartir la ubicación (D-218).
- **Cabeceras:** la CSP de la ADR 0006 agrega `img-src https://tile.openstreetmap.org` (además de `'self'`, `data:` y `blob:` que ya use la Mini App) y `style-src` admite la hoja de estilos de Leaflet servida desde el propio origen. No se agrega `connect-src` a OpenStreetMap: las teselas se cargan como imágenes.
- **Fallo del proveedor:** si una imagen del mapa falla (`tileerror`), la pantalla muestra un mensaje en español sin bloquear la navegación; la lista de "Cerca de mí" funciona aunque las imágenes no carguen, porque solo depende de `listMapMarkers`.

## Alternativas consideradas
| Alternativa | A favor | En contra |
| --- | --- | --- |
| Proveedor de teselas comercial con clave (MapTiler, Mapbox, Stadia) | Acuerdo de servicio y cuotas claras | Proveedor y credencial nuevos fuera de lo decidido (D-212) y el aviso nombra a OpenStreetMap |
| Servir las teselas desde Vercel (proxy o copia) | El teléfono no habla con OpenStreetMap | La política desaconseja los proxys, la copia está prohibida y la función tendría que identificarse como operador; cambia el aviso |
| `react-leaflet` | Componentes declarativos | Dependencia extra para un solo mapa sin estado complejo |
| `Telegram.WebApp.LocationManager` (Bot API 8.0) como primera opción y `navigator.geolocation` como respaldo (decisión original de esta ADR) | Permiso gestionado por Telegram | Dos caminos que probar; el código construido usa solo `navigator.geolocation` y D-276 lo conserva |
| Enviar la ubicación al backend para ordenar | Menos cálculo en el teléfono | Contradice D-213 y el aviso |
| Dejar `no-referrer` también en las imágenes del mapa | Ninguna información de origen sale | Incumple la política de teselas; riesgo de bloqueo |

## Consecuencias
- Más fácil: sin claves ni costo; el mapa y "Cerca de mí" no guardan ningún dato nuevo.
- Más difícil: el servicio de teselas puede bloquearse sin aviso; las pruebas de F047 y F048 interceptan las peticiones a `tile.openstreetmap.org` en Playwright (sin descargar imágenes reales) y comprueban que ninguna lleva coordenadas de la persona.
- `navigator.geolocation` y `permissions.onchange` pueden comportarse distinto en el WebView de iOS, Android y Telegram Desktop; las pruebas automáticas usan Chromium y la verificación en clientes reales queda pendiente de la usuaria antes del despliegue (riesgo; D-276).
- Cambiar de proveedor de teselas exige una versión nueva del aviso aprobada por la usuaria.
