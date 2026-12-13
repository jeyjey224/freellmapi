// Runs API (tsx watch) and Vite together. Ctrl-C stops both.
import { spawn } from 'node:child_process';

const env = { ...process.env, PORT: process.env.PORT ?? '4140' };
const children = [
  spawn('node', ['scripts/copy-assets.mjs'], { stdio: 'inherit' }),
];
await new Promise((r) => children[0].on('exit', r));
const procs = [
  spawn('npx', ['tsx', 'watch', 'server/index.ts'], { stdio: 'inherit', env }),
  spawn('npx', ['vite'], { stdio: 'inherit', env }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', stop));
