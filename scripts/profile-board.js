import 'dotenv/config';
import process from 'node:process';
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { taskService } from '../src/container/task.js';
import { prisma } from '../src/db/prisma.js';

const PROJECT_ID = Number(process.env.PROJECT_ID ?? 1);
const USER_ID = Number(process.env.USER_ID ?? 8);
const N = Number(process.env.N ?? 30);
const WARMUP = 5;

const repo = taskService.taskRepository;
const users = taskService.userService;
const projects = taskService.projectService;
const user = { id: USER_ID };

const SQL = 'SELECT * FROM "Task" WHERE project_id = $1 ORDER BY created_at ASC, id ASC';

const timed = async (fn) => {
  const t = performance.now();
  const result = await fn();
  return [performance.now() - t, result];
};
const timedSync = (fn) => {
  const t = performance.now();
  const result = fn();
  return [performance.now() - t, result];
};
const sorted = (a) => [...a].sort((x, y) => x - y);
const median = (a) => sorted(a)[Math.floor(a.length / 2)];
const p95 = (a) => sorted(a)[Math.min(a.length - 1, Math.floor(a.length * 0.95))];

const raw = new pg.Client({ connectionString: process.env.DATABASE_URL });
await raw.connect();

const stages = {
  'getAccess (проєкт + членство)': [],
  'сирий pg: SELECT усіх задач': [],
  'Prisma: findByProject (+ fromEntity)': [],
  'userService.findByIds': [],
  'додавання імен (map + spread)': [],
  'JSON.stringify відповіді': [],
  'listByProject повністю': [],
};
let bytes = 0;
let rows = 0;

for (let i = 0; i < WARMUP + N; i++) {
  const keep = i >= WARMUP;
  const push = (name, ms) => keep && stages[name].push(ms);

  push(
    'getAccess (проєкт + членство)',
    (await timed(() => projects.getAccess(PROJECT_ID, USER_ID)))[0],
  );
  push(
    'сирий pg: SELECT усіх задач',
    (await timed(() => raw.query(SQL, [PROJECT_ID])))[0],
  );

  const [tRepo, tasks] = await timed(() => repo.findByProject(PROJECT_ID));
  push('Prisma: findByProject (+ fromEntity)', tRepo);

  const ids = [...new Set(tasks.map((t) => t.assigneeId))];
  const [tUsers, found] = await timed(() => users.findByIds(ids));
  push('userService.findByIds', tUsers);

  const [tMap] = timedSync(() => {
    const names = new Map(found.map((u) => [u.id, u.name]));
    return tasks.map((t) => ({ ...t, assigneeName: names.get(t.assigneeId) ?? null }));
  });
  push('додавання імен (map + spread)', tMap);

  const [tTotal, presented] = await timed(() =>
    taskService.listByProject(user, PROJECT_ID),
  );
  push('listByProject повністю', tTotal);

  const [tJson, json] = timedSync(() => JSON.stringify({ data: presented }));
  push('JSON.stringify відповіді', tJson);

  rows = presented.length;
  bytes = Buffer.byteLength(json);
}

console.log(
  `\nПроєкт ${PROJECT_ID}, користувач ${USER_ID}, ${N} вимірювань (+${WARMUP} розігрівних)`,
);
console.log(
  `Рядків у відповіді: ${rows}; розмір JSON: ${(bytes / 1024 / 1024).toFixed(2)} МБ (${bytes} байт)\n`,
);
console.log(`${'етап'.padEnd(40)}${'медіана, мс'.padStart(13)}${'p95, мс'.padStart(10)}`);
for (const [name, values] of Object.entries(stages)) {
  console.log(
    `${name.padEnd(40)}${median(values).toFixed(1).padStart(13)}${p95(values).toFixed(1).padStart(10)}`,
  );
}
const mem = process.memoryUsage();
console.log(
  `\nПам'ять процесу: heapUsed ${(mem.heapUsed / 1048576).toFixed(0)} МБ, rss ${(mem.rss / 1048576).toFixed(0)} МБ`,
);

await raw.end();
await prisma.$disconnect();
