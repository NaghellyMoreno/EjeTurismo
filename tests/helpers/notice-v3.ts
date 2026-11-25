import { execFileSync, spawnSync } from "node:child_process";
import type { Pool } from "pg";
import { resetDb } from "./db";

// F039, "Entorno v3": base de pruebas con "2026-11-v3" vigente (fila ficticia), sin la fila v4. Sin importaciones de
// next/server: también lo usan las pruebas de Playwright. Las versiones van escritas aquí a propósito, sin NOTICE_VERSION.
export const V3 = "2026-11-v3";
export const V4 = "2026-11-v4";
export const NOTICE_DOC = "docs/05-aviso-privacidad.md";
export const PUBLISH_ARGS = ["--version", V4, "--from-doc", NOTICE_DOC];

// Pasa todas las cuentas ya sembradas a la versión v3, cada una con su evento `accepted`, y deja v3 como única fila v3/v4.
export async function switchToV3(owner: Pool): Promise<void> {
  await owner.query(
    `insert into app.privacy_notice_versions (version, body_markdown, declaration_text, published_at, is_current)
     values ($1, 'Aviso ficticio de la versión anterior.', 'Declaración ficticia.', now() - interval '2 days', false)`,
    [V3],
  );
  await owner.query("update app.accounts set consent_notice_version = $1, consent_accepted_at = now() - interval '1 day', consent_channel = 'bot'", [V3]);
  await owner.query(
    "insert into app.consent_events (event, channel, notice_version, occurred_at) select 'accepted', 'bot', consent_notice_version, consent_accepted_at from app.accounts",
  );
  await owner.query("update app.privacy_notice_versions set is_current = false");
  await owner.query("update app.privacy_notice_versions set is_current = true where version = $1", [V3]);
  await owner.query("delete from app.privacy_notice_versions where version = $1", [V4]);
}

// Ejecuta la semilla como lo hace `pnpm db:seed` (psql sobre `reference.sql`) en la base temporal de la ejecución.
export function runReferenceSeed(): void {
  const database = new URL(process.env.TEST_OWNER_URL!).pathname.slice(1);
  execFileSync("bash", ["scripts/db/seed.sh", database], { env: { ...process.env, SEED_DEMO: "0" }, stdio: "pipe" });
}

// Deja la base como la semilla (vacía de cuentas y con su aviso), después de cada prueba del entorno v3.
export async function restoreNoticeSeed(owner: Pool): Promise<void> {
  await resetDb(owner);
  await owner.query("delete from app.privacy_notice_versions");
  runReferenceSeed();
}

const publishEnv = () => ({ ...process.env, DATABASE_MIGRATIONS_URL: process.env.TEST_OWNER_URL });

// El comando tal como lo escribe quien opera: `pnpm notice:publish [--] ...`.
export const pnpmPublish = (args: string[]) => spawnSync("pnpm", ["notice:publish", ...args], { env: publishEnv(), encoding: "utf8" });
// El script sin pnpm, para comparar la salida de error exacta.
export const nodePublish = (args: string[]) => spawnSync(process.execPath, ["scripts/notice-publish.ts", ...args], { env: publishEnv(), encoding: "utf8" });

export function publishV4(): void {
  const result = pnpmPublish(["--", ...PUBLISH_ARGS]);
  if (result.status !== 0) throw new Error(`No se pudo publicar ${V4}: ${result.stderr}`);
}
