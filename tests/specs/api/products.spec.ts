import { expect, test } from '@playwright/test';
import { PRODUCT_COUNT, ROOF_BINOCULARS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { toCents } from '../../helpers/money';
import type { Product } from '../../helpers/shopApi';

test('API-01 danh sách sản phẩm đúng schema', async ({ request }) => {
  const response = await request.get('/api/products');
  expect(response.status()).toBe(200);
  const products: Product[] = await response.json();

  expect(products).toHaveLength(PRODUCT_COUNT);
  expect(new Set(products.map(p => p.id)).size).toBe(PRODUCT_COUNT);
  for (const product of products) {
    expect(product).toEqual({
      id: expect.stringMatching(/^[A-Z0-9]{10}$/),
      name: expect.stringMatching(/\S/),
      description: expect.stringMatching(/\S/),
      picture: expect.stringMatching(/\.jpg$/),
      priceUsd: { currencyCode: 'USD', units: expect.any(Number), nanos: expect.any(Number) },
      categories: expect.any(Array),
    });
    expect(toCents(product.priceUsd)).toBeGreaterThan(0);
  }
});

test('API-02 chi tiết sản phẩm đúng ID và giá', async ({ request }) => {
  const response = await request.get(`/api/products/${ROOF_BINOCULARS.id}`);
  expect(response.status()).toBe(200);
  const product: Product = await response.json();
  expect(product).toMatchObject({ id: ROOF_BINOCULARS.id, name: ROOF_BINOCULARS.name });
  expect(toCents(product.priceUsd)).toBe(ROOF_BINOCULARS.priceCents);
});

test('API-03 sản phẩm không tồn tại trả 404', async ({ request }) => {
  knownBug('BUG-03', 'Sản phẩm không tồn tại trả 500');
  expect((await request.get('/api/products/KHONGTONTAI')).status()).toBe(404);
});

test('API-14 gợi ý sản phẩm: 1 đến 4 sản phẩm, không gồm sản phẩm đang xem', async ({ request }) => {
  const response = await request.get('/api/recommendations', {
    params: { productIds: ROOF_BINOCULARS.id, sessionId: 'api-test', currencyCode: 'USD' },
  });
  expect(response.status()).toBe(200);
  const ids = ((await response.json()) as Product[]).map(p => p.id);
  expect(ids.length).toBeGreaterThanOrEqual(1);
  expect(ids.length).toBeLessThanOrEqual(4);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).not.toContain(ROOF_BINOCULARS.id);
});
