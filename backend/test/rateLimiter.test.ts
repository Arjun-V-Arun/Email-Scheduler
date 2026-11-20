import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/services/rateLimiter';

// Integration test: needs Redis at REDIS_URL (docker compose up -d redis)
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { lazyConnect: true });
let available = true;

beforeAll(async () => {
  try {
    await redis.connect();
    await redis.select(15); // isolated test DB
    await redis.flushdb();
  } catch {
    available = false;
  }
});

afterAll(async () => {
  if (available) await redis.flushdb();
  redis.disconnect();
});

const WINDOW = 60_000;
const NOW = Date.UTC(2026, 10, 20, 10, 0, 5);

describe('RateLimiter', () => {
  it('never lets more than the limit through, even with 500 concurrent callers', async () => {
    if (!available) return;
    const limiter = new RateLimiter(redis, WINDOW);
    const rules = [{ scope: 'sender' as const, id: 's1', limit: 50 }];
    const results = await Promise.all(Array.from({ length: 500 }, () => limiter.consume(rules, NOW)));
    const allowed = results.filter((r) => r.allowed).length;
    expect(allowed).toBe(50);
    const blocked = results.find((r) => !r.allowed);
    expect(blocked && !blocked.allowed && blocked.retryAt).toBe(Date.UTC(2026, 10, 20, 10, 1, 0));
    // exactly one caller observes "limit reached"
    expect(results.filter((r) => r.allowed && r.reached.length > 0).length).toBe(1);
  });

  it('checks all scopes atomically: a full campaign does not consume sender quota', async () => {
    if (!available) return;
    const limiter = new RateLimiter(redis, WINDOW);
    const rules = [
      { scope: 'sender' as const, id: 's2', limit: 100 },
      { scope: 'campaign' as const, id: 'c2', limit: 3 },
    ];
    for (let i = 0; i < 5; i++) await limiter.consume(rules, NOW);
    expect(await limiter.usage({ scope: 'sender', id: 's2' }, NOW)).toBe(3);
    expect(await limiter.usage({ scope: 'campaign', id: 'c2' }, NOW)).toBe(3);
  });

  it('resets in the next window', async () => {
    if (!available) return;
    const limiter = new RateLimiter(redis, WINDOW);
    const rules = [{ scope: 'sender' as const, id: 's3', limit: 1 }];
    expect((await limiter.consume(rules, NOW)).allowed).toBe(true);
    expect((await limiter.consume(rules, NOW)).allowed).toBe(false);
    expect((await limiter.consume(rules, NOW + WINDOW)).allowed).toBe(true);
  });

  it('hands out distinct sender slots spaced by the gap', async () => {
    if (!available) return;
    const limiter = new RateLimiter(redis, WINDOW);
    const slots = await Promise.all(Array.from({ length: 5 }, () => limiter.reserveSenderSlot('s4', 2000, NOW)));
    expect(slots.sort((a, b) => a - b)).toEqual([NOW, NOW + 2000, NOW + 4000, NOW + 6000, NOW + 8000]);
  });
});
