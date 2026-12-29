import { test } from '@playwright/test';

/**
 * Đánh dấu test vướng lỗi đã xác nhận (xem BAO_CAO_LOI.md). Test vẫn khẳng định hành vi đúng:
 * khi lỗi còn, kết quả là "trượt như dự kiến"; khi lỗi được sửa, Playwright báo đỏ để gỡ dấu.
 */
export function knownBug(id: `BUG-${string}`, summary: string) {
  test.info().annotations.push({ type: 'bug', description: `${id}: ${summary}` });
  test.fail(true, `${id}: ${summary}`);
}
