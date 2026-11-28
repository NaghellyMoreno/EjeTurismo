// F047: dirección de M14 para el botón "Mapa" de B02 y B15. Sin la dirección pública de la Mini App el botón no se ofrece (D-268).
export const mapAppUrl = (appBaseUrl: string | null): string | null => (appBaseUrl ? `${appBaseUrl}/mapa` : null);
