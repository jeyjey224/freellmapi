import { createMockServer } from './server.js';

const port = Number(process.env.MOCK_AI_PORT ?? 4141);
const server = createMockServer();
server.listen(port, () => console.log(`[mock-ai] MOCK AI server (synthetic output only) on http://localhost:${port}`));
const stop = () => server.close(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
