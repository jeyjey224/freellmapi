// Copies MediaPipe WASM runtime next to the client assets (self-hosted, no CDN),
// and, with --server, SQL migrations next to the compiled server.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
if (process.argv.includes('--server')) {
  cpSync(resolve(root, 'server/migrations'), resolve(root, 'dist-server/server/migrations'), { recursive: true });
  console.log('copied migrations');
} else {
  const src = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
  const dst = resolve(root, 'client/public/mediapipe/wasm');
  if (existsSync(src)) {
    mkdirSync(dst, { recursive: true });
    cpSync(src, dst, { recursive: true });
    console.log('copied mediapipe wasm');
  }
}
