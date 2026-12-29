import { expect, test } from '@playwright/test';
import { CARDS } from '../../data/checkout';
import { ROOF_BINOCULARS, SHIPPING_PER_ITEM_CENTS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { toCents } from '../../helpers/money';
import { ShopApi, type CheckoutOptions, type Order } from '../../helpers/shopApi';

const productId = ROOF_BINOCULARS.id;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const monthFromNow = (offset: number) => {
  const now = new Date();
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
};

const accepted: [string, CheckoutOptions][] = [
  ['Visa', { card: CARDS.visa }],
  ['Visa không có dấu gạch', { card: CARDS.visa.replaceAll('-', '') }],
  ['Mastercard', { card: CARDS.mastercard }],
  ['thẻ hết hạn đúng tháng này', { expiry: monthFromNow(0) }],
];

for (const [label, options] of accepted) {
  test(`API-08 đặt hàng bằng ${label}`, async ({ request }) => {
    const api = new ShopApi(request);
    const userId = api.newUserId();
    await api.givenCart(userId, productId, 2);

    const response = await api.checkout(userId, options);

    expect(response.status()).toBe(200);
    const order: Order = await response.json();
    expect(order.orderId).toMatch(UUID);
    expect(order.shippingTrackingId).toMatch(UUID);
    expect(toCents(order.shippingCost)).toBe(SHIPPING_PER_ITEM_CENTS * 2);
    expect(order.items).toHaveLength(1);
    expect(order.items[0].item).toMatchObject({ productId, quantity: 2 });
    expect(toCents(order.items[0].cost)).toBe(ROOF_BINOCULARS.priceCents);
    expect(await api.cartItems(userId)).toEqual([]);
  });
}

test('API-08b đơn giá trong đơn khớp chính xác giá niêm yết', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 1);
  const response = await api.checkout(userId);
  expect(response.status()).toBe(200);
  const order: Order = await response.json();
  knownBug('BUG-02', 'Đơn giá bị cắt phần lẻ khi quy đổi USD sang USD');
  expect(order.items[0].cost).toEqual({ currencyCode: 'USD', units: 209, nanos: 950_000_000 });
});

const declined: [string, CheckoutOptions][] = [
  ['sai số', { card: CARDS.invalidChecksum }],
  ['Amex', { card: CARDS.amex }],
  ['hết hạn tháng trước', { expiry: monthFromNow(-1) }],
];

for (const [label, options] of declined) {
  test(`API-09 từ chối thẻ ${label} và giữ nguyên giỏ`, async ({ request }) => {
    const api = new ShopApi(request);
    const userId = api.newUserId();
    await api.givenCart(userId, productId, 1);

    const response = await api.checkout(userId, options);

    expect(response.status()).toBe(422);
    expect(await response.json()).toEqual({ code: 'PAYMENT_FAILED', error: expect.stringMatching(/\S/) });
    expect(await api.cartItems(userId)).toEqual([{ productId, quantity: 1 }]);
  });
}

test('API-10a giỏ trống không đặt được hàng', async ({ request }) => {
  const api = new ShopApi(request);
  expect((await api.checkout(api.newUserId())).ok()).toBe(false);
});

test('API-10b giỏ trống trả lỗi 4xx, không phải lỗi máy chủ', async ({ request }) => {
  const api = new ShopApi(request);
  knownBug('BUG-08', 'Đặt hàng với giỏ trống trả 500');
  const status = (await api.checkout(api.newUserId())).status();
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
});
