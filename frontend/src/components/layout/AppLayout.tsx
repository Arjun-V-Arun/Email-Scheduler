import { useEffect } from 'react';
import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { User } from '@/api/types';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

const SLACK_MESSAGES: Record<string, [kind: 'success' | 'error', text: string]> = {
  connected: ['success', 'Slack connected. Rate-limit alerts will post to your channel.'],
  denied: ['error', 'Slack connection was cancelled.'],
  invalid_state: ['error', 'Slack connection expired, please try again.'],
  error: ['error', 'Could not connect Slack. Check the backend logs.'],
};

/** Shows the result of the Slack OAuth round trip (?slack=...) once, then cleans the URL. */
function useSlackRedirectToast() {
  const [params, setParams] = useSearchParams();
  const result = params.get('slack');
  useEffect(() => {
    if (!result) return;
    const [kind, text] = SLACK_MESSAGES[result] ?? SLACK_MESSAGES.error;
    toast[kind](text);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('slack');
        return next;
      },
      { replace: true },
    );
  }, [result, setParams]);
}

export function AppLayout({ user }: { user: User }) {
  const { pathname } = useLocation();
  useSlackRedirectToast();
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header user={user} showSearch={pathname.startsWith('/dashboard')} />
        <main className="flex-1 px-4 py-6 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
