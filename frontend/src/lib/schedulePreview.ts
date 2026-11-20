/**
 * Mirrors the backend planner so the compose screen can show when the last
 * email will go out before the user clicks Schedule. The server's plan is the
 * one that counts; this is only a preview.
 */
export function estimateLastSend(opts: {
  count: number;
  startAt: number;
  stepMs: number;
  perWindowLimit: number;
  windowMs: number;
}): number | null {
  const { count, startAt, stepMs, perWindowLimit, windowMs } = opts;
  if (count < 1 || perWindowLimit < 1) return null;
  let t = startAt;
  let win = Math.floor(t / windowMs);
  let used = 0;
  let last = t;
  for (let i = 0; i < count; i++) {
    const w = Math.floor(t / windowMs);
    if (w !== win) {
      win = w;
      used = 0;
    }
    if (used >= perWindowLimit) {
      win += 1;
      t = win * windowMs;
      used = 0;
    }
    last = t;
    used++;
    t += stepMs;
  }
  return last;
}
