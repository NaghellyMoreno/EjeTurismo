import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { es } from "@/bot/texts/es";
import { normalizeName } from "@/server/domain/normalize-name";
import { buttonsOf, createTestBot } from "../helpers/bot";
import { ownerPool, resetDb } from "../helpers/db";
import { CONTACT, MAPS_URL } from "../helpers/listing-data";
import { addVersion, insertListing, MUNICIPALITY_NAME, PEOPLE, seedWorld, unpublish, type World } from "../helpers/recommendations";
import { callbackUpdate } from "../helpers/telegram";

// F043, criterios 10 a 12: B10 muestra las recomendaciones de la versión pendiente (D-262, P5).
vi.mock("next/server", () => ({ after: () => undefined }));

let owner: Pool;
let world: World;
const t = createTestBot();
beforeAll(() => void (owner = ownerPool()));
afterAll(async () => {
  await resetDb(owner);
  await owner.end();
  await t.db.destroy();
});
beforeEach(async () => {
  t.clear();
  await resetDb(owner);
  world = await seedWorld(owner);
});

const NAME = "Establecimiento Con Revisión";
const place = async (name: string) => (await insertListing(owner, world, { name, kind: "attraction" })).listingId;
const line = (n: number, name: string) => `${n}. ${name} · ${MUNICIPALITY_NAME}`;

// Abre en el bot la versión pendiente; `published` nulo es una primera revisión.
async function open(published: string[] | null, proposed: string[]): Promise<string[]> {
  const first = published === null;
  const listing = await insertListing(owner, world, { name: NAME, status: first ? "pending" : "published", recommendations: first ? proposed : published });
  const versionId = first ? listing.versionId : await addVersion(owner, world, { listingId: listing.listingId, number: 2, status: "pending", name: NAME, recommendations: proposed });
  await t.send(callbackUpdate(`rev:o:${versionId}`, { fromId: PEOPLE.admin }));
  expect(t.texts()).toHaveLength(1);
  return t.texts()[0]!.split("\n");
}
// El título de la sección y las líneas numeradas que lo siguen.
const section = (lines: string[]) => {
  const start = lines.findIndex((l) => l.startsWith("Recomendaciones:"));
  if (start < 0) return [];
  let end = start + 1;
  while (/^\d+\. /.test(lines[end] ?? "")) end++;
  return lines.slice(start, end);
};
const changes = (lines: string[]) => lines.find((l) => l.startsWith("Cambios: "))?.replace("Cambios: ", "").split(", ") ?? [];

describe("criterio 10: el administrador ve la lista", () => {
  it("después del enlace de Maps, numerada en orden, y la primera revisión la cuenta", async () => {
    const [b, a] = [await place("Beta"), await place("Alfa")];
    const lines = await open(null, [b, a]);
    expect(section(lines)).toEqual(["Recomendaciones:", line(1, "Beta"), line(2, "Alfa")]);
    expect(lines.indexOf("Recomendaciones:")).toBe(lines.indexOf(`Enlace de Google Maps: ${MAPS_URL}`) + 1);
    expect(changes(lines)).toContain("Recomendaciones");
  });

  it("después de las coordenadas si las hay", async () => {
    const a = await place("Alfa");
    const listing = await insertListing(owner, world, { name: NAME, status: "draft", recommendations: [a] });
    await owner.query("update app.listing_versions set latitude = 5.0689, longitude = -75.5174 where id = $1", [listing.versionId]);
    await owner.query("update app.listing_versions set status = 'pending' where id = $1", [listing.versionId]);
    await t.send(callbackUpdate(`rev:o:${listing.versionId}`, { fromId: PEOPLE.admin }));
    const lines = t.texts()[0]!.split("\n");
    expect(lines.indexOf("Recomendaciones:")).toBe(lines.indexOf("Coordenadas: 5.0689, -75.5174") + 1);
    expect(section(lines)).toEqual(["Recomendaciones:", line(1, "Alfa")]);
  });

  it.each([["prestador", PEOPLE.provider], ["persona sin rol", PEOPLE.visitor], ["administrador revocado", PEOPLE.revoked]])("%s no recibe el detalle", async (_label, userId) => {
    const a = await place("Lugar Secreto");
    await owner.query("insert into app.role_grants (telegram_user_id, role, revoked_at) values ($1, 'admin', now())", [PEOPLE.revoked]);
    const listing = await insertListing(owner, world, { name: NAME, status: "pending", recommendations: [a] });
    await t.send(callbackUpdate(`rev:o:${listing.versionId}`, { fromId: userId }));
    const all = t.texts().join("\n");
    for (const secret of ["Lugar Secreto", NAME, "Recomendaciones", CONTACT]) expect(all).not.toContain(secret);
    expect(t.messages().flatMap((m) => buttonsOf(m.payload))).not.toContain(es.review.approve);
  });
});

