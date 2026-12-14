import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const env = (k, d) => Number(process.env[k] ?? d);
const LOGIN_POOL = env('LOGIN_POOL', 100);
const WRITE_PROJECTS = env('WRITE_PROJECTS', 20);
const WRITE_TASKS_PER_PROJECT = env('WRITE_TASKS_PER_PROJECT', 500);
const READ_USERS = env('READ_USERS', 200);
const LARGE_MIN = env('LARGE_MIN', 1000);
const SEED = env('SEED', 42);
const STATUS_IDX = { todo: 0, in_progress: 1, review: 2, done: 3 };
const OUT =
  process.env.OUT ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures.json');

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

try {
  if (process.argv.includes('--count')) {
    const { rows } = await db.query('SELECT count(*)::int AS n FROM "Task"');
    console.log(`Task rows: ${rows[0].n}`);
    process.exit(0);
  }

  const { rows: loginRows } = await db.query(
    'SELECT id, email FROM "User" ORDER BY id DESC LIMIT $1',
    [LOGIN_POOL],
  );
  const loginIds = loginRows.map((r) => r.id);

  const { rows: counts } = await db.query(
    'SELECT project_id, count(*)::int AS n FROM "Task" GROUP BY project_id',
  );
  const taskCount = new Map(counts.map((r) => [r.project_id, r.n]));
  const biggest = [...taskCount.entries()].sort((a, b) => b[1] - a[1])[0][0];

  const { rows: wp } = await db.query(
    `SELECT id, owner_id FROM "Project"
      WHERE id <> $1 AND owner_id <> ALL($2::int[])
      ORDER BY id DESC LIMIT $3`,
    [biggest, loginIds, WRITE_PROJECTS],
  );
  if (wp.length === 0) throw new Error('No projects suitable for write scenarios');
  const writeIds = new Set(wp.map((p) => p.id));

  const readProjects = [...taskCount.entries()]
    .filter(([id]) => !writeIds.has(id))
    .map(([id, n]) => ({ id, n }))
    .sort((a, b) => a.n - b.n);
  const median = readProjects[Math.floor(readProjects.length / 2)].n;
  let large = readProjects.filter((p) => p.n >= LARGE_MIN);
  if (large.length === 0) large = readProjects.slice(-3);
  const largeIds = new Set(large.map((p) => p.id));
  const small = readProjects.filter((p) => p.n <= median && !largeIds.has(p.id));
  const smallIds = new Set(small.map((p) => p.id));

  const { rows: mem } = await db.query(
    `SELECT project_id, user_id FROM "ProjectMember"
      WHERE project_id = ANY($1::int[]) AND user_id <> ALL($2::int[])`,
    [[...largeIds, ...smallIds], loginIds],
  );
  const largeUsers = new Set();
  const smallUsers = new Set();
  for (const m of mem) {
    (largeIds.has(m.project_id) ? largeUsers : smallUsers).add(m.user_id);
  }

  const readerIds = [...shuffle([...largeUsers])].slice(0, READ_USERS);
  const chosen = new Set(readerIds);
  for (const u of shuffle([...smallUsers])) {
    if (chosen.size >= READ_USERS) break;
    chosen.add(u);
  }
  const { rows: readerRows } = await db.query(
    'SELECT id, email FROM "User" WHERE id = ANY($1::int[]) ORDER BY id',
    [[...chosen]],
  );
  const readerIdx = new Map(readerRows.map((r, i) => [r.id, i]));
  const pairsSmall = [];
  const pairsLarge = [];
  for (const m of mem) {
    const i = readerIdx.get(m.user_id);
    if (i === undefined) continue;
    (largeIds.has(m.project_id) ? pairsLarge : pairsSmall).push([i, m.project_id]);
  }

  const ownerIds = [...new Set(wp.map((p) => p.owner_id))];
  const { rows: ownerRows } = await db.query(
    'SELECT id, email FROM "User" WHERE id = ANY($1::int[])',
    [ownerIds],
  );
  const ownerEmail = new Map(ownerRows.map((r) => [r.id, r.email]));
  const writeOwners = ownerIds.map((id) => ownerEmail.get(id));

  const writeProjects = [];
  const perProjectTasks = [];
  for (const p of wp) {
    const { rows: members } = await db.query(
      'SELECT user_id FROM "ProjectMember" WHERE project_id = $1',
      [p.id],
    );
    writeProjects.push({
      id: p.id,
      owner: ownerIds.indexOf(p.owner_id),
      members: members.map((m) => m.user_id),
    });
    const { rows: tasks } = await db.query(
      'SELECT id, status FROM "Task" WHERE project_id = $1 ORDER BY id LIMIT $2',
      [p.id, WRITE_TASKS_PER_PROJECT],
    );
    perProjectTasks.push(
      tasks.map((t) => [t.id, writeProjects.length - 1, STATUS_IDX[t.status]]),
    );
  }

  const writeTasks = [];
  const maxLen = Math.max(...perProjectTasks.map((a) => a.length));
  for (let i = 0; i < maxLen; i++) {
    for (const arr of perProjectTasks) if (arr[i]) writeTasks.push(arr[i]);
  }

  const fixtures = {
    generatedAt: new Date().toISOString(),
    loginUsers: loginRows.map((r) => r.email),
    readers: readerRows.map((r) => r.email),
    pairsSmall,
    pairsLarge,
    writeOwners,
    writeProjects,
    writeTasks,
  };
  fs.writeFileSync(OUT, JSON.stringify(fixtures));

  console.log(`Written ${OUT}`);
  console.log(`  login pool (LS-01):     ${fixtures.loginUsers.length} users`);
  console.log(`  readers:                ${fixtures.readers.length} users`);
  console.log(
    `  large read projects:    ${large.length} (tasks ${large.map((p) => p.n).join(', ')}), pairs ${pairsLarge.length}`,
  );
  console.log(
    `  small read projects:    ${small.length} (<= ${median} tasks), pairs ${pairsSmall.length}`,
  );
  console.log(
    `  write projects:         ${writeProjects.length}, owners ${writeOwners.length}, tasks ${writeTasks.length}`,
  );
  if (pairsLarge.length === 0)
    console.warn('WARNING: no reader pairs for large projects');
} finally {
  await db.end();
}
