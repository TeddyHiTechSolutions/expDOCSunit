import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { DatabaseSync } from 'node:sqlite';
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

function loadEnvIfNeeded(): void {
  const runtimeDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(runtimeDir, '.env'),
    path.resolve(runtimeDir, '..', '.env'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
  }
}

loadEnvIfNeeded();

export class DatabaseUnavailableError extends Error {
  readonly code = 'DB_UNAVAILABLE';
  readonly causeCode?: string;

  constructor(message: string, causeCode?: string) {
    super(message);
    this.name = 'DatabaseUnavailableError';
    this.causeCode = causeCode;
  }
}

export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  connectionLimit: number;
  connectTimeout: number;
}

export interface DbHealthStatus {
  connected: boolean;
  initialized: boolean;
  host: string;
  port: number;
  database: string;
  lastCheckedAt: string | null;
  lastError: string | null;
}

const host = process.env.DB_HOST?.trim();
const database = process.env.DB_NAME?.trim();
const user = process.env.DB_USER?.trim();
const password = process.env.DB_PASSWORD ?? '';
const port = Number(process.env.DB_PORT || 3306);
const hasMysqlConfig = Boolean(host && database && user);

let activeMode: 'mysql' | 'sqlite' = hasMysqlConfig ? 'mysql' : 'sqlite';

export function isSqliteActive(): boolean {
  return activeMode === 'sqlite';
}

// -------------------------------------------------------------
// SQLite Embedded Engine (Pure Node 22 built-in, zero native addons)
// -------------------------------------------------------------
const runtimeDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
const dataDir = path.resolve(runtimeDir, 'data');
if (!fs.existsSync(dataDir)) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    // ignore
  }
}
const sqliteDbPath = path.resolve(dataDir, 'exportdocs.sqlite');
let sqliteDbInstance: DatabaseSync | null = null;

export function getSqliteDb(): DatabaseSync {
  if (!sqliteDbInstance) {
    sqliteDbInstance = new DatabaseSync(sqliteDbPath);
    sqliteDbInstance.function('NOW', () => new Date().toISOString().slice(0, 19).replace('T', ' '));
    sqliteDbInstance.function('CURDATE', () => new Date().toISOString().slice(0, 10));
    sqliteDbInstance.function('LPAD', (str: any, len: any, pad: any) =>
      String(str ?? '').padStart(Number(len), String(pad ?? '0'))
    );
    sqliteDbInstance.function('CONCAT', (...args: any[]) =>
      args.map((a) => (a == null ? '' : String(a))).join('')
    );
    sqliteDbInstance.function('DATE_FORMAT', (date: any, _fmt: any) => String(date || '').slice(0, 7));
    sqliteDbInstance.function('YEAR', (date: any) => {
      const d = new Date(date || Date.now());
      return isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
    });
    sqliteDbInstance.function('MONTH', (date: any) => {
      const d = new Date(date || Date.now());
      return isNaN(d.getTime()) ? new Date().getMonth() + 1 : d.getMonth() + 1;
    });
  }
  return sqliteDbInstance;
}

function translateQueryForSqlite(sql: string): string {
  let s = sql;
  s = s.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO');
  s = s.replace(
    /ON\s+DUPLICATE\s+KEY\s+UPDATE\s+value_json\s*=\s*VALUES\s*\(\s*value_json\s*\)\s*,\s*updated_at\s*=\s*NOW\s*\(\s*\)/gi,
    'ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP'
  );
  s = s.replace(
    /ON\s+DUPLICATE\s+KEY\s+UPDATE\s+value_json\s*=\s*VALUES\s*\(\s*value_json\s*\)/gi,
    'ON CONFLICT(setting_key) DO UPDATE SET value_json = excluded.value_json'
  );
  return s;
}

function normalizeParamsForSqlite(params: any[]): any[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

function normalizeRowForApp(row: Record<string, any>): Record<string, any> {
  const res: Record<string, any> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v instanceof Uint8Array && !Buffer.isBuffer(v)) {
      res[k] = Buffer.from(v);
    } else {
      res[k] = v;
    }
  }
  return res;
}

