import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { authRouter } from './routes/auth';
import { authenticate } from './middleware/authenticate';
import { designsLimiter, labelaryLimiter, proxyLimiter, templatesLimiter, tokensLimiter, usersLimiter } from './middleware/rateLimit';
import { errorHandler } from './middleware/errorHandler';
import { csrfProtection, isAllowedOrigin } from './middleware/csrf';
import { zplRouter } from './routes/zpl';
import { designsRouter } from './routes/designs';
import { templatesRouter } from './routes/templates';
import { tokensRouter } from './routes/tokens';
import { meRouter, usersRouter, companiesRouter } from './routes/users';
import { labelaryRouter } from './routes/labelary';
import { healthRouter } from './routes/health';
import { auditRouter } from './routes/audit';
import { auditContextMiddleware } from './audit/auditService';
import logger from './logger';
import { isProduction, MAX_BODY_SIZE } from './config';
import path from 'path';

const app = express();

// Security headers (CSP, HSTS, X-Content-Type-Options, etc.)
app.use(helmet({
  crossOriginOpenerPolicy: false,
  contentSecurityPolicy: false,
}));

// Structured HTTP request logging
app.use(pinoHttp({ logger }));

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) {
      cb(null, true);
      return;
    }
    if (isAllowedOrigin(origin)) {
      cb(null, true);
    } else {
      cb(new Error('Not allowed by CORS'));
    }
  },
  credentials: true, // allow the refresh-token cookie to be sent cross-origin (dev: 5173→3001)
}));

app.use(express.json({ limit: MAX_BODY_SIZE }));
app.use(cookieParser());
app.use(csrfProtection); // requests with cookies (refresh token) must come from the app itself
app.use(auditContextMiddleware); // who acts and from where, for the audit log written by the services

app.use('/health', healthRouter);
app.use('/api/auth', authRouter);                         // public; limiters applied per-route
app.use('/api/designs', designsLimiter, authenticate, designsRouter); // protected, rate-limited
app.use('/api/templates', templatesLimiter, authenticate, templatesRouter); // protected; changes need is_admin
app.use('/api/me', usersLimiter, authenticate, meRouter);         // who am I (role, company, password to change)
app.use('/api/users', usersLimiter, authenticate, usersRouter);   // users of a company: administrators only
app.use('/api/companies', usersLimiter, authenticate, companiesRouter); // companies: Sinosbyte administrators only
app.use('/api/tokens', tokensLimiter, authenticate, tokensRouter); // integration tokens: signed-in session only
app.use('/api/audit', usersLimiter, authenticate, auditRouter);   // audit log: administrators only
app.use('/api/labelary', labelaryLimiter, authenticate, labelaryRouter); // quota of the Labelary service: signed-in session only
app.use('/api', proxyLimiter, authenticate, zplRouter);   // rate-limited before the login check (CodeQL), then protected

if (isProduction) {
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('*', (_req, res) =>
    res.sendFile(path.join(__dirname, 'public', 'index.html'))
  );
}

// Centralized error handler — must be last
app.use(errorHandler);

export default app;
