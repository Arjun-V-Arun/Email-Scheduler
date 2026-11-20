import { describe, expect, it } from 'vitest';
import { planSendTimes } from '../src/services/planner';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 10, 20, 10, 0, 0); // 10:00:00 UTC, start of a window

describe('planSendTimes', () => {
  it('spaces emails by the step', () => {
    const t = planSendTimes({ count: 3, startAt: T0, stepMs: 2000, perWindowLimit: 100, windowMs: HOUR });
    expect(t).toEqual([T0, T0 + 2000, T0 + 4000]);
  });

  it('caps each window and rolls overflow into the next window in order', () => {
    const t = planSendTimes({ count: 1000, startAt: T0, stepMs: 0, perWindowLimit: 200, windowMs: HOUR });
    const perWindow = new Map<number, number>();
    for (const x of t) perWindow.set(Math.floor(x / HOUR), (perWindow.get(Math.floor(x / HOUR)) ?? 0) + 1);
    expect([...perWindow.values()]).toEqual([200, 200, 200, 200, 200]);
    // monotonic: original order preserved
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThanOrEqual(t[i - 1]);
    expect(t[200]).toBe(T0 + HOUR);
  });

  it('starts a fresh count when the step itself crosses into a new window', () => {
    const start = T0 + HOUR - 3000; // 3 s before the window ends
    const t = planSendTimes({ count: 4, startAt: start, stepMs: 2000, perWindowLimit: 2, windowMs: HOUR });
    expect(t).toEqual([start, start + 2000, start + 4000, start + 6000]);
  });
});