async function sqliteQuery<T>(sql: string, params: any[] = []): Promise<T[]> {
  const db = getSqliteDb();
  const translated = translateQueryForSqlite(sql);
  const normParams = normalizeParamsForSqlite(params);
  const stmt = db.prepare(translated);
  const rows = stmt.all(...normParams) as Array<Record<string, any>>;
  dbState.connected = true;
  dbState.lastError = null;
  return rows.map((r) => normalizeRowForApp(r)) as unknown as T[];
}

async function sqliteExecute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
  const db = getSqliteDb();
  const translated = translateQueryForSqlite(sql);
  const normParams = normalizeParamsForSqlite(params);
  const stmt = db.prepare(translated);
  const res = stmt.run(...normParams);
  dbState.connected = true;
  dbState.lastError = null;
  return {
    insertId: Number(res.lastInsertRowid),
    affectedRows: Number(res.changes),
    warningStatus: 0,
    fieldCount: 0,
    serverStatus: 2,
    message: '',
    protocol41: true,
    changedRows: Number(res.changes),
  } as unknown as ResultSetHeader;
}

function createSqliteMockConn() {
  return {
    query: async (sql: string, params: any[] = []) => {
      const translated = translateQueryForSqlite(sql);
      if (/^\s*(SELECT|PRAGMA)/i.test(translated)) {
        const rows = await sqliteQuery(sql, params);
        return [rows, []];
      }
      const res = await sqliteExecute(sql, params);
      return [res, []];
    },
    execute: async (sql: string, params: any[] = []) => {
      const res = await sqliteExecute(sql, params);
      return [res, []];
    },
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
  };
}

