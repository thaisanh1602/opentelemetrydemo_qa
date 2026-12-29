import type { Locator, Page } from '@playwright/test';

export class OrderPage {
  readonly title: Locator;

  constructor(private readonly page: Page) {
    this.title = page.getByText('Your order is complete!');
  }

  summary(label: 'Shipping:' | 'Total:') {
    return this.page
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .filter({ has: this.page.getByTestId('product-price') })
      .last()
      .getByTestId('product-price');
  }
}
