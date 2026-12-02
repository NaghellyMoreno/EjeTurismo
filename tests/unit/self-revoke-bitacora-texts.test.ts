import { describe, expect, it } from "vitest";
import { es } from "@/bot/texts/es";
import { revokeConfirmText } from "@/miniapp/home";
import type { components } from "@/shared/api/schema";
import { APPROVED_TEXTS, CANCELLED_TEXT, REVOKED_TEXT } from "../helpers/self-revoke-log";

// F053, criterios 2 y 3: los cuatro textos de confirmación (D-272) y que el bot y la Mini App usan el mismo por rol.
type Me = components["schemas"]["Me"];
const meWith = (roles: ("provider" | "admin")[]) => ({ roles }) as unknown as Me;
const PHRASE = "También se borrará tu bitácora viajera con sus fotos. Para volver a usar el bot tendrás que aceptar de nuevo el aviso de privacidad";

describe("textos aprobados por D-272 (criterio 2)", () => {
  it.each([
    ["T1 sin rol", es.selfRevoke.confirm, APPROVED_TEXTS.T1],
    ["T2 prestador", es.selfRevoke.confirmProvider, APPROVED_TEXTS.T2],
    ["T3 administrador", es.selfRevoke.confirmAdmin, APPROVED_TEXTS.T3],
    ["T4 prestador y administrador", es.selfRevoke.confirmProviderAdmin, APPROVED_TEXTS.T4],
  ])("%s es exactamente la cadena aprobada y termina con la frase de la bitácora", (_name, actual, approved) => {
    expect(actual).toBe(approved);
    expect(approved.endsWith(PHRASE)).toBe(true);
  });

  it("los mensajes de cancelar y revocar son los literales aprobados", () => {
    expect(es.selfRevoke.cancelled).toBe(CANCELLED_TEXT);
    expect(es.selfRevoke.revoked).toBe(REVOKED_TEXT);
  });
});

describe("la Mini App muestra el mismo texto que el bot (criterio 3)", () => {
  it.each([
    ["sin rol", [], APPROVED_TEXTS.T1],
    ["prestador", ["provider"], APPROVED_TEXTS.T2],
    ["administrador", ["admin"], APPROVED_TEXTS.T3],
    ["prestador y administrador", ["provider", "admin"], APPROVED_TEXTS.T4],
  ] as const)("%s", (_name, roles, approved) => {
    expect(revokeConfirmText(meWith([...roles]))).toBe(approved);
  });
});
