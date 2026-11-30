import type { PoolConnection } from 'mysql2/promise';
import { callProcedure, connExecute } from '../db.ts';
import { getRequestContext } from './requestContext.ts';

export interface ActivityLogParams {
  userId?: number | null;
  userName?: string | null;
  userEmail?: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | number;
  entityLabel?: string | null;
  description: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

function buildProcedureArgs(params: ActivityLogParams): any[] {
  const ctx = getRequestContext();
  const userId = params.userId !== undefined ? params.userId : (ctx?.userId ?? null);
  const userName = params.userName ?? ctx?.userName ?? 'System';
  const userEmail = params.userEmail !== undefined ? params.userEmail : (ctx?.userEmail ?? null);
  const ipAddress = params.ipAddress !== undefined ? params.ipAddress : (ctx?.ipAddress ?? null);
  const userAgent = params.userAgent !== undefined ? params.userAgent : (ctx?.userAgent ?? null);
  const entityLabel = params.entityLabel ? String(params.entityLabel).slice(0, 191) : null;
  const metadataJson = params.metadata ? JSON.stringify(params.metadata) : null;

  return [
    userId ?? null,
    userName,
    userEmail,
    params.action,
    params.module,
    params.entityType,
    String(params.entityId),
    entityLabel,
    params.description,
    metadataJson,
    ipAddress,
    userAgent,
  ];
}

export async function logActivity(params: ActivityLogParams): Promise<void> {
  await callProcedure('sp_log_activity', buildProcedureArgs(params));
}

export async function logActivityConn(conn: PoolConnection, params: ActivityLogParams): Promise<void> {
  await connExecute(
    conn,
    'CALL sp_log_activity(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    buildProcedureArgs(params)
  );
}
