import nodemailer, { type Transporter } from 'nodemailer';
import type { Sender } from '../db/schema';

/** One pooled SMTP transporter per sender, reused across jobs in this process. */
const transporters = new Map<string, Transporter>();

function transporterFor(sender: Sender): Transporter {
  let t = transporters.get(sender.id);
  if (!t) {
    t = nodemailer.createTransport({
      host: sender.smtpHost,
      port: sender.smtpPort,
      secure: sender.smtpPort === 465,
      auth: { user: sender.smtpUser, pass: sender.smtpPass },
      pool: true,
      maxConnections: 2,
      connectionTimeout: 15_000,
      socketTimeout: 30_000,
    });
    transporters.set(sender.id, t);
  }
  return t;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface OutgoingEmail {
  emailId: string;
  campaignId: string;
  to: string;
  subject: string;
  body: string;
}

export interface SendResult {
  messageId: string;
  previewUrl: string | null;
}

export async function sendEmail(sender: Sender, email: OutgoingEmail): Promise<SendResult> {
  const info = await transporterFor(sender).sendMail({
    from: { name: sender.name, address: sender.email },
    to: email.to,
    subject: email.subject,
    text: email.body,
    html: `<div style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(email.body)}</div>`,
    // Stable Message-ID derived from the row id: if a crash ever forces a resend,
    // the receiving side sees the same id and can de-duplicate it.
    messageId: `<${email.emailId}@reachinbox-scheduler.local>`,
    headers: {
      'X-Scheduler-Email-Id': email.emailId,
      'X-Scheduler-Campaign-Id': email.campaignId,
    },
  });
  const preview = nodemailer.getTestMessageUrl(info);
  return { messageId: info.messageId, previewUrl: preview || null };
}

export async function closeTransporters(): Promise<void> {
  for (const t of transporters.values()) t.close();
  transporters.clear();
}
