import { FileUp, X } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { EMAIL_RE, mergeLeads, parseLeads } from '@/lib/leads';
import { pluralise } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Button } from '../ui/Button';

const VISIBLE_CHIPS = 8;

interface RecipientsInputProps {
  value: string[];
  onChange: (next: string[]) => void;
  invalid?: boolean;
}

/** Type addresses (Enter / comma) or upload a CSV/TXT of leads; shows how many were detected. */
export function RecipientsInput({ value, onChange, invalid }: RecipientsInputProps) {
  const [draft, setDraft] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const commitDraft = () => {
    const parts = draft.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!parts.length) return;
    const valid = parts.filter((p) => EMAIL_RE.test(p));
    if (valid.length < parts.length) toast.error(`Not a valid email: ${parts.find((p) => !EMAIL_RE.test(p))}`);
    onChange(mergeLeads(value, valid).merged);
    setDraft(valid.length === parts.length ? '' : draft);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['Enter', ',', ';'].includes(e.key)) {
      e.preventDefault();
      commitDraft();
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File is larger than 5 MB');
      return;
    }
    const { emails, duplicates } = parseLeads(await file.text());
    if (!emails.length) {
      toast.error(`No email addresses found in ${file.name}`);
      return;
    }
    const { merged, added } = mergeLeads(value, emails);
    onChange(merged);
    setFileName(file.name);
    toast.success(`${pluralise(emails.length, 'email address')} detected in ${file.name}`, {
      description: [duplicates && `${duplicates} duplicate${duplicates === 1 ? '' : 's'} removed`, added < emails.length && `${emails.length - added} already in the list`]
        .filter(Boolean)
        .join(', ') || undefined,
    });
  };

  const hidden = value.length - VISIBLE_CHIPS;

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          'flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-1.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100',
          invalid && 'border-red-300',
        )}
      >
        {value.slice(0, VISIBLE_CHIPS).map((email) => (
          <span key={email} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pr-1 pl-2.5 text-xs text-brand-700 ring-1 ring-brand-200 ring-inset">
            {email}
            <button
              type="button"
              onClick={() => onChange(value.filter((v) => v !== email))}
              className="rounded-full p-0.5 hover:bg-brand-100"
              aria-label={`Remove ${email}`}
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {hidden > 0 && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-600">+{hidden.toLocaleString()} more</span>}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={commitDraft}
          placeholder={value.length ? '' : 'recipient@example.com, press Enter to add'}
          className="h-7 min-w-48 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-gray-400"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden" onChange={onFile} />
        <Button size="sm" variant="secondary" icon={<FileUp className="size-3.5" />} onClick={() => fileRef.current?.click()}>
          Upload list (CSV / TXT)
        </Button>
        <span className="text-xs text-gray-500">
          {value.length > 0 ? (
            <>
              <span className="font-semibold text-gray-800">{pluralise(value.length, 'email address')}</span> detected
              {fileName && <> (incl. {fileName})</>}
            </>
          ) : (
            'Any column layout works: every email address in the file is picked up.'
          )}
        </span>
        {value.length > 0 && (
          <button
            type="button"
            className="text-xs text-gray-400 underline-offset-2 hover:text-gray-600 hover:underline"
            onClick={() => {
              onChange([]);
              setFileName(null);
            }}
          >
            Clear all
          </button>
        )}
      </div>
    </div>
  );
}
