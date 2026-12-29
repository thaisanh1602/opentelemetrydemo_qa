import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './specs',
  // Máy chạy chung với nhiều container nên mặc định chỉ dùng 1 worker.
  workers: Number(process.env.WORKERS ?? 1),
  // Không tự chạy lại, để test chập chờn lộ ra thay vì bị che đi.
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8090',
    testIdAttribute: 'data-cy',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
