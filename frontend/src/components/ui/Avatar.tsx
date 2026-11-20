import { useState } from 'react';
import { cn } from '@/lib/cn';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

export function Avatar({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const [broken, setBroken] = useState(false);
  const base = cn('inline-flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full', className);
  if (src && !broken) {
    // Google avatars refuse hotlinking with a referrer
    return <img src={src} alt={name} referrerPolicy="no-referrer" onError={() => setBroken(true)} className={cn(base, 'object-cover')} />;
  }
  return <span className={cn(base, 'bg-brand-100 text-xs font-semibold text-brand-700')}>{initials(name) || '?'}</span>;
}
