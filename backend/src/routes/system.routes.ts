import { Router } from 'express';
import { sql } from 'drizzle-orm';
import { env, RATE_LIMIT_WINDOW_MS, slackEnabled } from '../config/env';
import { db } from '../db/client';
import { redis } from '../lib/redis';
import { currentUser, requireAuth } from '../middleware/auth';
import { emailQueue } from '../queue/emailQueue';
import { MAX_RECIPIENTS } from '../services/campaigns';
import { rateLimiter } from '../services/rateLimiter';
import { es } from '../services/search';
import { listSenders } from '../services/senders';

export const systemRouter = Router();

systemRouter.get('/health', async (_req, res) => {
  const check = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      return 'up';
    } catch {
      return 'down';
    }
  };
  const [postgres, redisState, elasticsearch] = await Promise.all([
    check(() => db.execute(sql`select 1`)),
    check(() => redis.ping()),
    check(() => es.ping()),
  ]);
  const ok = postgres === 'up' && redisState === 'up';
  res.status(ok ? 200 : 503).json({ ok, postgres, redis: redisState, elasticsearch });
});

/** Limits the dashboard uses for defaults, plus live per-sender usage in the current window. */
systemRouter.get('/config', requireAuth, async (req, res) => {
  const senders = await listSenders(currentUser(req).sub);
  const usage = await Promise.all(
    senders.map(async (s) => ({
      senderId: s.id,
      email: s.email,
      sentThisWindow: await rateLimiter.usage({ scope: 'sender', id: s.id }),
    })),
  );
  const windowStart = Math.floor(Date.now() / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS;
  res.json({
    limits: {
      perSenderPerWindow: env.MAX_EMAILS_PER_HOUR_PER_SENDER,
      globalPerWindow: env.MAX_EMAILS_PER_HOUR_GLOBAL || null,
      minDelayBetweenSendsMs: env.MIN_DELAY_BETWEEN_SENDS_MS,
      windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS,
      workerConcurrency: env.WORKER_CONCURRENCY,
      maxRecipients: MAX_RECIPIENTS,
    },
    window: { start: new Date(windowStart).toISOString(), end: new Date(windowStart + RATE_LIMIT_WINDOW_MS).toISOString() },
    usage,
    queue: await emailQueue.getJobCounts('wait', 'delayed', 'active', 'completed', 'failed'),
    slackEnabled,
  });
});
