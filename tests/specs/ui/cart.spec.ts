import { expect, test } from '@playwright/test';
import { ROOF_BINOCULARS, SHIPPING_PER_ITEM_CENTS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { formatUsd } from '../../helpers/money';
import { CartPage } from '../../pages/CartPage';
import { ProductPage } from '../../pages/ProductPage';

const { id, name, priceCents } = ROOF_BINOCULARS;

test('UI-03 giỏ hàng còn nguyên sau khi tải lại trang', async ({ page }) => {
  const cart = new CartPage(page);
  const product = new ProductPage(page);
  await product.goto(id);
  await product.addToCart(3);
  await expect(cart.line(name).quantity).toHaveValue('3');

  await page.reload();

  await expect(cart.line(name).quantity).toHaveValue('3');
  await expect(cart.itemCountBadge).toHaveText('1');
});

test('UI-04 tăng, giảm số lượng cập nhật đúng tiền', async ({ page }) => {
  const cart = new CartPage(page);
  const product = new ProductPage(page);
  await product.goto(id);
  await product.addToCart(1);

  for (const quantity of [5, 2]) {
    await cart.line(name).quantity.selectOption(String(quantity));
    await expect(cart.line(name).quantity).toHaveValue(String(quantity));
    await expect(cart.line(name).unitPrice).toHaveText(formatUsd(priceCents));
    await expect(cart.line(name).total).toHaveText(formatUsd(priceCents * quantity));
    await expect(cart.summary('Shipping')).toHaveText(formatUsd(SHIPPING_PER_ITEM_CENTS * quantity));
    await expect(cart.summary('Total')).toHaveText(formatUsd((priceCents + SHIPPING_PER_ITEM_CENTS) * quantity));
  }
});

test('UI-05 Empty Cart xóa hết giỏ hàng', async ({ page }) => {
  const cart = new CartPage(page);
  const product = new ProductPage(page);
  await product.goto(id);
  await product.addToCart(1);
  await expect(cart.item(name)).toBeVisible();

  await cart.empty();

  await expect(cart.emptyMessage).toBeVisible();
  await expect(cart.itemCountBadge).toHaveCount(0);
  expect((await cart.goto()).items).toEqual([]);
});

test('UI-12 thêm hàng khi giỏ còn đang tải vẫn hiện đúng sản phẩm', async ({ page }) => {
  const cart = new CartPage(page);
  const product = new ProductPage(page);
  // Làm chậm phản hồi đọc giỏ để tái hiện ổn định trường hợp mạng chậm.
  await page.route('**/api/cart?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await new Promise(resolve => setTimeout(resolve, 3_000));
    await route.fulfill({ response });
  });
  await page.goto(`/product/${id}`);
  const added = page.waitForResponse(r => r.url().includes('/api/cart') && r.request().method() === 'POST');
  await product.addToCart(1);
  // Máy chủ đã lưu sản phẩm, nên nếu giao diện không hiện thì lỗi nằm ở giao diện.
  expect((await (await added).json()).items).toEqual([{ productId: id, quantity: 1 }]);

  knownBug('BUG-11', 'Giỏ hàng hiện dữ liệu cũ nếu thêm hàng khi giỏ đang tải');
  await expect(cart.itemCountBadge).toHaveText('1', { timeout: 10_000 });
});
