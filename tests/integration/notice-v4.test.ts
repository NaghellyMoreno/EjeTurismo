import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as noticeGet } from "@/app/api/v1/privacy-notices/current/route";
import type { Deps } from "@/server/http/deps";
import { acceptPrivacyNoticeHandler, getMeHandler } from "@/server/http/handlers";
import { grantAdminRole, makeProvider } from "../factories/review";
import { createAccount } from "../factories/accounts";
import { testConfig } from "../helpers/config";
import { appDb, ownerPool, resetDb } from "../helpers/db";
import { nodePublish, NOTICE_DOC, PUBLISH_ARGS, pnpmPublish, restoreNoticeSeed, runReferenceSeed, switchToV3, V3, V4 } from "../helpers/notice-v3";
import { readNoticeSource } from "../helpers/notice-source";
import { validateSchema } from "../helpers/openapi";
import { buildRequest, PROTECTED_OPERATIONS, routeContext } from "../helpers/protected-operations";
import { snapshotAll } from "../helpers/role-denial";
import { signInitData, tma } from "../helpers/telegram";

// F039, criterios 1 a 4, 7 y 19: semilla, publicación de "2026-11-v4" sobre "2026-11-v3" y respuestas HTTP.
const VISITOR = 900039001;
const PROVIDER = 900039003;
const ADMIN = 900039004;

let owner: Pool;
let dir: string;
const db = appDb();
const deps: Deps = { config: () => testConfig(), db: () => db, now: () => new Date() };

const rows = async (sql: string, params: unknown[] = []) => (await owner.query(sql, params)).rows;
const notices = () => rows("select * from app.privacy_notice_versions order by version");
const seededTexts = () => {
  const source = readNoticeSource();
  return { body_markdown: source.body, declaration_text: source.declaration, revocation_note: source.revocationNote };
};
const dbNow = async () => (await rows("select clock_timestamp() as now"))[0].now as Date;

async function seedV3(): Promise<void> {
  await createAccount(owner, VISITOR);
  await makeProvider(owner, PROVIDER);
  await createAccount(owner, ADMIN);
  await grantAdminRole(owner, ADMIN);
  await switchToV3(owner);
}

beforeAll(() => {
  owner = ownerPool();
  dir = mkdtempSync(join(tmpdir(), "aviso-v4-"));
});
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await owner.end();
  await db.destroy();
});
beforeEach(() => resetDb(owner));
afterEach(() => restoreNoticeSeed(owner));

describe("1 y 2: semilla (D-248, P1)", () => {
  it("1: en una base sin aviso carga solo v4, vigente y con los textos del documento; repetirla no cambia la tabla", async () => {
    await owner.query("delete from app.privacy_notice_versions");
    runReferenceSeed();
    const first = await notices();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ version: V4, is_current: true, ...seededTexts() });
    runReferenceSeed();
    expect(await notices()).toEqual(first);
  });

  it("2: en un entorno v3 no inserta ni modifica ninguna versión", async () => {
    await seedV3();
    const before = await notices();
    runReferenceSeed();
    expect(await notices()).toEqual(before);
    expect(before.map((r) => [r.version, r.is_current])).toEqual([[V3, true]]);
  });
});

describe("3: publicar v4 en un entorno v3", () => {
  for (const [name, args] of [["con --", ["--", ...PUBLISH_ARGS]], ["sin --", PUBLISH_ARGS]] as const) {
    it(`pnpm notice:publish ${name} deja v4 como única vigente y no toca v3, cuentas ni constancias`, async () => {
      await seedV3();
      const [v3] = await notices();
      const accounts = await rows("select * from app.accounts order by telegram_user_id");
      const events = await rows("select * from app.consent_events order by id");
      const started = await dbNow();
      const result = pnpmPublish([...args]);
      const finished = await dbNow();
      expect(result.status, result.stderr).toBe(0);

      const after = await notices();
      expect(after.map((r) => [r.version, r.is_current])).toEqual([[V3, false], [V4, true]]);
      expect(after[0]).toEqual({ ...v3, is_current: false });
      expect(after[1]).toMatchObject(seededTexts());
      expect(after[1].published_at.getTime()).toBeGreaterThanOrEqual(started.getTime() - 1);
      expect(after[1].published_at.getTime()).toBeLessThanOrEqual(finished.getTime() + 1);
      expect(await rows("select * from app.accounts order by telegram_user_id")).toEqual(accounts);
      expect(await rows("select * from app.consent_events order by id")).toEqual(events);
    });
  }
});

