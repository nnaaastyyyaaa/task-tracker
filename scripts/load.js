import http from 'k6/http';
import { check, fail, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter } from 'k6/metrics';
import execution from 'k6/execution';

const BASE = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const PASSWORD = __ENV.LOAD_PASSWORD || 'load-test-1';
const DURATION = __ENV.DURATION || '3m';
const RAMP = __ENV.RAMP || '30s';
const SCALE = Number(__ENV.RATE_SCALE || 1);
const LARGE_SHARE = Number(__ENV.LS03_LARGE_SHARE || 0.2);

const PAGE = __ENV.PAGE_LIMIT ? `limit=${__ENV.PAGE_LIMIT}` : '';
const withQs = (q) => (PAGE ? `${q}${q.includes('?') ? '&' : '?'}${PAGE}` : q);

const ENABLED = new Set(
  (__ENV.SCENARIOS || 'ls01,ls02,ls03,ls04,ls05,ls05_race,ls06')
    .split(',')
    .map((s) => s.trim()),
);
if (ENABLED.has('ls01')) ENABLED.add('probe');

const RATES = {
  ls01: Number(__ENV.RATE_LS01 || 5),
  ls02: Number(__ENV.RATE_LS02 || 30),
  ls03: Number(__ENV.RATE_LS03 || 20),
  ls04: Number(__ENV.RATE_LS04 || 10),
  ls05: Number(__ENV.RATE_LS05 || 15),
  ls06: Number(__ENV.RATE_LS06 || 5),
  probe: 10,
};
const RACE_VUS = Number(__ENV.RACE_VUS || 10);
const RACE_SLEEP = Number(__ENV.RACE_SLEEP || 0.1);
const HOT = 3;

const FIXTURES = './fixtures.json';
const fx = (name, key) => new SharedArray(name, () => JSON.parse(open(FIXTURES))[key]);
const loginUsers = fx('loginUsers', 'loginUsers');
const readers = fx('readers', 'readers');
const pairsSmall = fx('pairsSmall', 'pairsSmall');
const pairsLarge = fx('pairsLarge', 'pairsLarge');
const writeOwners = fx('writeOwners', 'writeOwners');
const writeProjects = fx('writeProjects', 'writeProjects');
const writeTasks = fx('writeTasks', 'writeTasks');

const STATUSES = ['todo', 'in_progress', 'review', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];

const CYCLE = [0, 1, 2, 3, 2, 1];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const JSON_HDR = { 'Content-Type': 'application/json' };

http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }));

const serverErrors = new Counter('server_errors');
const tasksCreated = new Counter('tasks_created');
const raceOutcome = new Counter('race_outcome');

function track(res, ep) {
  serverErrors.add(res.status >= 500 ? 1 : 0, { ep });
}

const SLO = [
  { label: 'LS-01 login', scen: 'ls01', tags: 'ep:LS-01', p95: 400, fail: 0.001 },
  { label: 'LS-02 projects', scen: 'ls02', tags: 'ep:LS-02', p95: 150, fail: 0.001 },
  {
    label: 'LS-03 board (small)',
    scen: 'ls03',
    tags: 'ep:LS-03,size:small',
    p95: 200,
    p99: 500,
    fail: 0.001,
  },
  {
    label: 'LS-03 board (large)',
    scen: 'ls03',
    tags: 'ep:LS-03,size:large',
    p95: 200,
    p99: 500,
    fail: 0.001,
  },
  {
    label: 'LS-04 mine (small)',
    scen: 'ls04',
    tags: 'ep:LS-04,size:small',
    p95: 200,
    p99: 500,
    fail: 0.001,
  },
  {
    label: 'LS-04 mine (large)',
    scen: 'ls04',
    tags: 'ep:LS-04,size:large',
    p95: 200,
    p99: 500,
    fail: 0.001,
  },
  {
    label: 'LS-05 status',
    scen: 'ls05',
    tags: 'ep:LS-05',
    p95: 250,
    fail: 0.001,
    no5xx: true,
  },
  { label: 'LS-05 race (info)', scen: 'ls05_race', tags: 'ep:LS-05-race', no5xx: true },
  {
    label: 'LS-06 create',
    scen: 'ls06',
    tags: 'ep:LS-06',
    p95: 300,
    fail: 0.001,
    no5xx: true,
  },
  { label: 'probe /health (info)', scen: 'probe', tags: 'ep:probe' },
];
const metricKey = (m, tags) => `${m}{${tags}}`;

