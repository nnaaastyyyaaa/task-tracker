import 'dotenv/config';
import process from 'node:process';
import pg from 'pg';

const BATCH_SIZE = Number(process.env.BACKFILL_BATCH_SIZE) || 1000;
const PAUSE_MS = Number(process.env.BACKFILL_PAUSE_MS) || 50;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  await client.connect();
  const { rows } = await client.query(
    'SELECT COALESCE(MAX("id"), 0) AS max FROM "Project"',
  );
  const maxId = Number(rows[0].max);
  let inserted = 0;

  for (let from = 1; from <= maxId; from += BATCH_SIZE) {
    const to = from + BATCH_SIZE - 1;
    const result = await client.query(
      `INSERT INTO "ProjectMember" ("project_id", "user_id", "role")
       SELECT "id", "owner_id", 'owner' FROM "Project"
       WHERE "id" BETWEEN $1 AND $2
       ON CONFLICT DO NOTHING`,
      [from, to],
    );
    inserted += result.rowCount;
    console.log(`projects ${from}..${to}: inserted ${result.rowCount}`);
    await sleep(PAUSE_MS);
  }
  console.log(`done, inserted ${inserted}`);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await client.end();
}
