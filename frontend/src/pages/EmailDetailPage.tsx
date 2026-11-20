import { AlertTriangle, ArrowLeft, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { errorMessage } from '@/api/client';
import { useEmail } from '@/api/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { formatDuration, formatFull } from '@/lib/format';

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-800">{children}</dd>
    </div>
  );
}

export function EmailDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: email, isLoading, isError, error } = useEmail(id);

  const back = (
    <button onClick={() => navigate(-1)} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Back">
      <ArrowLeft className="size-5" />
    </button>
  );

  if (isError) {
    return (
      <div className="mx-auto max-w-4xl">
        {back}
        <Card className="mt-4">
          <EmptyState icon={AlertTriangle} title="Email not found" description={errorMessage(error)} />
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-5 flex items-center gap-3">
        {back}
        {isLoading || !email ? (
          <Skeleton className="h-6 w-72" />
        ) : (
          <>
            <h1 className="truncate text-xl font-semibold text-gray-900">{email.subject}</h1>
            <StatusBadge status={email.status} />
          </>
        )}
      </div>

      {email && (
        <Card className="divide-y divide-gray-100">
          <div className="flex flex-wrap items-start justify-between gap-4 p-5">
            <div className="flex items-center gap-3">
              <Avatar name={email.senderName} />
              <div>
                <p className="text-sm font-semibold text-gray-900">
                  {email.senderName} <span className="font-normal text-gray-500">&lt;{email.senderEmail}&gt;</span>
                </p>
                <p className="text-xs text-gray-500">to {email.to}</p>
              </div>
            </div>
            {email.previewUrl && (
              <a href={email.previewUrl} target="_blank" rel="noreferrer">
                <Button variant="secondary" size="sm" icon={<ExternalLink className="size-3.5" />}>
                  Open in Ethereal
                </Button>
              </a>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-4 p-5 md:grid-cols-4">
            <Meta label={email.status === 'throttled' ? 'Resumes at' : 'Scheduled for'}>{formatFull(email.scheduledAt)}</Meta>
            <Meta label={email.status === 'failed' ? 'Failed at' : 'Sent at'}>{formatFull(email.sentAt ?? email.failedAt)}</Meta>
            <Meta label="Send attempts">{email.attempts}</Meta>
            <Meta label="Campaign pacing">
              {email.delayBetweenMs ? `${formatDuration(email.delayBetweenMs)} apart` : 'No extra delay'}, {email.hourlyLimit}/hour,{' '}
              {email.totalRecipients} recipients
            </Meta>
          </dl>

          {email.lastError && (
            <div className="bg-red-50/50 p-5 text-sm text-red-700">
              <span className="font-medium">Last error:</span> {email.lastError}
            </div>
          )}

          <div className="p-5">
            <div className="text-sm leading-relaxed whitespace-pre-wrap text-gray-800">{email.body}</div>
          </div>
        </Card>
      )}
    </div>
  );
}
