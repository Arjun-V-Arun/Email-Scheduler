import type { SessionClaims } from '../auth/tokens';

declare global {
  namespace Express {
    interface Request {
      user?: SessionClaims;
    }
  }
}

export {};
