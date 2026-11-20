import { Redis, type RedisOptions } from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

/**
 * BullMQ needs `maxRetriesPerRequest: null` on connections used by workers
 * (blocking commands must not be retried by ioredis itself).
 */
export function createRedis(name: string, overrides: RedisOptions = {}): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectionName: `scheduler:${name}`,
    ...overrides,
  });
  client.on('error', (err) => logger.error({ err: err.message, conn: name }, 'redis error'));
  return client;
}

/** Shared connection for non-blocking commands (rate limiter, locks, dedupe keys). */
export const redis = createRedis('shared');
