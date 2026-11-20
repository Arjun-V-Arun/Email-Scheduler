import { RATE_LIMIT_WINDOW_MS } from '../config/env';

/** Rate-limit windows are aligned to the clock (e.g. 14:00:00 to 14:59:59 for a 1 h window). */
export function windowIndex(ts: number, windowMs: number = RATE_LIMIT_WINDOW_MS): number {
  return Math.floor(ts / windowMs);
}

export function windowStart(index: number, windowMs: number = RATE_LIMIT_WINDOW_MS): number {
  return index * windowMs;
}

export function nextWindowStart(ts: number, windowMs: number = RATE_LIMIT_WINDOW_MS): number {
  return windowStart(windowIndex(ts, windowMs) + 1, windowMs);
}

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
