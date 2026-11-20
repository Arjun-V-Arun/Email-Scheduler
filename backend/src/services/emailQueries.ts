import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db/client';
import { campaigns, emails, senders, type EmailStatus } from '../db/schema';
import { logger } from '../lib/logger';
import { searchEmailIds } from './search';

export type Tab = 'scheduled' | 'sent';

export const TAB_STATUSES: Record<Tab, EmailStatus[]> = {
  scheduled: ['scheduled', 'throttled', 'sending'],
  sent: ['sent', 'failed'],
};

const listColumns = {
  id: emails.id,
  campaignId: emails.campaignId,
  to: emails.toEmail,
  status: emails.status,
  scheduledAt: emails.scheduledAt,
  sentAt: emails.sentAt,
  failedAt: emails.failedAt,
  attempts: emails.attempts,
  lastError: emails.lastError,
  previewUrl: emails.previewUrl,
  subject: campaigns.subject,
  preview: sql<string>`left(${campaigns.body}, 160)`,
  senderName: senders.name,
  senderEmail: senders.email,
};

function baseQuery() {
  return db
    .select(listColumns)
    .from(emails)
    .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
    .innerJoin(senders, eq(senders.id, emails.senderId));
}

function orderFor(tab: Tab) {
  return tab === 'scheduled'
    ? [asc(emails.scheduledAt), asc(emails.sequence)]
    : [desc(sql`coalesce(${emails.sentAt}, ${emails.failedAt}, ${emails.updatedAt})`)];
}

export interface ListParams {
  userId: string;
  tab: Tab;
  page: number;
  pageSize: number;
  q?: string;
}

export async function listEmails({ userId, tab, page, pageSize, q }: ListParams) {
  const statuses = TAB_STATUSES[tab];
  const offset = (page - 1) * pageSize;

  if (q) {
    try {
      const { ids, total } = await searchEmailIds({ userId, q, statuses, from: offset, size: pageSize });
      const rows = ids.length
        ? await baseQuery().where(and(eq(emails.userId, userId), inArray(emails.id, ids)))
        : [];
      // Keep Elasticsearch relevance order; Postgres supplies the live status.
      const byId = new Map(rows.map((r) => [r.id, r]));
      const items = ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
      return { items, total, page, pageSize, engine: 'elasticsearch' as const };
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'elasticsearch unavailable, falling back to postgres search');
    }
  }

  const filters: SQL[] = [eq(emails.userId, userId), inArray(emails.status, statuses)];
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    filters.push(or(ilike(emails.toEmail, like), ilike(campaigns.subject, like))!);
  }
  const where = and(...filters);

  const [items, [{ total }]] = await Promise.all([
    baseQuery()
      .where(where)
      .orderBy(...orderFor(tab))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(emails)
      .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
      .where(where),
  ]);
  return { items, total, page, pageSize, engine: q ? ('postgres' as const) : undefined };
}

export async function countByTab(userId: string): Promise<Record<Tab, number>> {
  const rows = await db
    .select({ status: emails.status, n: count() })
    .from(emails)
    .where(eq(emails.userId, userId))
    .groupBy(emails.status);
  const sum = (statuses: EmailStatus[]) =>
    rows.filter((r) => statuses.includes(r.status)).reduce((acc, r) => acc + Number(r.n), 0);
  return { scheduled: sum(TAB_STATUSES.scheduled), sent: sum(TAB_STATUSES.sent) };
}

export async function getEmailDetail(userId: string, emailId: string) {
  const [row] = await db
    .select({
      ...listColumns,
      body: campaigns.body,
      campaignStartAt: campaigns.startAt,
      delayBetweenMs: campaigns.delayBetweenMs,
      hourlyLimit: campaigns.hourlyLimit,
      totalRecipients: campaigns.totalRecipients,
      messageId: emails.messageId,
    })
    .from(emails)
    .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
    .innerJoin(senders, eq(senders.id, emails.senderId))
    .where(and(eq(emails.userId, userId), eq(emails.id, emailId)));
  return row;
}
