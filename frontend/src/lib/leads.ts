const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedLeads {
  emails: string[];
  duplicates: number;
}

/**
 * Pulls every email address out of a CSV or plain-text file, whatever the
 * column layout (header row, extra columns, quoted cells, one per line...).
 */
export function parseLeads(text: string): ParsedLeads {
  const found = text.match(EMAIL_IN_TEXT) ?? [];
  const unique = new Set(found.map((e) => e.toLowerCase()));
  return { emails: [...unique], duplicates: found.length - unique.size };
}

export function mergeLeads(existing: string[], incoming: string[]): { merged: string[]; added: number } {
  const set = new Set(existing);
  let added = 0;
  for (const e of incoming) {
    if (!set.has(e)) {
      set.add(e);
      added++;
    }
  }
  return { merged: [...set], added };
}
