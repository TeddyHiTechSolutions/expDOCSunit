import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContextData {
  ipAddress: string | null;
  userAgent: string | null;
  userId?: number | null;
  userName?: string | null;
  userEmail?: string | null;
}

const requestContextStorage = new AsyncLocalStorage<RequestContextData>();

export function extractClientIp(req: Request): string | null {
  const xff = req.headers['x-forwarded-for'];
  let raw: string | undefined;
  if (typeof xff === 'string' && xff.trim()) {
    raw = xff.split(',')[0]?.trim();
  } else if (Array.isArray(xff) && xff.length > 0) {
    raw = xff[0]?.split(',')[0]?.trim();
  } else {
    raw = req.ip || req.socket?.remoteAddress || undefined;
  }
  if (!raw) return null;
  if (raw.startsWith('::ffff:')) {
    raw = raw.slice(7);
  }
  return raw.slice(0, 64);
}

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction) {
  const uaHeader = req.headers['user-agent'];
  const userAgent = typeof uaHeader === 'string' && uaHeader.trim() ? uaHeader.trim().slice(0, 255) : null;
  const ctx: RequestContextData = {
    ipAddress: extractClientIp(req),
    userAgent,
  };
  requestContextStorage.run(ctx, () => next());
}

export function setRequestContextUser(user: { id: number; fullName: string; email: string } | undefined) {
  const store = requestContextStorage.getStore();
  if (!store || !user) return;
  store.userId = user.id;
  store.userName = user.fullName;
  store.userEmail = user.email;
}

export function getRequestContext(): RequestContextData | undefined {
  return requestContextStorage.getStore();
}
