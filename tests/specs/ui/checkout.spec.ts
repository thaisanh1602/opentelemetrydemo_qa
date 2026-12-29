import { expect, test, type Page } from '@playwright/test';
import { CARDS, US_ADDRESS } from '../../data/checkout';
import { LENS_CLEANING_KIT, ROOF_BINOCULARS, SHIPPING_PER_ITEM_CENTS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { formatUsd, toCents } from '../../helpers/money';
import type { Order, Product } from '../../helpers/shopApi';
import { CartPage } from '../../pages/CartPage';
import { OrderPage } from '../../pages/OrderPage';
import { ProductPage } from '../../pages/ProductPage';

async function cartWith(page: Page, ...items: [id: string, quantity: number][]) {
  const product = new ProductPage(page);
  for (const [id, quantity] of items) {
    await product.goto(id);
    await product.addToCart(quantity);
  }
  const cart = new CartPage(page);
  await expect(cart.itemCountBadge).toHaveText(String(items.length));
  await expect(cart.placeOrderButton).toBeVisible();
  return cart;
}

test('UI-07 trang xác nhận hiển thị đúng đơn hàng', async ({ page }) => {
  const cart = await cartWith(page, [ROOF_BINOCULARS.id, 1]);

  const order: Order = await (await cart.placeOrder()).json();

  const confirmation = new OrderPage(page);
  await expect(confirmation.title).toBeVisible();
  await expect(page.getByText(order.orderId, { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('img', { name: ROOF_BINOCULARS.name })).toBeVisible();
  await expect(page.getByText('Quantity: 1', { exact: true })).toBeVisible();
  await expect(page.getByText(US_ADDRESS.streetAddress, { exact: true })).toBeVisible();
  await expect(cart.itemCountBadge).toHaveCount(0);
});

test('UI-08 đơn nhiều sản phẩm: tổng = tiền hàng + phí ship', async ({ page, request }) => {
  const kit: Product = await (await request.get(`/api/products/${LENS_CLEANING_KIT.id}`)).json();
  const shipping = SHIPPING_PER_ITEM_CENTS * 5;
  const total = ROOF_BINOCULARS.priceCents * 2 + toCents(kit.priceUsd) * 3 + shipping;
  const cart = await cartWith(page, [ROOF_BINOCULARS.id, 2], [LENS_CLEANING_KIT.id, 3]);
  await expect(cart.summary('Total')).toHaveText(formatUsd(total));

  expect((await cart.placeOrder()).status()).toBe(200);

  const confirmation = new OrderPage(page);
  await expect(confirmation.summary('Shipping:')).toHaveText(formatUsd(shipping));
  await expect(confirmation.summary('Total:')).toHaveText(formatUsd(total));
  await expect(page.getByText(/^Quantity: \d+$/)).toHaveText(['Quantity: 2', 'Quantity: 3'], { useInnerText: true });
});

test('UI-09 form không gửi đơn khi dữ liệu thiếu hoặc sai định dạng', async ({ page }) => {
  const cart = await cartWith(page, [ROOF_BINOCULARS.id, 1]);
  let submitted = 0;
  page.on('request', r => {
    if (new URL(r.url()).pathname === '/api/checkout') submitted++;
  });

  const invalidValues: [field: string, value: string][] = [
    ['email', ''],
    ['email', 'khong-phai-email'],
    ['streetAddress', ''],
    ['zipCode', ''],
    ['city', ''],
    ['state', ''],
    ['country', ''],
    ['creditCardNumber', ''],
    ['creditCardNumber', '1234'],
    ['creditCardCvv', '12'],
  ];
  for (const [name, value] of invalidValues) {
    await test.step(`${name} = "${value}"`, async () => {
      const field = cart.field(name);
      const original = await field.inputValue();
      await field.fill(value);
      await cart.placeOrderButton.click();
      // Trình duyệt chặn gửi form và chuyển con trỏ tới ô sai.
      await expect(field).toBeFocused();
      expect(await field.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
      await field.fill(original);
    });
  }
  expect(submitted).toBe(0);

  // Đối chứng: khôi phục dữ liệu đúng thì đặt được hàng.
  expect((await cart.placeOrder()).status()).toBe(200);
});

test.describe('UI-10 thẻ bị từ chối', () => {
  test('giữ nguyên giỏ hàng và ở lại trang giỏ', async ({ page }) => {
    const cart = await cartWith(page, [ROOF_BINOCULARS.id, 1]);
    await cart.field('creditCardNumber').fill(CARDS.invalidChecksum);

    expect((await cart.placeOrder()).status()).toBe(422);

    await expect(page).toHaveURL(/\/cart$/);
    expect((await cart.goto()).items).toHaveLength(1);
  });

  test('hiển thị thông báo lỗi', async ({ page }) => {
    const cart = await cartWith(page, [ROOF_BINOCULARS.id, 1]);
    await cart.field('creditCardNumber').fill(CARDS.invalidChecksum);
    expect((await cart.placeOrder()).status()).toBe(422);
    knownBug('BUG-10', 'Thẻ bị từ chối nhưng giao diện không báo gì');
    await expect(page.getByText(/could not be processed|declined|failed|error|try again/i).first()).toBeVisible({
      timeout: 5_000,
    });
  });
});

test('UI-11 danh sách tháng hết hạn đủ 12 tháng, đúng tên', async ({ page }) => {
  const cart = await cartWith(page, [ROOF_BINOCULARS.id, 1]);
  const options = cart.field('creditCardExpirationMonth').locator('option');
  await expect(options).toHaveCount(12);
  const months = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(2026, i, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }),
  );
  knownBug('BUG-09', 'Tháng 12 hiển thị là "January"');
  expect(await options.allTextContents()).toEqual(months);
});
