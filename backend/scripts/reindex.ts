/** Rebuilds the Elasticsearch index from Postgres (the source of truth). */
import { asc, eq, gt } from 'drizzle-orm';
import { env } from '../src/config/env';
import { db, pool } from '../src/db/client';
import { campaigns, emails, senders } from '../src/db/schema';
import { redis } from '../src/lib/redis';
import { closeQueue } from '../src/queue/emailQueue';
import { toSearchDoc } from '../src/services/emailStore';
import { es, indexEmails } from '../src/services/search';

async function main() {
  if (process.argv.includes('--fresh')) {
    await es.indices.delete({ index: env.ELASTICSEARCH_INDEX }, { ignore: [404] });
  }
  let cursor = '00000000-0000-0000-0000-000000000000';
  let total = 0;
  for (;;) {
    const rows = await db
      .select({ email: emails, campaign: campaigns, senderEmail: senders.email })
      .from(emails)
      .innerJoin(campaigns, eq(campaigns.id, emails.campaignId))
      .innerJoin(senders, eq(senders.id, emails.senderId))
      .where(gt(emails.id, cursor))
      .orderBy(asc(emails.id))
      .limit(1000);
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].email.id;
    await indexEmails(rows.map((r) => toSearchDoc(r.email, r.campaign, r.senderEmail)));
    total += rows.length;
  }
  console.log(`reindexed ${total} emails into "${env.ELASTICSEARCH_INDEX}"`);
  await closeQueue();
  await redis.quit();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
