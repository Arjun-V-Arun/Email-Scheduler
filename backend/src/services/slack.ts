import { eq } from 'drizzle-orm';
import { env, RATE_LIMIT_WINDOW_MS, slackEnabled } from '../config/env';
import { db } from '../db/client';
import { slackIntegrations } from '../db/schema';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';

const SLACK_AUTHORIZE_URL = 'https://slack.com/oauth/v2/authorize';
const SLACK_ACCESS_URL = 'https://slack.com/api/oauth.v2.access';
const SLACK_REVOKE_URL = 'https://slack.com/api/auth.revoke';

export function buildAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID!,
    // incoming-webhook: the installer picks a channel and we get a webhook URL for it
    scope: 'incoming-webhook',
    redirect_uri: env.SLACK_REDIRECT_URI!,
    state,
  });
  return `${SLACK_AUTHORIZE_URL}?${params.toString()}`;
}

interface OAuthAccessResponse {
  ok: boolean;
  error?: string;
  access_token?: string;
  team?: { id: string; name: string };
  incoming_webhook?: { channel: string; channel_id: string; url: string; configuration_url: string };
}

/** Exchanges the OAuth code and stores (or replaces) the user's Slack connection. */
export async function completeOAuth(userId: string, code: string) {
  const res = await fetch(SLACK_ACCESS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.SLACK_CLIENT_ID!,
      client_secret: env.SLACK_CLIENT_SECRET!,
      code,
      redirect_uri: env.SLACK_REDIRECT_URI!,
    }),
  });
  const data = (await res.json()) as OAuthAccessResponse;
  if (!data.ok || !data.incoming_webhook?.url) {
    throw new Error(`Slack OAuth failed: ${data.error ?? 'no incoming webhook returned'}`);
  }

  const values = {
    userId,
    teamId: data.team?.id ?? null,
    teamName: data.team?.name ?? null,
    channel: data.incoming_webhook.channel,
    webhookUrl: data.incoming_webhook.url,
    accessToken: data.access_token ?? null,
  };
  await db
    .insert(slackIntegrations)
    .values(values)
    .onConflictDoUpdate({ target: slackIntegrations.userId, set: { ...values, createdAt: new Date() } });
  logger.info({ userId, team: values.teamName, channel: values.channel }, 'slack connected');
  return values;
}

export async function getIntegration(userId: string) {
  const [row] = await db.select().from(slackIntegrations).where(eq(slackIntegrations.userId, userId));
  return row;
}

export async function disconnect(userId: string): Promise<void> {
  const row = await getIntegration(userId);
  if (!row) return;
  if (row.accessToken) {
    // Best effort: also uninstall the webhook on Slack's side
    await fetch(SLACK_REVOKE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${row.accessToken}` },
    }).catch(() => undefined);
  }
  await db.delete(slackIntegrations).where(eq(slackIntegrations.userId, userId));
  logger.info({ userId }, 'slack disconnected');
}

type SlackBlock = Record<string, unknown>;

/** Posts to the user's webhook. Returns false (never throws) when not connected or on failure. */
export async function postToUser(userId: string, text: string, blocks?: SlackBlock[]): Promise<boolean> {
  if (!slackEnabled) return false;
  // Looked up on every call: connecting/disconnecting takes effect immediately, no redeploy.
  const integration = await getIntegration(userId);
  if (!integration) return false;

  try {
    const res = await fetch(integration.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, blocks }),
    });
    if (res.ok) return true;
    const body = await res.text();
    logger.warn({ userId, status: res.status, body }, 'slack webhook rejected the message');
    // Webhook removed/revoked on Slack's side: treat as disconnected
    if (['no_service', 'channel_not_found', 'channel_is_archived', 'invalid_token'].includes(body)) {
      await db.delete(slackIntegrations).where(eq(slackIntegrations.userId, userId));
    }
  } catch (err) {
    logger.warn({ userId, err: (err as Error).message }, 'slack webhook call failed');
  }
  return false;
}

export interface RateLimitNotice {
  userId: string;
  scope: 'sender' | 'global';
  scopeId: string;
  senderEmail: string;
  limit: number;
  window: number;
  resumesAt: number; // epoch ms
}

/**
 * Sends one Slack alert per (scope, window): the first job that reaches or hits
 * the limit wins a SET NX, so a burst of 1000 throttled jobs produces one message.
 */
export async function notifyRateLimit(n: RateLimitNotice): Promise<void> {
  if (!slackEnabled) return;
  // Not connected: skip quietly (no crash, no dedupe key consumed)
  if (!(await getIntegration(n.userId))) return;
  const dedupeKey = `slack:rl:${n.userId}:${n.scope}:${n.scopeId}:${n.window}`;
  const first = await redis.set(dedupeKey, '1', 'PX', RATE_LIMIT_WINDOW_MS * 2, 'NX');
  if (first !== 'OK') return;

  const resumeUnix = Math.floor(n.resumesAt / 1000);
  const fallbackTime = new Date(n.resumesAt).toISOString();
  const what =
    n.scope === 'sender'
      ? `Sender *${n.senderEmail}* reached its limit of *${n.limit} emails per window*.`
      : `The global limit of *${n.limit} emails per window* was reached.`;
  const text = `Rate limit reached: ${n.scope === 'sender' ? n.senderEmail : 'global'} (${n.limit}/window)`;
  const blocks: SlackBlock[] = [
    { type: 'header', text: { type: 'plain_text', text: 'Hourly sending limit reached' } },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `${what}\nRemaining emails are paused, not dropped. They resume at <!date^${resumeUnix}^{date_short_pretty} {time}|${fallbackTime}>.`,
      },
    },
    {
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `ReachInbox Scheduler · window #${n.window}` }],
    },
  ];

  const delivered = await postToUser(n.userId, text, blocks);
  if (!delivered) {
    // Not connected or transient failure: allow a later job in this window to retry
    await redis.del(dedupeKey);
  } else {
    logger.info({ userId: n.userId, scope: n.scope, sender: n.senderEmail }, 'slack rate-limit alert sent');
  }
}
