import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError } from './errorHandler.js';

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) result[key] = val;
  }
  return result;
}

/**
 * Extracts the raw Better Auth session token from either:
 * - Cookie: better-auth.session_token=<token>.<signature> (or __Secure- prefix)
 * - Header: Authorization: Bearer <token>
 */
export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookies = parseCookies(req.headers.cookie);
  const rawCookie =
    cookies['__Secure-better-auth.session_token'] ?? cookies['better-auth.session_token'];

  if (!rawCookie) return null;

  const decoded = decodeURIComponent(rawCookie);
  // Better Auth stores signed cookies as "<token>.<hmacSignature>"
  const dotIdx = decoded.indexOf('.');
  return dotIdx > 0 ? decoded.slice(0, dotIdx) : decoded;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      next(new AppError('Authentication required. Please sign in.', 401, 'UNAUTHORIZED'));
      return;
    }

    const db = mongoose.connection.db;
    if (!db) {
      next(new AppError('Database unavailable', 503, 'DB_UNAVAILABLE'));
      return;
    }

    const session = await db.collection('session').findOne({
      token,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      next(new AppError('Invalid or expired session. Please sign in again.', 401, 'UNAUTHORIZED'));
      return;
    }

    req.userId = String(session.userId ?? '');
    next();
  } catch (err) {
    next(err);
  }
}
