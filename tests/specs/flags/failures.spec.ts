import { execFileSync } from 'node:child_process';
import { expect } from '@playwright/test';
import { ROOF_BINOCULARS } from '../../data/products';
import { FAILING_PRODUCT, test } from '../../helpers/flags';
import { knownBug } from '../../helpers/knownBug';
import { ShopApi } from '../../helpers/shopApi';
import { CartPage } from '../../pages/CartPage';
import { HomePage } from '../../pages/HomePage';
import { OrderPage } from '../../pages/OrderPage';
import { ProductPage } from '../../pages/ProductPage';

// Flag áp dụng cho toàn hệ thống nên nhóm này phải chạy với 1 worker.
test.describe.configure({ timeout: 90_000 });

const productId = ROOF_BINOCULARS.id;

test('FF-01 paymentFailure: báo thanh toán thất bại, tắt flag thì mua lại được', async ({ request, flags }) => {
  const api = new ShopApi(request);
  await flags.set('paymentFailure', '100%');
  await expect.poll(async () => (await api.orderAsNewUser(productId)).status, { timeout: 20_000 }).toBe(422);

  const order = await api.orderAsNewUser(productId);
  expect(order.status).toBe(422);
  expect(await order.response.json()).toMatchObject({ code: 'PAYMENT_FAILED' });
  expect(await api.cartItems(order.userId)).toEqual([{ productId, quantity: 1 }]);

  await flags.restore();
  await expect.poll(async () => (await api.checkout(order.userId)).status(), { timeout: 20_000 }).toBe(200);
});

test('FF-02 paymentUnreachable: trả 500, không báo nhầm là thẻ bị từ chối', async ({ request, flags }) => {
  const api = new ShopApi(request);
  await flags.set('paymentUnreachable', 'on');
  await expect.poll(async () => (await api.orderAsNewUser(productId)).status, { timeout: 30_000 }).toBe(500);

  const order = await api.orderAsNewUser(productId);
  expect(order.status).toBe(500);
  expect(await order.response.json()).toEqual({ error: expect.stringMatching(/\S/) });
  expect(await api.cartItems(order.userId)).toEqual([{ productId, quantity: 1 }]);
});

test.describe('FF-03 productCatalogFailure', () => {
  test.beforeEach(async ({ request, flags }) => {
    await flags.set('productCatalogFailure', 'on');
    await expect
      .poll(async () => (await request.get(`/api/products/${FAILING_PRODUCT}`)).status(), { timeout: 20_000 })
      .toBe(500);
  });

  test('chỉ một sản phẩm lỗi, sản phẩm khác vẫn mua được', async ({ request }) => {
    const api = new ShopApi(request);
    expect((await request.get('/api/products')).status()).toBe(200);
    expect((await request.get(`/api/products/${productId}`)).status()).toBe(200);
    expect((await api.orderAsNewUser(productId)).status).toBe(200);

    const failed = await api.orderAsNewUser(FAILING_PRODUCT);
    expect(failed.status).toBe(500);
    expect(await failed.response.json()).not.toHaveProperty('code');
  });

  test('gợi ý vẫn hiện các sản phẩm còn lại', async ({ request }) => {
    const statuses: number[] = [];
    // Gợi ý được chọn ngẫu nhiên nên gọi nhiều lần để chắc chắn gặp sản phẩm lỗi.
    for (let i = 0; i < 20; i++) {
      const params = { productIds: productId, sessionId: 'flag-test', currencyCode: 'USD' };
      statuses.push((await request.get('/api/recommendations', { params })).status());
    }
    knownBug('BUG-12', 'Một sản phẩm lỗi làm hỏng cả mục gợi ý');
    expect(statuses.filter(s => s !== 200)).toEqual([]);
  });
});

