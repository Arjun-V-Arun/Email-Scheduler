import type { NextFunction, Request, Response } from 'express';
import { SESSION_COOKIE, verifySession, type SessionClaims } from '../auth/tokens';
import { env } from '../config/env';

function readSession(req: Request): SessionClaims | null {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[SESSION_COOKIE];
  return token ? verifySession(token) : null;
}

/** API guard: 401 JSON when there is no valid session. */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  req.user = session;
  next();
}

/** Page guard (Bull Board): redirect to the frontend login instead of returning JSON. */
export function requireAuthPage(req: Request, res: Response, next: NextFunction) {
  const session = readSession(req);
  if (!session) {
    res.redirect(`${env.FRONTEND_URL}/login`);
    return;
  }
  req.user = session;
  next();
}

/** Narrow helper for handlers mounted behind requireAuth. */
export function currentUser(req: Request): SessionClaims {
  if (!req.user) throw new Error('requireAuth middleware missing');
  return req.user;
}
