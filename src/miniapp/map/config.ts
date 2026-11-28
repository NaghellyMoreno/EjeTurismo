// Proveedor de las imágenes del mapa (ADR 0017). Es la única constante con esta dirección: cambiar de proveedor no toca otros
// módulos (y exige una versión nueva del aviso de privacidad aprobada por la usuaria).
export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

// Zoom máximo que sirve el proveedor.
export const TILE_MAX_ZOOM = 19;
