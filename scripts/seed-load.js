import 'dotenv/config';
import process from 'node:process';
import bcrypt from 'bcrypt';
import pg from 'pg';

const COUNTS = { users: 1000, projects: 200, members: 5000, tasks: 75000 };
const BIG_PROJECT_TASKS = 15000;
const MIN_TASKS_PER_PROJECT = 20;
const MEMBERS_MIN = 10;
const MEMBERS_MAX = 40;
const LEAD_SHARE = 0.1;
const BATCH = 5000;

const SEED = Number(process.env.SEED ?? 42);
export const LOAD_PASSWORD = process.env.LOAD_PASSWORD ?? 'load-test-1';
const BCRYPT_COST = 10;

const STATUSES = [
  ['todo', 30],
  ['in_progress', 20],
  ['review', 10],
  ['done', 40],
];
const PRIORITIES = [
  ['low', 30],
  ['medium', 50],
  ['high', 20],
];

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
const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));
const normal = () => {
  const u = 1 - rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
function weightedPicker(pairs) {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  return () => {
    let r = rand() * total;
    for (const [value, w] of pairs) {
      if ((r -= w) < 0) return value;
    }
    return pairs[pairs.length - 1][0];
  };
}

function genUsers(passwordHash) {
  const leads = Math.round(COUNTS.users * LEAD_SHARE);
  const rows = [];
  for (let id = 1; id <= COUNTS.users; id++) {
    rows.push({
      id,
      name: `Load User ${id}`,
      email: `load-user-${id}@example.com`,
      password_hash: passwordHash,
      role: id <= leads ? 'team_lead' : 'team_member',
    });
  }
  return { rows, leadIds: rows.slice(0, leads).map((u) => u.id) };
}

function genTaskCounts() {
  const rest = COUNTS.projects - 1;
  const budget = COUNTS.tasks - BIG_PROJECT_TASKS;
  const weights = Array.from({ length: rest }, () => Math.exp(normal() * 1.1));
  const sum = weights.reduce((a, b) => a + b, 0);
  const counts = weights.map((w) =>
    Math.max(MIN_TASKS_PER_PROJECT, Math.round((w / sum) * budget)),
  );
  let diff = budget - counts.reduce((a, b) => a + b, 0);
  for (let i = 0; diff !== 0; i = (i + 1) % rest) {
    const step = diff > 0 ? 1 : -1;
    if (step < 0 && counts[i] <= MIN_TASKS_PER_PROJECT) continue;
    counts[i] += step;
    diff -= step;
  }
  return [BIG_PROJECT_TASKS, ...counts];
}

function genMemberCounts() {
  const counts = Array.from({ length: COUNTS.projects }, () =>
    randInt(MEMBERS_MIN, MEMBERS_MAX),
  );
  let diff = COUNTS.members - counts.reduce((a, b) => a + b, 0);
  while (diff !== 0) {
    const i = randInt(0, COUNTS.projects - 1);
    if (diff > 0 && counts[i] < MEMBERS_MAX) {
      counts[i]++;
      diff--;
    } else if (diff < 0 && counts[i] > MEMBERS_MIN) {
      counts[i]--;
      diff++;
    }
  }
  counts[0] = Math.max(counts[0], 30);
  let over = counts.reduce((a, b) => a + b, 0) - COUNTS.members;
  for (let i = 1; over > 0; i = (i % (COUNTS.projects - 1)) + 1) {
    if (counts[i] > MEMBERS_MIN) {
      counts[i]--;
      over--;
    }
  }
  return counts;
}

function genProjectsAndMembers(leadIds) {
  const memberCounts = genMemberCounts();
  const projects = [];
  const members = [];
  const membersByProject = [];
  for (let p = 1; p <= COUNTS.projects; p++) {
    const ownerId = leadIds[randInt(0, leadIds.length - 1)];
    projects.push({
      id: p,
      name: `Load Project ${p}`,
      description: `Project ${p} for load testing`,
      owner_id: ownerId,
    });
    const picked = new Set([ownerId]);
    while (picked.size < memberCounts[p - 1]) {
      picked.add(randInt(1, COUNTS.users));
    }
    const ids = [...picked];
    membersByProject[p] = ids;
    for (const userId of ids) {
      members.push({
        project_id: p,
        user_id: userId,
        role: userId === ownerId ? 'owner' : 'member',
      });
    }
  }
  return { projects, members, membersByProject };
}

function* genTasks(taskCounts, membersByProject) {
  const pickStatus = weightedPicker(STATUSES);
  const pickPriority = weightedPicker(PRIORITIES);
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  let id = 1;
  for (let p = 1; p <= COUNTS.projects; p++) {
    const members = membersByProject[p];
    for (let n = 1; n <= taskCounts[p - 1]; n++) {
      const created = new Date(now - Math.floor(rand() * 180 * DAY));
      yield {
        id: id++,
        project_id: p,
        title: `Task ${n} of project ${p}`,
        description:
          `Load test task ${n}. ${'Lorem ipsum dolor sit amet. '.repeat(randInt(1, 6))}`.trim(),
        assignee_id: members[randInt(0, members.length - 1)],
        priority: pickPriority(),
        status: pickStatus(),
        created_at: created,
        updated_at: created,
      };
    }
  }
}

async function insertBatch(client, sql, columns, rows) {
  const params = columns.map((c) => rows.map((r) => r[c]));
  await client.query(sql, params);
}

async function insertAll(client, label, sql, columns, iterable, total) {
  let batch = [];
  let done = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    await insertBatch(client, sql, columns, batch);
    done += batch.length;
    batch = [];
    process.stdout.write(`\r  ${label}: ${done}/${total}`);
  };
  for (const row of iterable) {
    batch.push(row);
    if (batch.length >= BATCH) await flush();
  }
  await flush();
  process.stdout.write('\n');
}

