import { expect } from '@playwright/test';
import { CARDS } from '../../data/checkout';
import { ROOF_BINOCULARS } from '../../data/products';
import { docker, isRunning } from '../../helpers/docker';
import { test } from '../../helpers/flags';
import { knownBug } from '../../helpers/knownBug';
import { ShopApi } from '../../helpers/shopApi';
import { STATUS_ERROR, Telemetry, attribute } from '../../helpers/telemetry';

// Cần Jaeger và OpenSearch (compose.observability.yaml). Dùng flag nên phải chạy với 1 worker.
test.describe.configure({ timeout: 150_000 });
// Trên CI không bỏ qua, để thiếu container thì báo đỏ.
test.skip(() => !process.env.CI && (!isRunning('jaeger') || !isRunning('opensearch')), 'Chưa chạy cấu hình có Jaeger và OpenSearch');

const ORDER_SERVICES = ['frontend-proxy', 'frontend', 'checkout', 'cart', 'product-catalog', 'currency', 'shipping', 'quote', 'payment', 'email'];

test('TL-01 một đơn hàng tạo một trace liền mạch qua mọi service', async ({ request }) => {
  const telemetry = new Telemetry(request);
  const order = await new ShopApi(request).orderAsNewUser(ROOF_BINOCULARS.id);
  expect(order.status).toBe(200);
  const { orderId } = await order.response.json();

  const { spans } = await telemetry.trace(await telemetry.checkoutTraceId(order.userId), ORDER_SERVICES);

  const ids = new Set(spans.map(s => s.spanId));
  expect(spans.filter(s => !s.parentSpanId).map(s => s.service), 'chỉ một span gốc').toEqual(['frontend-proxy']);
  expect(spans.filter(s => s.parentSpanId && !ids.has(s.parentSpanId)), 'không có span mất cha').toEqual([]);
  expect(spans.filter(s => s.status?.code === STATUS_ERROR), 'không có span lỗi').toEqual([]);
  const placeOrder = spans.find(s => s.service === 'checkout' && attribute(s, 'demo.order.id'));
  expect(attribute(placeOrder!, 'demo.order.id')).toBe(orderId);
});

test('TL-02 thanh toán lỗi hiện trong trace và tra được log theo trace ID', async ({ request }) => {
  const telemetry = new Telemetry(request);
  const order = await new ShopApi(request).orderAsNewUser(ROOF_BINOCULARS.id, { card: CARDS.invalidChecksum });
  expect(order.status).toBe(422);

  const traceId = await telemetry.checkoutTraceId(order.userId);
  const { spans } = await telemetry.trace(traceId, ['frontend', 'checkout', 'payment']);

  const failed = spans.filter(s => s.status?.code === STATUS_ERROR);
  expect([...new Set(failed.map(s => s.service))]).toEqual(expect.arrayContaining(['frontend', 'checkout', 'payment']));
  expect(failed.find(s => s.service === 'payment')?.status?.message).toBe('Credit card info is invalid.');
  await expect
    .poll(async () => (await telemetry.logs(traceId)).map(l => String(l.body)).join('\n'), { timeout: 40_000 })
    .toContain('failed to charge card');
});

test.describe('TL-03 dữ liệu nhạy cảm bị che khi bật emitRawPii', () => {
  const formats: [label: string, card: string, bug: boolean][] = [
    ['có dấu gạch', CARDS.visa, false],
    ['viết liền', CARDS.visa.replaceAll('-', ''), true],
  ];

  for (const [label, card, bug] of formats) {
    test(`số thẻ ${label}`, async ({ request, flags }) => {
      const telemetry = new Telemetry(request);
      await flags.set('emitRawPii', 'on');
      const order = await new ShopApi(request).orderAsNewUser(ROOF_BINOCULARS.id, { card });
      expect(order.status).toBe(200);
      const { spans, raw } = await telemetry.trace(await telemetry.checkoutTraceId(order.userId), ['checkout', 'payment']);

      // user.hash chỉ có khi email đã được phát ra rồi che, nên chứng tỏ flag đã có hiệu lực.
      expect(spans.some(s => attribute(s, 'user.hash'))).toBe(true);
      expect(raw).not.toContain('test@example.com');
      expect(spans.filter(s => attribute(s, 'demo.payment.card_cvv'))).toEqual([]);
      expect(await telemetry.logs(card)).toEqual([]);

      const cards = spans.map(s => attribute(s, 'demo.payment.card_number')).filter(Boolean);
      expect(cards.length).toBeGreaterThan(0);
      if (bug) knownBug('BUG-17', 'Số thẻ viết liền lộ nguyên vẹn trong trace');
      for (const value of cards) expect(value).toMatch(/^[*-]+0454$/);
    });
  }
});

// Để cuối file: test này dừng otel-collector.
test('TL-05 đặt hàng vẫn được khi otel-collector ngừng', async ({ request }) => {
  const api = new ShopApi(request);
  expect((await api.orderAsNewUser(ROOF_BINOCULARS.id)).status).toBe(200);

  docker('stop', '-t', '5', 'otel-collector');
  const statuses: number[] = [];
  try {
    // quote bị treo theo từng đợt gửi telemetry nên phải đặt liên tục một lúc.
    const end = Date.now() + 30_000;
    while (Date.now() < end) {
      statuses.push((await api.orderAsNewUser(ROOF_BINOCULARS.id)).status);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  } finally {
    docker('start', 'otel-collector');
  }
  knownBug('BUG-19', 'Mất otel-collector làm quote bị treo, không đặt hàng được');
  expect(statuses.filter(status => status !== 200)).toEqual([]);
});
