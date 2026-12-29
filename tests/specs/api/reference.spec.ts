import { expect, test } from '@playwright/test';
import { US_ADDRESS } from '../../data/checkout';
import { ROOF_BINOCULARS, SHIPPING_PER_ITEM_CENTS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { toCents } from '../../helpers/money';

test('API-11a phí ship tính theo số lượng', async ({ request }) => {
  const response = await request.get('/api/shipping', {
    params: {
      itemList: JSON.stringify([{ productId: ROOF_BINOCULARS.id, quantity: 3 }]),
      currencyCode: 'USD',
      address: JSON.stringify(US_ADDRESS),
    },
  });
  expect(response.status()).toBe(200);
  expect(toCents(await response.json())).toBe(SHIPPING_PER_ITEM_CENTS * 3);
});

for (const [label, params] of [
  ['thiếu tham số', {}],
  ['JSON sai', { itemList: 'abc', address: 'xyz' }],
] as [string, Record<string, string>][]) {
  test(`API-11b phí ship ${label} trả 400`, async ({ request }) => {
    knownBug('BUG-07', 'Tham số shipping sai trả 500');
    expect((await request.get('/api/shipping', { params })).status()).toBe(400);
  });
}

test('API-12 danh sách tiền tệ', async ({ request }) => {
  const response = await request.get('/api/currency');
  expect(response.status()).toBe(200);
  const codes: string[] = await response.json();
  expect(codes).toEqual(expect.arrayContaining(['USD', 'EUR', 'JPY']));
  expect(new Set(codes).size).toBe(codes.length);
  for (const code of codes) expect(code).toMatch(/^[A-Z]{3}$/);
});

test('API-12b quảng cáo có nội dung và liên kết sản phẩm', async ({ request }) => {
  const response = await request.get('/api/data', { params: { contextKeys: 'telescopes' } });
  expect(response.status()).toBe(200);
  const ads: { redirectUrl: string; text: string }[] = await response.json();
  expect(ads.length).toBeGreaterThan(0);
  for (const ad of ads) {
    expect(ad.redirectUrl).toMatch(/^\/product\/[A-Z0-9]{10}$/);
    expect(ad.text).toMatch(/\S/);
  }
});

const unsupported: Record<string, string[]> = {
  '/api/products': ['POST', 'PUT', 'DELETE'],
  [`/api/products/${ROOF_BINOCULARS.id}`]: ['POST', 'PUT', 'DELETE'],
  '/api/cart': ['PUT', 'PATCH'],
  '/api/checkout': ['GET', 'PUT', 'DELETE'],
  '/api/shipping': ['POST', 'DELETE'],
  '/api/currency': ['POST', 'DELETE'],
  '/api/data': ['POST', 'DELETE'],
  '/api/recommendations': ['POST', 'DELETE'],
};

for (const [path, methods] of Object.entries(unsupported)) {
  test(`API-15 ${path} trả 405 cho ${methods.join(', ')}`, async ({ request }) => {
    for (const method of methods) {
      expect((await request.fetch(path, { method })).status(), method).toBe(405);
    }
  });
}
