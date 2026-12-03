#!/usr/bin/env bash
# db:seed:demo [base | --nube] — solo los datos de demostración (ADR 0011, nivel 2; D-289). Exige la semilla de referencia.
# Sin opciones: la base local de desarrollo. Con --nube: la base de DATABASE_MIGRATIONS_URL, que debe ser la del entorno de
# la demostración (bot de desarrollo con su propio despliegue y base, D-289), nunca la de producción.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
if [ "${1:-}" = "--nube" ]; then
  [ -n "${DATABASE_MIGRATIONS_URL:-}" ] || die "falta DATABASE_MIGRATIONS_URL (conexión del propietario de la base de la demostración)."
  DEMO_SEED_URL="$DATABASE_MIGRATIONS_URL" exec node "$DB_ROOT/scripts/db/seed-demo.ts" --nube
fi
db="${1:-$LOCAL_DB_NAME}"
require_db_name "$db"
resolve_pg_bin
require_local_url "$LOCAL_DATABASE_MIGRATIONS_URL"
url="$(url_for_db "$LOCAL_DATABASE_MIGRATIONS_URL" "$db")"
require_server "$url"
DEMO_SEED_URL="$url" exec node "$DB_ROOT/scripts/db/seed-demo.ts"
