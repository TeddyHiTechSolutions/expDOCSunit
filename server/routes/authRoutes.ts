import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import {
  type AuthRequest,
  issueTokenPair,
  loadUserWithRbac,
  requireAuth,
  revokeRefreshToken,
  verifyRefreshToken,
} from '../auth.ts';
import { execute, queryOne } from '../db.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';
import { logAudit } from '../utils/audit.ts';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
});

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email and password are required.' });
    }

    const { email, password } = parsed.data;
    const userRow = await queryOne<{
      id: number;
      email: string;
      password_hash: string;
      full_name: string;
      status: string;
    }>(
      'SELECT id, email, password_hash, full_name, status FROM users WHERE LOWER(email) = LOWER(?) AND deleted_at IS NULL',
      [email]
    );

    if (!userRow || !bcrypt.compareSync(password, userRow.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (userRow.status !== 'Active') {
      return res.status(403).json({ error: 'Your account is currently inactive.' });
    }

    const user = await loadUserWithRbac(Number(userRow.id));
    if (!user) {
      return res.status(403).json({ error: 'User roles could not be loaded.' });
    }

    await execute('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    const { accessToken, refreshToken } = await issueTokenPair(user);

    await logAudit({
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      action: 'LOGIN',
      module: 'Auth',
      entityType: 'User',
      entityId: user.id,
      entityLabel: user.email,
      details: `User ${user.email} signed in`,
    });

    res.cookie('exportdocs_refresh', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({ accessToken, refreshToken, user });
  })
);

router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const rawToken =
      (req.body && typeof req.body.refreshToken === 'string' && req.body.refreshToken) ||
      req.cookies?.exportdocs_refresh;

    if (!rawToken) {
      return res.status(401).json({ error: 'Refresh token missing' });
    }

    const verified = await verifyRefreshToken(rawToken);
    if (!verified) {
      return res.status(401).json({ error: 'Refresh token invalid or expired' });
    }

    const user = await loadUserWithRbac(verified.userId);
    if (!user) {
      return res.status(401).json({ error: 'User no longer active' });
    }

    await revokeRefreshToken(rawToken);
    const tokens = await issueTokenPair(user);

    res.cookie('exportdocs_refresh', tokens.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, user });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawToken =
      (req.body && typeof req.body.refreshToken === 'string' && req.body.refreshToken) ||
      req.cookies?.exportdocs_refresh;
    if (rawToken) {
      const verified = await verifyRefreshToken(rawToken).catch(() => null);
      await revokeRefreshToken(rawToken).catch(() => {});
      if (verified) {
        const user = await loadUserWithRbac(verified.userId).catch(() => null);
        if (user) {
          await logAudit({
            userId: user.id,
            userName: user.fullName,
            userEmail: user.email,
            action: 'LOGOUT',
            module: 'Auth',
            entityType: 'User',
            entityId: user.id,
            entityLabel: user.email,
            details: `User ${user.email} signed out`,
          }).catch(() => {});
        }
      }
    }
    res.clearCookie('exportdocs_refresh');
    return res.json({ ok: true });
  })
);

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  return res.json({ user: req.user });
});

export default router;
