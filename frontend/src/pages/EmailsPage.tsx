import { AlertTriangle, Clock, PenSquare, RefreshCw, SearchX, Send } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import { useEmails } from '@/api/hooks';
import type { Tab } from '@/api/types';
import { EmailTable } from '@/components/emails/EmailTable';
import { Pagination } from '@/components/emails/Pagination';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/cn';

const COPY: Record<Tab, { title: string; emptyTitle: string; emptyText: string }> = {
  scheduled: {
    title: 'Scheduled emails',
    emptyTitle: 'No scheduled emails',
    emptyText: 'Compose an email and upload a list of leads to schedule your first send.',
  },
  sent: {
    title: 'Sent emails',
    emptyTitle: 'Nothing sent yet',
    emptyText: 'Emails show up here as soon as the scheduler sends them (or gives up after retries).',
  },
};

export function EmailsPage({ tab }: { tab: Tab }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const { data, isLoading, isError, error, refetch, isFetching } = useEmails(tab, page, q);
  const copy = COPY[tab];

  const setPage = (p: number) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('page', String(p));
      return next;
    });

  let body;
  if (isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title="Could not load emails"
        description={errorMessage(error)}
        action={<Button variant="secondary" onClick={() => refetch()}>Try again</Button>}
      />
    );
  } else if (!isLoading && data && data.items.length === 0) {
    body = q ? (
      <EmptyState icon={SearchX} title={`No results for "${q}"`} description="Try a different email address or subject." />
    ) : (
      <EmptyState
        icon={tab === 'scheduled' ? Clock : Send}
        title={copy.emptyTitle}
        description={copy.emptyText}
        action={
          tab === 'scheduled' && (
            <Button icon={<PenSquare className="size-4" />} onClick={() => navigate('/compose')}>
              Compose new email
            </Button>
          )
        }
      />
    );
  } else {
    body = (
      <>
        <EmailTable tab={tab} items={data?.items ?? []} loading={isLoading} />
        {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">{copy.title}</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            {data ? `${data.total.toLocaleString()} ${q ? 'matching' : 'total'}` : ' '}
            {data?.engine && (
              <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-500">
                {data.engine === 'elasticsearch' ? 'Elasticsearch' : 'Postgres fallback'}
              </span>
            )}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => refetch()} icon={<RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />}>
          Refresh
        </Button>
      </div>
      <Card>{body}</Card>
    </div>
  );
}
