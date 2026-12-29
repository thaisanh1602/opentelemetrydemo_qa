import type { Locator, Page } from '@playwright/test';

export class CartPage {
  readonly itemCountBadge: Locator;
  readonly placeOrderButton: Locator;

  constructor(private readonly page: Page) {
    this.itemCountBadge = page.getByTestId('cart-item-count');
    this.placeOrderButton = page.getByTestId('checkout-place-order');
  }

  /** Chờ API giỏ hàng trả về, vì trang hiện "giỏ trống" cả khi dữ liệu chưa tải xong. */
  async goto() {
    const loaded = this.page.waitForResponse(
      r => new URL(r.url()).pathname === '/api/cart' && r.request().method() === 'GET' && r.ok(),
    );
    await this.page.goto('/cart');
    return (await loaded).json() as Promise<{ items: unknown[] }>;
  }

  /** Ảnh của sản phẩm trong giỏ (alt là tên sản phẩm). */
  item(name: string) {
    return this.page.getByRole('main').getByRole('img', { name, exact: true });
  }

  /** Dòng của một sản phẩm: ô chọn số lượng, đơn giá, thành tiền. */
  line(name: string) {
    const row = this.page
      .getByRole('main')
      .locator('div')
      .filter({ has: this.page.getByRole('img', { name, exact: true }) })
      .filter({ has: this.page.getByRole('combobox') })
      .last();
    const prices = row.getByTestId('product-price');
    return { quantity: row.getByRole('combobox'), unitPrice: prices.first(), total: prices.last() };
  }

  get emptyMessage() {
    return this.page.getByText('Your shopping cart is empty!');
  }

  async empty() {
    await this.page.getByRole('button', { name: 'Empty Cart' }).click();
  }

  /** Ô nhập theo thuộc tính name, vì nhãn của form không gắn với ô nhập. */
  field(name: string) {
    return this.page.locator(`[name="${name}"]`);
  }

  /** Bấm Place Order và trả về phản hồi của API checkout. */
  async placeOrder() {
    const response = this.page.waitForResponse(r => new URL(r.url()).pathname === '/api/checkout');
    await this.placeOrderButton.click();
    return response;
  }

  /** Dòng tổng kết "Shipping" hoặc "Total" (dòng cuối cùng có nhãn đó). */
  summary(label: 'Shipping' | 'Total') {
    return this.page
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .filter({ has: this.page.getByTestId('product-price') })
      .last()
      .getByTestId('product-price');
  }
}
