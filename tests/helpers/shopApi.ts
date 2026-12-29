import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext } from '@playwright/test';
import { CARDS, FUTURE_EXPIRY, US_ADDRESS } from '../data/checkout';
import type { Money } from './money';

export interface Product {
  id: string;
  name: string;
  description: string;
  picture: string;
  priceUsd: Money;
  categories: string[];
}

export interface Cart {
  userId: string;
  items: { productId: string; quantity: number }[];
}

export interface Order {
  orderId: string;
  shippingTrackingId: string;
  shippingCost: Money;
  items: { cost: Money; item: { productId: string; quantity: number } }[];
}

export interface CheckoutOptions {
  currency?: string;
  card?: string;
  country?: string;
  expiry?: { year: number; month: number };
}

export class ShopApi {
  constructor(private readonly request: APIRequestContext) {}

  newUserId = () => `api-test-${randomUUID()}`;

  addToCart(userId: string, productId: string, quantity: number) {
    return this.request.post('/api/cart', { data: { userId, item: { productId, quantity } } });
  }

  /** Thêm hàng cho bước chuẩn bị: dừng ngay nếu không thành công. */
  async givenCart(userId: string, productId: string, quantity: number) {
    expect((await this.addToCart(userId, productId, quantity)).status()).toBe(200);
  }

  getCart(sessionId: string) {
    return this.request.get('/api/cart', { params: { sessionId, currencyCode: 'USD' } });
  }

  async cartItems(sessionId: string) {
    const response = await this.getCart(sessionId);
    expect(response.status()).toBe(200);
    return ((await response.json()) as Cart).items.map(({ productId, quantity }) => ({ productId, quantity }));
  }

  /** Tạo khách mới có 1 sản phẩm trong giỏ rồi đặt hàng. */
  async orderAsNewUser(productId: string, options?: CheckoutOptions) {
    const userId = this.newUserId();
    await this.givenCart(userId, productId, 1);
    const start = Date.now();
    const response = await this.checkout(userId, options);
    return { userId, response, status: response.status(), ms: Date.now() - start };
  }

  checkout(userId: string, { currency = 'USD', card = CARDS.visa, country = US_ADDRESS.country, expiry = FUTURE_EXPIRY }: CheckoutOptions = {}) {
    return this.request.post('/api/checkout', {
      params: { currencyCode: currency },
      data: {
        userId,
        userCurrency: currency,
        email: 'test@example.com',
        address: { ...US_ADDRESS, country },
        creditCard: {
          creditCardNumber: card,
          creditCardCvv: 672,
          creditCardExpirationYear: expiry.year,
          creditCardExpirationMonth: expiry.month,
        },
      },
    });
  }
}
