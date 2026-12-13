import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

/** Playwright 1.66 wants chromium build 1259 but sandboxes often ship an older preinstalled one; use whatever is on disk. */
function findChromium(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, '/opt/pw-browsers', `${process.env.HOME ?? ''}/.cache/ms-playwright`].filter((r): r is string => Boolean(r));
  for (const root of roots) {
    let dirs: string[] = [];
    try { dirs = readdirSync(root).sort().reverse(); } catch { continue; }
    for (const [prefix, rel] of ([['chromium_headless_shell-', 'chrome-headless-shell-linux64/chrome-headless-shell'], ['chromium-', 'chrome-linux64/chrome'], ['chromium-', 'chrome-linux/chrome']] as const)) {
      for (const d of dirs) { const p = `${root}/${d}/${rel}`; if (d.startsWith(prefix) && existsSync(p)) return p; }
    }
  }
  return undefined;
}


const PORT = 4143;
const NOAI_PORT = 4140;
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
      executablePath: findChromium(),
      args: ['--no-sandbox'],
    },
    trace: 'off',
  },
  webServer: [
    {
      command: 'node --import tsx test/mock-ai/run.ts',
      env: { MOCK_AI_PORT: String(MOCK) },
      url: `http://localhost:${MOCK}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "sh -c 'rm -rf .tmp/e2e-data && exec node dist-server/server/index.js'",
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
    {
      // A second instance with a remote provider that has no key: every AI feature must say so instead of faking an answer.
      command: "sh -c 'rm -rf .tmp/e2e-data-noai && exec node dist-server/server/index.js'",
      env: {
        PORT: String(NOAI_PORT),
        NODE_ENV: 'development',
        AI_PROVIDER: 'openai-compatible',
        AI_BASE_URL: 'https://ai.invalid/v1',
        AI_API_KEY: '',
        DATA_DIR: '.tmp/e2e-data-noai',
        MASTER_KEY: 'e2e-master-key-e2e-master-key-e2e-master-key!!',
        RATE_LIMIT_AUTH_MAX: '200',
      },
      url: `http://localhost:${NOAI_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
