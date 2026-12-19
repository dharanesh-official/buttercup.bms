-- ==============================================================================
-- UPGRADE V9: SERVICE ROLE GRANTS FOR AUTOMATED BACKUP & DISASTER RESTORATION
-- Grants the backend service_role permission across all public tables/sequences
-- so scripts/backup/backup.mjs and scripts/backup/restore.mjs can read & restore
-- every application table safely.
-- ==============================================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO service_role;

NOTIFY pgrst, 'reload schema';
