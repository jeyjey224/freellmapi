// One command demo: mock AI (4141) + built app (4140) + seeded demo account. Needs `npm run build` first.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('dist-server/server/index.js')) { console.error('Run "npm run build" first.'); process.exit(1); }
const PORT = process.env.PORT ?? '4140';
const MOCK = process.env.MOCK_AI_PORT ?? '4141';
const env = {
  ...process.env, PORT, AI_PROVIDER: 'mock', MOCK_AI_URL: `http://localhost:${MOCK}/v1`, MOCK_AI_PORT: MOCK,
  DATA_DIR: process.env.DATA_DIR ?? '.tmp/demo-data', NODE_ENV: process.env.NODE_ENV ?? 'development',
};
const procs = [
  spawn(process.execPath, ['--import', 'tsx', 'test/mock-ai/run.ts'], { stdio: 'inherit', env }),
  spawn(process.execPath, ['dist-server/server/index.js'], { stdio: 'inherit', env }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', stop));

async function waitFor(url) { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); } throw new Error(`${url} did not start`); }
await waitFor(`http://localhost:${MOCK}/health`);
await waitFor(`http://localhost:${PORT}/api/health`);
const seed = spawn(process.execPath, ['--import', 'tsx', 'scripts/seed-demo.ts'], { stdio: 'inherit', env });
await new Promise((r) => seed.on('exit', r));
console.log(`\nChiaro demo is running on http://localhost:${PORT} (MOCK AI). Press Ctrl-C to stop.`);
