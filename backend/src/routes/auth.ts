import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  verifyCredentials, issueTokens, rotateRefreshToken, revokeRefreshToken, changePassword,
} from '../auth/authService';
import {
  loginLimiter, loginIpLimiter, registerLimiter, refreshLimiter, passwordLimiter, signupLimiter,
  emailRequestLimiter, resetAddressLimiter, emailLinkLimiter,
} from '../middleware/rateLimit';
import { EmailLinkError, confirmEmail, requestPasswordReset, resetPasswordWithLink, sendEmailVerification } from '../auth/emailLinks';
import { isMailEnabled } from '../mail/mailer';
import logger from '../logger';
import { signUpCompany, UsersError } from '../users/usersService';
import { authenticate } from '../middleware/authenticate';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_OPTIONS } from '../config';

export const authRouter = Router();

const CredentialsSchema = z.object({
  // The user name or the e-mail (self-service sign-up); the field keeps its name for the clients that already use it
  username: z.string().min(3).max(254),
  password: z.string().min(6).max(72), // bcrypt silently truncates beyond 72 bytes
});

/** Attach the opaque refresh token as an httpOnly cookie scoped to /api/auth. */
function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, REFRESH_COOKIE_OPTIONS);
}

function clearRefreshCookie(res: Response): void {
  const { maxAge: _maxAge, ...opts } = REFRESH_COOKIE_OPTIONS;
  res.clearCookie(REFRESH_COOKIE_NAME, opts);
}

// Sign-up is closed (Fase 05, etapa 3): Sinosbyte creates the companies and their first administrator, and the
// administrator of a company creates its users (see routes/users.ts). The address stays, so old clients get a clear answer.
authRouter.post('/register', registerLimiter, (_req: Request, res: Response) => {
  res.status(403).json({ error: 'Sign-up is closed' });
});

// Self-service sign-up (2026-11-26): a company registers itself and its first administrator, and is signed in at once.
// Public, so: its own limiter, every field checked here, the role and the company decided by the server (never read
// from the request), and a field people do not see (`website`) that only robots fill in.
const SignUpSchema = z.object({
  companyName: z.string().trim().min(2).max(100),
  // A login name: no spaces, and no "@" so it can never be taken for an e-mail at the login
  username: z.string().trim().min(3).max(50).regex(/^[^\s@]+$/),
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(8).max(72), // bcrypt silently truncates beyond 72 bytes
  website: z.string().max(0).optional(),
  // Language of the confirmation e-mail (O3)
  lang: z.enum(['pt-BR', 'en']).optional(),
}).strict();

authRouter.post('/signup', signupLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = SignUpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { companyName, username, email, password } = parsed.data;
  try {
    const user = await signUpCompany({ companyName, username, email, password });
    const { accessToken, refreshToken } = await issueTokens(user);
    setRefreshCookie(res, refreshToken);
    res.status(201).json({ token: accessToken, mustChangePassword: false });
    // The confirmation link, when the server sends e-mails; after the answer, and a failure only goes to the log
    if (isMailEnabled()) void sendEmailVerification(user.userId, parsed.data.lang ?? 'pt-BR', true);
  } catch (e) {
    if (e instanceof UsersError) { res.status(e.status).json({ error: e.message }); return; }
    next(e);
  }
});

authRouter.post('/login', loginIpLimiter, loginLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = CredentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  try {
    const payload = await verifyCredentials(parsed.data.username, parsed.data.password);
    const { accessToken, refreshToken } = await issueTokens(payload);
    setRefreshCookie(res, refreshToken);
    // mustChangePassword: the password is a temporary one given by an administrator; only the change is allowed until then
    res.json({ token: accessToken, mustChangePassword: payload.mustChangePassword });
  } catch (e) {
    if (e instanceof Error && e.message === 'INVALID_CREDENTIALS') {
      res.status(401).json({ error: 'Invalid username or password' });
    } else if (e instanceof Error && e.message === 'ACCOUNT_DISABLED') {
      res.status(403).json({ error: 'Account disabled' });
    } else {
      next(e);
    }
  }
});

