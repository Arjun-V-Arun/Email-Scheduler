import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env';
import { HttpError } from '../lib/httpError';

const client = new OAuth2Client({
  clientId: env.GOOGLE_CLIENT_ID,
  clientSecret: env.GOOGLE_CLIENT_SECRET,
  redirectUri: env.GOOGLE_REDIRECT_URI,
});

export function googleAuthUrl(state: string): string {
  return client.generateAuthUrl({
    access_type: 'online',
    scope: ['openid', 'email', 'profile'],
    prompt: 'select_account',
    state,
  });
}

export interface GoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

/** Exchanges the authorization code and verifies the signed ID token. */
export async function profileFromCode(code: string): Promise<GoogleProfile> {
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new HttpError(401, 'Google did not return an ID token');
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID });
  const p = ticket.getPayload();
  if (!p?.sub || !p.email) throw new HttpError(401, 'Google profile is missing required fields');
  return {
    googleId: p.sub,
    email: p.email,
    name: p.name ?? p.email,
    avatarUrl: p.picture ?? null,
  };
}
