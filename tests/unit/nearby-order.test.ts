import { describe, expect, it } from "vitest";
import { sortByDistance } from "@/miniapp/map/nearby-order";

// F048, criterio 7: el orden es el de la distancia sobre la esfera, no el de la diferencia de grados.
const at = (name: string, latitude: number, longitude: number) => ({ name, coordinates: { latitude, longitude } });
const names = (from: { latitude: number; longitude: number }, places: ReturnType<typeof at>[]) => sortByDistance(from, places).map((p) => p.name);

describe("sortByDistance", () => {
  it("cruce del antimeridiano: -179.9 (unos 22 km) antes que 170 (unos 1100 km)", () => {
    const places = [at("170", 0, 170), at("-179.9", 0, -179.9)];
    expect(names({ latitude: 0, longitude: 179.9 }, places)).toEqual(["-179.9", "170"]);
  });

  it("cerca del polo: (89.9, 180) por encima del polo antes que (89.0, 0), aunque difiera 180 grados de longitud", () => {
    const places = [at("89.0,0", 89.0, 0), at("89.9,180", 89.9, 180)];
    expect(names({ latitude: 89.9, longitude: 0 }, places)).toEqual(["89.9,180", "89.0,0"]);
  });

  it("de la más cercana a la más lejana, sin radio máximo", () => {
    const places = [at("Sídney", -34.6, 151.2), at("A", 5.0689, -75.5174), at("Medellín", 6.25, -75.56)];
    expect(names({ latitude: 5.068912374, longitude: -75.517412374 }, places)).toEqual(["A", "Medellín", "Sídney"]);
  });

  it("con la misma distancia conserva el orden recibido y no modifica la lista original", () => {
    const places = [at("uno", 6, -75), at("dos", 6, -75), at("tres", 6, -75)];
    const copy = [...places];
    expect(names({ latitude: 5, longitude: -75 }, places)).toEqual(["uno", "dos", "tres"]);
    expect(places).toEqual(copy);
  });
});