// Exchange a valid refresh cookie for a fresh access token (rotating the refresh token).
authRouter.post('/refresh', refreshLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const raw = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!raw) {
    res.status(401).json({ error: 'No refresh token' });
    return;
  }
  try {
    const pair = await rotateRefreshToken(raw);
    if (!pair) {
      clearRefreshCookie(res);
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }
    setRefreshCookie(res, pair.refreshToken);
    res.json({ token: pair.accessToken });
  } catch (e) {
    next(e);
  }
});

// Revoke the current refresh token and clear the cookie.
authRouter.post('/logout', async (req: Request, res: Response, next: NextFunction) => {
  const raw = req.cookies?.[REFRESH_COOKIE_NAME];
  try {
    if (raw) await revokeRefreshToken(raw);
    clearRefreshCookie(res);
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

// The user changes their own password (also the temporary one). Answers a fresh session: the others end.
const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: z.string().min(8).max(72),
});

authRouter.post('/change-password', passwordLimiter, authenticate, async (req: Request, res: Response, next: NextFunction) => {
  if (req.user!.viaToken) { res.status(403).json({ error: 'API tokens are read-only' }); return; }
  const parsed = ChangePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  try {
    await changePassword(req.user!.userId, parsed.data.currentPassword, parsed.data.newPassword);
    // A fresh session for this browser, as the login does (the others ended with the change)
    const { accessToken, refreshToken } = await issueTokens({ userId: req.user!.userId, username: req.user!.username });
    setRefreshCookie(res, refreshToken);
    res.json({ token: accessToken });
  } catch (e) {
    if (e instanceof Error && e.message === 'INVALID_CREDENTIALS') {
      res.status(400).json({ error: 'Current password is wrong' });
    } else if (e instanceof Error && e.message === 'SAME_PASSWORD') {
      res.status(400).json({ error: 'The new password must be different' });
    } else {
      next(e);
    }
  }
});

// ---------- e-mail links (O3): confirmation of the e-mail and password recovery ----------

const Lang = z.enum(['pt-BR', 'en']).optional();
// The token of a link: 32 random bytes in base64url (43 characters)
const LinkToken = z.string().min(20).max(100).regex(/^[A-Za-z0-9_-]+$/);

/** Whether this server sends e-mails: the login shows "Esqueci minha senha" only then. */
authRouter.get('/email-features', (_req: Request, res: Response) => {
  res.json({ enabled: isMailEnabled() });
});

const ForgotSchema = z.object({ email: z.string().trim().toLowerCase().max(254).email(), lang: Lang }).strict();

// Asks for a reset link. The answer is the same whether the e-mail exists or not, and the work happens after it, so
// neither the answer nor its time tells which e-mails have accounts.
authRouter.post('/forgot-password', emailRequestLimiter, resetAddressLimiter, (req: Request, res: Response) => {
  if (!isMailEnabled()) { res.status(503).json({ error: 'E-mail sending is not available' }); return; }
  const parsed = ForgotSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(202).json({ ok: true });
  requestPasswordReset(parsed.data.email, parsed.data.lang ?? 'pt-BR')
    .catch(e => logger.error({ err: e }, 'password reset request failed'));
});

const ResetSchema = z.object({ token: LinkToken, newPassword: z.string().min(8).max(72) }).strict();

authRouter.post('/reset-password', emailLinkLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = ResetSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  try {
    await resetPasswordWithLink(parsed.data.token, parsed.data.newPassword);
    res.status(204).end();
  } catch (e) {
    if (e instanceof EmailLinkError) { res.status(e.status).json({ error: e.message }); return; }
    next(e);
  }
});

const ConfirmSchema = z.object({ token: LinkToken }).strict();

authRouter.post('/confirm-email', emailLinkLimiter, async (req: Request, res: Response, next: NextFunction) => {
  const parsed = ConfirmSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  try {
    await confirmEmail(parsed.data.token);
    res.status(204).end();
  } catch (e) {
    if (e instanceof EmailLinkError) { res.status(e.status).json({ error: e.message }); return; }
    next(e);
  }
});
