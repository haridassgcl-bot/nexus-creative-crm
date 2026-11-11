import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

declare global { namespace Express { interface Request { user?: { id: string; role: string } } } }
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try { req.user = jwt.verify(token, process.env.JWT_SECRET!) as { id: string; role: string }; next(); }
  catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
}
