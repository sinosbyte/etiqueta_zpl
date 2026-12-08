import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { isTest } from '../config';

/**
 * Rate limiters. Disabled under NODE_ENV=test so the suite isn't throttled.
 * `skip` short-circuits the middleware entirely in that case.
 */

/**
 * Login limiter against credential brute-force. Failed logins are counted per
 * IP + username, so someone mistyping their own password never locks out
 * the other people behind the same IP (a client's network, the VM, the SAP
 * integration). Successful logins are not counted.
 * 10 failed attempts / 15 min / IP + username.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: req => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    return `${ipKeyGenerator(req.ip ?? '')}|${username}`;
  },
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Wider net per IP for the same endpoint, so guessing many usernames from one
 * place is still stopped. 100 failed logins / 15 min / IP.
 */
export const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Limiter for account creation. Users behind one IP create accounts too, so it
 * is wider than the login one: 30 requests / 15 min / IP.
 */
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Limiter for the public self-service sign-up (2026-11-26): every attempt counts, successful or not, so it bounds both
 * the companies one address can create and how fast it can probe for names and e-mails in use. 10 / hour / IP.
 */
export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Limiter for the silent token-refresh endpoint. More generous than the login
 * limiter (refreshes are legitimate and frequent) but still bounded. 60 / 15 min / IP.
 */
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many refresh attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Limiter for the Labelary proxy endpoints, which relay arbitrary bodies to a
 * third party. 60 requests / min / IP keeps the relay from being abused as an
 * amplification vector while staying generous for interactive preview.
 */
export const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/**
 * Limiter for the endpoints about the use of Labelary (state of the quota, room kept for an export): they read and
 * write the database on every call. 60 requests / min / IP, placed before authenticate, which is where CodeQL looks for it.
 */
export const labelaryLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/**
 * Limiter for the templates endpoints, which read and write the database.
 * 300 requests / min / IP: generous, since people share a client IP.
 */
export const templatesLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/**
 * Limiter for the designs (list, open, save, versions, variants; also the SAP capture). 300 requests / min / IP, as
 * the templates: far above what a person or the capture does, but it caps a flood now that every request also reads
 * the account in the database. Placed before authenticate, which is where CodeQL looks for it.
 */
export const designsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/**
 * Limiter for the administration of users and companies, and for "who am I". 60 requests / min / IP.
 * Placed before authenticate, which is where CodeQL looks for it.
 */
export const usersLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/** Limiter for the change of one's own password (it checks the current one): 20 / 15 min / IP. */
export const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});

/**
 * Limiter for the token-management endpoints (create, list, revoke). 60 requests / min / IP.
 * Placed before authenticate, which is where CodeQL looks for it.
 */
export const tokensLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down' },
  skip: () => isTest,
});

/**
 * Limiters for the e-mail links (O3). Asking for an e-mail (a reset link, a new confirmation link): 10 / hour / IP, and
 * a reset link for one address 5 / hour wherever it is asked from, so no one fills a mailbox or probes fast. Using a
 * link (reset the password, confirm the e-mail): 30 / 15 min / IP; the tokens cannot be guessed, this only bounds noise.
 */
export const emailRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});

export const resetAddressLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: req => `reset|${typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''}`,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});

export const emailLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
  skip: () => isTest,
});
