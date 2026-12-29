import { expect, test } from '@playwright/test';
import { ROOF_BINOCULARS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { ShopApi } from '../../helpers/shopApi';

const productId = ROOF_BINOCULARS.id;

test('API-04a thêm cùng sản phẩm hai lần thì cộng dồn', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 1);
  await api.givenCart(userId, productId, 2);
  expect(await api.cartItems(userId)).toEqual([{ productId, quantity: 3 }]);
});

test('API-04b số lượng âm làm giảm hàng đã có trong giỏ', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 3);
  await api.givenCart(userId, productId, -1);
  expect(await api.cartItems(userId)).toEqual([{ productId, quantity: 2 }]);
});

test('API-05 xóa giỏ hàng', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 1);
  expect((await request.delete('/api/cart', { data: { userId } })).status()).toBe(204);
  expect(await api.cartItems(userId)).toEqual([]);
});

for (const quantity of [0, -3]) {
  test(`API-06 giỏ trống từ chối số lượng ${quantity}`, async ({ request }) => {
    const api = new ShopApi(request);
    knownBug('BUG-05', 'Giỏ hàng nhận số lượng 0 hoặc âm');
    expect((await api.addToCart(api.newUserId(), productId, quantity)).status()).toBe(400);
  });
}

test('API-07a thiếu item trả 400', async ({ request }) => {
  const api = new ShopApi(request);
  knownBug('BUG-06', 'Thiếu trường bắt buộc không bị báo 400');
  expect((await request.post('/api/cart', { data: { userId: api.newUserId() } })).status()).toBe(400);
});

test('API-07b thiếu userId trả 400', async ({ request }) => {
  knownBug('BUG-06', 'Thiếu userId thì dùng chung giỏ "undefined"');
  const response = await request.post('/api/cart', { data: { item: { productId, quantity: 1 } } });
  // Dọn giỏ dùng chung do lỗi này tạo ra.
  await request.delete('/api/cart', { data: { userId: 'undefined' } });
  expect(response.status()).toBe(400);
});

test('API-07c thêm sản phẩm không tồn tại không làm hỏng giỏ', async ({ request }) => {
  const api = new ShopApi(request);
  const userId = api.newUserId();
  await api.givenCart(userId, productId, 1);
  await api.addToCart(userId, 'KHONGTONTAI', 1);
  knownBug('BUG-04', 'Sản phẩm không tồn tại làm giỏ hàng trả 500');
  expect((await api.getCart(userId)).status()).toBe(200);
});
