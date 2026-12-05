import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as dotenv from 'dotenv';

if (fs.existsSync('.env.local')) {
  dotenv.config({ path: '.env.local', override: false });
}

import authRoutes from './src/routes/authRoutes.ts';
import contentRoutes from './src/routes/contentRoutes.ts';
import assessmentRoutes from './src/routes/assessmentRoutes.ts';
import scheduleRoutes from './src/routes/scheduleRoutes.ts';
import aiRoutes from './src/routes/aiRoutes.ts';
import analyticsRoutes from './src/routes/analyticsRoutes.ts';
import supportRoutes from './src/routes/supportRoutes.ts';
import libraryRoutes from './src/routes/libraryRoutes.ts';
import textbookRoutes from './src/routes/textbookRoutes.ts';
import adminRoutes from './src/routes/adminRoutes.ts';
import smartImportRoutes from './src/routes/smartImportRoutes.ts';
import guardianRoutes from './src/routes/guardianRoutes.ts';
import reportsRoutes from './src/routes/reportsRoutes.ts';
import adminAssistantRoutes from './src/routes/adminAssistantRoutes.ts';
import certificateRoutes from './src/routes/certificateRoutes.ts';
import library3dRoutes from './src/routes/library3dRoutes.ts';
import { ensureGradesTermsAndBackfill } from './src/services/server/curriculumLibrary.ts';
import { ensureCoreCurriculaSeeded } from './src/services/server/curriculumSeed.ts';
import { ensureCurated3dLibrarySeeded } from './src/services/server/library3dService.ts';
import { attachLiveVoiceWebSocketBridge } from './src/services/server/liveVoiceBridge.ts';

import { sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { getActiveEmailProvider } from './src/services/server/email.ts';
import { getStorageStatus } from './src/services/server/fileStorage.ts';
import {
  extractTokenFromHeaders,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  verifyAuthTokenToContext,
} from './src/services/server/auth.ts';
import {
  sanitizeLogMessage,
  shouldAllowCsrfMutation,
} from './src/services/domain/securityPolicy.ts';
import { getRuntimePlatformSettings } from './src/services/server/platformSettings.ts';
import { getAiGatewayRuntimeStatus } from './src/services/server/aiGateway.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '15mb' }));

  // Baseline HTTP security headers (iframe embedding intentionally allowed for preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  // Never allow browsers, PWAs, or proxies to cache private API or auth responses
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const authHeader = String(req.headers.authorization || '');
    const cookies = parseCookieHeader(req.headers.cookie);
    const csrfCheck = shouldAllowCsrfMutation({
      method: req.method,
      hasBearerAuth: authHeader.startsWith('Bearer ') && authHeader.length > 7,
      hasSessionCookie: Boolean(cookies[SESSION_COOKIE_NAME]),
      originHeader: typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
      refererHeader: typeof req.headers.referer === 'string' ? req.headers.referer : undefined,
      hostHeader: typeof req.headers.host === 'string' ? req.headers.host : undefined,
      requestedWithHeader:
        typeof req.headers['x-requested-with'] === 'string'
          ? req.headers['x-requested-with']
          : undefined,
      allowedAppUrl: process.env.APP_URL,
    });

    if (!csrfCheck.allowed) {
      return res.status(403).json({
        error: csrfCheck.reason || 'تم رفض الطلب لحماية الجلسة.',
        code: 'CSRF_BLOCKED',
      });
    }

    next();
  });

  // Enforce platform maintenance mode when enabled by Platform Admin (admins & auth/health remain allowed)
  app.use('/api', async (req, res, next) => {
    const p = req.path || '';
    if (
      p === '/health' ||
      p.startsWith('/auth/bootstrap-status') ||
      p.startsWith('/auth/login') ||
      p.startsWith('/auth/logout') ||
      p.startsWith('/auth/me') ||
      p.startsWith('/auth/session')
    ) {
      return next();
    }
    try {
      const settings = await getRuntimePlatformSettings();
      if (!settings.maintenanceMode) return next();

      const token = extractTokenFromHeaders(req.headers.authorization, req.headers.cookie);
      if (token) {
        const ctx = await verifyAuthTokenToContext(token).catch(() => null);
        if (ctx && ctx.roles.includes('admin')) {
          return next();
        }
      }
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        error: 'المنصة في وضع الصيانة المجدولة حالياً. يرجى العودة بعد قليل.',
      });
    } catch {
      return next();
    }
  });

  app.get('/version.json', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const distVersionPath = path.join(__dirname, 'dist', 'version.json');
    if (process.env.NODE_ENV === 'production' && fs.existsSync(distVersionPath)) {
      try {
        const raw = fs.readFileSync(distVersionPath, 'utf8');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.send(raw);
        return;
      } catch {
        // Fallback below
      }
    }
    res.json({
      version: process.env.NODE_ENV === 'production' ? 'unknown' : 'dev',
      builtAt: new Date().toISOString(),
    });
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      const [storage, runtimeSettings] = await Promise.all([
        getStorageStatus(),
        getRuntimePlatformSettings(),
      ]);
      res.json({
        status: 'ok',
        service: 'FAHEEM AI',
        database: 'connected',
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        liveVoiceEnabled: Boolean(process.env.GEMINI_API_KEY) && runtimeSettings.allowExternalAiProcessing,
        externalAiEnabled: runtimeSettings.allowExternalAiProcessing,
        maintenanceMode: runtimeSettings.maintenanceMode,
        storageMode: storage.mode,
        emailProvider: getActiveEmailProvider(),
        aiGateway: getAiGatewayRuntimeStatus(),
      });
    } catch (err) {
      console.error('Health check failed:', sanitizeLogMessage(err));
      res.status(503).json({
        status: 'degraded',
        service: 'FAHEEM AI',
        database: 'error',
      });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/content', contentRoutes);
  app.use('/api/assessments', assessmentRoutes);
  app.use('/api/schedules', scheduleRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/library', libraryRoutes);
  app.use('/api/textbook', textbookRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/smart-imports', smartImportRoutes);
  app.use('/api/guardian', guardianRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/admin-assistant', adminAssistantRoutes);
  app.use('/api/certificates', certificateRoutes);
  app.use('/api/library-3d', library3dRoutes);

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'نقطة النهاية المطلوبة غير موجودة.' });
  });

  // Never expose raw HTML or stack traces on API errors
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!req.path.startsWith('/api')) {
        return next(err);
      }
      console.error('Unhandled API error:', sanitizeLogMessage(err));
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      if (status === 400) {
        return res
          .status(400)
          .json({ error: 'تعذر قراءة البيانات المرسلة. يرجى التحقق من المدخلات.' });
      }
      res
        .status(status >= 400 && status < 600 ? status : 500)
        .json({ error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.' });
    }
  );

  const runBootstrapWithDbRetry = async () => {
    const maxAttempts = 12;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await db.execute(sql`SELECT 1`);
        await ensureGradesTermsAndBackfill();
        await ensureCoreCurriculaSeeded();
        await ensureCurated3dLibrarySeeded();
        return;
      } catch (err) {
        const msg = sanitizeLogMessage(err);
        const isTransientStartup =
          msg.includes('ENOENT') ||
          msg.includes('ECONNREFUSED') ||
          msg.includes('57P03') ||
          msg.includes('Connection terminated unexpectedly');
        if (isTransientStartup && attempt < maxAttempts) {
          const delayMs = Math.min(3000, 800 * attempt);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        console.error('Curriculum/3D library bootstrap warning:', msg);
        return;
      }
    }
  };

  void runBootstrapWithDbRetry();

  const httpServer = http.createServer(app);
  httpServer.requestTimeout = 180_000;
  httpServer.headersTimeout = 65_000;
  attachLiveVoiceWebSocketBridge(httpServer);

  if (process.env.NODE_ENV !== 'production') {
    app.get('/sw.js', (_req, res) => {
      res.status(404).type('text/plain').send('Service worker is disabled in development mode.');
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    const assetsDir = `${path.sep}assets${path.sep}`;
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalized = path.normalize(filePath);
          if (normalized.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (
            normalized.endsWith(`${path.sep}version.json`) ||
            normalized.endsWith('.html')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (normalized.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (normalized.includes(assetsDir)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path === '/sw.js' || req.path.startsWith('/assets/')) {
        return res.status(404).type('text/plain').send('Not found');
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FAHEEM AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FAHEEM AI server:', err);
  process.exit(1);
});
