import { Clock, ExternalLink, PenSquare, Send } from 'lucide-react';
import type { ComponentType } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { authUrls } from '@/api/client';
import { useCounts } from '@/api/hooks';
import { cn } from '@/lib/cn';
import { SendingLimits } from '../sidebar/SendingLimits';
import { SlackCard } from '../sidebar/SlackCard';
import { Button } from '../ui/Button';
import { Logo } from './Logo';

function NavItem({ to, label, count, icon: Icon }: { to: string; label: string; count?: number; icon: ComponentType<{ className?: string }> }) {
  return (
    <NavLink
      to={to}
      end
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
          isActive ? 'bg-brand-50 text-brand-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
        )
      }
    >
      <Icon className="size-4" />
      <span className="flex-1">{label}</span>
      {count !== undefined && <span className="text-xs tabular-nums text-gray-400">{count.toLocaleString()}</span>}
    </NavLink>
  );
}

export function Sidebar() {
  const navigate = useNavigate();
  const { data: counts } = useCounts();

  return (
    <aside className="flex w-full shrink-0 flex-col gap-6 border-b border-gray-200 bg-white px-4 py-5 md:sticky md:top-0 md:h-screen md:w-64 md:border-r md:border-b-0">
      <div className="px-2">
        <Logo />
      </div>

      <Button variant="outline" size="lg" icon={<PenSquare className="size-4" />} onClick={() => navigate('/compose')}>
        Compose
      </Button>

      <nav className="flex flex-col gap-1">
        <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">Core</p>
        <NavItem to="/dashboard" label="Scheduled" count={counts?.scheduled} icon={Clock} />
        <NavItem to="/dashboard/sent" label="Sent" count={counts?.sent} icon={Send} />
      </nav>

      <div className="mt-auto hidden flex-col gap-3 md:flex">
        <SendingLimits />
        <SlackCard />
        <a
          href={authUrls.queueDashboard}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800"
        >
          Queue dashboard (BullMQ)
          <ExternalLink className="size-3.5" />
        </a>
      </div>
    </aside>
  );
}
