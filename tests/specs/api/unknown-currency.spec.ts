import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { ROOF_BINOCULARS } from '../../data/products';
import { knownBug } from '../../helpers/knownBug';
import { ShopApi } from '../../helpers/shopApi';

// BUG-01 làm bẩn bộ nhớ của service currency, nên nhóm này phải chạy tuần tự (1 worker)
// và khởi động lại currency khi xong.
const UNKNOWN = 'ZZZ';

test.describe('API-13 mã tiền tệ không tồn tại', () => {
  test.afterAll(async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL });
    const currencies = async () => {
      const response = await request.get('/api/currency', { timeout: 5_000 }).catch(() => null);
      return response?.ok() ? ((await response.json()) as string[]) : null;
    };
    if (!(await currencies())?.includes(UNKNOWN)) {
      await request.dispose();
      return;
    }
    execFileSync('docker', ['restart', '-t', '3', 'currency']);
    await expect
      .poll(async () => (await currencies())?.includes(UNKNOWN), { timeout: 30_000 })
      .toBe(false);
    await request.dispose();
  });

  test('API-13a không đặt được hàng', async ({ request }) => {
    const api = new ShopApi(request);
    const userId = api.newUserId();
    await api.givenCart(userId, ROOF_BINOCULARS.id, 1);
    const response = await api.checkout(userId, { currency: UNKNOWN });
    knownBug('BUG-01', 'Mã tiền tệ lạ cho phép đặt hàng với giá 0');
    expect(response.ok()).toBe(false);
  });

  test('API-13b không bị thêm vào danh sách hỗ trợ', async ({ request }) => {
    await request.get(`/api/products/${ROOF_BINOCULARS.id}`, { params: { currencyCode: UNKNOWN } });
    const response = await request.get('/api/currency');
    expect(response.status()).toBe(200);
    const codes: string[] = await response.json();
    knownBug('BUG-01', 'Mã tiền tệ lạ bị thêm vào danh sách hỗ trợ');
    expect(codes).not.toContain(UNKNOWN);
  });
});
