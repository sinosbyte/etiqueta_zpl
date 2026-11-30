import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuditError, listAuditEvents } from '../audit/auditService';

/** The audit log (O6): administrators only, from a signed-in session; there is no route to change or delete events. */
export const auditRouter = Router();

const Query = z.object({
  companyId: z.coerce.number().int().positive().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  action: z.string().regex(/^[a-z_]+\.[a-z_]+$/).max(60).optional(),
  actorId: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
}).strict();

auditRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  if (req.user!.viaToken) { res.status(403).json({ error: 'API tokens are read-only' }); return; }
  const q = Query.safeParse(req.query);
  if (!q.success) { res.status(400).json({ error: q.error.flatten() }); return; }
  try {
    res.json(await listAuditEvents(req.user!, q.data));
  } catch (e) {
    if (e instanceof AuditError) { res.status(e.status).json({ error: e.message }); return; }
    next(e);
  }
});
