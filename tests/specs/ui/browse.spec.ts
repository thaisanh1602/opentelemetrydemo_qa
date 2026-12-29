import { expect, test } from '@playwright/test';
import { ROOF_BINOCULARS } from '../../data/products';
import { formatMoney, formatUsd } from '../../helpers/money';
import type { Product } from '../../helpers/shopApi';
import { CartPage } from '../../pages/CartPage';
import { HomePage } from '../../pages/HomePage';
import { OrderPage } from '../../pages/OrderPage';
import { ProductPage } from '../../pages/ProductPage';

test('UI-01 mọi sản phẩm trên trang chủ đều tải được ảnh', async ({ page, request }) => {
  const products: Product[] = await (await request.get('/api/products')).json();
  const loaded = new Set<string>();
  page.on('response', r => {
    if (r.url().includes('/images/products/') && r.ok()) loaded.add(r.url().split('/').pop()!);
  });

  await new HomePage(page).goto();

  await expect.poll(() => [...loaded].sort()).toEqual(products.map(p => p.picture).sort());
});

test('UI-02 trang chi tiết có đủ thông tin, gợi ý và quảng cáo', async ({ page, request }) => {
  const product: Product = await (await request.get(`/api/products/${ROOF_BINOCULARS.id}`)).json();
  const detail = new ProductPage(page);

  await detail.goto(product.id);

  await expect(detail.name).toHaveText(product.name);
  await expect(page.getByTestId('product-description')).toHaveText(product.description);
  await expect(page.getByTestId('product-detail').getByTestId('product-price').first()).toHaveText(
    formatUsd(ROOF_BINOCULARS.priceCents),
  );
  const recommendations = page.getByTestId('recommendation-list').getByTestId('product-card');
  await expect(recommendations.first()).toBeVisible();
  expect(await recommendations.count()).toBeLessThanOrEqual(4);
  await expect(page.getByTestId('ad')).toHaveText(/\S/);
});

test('UI-06 đổi sang EUR thì giá nhất quán từ trang chủ đến đơn hàng', async ({ page, request }) => {
  const params = { currencyCode: 'EUR' };
  const product: Product = await (await request.get(`/api/products/${ROOF_BINOCULARS.id}`, { params })).json();
  expect(product.priceUsd.currencyCode).toBe('EUR');
  const price = formatMoney(product.priceUsd);
  const home = new HomePage(page);
  const detail = new ProductPage(page);
  const cart = new CartPage(page);

  await home.goto();
  await page.getByTestId('currency-switcher').selectOption('EUR');
  await expect(home.card(product.name).getByTestId('product-price')).toHaveText(price);

  await home.openProduct(product.name);
  await expect(page.getByTestId('product-detail').getByTestId('product-price').first()).toHaveText(price);

  await detail.addToCart();
  await expect(cart.line(product.name).unitPrice).toHaveText(price);
  await page.reload();
  await expect(page.getByTestId('currency-switcher')).toHaveValue('EUR');
  await expect(cart.line(product.name).unitPrice).toHaveText(price);
  await expect(cart.summary('Shipping')).toHaveText(/^€ [1-9]/);
  const total = (await cart.summary('Total').textContent())!;
  expect(total).toMatch(/^€ \d+\.\d{2}$/);

  expect((await cart.placeOrder()).status()).toBe(200);
  await expect(new OrderPage(page).summary('Total:')).toHaveText(total);
});
