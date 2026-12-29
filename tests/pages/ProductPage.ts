import type { Locator, Page } from '@playwright/test';
import { gotoWithCartLoaded } from '../helpers/navigation';

export class ProductPage {
  readonly name: Locator;
  readonly quantity: Locator;
  private readonly addToCartButton: Locator;

  constructor(private readonly page: Page) {
    this.name = page.getByTestId('product-name');
    this.quantity = page.getByTestId('product-quantity');
    this.addToCartButton = page.getByTestId('product-add-to-cart');
  }

  goto(id: string) {
    return gotoWithCartLoaded(this.page, `/product/${id}`);
  }

  /** Thêm vào giỏ; ứng dụng tự chuyển sang trang giỏ hàng. */
  async addToCart(quantity = 1) {
    await this.quantity.selectOption(String(quantity));
    await this.addToCartButton.click();
    await this.page.waitForURL('**/cart');
  }
}
