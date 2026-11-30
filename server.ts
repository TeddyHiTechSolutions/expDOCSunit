import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';

const runtimeDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
for (const envPath of [
  path.resolve(process.cwd(), '.env'),
  path.resolve(runtimeDir, '.env'),
  path.resolve(runtimeDir, '..', '.env'),
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

const isProduction =
  process.env.NODE_ENV === 'production' || process.env.IS_PROD_BUNDLE === 'true';

import {
  closeDatabasePool,
  DatabaseUnavailableError,
  getDbHealth,
  isDatabaseConnectionError,
  markDbInitialized,
  validateDatabaseConnection,
} from './server/db.ts';
import { initializeDatabaseSchema } from './server/mysqlSchema.ts';
import adminRoutes from './server/routes/adminRoutes.ts';
import authRoutes from './server/routes/authRoutes.ts';
import documentRoutes from './server/routes/documentRoutes.ts';
import { protectedImageRouter, publicImageRouter } from './server/routes/imageRoutes.ts';
import masterRoutes from './server/routes/masterRoutes.ts';
import { seedDatabaseIfNeeded } from './server/seed.ts';
import { requestContextMiddleware } from './server/utils/requestContext.ts';

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  if (!isProduction) {
    const envPort = Number(process.env.PORT);
    // Avoid colliding with reverse proxies (e.g. nginx on 8080) during dev runs
    return envPort && envPort !== 8080 ? envPort : 3000;
  }
  return Number(process.env.PORT) || 3000;
}

function resolveServerHost(): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--host' && args[i + 1]) return args[i + 1];
    if (arg.startsWith('--host=')) return arg.slice('--host='.length);
  }
  return '0.0.0.0';
}

let initPromise: Promise<boolean> | null = null;
let lastAttemptAt = 0;
const RETRY_COOLDOWN_MS = 4000;

async function ensureDatabaseReady(forceRetry = false): Promise<boolean> {
  const current = getDbHealth();
  if (current.connected && current.initialized && !forceRetry) {
    return true;
  }

  if (initPromise) {
    return initPromise;
  }

  const now = Date.now();
  if (!forceRetry && lastAttemptAt > 0 && now - lastAttemptAt < RETRY_COOLDOWN_MS) {
    return current.connected && current.initialized;
  }

  lastAttemptAt = now;
  initPromise = (async () => {
    try {
      const status = await validateDatabaseConnection();
      if (!status.connected) {
        markDbInitialized(false);
        return false;
      }

      if (!getDbHealth().initialized) {
        await initializeDatabaseSchema();
        await seedDatabaseIfNeeded();
      }
      return true;
    } catch (err: any) {
      markDbInitialized(false);
      console.error('[MySQL] Initialization check failed:', err?.message || err);
      return false;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

function buildSanitizedHealthPayload() {
  const health = getDbHealth();
  return {
    connected: health.connected,
    initialized: health.initialized,
    host: health.host,
    port: health.port,
    database: health.database,
    lastCheckedAt: health.lastCheckedAt,
    lastError: health.lastError,
  };
}

async function startServer() {
  ensureDatabaseReady(true).then(async (readyOnBoot) => {
    if (readyOnBoot) {
      console.log('[MySQL] Connected to remote MySQL database and verified schema.');
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const readyOnRetry = await ensureDatabaseReady(true);
    if (readyOnRetry) {
      console.log('[MySQL] Connected to remote MySQL database and verified schema.');
    } else {
      const h = getDbHealth();
      console.warn(`[MySQL] Initial connection failed (${h.host}:${h.port}/${h.database}): ${h.lastError}`);
    }
  });

  const app = express();
  const httpServer = http.createServer(app);
  const PORT = resolveServerPort();
  const HOST = resolveServerHost();

  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Health & reconnect endpoints
  app.get('/api/health', async (_req, res) => {
    const health = getDbHealth();
    if (!health.initialized || !health.connected) {
      await ensureDatabaseReady(false);
    } else {
      await validateDatabaseConnection();
    }
    const dbStatus = buildSanitizedHealthPayload();
    if (!dbStatus.connected || !dbStatus.initialized) {
      return res.status(503).json({
        ok: false,
        code: 'DB_UNAVAILABLE',
        service: 'ExportDocs EDMS',
        error:
          dbStatus.lastError ||
          `Unable to reach remote MySQL server at ${dbStatus.host}:${dbStatus.port}/${dbStatus.database}.`,
        database: dbStatus,
      });
    }
    return res.json({
      ok: true,
      service: 'ExportDocs EDMS',
      database: dbStatus,
    });
  });

  app.post('/api/health/retry', async (_req, res) => {
    const ready = await ensureDatabaseReady(true);
    const dbStatus = buildSanitizedHealthPayload();
    if (!ready) {
      return res.status(503).json({
        ok: false,
        code: 'DB_UNAVAILABLE',
        service: 'ExportDocs EDMS',
        error:
          dbStatus.lastError ||
          `Unable to reach remote MySQL server at ${dbStatus.host}:${dbStatus.port}/${dbStatus.database}.`,
        database: dbStatus,
      });
    }
    return res.json({
      ok: true,
      service: 'ExportDocs EDMS',
      database: dbStatus,
    });
  });

  // Ensure remote MySQL schema & connection before serving business APIs (no local fallback)
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health' || req.path === '/health/retry') {
      return next();
    }
    const ready = await ensureDatabaseReady(false);
    if (!ready) {
      const dbStatus = buildSanitizedHealthPayload();
      return res.status(503).json({
        code: 'DB_UNAVAILABLE',
        error:
          dbStatus.lastError ||
          `Remote MySQL database (${dbStatus.host}:${dbStatus.port}/${dbStatus.database}) is unavailable.`,
        database: dbStatus,
      });
    }
    return next();
  });

  // Capture client IP & User-Agent in AsyncLocalStorage for activity logging
  app.use('/api', requestContextMiddleware);

  // API routes
  app.use('/api/auth', authRoutes);
  app.use('/api', publicImageRouter);
  app.use('/api', protectedImageRouter);
  app.use('/api', masterRoutes);
  app.use('/api', documentRoutes);
  app.use('/api', adminRoutes);

  // Global API error handler (handles DB disconnects cleanly without exposing credentials)
  app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DatabaseUnavailableError || isDatabaseConnectionError(err)) {
      const dbStatus = buildSanitizedHealthPayload();
      return res.status(503).json({
        code: 'DB_UNAVAILABLE',
        error:
          err?.message ||
          dbStatus.lastError ||
          `Remote MySQL database (${dbStatus.host}:${dbStatus.port}/${dbStatus.database}) is currently unavailable.`,
        database: dbStatus,
      });
    }
    console.error('[API Error]', err);
    return res.status(err?.statusCode || 500).json({
      error: err?.message || 'Internal server error',
    });
  });

  let viteServer: { middlewares: any; close: () => Promise<void> } | null = null;

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = fs.existsSync(path.join(runtimeDir, 'index.html'))
      ? runtimeDir
      : path.resolve(process.cwd(), 'dist');

    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (
            baseName === 'sw.js' ||
            (baseName.startsWith('workbox-') && baseName.endsWith('.js'))
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (baseName === 'manifest.webmanifest') {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (baseName === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(
      `ExportDocs EDMS (${isProduction ? 'production' : 'development'}) running on http://${HOST}:${PORT}`
    );
  });

  const shutdown = async () => {
    httpServer.close();
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    await closeDatabasePool();
    process.exit(0);
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start ExportDocs server:', err);
  process.exit(1);
});
