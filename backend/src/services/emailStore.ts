import { and, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { campaigns, emails, senders, type Email, type EmailStatus } from '../db/schema';
import type { EmailSearchDoc } from './search';

/**
 * A claimed row stays in `sending` while a worker owns it. If that worker dies,
 * the lease expires and a retry may take over; until then, others back off.
 */
export const SENDING_LEASE_MS = 2 * 60_000;

export async function loadEmailForSend(emailId: string) {
  const [row] = await db
    .select({ email: emails, campaign: campaigns, sender: senders })
    .from(emails)
    .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
    .innerJoin(senders, eq(senders.id, emails.senderId))
    .where(eq(emails.id, emailId));
  return row;
}

export type ClaimOutcome =
  | { claimed: true; email: Email }
  | { claimed: false; reason: 'missing' | 'done'; status?: EmailStatus }
  | { claimed: false; reason: 'leased'; leaseExpiresAt: number };

/**
 * Atomic compare-and-set: only one worker can move a row into `sending`.
 * `sent`/`failed` rows are never claimed again (idempotency guard).
 */
export async function claimEmail(emailId: string): Promise<ClaimOutcome> {
  const leaseCutoff = new Date(Date.now() - SENDING_LEASE_MS);
  const [claimed] = await db
    .update(emails)
    .set({
      status: 'sending',
      lockedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(emails.id, emailId),
        or(
          inArray(emails.status, ['scheduled', 'throttled']),
          and(eq(emails.status, 'sending'), lt(emails.lockedAt, leaseCutoff)),
        ),
      ),
    )
    .returning();
  if (claimed) return { claimed: true, email: claimed };

  const [current] = await db
    .select({ status: emails.status, lockedAt: emails.lockedAt })
    .from(emails)
    .where(eq(emails.id, emailId));
  if (!current) return { claimed: false, reason: 'missing' };
  if (current.status === 'sending' && current.lockedAt) {
    return { claimed: false, reason: 'leased', leaseExpiresAt: current.lockedAt.getTime() + SENDING_LEASE_MS };
  }
  return { claimed: false, reason: 'done', status: current.status };
}

export async function markThrottled(emailId: string, retryAt: number) {
  await db
    .update(emails)
    .set({ status: 'throttled', scheduledAt: new Date(retryAt), lockedAt: null, updatedAt: sql`now()` })
    .where(and(eq(emails.id, emailId), eq(emails.status, 'sending')));
}

export async function markSent(emailId: string, messageId: string, previewUrl: string | null) {
  await db
    .update(emails)
    .set({
      status: 'sent',
      sentAt: sql`now()`,
      attempts: sql`${emails.attempts} + 1`,
      lockedAt: null,
      messageId,
      previewUrl,
      lastError: null,
      updatedAt: sql`now()`,
    })
    .where(eq(emails.id, emailId));
}

/** Retryable failure: release the claim so the BullMQ retry can claim it again. */
export async function releaseForRetry(emailId: string, error: string) {
  await db
    .update(emails)
    .set({
      status: 'scheduled',
      lockedAt: null,
      attempts: sql`${emails.attempts} + 1`,
      lastError: error,
      updatedAt: sql`now()`,
    })
    .where(and(eq(emails.id, emailId), eq(emails.status, 'sending')));
}

export async function markFailed(emailId: string, error: string) {
  await db
    .update(emails)
    .set({
      status: 'failed',
      failedAt: sql`now()`,
      lockedAt: null,
      attempts: sql`${emails.attempts} + 1`,
      lastError: error,
      updatedAt: sql`now()`,
    })
    .where(eq(emails.id, emailId));
}

export function toSearchDoc(
  email: Email,
  campaign: { subject: string; body: string },
  senderEmail: string,
): EmailSearchDoc {
  return {
    id: email.id,
    userId: email.userId,
    campaignId: email.campaignId,
    to: email.toEmail,
    subject: campaign.subject,
    body: campaign.body,
    senderEmail,
    status: email.status,
    scheduledAt: email.scheduledAt.toISOString(),
    sentAt: email.sentAt ? email.sentAt.toISOString() : null,
  };
}

/** Re-reads a row and pushes its current state to Elasticsearch (best effort). */
export async function snapshotForSearch(emailId: string): Promise<EmailSearchDoc | null> {
  const row = await loadEmailForSend(emailId);
  if (!row) return null;
  return toSearchDoc(row.email, row.campaign, row.sender.email);
}
