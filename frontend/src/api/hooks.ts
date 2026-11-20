import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type {
  AppConfig,
  Counts,
  EmailDetail,
  EmailListItem,
  Paginated,
  ScheduleRequest,
  ScheduleResponse,
  Sender,
  SlackStatus,
  Tab,
  User,
} from './types';

/** Lists refresh on an interval so emails visibly move from Scheduled to Sent. */
const LIVE_REFRESH_MS = 5_000;

export const queryKeys = {
  me: ['me'] as const,
  emails: (tab: Tab, page: number, q: string) => ['emails', tab, page, q] as const,
  email: (id: string) => ['email', id] as const,
  counts: ['counts'] as const,
  senders: ['senders'] as const,
  config: ['config'] as const,
  slack: ['slack'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      try {
        const { user } = await api<{ user: User }>('/auth/me');
        return user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(queryKeys.me, null);
    },
  });
}

export function useEmails(tab: Tab, page: number, q: string, pageSize = 20) {
  const params = new URLSearchParams({ tab, page: String(page), pageSize: String(pageSize) });
  if (q) params.set('q', q);
  return useQuery({
    queryKey: queryKeys.emails(tab, page, q),
    queryFn: () => api<Paginated<EmailListItem>>(`/emails?${params.toString()}`),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useEmail(id: string) {
  return useQuery({
    queryKey: queryKeys.email(id),
    queryFn: () => api<EmailDetail>(`/emails/${id}`),
    refetchInterval: (query) =>
      query.state.data && ['sent', 'failed'].includes(query.state.data.status) ? false : LIVE_REFRESH_MS,
  });
}

export function useCounts() {
  return useQuery({
    queryKey: queryKeys.counts,
    queryFn: () => api<Counts>('/emails/counts'),
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useSenders() {
  return useQuery({ queryKey: queryKeys.senders, queryFn: () => api<Sender[]>('/senders') });
}

export function useCreateSender() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name?: string) => api<Sender>('/senders', { method: 'POST', json: { name } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.senders });
      qc.invalidateQueries({ queryKey: queryKeys.config });
    },
  });
}

export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: () => api<AppConfig>('/config'),
    refetchInterval: LIVE_REFRESH_MS,
  });
}

export function useScheduleCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: ScheduleRequest; idempotencyKey: string }) =>
      api<ScheduleResponse>('/campaigns', {
        method: 'POST',
        json: body,
        headers: { 'Idempotency-Key': idempotencyKey },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['emails'] });
      qc.invalidateQueries({ queryKey: queryKeys.counts });
      qc.invalidateQueries({ queryKey: queryKeys.config });
    },
  });
}

export function useSlackStatus() {
  return useQuery({ queryKey: queryKeys.slack, queryFn: () => api<SlackStatus>('/slack/status') });
}

export function useDisconnectSlack() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/slack', { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.slack }),
  });
}

export function useTestSlack() {
  return useMutation({
    mutationFn: () => api<{ delivered: boolean }>('/slack/test', { method: 'POST' }),
  });
}
