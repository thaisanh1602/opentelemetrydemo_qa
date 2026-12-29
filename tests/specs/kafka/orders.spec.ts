import { expect, type APIRequestContext } from '@playwright/test';
import { LENS_CLEANING_KIT, ROOF_BINOCULARS } from '../../data/products';
import { accountingOrder, docker, firstOffset, fraudDetectionSaw, isRunning, startAndWaitHealthy } from '../../helpers/docker';
import { test } from '../../helpers/flags';
import { knownBug } from '../../helpers/knownBug';
import { ShopApi, type Order } from '../../helpers/shopApi';

// Cần cấu hình Full (compose.full.yaml). Dừng/bật container nên phải chạy với 1 worker.
test.describe.configure({ timeout: 150_000 });
// Trên CI không bỏ qua, để thiếu container thì báo đỏ.
test.skip(() => !process.env.CI && (!isRunning('kafka') || !isRunning('fraud-detection')), 'Chưa chạy cấu hình có Kafka');

const productId = ROOF_BINOCULARS.id;
const CONSUMED = { timeout: 30_000 };

async function placeOrder(request: APIRequestContext) {
  const { response, ms } = await new ShopApi(request).orderAsNewUser(productId);
  expect(response.status()).toBe(200);
  return { ...((await response.json()) as Order), ms };
}

const accountingHas = (id: string) => expect.poll(() => accountingOrder(id) !== null, CONSUMED).toBe(true);
const fraudHas = (id: string) => expect.poll(() => fraudDetectionSaw(id), CONSUMED).toBe(true);

test('KF-01 đơn hàng tới accounting đúng dữ liệu và tới fraud-detection', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 2);
  await api.givenCart(userId, LENS_CLEANING_KIT.id, 1);
  const response = await api.checkout(userId);
  expect(response.status()).toBe(200);
  const order: Order = await response.json();

  await accountingHas(order.orderId);
  expect(accountingOrder(order.orderId)).toEqual({
    trackingId: order.shippingTrackingId,
    country: 'United States',
    shipping: order.shippingCost,
    items: order.items
      .map(({ cost, item }) => ({ productId: item.productId, quantity: item.quantity, cost }))
      .sort((a, b) => a.productId.localeCompare(b.productId)),
  });
  await fraudHas(order.orderId);
});

test.describe('KF-02 kafkaQueueProblems', () => {
  test('fraud-detection chậm lại, đặt hàng và accounting không bị ảnh hưởng', async ({ request, flags }) => {
    await flags.set('kafkaQueueProblems', '1sec');
    const orders = [await placeOrder(request), await placeOrder(request)];

    for (const order of orders) {
      expect(order.ms).toBeLessThan(5_000);
      await accountingHas(order.orderId);
    }
    await expect
      .poll(() => docker('logs', '--tail', '20', 'fraud-detection').includes('sleeping 1000ms'), CONSUMED)
      .toBe(true);

    await flags.restore();
    for (const order of orders) await fraudHas(order.orderId);
  });

  test('mỗi đơn vẫn chỉ tạo một bản ghi', async ({ request, flags }) => {
    await flags.set('kafkaQueueProblems', '1sec');
    const first = await placeOrder(request);
    await accountingHas(first.orderId);
    await flags.restore();
    // Chờ checkout nhận trạng thái tắt, rồi dùng hai đơn liền nhau làm đối chứng.
    await new Promise(resolve => setTimeout(resolve, 2_000));
    const second = await placeOrder(request);
    const third = await placeOrder(request);
    await fraudHas(third.orderId);
    expect(firstOffset(third.orderId) - firstOffset(second.orderId)).toBe(1);

    knownBug('BUG-16', 'Flag độ trễ làm checkout gửi thêm hàng nghìn bản sao mỗi đơn');
    expect(firstOffset(second.orderId) - firstOffset(first.orderId)).toBe(1);
  });
});

test('KF-03 kafkaConsumerDead: đơn chờ trong Kafka và được xử lý khi consumer trở lại', async ({ request, flags }) => {
  await flags.set('kafkaConsumerDead', 'on');
  await expect
    .poll(() => docker('logs', '--tail', '5', 'fraud-detection').includes('Consumer unsubscribed'), { timeout: 20_000 })
    .toBe(true);
  const order = await placeOrder(request);
  await accountingHas(order.orderId);
  expect(fraudDetectionSaw(order.orderId)).toBe(false);

  await flags.restore();
  await fraudHas(order.orderId);
});

test('KF-04 accounting ngừng: đơn được lưu khi service chạy lại', async ({ request }) => {
  docker('stop', '-t', '5', 'accounting');
  try {
    const order = await placeOrder(request);
    expect(accountingOrder(order.orderId)).toBeNull();
    docker('start', 'accounting');
    await expect.poll(() => accountingOrder(order.orderId) !== null, { timeout: 60_000 }).toBe(true);
  } finally {
    docker('start', 'accounting');
  }
});

test('KF-05 Kafka ngừng: đơn đã báo thành công không được mất', async ({ request }) => {
  let order: Order;
  docker('stop', '-t', '5', 'kafka');
  try {
    order = await placeOrder(request);
  } finally {
    await startAndWaitHealthy('kafka');
  }
  // Đối chứng: chờ tới khi đơn mới đi qua được Kafka, tức là hệ thống đã phục hồi.
  await expect
    .poll(
      async () => {
        const { orderId } = await placeOrder(request);
        await new Promise(resolve => setTimeout(resolve, 3_000));
        return accountingOrder(orderId) !== null;
      },
      { timeout: 60_000 },
    )
    .toBe(true);

  knownBug('BUG-15', 'Đơn đặt lúc Kafka ngừng bị mất dù đã báo thành công');
  await expect.poll(() => accountingOrder(order.orderId) !== null, { timeout: 15_000 }).toBe(true);
});
