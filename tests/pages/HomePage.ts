import type { Locator, Page } from '@playwright/test';
import { gotoWithCartLoaded } from '../helpers/navigation';

export class HomePage {
  readonly productCards: Locator;

  constructor(private readonly page: Page) {
    this.productCards = page.getByTestId('product-card');
  }

  goto() {
    return gotoWithCartLoaded(this.page, '/');
  }

  card(name: string) {
    return this.productCards.filter({ hasText: name });
  }

  async openProduct(name: string) {
    await this.card(name).click();
  }
}
