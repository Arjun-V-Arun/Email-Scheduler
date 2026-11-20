import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden className={cn('size-4 animate-spin', className)} />;
}

export function FullPageSpinner() {
  return (
    <div className="flex h-full items-center justify-center text-gray-400">
      <Spinner className="size-6" />
    </div>
  );
}
