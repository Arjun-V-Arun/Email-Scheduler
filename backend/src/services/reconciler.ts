import { and, asc, gt, inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { emails } from '../db/schema';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';
import { emailQueue, enqueueEmails, jobIdFor, type EnqueueItem } from '../queue/emailQueue';

const PENDING = ['scheduled', 'throttled', 'sending'] as const;
const PAGE = 1000;

/**
 * Runs once when a worker boots. Postgres is the source of truth; Redis holds
 * the timers. For every email that is not finished yet we make sure a BullMQ
 * job exists:
 *   - job present and waiting/delayed/active -> nothing to do (normal restart)
 *   - job missing (Redis flushed, crash between DB commit and enqueue,
 *     completed job already pruned)        -> re-add with the remaining delay
 *   - job failed/completed but row pending -> re-queue it
 * Past-due emails get delay 0 and go out immediately; nothing restarts from day one,
 * and the deterministic job id makes all of this idempotent.
 */
export async function reconcilePendingEmails(): Promise<{ checked: number; requeued: number }> {
  const lock = await redis.set('lock:reconcile', String(process.pid), 'PX', 5 * 60_000, 'NX');
  if (lock !== 'OK') {
    logger.info('reconcile skipped: another instance is running it');
    return { checked: 0, requeued: 0 };
  }

  let checked = 0;
  let requeued = 0;
  let cursor = '00000000-0000-0000-0000-000000000000';
  try {
    for (;;) {
      const rows = await db
        .select({ id: emails.id, scheduledAt: emails.scheduledAt })
        .from(emails)
        .where(and(inArray(emails.status, [...PENDING]), gt(emails.id, cursor)))
        .orderBy(asc(emails.id))
        .limit(PAGE);
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;
      checked += rows.length;

      const toAdd: EnqueueItem[] = [];
      for (let i = 0; i < rows.length; i += 100) {
        await Promise.all(
          rows.slice(i, i + 100).map(async (row) => {
            const job = await emailQueue.getJob(jobIdFor(row.id));
            if (!job) {
              toAdd.push({ emailId: row.id, sendAt: row.scheduledAt });
              return;
            }
            const state = await job.getState();
            if (state === 'failed' || state === 'completed') {
              await job.remove();
              toAdd.push({ emailId: row.id, sendAt: row.scheduledAt });
            }
          }),
        );
      }
      if (toAdd.length) {
        await enqueueEmails(toAdd);
        requeued += toAdd.length;
      }
    }
  } finally {
    await redis.del('lock:reconcile');
  }
  logger.info({ checked, requeued }, 'reconcile complete');
  return { checked, requeued };
}
