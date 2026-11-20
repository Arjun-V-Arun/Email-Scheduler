import { Worker } from 'bullmq';
import { env } from './config/env';
import { pool } from './db/client';
import { logger } from './lib/logger';
import { createRedis, redis } from './lib/redis';
import { closeQueue, EMAIL_QUEUE, type EmailJobData } from './queue/emailQueue';
import { closeTransporters } from './services/mailer';
import { reconcilePendingEmails } from './services/reconciler';
import { processEmailJob, type ProcessResult } from './workers/emailProcessor';

/**
 * Run as many copies of this process as you like (one machine or many):
 * BullMQ guarantees each job is handed to one worker at a time, and every
 * limit lives in Redis, so the behaviour is the same with 1 or N workers.
 */
const workerConnection = createRedis('worker');

const worker = new Worker<EmailJobData, ProcessResult>(EMAIL_QUEUE, processEmailJob, {
  connection: workerConnection,
  concurrency: env.WORKER_CONCURRENCY,
  // Provider-wide throughput cap shared by every worker (Redis-backed)
  limiter:
    env.QUEUE_LIMITER_MAX > 0
      ? { max: env.QUEUE_LIMITER_MAX, duration: env.QUEUE_LIMITER_DURATION_MS }
      : undefined,
  lockDuration: 60_000,
  maxStalledCount: 3,
});

worker.on('ready', () =>
  logger.info(
    {
      concurrency: env.WORKER_CONCURRENCY,
      minDelayMs: env.MIN_DELAY_BETWEEN_SENDS_MS,
      perSenderPerWindow: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
      windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
    },
    'worker ready',
  ),
);
worker.on('failed', (job, err) => {
  if (job) logger.warn({ jobId: job.id, attemptsMade: job.attemptsMade, err: err.message }, 'job failed');
});
worker.on('error', (err) => logger.error({ err: err.message }, 'worker error'));

reconcilePendingEmails().catch((err) => logger.error({ err }, 'startup reconcile failed'));

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'worker shutting down: finishing active jobs');
  // close() stops taking new jobs and waits for in-flight ones; delayed jobs stay in Redis.
  await worker.close();
  await workerConnection.quit();
  await closeQueue();
  await closeTransporters();
  await redis.quit();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
