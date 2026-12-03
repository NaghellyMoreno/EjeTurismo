// Datos de demostración (ADR 0011, nivel 2; guion de la demostración, sección 2.2; D-289). Nunca en producción.
// Lo llaman `pnpm db:seed` (base local, después de reference.sql) y `pnpm db:seed:demo [--nube]`, que pasan la conexión del
// propietario en DEMO_SEED_URL. Es SQL dentro de TypeScript porque el número de identidad del prestador se cifra con la clave
// de la aplicación (AES-256-GCM, ADR 0005), cosa que psql no puede hacer.
//
// Todo va en una sola transacción: si algo falla no queda nada a medias. Si los datos ya están cargados, no hace nada.
// Cuentas (sección 2.3 del guion), por variables de entorno:
//   PRINCIPAL_ADMIN_TELEGRAM_ID  A, administrador principal (obligatoria): aprueba las fichas y arma las rutas.
//   DEMO_P1_TELEGRAM_ID          P1, prestador principal. Si falta, un ID ficticio (las fichas existen, pero nadie entra como P1).
//   DEMO_P2_TELEGRAM_ID          P2, segundo prestador (aislamiento). Si falta, un ID ficticio.
//   DEMO_N_TELEGRAM_ID           N, cuenta nueva con aviso aceptado y sin registro (opcional).
// V (visitante) no se crea: el guion la necesita sin aviso aceptado (sesión 0).
// No imprime ID de Telegram, números de identidad ni la URL de conexión.
import pg from "pg";
import { poolSsl } from "../../src/server/db/index.ts";
import { encryptIdentityNumber, identityHash } from "../../src/server/domain/identity.ts";
import { isGoogleMapsUrl } from "../../src/server/domain/maps-url.ts";
import { normalizeName } from "../../src/server/domain/normalize-name.ts";

class SeedError extends Error {}
const fail = (message: string): never => {
  throw new SeedError(message);
};

// ---- Identificadores fijos ----------------------------------------------------------------------------------------

