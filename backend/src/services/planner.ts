import { windowIndex, windowStart } from '../lib/time';

export interface PlanInput {
  count: number;
  startAt: number; // epoch ms
  /** Gap between consecutive emails of this campaign (ms). */
  stepMs: number;
  /** Max emails of this campaign per rate-limit window. */
  perWindowLimit: number;
  windowMs: number;
}

/**
 * Spreads a campaign over time up front so the dashboard shows realistic
 * "scheduled at" values and most jobs never need to be throttled at runtime:
 *   - consecutive emails are `stepMs` apart
 *   - at most `perWindowLimit` emails land in one clock-aligned window;
 *     overflow starts at the beginning of the next window (order preserved).
 * Runtime Redis counters remain the source of truth (other campaigns can
 * share the sender), this is only the initial plan.
 */
export function planSendTimes({ count, startAt, stepMs, perWindowLimit, windowMs }: PlanInput): number[] {
  if (perWindowLimit < 1) throw new Error('perWindowLimit must be >= 1');
  const times: number[] = new Array(count);
  let t = startAt;
  let currentWindow = windowIndex(t, windowMs);
  let usedInWindow = 0;

  for (let i = 0; i < count; i++) {
    const w = windowIndex(t, windowMs);
    if (w !== currentWindow) {
      currentWindow = w;
      usedInWindow = 0;
    }
    if (usedInWindow >= perWindowLimit) {
      currentWindow += 1;
      t = windowStart(currentWindow, windowMs);
      usedInWindow = 0;
    }
    times[i] = t;
    usedInWindow += 1;
    t += stepMs;
  }
  return times;
}
