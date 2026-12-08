import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT || 3100);
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL || `http://localhost:${port}`,
    trace: 'retain-on-failure',
    // Local runs may point at an already-installed headless shell to avoid a download.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'node --import tsx server/index.ts',
        port,
        reuseExistingServer: false,
        env: {
          PORT: String(port),
          DATABASE_URL: process.env.DATABASE_URL || 'memory',
          LOGIN_LIMIT_PER_MIN: '300',
          SESSION_SECRET: 'e2e-secret-e2e-secret-e2e-secret-0123',
        },
      },
});
