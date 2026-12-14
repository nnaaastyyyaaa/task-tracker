-- EXPLAIN of the pagination queries, without and with the candidate index.
-- Everything runs in a transaction that is rolled back: nothing is changed.
-- Usage:
--   docker exec -i task-tracker-db_test-1 psql -U tracker -d tracker_test \
--     -v pid=1 < scripts/explain-pages.sql
BEGIN;

-- position of the 10 000th task of the project (deep-page cursor)
SELECT created_at AS c_at, id AS c_id
FROM "Task" WHERE project_id = :pid ORDER BY created_at, id OFFSET 9999 LIMIT 1 \gset

\echo '=== A1. first page, limit 51, WITHOUT new index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task" WHERE project_id = :pid ORDER BY created_at, id LIMIT 51;

\echo '=== A2. deep page (after ~10 000 rows), limit 51, WITHOUT new index'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at > :'c_at' OR (created_at = :'c_at' AND id > :c_id))
ORDER BY created_at, id LIMIT 51;

CREATE INDEX task_project_created_id_idx ON "Task" (project_id, created_at, id);
ANALYZE "Task";

\echo '=== B1. first page, limit 51, WITH (project_id, created_at, id)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task" WHERE project_id = :pid ORDER BY created_at, id LIMIT 51;

\echo '=== B2. deep page, limit 51, WITH (project_id, created_at, id)'
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM "Task"
WHERE project_id = :pid
  AND (created_at > :'c_at' OR (created_at = :'c_at' AND id > :c_id))
ORDER BY created_at, id LIMIT 51;

ROLLBACK;