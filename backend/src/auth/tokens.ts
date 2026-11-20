import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export const SESSION_COOKIE = 'rs_session';
export const OAUTH_STATE_COOKIE = 'rs_oauth_state';
export const SESSION_TTL_SECONDS = 7 * 24 * 3600;

export interface SessionClaims {
  sub: string; // user id
  email: string;
  name: string;
  avatarUrl: string | null;
}

export function signSession(claims: SessionClaims): string {
  return jwt.sign(claims, env.JWT_SECRET, { expiresIn: SESSION_TTL_SECONDS, audience: 'session' });
}

export function verifySession(token: string): SessionClaims | null {
  try {
    return jwt.verify(token, env.JWT_SECRET, { audience: 'session' }) as SessionClaims & jwt.JwtPayload;
  } catch {
    return null;
  }
}

/** Short-lived signed `state` for the Slack OAuth round trip: carries the user id and blocks CSRF. */
export function signSlackState(userId: string): string {
  return jwt.sign({ uid: userId }, env.JWT_SECRET, { expiresIn: '10m', audience: 'slack-oauth' });
}

export function verifySlackState(state: string): string | null {
  try {
    const payload = jwt.verify(state, env.JWT_SECRET, { audience: 'slack-oauth' }) as { uid: string };
    return payload.uid;
  } catch {
    return null;
  }
}
