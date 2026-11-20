import { toLocalInputValue } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Input } from '../ui/Field';

interface Preset {
  label: string;
  value: () => string; // '' means "now"
}

const at = (daysAhead: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  d.setHours(hour, 0, 0, 0);
  return toLocalInputValue(d);
};

const PRESETS: Preset[] = [
  { label: 'Now', value: () => '' },
  { label: 'In 2 min', value: () => toLocalInputValue(new Date(Date.now() + 2 * 60_000)) },
  { label: 'In 1 hour', value: () => toLocalInputValue(new Date(Date.now() + 3_600_000)) },
  { label: 'Tomorrow 9 AM', value: () => at(1, 9) },
];

/** `value` is a datetime-local string in the user's time zone, or '' for "start now". */
export function StartTimePicker({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        type="datetime-local"
        value={value}
        min={toLocalInputValue(new Date())}
        onChange={(e) => onChange(e.target.value)}
        className={cn(!value && 'text-gray-400')}
      />
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => {
          const active = p.label === 'Now' && !value;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange(p.value())}
              className={cn(
                'rounded-full px-2.5 py-1 text-xs ring-1 ring-inset transition-colors',
                active ? 'bg-brand-50 text-brand-700 ring-brand-200' : 'text-gray-600 ring-gray-200 hover:bg-gray-50',
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
