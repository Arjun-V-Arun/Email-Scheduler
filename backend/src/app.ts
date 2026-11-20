import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { logger } from './lib/logger';
import { requireAuth, requireAuthPage } from './middleware/auth';
import { errorHandler, notFound } from './middleware/errors';
import { emailQueue } from './queue/emailQueue';
import { authRouter } from './routes/auth.routes';
import { campaignsRouter } from './routes/campaigns.routes';
import { emailsRouter } from './routes/emails.routes';
import { sendersRouter } from './routes/senders.routes';
import { slackRouter } from './routes/slack.routes';
import { systemRouter } from './routes/system.routes';

export const BULL_BOARD_PATH = '/admin/queues';

function bullBoardRouter() {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(BULL_BOARD_PATH);
  createBullBoard({
    queues: [new BullMQAdapter(emailQueue)],
    serverAdapter,
    options: { uiConfig: { boardTitle: 'ReachInbox Scheduler' } },
  });
  return serverAdapter.getRouter();
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
  app.use(cors({ origin: env.FRONTEND_URL, credentials: true }));
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/health' || (req.url ?? '').startsWith(BULL_BOARD_PATH) },
    }),
  );

  app.use('/api', systemRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/slack', slackRouter);
  app.use('/api/emails', requireAuth, emailsRouter);
  app.use('/api/campaigns', requireAuth, campaignsRouter);
  app.use('/api/senders', requireAuth, sendersRouter);

  // Live BullMQ dashboard (login required)
  app.use(BULL_BOARD_PATH, requireAuthPage, bullBoardRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
