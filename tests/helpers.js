import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { closeDb } from '../server/db.js';
import { resetLoginLimiter } from '../server/auth.js';

export async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-test-'));
  const app = createApp({ dbFile: path.join(dir, 'test.db'), backupDir: path.join(dir, 'backups') });
  resetLoginLimiter();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    dir,
    async stop() {
      await new Promise((r) => server.close(r));
      closeDb();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Minimal HTTP client with a cookie jar, mimicking the browser frontend. */
export function client(base) {
  let cookie = '';
  async function call(method, url, body, { raw = false, headers = {} } = {}) {
    const h = { 'X-HRMS': '1', ...headers };
    if (cookie) h.Cookie = cookie;
    let payload;
    if (body !== undefined) {
      if (Buffer.isBuffer(body)) {
        payload = body;
        h['Content-Type'] = 'application/octet-stream';
      } else {
        payload = JSON.stringify(body);
        h['Content-Type'] = 'application/json';
      }
    }
    const res = await fetch(base + url, { method, headers: h, body: payload });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      const [name, value] = pair.split('=');
      if (name === 'hrms_sid') cookie = value ? `hrms_sid=${value}` : '';
      if (/expires=Thu, 01 Jan 1970/i.test(c)) cookie = '';
    }
    if (raw) return res;
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  return {
    get: (u, o) => call('GET', u, undefined, o),
    post: (u, b, o) => call('POST', u, b ?? {}, o),
    put: (u, b, o) => call('PUT', u, b ?? {}, o),
    del: (u, o) => call('DELETE', u, undefined, o),
    clearCookie: () => { cookie = ''; },
  };
}

export const ADMIN = { email: 'founder@example.com', password: 'Admin1234' };

export async function setupCompany(base) {
  const admin = client(base);
  const r = await admin.post('/api/setup', {
    company_name: 'Acme Labs', first_name: 'Asha', last_name: 'Founder', email: ADMIN.email, password: ADMIN.password,
    date_of_joining: '2024-01-01',
  });
  if (r.status !== 201) throw new Error('setup failed: ' + JSON.stringify(r.data));
  return admin;
}

/** Create an employee as admin, then log them in and change their password. */
export async function createEmployee(base, admin, overrides = {}) {
  const n = Math.random().toString(36).slice(2, 8);
  const r = await admin.post('/api/employees', {
    first_name: 'Emp', last_name: n, email: `emp-${n}@example.com`, date_of_joining: '2024-01-01', designation: 'Engineer', ...overrides,
  });
  if (r.status !== 201) throw new Error('create employee failed: ' + JSON.stringify(r.data));
  const c = client(base);
  const login = await c.post('/api/auth/login', { email: r.data.employee.email, password: r.data.temporary_password });
  if (login.status !== 200) throw new Error('login failed: ' + JSON.stringify(login.data));
  const ch = await c.post('/api/auth/change-password', { current_password: r.data.temporary_password, new_password: 'Employee123' });
  if (ch.status !== 200) throw new Error('change pw failed: ' + JSON.stringify(ch.data));
  return { client: c, employee: r.data.employee, password: 'Employee123' };
}

// date helpers mirroring server logic (UTC-based date arithmetic on YYYY-MM-DD strings)
export function addDays(d, n) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
export function nextWeekday(from, wantedDow) {
  let d = addDays(from, 1);
  while (dow(d) !== wantedDow) d = addDays(d, 1);
  return d;
}
