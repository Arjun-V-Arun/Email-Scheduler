import { Router } from 'express';
import { signSlackState, verifySlackState } from '../auth/tokens';
import { env, slackEnabled } from '../config/env';
import { HttpError } from '../lib/httpError';
import { logger } from '../lib/logger';
import { currentUser, requireAuth } from '../middleware/auth';
import { buildAuthorizeUrl, completeOAuth, disconnect, getIntegration, postToUser } from '../services/slack';

export const slackRouter = Router();

const back = (result: string) => `${env.FRONTEND_URL}/dashboard?slack=${encodeURIComponent(result)}`;

slackRouter.get('/status', requireAuth, async (req, res) => {
  const integration = slackEnabled ? await getIntegration(currentUser(req).sub) : undefined;
  res.json({
    enabled: slackEnabled,
    connected: Boolean(integration),
    teamName: integration?.teamName ?? null,
    channel: integration?.channel ?? null,
  });
});

/** Starts the real Slack OAuth v2 flow ("Add to Slack" with the incoming-webhook scope). */
slackRouter.get('/connect', requireAuth, (req, res) => {
  if (!slackEnabled) throw new HttpError(400, 'Slack is not configured on the server');
  res.redirect(buildAuthorizeUrl(signSlackState(currentUser(req).sub)));
});

/** Slack redirects here (must be HTTPS). The signed `state` tells us which user is connecting. */
slackRouter.get('/callback', async (req, res) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  if (error) return res.redirect(back(error === 'access_denied' ? 'denied' : 'error'));
  const userId = state ? verifySlackState(state) : null;
  if (!code || !userId) return res.redirect(back('invalid_state'));
  try {
    await completeOAuth(userId, code);
    return res.redirect(back('connected'));
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'slack oauth callback failed');
    return res.redirect(back('error'));
  }
});

slackRouter.post('/test', requireAuth, async (req, res) => {
  const delivered = await postToUser(
    currentUser(req).sub,
    'ReachInbox Scheduler is connected. Rate-limit alerts will be posted in this channel.',
  );
  res.json({ delivered });
});

slackRouter.delete('/', requireAuth, async (req, res) => {
  await disconnect(currentUser(req).sub);
  res.status(204).end();
});