interface DocParts {
  header?: string;
  declarationVersion?: string;
  omit?: "body" | "declaration" | "note";
}

// Documento ficticio con la misma forma que docs/05; cada caso quita una parte o cambia una versión. El apartado 2.2 trae
// después de la frase la cita del mensaje de confirmación, y el 2.3 otra más: una parte ausente no se toma de ellas.
function fakeDoc(name: string, { header = V4, declarationVersion = V4, omit }: DocParts = {}): string {
  const body = [`**Eje Turismo. Aviso de privacidad, versión ${header}. Vigente desde [fecha de publicación en producción].** [Confirmado (x)]`, "", "### 1. Uno", "Texto ficticio. [Inferido]", ""];
  const lines = [
    "# Documento ficticio",
    "",
    ...(omit === "body" ? [] : body),
    "---",
    "",
    "### 2.1. Declaración",
    ...(omit === "declaration" ? [] : [`> Declaración ficticia, versión ${declarationVersion}, autorizo.`]),
    "",
    "### 2.2. Opción",
    "Frase que se muestra junto a la opción:",
    ...(omit === "note" ? [] : ["> Frase ficticia."]),
    "",
    "Mensaje de confirmación al pulsar el botón:",
    "> Confirmación ficticia.",
    "",
    "### 2.3. Otra",
    "> Otra cita ficticia.",
    "",
  ];
  const file = join(dir, `${name}.md`);
  writeFileSync(file, lines.join("\n"));
  return file;
}

// El documento aprobado sin una sola línea: la de la frase de D-023 (reproducción del informe de QA).
function approvedDocWithoutNote(): string {
  const lines = readFileSync(NOTICE_DOC, "utf8").split("\n");
  const rest = lines.filter((line) => line !== `> ${readNoticeSource().revocationNote}`);
  expect(rest).toHaveLength(lines.length - 1);
  const file = join(dir, "aprobado-sin-frase.md");
  writeFileSync(file, rest.join("\n"));
  return file;
}

const T1 = "ERROR: el documento no corresponde a la versión pedida (revisa el encabezado y la declaración).";
const T2 = "ERROR: no se pudo leer el Texto 1, la declaración o la frase del documento.";
const T3 = "ERROR: usa --from-doc o las opciones --body y --declaration, no ambas.";
const fromDoc = (file: string) => ["--version", V4, "--from-doc", file];

