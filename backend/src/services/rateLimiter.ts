import type { Redis } from 'ioredis';
import { RATE_LIMIT_WINDOW_MS } from '../config/env';
import { redis as sharedRedis } from '../lib/redis';
import { nextWindowStart, windowIndex } from '../lib/time';

/**
 * Atomically checks every counter and only increments them if ALL are under
 * their limit. Running as one Lua script makes it safe across any number of
 * worker processes/instances (no in-memory state, no check-then-act race).
 *
 * KEYS[i]   = counter key for scope i (already includes the window index)
 * ARGV[1]   = TTL for the counters (ms)
 * ARGV[i+1] = limit for KEYS[i]
 * Returns {1, 0, count_1..count_n} when allowed, {0, i, current} when scope i is full.
 */
const CONSUME_LUA = `
local n = #KEYS
for i = 1, n do
  local limit = tonumber(ARGV[i + 1])
  local current = tonumber(redis.call('GET', KEYS[i]) or '0')
  if current >= limit then
    return {0, i, current}
  end
end
local result = {1, 0}
for i = 1, n do
  local c = redis.call('INCR', KEYS[i])
  if c == 1 then redis.call('PEXPIRE', KEYS[i], ARGV[1]) end
  result[#result + 1] = c
end
return result
`;

/**
 * Per-sender minimum spacing. Reserves the next free send slot for a sender:
 * slot = max(now, lastSlot + gap). Each caller gets a distinct slot, so
 * parallel workers sending from the same sender are spaced >= gap apart.
 * KEYS[1] = slot key, ARGV[1] = now (ms), ARGV[2] = gap (ms). Returns the slot.
 */
const RESERVE_SLOT_LUA = `
local now = tonumber(ARGV[1])
local gap = tonumber(ARGV[2])
local last = tonumber(redis.call('GET', KEYS[1]) or '0')
local slot = now
if last + gap > slot then slot = last + gap end
redis.call('SET', KEYS[1], string.format('%.0f', slot), 'PX', string.format('%.0f', slot - now + gap + 60000))
return string.format('%.0f', slot)
`;

export type LimitScope = 'global' | 'sender' | 'campaign';

export interface LimitRule {
  scope: LimitScope;
  id: string;
  limit: number;
}

export type ConsumeResult =
  | { allowed: true; window: number; counts: Record<LimitScope, number | undefined>; reached: LimitRule[] }
  | { allowed: false; window: number; blockedBy: LimitRule; current: number; retryAt: number };

export class RateLimiter {
  constructor(
    private readonly client: Redis = sharedRedis,
    private readonly windowMs: number = RATE_LIMIT_WINDOW_MS,
  ) {}

  counterKey(rule: LimitRule, window: number): string {
    return `rl:${window}:${rule.scope}:${rule.id}`;
  }

  async consume(rules: LimitRule[], now: number = Date.now()): Promise<ConsumeResult> {
    const window = windowIndex(now, this.windowMs);
    const keys = rules.map((r) => this.counterKey(r, window));
    const args = [String(this.windowMs * 2), ...rules.map((r) => String(r.limit))];
    const raw = (await this.client.eval(CONSUME_LUA, keys.length, ...keys, ...args)) as number[];

    if (raw[0] === 0) {
      const blockedBy = rules[raw[1] - 1];
      return {
        allowed: false,
        window,
        blockedBy,
        current: raw[2],
        retryAt: nextWindowStart(now, this.windowMs),
      };
    }

    const counts: Record<LimitScope, number | undefined> = {
      global: undefined,
      sender: undefined,
      campaign: undefined,
    };
    const reached: LimitRule[] = [];
    rules.forEach((rule, i) => {
      const count = raw[i + 2];
      counts[rule.scope] = count;
      if (count === rule.limit) reached.push(rule);
    });
    return { allowed: true, window, counts, reached };
  }

  /** Current usage for a scope in the active window (for the dashboard/config endpoint). */
  async usage(rule: Omit<LimitRule, 'limit'>, now: number = Date.now()): Promise<number> {
    const window = windowIndex(now, this.windowMs);
    const v = await this.client.get(`rl:${window}:${rule.scope}:${rule.id}`);
    return v ? Number(v) : 0;
  }

  /** Returns the epoch ms at which this sender may send next (>= now). */
  async reserveSenderSlot(senderId: string, gapMs: number, now: number = Date.now()): Promise<number> {
    if (gapMs <= 0) return now;
    const raw = (await this.client.eval(
      RESERVE_SLOT_LUA,
      1,
      `gap:sender:${senderId}`,
      String(now),
      String(gapMs),
    )) as string;
    return Number(raw);
  }
}

export const rateLimiter = new RateLimiter();
