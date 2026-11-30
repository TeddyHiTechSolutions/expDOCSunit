import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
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

function readDbConfig(): DbConfig {
  const dbType = (process.env.DB_TYPE || 'mysql').toLowerCase();
  if (dbType !== 'mysql') {
    throw new Error(`Unsupported DB_TYPE "${dbType}". Only remote MySQL is supported.`);
  }
  const host = process.env.DB_HOST?.trim();
  const port = Number(process.env.DB_PORT || 3306);
  const database = process.env.DB_NAME?.trim();
  const user = process.env.DB_USER?.trim();
  const password = process.env.DB_PASSWORD ?? '';

  if (!host || !database || !user) {
    throw new Error(
      'Missing required remote MySQL environment variables (DB_HOST, DB_NAME, DB_USER, DB_PASSWORD). Place a .env file in the dist/ folder (or working directory) or set them in the environment.'
    );
  }

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    database,
    user,
    password,
    connectionLimit: Math.max(2, Number(process.env.DB_CONNECTION_LIMIT || 10)),
    connectTimeout: Math.max(2000, Number(process.env.DB_CONNECT_TIMEOUT || 15000)),
  };
}

const config = readDbConfig();

export const pool: Pool = mysql.createPool({
  host: config.host,
  port: config.port,
  database: config.database,
  user: config.user,
  password: config.password,
  waitForConnections: true,
  connectionLimit: config.connectionLimit,
  queueLimit: 0,
  connectTimeout: config.connectTimeout,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  dateStrings: true,
  decimalNumbers: true,
  charset: 'utf8mb4',
});

const dbState: DbHealthStatus = {
  connected: false,
  initialized: false,
  host: config.host,
  port: config.port,
  database: config.database,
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
    const safeMsg = `Unable to connect to remote MySQL database (${config.host}:${config.port}/${config.database}): ${anyErr.message || anyErr.code || 'Connection error'}`;
    dbState.connected = false;
    dbState.lastError = safeMsg;
    dbState.lastCheckedAt = new Date().toISOString();
    throw new DatabaseUnavailableError(safeMsg, anyErr.code);
  }
  throw err;
}

export function getDbHealth(): DbHealthStatus {
  return { ...dbState };
}

export function markDbInitialized(val: boolean) {
  dbState.initialized = val;
}

export async function validateDatabaseConnection(retries = 1): Promise<DbHealthStatus> {
  let lastErr: any = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const conn = await pool.getConnection();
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
  dbState.connected = false;
  dbState.lastError = `Remote MySQL connection failed (${config.host}:${config.port}/${config.database}): ${lastErr?.message || lastErr?.code || 'Unavailable'}`;
  dbState.lastCheckedAt = new Date().toISOString();
  return getDbHealth();
}

export async function query<T = RowDataPacket>(sql: string, params: any[] = []): Promise<T[]> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(sql, params);
    dbState.connected = true;
    dbState.lastError = null;
    return rows as unknown as T[];
  } catch (err) {
    wrapDbError(err);
  }
}

export async function queryOne<T = RowDataPacket>(sql: string, params: any[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: any[] = []): Promise<ResultSetHeader> {
  try {
    const [result] = await pool.query<ResultSetHeader>(sql, params);
    dbState.connected = true;
    dbState.lastError = null;
    return result;
  } catch (err) {
    wrapDbError(err);
  }
}

export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  let conn: PoolConnection;
  try {
    conn = await pool.getConnection();
  } catch (err) {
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
      // ignore rollback failure if connection dropped
    }
    if (isDatabaseConnectionError(err)) {
      wrapDbError(err);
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
  try {
    const placeholders = params.map(() => '?').join(', ');
    const [rows] = await pool.query<RowDataPacket[][]>(`CALL ${procedureName}(${placeholders})`, params);
    dbState.connected = true;
    dbState.lastError = null;
    return rows as unknown as T[][];
  } catch (err) {
    wrapDbError(err);
  }
}

export async function closeDatabasePool(): Promise<void> {
  await pool.end().catch(() => {});
}
