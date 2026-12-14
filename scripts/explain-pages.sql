-- EXPLAIN (ANALYZE, BUFFERS) of the board pagination queries.
-- Everything runs in a transaction that is rolled back: nothing is changed.
--
--   make explain NAME=after-final
-- or
--   docker compose exec -T db_test psql -U tracker -d tracker_test \
--     -v pid=1 < scripts/explain-pages.sql
--
-- A: without the (project_id, created_at, id) index (dropped inside the transaction);
-- B: with it. "OR" is the condition Prisma generates for a cursor,
-- "ROW" is the row comparison PrismaTaskStore sends through $queryRaw.
BEGIN;

-- position of the 10 000th task of the project (deep-page cursor)
SELECT created_at AS c_at, id AS c_id
FROM "Task" WHERE project_id = :pid ORDER BY created_at, id OFFSET 9999 LIMIT 1 \gset

DROP INDEX IF EXISTS "Task_project_id_created_at_id_idx";

\echo '=== A1. first page, LIMIT 51, without the index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task" WHERE project_id = :pid ORDER BY created_at, id LIMIT 51;

\echo '=== A2. deep page (after 10 000 rows), OR condition, without the index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at > :'c_at' OR (created_at = :'c_at' AND id > :c_id))
ORDER BY created_at, id LIMIT 51;

\echo '=== A3. deep page, ROW comparison, without the index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at, id) > (:'c_at'::timestamp(3), :c_id)
ORDER BY created_at, id LIMIT 51;

CREATE INDEX "Task_project_id_created_at_id_idx" ON "Task" (project_id, created_at, id);
ANALYZE "Task";

\echo '=== B1. first page, LIMIT 51, with the index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task" WHERE project_id = :pid ORDER BY created_at, id LIMIT 51;

\echo '=== B2. deep page, OR condition, with the index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at > :'c_at' OR (created_at = :'c_at' AND id > :c_id))
ORDER BY created_at, id LIMIT 51;

\echo '=== B3. deep page, ROW comparison, with the index (what the service runs)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at, id) > (:'c_at'::timestamp(3), :c_id)
ORDER BY created_at, id LIMIT 51;

ROLLBACK;