const thresholds = {};
for (const s of SLO) {
  if (!ENABLED.has(s.scen)) continue;
  const dur = [];
  if (s.p95) dur.push(`p(95)<${s.p95}`);
  if (s.p99) dur.push(`p(99)<${s.p99}`);

  thresholds[metricKey('http_req_duration', s.tags)] = dur.length ? dur : ['max>=0'];
  thresholds[metricKey('http_reqs', s.tags)] = ['count>=0'];
  if (s.fail !== undefined) {
    thresholds[metricKey('http_req_failed', s.tags)] = [`rate<${s.fail}`];
  }
  if (s.no5xx) {
    thresholds[metricKey('server_errors', s.tags.split(',')[0])] = ['count==0'];
  }
}
if (ENABLED.has('ls05_race')) {
  for (const code of [200, 409, 422])
    thresholds[`race_outcome{code:${code}}`] = ['count>=0'];
}
if (ENABLED.has('ls06')) thresholds['tasks_created'] = ['count>=0'];

function arrival(fn, rate) {
  const r = Math.max(1, Math.round(rate * SCALE));
  return {
    executor: 'ramping-arrival-rate',
    exec: fn,
    startRate: 1,
    timeUnit: '1s',
    preAllocatedVUs: Math.max(5, r * 2),
    maxVUs: Math.max(20, r * 10),
    stages: [
      { target: r, duration: RAMP },
      { target: r, duration: DURATION },
      { target: 0, duration: '5s' },
    ],
  };
}

const scenarios = {};
for (const name of ['ls01', 'ls02', 'ls03', 'ls04', 'ls05', 'ls06', 'probe']) {
  if (ENABLED.has(name)) scenarios[name] = arrival(name, RATES[name]);
}
if (ENABLED.has('ls05_race')) {
  scenarios.ls05_race = {
    executor: 'constant-vus',
    exec: 'ls05_race',
    vus: RACE_VUS,
    duration: DURATION,
  };
}

export const options = {
  scenarios,
  thresholds,
  setupTimeout: '10m',
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const need = new Set();
  if (['ls02', 'ls03', 'ls04'].some((s) => ENABLED.has(s))) {
    for (let i = 0; i < readers.length; i++) need.add(readers[i]);
  }
  if (['ls05', 'ls05_race', 'ls06'].some((s) => ENABLED.has(s))) {
    for (let i = 0; i < writeOwners.length; i++) need.add(writeOwners[i]);
  }
  const emails = [...need];
  const sessions = {};
  const CHUNK = 10;
  for (let i = 0; i < emails.length; i += CHUNK) {
    const chunk = emails.slice(i, i + CHUNK);
    const responses = http.batch(
      chunk.map((email) => [
        'POST',
        `${BASE}/auth/login`,
        JSON.stringify({ email, password: PASSWORD }),
        { headers: JSON_HDR, tags: { ep: 'setup' } },
      ]),
    );
    responses.forEach((r, j) => {
      const c = r.cookies.sid;
      if (r.status !== 200 || !c || c.length === 0) {
        fail(`setup login failed for ${chunk[j]}: HTTP ${r.status} ${r.body}`);
      }
      sessions[chunk[j]] = c[0].value;
    });
  }
  console.log(
    `setup: ${emails.length} sessions created (TTL сесії — 1 год, тримайте прогін коротшим)` +
      (PAGE ? `; сторінки: ${PAGE}` : '; без limit'),
  );
  return { sessions };
}

const authParams = (data, email, tags) => ({
  headers: { Cookie: `sid=${data.sessions[email]}` },
  tags,
});

export function ls01() {
  const n = execution.scenario.iterationInTest;
  const email = loginUsers[n % loginUsers.length];
  const res = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    {
      headers: JSON_HDR,
      tags: { ep: 'LS-01' },
    },
  );
  track(res, 'LS-01');
  check(res, {
    'LS-01: 200': (r) => r.status === 200,
    'LS-01: cookie sid': (r) => !!r.cookies.sid && r.cookies.sid.length > 0,
  });
}

