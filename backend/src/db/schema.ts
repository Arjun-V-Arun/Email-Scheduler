import {
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  googleId: text('google_id').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: createdAt(),
});

/** SMTP identities a user can send from (Ethereal test accounts). */
export const senders = pgTable(
  'senders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    smtpHost: text('smtp_host').notNull(),
    smtpPort: integer('smtp_port').notNull(),
    smtpUser: text('smtp_user').notNull(),
    smtpPass: text('smtp_pass').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('senders_user_idx').on(t.userId)],
);

/** One "Compose New Email" submission: shared subject/body plus pacing settings. */
export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => senders.id, { onDelete: 'restrict' }),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    delayBetweenMs: integer('delay_between_ms').notNull(),
    hourlyLimit: integer('hourly_limit').notNull(),
    totalRecipients: integer('total_recipients').notNull(),
    // Client-supplied key so a double-clicked "Schedule" never creates two campaigns
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('campaigns_user_idem_uq').on(t.userId, t.idempotencyKey)],
);

export const emailStatus = pgEnum('email_status', [
  'scheduled', // waiting for its delayed job to fire
  'throttled', // hit an hourly limit; pushed into the next window
  'sending', // claimed by a worker (lease held in locked_at)
  'sent',
  'failed',
]);

export type EmailStatus = (typeof emailStatus.enumValues)[number];

/** One row per recipient. The row id doubles as the BullMQ job id (email-<id>). */
export const emails = pgTable(
  'emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => senders.id, { onDelete: 'restrict' }),
    toEmail: text('to_email').notNull(),
    sequence: integer('sequence').notNull(),
    status: emailStatus('status').notNull().default('scheduled'),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    messageId: text('message_id'),
    previewUrl: text('preview_url'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('emails_campaign_recipient_uq').on(t.campaignId, t.toEmail),
    index('emails_user_status_sched_idx').on(t.userId, t.status, t.scheduledAt),
    index('emails_status_idx').on(t.status),
  ],
);

/** Slack connection per user (tenant), created by the OAuth "Add to Slack" flow. */
export const slackIntegrations = pgTable('slack_integrations', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  teamId: text('team_id'),
  teamName: text('team_name'),
  channel: text('channel'),
  webhookUrl: text('webhook_url').notNull(),
  accessToken: text('access_token'),
  createdAt: createdAt(),
});

export type User = typeof users.$inferSelect;
export type Sender = typeof senders.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type Email = typeof emails.$inferSelect;
export type SlackIntegration = typeof slackIntegrations.$inferSelect;
