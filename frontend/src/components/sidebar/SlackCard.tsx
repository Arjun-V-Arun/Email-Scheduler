import { useState } from 'react';
import { toast } from 'sonner';
import { authUrls, errorMessage } from '@/api/client';
import { useDisconnectSlack, useSlackStatus, useTestSlack } from '@/api/hooks';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

function SlackGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path fill="#E01E5A" d="M6.2 14.6a2.1 2.1 0 1 1-2.1-2.1h2.1v2.1Zm1 0a2.1 2.1 0 1 1 4.2 0v5.3a2.1 2.1 0 1 1-4.2 0v-5.3Z" />
      <path fill="#36C5F0" d="M9.4 6.2a2.1 2.1 0 1 1 2.1-2.1v2.1H9.4Zm0 1a2.1 2.1 0 1 1 0 4.2H4.1a2.1 2.1 0 1 1 0-4.2h5.3Z" />
      <path fill="#2EB67D" d="M17.8 9.4a2.1 2.1 0 1 1 2.1 2.1h-2.1V9.4Zm-1 0a2.1 2.1 0 1 1-4.2 0V4.1a2.1 2.1 0 1 1 4.2 0v5.3Z" />
      <path fill="#ECB22E" d="M14.6 17.8a2.1 2.1 0 1 1-2.1 2.1v-2.1h2.1Zm0-1a2.1 2.1 0 1 1 0-4.2h5.3a2.1 2.1 0 1 1 0 4.2h-5.3Z" />
    </svg>
  );
}

export function SlackCard() {
  const { data, isLoading } = useSlackStatus();
  const disconnect = useDisconnectSlack();
  const test = useTestSlack();
  const [confirming, setConfirming] = useState(false);

  if (isLoading || !data) return null;

  if (!data.enabled) {
    return (
      <div className="rounded-xl border border-dashed border-gray-200 p-3 text-[11px] text-gray-400">
        Slack alerts are off: set SLACK_CLIENT_ID / SECRET / REDIRECT_URI on the backend.
      </div>
    );
  }

  const sendTest = () =>
    test.mutate(undefined, {
      onSuccess: ({ delivered }) =>
        delivered ? toast.success('Test message sent to Slack') : toast.error('Slack did not accept the message'),
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-center gap-2">
        <SlackGlyph className="size-4" />
        <span className="text-xs font-semibold text-gray-700">Slack alerts</span>
        {data.connected && <span className="ml-auto size-2 rounded-full bg-brand-500" title="Connected" />}
      </div>
      {data.connected ? (
        <>
          <p className="mt-1.5 text-[11px] leading-snug text-gray-500">
            Posting to <span className="font-medium text-gray-700">{data.channel}</span>
            {data.teamName && <> in {data.teamName}</>} when a sender hits its hourly limit.
          </p>
          <div className="mt-2.5 flex gap-1.5">
            <Button size="sm" variant="secondary" onClick={sendTest} loading={test.isPending}>
              Send test
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
              Disconnect
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1.5 text-[11px] leading-snug text-gray-500">Get a message when a sender hits its hourly limit.</p>
          <Button size="sm" variant="secondary" className="mt-2.5 w-full" onClick={() => (window.location.href = authUrls.slackConnect)}>
            Connect Slack
          </Button>
        </>
      )}
      <Modal
        open={confirming}
        title="Disconnect Slack?"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={disconnect.isPending}
              onClick={() =>
                disconnect.mutate(undefined, {
                  onSuccess: () => {
                    setConfirming(false);
                    toast.success('Slack disconnected');
                  },
                  onError: (err) => toast.error(errorMessage(err)),
                })
              }
            >
              Disconnect
            </Button>
          </>
        }
      >
        Rate-limit alerts will stop until you connect again. Scheduled emails are not affected.
      </Modal>
    </div>
  );
}
