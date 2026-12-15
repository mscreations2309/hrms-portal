import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db.js';
import { parseCookies, loadSession } from './auth.js';
import { HttpError } from './util.js';
import authRoutes from './routes/auth.js';
import employeeRoutes from './routes/employees.js';
import attendanceRoutes from './routes/attendance.js';
import leaveRoutes from './routes/leave.js';
import payrollRoutes from './routes/payroll.js';
import miscRoutes from './routes/misc.js';
import adminRoutes from './routes/admin.js';

export function createApp({ dbFile, secureCookies = false, trustProxy = false, backupDir = null, staticDir = null, setupKey = '', cloud = null } = {}) {
  openDb(dbFile);
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    if (secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });

  app.get('/healthz', (_req, res) => res.json({ ok: true }));

  const api = express.Router();
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // CSRF protection: state-changing API calls must carry a custom header, which browsers
  // only allow same-origin scripts to send (cross-site forms cannot set it).
  api.use((req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('X-HRMS') !== '1') {
      throw new HttpError(403, 'Request blocked (missing security header)');
    }
    next();
  });
  // Successful changes trigger an off-site copy (when cloud backup is configured).
  if (cloud) {
    api.use((req, res, next) => {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        res.on('finish', () => {
          if (res.statusCode < 400) cloud.schedule();
        });
      }
      next();
    });
  }
  api.use(express.json({ limit: '1mb' }));
  api.use(parseCookies, loadSession(secureCookies));

  if (setupKey) {
    api.post('/setup', (req, _res, next) => {
      if (req.body?.setup_key !== setupKey) throw new HttpError(403, 'Invalid setup key');
      next();
    });
  }
  api.use(authRoutes({ secureCookies }));
  api.use(employeeRoutes());
  api.use(attendanceRoutes());
  api.use(leaveRoutes());
  api.use(payrollRoutes());
  api.use(miscRoutes());
  api.use(adminRoutes({ backupDir, cloud }));
  api.use((_req, _res) => {
    throw new HttpError(404, 'API endpoint not found');
  });
  app.use('/api', api);

  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use('/assets', express.static(path.join(staticDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    const indexHtml = path.join(staticDir, 'index.html');
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  }

  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...(err.details || {}) });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON in request body' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large' });
    if (err?.status === 404 || err?.statusCode === 404) return res.status(404).json({ error: 'Not found' });
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  });

  return app;
}
