import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { execute, isDatabaseConnectionError, query, queryOne } from './db.ts';
import { setRequestContextUser } from './utils/requestContext.ts';

const ACCESS_SECRET = process.env.JWT_SECRET || 'exportdocs-dev-access-secret-2026';
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'exportdocs-dev-refresh-secret-2026';

export interface AuthenticatedUser {
  id: number;
  email: string;
  fullName: string;
  status: string;
  roles: Array<{ id: number; code: string; name: string; description: string }>;
  permissions: string[];
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function loadUserWithRbac(userId: number): Promise<AuthenticatedUser | null> {
  const userRow = await queryOne<{
    id: number;
    email: string;
    full_name: string;
    status: string;
  }>('SELECT id, email, full_name, status FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);

  if (!userRow || userRow.status !== 'Active') return null;

  const roles = await query<{ id: number; code: string; name: string; description: string }>(
    `SELECT r.id, r.code, r.name, r.description
     FROM roles r
     JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ?`,
    [userId]
  );

  const permRows = await query<{ module: string; action: string }>(
    `SELECT DISTINCT p.module, p.action
     FROM permissions p
     JOIN role_permissions rp ON rp.permission_id = p.id
     JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = ?`,
    [userId]
  );

  return {
    id: Number(userRow.id),
    email: userRow.email,
    fullName: userRow.full_name,
    status: userRow.status,
    roles: roles.map((r) => ({ ...r, id: Number(r.id) })),
    permissions: permRows.map((p) => `${p.module}:${p.action}`),
  };
}

function toMysqlDateTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

export async function issueTokenPair(user: AuthenticatedUser) {
  const accessToken = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      roles: user.roles.map((r) => r.code),
    },
    ACCESS_SECRET,
    { expiresIn: '2h' }
  );

  const rawRefresh = crypto.randomBytes(40).toString('hex');
  const refreshJwt = jwt.sign(
    { sub: user.id, jti: rawRefresh },
    REFRESH_SECRET,
    { expiresIn: '7d' }
  );

  const expiresAt = toMysqlDateTime(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
  await execute('INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [
    user.id,
    hashToken(refreshJwt),
    expiresAt,
  ]);

  return { accessToken, refreshToken: refreshJwt };
}

export async function verifyRefreshToken(
  token: string
): Promise<{ userId: number; tokenHash: string } | null> {
  let decoded: { sub: number };
  try {
    decoded = jwt.verify(token, REFRESH_SECRET) as unknown as { sub: number };
  } catch {
    return null;
  }

  const tokenHash = hashToken(token);
  const row = await queryOne<{
    id: number;
    user_id: number;
    expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT id, user_id, expires_at, revoked_at
     FROM refresh_tokens
     WHERE token_hash = ?`,
    [tokenHash]
  );

  if (!row || row.revoked_at) return null;
  const normalizedExp = String(row.expires_at).includes('T')
    ? String(row.expires_at)
    : `${String(row.expires_at).replace(' ', 'T')}Z`;
  if (new Date(normalizedExp).getTime() < Date.now()) return null;
  return { userId: Number(decoded.sub), tokenHash };
}

export async function revokeRefreshToken(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  await execute('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ?', [tokenHash]);
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const rawToken =
    header && header.startsWith('Bearer ') ? header.slice(7).trim() : queryToken;

  if (!rawToken) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let payload: { sub: number };
  try {
    payload = jwt.verify(rawToken, ACCESS_SECRET) as unknown as { sub: number };
  } catch {
    return res.status(401).json({ error: 'Access token expired or invalid' });
  }

  try {
    const user = await loadUserWithRbac(Number(payload.sub));
    if (!user) {
      return res.status(401).json({ error: 'User account inactive or unavailable' });
    }
    req.user = user;
    setRequestContextUser(user);
    next();
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      return next(err);
    }
    return next(err);
  }
}

export function hasPermission(
  user: AuthenticatedUser | undefined,
  moduleName: string,
  action: string
): boolean {
  if (!user) return false;
  if (user.roles.some((r) => r.code === 'SUPER_ADMIN')) return true;
  return (
    user.permissions.includes(`${moduleName}:${action}`) ||
    user.permissions.includes(`${moduleName}:Manage`)
  );
}

export function requirePermission(moduleName: string, action: string) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!hasPermission(req.user, moduleName, action)) {
      return res.status(403).json({
        error: `Permission denied: requires ${moduleName}:${action}`,
      });
    }
    next();
  };
}
