import { defineConfig } from '@playwright/test';

const PORT = 4143;
const MOCK = 4141;

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 860 },
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ['--no-sandbox'],
    },
    trace: 'off',
  },
  webServer: [
    {
      command: 'npx tsx test/mock-ai/run.ts',
      env: { MOCK_AI_PORT: String(MOCK) },
      url: `http://localhost:${MOCK}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'node dist-server/server/index.js',
      env: {
        PORT: String(PORT),
        NODE_ENV: 'development',
        AI_PROVIDER: 'mock',
        MOCK_AI_URL: `http://localhost:${MOCK}/v1`,
        DATA_DIR: '.tmp/e2e-data',
        MASTER_KEY: 'e2e-master-key-e2e-master-key-e2e-master-key!!',
        RATE_LIMIT_AUTH_MAX: '200',
      },
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
