import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { User } from '@/api/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { UserMenu } from './UserMenu';

/** Search box that writes `?q=` (debounced); the list page reads it. */
function SearchBox() {
  const [params, setParams] = useSearchParams();
  const [value, setValue] = useState(params.get('q') ?? '');
  const debounced = useDebouncedValue(value.trim(), 300);

  useEffect(() => {
    if ((params.get('q') ?? '') === debounced) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debounced) next.set('q', debounced);
        else next.delete('q');
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  }, [debounced, params, setParams]);

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-gray-400" />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search by recipient, subject or content"
        className="h-10 w-full rounded-lg border border-gray-200 bg-gray-50 pr-9 pl-9 text-sm placeholder:text-gray-400 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100 focus:outline-none"
      />
      {value && (
        <button
          onClick={() => setValue('')}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-600"
          aria-label="Clear search"
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export function Header({ user, showSearch }: { user: User; showSearch: boolean }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-gray-200 bg-white/90 px-4 backdrop-blur md:px-8">
      <div className="flex-1">{showSearch && <SearchBox />}</div>
      <UserMenu user={user} />
    </header>
  );
}
