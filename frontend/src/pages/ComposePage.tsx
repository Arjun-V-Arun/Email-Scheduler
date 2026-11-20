import { ArrowLeft, CalendarClock, Info, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { errorMessage } from '@/api/client';
import { useConfig, useScheduleCampaign, useSenders } from '@/api/hooks';
import { AddSenderModal } from '@/components/compose/AddSenderModal';
import { RecipientsInput } from '@/components/compose/RecipientsInput';
import { StartTimePicker } from '@/components/compose/StartTimePicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { formatDuration, formatShort, pluralise } from '@/lib/format';
import { estimateLastSend } from '@/lib/schedulePreview';

type Errors = Partial<Record<'sender' | 'recipients' | 'subject' | 'body' | 'delay' | 'hourly' | 'startAt', string>>;

/** One key per compose session: a double-clicked Schedule is deduplicated by the API. */
const newIdempotencyKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function ComposePage() {
  const navigate = useNavigate();
  const { data: senders, isLoading: sendersLoading, isError: sendersError, error: sendersErr } = useSenders();
  const { data: config } = useConfig();
  const schedule = useScheduleCampaign();

  const [senderId, setSenderId] = useState('');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [startAt, setStartAt] = useState('');
  const [delaySeconds, setDelaySeconds] = useState('2');
  const [hourlyLimit, setHourlyLimit] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [addingSender, setAddingSender] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    if (!senderId && senders?.length) setSenderId(senders[0].id);
  }, [senders, senderId]);

  useEffect(() => {
    if (!hourlyLimit && config) setHourlyLimit(String(config.limits.perSenderPerWindow));
  }, [config, hourlyLimit]);

  const preview = useMemo(() => {
    if (!config || recipients.length === 0) return null;
    const limits = config.limits;
    const hourly = Number(hourlyLimit) || limits.perSenderPerWindow;
    const caps = [hourly, limits.perSenderPerWindow, ...(limits.globalPerWindow ? [limits.globalPerWindow] : [])];
    const perWindow = Math.min(...caps);
    const stepMs = Math.max((Number(delaySeconds) || 0) * 1000, limits.minDelayBetweenSendsMs);
    const start = startAt ? new Date(startAt).getTime() : Date.now();
    const last = estimateLastSend({
      count: recipients.length,
      startAt: start,
      stepMs,
      perWindowLimit: perWindow,
      windowMs: limits.windowSeconds * 1000,
    });
    return { perWindow, stepMs, start, last, capped: perWindow < hourly };
  }, [config, recipients.length, hourlyLimit, delaySeconds, startAt]);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!senderId) e.sender = 'Choose a sender';
    if (recipients.length === 0) e.recipients = 'Add at least one recipient or upload a list';
    if (config && recipients.length > config.limits.maxRecipients) e.recipients = `At most ${config.limits.maxRecipients.toLocaleString()} recipients`;
    if (!subject.trim()) e.subject = 'Subject is required';
    if (!body.trim()) e.body = 'Write a message';
    const d = Number(delaySeconds);
    if (!Number.isInteger(d) || d < 0 || d > 3600) e.delay = '0 to 3600 seconds';
    const h = Number(hourlyLimit);
    if (!Number.isInteger(h) || h < 1) e.hourly = 'At least 1';
    if (startAt && new Date(startAt).getTime() < Date.now() - 60_000) e.startAt = 'Pick a time in the future';
    return e;
  };

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      toast.error('Please fix the highlighted fields');
      return;
    }
    schedule.mutate(
      {
        idempotencyKey,
        body: {
          senderId,
          subject: subject.trim(),
          body,
          recipients,
          startAt: startAt ? new Date(startAt).toISOString() : undefined,
          delayBetweenSeconds: Number(delaySeconds),
          hourlyLimit: Number(hourlyLimit),
        },
      },
      {
        onSuccess: (res) => {
          toast.success(`${pluralise(res.scheduled, 'email')} scheduled`, {
            description: res.firstSendAt ? `First at ${formatShort(res.firstSendAt)}, last at ${formatShort(res.lastSendAt)}` : undefined,
          });
          navigate('/dashboard');
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-5 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Back">
          <ArrowLeft className="size-5" />
        </button>
        <h1 className="text-xl font-semibold text-gray-900">Compose New Email</h1>
      </div>

      <form onSubmit={onSubmit} noValidate>
        <Card className="divide-y divide-gray-100">
          <div className="grid gap-5 p-5 md:grid-cols-[1fr_auto] md:items-end">
            <Field label="From" error={errors.sender ?? (sendersError ? errorMessage(sendersErr) : undefined)}>
              {(id) => (
                <Select id={id} value={senderId} onChange={(e) => setSenderId(e.target.value)} disabled={sendersLoading} invalid={!!errors.sender}>
                  {sendersLoading && <option>Setting up your Ethereal senders...</option>}
                  {senders?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} &lt;{s.email}&gt;
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Button variant="ghost" icon={<Plus className="size-4" />} onClick={() => setAddingSender(true)}>
              Add sender
            </Button>
          </div>

          <div className="p-5">
            <Field label="To" error={errors.recipients}>
              {() => <RecipientsInput value={recipients} onChange={setRecipients} invalid={!!errors.recipients} />}
            </Field>
          </div>

          <div className="p-5">
            <Field label="Subject" error={errors.subject}>
              {(id) => (
                <Input id={id} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Quick question about your outbound" invalid={!!errors.subject} maxLength={500} />
              )}
            </Field>
          </div>

          <div className="grid gap-5 p-5 md:grid-cols-3">
            <Field label="Start time" error={errors.startAt} hint={startAt ? undefined : 'Starts as soon as you schedule'}>
              {(id) => <StartTimePicker id={id} value={startAt} onChange={setStartAt} />}
            </Field>
            <Field label="Delay between emails (seconds)" error={errors.delay} hint={config && `Server minimum: ${formatDuration(config.limits.minDelayBetweenSendsMs)}`}>
              {(id) => <Input id={id} type="number" min={0} max={3600} value={delaySeconds} onChange={(e) => setDelaySeconds(e.target.value)} invalid={!!errors.delay} />}
            </Field>
            <Field
              label="Hourly limit"
              error={errors.hourly}
              hint={config && `Sender cap: ${config.limits.perSenderPerWindow} per ${config.limits.windowSeconds === 3600 ? 'hour' : formatDuration(config.limits.windowSeconds * 1000)}`}
            >
              {(id) => <Input id={id} type="number" min={1} value={hourlyLimit} onChange={(e) => setHourlyLimit(e.target.value)} invalid={!!errors.hourly} />}
            </Field>
          </div>

          <div className="p-5">
            <Field label="Message" error={errors.body}>
              {(id) => (
                <Textarea id={id} rows={10} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Hi there, ..." invalid={!!errors.body} />
              )}
            </Field>
          </div>

          <div className="flex flex-col gap-4 bg-gray-50/60 p-5 md:flex-row md:items-center md:justify-between">
            <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-500">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              {preview ? (
                <span>
                  {pluralise(recipients.length, 'email')}, starting {startAt ? formatShort(new Date(preview.start).toISOString()) : 'now'}, at least{' '}
                  {formatDuration(preview.stepMs)} apart, max {preview.perWindow} per {config!.limits.windowSeconds === 3600 ? 'hour' : 'window'}
                  {preview.capped && ' (sender cap applies)'}. Last email around{' '}
                  <span className="font-medium text-gray-700">{preview.last ? formatShort(new Date(preview.last).toISOString()) : '-'}</span>.
                </span>
              ) : (
                <span>Add recipients to see when the last email will go out.</span>
              )}
            </p>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" onClick={() => navigate('/dashboard')}>
                Cancel
              </Button>
              <Button type="submit" loading={schedule.isPending} icon={<CalendarClock className="size-4" />}>
                Schedule
              </Button>
            </div>
          </div>
        </Card>
      </form>

      <AddSenderModal open={addingSender} onClose={() => setAddingSender(false)} onCreated={(s) => setSenderId(s.id)} />
    </div>
  );
}
