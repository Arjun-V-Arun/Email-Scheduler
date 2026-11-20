import { DelayedError, type Job } from 'bullmq';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { sleep, windowStart } from '../lib/time';
import type { EmailJobData } from '../queue/emailQueue';
import {
  claimEmail,
  loadEmailForSend,
  markFailed,
  markSent,
  markThrottled,
  releaseForRetry,
  snapshotForSearch,
} from '../services/emailStore';
import { sendEmail } from '../services/mailer';
import { rateLimiter, type LimitRule } from '../services/rateLimiter';
import { indexEmails } from '../services/search';
import { notifyRateLimit } from '../services/slack';

export type ProcessResult =
  | { status: 'sent'; messageId: string; previewUrl: string | null }
  | { status: 'skipped'; reason: string };

/** Fire-and-forget side effects must never fail (or slow down) the send itself. */
function background(task: Promise<unknown>, what: string) {
  task.catch((err) => logger.warn({ err: (err as Error).message }, `${what} failed`));
}

function reindex(emailId: string) {
  background(
    snapshotForSearch(emailId).then((doc) => (doc ? indexEmails([doc]) : undefined)),
    'search reindex',
  );
}

/**
 * Pipeline for one email:
 *   1. claim the row (DB compare-and-set)      -> idempotency, no double send
 *   2. hourly limits (Redis Lua counters)      -> over limit: move job to next window
 *   3. per-sender spacing (Redis slot reserve) -> min delay between sends
 *   4. SMTP send, then mark sent
 */
export async function processEmailJob(job: Job<EmailJobData>, token?: string): Promise<ProcessResult> {
  const { emailId } = job.data;
  const log = logger.child({ jobId: job.id, emailId });

  // 1. Claim
  const claim = await claimEmail(emailId);
  if (!claim.claimed) {
    if (claim.reason === 'leased') {
      // Another worker holds a live lease (e.g. this job was un-stalled while the
      // original attempt is still running). Check again after the lease expires.
      await job.moveToDelayed(claim.leaseExpiresAt + 1_000, token);
      throw new DelayedError();
    }
    log.info({ reason: claim.reason, status: claim.status }, 'skip: email already processed');
    return { status: 'skipped', reason: claim.reason === 'done' ? `already ${claim.status}` : 'missing' };
  }

  const row = await loadEmailForSend(emailId);
  if (!row) return { status: 'skipped', reason: 'missing' };
  const { campaign, sender } = row;

  // 2. Hourly rate limits (global optional, per sender, per campaign)
  const rules: LimitRule[] = [];
  if (env.MAX_EMAILS_PER_HOUR_GLOBAL > 0) {
    rules.push({ scope: 'global', id: 'all', limit: env.MAX_EMAILS_PER_HOUR_GLOBAL });
  }
  rules.push({ scope: 'sender', id: sender.id, limit: env.MAX_EMAILS_PER_HOUR_PER_SENDER });
  rules.push({ scope: 'campaign', id: campaign.id, limit: campaign.hourlyLimit });

  const verdict = await rateLimiter.consume(rules);
  if (!verdict.allowed) {
    const { blockedBy, retryAt, window } = verdict;
    log.info({ blockedBy: blockedBy.scope, retryAt: new Date(retryAt).toISOString() }, 'rate limited: deferring to next window');
    await markThrottled(emailId, retryAt);
    reindex(emailId);
    if (blockedBy.scope !== 'campaign') {
      background(
        notifyRateLimit({
          userId: campaign.userId,
          scope: blockedBy.scope,
          scopeId: blockedBy.id,
          senderEmail: sender.email,
          limit: blockedBy.limit,
          window,
          resumesAt: retryAt,
        }),
        'slack notify',
      );
    }
    // Not a failure: the job goes back to the delayed set (attempts are not consumed).
    // Jobs delayed to the same timestamp keep insertion order in BullMQ, so FIFO is preserved.
    await job.moveToDelayed(retryAt, token);
    throw new DelayedError();
  }

  // This send used the last slot of a sender/global window: alert right away.
  for (const rule of verdict.reached) {
    if (rule.scope === 'campaign') continue;
    background(
      notifyRateLimit({
        userId: campaign.userId,
        scope: rule.scope,
        scopeId: rule.id,
        senderEmail: sender.email,
        limit: rule.limit,
        window: verdict.window,
        resumesAt: windowStart(verdict.window + 1),
      }),
      'slack notify',
    );
  }

  // 3. Minimum spacing between sends of the same sender, safe across workers
  const slot = await rateLimiter.reserveSenderSlot(sender.id, env.MIN_DELAY_BETWEEN_SENDS_MS);
  const wait = slot - Date.now();
  if (wait > 0) await sleep(wait);

  // 4. Send
  try {
    const result = await sendEmail(sender, {
      emailId,
      campaignId: campaign.id,
      to: claim.email.toEmail,
      subject: campaign.subject,
      body: campaign.body,
    });
    await markSent(emailId, result.messageId, result.previewUrl);
    reindex(emailId);
    log.info({ to: claim.email.toEmail, sender: sender.email, preview: result.previewUrl }, 'email sent');
    return { status: 'sent', ...result };
  } catch (err) {
    const message = (err as Error).message ?? String(err);
    const attempts = job.opts.attempts ?? 1;
    const isFinalAttempt = job.attemptsMade + 1 >= attempts;
    if (isFinalAttempt) {
      await markFailed(emailId, message);
      log.error({ err: message }, 'email failed permanently');
    } else {
      await releaseForRetry(emailId, message);
      log.warn({ err: message, attempt: job.attemptsMade + 1, of: attempts }, 'send failed, will retry');
    }
    reindex(emailId);
    throw err;
  }
}
