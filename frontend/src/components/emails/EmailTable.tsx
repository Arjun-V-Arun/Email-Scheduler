import { useNavigate } from 'react-router-dom';
import type { EmailListItem, Tab } from '@/api/types';
import { formatFull, formatShort } from '@/lib/format';
import { Skeleton } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';

const COLS = 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_9rem_8rem] items-center gap-4';

function timeFor(tab: Tab, e: EmailListItem): string | null {
  return tab === 'scheduled' ? e.scheduledAt : (e.sentAt ?? e.failedAt);
}

function badgeTitle(e: EmailListItem): string | undefined {
  if (e.status === 'throttled') return `Hourly limit reached, resumes ${formatFull(e.scheduledAt)}`;
  if (e.status === 'failed') return e.lastError ?? undefined;
  return undefined;
}

/** One table for both tabs; only the time column (scheduled vs sent) differs. */
export function EmailTable({ tab, items, loading }: { tab: Tab; items: EmailListItem[]; loading: boolean }) {
  const navigate = useNavigate();
  const timeHeader = tab === 'scheduled' ? 'Scheduled time' : 'Sent time';

  return (
    <div role="table" className="overflow-x-auto">
      <div className="min-w-[720px]">
        <div role="row" className={`${COLS} border-b border-gray-100 px-5 py-2.5 text-xs font-medium text-gray-500`}>
          <span role="columnheader">Email</span>
          <span role="columnheader">Subject</span>
          <span role="columnheader">{timeHeader}</span>
          <span role="columnheader">Status</span>
        </div>

        {loading
          ? Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={`${COLS} border-b border-gray-50 px-5 py-4`}>
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            ))
          : items.map((e) => (
              <div
                key={e.id}
                role="row"
                tabIndex={0}
                onClick={() => navigate(`/emails/${e.id}`)}
                onKeyDown={(ev) => ev.key === 'Enter' && navigate(`/emails/${e.id}`)}
                className={`${COLS} cursor-pointer border-b border-gray-50 px-5 py-3.5 text-sm transition-colors hover:bg-gray-50 focus:bg-gray-50 focus:outline-none`}
              >
                <span role="cell" className="min-w-0">
                  <span className="text-gray-400">To: </span>
                  <span className="font-medium text-gray-900">{e.to}</span>
                  <span className="block truncate text-xs text-gray-400">from {e.senderEmail}</span>
                </span>
                <span role="cell" className="min-w-0 truncate">
                  <span className="font-semibold text-gray-900">{e.subject}</span>
                  <span className="text-gray-500"> - {e.preview}</span>
                </span>
                <span role="cell" className="text-gray-600 tabular-nums" title={formatFull(timeFor(tab, e))}>
                  {formatShort(timeFor(tab, e))}
                </span>
                <span role="cell">
                  <StatusBadge status={e.status} title={badgeTitle(e)} />
                </span>
              </div>
            ))}
      </div>
    </div>
  );
}
