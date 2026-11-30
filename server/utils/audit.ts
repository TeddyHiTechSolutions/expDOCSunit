import type { PoolConnection } from 'mysql2/promise';
import { callProcedure, connExecute } from '../db.ts';
import { logActivity, logActivityConn } from './activityLogger.ts';

export interface AuditParams {
  userId?: number | null;
  userName?: string | null;
  userEmail?: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | number;
  entityLabel?: string | null;
  details: string;
  metadata?: Record<string, unknown> | null;
}

export async function logAudit(params: AuditParams): Promise<void> {
  await callProcedure('sp_log_audit', [
    params.userId ?? null,
    params.userName ?? 'System',
    params.action,
    params.module,
    params.entityType,
    String(params.entityId),
    params.details,
  ]);

  await logActivity({
    userId: params.userId,
    userName: params.userName,
    userEmail: params.userEmail,
    action: params.action,
    module: params.module,
    entityType: params.entityType,
    entityId: params.entityId,
    entityLabel: params.entityLabel,
    description: params.details,
    metadata: params.metadata,
  });
}

export async function logAuditConn(conn: PoolConnection, params: AuditParams): Promise<void> {
  await connExecute(conn, 'CALL sp_log_audit(?, ?, ?, ?, ?, ?, ?)', [
    params.userId ?? null,
    params.userName ?? 'System',
    params.action,
    params.module,
    params.entityType,
    String(params.entityId),
    params.details,
  ]);

  await logActivityConn(conn, {
    userId: params.userId,
    userName: params.userName,
    userEmail: params.userEmail,
    action: params.action,
    module: params.module,
    entityType: params.entityType,
    entityId: params.entityId,
    entityLabel: params.entityLabel,
    description: params.details,
    metadata: params.metadata,
  });
}
