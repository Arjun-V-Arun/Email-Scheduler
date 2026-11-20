import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/httpError';
import { currentUser } from '../middleware/auth';
import { countByTab, getEmailDetail, listEmails } from '../services/emailQueries';

export const emailsRouter = Router();

const listSchema = z.object({
  tab: z.enum(['scheduled', 'sent']).default('scheduled'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
});

/** GET /api/emails?tab=scheduled|sent&page=1&pageSize=20&q=search (q uses Elasticsearch) */
emailsRouter.get('/', async (req, res) => {
  const user = currentUser(req);
  const params = listSchema.parse(req.query);
  res.json(await listEmails({ userId: user.sub, ...params }));
});

emailsRouter.get('/counts', async (req, res) => {
  res.json(await countByTab(currentUser(req).sub));
});

emailsRouter.get('/:id', async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw new HttpError(404, 'Email not found');
  const email = await getEmailDetail(currentUser(req).sub, id.data);
  if (!email) throw new HttpError(404, 'Email not found');
  res.json(email);
});