export function ls02(data) {
  const email = pick(readers);
  const res = http.get(`${BASE}/projects`, authParams(data, email, { ep: 'LS-02' }));
  track(res, 'LS-02');
  check(res, {
    'LS-02: 200': (r) => r.status === 200,
    'LS-02: data array': (r) => r.body.startsWith('{"data":['),
  });
}

function board(data, ep, query) {
  const large = pairsLarge.length > 0 && Math.random() < LARGE_SHARE;
  const [ri, projectId] = large ? pick(pairsLarge) : pick(pairsSmall);
  const size = large ? 'large' : 'small';
  const res = http.get(
    `${BASE}/projects/${projectId}/tasks${query}`,
    authParams(data, readers[ri], { ep, size }),
  );
  track(res, ep);

  check(res, {
    [`${ep}: 200`]: (r) => r.status === 200,
    [`${ep}: data array`]: (r) => r.body.startsWith('{"data":['),
    [`${ep}: paged`]: (r) => !PAGE || r.body.includes('"meta"'),
  });
}
export function ls03(data) {
  board(data, 'LS-03', withQs(''));
}
export function ls04(data) {
  board(data, 'LS-04', withQs('?assignee=me'));
}

export function ls05(data) {
  const n = execution.scenario.iterationInTest;
  const T = writeTasks.length - HOT;
  const [taskId, pi, s0] = writeTasks[n % T];
  const step = Math.floor(n / T);
  const target = STATUSES[CYCLE[(s0 + step + 1) % 6]];
  const project = writeProjects[pi];
  const res = http.patch(
    `${BASE}/tasks/${taskId}/status`,
    JSON.stringify({ status: target }),
    {
      headers: {
        ...JSON_HDR,
        Cookie: `sid=${data.sessions[writeOwners[project.owner]]}`,
      },
      tags: { ep: 'LS-05' },
    },
  );
  track(res, 'LS-05');
  check(res, {
    'LS-05: 200': (r) => r.status === 200,
    'LS-05: new status': (r) => r.status !== 200 || r.json('data.status') === target,
  });
}

export function ls05_race(data) {
  const [taskId, pi] =
    writeTasks[writeTasks.length - 1 - Math.floor(Math.random() * HOT)];
  const project = writeProjects[pi];
  const res = http.patch(
    `${BASE}/tasks/${taskId}/status`,
    JSON.stringify({ status: pick(STATUSES) }),
    {
      headers: {
        ...JSON_HDR,
        Cookie: `sid=${data.sessions[writeOwners[project.owner]]}`,
      },
      tags: { ep: 'LS-05-race' },
      responseCallback: http.expectedStatuses(200, 409, 422),
    },
  );
  track(res, 'LS-05-race');
  raceOutcome.add(1, { code: res.status });
  check(res, { 'LS-05 race: no 5xx': (r) => r.status < 500 });
  sleep(RACE_SLEEP);
}

export function ls06(data) {
  const project = pick(writeProjects);
  const n = execution.scenario.iterationInTest;
  const body = {
    title: `Load task ${n}`,
    description: `Created by k6, iteration ${n}. ${'Lorem ipsum dolor sit amet. '.repeat(1 + (n % 5))}`,
    assigneeId: pick(project.members),
    priority: pick(PRIORITIES),
  };
  const res = http.post(`${BASE}/projects/${project.id}/tasks`, JSON.stringify(body), {
    headers: { ...JSON_HDR, Cookie: `sid=${data.sessions[writeOwners[project.owner]]}` },
    tags: { ep: 'LS-06' },
  });
  track(res, 'LS-06');
  const ok = check(res, {
    'LS-06: 201': (r) => r.status === 201,
    'LS-06: assignee matches': (r) =>
      r.status !== 201 || r.json('data.assigneeId') === body.assigneeId,
  });
  if (ok) tasksCreated.add(1);
}

export function probe() {
  const res = http.get(`${BASE}/health`, { tags: { ep: 'probe' } });
  check(res, { 'probe: 200': (r) => r.status === 200 });
}

