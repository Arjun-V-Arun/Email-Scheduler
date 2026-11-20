import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/httpError';
import { currentUser } from '../middleware/auth';
import { createSender, ensureSenders, listSenders, toPublicSender } from '../services/senders';

export const sendersRouter = Router();

const MAX_SENDERS = 10;

sendersRouter.get('/', async (req, res) => {
  const list = await ensureSenders(currentUser(req).sub);
  res.json(list.map(toPublicSender));
});

/** Creates one more Ethereal mailbox for this user (multiple senders). */
sendersRouter.post('/', async (req, res) => {
  const user = currentUser(req);
  const { name } = z.object({ name: z.string().trim().max(80).optional() }).parse(req.body ?? {});
  const existing = await listSenders(user.sub);
  if (existing.length >= MAX_SENDERS) throw new HttpError(400, `At most ${MAX_SENDERS} senders per user`);
  const sender = await createSender(user.sub, name);
  res.status(201).json(toPublicSender(sender));
});
