import https from 'node:https';
import type { Server } from 'node:http';
import { createApp, BULL_BOARD_PATH } from './app';
import { env, googleEnabled, slackEnabled } from './config/env';
import { pool } from './db/client';
import { loadOrCreateDevCert } from './lib/devCert';
import { logger } from './lib/logger';
import { redis } from './lib/redis';
import { closeQueue } from './queue/emailQueue';
import { ensureIndex } from './services/search';

const app = createApp();
const servers: Server[] = [];

servers.push(
  app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT}`);
    logger.info(`Bull Board at http://localhost:${env.PORT}${BULL_BOARD_PATH}`);
    if (!googleEnabled) logger.warn('GOOGLE_CLIENT_ID/SECRET not set: login will not work');
    if (!slackEnabled) logger.warn('Slack OAuth not configured: rate-limit alerts disabled');
  }),
);

if (env.HTTPS_PORT) {
  const httpsServer = https.createServer(loadOrCreateDevCert(), app);
  httpsServer.listen(env.HTTPS_PORT, () =>
    logger.info(`HTTPS (Slack OAuth callback) on https://localhost:${env.HTTPS_PORT}`),
  );
  servers.push(httpsServer);
}

ensureIndex()
  .then(() => logger.info('elasticsearch ready'))
  .catch((err) => logger.warn({ err: err.message }, 'elasticsearch not reachable yet; search falls back to postgres'));

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down API');
  await Promise.all(servers.map((s) => new Promise((resolve) => s.close(resolve))));
  await closeQueue();
  await redis.quit();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
