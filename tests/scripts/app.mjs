// Dựng và dừng OpenTelemetry Demo.
// Cách dùng: node scripts/app.mjs core|kafka|telemetry|reset-flags|down [--default-limits]
// --default-limits: giữ giới hạn RAM gốc của demo (chậm, xem BUG-18).
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const VERSION = '3.2.0';
const REPO = 'https://github.com/open-telemetry/opentelemetry-demo.git';
const URL = 'http://localhost:8090';
const root = path.resolve(import.meta.dirname, '../..');

const KAFKA = ['kafka', 'accounting', 'fraud-detection'];
const OBSERVABILITY = ['jaeger', 'opensearch', 'prometheus', 'opamp-server'];
const MODES = {
  core: null,
  kafka: { file: 'app/compose.full.yaml', services: [...KAFKA, 'checkout', 'otel-collector'] },
  telemetry: { file: 'app/compose.observability.yaml', services: [...OBSERVABILITY, 'otel-collector'] },
};

const [mode, ...options] = process.argv.slice(2);
const defaultLimits = options.includes('--default-limits');
const unknown = options.filter(o => o !== '--default-limits');
if (!(mode in MODES || mode === 'down' || mode === 'reset-flags') || unknown.length) {
  console.error('Cách dùng: node scripts/app.mjs core|kafka|telemetry|reset-flags|down [--default-limits]');
  process.exit(2);
}

function run(command, args) {
  const { status, error } = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    // Tải quá nhiều image cùng lúc dễ gặp "TLS handshake timeout".
    env: { COMPOSE_PARALLEL_LIMIT: '4', ...process.env },
  });
  if (error) throw error;
  return status === 0;
}

function must(command, args) {
  if (!run(command, args)) {
    console.error(`Lệnh thất bại: ${command} ${args.join(' ')}`);
    process.exit(1);
  }
}

const compose = (files, ...args) => [
  'compose', '--env-file', 'app/.env', '--env-file', 'config/demo.env', ...files.flatMap(f => ['-f', f]), ...args,
];

async function up(files, services = []) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (run('docker', compose(files, 'up', '-d', '--no-build', ...services))) return;
    if (attempt < 3) {
      console.error(`Khởi chạy lỗi, thử lại lần ${attempt + 1}/3...`);
      await sleep(5_000);
    }
  }
  console.error('Không khởi chạy được. Xem lỗi của Docker ở trên.');
  process.exit(1);
}

function collectorIp() {
  const format = '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}';
  return spawnSync('docker', ['inspect', '-f', format, 'otel-collector'], { encoding: 'utf8' }).stdout.trim();
}

async function waitUntil(what, check) {
  const deadline = Date.now() + 180_000;
  let last;
  while (Date.now() < deadline) {
    try {
      const status = await check();
      if (status === 200) return;
      last = `HTTP ${status}`;
    } catch (error) {
      last = error.cause?.code ?? error.message;
    }
    await sleep(2_000);
  }
  console.error(`${what} chưa sẵn sàng sau 3 phút (${last}).`);
  process.exit(1);
}

async function call(route, body) {
  const response = await fetch(URL + route, {
    signal: AbortSignal.timeout(10_000),
    ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  await response.arrayBuffer();
  return response.status;
}

const waitFor = route => waitUntil(URL + route, () => call(route));

/** Đặt thử một đơn: đi qua hầu hết service nên cho biết cả hệ thống đã nối lại với nhau. */
async function placeOrder() {
  const userId = `app-ready-${randomUUID()}`;
  const added = await call('/api/cart', { userId, item: { productId: '2ZYFJ3GM2N', quantity: 1 } });
  if (added !== 200) return added;
  return call('/api/checkout', {
    userId,
    userCurrency: 'USD',
    email: 'test@example.com',
    address: { streetAddress: '1 Main St', city: 'Mountain View', state: 'CA', country: 'United States', zipCode: '94043' },
    creditCard: {
      creditCardNumber: '4432-8015-6152-0454',
      creditCardCvv: 672,
      creditCardExpirationYear: new Date().getFullYear() + 2,
      creditCardExpirationMonth: 1,
    },
  });
}

if (!existsSync(path.join(root, 'app'))) {
  if (mode === 'down' || mode === 'reset-flags') {
    console.log('Chưa có thư mục app/, không có gì để làm.');
    process.exit(0);
  }
  // Giữ xuống dòng LF để script chạy trong container không lỗi trên Windows.
  must('git', ['clone', '--depth', '1', '--branch', VERSION, '-c', 'core.autocrlf=input', '-c', 'advice.detachedHead=false', REPO, 'app']);
}

if (mode === 'down') {
  must('docker', compose(['app/compose.yaml', 'app/compose.full.yaml', 'app/compose.observability.yaml'], 'down'));
} else if (mode === 'reset-flags') {
  must('git', ['-C', 'app', 'checkout', '--', 'src/flagd/demo.flagd.json']);
  must('docker', ['restart', 'flagd-ui', 'flagd']);
  await waitFor('/feature/api/read');
  console.log('Đã trả mọi flag về mặc định.');
} else {
  const core = ['app/compose.yaml', ...(defaultLimits ? [] : ['config/compose.memory.yaml'])];
  const all = ['app/compose.yaml', 'app/compose.full.yaml', 'app/compose.observability.yaml'];
  // Dừng phần chỉ thuộc chế độ khác để tiết kiệm RAM; phần chưa tạo thì compose bỏ qua.
  must('docker', compose(all, 'stop', ...OBSERVABILITY));
  // Kafka phải tạo mới: fraud-detection tắt mà không rời nhóm, nên nếu giữ Kafka cũ thì phải chờ 45 giây mới nhận đơn.
  must('docker', compose(all, 'rm', '--stop', '--force', '--volumes', ...KAFKA));
  const previousIp = collectorIp();
  await up(core);
  const extra = MODES[mode];
  if (extra) await up(['app/compose.yaml', extra.file, ...core.slice(1)], extra.services);
  // Bộ tạo tải làm nhiễu kết quả test và tốn RAM.
  must('docker', compose(core, 'stop', 'load-generator'));
  // Hai service này còn gọi IP cũ của collector khoảng 100 giây; trong lúc đó quote bị treo (BUG-19).
  if (previousIp && previousIp !== collectorIp()) must('docker', compose(core, 'restart', 'quote', 'currency'));
  await waitFor('/api/products');
  await waitFor('/api/currency');
  await waitUntil('Đặt hàng', placeOrder);
  await waitFor('/feature/api/read');
  console.log(`Đã sẵn sàng (${mode}): ${URL}`);
}
