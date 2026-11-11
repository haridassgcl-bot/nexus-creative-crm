import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; role: string };
    }
  }
}

export const JWT_SECRET = process.env.JWT_SECRET || 'nexus-default-jwt-secret-key-32ch';

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET) as { id: string; role: string };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}
