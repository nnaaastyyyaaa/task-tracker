import 'dotenv/config';
import process from 'node:process';
import pg from 'pg';

const INDEXES = [
  {
    name: 'Task_project_id_assignee_id_idx',
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "Task_project_id_assignee_id_idx" ON "Task" ("project_id", "assignee_id")',
  },
  {
    // Keyset pagination of the board: ORDER BY created_at, id and
    // (created_at, id) > (X, Y) both become an index range scan.
    name: 'Task_project_id_created_at_id_idx',
    sql: 'CREATE INDEX CONCURRENTLY IF NOT EXISTS "Task_project_id_created_at_id_idx" ON "Task" ("project_id", "created_at", "id")',
  },
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

async function dropIfInvalid(name) {
  const { rows } = await client.query(
    `SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE c.relname = $1 AND NOT i.indisvalid`,
    [name],
  );
  if (rows.length > 0) {
    console.log(`${name}: invalid index found, dropping`);
    await client.query(`DROP INDEX CONCURRENTLY IF EXISTS "${name}"`);
  }
}

try {
  await client.connect();
  await client.query('SET statement_timeout = 0');
  await client.query("SET lock_timeout = '10s'");
  for (const { name, sql } of INDEXES) {
    const started = Date.now();
    await dropIfInvalid(name);
    await client.query(sql);
    console.log(`${name}: ok (${Date.now() - started} ms)`);
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await client.end();
}