const demoId = (suffix: string): string => `de000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

// De supabase/seed/reference.sql y reference-gastronomic-experience-type.sql.
const MUNICIPALITY = {
  manizales: "5f0c1a10-0000-4000-8000-000000000001",
  supia: "5f0c1a10-0000-4000-8000-000000000002",
  filadelfia: "5f0c1a10-0000-4000-8000-000000000003",
};
const ESTABLISHMENT_TYPE = {
  hotel: "5a0b0e50-0000-4000-8000-0000000000a1",
  coffeeFarm: "5a0b0e50-0000-4000-8000-0000000000a2",
  ruralLodging: "5a0b0e50-0000-4000-8000-0000000000a3",
  restaurant: "5a0b0e50-0000-4000-8000-0000000000a4",
  cafe: "5a0b0e50-0000-4000-8000-0000000000a5",
};
const GASTRONOMIC_EXPERIENCE_TYPE = "5a0b0e50-0000-4000-8000-000000000001";

// D1 y D2 del guion.
const CATEGORY = { lodging: demoId("c1"), gastronomy: demoId("c2"), nature: demoId("c3"), culture: demoId("c4") };
const CATEGORIES: [string, string][] = [
  [CATEGORY.lodging, "Alojamiento"],
  [CATEGORY.gastronomy, "Gastronomía"],
  [CATEGORY.nature, "Naturaleza"],
  [CATEGORY.culture, "Cultura y patrimonio"],
];
const EXPERIENCE_TYPE = { hiking: demoId("e1"), birdwatching: demoId("e2"), coffeeCulture: demoId("e3") };
const EXPERIENCE_TYPES: [string, string][] = [
  [EXPERIENCE_TYPE.hiking, "Senderismo"],
  [EXPERIENCE_TYPE.birdwatching, "Avistamiento de aves"],
  [EXPERIENCE_TYPE.coffeeCulture, "Cultura cafetera"],
];

const LISTING = {
  // Atractivos del administrador.
  cathedral: demoId("101"), // D3
  yarumos: demoId("102"),
  colonizers: demoId("103"),
  recinto: demoId("104"),
  supiaSquare: demoId("105"),
  filadelfiaPark: demoId("106"),
  // P1.
  restaurant: demoId("201"), // D5
  cloudForestWalk: demoId("202"), // D6
  cafeViewpoint: demoId("203"), // D7
  bakeryDraft: demoId("204"), // D10
  hostelRejected: demoId("205"), // D11
  // P2.
  hotel: demoId("301"), // D8
  coffeeFarm: demoId("302"),
  supiaFlavors: demoId("303"),
  coffeeCultureTour: demoId("304"),
};

// ID ficticios (no se usan para entrar al bot): visitantes de las solicitudes y prestadores sin cuenta real.
const FICTITIOUS = { p1: "900000201", p2: "900000202", visitors: ["900000301", "900000302", "900000303"] };

// ---- Contenido ----------------------------------------------------------------------------------------------------

interface Content {
  name: string;
  municipalityId: string;
  categoryId: string;
  establishmentTypeId?: string;
  experienceTypeId?: string;
  description: string;
  schedule: string;
  contact: string;
  coordinates?: [number, number];
  mapsUrl?: string;
  guidesInfo?: string;
}

const mapsAt = ([lat, lng]: [number, number]): string => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const mapsUrlOf = (c: Content): string => c.mapsUrl ?? (c.coordinates ? mapsAt(c.coordinates) : fail(`«${c.name}» no tiene enlace de Google Maps.`));

// Los mismos límites que la base y la API; se comprueban antes de escribir para dar un mensaje claro.
function checkContent(c: Content): void {
  const over = (text: string | undefined, max: number) => text !== undefined && [...text].length > max;
  if (!c.name.endsWith("(demo)")) fail(`«${c.name}» debe terminar en "(demo)" (D-289).`);
  if (over(c.name, 100) || over(c.description, 1500) || over(c.schedule, 300) || over(c.contact, 200) || over(c.guidesInfo, 4096)) {
    fail(`«${c.name}» supera la longitud máxima de un campo.`);
  }
  if (!isGoogleMapsUrl(mapsUrlOf(c))) fail(`«${c.name}» no tiene un enlace de Google Maps válido.`);
}

// Coordenadas aproximadas de lugares públicos (no domicilios). Textos cortos y sin emojis (riesgo D-266 del guion).
const ATTRACTIONS: [string, Content][] = [
  [LISTING.cathedral, {
    name: "Catedral Basílica de Manizales (demo)",
    municipalityId: MUNICIPALITY.manizales,
    categoryId: CATEGORY.culture,
    description: "Templo del centro de Manizales, frente a la Plaza de Bolívar. Ficha de demostración: los datos de horario y contacto son ficticios.",
    schedule: "Lunes a domingo, 8:00 a. m. a 6:00 p. m. (horario de demostración)",
    contact: "Contacto de prueba: catedral.demo@example.com",
    coordinates: [5.0688, -75.5174],
  }],
  [LISTING.yarumos, {
    name: "Ecoparque Los Yarumos (demo)",
    municipalityId: MUNICIPALITY.manizales,
    categoryId: CATEGORY.nature,
    description: "Parque ecológico con senderos y miradores sobre la ciudad. Ficha de demostración con datos ficticios.",
    schedule: "Martes a domingo, 9:00 a. m. a 5:00 p. m. (horario de demostración)",
    contact: "Contacto de prueba: yarumos.demo@example.com",
    coordinates: [5.0641, -75.4893],
  }],
  [LISTING.colonizers, {
    name: "Monumento a los Colonizadores (demo)",
    municipalityId: MUNICIPALITY.manizales,
    categoryId: CATEGORY.culture,
    description: "Monumento y mirador en el sector de Chipre, con vista a las montañas del occidente. Ficha de demostración con datos ficticios.",
    schedule: "Todos los días, 8:00 a. m. a 8:00 p. m. (horario de demostración)",
    contact: "Contacto de prueba: chipre.demo@example.com",
    coordinates: [5.0738, -75.5296],
  }],
  [LISTING.recinto, {
    name: "Recinto del Pensamiento (demo)",
    municipalityId: MUNICIPALITY.manizales,
    categoryId: CATEGORY.nature,
    description: "Parque temático con bosque, jardines y recorridos guiados a las afueras de la ciudad. Ficha de demostración con datos ficticios.",
    schedule: "Martes a domingo, 9:00 a. m. a 4:00 p. m. (horario de demostración)",
    contact: "Contacto de prueba: recinto.demo@example.com",
    coordinates: [5.0443, -75.4433],
  }],
  [LISTING.supiaSquare, {
    name: "Plaza principal de Supía (demo)",
    municipalityId: MUNICIPALITY.supia,
    categoryId: CATEGORY.culture,
    description: "Plaza central del municipio, punto de partida para recorrer el pueblo. Ficha de demostración con datos ficticios.",
    schedule: "Acceso libre todo el día (horario de demostración)",
    contact: "Contacto de prueba: supia.demo@example.com",
    coordinates: [5.4469, -75.6497],
  }],
  // Sin coordenadas a propósito: no aparece en el mapa (F047) aunque esté publicado.
  [LISTING.filadelfiaPark, {
    name: "Parque principal de Filadelfia (demo)",
    municipalityId: MUNICIPALITY.filadelfia,
    categoryId: CATEGORY.culture,
    description: "Parque central del municipio. Ficha de demostración sin coordenadas, para mostrar que solo aparece en el mapa lo que las tiene.",
    schedule: "Acceso libre todo el día (horario de demostración)",
    contact: "Contacto de prueba: filadelfia.demo@example.com",
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=Parque+principal+Filadelfia+Caldas",
  }],
];

const RESTAURANT: Content = {
  name: "Restaurante Sabor de Montaña (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.gastronomy,
  establishmentTypeId: ESTABLISHMENT_TYPE.restaurant,
  description: "Cocina de la región: fríjoles, arepas, trucha y postres caseros. Negocio ficticio para la demostración.",
  schedule: "Martes a domingo, 12:00 m. a 9:00 p. m.",
  contact: "Contacto de prueba: sabordemontana.demo@example.com",
  coordinates: [5.0679, -75.5139],
};
const CLOUD_FOREST_WALK: Content = {
  name: "Caminata Bosque de Niebla (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.nature,
  experienceTypeId: EXPERIENCE_TYPE.hiking,
  description: "Caminata guiada de cuatro horas por un sendero de bosque de niebla, con paradas para observar aves y plantas. Experiencia ficticia para la demostración.",
  schedule: "Sábados y domingos, salida a las 7:00 a. m.",
  contact: "Contacto de prueba: bosqueniebla.demo@example.com",
  coordinates: [5.0745, -75.4502],
  guidesInfo: "Guía de prueba (demo), con experiencia en senderos de montaña. Grupos de máximo 10 personas. Sin datos de contacto reales.",
};
const CAFE_V1: Content = {
  name: "Café Mirador del Nevado (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.gastronomy,
  establishmentTypeId: ESTABLISHMENT_TYPE.cafe,
  description: "Café de origen de fincas de Caldas, con terraza y vista a la cordillera. Negocio ficticio para la demostración.",
  schedule: "Lunes a sábado, 9:00 a. m. a 6:00 p. m.",
  contact: "Contacto de prueba: miradornevado.demo@example.com",
  coordinates: [5.0562, -75.4846],
};
// Versión 2 aprobada: es la que se edita en vivo en el recorrido integrado (I.6 a I.10).
const CAFE_V2: Content = { ...CAFE_V1, schedule: "Lunes a domingo, 8:00 a. m. a 7:00 p. m." };
const BAKERY_DRAFT: Content = {
  name: "Panadería La Esquina (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.gastronomy,
  establishmentTypeId: ESTABLISHMENT_TYPE.cafe,
  description: "Pan de horno de leña, almojábanas y chocolate caliente. Negocio ficticio para la demostración.",
  schedule: "Lunes a sábado, 6:00 a. m. a 8:00 p. m.",
  contact: "Contacto de prueba: laesquina.demo@example.com",
  coordinates: [5.0701, -75.5208],
};
const HOSTEL_REJECTED: Content = {
  name: "Hostal Las Palmas (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.lodging,
  establishmentTypeId: ESTABLISHMENT_TYPE.ruralLodging,
  description: "Habitaciones sencillas cerca del centro. Negocio ficticio para la demostración.",
  schedule: "Todos los días",
  contact: "Contacto de prueba: laspalmas.demo@example.com",
  coordinates: [5.0655, -75.5051],
};
const HOSTEL_REJECTION_REASON = "Falta indicar el horario de atención de la recepción (por ejemplo, de 7:00 a. m. a 10:00 p. m.).";

const HOTEL: Content = {
  name: "Hotel Balcón Cafetero (demo)",
  municipalityId: MUNICIPALITY.manizales,
  categoryId: CATEGORY.lodging,
  establishmentTypeId: ESTABLISHMENT_TYPE.hotel,
  description: "Hotel de 20 habitaciones con desayuno típico y vista a la ciudad. Negocio ficticio para la demostración.",
  schedule: "Recepción las 24 horas",
  contact: "Contacto de prueba: balconcafetero.demo@example.com",
  coordinates: [5.0674, -75.5098],
};
const COFFEE_FARM: Content = {
  name: "Finca La Esperanza (demo)",
  municipalityId: MUNICIPALITY.filadelfia,
  categoryId: CATEGORY.lodging,
  establishmentTypeId: ESTABLISHMENT_TYPE.coffeeFarm,
  description: "Finca cafetera con alojamiento en casa campesina y recorrido por los cultivos. Negocio ficticio para la demostración.",
  schedule: "Todos los días, con llegada desde las 2:00 p. m.",
  contact: "Contacto de prueba: laesperanza.demo@example.com",
  coordinates: [5.3018, -75.5583],
};
const SUPIA_FLAVORS: Content = {
  name: "Sabores de Supía (demo)",
  municipalityId: MUNICIPALITY.supia,
  categoryId: CATEGORY.gastronomy,
  experienceTypeId: GASTRONOMIC_EXPERIENCE_TYPE,
  description: "Recorrido por cocinas tradicionales del pueblo con degustación de platos típicos. Experiencia ficticia para la demostración.",
  schedule: "Viernes y sábados, de 10:00 a. m. a 1:00 p. m.",
  contact: "Contacto de prueba: saboressupia.demo@example.com",
  coordinates: [5.4476, -75.6486],
  guidesInfo: "Guía de prueba (demo). Recorrido a pie de dos horas. Sin datos de contacto reales.",
};
const COFFEE_CULTURE_TOUR: Content = {
  name: "Recorrido Cultura Cafetera (demo)",
  municipalityId: MUNICIPALITY.filadelfia,
  categoryId: CATEGORY.culture,
  experienceTypeId: EXPERIENCE_TYPE.coffeeCulture,
  description: "Visita a una finca para conocer el proceso del café, de la semilla a la taza. Experiencia ficticia para la demostración.",
  schedule: "Martes a domingo, 9:00 a. m. y 2:00 p. m.",
  contact: "Contacto de prueba: culturacafetera.demo@example.com",
  coordinates: [5.2994, -75.5541],
  guidesInfo: "Guía de prueba (demo). Sin datos de contacto reales.",
};

// ---- Entorno ------------------------------------------------------------------------------------------------------

const TELEGRAM_ID = /^[1-9][0-9]{0,18}$/;

function telegramIdFromEnv(name: string): string | null {
  const value = process.env[name]?.trim();
  if (!value) return null;
  if (!TELEGRAM_ID.test(value)) fail(`${name} no es un ID de Telegram válido (solo dígitos).`);
  return value;
}

function keyFromEnv(name: string): Buffer {
  const value = process.env[name];
  if (!value || !/^[A-Za-z0-9+/]{43}=$/.test(value) || Buffer.from(value, "base64").length !== 32) {
    return fail(`${name} debe ser una clave de 32 bytes en base64 (D-078), la misma del despliegue que usará la demostración.`);
  }
  return Buffer.from(value, "base64");
}

// Fechas en America/Bogota (UTC-5 todo el año, sin horario de verano): `days` días antes de hoy, a la hora local `hour`.
// Nunca en el futuro: hoy, una hora que aún no llega pasa a una hora antes de ahora.
const startedAt = Date.now();
const bogotaToday = new Date(startedAt - 5 * 60 * 60 * 1000);
const ago = (days: number, hour = 10, minute = 0): Date => {
  const at = Date.UTC(bogotaToday.getUTCFullYear(), bogotaToday.getUTCMonth(), bogotaToday.getUTCDate() - days, hour + 5, minute);
  return new Date(Math.min(at, startedAt - 60 * 60 * 1000));
};

// ---- Carga --------------------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") fail("los datos de demostración nunca se cargan con NODE_ENV=production (ADR 0011).");
  const connectionString = process.env.DEMO_SEED_URL ?? fail("falta DEMO_SEED_URL (conexión del propietario de la base).");
  const local = /^postgres(?:ql)?:\/\/(?:[^@/]*@)?(?:localhost|127\.0\.0\.1|\[::1\])[:/]/.test(connectionString);
  const cloud = process.argv.includes("--nube");
  if (!local && !cloud) fail("la base no es local; para la base de la demostración en la nube use `pnpm db:seed:demo --nube`.");

  const adminTelegramId = telegramIdFromEnv("PRINCIPAL_ADMIN_TELEGRAM_ID") ?? fail("falta PRINCIPAL_ADMIN_TELEGRAM_ID (cuenta A del guion).");
  const p1Env = telegramIdFromEnv("DEMO_P1_TELEGRAM_ID");
  const p2Env = telegramIdFromEnv("DEMO_P2_TELEGRAM_ID");
  const nTelegramId = telegramIdFromEnv("DEMO_N_TELEGRAM_ID");
  const p1TelegramId = p1Env ?? FICTITIOUS.p1;
  const p2TelegramId = p2Env ?? FICTITIOUS.p2;
  const realIds = [adminTelegramId, p1TelegramId, p2TelegramId, nTelegramId].filter((value): value is string => value !== null);
  if (new Set(realIds).size !== realIds.length) fail("A, P1, P2 y N deben ser cuentas de Telegram distintas.");
  if (realIds.some((value) => FICTITIOUS.visitors.includes(value))) fail("un ID de la demostración coincide con uno de los visitantes ficticios (900000301 a 900000303).");
  const encryptionKey = keyFromEnv("IDENTITY_ENCRYPTION_KEY");
  const hashKey = keyFromEnv("IDENTITY_HASH_KEY");

  // En la nube, el mismo SSL verificado que la aplicación (DATABASE_CA_CERT, ADR 0012). `sslmode` se quita de la URL porque
  // `pg` lo aplica por encima de `ssl` y entonces no usa el certificado de Supabase.
  const url = local ? connectionString : connectionString.replace(/([?&])sslmode=[^&]*&?/i, "$1").replace(/[?&]$/, "");
  const client = new pg.Client({ connectionString: url, ssl: poolSsl(url, process.env.DATABASE_CA_CERT) });
  await client.connect();
  const q = (text: string, values: unknown[] = []) => client.query(text, values);
  const one = async <T = string>(text: string, values: unknown[] = [], column = "id"): Promise<T> => (await q(text, values)).rows[0][column] as T;

  try {
    await q("begin");

    if ((await q("select 1 from app.categories where id = $1", [CATEGORY.lodging])).rowCount) {
      await q("rollback");
      console.log("Los datos de demostración ya están cargados; no se cambió nada. Para empezar de cero en local: pnpm db:reset.");
      return;
    }
    const notice = (await q("select version from app.privacy_notice_versions where is_current")).rows[0]?.version as string | undefined;
    if (!notice) fail("no hay aviso de privacidad vigente: cargue antes la semilla de referencia.");
    const municipalities = Number(await one("select count(*) as n from app.municipalities where id = any($1::uuid[])", [Object.values(MUNICIPALITY)], "n"));
    const types = Number(await one("select count(*) as n from app.establishment_types where id = any($1::uuid[])", [Object.values(ESTABLISHMENT_TYPE)], "n"));
    const gastronomic = Number(await one("select count(*) as n from app.experience_types where id = $1", [GASTRONOMIC_EXPERIENCE_TYPE], "n"));
    if (municipalities !== 3 || types !== 5 || gastronomic !== 1) fail("faltan municipios o listas de la semilla de referencia (reference.sql).");

    const audit = (actorId: string, role: string, action: string, entityType: string, entityId: string, at: Date, details: object = {}) =>
      q("insert into app.audit_events (occurred_at, actor_account_id, actor_role, action, entity_type, entity_id, details) values ($1, $2, $3, $4, $5, $6, $7)", [
        at, actorId, role, action, entityType, entityId, JSON.stringify(details),
      ]);
    const actAs = (role: "admin" | "provider", accountId: string) =>
      q("select set_config('app.actor_role', $1, true), set_config('app.actor_account_id', $2, true)", [role, accountId]);

    // Cuenta con el aviso vigente aceptado (F001). Si la persona ya usó el bot, se reutiliza su cuenta.
    const ensureAccount = async (telegramId: string, displayName: string, at: Date): Promise<string> => {
      const found = await q("select id from app.accounts where telegram_user_id = $1", [telegramId]);
      if (found.rowCount) return found.rows[0].id as string;
      const accountId = await one(
        `insert into app.accounts (telegram_user_id, telegram_display_name, consent_notice_version, consent_accepted_at, consent_channel, created_at)
         values ($1, $2, $3, $4, 'bot', $4) returning id`,
        [telegramId, displayName, notice, at],
      );
      await q("insert into app.consent_events (event, channel, notice_version, occurred_at) values ('accepted', 'bot', $1, $2)", [notice, at]);
      return accountId;
    };

    // ---- A: administrador principal (D-101) -------------------------------------------------------------------
    const adminId = await ensureAccount(adminTelegramId, "Administración (demo)", ago(30, 8));
    await q("insert into app.role_grants (telegram_user_id, role, is_principal, granted_at) values ($1, 'admin', true, $2) on conflict do nothing", [adminTelegramId, ago(30, 8)]);
    if (!(await q("select 1 from app.role_grants where telegram_user_id = $1 and role = 'admin' and revoked_at is null", [adminTelegramId])).rowCount) {
      fail("PRINCIPAL_ADMIN_TELEGRAM_ID no tiene permiso de administrador activo: ya hay otro administrador principal en esta base.");
    }

    // ---- D1 y D2: catálogos ---------------------------------------------------------------------------------
    for (const [table, kind, rows] of [["categories", "category", CATEGORIES], ["experience_types", "experience_type", EXPERIENCE_TYPES]] as const) {
      for (const [id, name] of rows) {
        await q(
          `insert into app.${table} (id, name, name_normalized, created_by_account_id, created_at, updated_by_account_id, updated_at)
           values ($1, $2, $3, $4, $5, $4, $5)`,
          [id, name, normalizeName(name), adminId, ago(28)],
        );
        await audit(adminId, "admin", `${kind}.created`, kind, id, ago(28));
      }
    }

    // ---- D4 y D8: prestadores registrados y autorizados (F002, F003) -----------------------------------------
    const provider = async (alias: string, telegramId: string, displayName: string, documentNumber: string, registeredDaysAgo: number): Promise<string> => {
      if ((await q("select 1 from app.role_grants where telegram_user_id = $1 and revoked_at is null", [telegramId])).rowCount) {
        fail(`la cuenta ${alias} ya tiene un rol activo en esta base; use otra cuenta o empiece de una base limpia.`);
      }
      const accountId = await ensureAccount(telegramId, displayName, ago(registeredDaysAgo, 9));
      if ((await q("select 1 from app.provider_registrations where account_id = $1 and status in ('pending', 'approved')", [accountId])).rowCount) {
        fail(`la cuenta ${alias} ya tiene un registro de prestador pendiente o aprobado.`);
      }
      const registeredAt = ago(registeredDaysAgo, 9, 20);
      const approvedAt = ago(registeredDaysAgo - 1, 11);
      const registrationId = await one(
        `insert into app.provider_registrations
           (account_id, identity_document_type, identity_number_encrypted, identity_number_hash, status, created_at, decided_at, decided_by_account_id)
         values ($1, 'PA', $2, $3, 'approved', $4, $5, $6) returning id`,
        [accountId, encryptIdentityNumber(encryptionKey, accountId, documentNumber), identityHash(hashKey, "PA", documentNumber), registeredAt, approvedAt, adminId],
      );
      await q(
        "insert into app.role_grants (telegram_user_id, role, provider_registration_id, granted_by_account_id, granted_at) values ($1, 'provider', $2, $3, $4)",
        [telegramId, registrationId, adminId, approvedAt],
      );
      await audit(accountId, "none", "provider_registration.created", "provider_registration", registrationId, registeredAt);
      await audit(adminId, "admin", "provider_registration.approved", "provider_registration", registrationId, approvedAt);
      return accountId;
    };
    // Número de identidad ficticio y evidente (sección 2.2 del guion).
    const p1Id = await provider("P1", p1TelegramId, "Prestador 1 (demo)", "DEMO-0001", 21);
    const p2Id = await provider("P2", p2TelegramId, "Prestador 2 (demo)", "DEMO-0002", 20);

    // ---- Fichas -------------------------------------------------------------------------------------------------
    const versionColumns = (c: Content) => [
      c.name, normalizeName(c.name), c.municipalityId, c.categoryId, c.establishmentTypeId ?? null, c.experienceTypeId ?? null,
      c.description, c.schedule, c.contact, mapsUrlOf(c), c.guidesInfo ?? null, c.coordinates?.[0] ?? null, c.coordinates?.[1] ?? null,
    ];
    const insertVersion = (listingId: string, number: number, status: string, c: Content, at: Date, decidedBy: string | null) => {
      checkContent(c);
      return one(
        `insert into app.listing_versions
           (listing_id, version_number, status, name, name_normalized, municipality_id, category_id, establishment_type_id, experience_type_id,
            description, schedule, contact, maps_url, guides_info, latitude, longitude, decided_at, decided_by, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $19) returning id`,
        [listingId, number, status, ...versionColumns(c), decidedBy ? at : null, decidedBy, at],
      );
    };

    // D3 y demás atractivos: el administrador los publica sin validación (F012, F046).
    for (const [index, [listingId, content]] of ATTRACTIONS.entries()) {
      const at = ago(26 - index, 9 + index);
      await actAs("admin", adminId);
      await q("insert into app.listings (id, kind, business_id, created_by_account_id, created_at) values ($1, 'attraction', null, $2, $3)", [listingId, adminId, at]);
      await insertVersion(listingId, 1, "published", content, at, adminId);
      await audit(adminId, "admin", "listing.created", "listing", listingId, at, { kind: "attraction", municipalityId: content.municipalityId, categoryId: content.categoryId });
    }

    // Ficha de prestador: un negocio por ficha (F013, F018).
    const providerListing = async (listingId: string, kind: "establishment" | "route_experience", ownerId: string, c: Content, at: Date) => {
      const businessId = await one("insert into app.businesses (provider_account_id, created_at) values ($1, $2) returning id", [ownerId, at]);
      await q("insert into app.listings (id, kind, business_id, created_by_account_id, created_at) values ($1, $2, $3, $4, $5)", [listingId, kind, businessId, ownerId, at]);
      await audit(ownerId, "provider", "listing.created", "listing", listingId, at, { kind, businessId, municipalityId: c.municipalityId });
    };
    const draft = async (listingId: string, number: number, ownerId: string, c: Content, at: Date, recommended: string[] = []): Promise<string> => {
      await actAs("provider", ownerId);
      const versionId = await insertVersion(listingId, number, "draft", c, at, null);
      for (const [index, recommendedId] of recommended.entries()) {
        await q("insert into app.listing_version_recommendations (version_id, position, recommended_listing_id) values ($1, $2, $3)", [versionId, index + 1, recommendedId]);
      }
      return versionId;
    };
    const submit = async (listingId: string, versionId: string, ownerId: string, kind: string, at: Date) => {
      await actAs("provider", ownerId);
      await q(
        "update app.listing_versions set status = 'pending', third_party_declared_at = $2, submitted_at = $2, submitted_by = $3, updated_at = $2 where id = $1",
        [versionId, at, ownerId],
      );
      await audit(ownerId, "provider", "listing.submitted", "listing", listingId, at, { kind, versionId });
    };
    const decide = async (listingId: string, versionId: string, kind: string, at: Date, rejectionReason: string | null = null) => {
      await actAs("admin", adminId);
      if (rejectionReason === null) {
        await q("update app.listing_versions set status = 'superseded', updated_at = $2 where listing_id = $1 and status = 'published'", [listingId, at]);
      }
      await q(
        "update app.listing_versions set status = $2, decided_at = $3, decided_by = $4, rejection_reason = $5, updated_at = $3 where id = $1",
        [versionId, rejectionReason === null ? "published" : "rejected", at, adminId, rejectionReason],
      );
      await audit(adminId, "admin", rejectionReason === null ? "listing.approved" : "listing.rejected", "listing", listingId, at, { kind, listingId, versionId });
    };
    // Borrador, envío y aprobación, con fechas escalonadas desde `daysAgo`.
    const published = async (listingId: string, kind: "establishment" | "route_experience", ownerId: string, c: Content, daysAgo: number, recommended: string[] = []) => {
      await providerListing(listingId, kind, ownerId, c, ago(daysAgo, 9));
      const versionId = await draft(listingId, 1, ownerId, c, ago(daysAgo, 9), recommended);
      await submit(listingId, versionId, ownerId, kind, ago(daysAgo, 11, 30));
      await decide(listingId, versionId, kind, ago(daysAgo - 1, 10));
    };

    // P1. D6 primero, para que D5 la pueda recomendar (solo se recomiendan fichas publicadas, F043).
    await published(LISTING.cloudForestWalk, "route_experience", p1Id, CLOUD_FOREST_WALK, 18, [LISTING.yarumos]);
    await published(LISTING.restaurant, "establishment", p1Id, RESTAURANT, 17, [LISTING.cathedral, LISTING.cloudForestWalk, LISTING.colonizers]);
    // D7: publicada, con una edición ya aprobada (la versión 1 queda reemplazada) y sin cambios pendientes.
    await published(LISTING.cafeViewpoint, "establishment", p1Id, CAFE_V1, 16, [LISTING.yarumos]);
    const cafeV2 = await draft(LISTING.cafeViewpoint, 2, p1Id, CAFE_V2, ago(9, 15), [LISTING.yarumos, LISTING.recinto]);
    await submit(LISTING.cafeViewpoint, cafeV2, p1Id, "establishment", ago(9, 16));
    await decide(LISTING.cafeViewpoint, cafeV2, "establishment", ago(8, 9, 30));
    // D11: enviada y rechazada con motivo.
    await providerListing(LISTING.hostelRejected, "establishment", p1Id, HOSTEL_REJECTED, ago(7, 14));
    const hostelV1 = await draft(LISTING.hostelRejected, 1, p1Id, HOSTEL_REJECTED, ago(7, 14));
    await submit(LISTING.hostelRejected, hostelV1, p1Id, "establishment", ago(7, 16));
    await decide(LISTING.hostelRejected, hostelV1, "establishment", ago(6, 10, 15), HOSTEL_REJECTION_REASON);
    // D10: borrador completo, sin enviar (se envía en vivo en I.2).
    await providerListing(LISTING.bakeryDraft, "establishment", p1Id, BAKERY_DRAFT, ago(2, 17));
    await draft(LISTING.bakeryDraft, 1, p1Id, BAKERY_DRAFT, ago(2, 17), [LISTING.cathedral]);

    // P2 (D8 y otras): Manizales, Filadelfia y Supía; "Sabores de Supía" entra al directorio gastronómico (F017).
    await published(LISTING.hotel, "establishment", p2Id, HOTEL, 15, [LISTING.cathedral, LISTING.colonizers]);
    await published(LISTING.coffeeFarm, "establishment", p2Id, COFFEE_FARM, 14, [LISTING.filadelfiaPark]);
    await published(LISTING.supiaFlavors, "route_experience", p2Id, SUPIA_FLAVORS, 13, [LISTING.supiaSquare]);
    await published(LISTING.coffeeCultureTour, "route_experience", p2Id, COFFEE_CULTURE_TOUR, 12, [LISTING.coffeeFarm]);

    // La bitácora de estados (F029) toma la fecha de cada paso, no la de la carga.
    const demoListings = Object.values(LISTING);
    await q(
      `update app.listing_status_events e
          set occurred_at = case e.to_status
            when 'draft' then v.created_at when 'pending' then v.submitted_at
            when 'published' then v.decided_at when 'rejected' then v.decided_at
            else v.updated_at end
         from app.listing_versions v
        where v.id = e.version_id and e.listing_id = any($1::uuid[])`,
      [demoListings],
    );

    // ---- D9 y otras rutas viajeras (F040) --------------------------------------------------------------------
    const routes: [string, string, string | null, string[], Date][] = [
      ["Un día en Manizales (demo)", "Recorrido de un día por el centro y los alrededores: patrimonio por la mañana, almuerzo típico y caminata por el bosque. Ruta de demostración.", MUNICIPALITY.manizales, [LISTING.cathedral, LISTING.restaurant, LISTING.cloudForestWalk], ago(10, 15)],
      ["Café y naturaleza en Manizales (demo)", "Parques, miradores y un buen café de origen para una tarde tranquila. Ruta de demostración.", MUNICIPALITY.manizales, [LISTING.yarumos, LISTING.cafeViewpoint, LISTING.recinto, LISTING.colonizers], ago(8, 15)],
      ["Pueblos del occidente de Caldas (demo)", "Dos días entre Supía y Filadelfia: plazas, cocina tradicional y cultura cafetera. Ruta de demostración.", null, [LISTING.supiaSquare, LISTING.supiaFlavors, LISTING.coffeeFarm, LISTING.coffeeCultureTour], ago(7, 11)],
    ];
    for (const [name, description, municipalityId, stops, at] of routes) {
      if (!name.endsWith("(demo)") || [...name].length > 100 || [...description].length > 1500) fail(`la ruta «${name}» no cumple los límites.`);
      const routeId = await one(
        "select app.save_travel_route(null, $1, $2, $3, $4, $5::uuid[], $6, $7) as id",
        [name, normalizeName(name), description, municipalityId, stops, adminId, at],
      );
      await audit(adminId, "admin", "travel_route.created", "travel_route", routeId, at);
    }

    // ---- Solicitudes de información a P1 (F030 a F032): nueva, atendida con respuesta y cerrada -------------------
    const visitors: string[] = [];
    for (const [index, telegramId] of FICTITIOUS.visitors.entries()) {
      visitors.push(await ensureAccount(telegramId, `Visitante ${index + 1} (demo)`, ago(6 - index, 19)));
    }
    const request = async (listingId: string, visitorId: string, name: string, daysAhead: number, partySize: number, message: string, at: Date): Promise<string> =>
      one(
        `insert into app.information_requests (listing_id, business_id, visitor_account_id, requester_name, interest_date, party_size, message, created_at, updated_at)
         select l.id, l.business_id, $2, $3, (now() at time zone 'America/Bogota')::date + $4::int, $5, $6, $7, $7 from app.listings l where l.id = $1
         returning id`,
        [listingId, visitorId, name, daysAhead, partySize, message, at],
      );
    // La respuesta queda como ya entregada (fila `sent` de la bandeja, igual que la deja el envío): nunca se manda a nadie y
    // P1 no la ve "en cola". El payload es el mismo que arma `replyToInformationRequest` (B20).
    const reply = async (requestId: string, listingName: string, visitorTelegramId: string, body: string, at: Date) => {
      const replyId = await one(
        "insert into app.information_request_replies (request_id, body, sent_by_account_id, sent_at) values ($1, $2, $3, $4) returning id",
        [requestId, body, p1Id, at],
      );
      await q(
        `insert into app.notification_outbox (recipient_telegram_user_id, template, payload, status, attempts, next_attempt_at, created_at, sent_at)
         values ($1, 'information_request_reply', $2, 'sent', 1, null, $3, $3)`,
        [visitorTelegramId, JSON.stringify({ replyId, listingName }), at],
      );
    };
    const moveTo = async (requestId: string, status: "attended" | "closed", at: Date) => {
      await actAs("provider", p1Id);
      await q("update app.information_requests set status = $2, updated_at = $3 where id = $1", [requestId, status, at]);
    };

    await request(LISTING.restaurant, visitors[0], "Ana (demo)", 6, 2,
      "Hola, quisiera saber si tienen opciones vegetarianas y si conviene llegar temprano el fin de semana.", ago(0, 8, 40));
    const attended = await request(LISTING.restaurant, visitors[1], "Carlos (demo)", 12, 4,
      "Buenas tardes. Somos cuatro personas y queremos almorzar un sábado. ¿Hay platos para niños?", ago(3, 19, 10));
    await reply(attended, RESTAURANT.name, FICTITIOUS.visitors[1], "Hola, Carlos. Sí tenemos menú infantil y mesas para cuatro. Los sábados recomendamos llegar antes de la 1:00 p. m. Esto no es una reserva confirmada.", ago(2, 9, 5));
    await moveTo(attended, "attended", ago(2, 9, 6));
    const closed = await request(LISTING.cloudForestWalk, visitors[2], "Grupo universitario (demo)", 20, 8,
      "Somos ocho estudiantes. ¿La caminata es apta para principiantes y qué ropa debemos llevar?", ago(5, 20, 30));
    await reply(closed, CLOUD_FOREST_WALK.name, FICTITIOUS.visitors[2], "Hola. Sí, es apta para principiantes con buen estado físico. Lleven chaqueta impermeable, botas y agua. Esto no es una reserva confirmada.", ago(4, 8, 15));
    await moveTo(closed, "attended", ago(4, 8, 16));
    await moveTo(closed, "closed", ago(3, 12, 30));

    // ---- N: cuenta nueva sin registro (sesión 3, registro en vivo) --------------------------------------------
    if (nTelegramId) {
      if ((await q("select 1 from app.role_grants where telegram_user_id = $1 and revoked_at is null", [nTelegramId])).rowCount) {
        fail("la cuenta N ya tiene un rol activo; el guion la necesita sin registro.");
      }
      await ensureAccount(nTelegramId, "Cuenta nueva (demo)", ago(1, 18));
    }

    await q("commit");

    console.log("Datos de demostración cargados (todo en una transacción):");
    console.log(`  Catálogos: ${CATEGORIES.length} categorías y ${EXPERIENCE_TYPES.length} tipos de experiencia (D1, D2).`);
    console.log(`  Atractivos publicados del administrador: ${ATTRACTIONS.length} (D3 = «${ATTRACTIONS[0][1].name}»).`);
    console.log("  P1: 3 fichas publicadas (D5, D6, D7), 1 borrador (D10) y 1 rechazada (D11); 3 solicitudes (nueva, atendida y cerrada).");
    console.log("  P2: 4 fichas publicadas (D8 y otras), sin solicitudes.");
    console.log(`  Rutas viajeras: ${routes.length} (D9 = «${routes[0][0]}»).`);
    console.log(`  Cuentas: A${p1Env ? ", P1" : ""}${p2Env ? ", P2" : ""}${nTelegramId ? ", N" : ""} y 3 visitantes ficticios. V no se crea (sesión 0).`);
    if (!p1Env || !p2Env) {
      console.log(`  Aviso: ${[!p1Env && "DEMO_P1_TELEGRAM_ID", !p2Env && "DEMO_P2_TELEGRAM_ID"].filter(Boolean).join(" y ")} sin definir: esas fichas quedan a nombre de un ID ficticio y nadie puede entrar como su prestador.`);
    }
  } catch (error) {
    await q("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(`ERROR: ${error instanceof SeedError ? error.message : `no se cargaron los datos de demostración (${(error as Error).message}).`}`);
  process.exit(1);
});
