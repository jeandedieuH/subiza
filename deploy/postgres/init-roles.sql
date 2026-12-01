-- Creates the non-superuser runtime role used by subiza-app so PostgreSQL RLS
-- policies are strictly enforced on every tenant-scoped query.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'subiza_app') THEN
    CREATE ROLE subiza_app LOGIN PASSWORD 'subiza_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ELSE
    ALTER ROLE subiza_app WITH LOGIN PASSWORD 'subiza_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
