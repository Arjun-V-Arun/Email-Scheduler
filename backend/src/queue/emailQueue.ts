import { Queue, type JobsOptions } from 'bullmq';
import { env } from '../config/env';
import { createRedis } from '../lib/redis';

export const EMAIL_QUEUE = 'email-send';
export const SEND_JOB = 'send-email';

export interface EmailJobData {
  emailId: string;
}

/**
 * Deterministic job id: one BullMQ job per email row, ever.
 * BullMQ ignores an add() whose jobId already exists, so re-enqueueing
 * (API retries, startup reconciliation) can never create a duplicate send.
 */
export const jobIdFor = (emailId: string) => `email-${emailId}`;

export const defaultJobOptions: JobsOptions = {
  attempts: env.JOB_ATTEMPTS,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 7 * 24 * 3600, count: 10_000 },
  removeOnFail: { age: 30 * 24 * 3600 },
};

const queueConnection = createRedis('queue');

export const emailQueue = new Queue<EmailJobData>(EMAIL_QUEUE, {
  connection: queueConnection,
  defaultJobOptions,
});

/** BullMQ does not close connections it was handed, so close both explicitly. */
export async function closeQueue(): Promise<void> {
  await emailQueue.close();
  await queueConnection.quit();
}

export interface EnqueueItem {
  emailId: string;
  sendAt: Date;
}

const BULK_CHUNK = 500;

/** Adds delayed jobs in chunks. Safe to call repeatedly for the same emails. */
export async function enqueueEmails(items: EnqueueItem[]): Promise<void> {
  const now = Date.now();
  for (let i = 0; i < items.length; i += BULK_CHUNK) {
    const chunk = items.slice(i, i + BULK_CHUNK);
    await emailQueue.addBulk(
      chunk.map((item) => ({
        name: SEND_JOB,
        data: { emailId: item.emailId },
        opts: {
          jobId: jobIdFor(item.emailId),
          delay: Math.max(0, item.sendAt.getTime() - now),
        },
      })),
    );
  }
}