async function sqliteWithTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const db = getSqliteDb();
  db.exec('BEGIN TRANSACTION');
  const mockConn = createSqliteMockConn();
  try {
    const result = await fn(mockConn as unknown as PoolConnection);
    db.exec('COMMIT');
    dbState.connected = true;
    dbState.lastError = null;
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

async function sqliteCallProcedure<T = RowDataPacket>(
  procedureName: string,
  params: any[] = []
): Promise<T[][]> {
  if (procedureName === 'sp_generate_next_document_number') {
    const docType = params[0];
    const year = new Date().getFullYear();
    const month = String(new Date().getMonth() + 1).padStart(2, '0');
    let seqRow = await queryOne<any>(
      'SELECT prefix, format_mask, current_seq, reset_yearly, last_year FROM document_sequences WHERE doc_type = ?',
      [docType]
    );
    let seq = 1;
    let prefix = docType;
    let mask = '{PREFIX}-{YYYY}-{SEQ}';
    if (!seqRow) {
      await execute(
        'INSERT INTO document_sequences (doc_type, prefix, format_mask, current_seq, reset_yearly, last_year) VALUES (?, ?, ?, 1, 1, ?)',
        [docType, docType, mask, year]
      );
    } else {
      prefix = seqRow.prefix || docType;
      mask = seqRow.format_mask || '{PREFIX}-{YYYY}-{SEQ}';
      if (seqRow.reset_yearly && Number(seqRow.last_year) !== year) {
        seq = 1;
      } else {
        seq = Number(seqRow.current_seq || 0) + 1;
      }
      await execute(
        'UPDATE document_sequences SET current_seq = ?, last_year = ?, updated_at = NOW() WHERE doc_type = ?',
        [seq, year, docType]
      );
    }
    const padded = String(seq).padStart(4, '0');
    const documentNumber = mask
      .replace('{PREFIX}', prefix)
      .replace('{YYYY}', String(year))
      .replace('{MM}', month)
      .replace('{SEQ}', padded);
    return [[{ documentNumber }]] as unknown as T[][];
  }

  if (procedureName === 'sp_transition_document_status') {
    const [docType, docId, action, userId, userName, comment] = params;
    let newStatus = 'Draft';
    if (action === 'submit') newStatus = 'Pending Approval';
    else if (action === 'approve') newStatus = 'Approved';
    else if (action === 'reject') newStatus = 'Draft';
    else if (action === 'issue') newStatus = 'Issued';
    else if (action === 'cancel') newStatus = 'Cancelled';

    const table =
      docType === 'PI'
        ? 'proforma_invoices'
        : docType === 'CI'
        ? 'commercial_invoices'
        : 'packing_lists';
    const docRow = await queryOne<any>(
      `SELECT document_number FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
      [docId]
    );
    if (!docRow) throw new Error('Document not found');
    const docNumber = docRow.document_number;

    if (action === 'approve') {
      await execute(
        `UPDATE ${table} SET status = ?, approved_by = ?, approved_at = NOW(), updated_at = NOW() WHERE id = ?`,
        [newStatus, userId, docId]
      );
    } else if (action === 'issue') {
      await execute(
        `UPDATE ${table} SET status = ?, issued_at = NOW(), approved_by = COALESCE(approved_by, ?), approved_at = COALESCE(approved_at, NOW()), updated_at = NOW() WHERE id = ?`,
        [newStatus, userId, docId]
      );
    } else {
      await execute(`UPDATE ${table} SET status = ?, updated_at = NOW() WHERE id = ?`, [
        newStatus,
        docId,
      ]);
    }

    if (action === 'approve' || action === 'reject') {
      await execute(
        'INSERT INTO document_approvals (doc_type, document_id, decision, comment, decided_by) VALUES (?, ?, ?, ?, ?)',
        [docType, docId, action === 'approve' ? 'Approved' : 'Rejected', comment, userId]
      );
    }

    await execute(
      'INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        userName || 'System',
        `DOC_${action.toUpperCase()}`,
        'Documents',
        docType,
        String(docId),
        `${docNumber} transitioned to ${newStatus}`,
      ]
    );

    const userEmailRow = await queryOne<any>('SELECT email FROM users WHERE id = ?', [userId]);
    await execute(
      'INSERT INTO activity_logs (user_id, user_name, user_email, action, module, entity_type, entity_id, entity_label, description, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        userName || 'System',
        userEmailRow?.email || null,
        `DOC_${action.toUpperCase()}`,
        'Documents',
        docType,
        String(docId),
        docNumber,
        `${docNumber} transitioned to ${newStatus}`,
        JSON.stringify({ documentNumber: docNumber, newStatus, comment }),
      ]
    );

    return [[{ documentNumber: docNumber, newStatus, affectedRows: 1 }]] as unknown as T[][];
  }

  if (procedureName === 'sp_soft_delete_document') {
    const [docType, docId, userId, userName] = params;
    const table =
      docType === 'PI'
        ? 'proforma_invoices'
        : docType === 'CI'
        ? 'commercial_invoices'
        : 'packing_lists';
    const docRow = await queryOne<any>(
      `SELECT document_number FROM ${table} WHERE id = ? AND deleted_at IS NULL`,
      [docId]
    );
    if (!docRow) throw new Error('Document not found');
    const docNumber = docRow.document_number;

    await execute(`UPDATE ${table} SET deleted_at = NOW(), updated_at = NOW() WHERE id = ?`, [
      docId,
    ]);

    await execute(
      'INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        userName || 'System',
        'DELETE_DOCUMENT',
        'Documents',
        docType,
        String(docId),
        `Deleted ${docType} ${docNumber}`,
      ]
    );

    const userEmailRow = await queryOne<any>('SELECT email FROM users WHERE id = ?', [userId]);
    await execute(
      'INSERT INTO activity_logs (user_id, user_name, user_email, action, module, entity_type, entity_id, entity_label, description, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        userName || 'System',
        userEmailRow?.email || null,
        'DELETE_DOCUMENT',
        'Documents',
        docType,
        String(docId),
        docNumber,
        `Deleted ${docType} ${docNumber}`,
        JSON.stringify({ docType, documentNumber: docNumber }),
      ]
    );

    return [[{ documentNumber: docNumber }]] as unknown as T[][];
  }

  if (procedureName === 'sp_log_audit') {
    const [userId, userName, action, module, entityType, entityId, details] = params;
    await execute(
      'INSERT INTO audit_logs (user_id, user_name, action, module, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, userName || 'System', action, module, entityType, entityId, details]
    );
    return [[]] as unknown as T[][];
  }

  if (procedureName === 'sp_log_activity') {
    const [
      userId,
      userName,
      userEmail,
      action,
      module,
      entityType,
      entityId,
      entityLabel,
      description,
      metadataJson,
      ipAddress,
      userAgent,
    ] = params;
    await execute(
      'INSERT INTO activity_logs (user_id, user_name, user_email, action, module, entity_type, entity_id, entity_label, description, metadata_json, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        userId,
        userName || 'System',
        userEmail,
        action,
        module,
        entityType,
        entityId,
        entityLabel,
        description,
        metadataJson,
        ipAddress,
        userAgent,
      ]
    );
    return [[]] as unknown as T[][];
  }

  if (procedureName === 'sp_get_dashboard_kpis') {
    const [companyId, dateFrom, dateTo] = params;
    const monthPrefix = new Date().toISOString().slice(0, 7);

    const qParams: any[] = [];
    const buildUnion = (type: string, table: string) => {
      let s = `SELECT '${type}' AS doc_type, company_id, status, issue_date, created_at FROM ${table} WHERE deleted_at IS NULL`;
      if (companyId) {
        s += ' AND company_id = ?';
        qParams.push(companyId);
      }
      if (dateFrom) {
        s += ' AND issue_date >= ?';
        qParams.push(dateFrom);
      }
      if (dateTo) {
        s += ' AND issue_date <= ?';
        qParams.push(dateTo);
      }
      return s;
    };

    const unionSql = `${buildUnion('PI', 'proforma_invoices')} UNION ALL ${buildUnion(
      'CI',
      'commercial_invoices'
    )} UNION ALL ${buildUnion('PL', 'packing_lists')}`;
    const allDocs = await query<any>(unionSql, qParams);

    let totalDocs = allDocs.length;
    let totalPI = 0;
    let totalCI = 0;
    let totalPL = 0;
    let pendingApproval = 0;
    let approvedDocs = 0;
    let docsThisMonth = 0;

    for (const d of allDocs) {
      if (d.doc_type === 'PI') totalPI++;
      if (d.doc_type === 'CI') totalCI++;
      if (d.doc_type === 'PL') totalPL++;
      if (d.status === 'Pending Approval') pendingApproval++;
      if (d.status === 'Approved' || d.status === 'Issued') approvedDocs++;
      const dMonth = String(d.created_at || d.issue_date || '').slice(0, 7);
      if (dMonth === monthPrefix) docsThisMonth++;
    }

    const buyersRow = await queryOne<any>('SELECT COUNT(*) as c FROM buyers WHERE deleted_at IS NULL');
    const activeBuyers = Number(buyersRow?.c || 0);

    return [
      [
        {
          totalDocs,
          totalPI,
          totalCI,
          totalPL,
          pendingApproval,
          approvedDocs,
          docsThisMonth,
          activeBuyers,
        },
      ],
    ] as unknown as T[][];
  }

  return [[]] as unknown as T[][];
}

// -------------------------------------------------------------
// MySQL Client Pool (Used when real MySQL is configured & reachable)
// -------------------------------------------------------------
let mysqlPool: Pool | null = null;

if (hasMysqlConfig) {
  try {
    mysqlPool = mysql.createPool({
      host: host!,
      port,
      database: database!,
      user: user!,
      password,
      waitForConnections: true,
      connectionLimit: Math.max(2, Number(process.env.DB_CONNECTION_LIMIT || 10)),
      queueLimit: 0,
      connectTimeout: Math.max(2000, Number(process.env.DB_CONNECT_TIMEOUT || 15000)),
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      dateStrings: true,
      decimalNumbers: true,
      charset: 'utf8mb4',
    });
  } catch (e) {
    console.warn('[DB] MySQL pool initialization failed, falling back to embedded SQLite:', e);
    activeMode = 'sqlite';
    mysqlPool = null;
  }
}

// Exported pool compatible with both MySQL and SQLite
export const pool: Pool = {
  getConnection: async () => {
    if (activeMode === 'mysql' && mysqlPool) {
      try {
        return await mysqlPool.getConnection();
      } catch (err) {
        if (isDatabaseConnectionError(err)) {
          console.warn('[DB] Remote MySQL connection failed. Switching to embedded SQLite mode.');
          activeMode = 'sqlite';
        } else {
          throw err;
        }
      }
    }
    return createSqliteMockConn() as unknown as PoolConnection;
  },
  query: async <T extends RowDataPacket[][] | RowDataPacket[] | ResultSetHeader>(
    sql: any,
    params?: any
  ): Promise<[T, any[]]> => {
    if (activeMode === 'mysql' && mysqlPool) {
      try {
        return (await mysqlPool.query(sql, params)) as unknown as [T, any[]];
      } catch (err) {
        if (isDatabaseConnectionError(err)) {
          activeMode = 'sqlite';
        } else {
          throw err;
        }
      }
    }
    const res = await query(sql, params);
    return [res as unknown as T, []];
  },
  execute: async <T extends RowDataPacket[][] | RowDataPacket[] | ResultSetHeader>(
    sql: any,
    params?: any
  ): Promise<[T, any[]]> => {
    if (activeMode === 'mysql' && mysqlPool) {
      try {
        return (await mysqlPool.execute(sql, params)) as unknown as [T, any[]];
      } catch (err) {
        if (isDatabaseConnectionError(err)) {
          activeMode = 'sqlite';
        } else {
          throw err;
        }
      }
    }
    const res = await execute(sql, params);
    return [res as unknown as T, []];
  },
  end: async () => {
    if (mysqlPool) {
      await mysqlPool.end().catch(() => {});
    }
    if (sqliteDbInstance) {
      try {
        sqliteDbInstance.close();
      } catch {
        // ignore
      }
      sqliteDbInstance = null;
    }
  },
} as unknown as Pool;

const dbState: DbHealthStatus = {
  connected: false,
  initialized: false,
  host: activeMode === 'sqlite' ? 'local-sqlite (embedded)' : host || 'localhost',
  port: activeMode === 'sqlite' ? 0 : port,
  database: activeMode === 'sqlite' ? 'exportdocs' : database || 'exportdocs',
  lastCheckedAt: null,
  lastError: null,
};

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ECONNRESET',
  'EPIPE',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'ER_ACCESS_DENIED_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'ER_BAD_DB_ERROR',
  'ER_CON_COUNT_ERROR',
]);

export function isDatabaseConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof DatabaseUnavailableError) return true;
  const anyErr = err as { code?: string; errno?: number; message?: string };
  if (anyErr.code && CONNECTION_ERROR_CODES.has(anyErr.code)) return true;
  const msg = String(anyErr.message || '').toLowerCase();
  return (
    msg.includes('connect etimedout') ||
    msg.includes('connect econnrefused') ||
    msg.includes('connection lost') ||
    msg.includes('access denied') ||
    msg.includes('unknown database')
  );
}

function wrapDbError(err: unknown): never {
  if (isDatabaseConnectionError(err)) {
    const anyErr = err as { code?: string; message?: string };
    const safeMsg = `Unable to connect to database: ${anyErr.message || anyErr.code || 'Connection error'}`;
    dbState.connected = false;
    dbState.lastError = safeMsg;
    dbState.lastCheckedAt = new Date().toISOString();
    throw new DatabaseUnavailableError(safeMsg, anyErr.code);
  }
  throw err;
}

export function getDbHealth(): DbHealthStatus {
  return {
    ...dbState,
    host: activeMode === 'sqlite' ? 'local-sqlite (embedded)' : host || 'localhost',
    port: activeMode === 'sqlite' ? 0 : port,
    database: activeMode === 'sqlite' ? 'exportdocs' : database || 'exportdocs',
  };
}

export function markDbInitialized(val: boolean) {
  dbState.initialized = val;
}

export async function validateDatabaseConnection(retries = 1): Promise<DbHealthStatus> {
  if (activeMode === 'sqlite') {
    try {
      const db = getSqliteDb();
      db.prepare('SELECT 1 AS ok').get();
      dbState.connected = true;
      dbState.lastError = null;
      dbState.lastCheckedAt = new Date().toISOString();
      return getDbHealth();
    } catch (err: any) {
      dbState.connected = false;
      dbState.lastError = err?.message || 'SQLite initialization error';
      dbState.lastCheckedAt = new Date().toISOString();
      return getDbHealth();
    }
  }

  let lastErr: any = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (!mysqlPool) throw new Error('MySQL pool not initialized');
      const conn = await mysqlPool.getConnection();
      try {
        await conn.query('SELECT 1 AS ok');
        dbState.connected = true;
        dbState.lastError = null;
        dbState.lastCheckedAt = new Date().toISOString();
        return getDbHealth();
      } finally {
        conn.release();
      }
    } catch (err: any) {
      lastErr = err;
      if (attempt < retries && isDatabaseConnectionError(err)) {
        await new Promise((resolve) => setTimeout(resolve, 800));
        continue;
      }
      break;
    }
  }

  console.warn('[DB] MySQL unreachable; falling back to embedded SQLite mode.');
  activeMode = 'sqlite';
  return validateDatabaseConnection(0);
}

export async function query<T = RowDataPacket>(sql: string, params: any[] = []): Promise<T[]> {
  if (activeMode === 'sqlite') {
    return sqliteQuery<T>(sql, params);
  }
  try {
    const [rows] = await mysqlPool!.query<RowDataPacket[]>(sql, params);
    dbState.connected = true;
    dbState.lastError = null;
    return rows as unknown as T[];
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      activeMode = 'sqlite';
      return sqliteQuery<T>(sql, params);
    }
    wrapDbError(err);
  }
}

export async function queryOne<T = RowDataPacket>(sql: string, params: any[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
  if (activeMode === 'sqlite') {
    return sqliteExecute(sql, params);
  }
  try {
    const [result] = await mysqlPool!.query<ResultSetHeader>(sql, params);
    dbState.connected = true;
    dbState.lastError = null;
    return result;
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      activeMode = 'sqlite';
      return sqliteExecute(sql, params);
    }
    wrapDbError(err);
  }
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  if (activeMode === 'sqlite') {
    return sqliteWithTransaction<T>(fn);
  }
  let conn: PoolConnection;
  try {
    conn = await mysqlPool!.getConnection();
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      activeMode = 'sqlite';
      return sqliteWithTransaction<T>(fn);
    }
    wrapDbError(err);
  }

  try {
    await conn.beginTransaction();
    const res = await fn(conn);
    await conn.commit();
    dbState.connected = true;
    dbState.lastError = null;
    return res;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // ignore
    }
    if (isDatabaseConnectionError(err)) {
      activeMode = 'sqlite';
      return sqliteWithTransaction<T>(fn);
    }
    throw err;
  } finally {
    conn.release();
  }
}

export async function connQuery<T = RowDataPacket>(
  conn: PoolConnection,
  sql: string,
  params: any[] = []
): Promise<T[]> {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function connQueryOne<T = RowDataPacket>(
  conn: PoolConnection,
  sql: string,
  params: any[] = []
): Promise<T | null> {
  const rows = await connQuery<T>(conn, sql, params);
  return rows[0] ?? null;
}

export async function connExecute(
  conn: PoolConnection,
  sql: string,
  params: any[] = []
): Promise<ResultSetHeader> {
  const [result] = await conn.query<ResultSetHeader>(sql, params);
  return result;
}

export async function callProcedure<T = RowDataPacket>(
  procedureName: string,
  params: any[] = []
): Promise<T[][]> {
  if (activeMode === 'sqlite') {
    return sqliteCallProcedure<T>(procedureName, params);
  }
  try {
    const placeholders = params.map(() => '?').join(', ');
    const [rows] = await mysqlPool!.query<RowDataPacket[][]>(
      `CALL ${procedureName}(${placeholders})`,
      params
    );
    dbState.connected = true;
    dbState.lastError = null;
    return rows as unknown as T[][];
  } catch (err) {
    if (isDatabaseConnectionError(err)) {
      activeMode = 'sqlite';
      return sqliteCallProcedure<T>(procedureName, params);
    }
    wrapDbError(err);
  }
}

export async function closeDatabasePool(): Promise<void> {
  await pool.end().catch(() => {});
}
