import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JwtPayload } from '../auth/authService';
import { loadAccount, isUsable } from '../auth/account';
import { ACCESS_EXPIRED_CODE, ACCESS_EXPIRED_ERROR, allowedWhileExpired, isAccessExpired } from '../auth/companyAccess';
import { JWT_SECRET, JWT_ALGORITHM } from '../config';
import { authenticateToken, parseAuthHeader } from '../tokens/tokensService';

/** Integration tokens may only read designs and templates. */
const TOKEN_READ_PATH = /^\/api\/(designs|templates)(\/|$)/;

/** While a password must be changed, only these answer (who am I, and the change itself). */
const PASSWORD_CHANGE_PATH = /^\/api\/(me|auth\/change-password)(\/|$)/;

/** The access period of the company is over: 403 and not 401, since the session or the token is good. */
const refuseExpired = (res: Response) => { res.status(403).json({ error: ACCESS_EXPIRED_ERROR, code: ACCESS_EXPIRED_CODE }); };

/**
 * Who is calling. The login token (JWT) only says which user; the role, the company and whether the user and the
 * company are active are read from the database on every request (Fase 05, etapa 3), so that deactivating someone
 * takes effect at once. If the database cannot be read the request fails (it is never let through).
 *
 * The access validity of the company (companyAccess.ts) is checked here too, for sessions and integration tokens, always
 * of the company the database gives to that user or token: nothing in the request says which company is looked at.
 */
export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const path = req.originalUrl.split('?')[0];

  // Personal integration token (Bearer, or the password of an HTTP Basic header): read-only
  const presented = parseAuthHeader(header);
  if (presented) {
    try {
      const owner = await authenticateToken(presented);
      if (!owner) {
        res.status(401).json({ error: 'Invalid or revoked API token' });
        return;
      }
      if (req.method !== 'GET' || !TOKEN_READ_PATH.test(path)) {
        res.status(403).json({ error: 'API tokens are read-only' });
        return;
      }
      if (owner.accessExpired) {
        refuseExpired(res);
        return;
      }
      // A token is the company's, not a person's (Fase 06): it reads the designs of its company. There is no user
      // behind it (userId 0 never matches a user), and it can only read (checked just above).
      req.user = { userId: 0, username: `token:${owner.tokenId}`, role: 'member', companyId: owner.companyId, mustChangePassword: false, viaToken: true };
      next();
    } catch (e) {
      next(e);
    }
    return;
  }

  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }
  let payload: JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: [JWT_ALGORITHM] }) as JwtPayload;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  try {
    const account = await loadAccount(payload.userId);
    if (!isUsable(account)) {
      res.status(401).json({ error: 'Account disabled' });
      return;
    }
    if (account.mustChangePassword && !PASSWORD_CHANGE_PATH.test(path)) {
      res.status(403).json({ error: 'Password change required' });
      return;
    }
    if (isAccessExpired(account) && !allowedWhileExpired(req.method, path)) {
      refuseExpired(res);
      return;
    }
    req.user = {
      userId: account.userId, username: account.username, role: account.role,
      companyId: account.companyId, mustChangePassword: account.mustChangePassword,
    };
    next();
  } catch (e) {
    next(e);
  }
}
