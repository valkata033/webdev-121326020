import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3101';

export default defineConfig({
  testDir: './test/browser',
  outputDir: './test-results/web',
  fullyParallel: false,
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: 'node test/browser-server.mjs',
    url: baseURL + '/health',
    timeout: 60_000,
    reuseExistingServer: false,
  },
});