describe("criterio 11: variantes", () => {
  it("una edición que quita las publicadas muestra «Sin recomendaciones» y las cuenta", async () => {
    const lines = await open([await place("Alfa")], []);
    expect(section(lines)).toEqual(["Recomendaciones: Sin recomendaciones"]);
    expect(changes(lines)).toEqual(["Recomendaciones"]);
  });

  it("una edición que las conserva las lista y no las cuenta", async () => {
    const a = await place("Alfa");
    const lines = await open([a], [a]);
    expect(section(lines)).toEqual(["Recomendaciones:", line(1, "Alfa")]);
    expect(changes(lines)).toEqual([]);
  });

  it("una edición que solo cambia el orden las cuenta", async () => {
    const [a, b] = [await place("Alfa"), await place("Beta")];
    const lines = await open([a, b], [b, a]);
    expect(section(lines)).toEqual(["Recomendaciones:", line(1, "Beta"), line(2, "Alfa")]);
    expect(changes(lines)).toEqual(["Recomendaciones"]);
  });

  it("sin recomendaciones en ninguna versión no hay línea ni cambio", async () => {
    const lines = await open([], []);
    expect(section(lines)).toEqual([]);
    expect(changes(lines)).toEqual([]);
  });

  it("de un lugar con edición pendiente se ve el nombre publicado", async () => {
    const a = await place("Nombre Publicado");
    await addVersion(owner, world, { listingId: a, number: 2, status: "pending", name: "Nombre Pendiente", kind: "attraction" });
    const lines = await open(null, [a]);
    expect(section(lines)).toEqual(["Recomendaciones:", line(1, "Nombre Publicado")]);
    expect(lines.join("\n")).not.toContain("Nombre Pendiente");
  });

  it("un lugar que dejó de estar publicado no aparece", async () => {
    const [a, b] = [await place("Lugar Retirado"), await place("Beta")];
    const listing = await insertListing(owner, world, { name: NAME, status: "pending", recommendations: [a, b] });
    await unpublish(owner, a);
    await t.send(callbackUpdate(`rev:o:${listing.versionId}`, { fromId: PEOPLE.admin }));
    expect(section(t.texts()[0]!.split("\n"))).toEqual(["Recomendaciones:", line(1, "Beta")]);
    expect(t.texts().join("\n")).not.toContain("Lugar Retirado");
  });
});

describe("criterio 12: un detalle largo se divide", () => {
  // Longitudes máximas con pares sustitutos UTF-16; `shift` mueve el corte para que no dependa de la paridad.
  it.each([0, 1])("con todos los campos al máximo y 10 lugares (desplazamiento %i)", async (shift) => {
    const long = (length: number, prefix = "") => prefix + "🌄".repeat(length - prefix.length);
    const names = Array.from({ length: 10 }, (_, i) => long(100, `${String(i).padStart(2, "0")}${"x".repeat(shift)}`));
    const ids: string[] = [];
    for (const name of names) ids.push(await place(name));
    const fields = {
      name: long(100, "N".repeat(1 + shift)),
      description: long(1500, "D".repeat(1 + shift)),
      schedule: long(300, "H"),
      contact: long(200, "C"),
      mapsUrl: `https://maps.app.goo.gl/${"a".repeat(2048 - "https://maps.app.goo.gl/".length)}`,
    };
    const listing = await insertListing(owner, world, { name: "Se Reemplaza", status: "draft", recommendations: ids });
    await owner.query(
      "update app.listing_versions set name = $2, name_normalized = $3, description = $4, schedule = $5, contact = $6, maps_url = $7, status = 'pending' where id = $1",
      [listing.versionId, fields.name, normalizeName("Se Reemplaza"), fields.description, fields.schedule, fields.contact, fields.mapsUrl],
    );
    await t.send(callbackUpdate(`rev:o:${listing.versionId}`, { fromId: PEOPLE.admin }));

    const messages = t.messages();
    const texts = t.texts();
    expect(texts.length).toBeGreaterThanOrEqual(2);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(4096);
      expect(text.trim()).not.toBe("");
      // Ningún mensaje empieza ni termina con medio par sustituto.
      expect(text).not.toMatch(/\p{Surrogate}/u);
    }
    const whole = texts.join("\n");
    const expected = [
      `«${fields.name}»`,
      `Descripción: ${fields.description}`,
      `Horarios: ${fields.schedule}`,
      `Contacto: ${fields.contact}`,
      `Enlace de Google Maps: ${fields.mapsUrl}`,
      ["Recomendaciones:", ...names.map((name, i) => line(i + 1, name))].join("\n"),
      "Cambios: ",
    ];
    let from = 0;
    for (const value of expected) {
      const at = whole.indexOf(value, from);
      expect(at, value.slice(0, 40)).toBeGreaterThanOrEqual(0);
      from = at + value.length;
    }
    // Cada valor llega entero dentro de un mensaje.
    for (const value of [...Object.values(fields), ...names.map((name, i) => line(i + 1, name))]) expect(texts.some((text) => text.includes(value))).toBe(true);
    for (const [index, message] of messages.entries()) {
      expect(buttonsOf(message.payload)).toEqual(index === messages.length - 1 ? [es.review.approve, es.review.reject] : []);
    }
  });
});
