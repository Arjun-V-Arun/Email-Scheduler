import { and, asc, eq } from 'drizzle-orm';
import { env } from '../config/env';
import { db } from '../db/client';
import { senders, type Sender } from '../db/schema';
import { logger } from '../lib/logger';

export type PublicSender = Pick<Sender, 'id' | 'name' | 'email' | 'createdAt'>;

export const toPublicSender = (s: Sender): PublicSender => ({
  id: s.id,
  name: s.name,
  email: s.email,
  createdAt: s.createdAt,
});

function preconfiguredAccounts(): { user: string; pass: string }[] {
  if (!env.ETHEREAL_ACCOUNTS) return [];
  return env.ETHEREAL_ACCOUNTS.split(';')
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const idx = pair.indexOf(':');
      return { user: pair.slice(0, idx), pass: pair.slice(idx + 1) };
    })
    .filter((a) => a.user && a.pass);
}

const ETHEREAL_API = 'https://api.nodemailer.com';

interface EtherealAccount {
  user: string;
  pass: string;
  host: string;
  port: number;
}

/**
 * Creates a brand-new Ethereal inbox through the Ethereal API.
 * Called directly instead of nodemailer.createTestAccount(), which caches the
 * first account per process and would hand every sender the same mailbox.
 */
async function createEtherealAccount(): Promise<EtherealAccount> {
  const res = await fetch(`${ETHEREAL_API}/user`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestor: 'nodemailer', version: '7.0.13' }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: string;
    error?: string;
    user?: string;
    pass?: string;
    smtp?: { host: string; port: number };
  };
  if (!res.ok || data.status !== 'success' || !data.user || !data.pass || !data.smtp) {
    throw new Error(`Ethereal account creation failed: ${data.error ?? `HTTP ${res.status}`}`);
  }
  return { user: data.user, pass: data.pass, host: data.smtp.host, port: data.smtp.port };
}

export async function createSender(userId: string, name?: string): Promise<Sender> {
  const existing = await db.select().from(senders).where(eq(senders.userId, userId));
  const pool = preconfiguredAccounts().filter((a) => !existing.some((s) => s.smtpUser === a.user));

  const account = pool[0]
    ? { ...pool[0], host: env.SMTP_HOST, port: env.SMTP_PORT }
    : await createEtherealAccount();
  if (existing.some((s) => s.smtpUser === account.user)) {
    throw new Error(`Ethereal returned an account this user already has (${account.user})`);
  }

  const [row] = await db
    .insert(senders)
    .values({
      userId,
      name: name?.trim() || `Sender ${existing.length + 1}`,
      email: account.user,
      smtpHost: account.host,
      smtpPort: account.port,
      smtpUser: account.user,
      smtpPass: account.pass,
    })
    .returning();
  logger.info({ userId, sender: row.email }, 'sender created');
  return row;
}

const provisioning = new Map<string, Promise<Sender[]>>();

/** Every user gets ETHEREAL_SENDERS_PER_USER senders on first use (multi-sender support). */
export async function ensureSenders(userId: string): Promise<Sender[]> {
  const current = await listSenders(userId);
  if (current.length > 0) return current;

  let p = provisioning.get(userId);
  if (!p) {
    p = (async () => {
      for (let i = 0; i < env.ETHEREAL_SENDERS_PER_USER; i++) {
        await createSender(userId, `Sender ${i + 1}`);
      }
      return listSenders(userId);
    })().finally(() => provisioning.delete(userId));
    provisioning.set(userId, p);
  }
  return p;
}

export function listSenders(userId: string): Promise<Sender[]> {
  return db.select().from(senders).where(eq(senders.userId, userId)).orderBy(asc(senders.createdAt));
}

export async function getSender(userId: string, senderId: string): Promise<Sender | undefined> {
  const [row] = await db
    .select()
    .from(senders)
    .where(and(eq(senders.id, senderId), eq(senders.userId, userId)));
  return row;
}
