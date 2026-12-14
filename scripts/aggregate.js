import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const dir = process.argv[2] ?? 'results';
const prefix = process.argv[3] ?? 'baseline';
const skipFirst = process.argv.includes('--skip-first');

let files = fs
  .readdirSync(dir)
  .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
if (skipFirst) files = files.slice(1);
if (files.length === 0) {
  console.error(`Немає файлів ${dir}/${prefix}*.json`);
  process.exit(1);
}

const runs = files.map(
  (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).metrics,
);
const vals = (m) => (m && (m.values ?? m)) || {};
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
const f1 = (x) => x.toFixed(1).padStart(7);

const keys = Object.keys(runs[0]).filter((k) => k.startsWith('http_req_duration{ep:'));

console.log(`Прогонів: ${files.length} (${files.join(', ')})\n`);
console.log(
  `${'метрика'.padEnd(46)}${'p50'.padStart(7)}${'p95 avg'.padStart(8)}${'p95 min'.padStart(8)}${'p95 max'.padStart(8)}${'p95 std'.padStart(8)}${'CV%'.padStart(6)}${'p99 avg'.padStart(8)}`,
);
for (const k of keys) {
  const get = (stat) => runs.map((r) => vals(r[k])[stat]).filter((x) => x !== undefined);
  const p50 = get('med');
  const p95 = get('p(95)');
  const p99 = get('p(99)');
  if (p95.length === 0) continue;
  const cv = mean(p95) === 0 ? 0 : (std(p95) / mean(p95)) * 100;
  console.log(
    `${k.replace('http_req_duration', '').padEnd(46)}${f1(mean(p50))}${f1(mean(p95))} ${f1(Math.min(...p95))} ${f1(Math.max(...p95))} ${f1(std(p95))}${cv.toFixed(1).padStart(6)}${f1(mean(p99))}`,
  );
}
console.log(
  '\nCV% = std/avg для p95. До ~10% розкид малий; понад ~25% — числам не варто довіряти.',
);
