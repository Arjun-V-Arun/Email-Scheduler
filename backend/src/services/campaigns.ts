import { and, eq, inArray } from 'drizzle-orm';
import { env, RATE_LIMIT_WINDOW_MS } from '../config/env';
import { db } from '../db/client';
import { campaigns, emails, type Campaign, type Email } from '../db/schema';
import { HttpError } from '../lib/httpError';
import { logger } from '../lib/logger';
import { enqueueEmails } from '../queue/emailQueue';
import { toSearchDoc } from './emailStore';
import { planSendTimes } from './planner';
import { indexEmails } from './search';
import { getSender } from './senders';

export const MAX_RECIPIENTS = 10_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ScheduleInput {
  userId: string;
  senderId: string;
  subject: string;
  body: string;
  recipients: string[];
  startAt: Date;
  delayBetweenSeconds: number;
  hourlyLimit: number;
  idempotencyKey: string;
}

export interface ScheduleResult {
  campaign: Campaign;
  scheduled: number;
  firstSendAt: string | null;
  lastSendAt: string | null;
  replayed: boolean;
}

export function normaliseRecipients(list: string[]): string[] {
  const seen = new Set<string>();
  for (const raw of list) {
    const e = raw.trim().toLowerCase();
    if (EMAIL_RE.test(e)) seen.add(e);
  }
  return [...seen];
}

/** Effective per-window cap for planning: the strictest of campaign, sender and global limits. */
export function effectiveWindowLimit(campaignLimit: number): number {
  const caps = [campaignLimit, env.MAX_EMAILS_PER_HOUR_PER_SENDER];
  if (env.MAX_EMAILS_PER_HOUR_GLOBAL > 0) caps.push(env.MAX_EMAILS_PER_HOUR_GLOBAL);
  return Math.min(...caps);
}

async function summarise(campaign: Campaign, replayed: boolean): Promise<ScheduleResult> {
  const rows = await db
    .select({ scheduledAt: emails.scheduledAt })
    .from(emails)
    .where(eq(emails.campaignId, campaign.id));
  const times = rows.map((r) => r.scheduledAt.getTime()).sort((a, b) => a - b);
  return {
    campaign,
    scheduled: rows.length,
    firstSendAt: times.length ? new Date(times[0]).toISOString() : null,
    lastSendAt: times.length ? new Date(times[times.length - 1]).toISOString() : null,
    replayed,
  };
}

/** Re-enqueues any unfinished emails of a campaign (no-op for jobs that already exist). */
async function ensureCampaignEnqueued(campaignId: string) {
  const pending = await db
    .select({ id: emails.id, scheduledAt: emails.scheduledAt })
    .from(emails)
    .where(and(eq(emails.campaignId, campaignId), inArray(emails.status, ['scheduled', 'throttled'])));
  await enqueueEmails(pending.map((p) => ({ emailId: p.id, sendAt: p.scheduledAt })));
}

async function findByIdempotencyKey(userId: string, key: string) {
  const [row] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.userId, userId), eq(campaigns.idempotencyKey, key)));
  return row;
}

export async function scheduleCampaign(input: ScheduleInput): Promise<ScheduleResult> {
  const sender = await getSender(input.userId, input.senderId);
  if (!sender) throw new HttpError(400, 'Unknown sender');

  // Same Idempotency-Key again (double click, client retry): return the original campaign.
  const existing = await findByIdempotencyKey(input.userId, input.idempotencyKey);
  if (existing) {
    await ensureCampaignEnqueued(existing.id);
    return summarise(existing, true);
  }

  const recipients = normaliseRecipients(input.recipients);
  if (recipients.length === 0) throw new HttpError(400, 'No valid recipient email addresses');
  if (recipients.length > MAX_RECIPIENTS) {
    throw new HttpError(400, `Too many recipients (max ${MAX_RECIPIENTS} per campaign)`);
  }

  const startAt = Math.max(Date.now(), input.startAt.getTime());
  const delayMs = input.delayBetweenSeconds * 1000;
  const plan = planSendTimes({
    count: recipients.length,
    startAt,
    stepMs: Math.max(delayMs, env.MIN_DELAY_BETWEEN_SENDS_MS),
    perWindowLimit: effectiveWindowLimit(input.hourlyLimit),
    windowMs: RATE_LIMIT_WINDOW_MS,
  });

  const created = await db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(campaigns)
      .values({
        userId: input.userId,
        senderId: sender.id,
        subject: input.subject,
        body: input.body,
        startAt: new Date(startAt),
        delayBetweenMs: delayMs,
        hourlyLimit: input.hourlyLimit,
        totalRecipients: recipients.length,
        idempotencyKey: input.idempotencyKey,
      })
      .onConflictDoNothing({ target: [campaigns.userId, campaigns.idempotencyKey] })
      .returning();
    if (!campaign) return null; // lost a race with an identical concurrent request

    const rows: Email[] = [];
    for (let i = 0; i < recipients.length; i += 1000) {
      const chunk = recipients.slice(i, i + 1000).map((to, j) => ({
        campaignId: campaign.id,
        userId: input.userId,
        senderId: sender.id,
        toEmail: to,
        sequence: i + j,
        scheduledAt: new Date(plan[i + j]),
      }));
      rows.push(...(await tx.insert(emails).values(chunk).returning()));
    }
    return { campaign, rows };
  });

  if (!created) {
    const winner = await findByIdempotencyKey(input.userId, input.idempotencyKey);
    if (!winner) throw new HttpError(409, 'Conflicting request, please retry');
    return summarise(winner, true);
  }

  const { campaign, rows } = created;
  // Committed to Postgres first, then enqueued. If the process dies in between,
  // the worker's startup reconciler finds these rows and enqueues them.
  await enqueueEmails(rows.map((r) => ({ emailId: r.id, sendAt: r.scheduledAt })));
  void indexEmails(rows.map((r) => toSearchDoc(r, campaign, sender.email)));

  logger.info(
    { campaignId: campaign.id, recipients: rows.length, first: rows[0]?.scheduledAt, last: rows.at(-1)?.scheduledAt },
    'campaign scheduled',
  );
  return {
    campaign,
    scheduled: rows.length,
    firstSendAt: rows[0]?.scheduledAt.toISOString() ?? null,
    lastSendAt: rows.at(-1)?.scheduledAt.toISOString() ?? null,
    replayed: false,
  };
}