test('FF-04 cartFailure: khách bị trừ tiền thì phải nhận được xác nhận đơn', async ({ request, flags }) => {
  test.skip(!!process.env.BASE_URL, 'Cần đọc log container payment trên máy này');
  const api = new ShopApi(request);
  const charges = () =>
    execFileSync('docker', ['logs', 'payment'], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('Transaction complete').length - 1;
  await flags.set('cartFailure', '100%');
  // Khi flag có hiệu lực, thao tác xóa giỏ không còn trả về nhanh.
  const emptiesQuickly = () =>
    request.delete('/api/cart', { data: { userId: api.newUserId() }, timeout: 3_000 }).then(r => r.ok(), () => false);
  await expect.poll(emptiesQuickly, { timeout: 20_000 }).toBe(false);

  const before = charges();
  const { response } = await api.orderAsNewUser(productId);
  expect(charges() - before).toBe(1);

  knownBug('BUG-13', 'Đã trừ tiền và giao hàng nhưng khách nhận lỗi 504');
  expect(response.status()).toBe(200);
});

test('FF-05 adFailure: quảng cáo hỏng không cản trở mua hàng', async ({ page, request, flags }) => {
  await flags.set('adFailure', 'on');
  // Flag chỉ làm lỗi khoảng 1/10 lượt gọi, nên gọi tới khi gặp lỗi để biết nó đã có hiệu lực.
  await expect
    .poll(async () => (await request.get('/api/data', { params: { contextKeys: 'telescopes' } })).status(), {
      timeout: 40_000,
      intervals: [50],
    })
    .toBe(500);
  // Trên giao diện, cho mọi lượt gọi quảng cáo đều lỗi để kết quả không phụ thuộc ngẫu nhiên.
  let failedAds = 0;
  await page.route('**/api/data*', route => {
    failedAds++;
    return route.fulfill({ status: 500, body: 'Internal Server Error' });
  });
  const product = new ProductPage(page);
  const cart = new CartPage(page);

  await product.goto(productId);
  await product.addToCart();
  await expect(cart.item(ROOF_BINOCULARS.name)).toBeVisible();
  expect((await cart.placeOrder()).status()).toBe(200);
  await expect(new OrderPage(page).title).toBeVisible();
  expect(failedAds).toBeGreaterThan(0);
});

test('FF-06 imageSlowLoad: ảnh chậm nhưng vẫn mở được sản phẩm và thêm vào giỏ', async ({ page, flags }) => {
  await flags.set('imageSlowLoad', '10sec');
  const slowImage = (url: string, headers: Record<string, string>) =>
    url.includes('/images/products/') && headers['x-envoy-fault-delay-request'] === '10000';
  let finished = 0;
  page.on('response', r => {
    if (slowImage(r.url(), r.request().headers())) finished++;
  });
  const requested = page.waitForRequest(r => slowImage(r.url(), r.headers()));
  const home = new HomePage(page);
  const product = new ProductPage(page);
  const cart = new CartPage(page);

  await home.goto();
  await requested;
  await expect(home.productCards).toHaveCount(10);
  await home.openProduct(ROOF_BINOCULARS.name);
  knownBug('BUG-14', 'Ảnh chậm chiếm hết kết nối, trang tiếp theo không tải được');
  // Ảnh chậm 10 giây, nên 7 giây đủ phân biệt "tải ngay" với "phải chờ ảnh xong".
  await expect(product.name).toHaveText(ROOF_BINOCULARS.name, { timeout: 7_000 });
  // Người dùng đi tiếp được trong khi chưa ảnh chậm nào tải xong.
  expect(finished).toBe(0);
  await product.addToCart();
  await expect(cart.itemCountBadge).toHaveText('1');
});

test('FF-07 intlShippingSlowdown: chỉ địa chỉ ngoài Mỹ bị chậm', async ({ request, flags }) => {
  const api = new ShopApi(request);
  await flags.set('intlShippingSlowdown', '5sec');
  await expect
    .poll(async () => (await api.orderAsNewUser(productId, { country: 'Vietnam' })).ms, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(5_000);

  const abroad = await api.orderAsNewUser(productId, { country: 'Vietnam' });
  expect(abroad.status).toBe(200);
  expect(abroad.ms).toBeGreaterThanOrEqual(5_000);

  const domestic = await api.orderAsNewUser(productId);
  expect(domestic.status).toBe(200);
  expect(domestic.ms).toBeLessThan(5_000);
});
