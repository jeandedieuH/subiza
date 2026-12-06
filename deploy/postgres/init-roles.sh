#!/bin/sh
# Creates or updates the non-superuser runtime role used by subiza-app on PostgreSQL 19
# so Row Level Security (RLS) policies are strictly enforced on every tenant-scoped query.
set -eu

APP_DB_PASS="${SUBIZA_APP_DB_PASSWORD:-subiza_app_dev}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=app_pass="$APP_DB_PASS" <<'EOSQL'
SELECT CASE
  WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'subiza_app')
    THEN format('ALTER ROLE subiza_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', :'app_pass')
  ELSE
    format('CREATE ROLE subiza_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', :'app_pass')
END
\gexec
EOSQL
