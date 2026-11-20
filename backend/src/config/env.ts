import 'dotenv/config';
import { z } from 'zod';

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().default('info'),

  // HTTP
  PORT: z.coerce.number().int().default(4000),
  // Optional HTTPS listener (self-signed). Slack only accepts https:// redirect URLs,
  // so locally the Slack OAuth callback is served from https://localhost:<HTTPS_PORT>.
  HTTPS_PORT: z.coerce.number().int().optional(),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),

  // Datastores
  DATABASE_URL: z.string().default('postgres://scheduler:scheduler@localhost:5432/scheduler'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  ELASTICSEARCH_URL: z.string().default('http://localhost:9200'),
  ELASTICSEARCH_INDEX: z.string().default('emails'),
  // Only for a hosted cluster such as Elastic Cloud; a local container needs no key
  ELASTICSEARCH_API_KEY: optionalString,

  // Auth
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:4000/api/auth/google/callback'),

  // Slack (optional: if unset, "Connect Slack" is hidden and notifications are skipped)
  SLACK_CLIENT_ID: optionalString,
  SLACK_CLIENT_SECRET: optionalString,
  SLACK_REDIRECT_URI: optionalString,

  // SMTP / Ethereal
  ETHEREAL_SENDERS_PER_USER: z.coerce.number().int().min(1).max(10).default(2),
  // Optional pre-created Ethereal accounts: "user1@ethereal.email:pass1;user2@ethereal.email:pass2".
  // When set, these are used instead of creating fresh accounts through the Ethereal API.
  ETHEREAL_ACCOUNTS: optionalString,
  SMTP_HOST: z.string().default('smtp.ethereal.email'),
  SMTP_PORT: z.coerce.number().int().default(587),

  // Throughput, rate limiting, concurrency
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(5),
  MIN_DELAY_BETWEEN_SENDS_MS: z.coerce.number().int().min(0).default(2000),
  MAX_EMAILS_PER_HOUR_PER_SENDER: z.coerce.number().int().min(1).default(200),
  MAX_EMAILS_PER_HOUR_GLOBAL: z.coerce.number().int().min(0).default(0), // 0 disables the global cap
  // Length of a rate-limit window. 3600 = one hour (production). Lower it only to demo rollover.
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).default(3600),
  // Provider-wide throughput cap enforced by BullMQ's Redis-backed limiter (0 disables it)
  QUEUE_LIMITER_MAX: z.coerce.number().int().min(0).default(10),
  QUEUE_LIMITER_DURATION_MS: z.coerce.number().int().min(1).default(1000),
  JOB_ATTEMPTS: z.coerce.number().int().min(1).default(3),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:\n', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

export const RATE_LIMIT_WINDOW_MS = env.RATE_LIMIT_WINDOW_SECONDS * 1000;

export const slackEnabled = Boolean(
  env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET && env.SLACK_REDIRECT_URI,
);

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
