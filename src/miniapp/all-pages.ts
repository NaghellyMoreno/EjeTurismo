// Una respuesta sin datos: conserva el estado HTTP y el código para tratar sesión vencida y falta de permiso.
export class RequestFailure {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {}
}
export const codeOf = (error: unknown): string | undefined => (error as { code?: string } | undefined)?.code;

export const PAGE_SIZE = 50;

// Las listas largas (rutas viajeras y fichas publicadas) llegan por páginas; la pantalla las pide todas (D-249, P1 y P8).
export async function allPages<T>(get: (page: number) => Promise<{ data?: { items: T[]; total: number }; error?: unknown; response: Response }>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const { data, error, response } = await get(page);
    if (!data) throw new RequestFailure(response.status, codeOf(error));
    items.push(...data.items);
    if (data.items.length === 0 || items.length >= data.total) return items;
  }
}
