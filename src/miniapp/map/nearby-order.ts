export interface GeoPoint {
  latitude: number;
  longitude: number;
}

const radians = (degrees: number) => degrees * Math.PI / 180;

// El valor intermedio de Haversine conserva el orden de la distancia sobre la esfera.
export function distanceOrder(from: GeoPoint, to: GeoPoint): number {
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  return Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDifference / 2) ** 2;
}

// De la más cercana a la más lejana; con la misma distancia se conserva el orden recibido (la ordenación es estable).
export function sortByDistance<T extends { coordinates: GeoPoint }>(from: GeoPoint, places: T[]): T[] {
  return places
    .map((place) => ({ place, order: distanceOrder(from, place.coordinates) }))
    .sort((a, b) => a.order - b.order)
    .map(({ place }) => place);
}
