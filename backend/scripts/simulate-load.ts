/**
 * Schedules a large campaign (default 1000 recipients, all "at the same time")
 * to show how pacing and hourly limits spread the load.
 *
 *   npm run simulate:load -- --user you@gmail.com --count 1000 --hourly 200 --delay 0 [--dry-run]
 *
 * Recipients are fake (load-test+N@example.com); Ethereal accepts and captures them
 * without delivering anything. --dry-run prints the plan without scheduling.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { env, RATE_LIMIT_WINDOW_MS } from '../src/config/env';
import { db, pool } from '../src/db/client';
import { users } from '../src/db/schema';
import { redis } from '../src/lib/redis';
import { closeQueue } from '../src/queue/emailQueue';
import { effectiveWindowLimit, scheduleCampaign } from '../src/services/campaigns';
import { planSendTimes } from '../src/services/planner';
import { ensureSenders } from '../src/services/senders';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const count = Number(arg('count', '1000'));
  const hourly = Number(arg('hourly', String(env.MAX_EMAILS_PER_HOUR_PER_SENDER)));
  const delaySeconds = Number(arg('delay', '0'));
  const dryRun = process.argv.includes('--dry-run');

  const perWindow = effectiveWindowLimit(hourly);
  const plan = planSendTimes({
    count,
    startAt: Date.now(),
    stepMs: Math.max(delaySeconds * 1000, env.MIN_DELAY_BETWEEN_SENDS_MS),
    perWindowLimit: perWindow,
    windowMs: RATE_LIMIT_WINDOW_MS,
  });

  const buckets = new Map<string, number>();
  for (const t of plan) {
    const start = new Date(Math.floor(t / RATE_LIMIT_WINDOW_MS) * RATE_LIMIT_WINDOW_MS).toISOString();
    buckets.set(start, (buckets.get(start) ?? 0) + 1);
  }
  console.log(
    `\n${count} emails, campaign limit ${hourly}/window, effective ${perWindow}/window, ` +
      `window ${env.RATE_LIMIT_WINDOW_SECONDS}s, min gap ${env.MIN_DELAY_BETWEEN_SENDS_MS}ms\n`,
  );
  console.table([...buckets].map(([windowStart, emails]) => ({ windowStart, emails })));

  if (!dryRun) {
    const email = arg('user');
    const [user] = email
      ? await db.select().from(users).where(eq(users.email, email))
      : await db.select().from(users).limit(1);
    if (!user) throw new Error('No user found: log in once through the dashboard first (or pass --user)');
    const [sender] = await ensureSenders(user.id);

    const result = await scheduleCampaign({
      userId: user.id,
      senderId: sender.id,
      subject: `Load test (${count} emails)`,
      body: 'Hello! This is a load-test email from the ReachInbox scheduler.',
      recipients: Array.from({ length: count }, (_, i) => `load-test+${i}@example.com`),
      startAt: new Date(),
      delayBetweenSeconds: delaySeconds,
      hourlyLimit: hourly,
      idempotencyKey: randomUUID(),
    });
    console.log(`\nScheduled campaign ${result.campaign.id} for ${user.email} from ${sender.email}`);
    console.log(`first send ${result.firstSendAt}, last send ${result.lastSendAt}`);
  }

  await closeQueue();
  await redis.quit();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
