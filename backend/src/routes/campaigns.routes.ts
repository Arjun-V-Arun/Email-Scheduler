import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/httpError';
import { currentUser } from '../middleware/auth';
import { MAX_RECIPIENTS, scheduleCampaign } from '../services/campaigns';

export const campaignsRouter = Router();

const scheduleSchema = z.object({
  senderId: z.string().uuid(),
  subject: z.string().trim().min(1).max(500),
  body: z.string().trim().min(1).max(50_000),
  recipients: z.array(z.string().max(320)).min(1).max(MAX_RECIPIENTS * 2),
  startAt: z.coerce.date().optional(),
  delayBetweenSeconds: z.coerce.number().int().min(0).max(3600).default(0),
  hourlyLimit: z.coerce.number().int().min(1).max(100_000),
});

/**
 * POST /api/campaigns
 * Header `Idempotency-Key` (recommended): repeating a request with the same key
 * returns the original campaign instead of scheduling the emails twice.
 */
campaignsRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const input = scheduleSchema.parse(req.body);
  const idempotencyKey = req.header('Idempotency-Key') ?? randomUUID();
  if (idempotencyKey.length > 200) throw new HttpError(400, 'Idempotency-Key too long');

  const result = await scheduleCampaign({
    userId: user.sub,
    senderId: input.senderId,
    subject: input.subject,
    body: input.body,
    recipients: input.recipients,
    startAt: input.startAt ?? new Date(),
    delayBetweenSeconds: input.delayBetweenSeconds,
    hourlyLimit: input.hourlyLimit,
    idempotencyKey,
  });
  res.status(result.replayed ? 200 : 201).json(result);
});
