// Time the board read path (service -> store -> JSON) for several page sizes.
// Usage (server and k6 stopped):
//   DOTENV_CONFIG_PATH=.env.test.local node scripts/profile-board-pages.js
// Optional: PROJECT_ID=1 USER_ID=8 RUNS=30 LIMITS=none,50,500 node scripts/profile-board-pages.js
import 'dotenv/config';
import pg from 'pg';
import { taskService } from '../src/container/task.js';
import { prisma } from '../src/db/prisma.js';

const PROJECT_ID = Number(process.env.PROJECT_ID ?? 1);
const USER_ID = Number(process.env.USER_ID ?? 8);
const RUNS = Number(process.env.RUNS ?? 30);
const WARMUP = 5;
const LIMITS = (process.env.LIMITS ?? 'none,50,500').split(',');
const user = { id: USER_ID };

const now = () => Number(process.hrtime.bigint()) / 1e6;
const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];

async function measure(fn) {
  for (let i = 0; i < WARMUP; i += 1) await fn();
  const times = [];
  let last;
  for (let i = 0; i < RUNS; i += 1) {
    const t0 = now();
    last = await fn();
    times.push(now() - t0);
  }
  times.sort((a, b) => a - b);
  return { median: pct(times, 0.5), p95: pct(times, 0.95), last };
}

// Mirrors TaskController.listByProject: { data, meta? }.
const body = (page) =>
  page.limit === null
    ? { data: page.items }
    : { data: page.items, meta: { limit: page.limit, nextCursor: page.nextCursor } };

// Walk with big pages to get a cursor roughly in the middle of the project.
async function deepCursor(targetRows) {
  let cursor;
  let seen = 0;
  while (seen < targetRows) {
    const page = await taskService.listByProject(user, PROJECT_ID, {
      limit: 500,
      cursor,
    });
    seen += page.items.length;
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return { cursor, seen };
}

const rows = [];
const add = (name, { median, p95 }, bytes, count) =>
  rows.push({
    case: name,
    'median ms': median.toFixed(1),
    'p95 ms': p95.toFixed(1),
    items: count,
    'JSON MB': (bytes / 1e6).toFixed(3),
  });

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

try {
  for (const l of LIMITS) {
    const limit = l === 'none' ? undefined : l;
    const label = limit === undefined ? 'no limit' : `limit=${limit}`;

    const svc = await measure(() =>
      taskService.listByProject(user, PROJECT_ID, { limit }),
    );
    const json = await measure(async () => {
      const page = await taskService.listByProject(user, PROJECT_ID, { limit });
      return Buffer.byteLength(JSON.stringify(body(page)));
    });
    add(
      `${label}: service`,
      svc,
      Buffer.byteLength(JSON.stringify(body(svc.last))),
      svc.last.items.length,
    );
    add(`${label}: service + JSON.stringify`, json, json.last, svc.last.items.length);

    if (limit !== undefined) {
      const { cursor, seen } = await deepCursor(10000);
      const deep = await measure(() =>
        taskService.listByProject(user, PROJECT_ID, { limit, cursor }),
      );
      add(
        `${label}: service, after ~${seen} rows (deep page)`,
        deep,
        Buffer.byteLength(JSON.stringify(body(deep.last))),
        deep.last.items.length,
      );
    }
  }

  // Reference: the same first-page SELECT through the raw driver.
  for (const l of LIMITS.filter((x) => x !== 'none')) {
    const raw = await measure(
      async () =>
        (
          await pool.query(
            'SELECT * FROM "Task" WHERE project_id = $1 ORDER BY created_at, id LIMIT $2',
            [PROJECT_ID, Number(l)],
          )
        ).rows.length,
    );
    add(`limit=${l}: raw pg SELECT (reference)`, raw, 0, raw.last);
  }

  console.log(
    `project=${PROJECT_ID} user=${USER_ID} runs=${RUNS} (after ${WARMUP} warm-up)`,
  );
  console.table(rows);
  const mem = process.memoryUsage();
  console.log(
    `heapUsed ${(mem.heapUsed / 1e6).toFixed(0)} MB, rss ${(mem.rss / 1e6).toFixed(0)} MB`,
  );
} finally {
  await pool.end();
  await prisma.$disconnect();
}
