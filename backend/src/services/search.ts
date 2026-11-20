import { Client } from '@elastic/elasticsearch';
import { env } from '../config/env';
import type { EmailStatus } from '../db/schema';
import { logger } from '../lib/logger';

export const es = new Client({
  node: env.ELASTICSEARCH_URL,
  auth: env.ELASTICSEARCH_API_KEY ? { apiKey: env.ELASTICSEARCH_API_KEY } : undefined,
  requestTimeout: 5_000,
  maxRetries: 1,
});

const INDEX = env.ELASTICSEARCH_INDEX;

export interface EmailSearchDoc {
  id: string;
  userId: string;
  campaignId: string;
  to: string;
  subject: string;
  body: string;
  senderEmail: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
}

let indexReady: Promise<void> | null = null;

/** Creates the index with search-as-you-type fields on first use. */
export function ensureIndex(): Promise<void> {
  if (!indexReady) {
    indexReady = (async () => {
      const exists = await es.indices.exists({ index: INDEX });
      if (exists) return;
      await es.indices.create({
        index: INDEX,
        mappings: {
          properties: {
            id: { type: 'keyword' },
            userId: { type: 'keyword' },
            campaignId: { type: 'keyword' },
            to: { type: 'search_as_you_type' },
            subject: { type: 'search_as_you_type' },
            body: { type: 'text' },
            senderEmail: { type: 'keyword' },
            status: { type: 'keyword' },
            scheduledAt: { type: 'date' },
            sentAt: { type: 'date' },
          },
        },
      });
      logger.info({ index: INDEX }, 'elasticsearch index created');
    })().catch((err) => {
      indexReady = null; // retry on next call
      throw err;
    });
  }
  return indexReady;
}

/**
 * Indexing is best-effort: Postgres is the source of truth, so an ES outage
 * never blocks scheduling or sending. `npm run es:reindex` rebuilds the index.
 */
export async function indexEmails(docs: EmailSearchDoc[]): Promise<void> {
  if (docs.length === 0) return;
  try {
    await ensureIndex();
    for (let i = 0; i < docs.length; i += 1000) {
      const chunk = docs.slice(i, i + 1000);
      const res = await es.bulk({
        operations: chunk.flatMap((doc) => [{ index: { _index: INDEX, _id: doc.id } }, doc]),
      });
      if (res.errors) logger.warn({ count: chunk.length }, 'some elasticsearch bulk items failed');
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'elasticsearch indexing skipped');
  }
}

export interface SearchParams {
  userId: string;
  q: string;
  statuses: EmailStatus[];
  from: number;
  size: number;
}

export async function searchEmailIds({ userId, q, statuses, from, size }: SearchParams) {
  await ensureIndex();
  const res = await es.search<EmailSearchDoc>({
    index: INDEX,
    from,
    size,
    track_total_hits: true,
    query: {
      bool: {
        must: [
          {
            multi_match: {
              query: q,
              type: 'bool_prefix',
              fields: [
                'to^3',
                'to._2gram',
                'to._3gram',
                'subject^2',
                'subject._2gram',
                'subject._3gram',
                'body',
              ],
            },
          },
        ],
        filter: [{ term: { userId } }, { terms: { status: statuses } }],
      },
    },
    sort: [{ _score: { order: 'desc' } }, { scheduledAt: { order: 'desc' } }],
    _source: false,
  });
  const total = typeof res.hits.total === 'number' ? res.hits.total : (res.hits.total?.value ?? 0);
  return { ids: res.hits.hits.map((h) => h._id as string), total };
}
