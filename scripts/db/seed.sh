#!/usr/bin/env bash
# db:seed [base] — carga reference.sql y después los datos de demostración (solo en la base de desarrollo local).
# Con SEED_DEMO=0 omite la demostración (bases de pruebas). La demostración la carga scripts/db/seed-demo.ts, porque
# cifra el número de identidad con la clave de la aplicación (ver supabase/seed/demo.sql).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
db="${1:-$LOCAL_DB_NAME}"
require_db_name "$db"
resolve_pg_bin
require_local_url "$LOCAL_DATABASE_MIGRATIONS_URL"
url="$(url_for_db "$LOCAL_DATABASE_MIGRATIONS_URL" "$db")"
require_server "$url"

psql_run --single-transaction -d "$url" -f "$DB_ROOT/supabase/seed/reference.sql"
if [ "${SEED_DEMO:-1}" != "0" ]; then
  DEMO_SEED_URL="$url" node "$DB_ROOT/scripts/db/seed-demo.ts"
fi
echo "Semillas cargadas en $db."
