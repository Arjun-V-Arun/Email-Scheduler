import { randomBytes } from 'node:crypto';
import { Router, type CookieOptions } from 'express';
import { googleAuthUrl, profileFromCode } from '../auth/google';
import { OAUTH_STATE_COOKIE, SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from '../auth/tokens';
import { env, googleEnabled } from '../config/env';
import { db } from '../db/client';
import { users } from '../db/schema';
import { logger } from '../lib/logger';
import { currentUser, requireAuth } from '../middleware/auth';
import { ensureSenders } from '../services/senders';

export const authRouter = Router();

const baseCookie: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: env.NODE_ENV === 'production',
  path: '/',
};

const loginRedirect = (reason: string) => `${env.FRONTEND_URL}/login?error=${encodeURIComponent(reason)}`;

authRouter.get('/google', (_req, res) => {
  if (!googleEnabled) {
    res.redirect(loginRedirect('google_not_configured'));
    return;
  }
  const state = randomBytes(16).toString('hex');
  res.cookie(OAUTH_STATE_COOKIE, state, { ...baseCookie, maxAge: 10 * 60_000 });
  res.redirect(googleAuthUrl(state));
});

authRouter.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const expectedState = req.cookies?.[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, baseCookie);

  if (error) return res.redirect(loginRedirect(error));
  if (!code || !state || state !== expectedState) return res.redirect(loginRedirect('invalid_state'));

  try {
    const profile = await profileFromCode(code);
    const [user] = await db
      .insert(users)
      .values(profile)
      .onConflictDoUpdate({
        target: users.googleId,
        set: { email: profile.email, name: profile.name, avatarUrl: profile.avatarUrl },
      })
      .returning();

    const token = signSession({ sub: user.id, email: user.email, name: user.name, avatarUrl: user.avatarUrl });
    res.cookie(SESSION_COOKIE, token, { ...baseCookie, maxAge: SESSION_TTL_SECONDS * 1000 });

    // Provision Ethereal sender accounts in the background on first login
    ensureSenders(user.id).catch((err) => logger.warn({ err: err.message }, 'sender provisioning failed'));
    return res.redirect(`${env.FRONTEND_URL}/dashboard`);
  } catch (err) {
    logger.error({ err }, 'google login failed');
    return res.redirect(loginRedirect('google_login_failed'));
  }
});

authRouter.get('/me', requireAuth, (req, res) => {
  const u = currentUser(req);
  res.json({ user: { id: u.sub, email: u.email, name: u.name, avatarUrl: u.avatarUrl } });
});

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE, baseCookie);
  res.status(204).end();
});
