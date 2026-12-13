import { existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

// Optional ./.env (Node's built-in parser). Variables that are already set in the real environment always win.
if (existsSync('.env')) process.loadEnvFile('.env');

const cfg = loadConfig();
const { app, ctx } = createApp(cfg);
const server = app.listen(cfg.port, () => {
  const ai = ctx.ai.info;
  console.log(`Chiaro listening on http://localhost:${cfg.port}  (AI: ${ai.provider} -> ${ai.host}${ai.mock ? '  [MOCK]' : ''})`);
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
