// Đo baseline (5 người dùng, 3 lần, lấy trung vị) rồi tăng tải 10, 20, 50.
// Dừng tăng khi tỷ lệ lỗi vượt 1%. Kết quả lưu ở perf/results/.
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import path from 'node:path';

const dir = import.meta.dirname;
const K6 = 'grafana/k6:2.4.0';
const MIN_FREE_GB = 2;
// Demo và k6 đều chạy trong máy ảo Docker nên RAM còn lại ở đó mới quyết định kết quả.
const vmFreeGb = Number(
  execFileSync('docker', ['run', '--rm', '--entrypoint', 'free', K6, '-m'], { encoding: 'utf8' }).match(/Mem:.*?(\d+)\s*$/m)[1],
) / 1024;
const hostFreeGb = freemem() / 2 ** 30;
if (vmFreeGb < MIN_FREE_GB && !process.argv.includes('--force')) {
  console.error(`Máy ảo Docker còn ${vmFreeGb.toFixed(1)} GB RAM, cần ít nhất ${MIN_FREE_GB} GB. Dùng --force để bỏ qua.`);
  process.exit(2);
}

function measure(vus, duration = '60s') {
  const { stdout, stderr, status } = spawnSync(
    'docker',
    ['run', '--rm', '--network', 'opentelemetry-demo', '--memory', '512m', '-v', `${dir}:/perf:ro`,
      '-e', `VUS=${vus}`, '-e', `DURATION=${duration}`, K6, 'run', '--quiet', '/perf/shop.js'],
    { encoding: 'utf8' },
  );
  // Mã 99 nghĩa là vượt ngưỡng; kết quả vẫn dùng được.
  if (status !== 0 && status !== 99) throw new Error(`k6 lỗi (${status}): ${stderr}`);
  const result = { vus, thresholdsMet: status === 0, ...JSON.parse(stdout) };
  const ms = g => (g ? Math.round(g.p95) : '-');
  console.log(`${vus} VU: ${result.rps.toFixed(1)} req/s, lỗi ${(result.errorRate * 100).toFixed(2)}%, p95 duyệt ${ms(result.browse)} ms, giỏ ${ms(result.cart)} ms, checkout ${ms(result.checkout)} ms`);
  return result;
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const otherContainers = execFileSync('docker', ['ps', '--format', '{{.Names}} {{.Label "com.docker.compose.project"}}'], { encoding: 'utf8' })
  .trim().split('\n').filter(l => !l.endsWith(' otel-demo')).length;
console.log(`RAM trống: máy ảo Docker ${vmFreeGb.toFixed(1)} GB, Windows ${hostFreeGb.toFixed(1)} GB; ${otherContainers} container khác đang chạy`);

console.log('Làm nóng (không tính):');
measure(5, '30s');
const baselineRuns = [1, 2, 3].map(() => measure(5));
const baseline = Object.fromEntries(['browse', 'cart', 'checkout'].map(g => [g, Math.round(median(baselineRuns.map(r => r[g].p95)))]));
console.log('Baseline p95 (ms):', baseline);

const steps = [];
for (const vus of [10, 20, 50]) {
  const result = measure(vus);
  steps.push(result);
  if (result.errorRate > 0.01) break;
}

mkdirSync(path.join(dir, 'results'), { recursive: true });
const file = path.join(dir, 'results', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ vmFreeGb, hostFreeGb, otherContainers, baseline, baselineRuns, steps }, null, 2));
console.log(`Đã lưu ${file}`);

if (baselineRuns.some(r => !r.thresholdsMet)) {
  console.error('KHÔNG ĐẠT: có lần đo baseline vượt ngưỡng trong shop.js.');
  process.exitCode = 1;
}
