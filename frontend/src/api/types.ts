export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

export type EmailStatus = 'scheduled' | 'throttled' | 'sending' | 'sent' | 'failed';
export type Tab = 'scheduled' | 'sent';

export interface EmailListItem {
  id: string;
  campaignId: string;
  to: string;
  status: EmailStatus;
  scheduledAt: string;
  sentAt: string | null;
  failedAt: string | null;
  attempts: number;
  lastError: string | null;
  previewUrl: string | null;
  subject: string;
  preview: string;
  senderName: string;
  senderEmail: string;
}

export interface EmailDetail extends EmailListItem {
  body: string;
  campaignStartAt: string;
  delayBetweenMs: number;
  hourlyLimit: number;
  totalRecipients: number;
  messageId: string | null;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  /** Set when a search query was used: which engine answered it. */
  engine?: 'elasticsearch' | 'postgres';
}

export type Counts = Record<Tab, number>;

export interface Sender {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AppConfig {
  limits: {
    perSenderPerWindow: number;
    globalPerWindow: number | null;
    minDelayBetweenSendsMs: number;
    windowSeconds: number;
    workerConcurrency: number;
    maxRecipients: number;
  };
  window: { start: string; end: string };
  usage: { senderId: string; email: string; sentThisWindow: number }[];
  queue: Record<'wait' | 'delayed' | 'active' | 'completed' | 'failed', number>;
  slackEnabled: boolean;
}

export interface SlackStatus {
  enabled: boolean;
  connected: boolean;
  teamName: string | null;
  channel: string | null;
}

export interface ScheduleRequest {
  senderId: string;
  subject: string;
  body: string;
  recipients: string[];
  startAt?: string;
  delayBetweenSeconds: number;
  hourlyLimit: number;
}

export interface ScheduleResponse {
  campaign: { id: string; subject: string; totalRecipients: number };
  scheduled: number;
  firstSendAt: string | null;
  lastSendAt: string | null;
  replayed: boolean;
}
