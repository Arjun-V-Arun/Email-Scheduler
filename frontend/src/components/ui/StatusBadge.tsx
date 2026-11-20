import { AlertCircle, CheckCircle2, Clock, Gauge, Send } from 'lucide-react';
import type { ComponentType } from 'react';
import type { EmailStatus } from '@/api/types';
import { cn } from '@/lib/cn';

const styles: Record<EmailStatus, { label: string; className: string; Icon: ComponentType<{ className?: string }> }> = {
  scheduled: { label: 'Scheduled', className: 'bg-amber-50 text-amber-700 ring-amber-200', Icon: Clock },
  throttled: { label: 'Rate limited', className: 'bg-orange-50 text-orange-700 ring-orange-200', Icon: Gauge },
  sending: { label: 'Sending', className: 'bg-sky-50 text-sky-700 ring-sky-200', Icon: Send },
  sent: { label: 'Sent', className: 'bg-brand-50 text-brand-700 ring-brand-200', Icon: CheckCircle2 },
  failed: { label: 'Failed', className: 'bg-red-50 text-red-700 ring-red-200', Icon: AlertCircle },
};

export function StatusBadge({ status, title }: { status: EmailStatus; title?: string }) {
  const { label, className, Icon } = styles[status];
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        className,
      )}
    >
      <Icon className={cn('size-3.5', status === 'sending' && 'animate-pulse')} />
      {label}
    </span>
  );
}
