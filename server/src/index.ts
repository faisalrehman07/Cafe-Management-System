import http from 'http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { initRealtimeServer } from './services/realtimeService.js';

async function bootstrap() {
  await runMigrations();
  await runSeed();

  const app = createApp();
  const server = http.createServer(app);
  initRealtimeServer(server);

  server.listen(env.PORT, () => {
    console.log(`Taste of Rebellions API & WebSocket server listening on http://localhost:${env.PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
