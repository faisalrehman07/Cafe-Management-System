import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import { HttpError } from '../utils/httpError.js';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function loadUserWithPermissions(userId: string): Promise<AuthUser | null> {
  const userRes = await db.query<{ id: string; email: string; full_name: string; is_active: boolean }>(
    'SELECT id, email, full_name, is_active FROM users WHERE id = $1',
    [userId]
  );
  if (userRes.rowCount === 0 || !userRes.rows[0].is_active) {
    return null;
  }
  const rolesRes = await db.query<{ slug: string }>(
    `SELECT r.slug FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = $1`,
    [userId]
  );
  const permsRes = await db.query<{ code: string }>(
    `SELECT DISTINCT p.code FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = $1`,
    [userId]
  );
  return {
    id: userRes.rows[0].id,
    email: userRes.rows[0].email,
    fullName: userRes.rows[0].full_name,
    roles: rolesRes.rows.map((r) => r.slug),
    permissions: permsRes.rows.map((p) => p.code)
  };
}

export function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.tor_token;
  if (cookieToken && typeof cookieToken === 'string') return cookieToken;
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
    }
    const payload = jwt.verify(token, env.JWT_SECRET) as { sub: string };
    const user = await loadUserWithPermissions(payload.sub);
    if (!user) {
      throw new HttpError(401, 'Session invalid or user deactivated', 'UNAUTHORIZED');
    }
    req.user = user;
    next();
  } catch (err) {
    if (err instanceof HttpError) return next(err);
    next(new HttpError(401, 'Invalid or expired session token', 'UNAUTHORIZED'));
  }
}

export function requirePermission(...requiredPerms: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new HttpError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (req.user.roles.includes('owner')) {
      return next();
    }
    const hasAny = requiredPerms.some((p) => req.user!.permissions.includes(p));
    if (!hasAny) {
      return next(
        new HttpError(403, `Forbidden: requires permission (${requiredPerms.join(' or ')})`, 'FORBIDDEN')
      );
    }
    next();
  };
}