const SQL = {
  users: `INSERT INTO "User" (id, name, email, password_hash, role)
          SELECT * FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::text[]::"UserRole"[])`,
  projects: `INSERT INTO "Project" (id, name, description, owner_id)
             SELECT * FROM unnest($1::int[], $2::text[], $3::text[], $4::int[])`,
  members: `INSERT INTO "ProjectMember" (project_id, user_id, role)
            SELECT * FROM unnest($1::int[], $2::int[], $3::text[]::"MemberRole"[])`,
  tasks: `INSERT INTO "Task"
            (id, project_id, title, description, assignee_id, priority, status, created_at, updated_at)
          SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::text[], $5::int[],
                               $6::text[]::"TaskPriority"[], $7::text[]::"TaskStatus"[],
                               $8::timestamp[], $9::timestamp[])`,
};

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const reset = process.argv.includes('--reset');
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const started = Date.now();

try {
  await client.connect();
  const { rows: dbRows } = await client.query('SELECT current_database() AS db');
  console.log(`Database: ${dbRows[0].db}  (seed=${SEED})`);

  const { rows: existing } = await client.query('SELECT count(*)::int AS n FROM "User"');
  if (existing[0].n > 0 && !reset) {
    console.error(
      `Database already has ${existing[0].n} users. Re-run with --reset to wipe all tables first.`,
    );
    process.exitCode = 1;
  } else {
    console.log('Hashing the shared password (bcrypt, once)...');
    const passwordHash = await bcrypt.hash(LOAD_PASSWORD, BCRYPT_COST);

    const { rows: users, leadIds } = genUsers(passwordHash);
    const { projects, members, membersByProject } = genProjectsAndMembers(leadIds);
    const taskCounts = genTaskCounts();

    await client.query('BEGIN');
    if (reset) {
      await client.query(
        `TRUNCATE "Task", "ProjectMember", "Project", "Session", "User" RESTART IDENTITY CASCADE`,
      );
    }
    console.log('Inserting:');
    await insertAll(
      client,
      'users',
      SQL.users,
      ['id', 'name', 'email', 'password_hash', 'role'],
      users,
      users.length,
    );
    await insertAll(
      client,
      'projects',
      SQL.projects,
      ['id', 'name', 'description', 'owner_id'],
      projects,
      projects.length,
    );
    await insertAll(
      client,
      'members',
      SQL.members,
      ['project_id', 'user_id', 'role'],
      members,
      members.length,
    );
    await insertAll(
      client,
      'tasks',
      SQL.tasks,
      [
        'id',
        'project_id',
        'title',
        'description',
        'assignee_id',
        'priority',
        'status',
        'created_at',
        'updated_at',
      ],
      genTasks(taskCounts, membersByProject),
      COUNTS.tasks,
    );

    for (const table of ['User', 'Project', 'Task']) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), (SELECT max(id) FROM "${table}"))`,
      );
    }
    await client.query('COMMIT');

    console.log('ANALYZE...');
    await client.query('ANALYZE');

    const { rows: stats } = await client.query(`
      SELECT 'User' AS t, count(*)::int AS n FROM "User"
      UNION ALL SELECT 'Project', count(*)::int FROM "Project"
      UNION ALL SELECT 'ProjectMember', count(*)::int FROM "ProjectMember"
      UNION ALL SELECT 'Task', count(*)::int FROM "Task"`);
    console.log('\nRow counts:');
    for (const { t, n } of stats) console.log(`  ${t.padEnd(14)}${n}`);

    const { rows: sizes } = await client.query(
      `SELECT project_id, count(*)::int AS n FROM "Task" GROUP BY project_id ORDER BY n DESC`,
    );
    const ns = sizes.map((s) => s.n).sort((a, b) => a - b);
    const q = (p) => ns[Math.min(ns.length - 1, Math.floor(p * ns.length))];
    console.log(
      `\nTasks per project: min ${ns[0]}, median ${q(0.5)}, p90 ${q(0.9)}, max ${ns[ns.length - 1]} (project ${sizes[0].project_id})`,
    );
    console.log(`\nLogin: load-user-<1..${COUNTS.users}>@example.com / ${LOAD_PASSWORD}`);
    console.log(`Team leads: users 1..${leadIds.length}`);
    console.log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(err);
  process.exitCode = 1;
} finally {
  await client.end();
}
