import { Gauge } from 'lucide-react';
import { useConfig } from '@/api/hooks';
import { formatDuration, formatShort } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Skeleton } from '../ui/Card';

/** Live per-sender usage in the current rate-limit window (refreshes every few seconds). */
export function SendingLimits() {
  const { data, isLoading } = useConfig();
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (!data) return null;
  const { limits, usage, window } = data;
  const windowLabel = limits.windowSeconds === 3600 ? 'this hour' : `this ${formatDuration(limits.windowSeconds * 1000)} window`;

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-700">
        <Gauge className="size-3.5 text-gray-400" /> Sending limits
      </div>
      <ul className="space-y-2.5">
        {usage.map((u) => {
          const pct = Math.min(100, (u.sentThisWindow / limits.perSenderPerWindow) * 100);
          return (
            <li key={u.senderId}>
              <div className="flex justify-between gap-2 text-[11px] text-gray-500">
                <span className="truncate" title={u.email}>
                  {u.email}
                </span>
                <span className="shrink-0 tabular-nums">
                  {u.sentThisWindow}/{limits.perSenderPerWindow}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100">
                <div
                  className={cn('h-full rounded-full transition-all', pct >= 100 ? 'bg-orange-500' : 'bg-brand-500')}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 text-[11px] leading-snug text-gray-400">
        Max {limits.perSenderPerWindow} per sender {windowLabel}, min {formatDuration(limits.minDelayBetweenSendsMs)} apart.
        Resets {formatShort(window.end)}.
      </p>
    </div>
  );
}
