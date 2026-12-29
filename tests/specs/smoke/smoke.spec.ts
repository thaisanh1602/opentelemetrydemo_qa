import { expect, test } from '@playwright/test';
import { PRODUCT_COUNT, ROOF_BINOCULARS, SHIPPING_PER_ITEM_CENTS } from '../../data/products';
import { formatUsd, toCents, type Money } from '../../helpers/money';
import { CartPage } from '../../pages/CartPage';
import { HomePage } from '../../pages/HomePage';
import { OrderPage } from '../../pages/OrderPage';
import { ProductPage } from '../../pages/ProductPage';

// Mỗi test có browser context riêng nên userId (lưu ở localStorage) và giỏ hàng tách biệt.

test('SM-01 trang chủ mở được và tải ảnh sản phẩm', async ({ page }) => {
  const image = page.waitForResponse(r => r.url().includes('/images/products/RoofBinoculars.jpg'));
  const home = new HomePage(page);

  const response = await home.goto();

  expect(response?.status()).toBe(200);
  await expect(page.getByTestId('home-page')).toBeVisible();
  await expect(home.card(ROOF_BINOCULARS.name)).toBeVisible();
  expect((await image).status()).toBe(200);
});

test('SM-02 danh sách sản phẩm khớp tên và giá từ API', async ({ page, request }) => {
  const response = await request.get('/api/products');
  expect(response.status()).toBe(200);
  const products: { name: string; priceUsd: Money }[] = await response.json();
  expect(products).toHaveLength(PRODUCT_COUNT);

  const home = new HomePage(page);
  await home.goto();

  await expect(home.productCards).toHaveCount(PRODUCT_COUNT);
  for (const { name, priceUsd } of products) {
    await expect(home.card(name).getByTestId('product-price')).toHaveText(formatUsd(toCents(priceUsd)));
  }
});

test('SM-03 thêm sản phẩm vào giỏ hàng', async ({ page }) => {
  const home = new HomePage(page);
  const product = new ProductPage(page);
  const cart = new CartPage(page);

  await home.goto();
  await home.openProduct(ROOF_BINOCULARS.name);
  await expect(product.name).toHaveText(ROOF_BINOCULARS.name);
  await product.addToCart();

  await expect(cart.itemCountBadge).toHaveText('1');
  await expect(cart.item(ROOF_BINOCULARS.name)).toBeVisible();
});

test('SM-04 đặt hàng thành công, tổng tiền đúng và giỏ trống', async ({ page }) => {
  const quantity = 2;
  const shipping = SHIPPING_PER_ITEM_CENTS * quantity;
  const total = ROOF_BINOCULARS.priceCents * quantity + shipping;
  const product = new ProductPage(page);
  const cart = new CartPage(page);
  const order = new OrderPage(page);

  await product.goto(ROOF_BINOCULARS.id);
  await product.addToCart(quantity);
  await expect(cart.summary('Shipping')).toHaveText(formatUsd(shipping));
  await expect(cart.summary('Total')).toHaveText(formatUsd(total));
  await cart.placeOrderButton.click();

  await expect(order.title).toBeVisible();
  await expect(page).toHaveURL(/\/cart\/checkout\/[0-9a-f-]{36}/);
  await expect(order.summary('Shipping:')).toHaveText(formatUsd(shipping));
  await expect(order.summary('Total:')).toHaveText(formatUsd(total));

  expect((await cart.goto()).items).toEqual([]);
  await expect(cart.placeOrderButton).toHaveCount(0);
  await expect(cart.itemCountBadge).toHaveCount(0);
});
