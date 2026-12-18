import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { db } from '../db/client.js';
import { env } from '../config/env.js';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { loadUserWithPermissions, requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { recordAuditLog } from '../services/auditService.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

authRouter.post(
  '/login',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'login' }),
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);
    const userRes = await db.query<{
      id: string;
      email: string;
      password_hash: string;
      is_active: boolean;
    }>('SELECT id, email, password_hash, is_active FROM users WHERE LOWER(email) = LOWER($1)', [body.email]);

    if (userRes.rowCount === 0) {
      throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }
    const row = userRes.rows[0];
    if (!row.is_active) {
      throw new HttpError(403, 'Account has been deactivated', 'ACCOUNT_DISABLED');
    }

    const ok = await bcrypt.compare(body.password, row.password_hash);
    if (!ok) {
      throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    await db.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [row.id]);
    const user = await loadUserWithPermissions(row.id);

    const token = jwt.sign({ sub: row.id }, env.JWT_SECRET, { expiresIn: '24h' });
    res.cookie('tor_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      maxAge: 24 * 60 * 60 * 1000
    });

    await recordAuditLog({
      actorUserId: row.id,
      actorEmail: row.email,
      action: 'auth.login',
      entityType: 'user',
      entityId: row.id,
      ipAddress: req.ip
    });

    res.json({ user, token });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (_req, res) => {
    res.clearCookie('tor_token');
    res.json({ ok: true });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  })
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8)
    });
    const body = schema.parse(req.body);
    const uRes = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
      req.user!.id
    ]);
    const ok = await bcrypt.compare(body.currentPassword, uRes.rows[0].password_hash);
    if (!ok) throw new HttpError(400, 'Current password is incorrect', 'INVALID_PASSWORD');
    const hash = await bcrypt.hash(body.newPassword, 10);
    await db.query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [req.user!.id, hash]);
    await recordAuditLog({
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: req.user!.id
    });
    res.json({ ok: true });
  })
);
