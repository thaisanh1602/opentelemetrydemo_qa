import type { Page } from '@playwright/test';

/**
 * Mở trang và chờ giỏ hàng tải xong. Nếu thêm hàng khi giỏ còn đang tải, giao diện
 * giữ dữ liệu cũ (BUG-11). Lỗi đó có test riêng là UI-12; các test khác cần tránh nó.
 */
export async function gotoWithCartLoaded(page: Page, path: string) {
  const cart = page.waitForResponse(r => {
    const url = new URL(r.url());
    return url.pathname === '/api/cart' && r.request().method() === 'GET' && !!url.searchParams.get('currencyCode');
  });
  const response = await page.goto(path);
  await (await cart).finished();
  return response;
}
