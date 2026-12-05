import crypto from 'node:crypto';

// ---------- errors ----------
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const bad = (msg, details) => new HttpError(400, msg, details);
export const notFound = (msg = 'Not found') => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);
export const forbidden = (msg = 'You do not have permission to do this') => new HttpError(403, msg);

// ---------- passwords ----------
const SCRYPT_N = 16384;
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(password, stored) {
  try {
    const [algo, n, saltB64, hashB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n) });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
export function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw bad('Password must be at least 8 characters long');
  if (pw.length > 128) throw bad('Password is too long');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw bad('Password must contain at least one letter and one number');
}
export function randomPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(10);
  for (let i = 0; i < 10; i++) out += alphabet[bytes[i] % alphabet.length];
  // guarantee letter+digit
  return out.slice(0, 8) + 'a' + String(bytes[0] % 10);
}
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- dates (all business dates are 'YYYY-MM-DD' strings in company timezone) ----------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export const isValidMonth = (s) => typeof s === 'string' && MONTH_RE.test(s);
export const isValidTime = (s) => typeof s === 'string' && TIME_RE.test(s);

export function nowInTz(tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
export const todayInTz = (tz) => nowInTz(tz).date;

export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dayOfWeek = (dateStr) => new Date(dateStr + 'T00:00:00Z').getUTCDay();
export function eachDate(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}
export function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const start = `${month}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start, end: `${month}-${String(last).padStart(2, '0')}`, days: last };
}
export function minutesBetween(t1, t2) {
  if (!t1 || !t2) return 0;
  const [h1, m1] = t1.split(':').map(Number);
  const [h2, m2] = t2.split(':').map(Number);
  return h2 * 60 + m2 - (h1 * 60 + m1);
}
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function parseWorkingDays(str) {
  return new Set(
    String(str ?? '').split(',').map((x) => x.trim()).filter((x) => /^[0-6]$/.test(x)).map(Number),
  );
}

// ---------- validation helpers ----------
export function str(v, { field, max = 500, required = false, def = '' } = {}) {
  if (v === undefined || v === null) {
    if (required) throw bad(`${field} is required`);
    return def;
  }
  if (typeof v !== 'string' && typeof v !== 'number') throw bad(`${field} must be text`);
  const s = String(v).trim();
  if (required && !s) throw bad(`${field} is required`);
  if (s.length > max) throw bad(`${field} must be at most ${max} characters`);
  return s;
}
export function num(v, { field, min = -Infinity, max = Infinity, required = false, def = 0, int = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${field} is required`);
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${field} must be a number`);
  if (int && !Number.isInteger(n)) throw bad(`${field} must be a whole number`);
  if (n < min) throw bad(`${field} must be at least ${min}`);
  if (n > max) throw bad(`${field} must be at most ${max}`);
  return n;
}
export function date(v, { field, required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${field} is required`);
    return null;
  }
  if (!isValidDate(v)) throw bad(`${field} must be a valid date (YYYY-MM-DD)`);
  return v;
}
export function oneOf(v, allowed, { field, def } = {}) {
  if (v === undefined || v === null || v === '') {
    if (def !== undefined) return def;
    throw bad(`${field} is required`);
  }
  if (!allowed.includes(v)) throw bad(`${field} must be one of: ${allowed.join(', ')}`);
  return v;
}
export function bool(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function email(v, { field = 'Email', required = true } = {}) {
  const s = str(v, { field, max: 200, required }).toLowerCase();
  if (s && !EMAIL_RE.test(s)) throw bad(`${field} is not a valid email address`);
  return s;
}
export function idParam(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
}

// ---------- CSV ----------
export function toCsv(headers, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    // neutralise spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [headers.map((h) => esc(h.label)).join(','), ...rows.map((r) => headers.map((h) => esc(r[h.key])).join(','))].join('\r\n');
}
