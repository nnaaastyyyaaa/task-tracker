-- Keyset pagination of the board (ORDER BY created_at, id; (created_at, id) > (X, Y)).
-- On a large database run `npm run db:indexes` BEFORE deploying this migration:
-- the script builds the index with CREATE INDEX CONCURRENTLY, and IF NOT EXISTS
-- turns this statement into a no-op (see docs/adr/07-migration-strategy.md).
CREATE INDEX IF NOT EXISTS "Task_project_id_created_at_id_idx" ON "Task" ("project_id", "created_at", "id");
