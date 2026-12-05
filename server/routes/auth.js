import { Router } from 'express';
import { q, tx, getSettings, logActivity } from '../db.js';
import {
  createSession, destroySession, requireAuth, checkLoginRate, recordLoginFailure, clearLoginFailures, USER_COLUMNS, isManager,
} from '../auth.js';
import {
  bad, conflict, hashPassword, verifyPassword, validatePasswordStrength, str, email, date, todayInTz, HttpError,
} from '../util.js';
import { SEED_LEAVE_TYPES } from '../seed.js';

export default function authRoutes({ secureCookies }) {
  const r = Router();

  const adminExists = () => !!q.get("SELECT 1 FROM employees WHERE role = 'admin'");

  r.get('/setup/status', (_req, res) => {
    res.json({ needs_setup: !adminExists() });
  });

  // First-run wizard: creates company settings + the single admin account.
  r.post('/setup', (req, res) => {
    const b = req.body || {};
    const company = str(b.company_name, { field: 'Company name', required: true, max: 120 });
    const firstName = str(b.first_name, { field: 'First name', required: true, max: 60 });
    const lastName = str(b.last_name, { field: 'Last name', max: 60 });
    const mail = email(b.email);
    validatePasswordStrength(b.password);
    const tz = str(b.timezone, { field: 'Timezone', max: 60, def: 'Asia/Kolkata' }) || 'Asia/Kolkata';
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
    } catch {
      throw bad('Invalid timezone');
    }
    const doj = date(b.date_of_joining, { field: 'Date of joining' }) || todayInTz(tz);

    const id = tx(() => {
      if (adminExists()) throw conflict('Setup has already been completed');
      const set = q.run.bind(null, 'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      set(['company_name', company]);
      set(['timezone', tz]);
      if (!q.get('SELECT 1 FROM leave_types')) {
        for (const lt of SEED_LEAVE_TYPES) {
          q.run('INSERT INTO leave_types (name, code, annual_quota, is_paid, color) VALUES (?,?,?,?,?)', [lt.name, lt.code, lt.annual_quota, lt.is_paid, lt.color]);
        }
      }
      if (!q.get('SELECT 1 FROM departments')) {
        for (const d of ['Management', 'Engineering', 'Sales & Marketing', 'Operations']) q.run('INSERT INTO departments (name) VALUES (?)', [d]);
      }
      const dept = q.get("SELECT id FROM departments WHERE name = 'Management'");
      const info = q.run(
        `INSERT INTO employees (emp_code, first_name, last_name, email, password_hash, role, must_change_password, designation, department_id, date_of_joining)
         VALUES (?,?,?,?,?,'admin',0,?,?,?)`,
        ['EMP001', firstName, lastName, mail, hashPassword(b.password), str(b.designation, { field: 'Designation', max: 100 }) || 'Founder', dept?.id ?? null, doj],
      );
      q.run('INSERT INTO salary_structures (employee_id) VALUES (?)', [info.lastInsertRowid]);
      logActivity(Number(info.lastInsertRowid), 'setup.completed', company);
      return Number(info.lastInsertRowid);
    });
    createSession(res, id, req.headers['user-agent'], secureCookies);
    res.status(201).json({ ok: true });
  });

  r.post('/auth/login', (req, res) => {
    const b = req.body || {};
    const mail = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (!mail || !password) throw bad('Please enter your email and password');
    const key = `${req.ip}|${mail}`;
    checkLoginRate(key);
    const user = q.get('SELECT id, password_hash, status FROM employees WHERE email = ?', [mail]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(key);
      throw new HttpError(401, 'Incorrect email or password');
    }
    if (user.status !== 'active') throw new HttpError(403, 'Your account has been deactivated. Please contact the administrator.');
    clearLoginFailures(key);
    q.run('UPDATE employees SET last_login_at = ? WHERE id = ?', [new Date().toISOString(), user.id]);
    createSession(res, user.id, req.headers['user-agent'], secureCookies);
    res.json({ user: q.get(`SELECT ${USER_COLUMNS} FROM employees e WHERE e.id = ?`, [user.id]) });
  });

  r.post('/auth/logout', (req, res) => {
    destroySession(req, res);
    res.json({ ok: true });
  });

  r.get('/auth/me', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Not signed in');
    const s = getSettings();
    const mgr = req.user.manager_id
      ? q.get('SELECT id, first_name, last_name, designation FROM employees WHERE id = ?', [req.user.manager_id]) || null
      : null;
    res.json({
      user: { ...req.user, is_manager: isManager(req.user.id), manager: mgr },
      settings: publicSettings(s),
      today: todayInTz(s.timezone),
    });
  });

  r.post('/auth/change-password', requireAuth, (req, res) => {
    const b = req.body || {};
    const row = q.get('SELECT password_hash FROM employees WHERE id = ?', [req.user.id]);
    if (!verifyPassword(String(b.current_password || ''), row.password_hash)) throw bad('Current password is incorrect');
    validatePasswordStrength(b.new_password);
    if (b.new_password === b.current_password) throw bad('New password must be different from the current password');
    tx(() => {
      q.run("UPDATE employees SET password_hash = ?, must_change_password = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [hashPassword(b.new_password), req.user.id]);
      // sign out other sessions
      q.run('DELETE FROM sessions WHERE employee_id = ?', [req.user.id]);
    });
    createSession(res, req.user.id, req.headers['user-agent'], secureCookies);
    logActivity(req.user.id, 'auth.password_changed');
    res.json({ ok: true });
  });

  r.get('/settings/public', (_req, res) => {
    res.json(publicSettings(getSettings()));
  });

  return r;
}

export function publicSettings(s) {
  return {
    company_name: s.company_name,
    company_address: s.company_address,
    company_email: s.company_email,
    company_phone: s.company_phone,
    timezone: s.timezone,
    currency: s.currency,
    working_days: s.working_days,
    office_start_time: s.office_start_time,
    expense_categories: s.expense_categories,
    lop_on_missing_attendance: s.lop_on_missing_attendance,
  };
}
