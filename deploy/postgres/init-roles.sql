-- Creates the non-superuser runtime role used by subiza-app so PostgreSQL 19 RLS
-- policies are strictly enforced on every tenant-scoped query.
-- Note: Container deployments mount deploy/postgres/init-roles.sh so SUBIZA_APP_DB_PASSWORD
-- can be injected via environment variables instead of using a static development password.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'subiza_app') THEN
    CREATE ROLE subiza_app LOGIN PASSWORD 'subiza_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE subiza_app WITH LOGIN PASSWORD 'subiza_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
