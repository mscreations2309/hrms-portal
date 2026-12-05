import crypto from 'node:crypto';
import { q } from './db.js';
import { HttpError, sha256 } from './util.js';

export const COOKIE = 'hrms_sid';
const SESSION_DAYS = 7;
const REFRESH_BELOW_MS = 3 * 24 * 3600 * 1000;

export function createSession(res, employeeId, userAgent = '', secure = false) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 3600 * 1000);
  q.run('INSERT INTO sessions (token_hash, employee_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)', [
    sha256(token), employeeId, now.toISOString(), expires.toISOString(), String(userAgent).slice(0, 300),
  ]);
  setCookie(res, token, expires, secure);
  // opportunistic cleanup of expired sessions
  q.run('DELETE FROM sessions WHERE expires_at < ?', [now.toISOString()]);
  return token;
}

function setCookie(res, token, expires, secure) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, expires, path: '/' });
}

export function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) q.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.clearCookie(COOKIE, { path: '/' });
}

export function parseCookies(req, _res, next) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[k] = part.slice(i + 1).trim();
    }
  }
  req.cookies = out;
  next();
}

export const USER_COLUMNS = `e.id, e.emp_code, e.first_name, e.last_name, e.email, e.role, e.status,
  e.must_change_password, e.designation, e.department_id, e.date_of_joining, e.date_of_exit, e.manager_id`;

/** True when the employee has at least one active direct report. */
export const isManager = (id) => !!q.get("SELECT 1 FROM employees WHERE manager_id = ? AND status = 'active' LIMIT 1", [id]);
/** True when `managerId` is the reporting manager of `employeeId`. */
export const isManagerOf = (managerId, employeeId) => !!q.get('SELECT 1 FROM employees WHERE id = ? AND manager_id = ?', [employeeId, managerId]);
/** Ids of the manager's active direct reports. */
export const directReportIds = (managerId) => q.all("SELECT id FROM employees WHERE manager_id = ? AND status = 'active'", [managerId]).map((r) => r.id);

export function loadSession(secure) {
  return (req, res, next) => {
    const token = req.cookies?.[COOKIE];
    if (!token) return next();
    const row = q.get(
      `SELECT s.expires_at, ${USER_COLUMNS} FROM sessions s JOIN employees e ON e.id = s.employee_id WHERE s.token_hash = ?`,
      [sha256(token)],
    );
    if (!row) return next();
    const now = Date.now();
    if (Date.parse(row.expires_at) < now || row.status !== 'active') {
      q.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
      return next();
    }
    if (Date.parse(row.expires_at) - now < REFRESH_BELOW_MS) {
      const expires = new Date(now + SESSION_DAYS * 24 * 3600 * 1000);
      q.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', [expires.toISOString(), sha256(token)]);
      setCookie(res, token, expires, secure);
    }
    delete row.expires_at;
    req.user = row;
    next();
  };
}

// Paths a user who must change their password may still call
const PW_CHANGE_ALLOWED = new Set(['/api/auth/me', '/api/auth/logout', '/api/auth/change-password', '/api/settings/public']);

export function requireAuth(req, _res, next) {
  if (!req.user) throw new HttpError(401, 'Please sign in to continue');
  if (req.user.must_change_password && !PW_CHANGE_ALLOWED.has(req.originalUrl.split('?')[0])) {
    throw new HttpError(403, 'Please change your password before continuing', { code: 'MUST_CHANGE_PASSWORD' });
  }
  next();
}

export function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') throw new HttpError(403, 'Only the administrator can do this');
    next();
  });
}

export function requireManager(req, res, next) {
  requireAuth(req, res, () => {
    if (!isManager(req.user.id)) throw new HttpError(403, 'Only reporting managers can do this');
    next();
  });
}

// Simple in-memory brute-force protection for the login endpoint.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
export function checkLoginRate(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (rec && now - rec.first < WINDOW_MS && rec.count >= MAX_ATTEMPTS) {
    const mins = Math.ceil((WINDOW_MS - (now - rec.first)) / 60000);
    throw new HttpError(429, `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
  }
}
export function recordLoginFailure(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (!rec || now - rec.first >= WINDOW_MS) attempts.set(key, { first: now, count: 1 });
  else rec.count++;
  if (attempts.size > 10000) attempts.clear();
}
export function clearLoginFailures(key) {
  attempts.delete(key);
}
export function resetLoginLimiter() {
  attempts.clear();
}