describe("4: errores del comando (T1 a T3)", () => {
  const cases: [string, () => string[], string][] = [
    ["a: el encabezado cita otra versión", () => fromDoc(fakeDoc("header", { header: "2026-11-v5" })), T1],
    ["a: la declaración cita otra versión", () => fromDoc(fakeDoc("declaration-version", { declarationVersion: "2026-11-v5" })), T1],
    ["b: falta el Texto 1", () => fromDoc(fakeDoc("no-body", { omit: "body" })), T2],
    ["b: falta la declaración", () => fromDoc(fakeDoc("no-declaration", { omit: "declaration" })), T2],
    ["b: falta la frase", () => fromDoc(fakeDoc("no-note", { omit: "note" })), T2],
    ["b: al documento aprobado solo le falta la frase", () => fromDoc(approvedDocWithoutNote()), T2],
    ["c: --from-doc con --body", () => [...fromDoc(fakeDoc("c1")), "--body", fakeDoc("c1b")], T3],
    ["c: --from-doc con --declaration", () => [...fromDoc(fakeDoc("c2")), "--declaration", fakeDoc("c2d")], T3],
    ["c: --from-doc con --revocation-note", () => [...fromDoc(fakeDoc("c3")), "--revocation-note", fakeDoc("c3n")], T3],
    ["d: el archivo no existe", () => fromDoc(join(dir, "no-existe.md")), T2],
  ];
  for (const [name, args, message] of cases) {
    it(`${name}: código 1, mensaje exacto y sin cambios`, async () => {
      await seedV3();
      const before = await snapshotAll(owner);
      const result = nodePublish(args());
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe(message);
      expect(await snapshotAll(owner)).toEqual(before);
    });
  }

  it("el documento ficticio completo sí se publica, sin marcas (los casos anteriores fallan por la parte que cambian)", async () => {
    await seedV3();
    const result = nodePublish(fromDoc(fakeDoc("ok")));
    expect(result.status, result.stderr).toBe(0);
    const [published] = await rows("select * from app.privacy_notice_versions where is_current");
    expect(published).toMatchObject({
      version: V4,
      body_markdown: `**Eje Turismo. Aviso de privacidad, versión ${V4}. Vigente desde [fecha de publicación en producción].**\n\n### 1. Uno\nTexto ficticio.`,
      declaration_text: `Declaración ficticia, versión ${V4}, autorizo.`,
      revocation_note: "Frase ficticia.",
    });
  });

  it("e: la segunda publicación de v4 termina con error y no cambia nada", async () => {
    await seedV3();
    expect(nodePublish(PUBLISH_ARGS).status).toBe(0);
    const before = await snapshotAll(owner);
    const result = nodePublish(PUBLISH_ARGS);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toBe(`ERROR: la versión ${V4} ya existe.`);
    expect(await snapshotAll(owner)).toEqual(before);
  });
});

describe("7 y 19: HTTP tras publicar v4", () => {
  const meOf = async (userId: number) =>
    (await getMeHandler(deps)(new Request("http://localhost/api/v1/me", { headers: tma(signInitData({ userId })) }))).json();

  beforeEach(async () => {
    await seedV3();
    expect(nodePublish(PUBLISH_ARGS).status).toBe(0);
  });

  it("7: el aviso vigente es v4 y getMe pide aceptarlo", async () => {
    const res = await noticeGet();
    expect(res.status).toBe(200);
    const notice = await res.json();
    expect(validateSchema("PrivacyNotice", notice)).toEqual([]);
    expect(notice.version).toBe(V4);
    for (const userId of [VISITOR, PROVIDER, ADMIN]) {
      const me = await meOf(userId);
      expect(validateSchema("Me", me)).toEqual([]);
      expect(me.consent).toMatchObject({ required: true, currentVersion: V4, acceptedVersion: V3 });
    }
  });

  it("7: prestador y administrador con v3 reciben 403 consent_required en las 45 operaciones de rol y de cuenta aceptada", async () => {
    const operations = PROTECTED_OPERATIONS.filter((o) => o.role !== "none" && o.role !== "account");
    expect(operations).toHaveLength(45);
    const before = await snapshotAll(owner);
    for (const userId of [PROVIDER, ADMIN]) {
      for (const op of operations) {
        const headers = tma(signInitData({ userId }));
        const res = await op.handler(deps)(buildRequest(op, headers, op.body ?? (op.hasBody ? {} : undefined)), routeContext());
        expect([res.status, (await res.json()).code], `${userId} ${op.operationId}`).toEqual([403, "consent_required"]);
      }
    }
    expect(await snapshotAll(owner)).toEqual(before);
  });

  it("19: aceptar v3 responde 409 notice_version_outdated y no escribe", async () => {
    const before = await snapshotAll(owner);
    const request = new Request("http://localhost/api/v1/consents", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...tma(signInitData({ userId: PROVIDER })) },
      body: JSON.stringify({ noticeVersion: V3, accepted: true, channel: "mini_app" }),
    });
    const res = await acceptPrivacyNoticeHandler(deps)(request);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("notice_version_outdated");
    expect(await snapshotAll(owner)).toEqual(before);
  });
});
