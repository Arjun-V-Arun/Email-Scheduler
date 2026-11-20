export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  json?: unknown;
}

/** Thin fetch wrapper: same-origin `/api` (proxied by Vite in dev), cookies included, typed JSON. */
export async function api<T>(path: string, { json, headers, ...init }: RequestOptions = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      Accept: 'application/json',
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  });

  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

/** Turns an API error (including zod field errors) into one readable line for a toast. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.details && typeof err.details === 'object') {
      const first = Object.entries(err.details as Record<string, string[] | undefined>).find(
        ([, msgs]) => msgs?.length,
      );
      if (first) return `${err.message}: ${first[0]} ${first[1]![0].toLowerCase()}`;
    }
    return err.message;
  }
  return err instanceof Error ? err.message : 'Something went wrong';
}

/** Full-page navigations for OAuth flows (the backend redirects onwards). */
export const authUrls = {
  googleLogin: '/api/auth/google',
  slackConnect: '/api/slack/connect',
  queueDashboard: '/admin/queues',
};