const vals = (m) => (m && (m.values ?? m)) || {};
const ms = (x) => (x === undefined ? '    -' : x.toFixed(1).padStart(7));

export function handleSummary(data) {
  const out = [];
  out.push('\n=== task-tracker load test: підсумок за сценаріями ===');
  out.push(
    PAGE ? `режим: ${PAGE}` : 'режим: без limit (діє ліміт сервера за замовчуванням)',
  );
  out.push(
    `${'сценарій'.padEnd(24)}${'req'.padStart(8)}${'p50'.padStart(8)}${'p95'.padStart(8)}${'p99'.padStart(8)}${'max'.padStart(8)}  fail%   SLO p95`,
  );
  const p95 = {};
  for (const s of SLO) {
    if (!ENABLED.has(s.scen)) continue;
    const d = vals(data.metrics[metricKey('http_req_duration', s.tags)]);
    const f = vals(data.metrics[metricKey('http_req_failed', s.tags)]);
    const reqs = vals(data.metrics[metricKey('http_reqs', s.tags)]).count;
    p95[s.label] = d['p(95)'];
    const verdict =
      d['p(95)'] === undefined
        ? 'НЕМАЄ ДАНИХ'
        : s.p95 === undefined
          ? ''
          : d['p(95)'] < s.p95
            ? `ok (<${s.p95})`
            : `FAIL (<${s.p95})`;
    out.push(
      `${s.label.padEnd(24)}${String(reqs ?? '').padStart(8)}${ms(d.med)}${ms(d['p(95)'])}${ms(d['p(99)'])}${ms(d.max)}  ${
        f.rate === undefined ? '  -  ' : (f.rate * 100).toFixed(2).padStart(5)
      }   ${verdict}`,
    );
  }

  if (ENABLED.has('ls03') && ENABLED.has('ls04')) {
    out.push('\nLS-04 проти LS-03 (p95, мс; ціль — не гірше):');
    for (const size of ['small', 'large']) {
      const a = p95[`LS-03 board (${size})`];
      const b = p95[`LS-04 mine (${size})`];
      if (a !== undefined && b !== undefined) {
        out.push(
          `  ${size}: LS-03 ${a.toFixed(1)}  LS-04 ${b.toFixed(1)}  → ${b <= a ? 'ok' : 'ГІРШЕ'}`,
        );
      }
    }
  }
  if (ENABLED.has('ls05_race')) {
    const c = (code) => vals(data.metrics[`race_outcome{code:${code}}`]).count ?? 0;
    out.push(
      `\nLS-05 race: 200=${c(200)}  409=${c(409)}  422=${c(422)}  (5xx мають бути 0)`,
    );
  }
  if (ENABLED.has('ls06')) {
    out.push(
      `LS-06: створено задач за прогін: ${vals(data.metrics.tasks_created).count ?? 0}`,
    );
  }
  if (PAGE) {
    const chk = data.root_group && data.root_group.checks;
    const paged = chk && Object.keys(chk).filter((k) => k.endsWith(': paged'));
    if (paged && paged.length) {
      for (const k of paged) {
        const c = chk[k];
        out.push(
          `${k}: passes=${c.passes} fails=${c.fails}${c.fails ? '  ⚠ PAGE_LIMIT не застосовано сервером' : ''}`,
        );
      }
    }
  }
  const dropped = vals(data.metrics.dropped_iterations).count;
  if (dropped)
    out.push(
      `\n⚠ dropped_iterations: ${dropped} (генератор/сервер не встигає за цільовим RPS)`,
    );
  out.push('');
  const summaryFile = __ENV.SUMMARY || 'summary.json';
  const run = {
    sha: __ENV.GIT_SHA || 'unknown',
    rateScale: SCALE,
    pageLimit: __ENV.PAGE_LIMIT || null,
    duration: DURATION,
    finishedAt: new Date().toISOString(),
  };
  out.splice(1, 0, `коміт: ${run.sha}, RATE_SCALE=${SCALE}, DURATION=${DURATION}`);
  return {
    stdout: out.join('\n'),
    [summaryFile]: JSON.stringify({ run, ...data }, null, 2),
  };
}
