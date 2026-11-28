// Identificadores compactos para `callback_data` (máximo 64 bytes): cada UUID viaja en base64url (22 caracteres).
// `callback_data` solo identifica la acción; nunca autoriza nada (ADR 0006).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const pack = (uuid: string) => Buffer.from(uuid.replaceAll("-", ""), "hex").toString("base64url");

// Nulo si el texto no es un UUID empaquetado canónico (mal formado, truncado o alterado).
export function unpack(text: string): string | null {
  if (text.length !== 22) return null;
  const hex = Buffer.from(text, "base64url").toString("hex");
  if (hex.length !== 32) return null;
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return UUID.test(uuid) && pack(uuid) === text ? uuid : null;
}

// Última página que se acepta en un `callback_data` de la exploración.
export const MAX_PAGE = 100000;
export const parsePage = (text: string): number | null => (/^[1-9][0-9]{0,5}$/.test(text) && Number(text) <= MAX_PAGE ? Number(text) : null);

// B22 (F042): rutas viajeras. `exp:vl:<página>` lista las rutas y `exp:vr:<ruta>:<página>` muestra una; la página es la de la
// lista, para poder volver a ella.
export const ROUTE_LIST = "exp:vl:";
export const ROUTE_VIEW = "exp:vr:";
export const routeListData = (page: number) => `${ROUTE_LIST}${page}`;
export const routeViewData = (routeId: string, page: number) => `${ROUTE_VIEW}${pack(routeId)}:${page}`;
// "Rutas viajeras" en B02 y B15: primera página.
export const ROUTES_START = routeListData(1);

// Origen de un detalle B16 abierto desde una ruta (exp:d:<ficha>:v<ruta><página>). Va sin ":" porque la solicitud (B19)
// conserva lo que sigue al último ":". La ruta empaquetada mide 22 caracteres, así que no se confunde con la página.
export const routeOrigin = (routeId: string, page: number) => `v${pack(routeId)}${page}`;
export function parseRouteOrigin(text: string): { routeId: string; page: number } | null {
  if (!text.startsWith("v")) return null;
  const routeId = unpack(text.slice(1, 23));
  const page = parsePage(text.slice(23));
  return routeId && page ? { routeId, page } : null;
}

// Origen de un lugar recomendado (F044) cuyo recorrido empezó en una lista: r<lista><ficha de partida><página>, con la lista c
// (categoría, B15), g (directorio gastronómico, B18) o e (rutas y experiencias, B17). `listOrigin` es el origen del detalle de la
// ficha de partida (`<página>`, `g<página>` o `e<página>`), que es adonde regresa "Volver". Desde una ruta viajera se conserva
// su origen. Va sin ":" por la solicitud (B19); la página es solo de dígitos, así que una ficha recortada nunca es canónica.
export const recommendationOrigin = (startId: string, listOrigin: string) => {
  const page = listOrigin.replace(/^[ge]/, "");
  const list = page === listOrigin ? "c" : listOrigin[0];
  return `r${list}${pack(startId)}${page}`;
};
export function parseRecommendationOrigin(text: string): { startId: string; listOrigin: string } | null {
  if (!/^r[cge]/.test(text)) return null;
  const startId = unpack(text.slice(2, 24));
  const page = parsePage(text.slice(24));
  return startId && page ? { startId, listOrigin: `${text[1] === "c" ? "" : text[1]}${page}` } : null;
}

// B19 (F030): "Solicitar información" desde B16. Usa el prefijo `exp:` de la exploración (exp:r:), por ser un botón del detalle B16.
// Lleva la ficha y lo que sigue al último ":" del detalle de B16 (`<origen><página>`, `v<ruta><página>` o el origen de un lugar
// recomendado), para que cancelar regrese al mismo detalle.
export const REQUEST_PREFIX = "ir:";
export const REQUEST_START = "exp:r:";
export const requestStartData = (listingId: string, back: string) => `${REQUEST_START}${pack(listingId)}:${back.slice(back.lastIndexOf(":") + 1)}`;

// B14 (F031): botón "Atender" de la alerta al prestador. Solo lleva el identificador de la solicitud; F032 construye B13.
export const REQUEST_ATTEND = "ra:";
export const attendData = (requestId: string) => `${REQUEST_ATTEND}${pack(requestId)}`;
