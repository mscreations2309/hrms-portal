import { Router } from 'express';
import { q, tx, logActivity, getSettings } from '../db.js';
import { requireAuth, requireAdmin } from '../auth.js';
import {
  bad, conflict, notFound, forbidden, str, num, date, email, oneOf, bool, idParam, hashPassword, randomPassword,
  validatePasswordStrength, todayInTz,
} from '../util.js';

const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'consultant'];
const GENDERS = ['', 'male', 'female', 'other'];

const SAFE_COLUMNS = `e.id, e.emp_code, e.first_name, e.last_name, e.email, e.phone, e.role, e.status, e.must_change_password,
  e.department_id, d.name AS department, e.designation, e.employment_type, e.date_of_joining, e.date_of_exit, e.dob, e.gender,
  e.blood_group, e.address, e.emergency_contact_name, e.emergency_contact_phone, e.bank_name, e.bank_account, e.bank_ifsc,
  e.pan, e.uan, e.last_login_at, e.created_at, e.updated_at, e.manager_id, m.first_name AS manager_first_name, m.last_name AS manager_last_name`;

const EMP_JOINS = 'FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN employees m ON m.id = e.manager_id';

export function getEmployee(id) {
  return q.get(`SELECT ${SAFE_COLUMNS} ${EMP_JOINS} WHERE e.id = ?`, [id]);
}

function nextEmpCode() {
  const rows = q.all("SELECT emp_code FROM employees WHERE emp_code LIKE 'EMP%'");
  let max = 0;
  for (const r of rows) {
    const n = Number(r.emp_code.slice(3));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return 'EMP' + String(max + 1).padStart(3, '0');
}

function parseProfile(b, { partial = false } = {}) {
  const out = {};
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(b, k);
  if (has('first_name')) out.first_name = str(b.first_name, { field: 'First name', required: true, max: 60 });
  if (has('last_name')) out.last_name = str(b.last_name, { field: 'Last name', max: 60 });
  if (has('email')) out.email = email(b.email);
  if (has('phone')) out.phone = str(b.phone, { field: 'Phone', max: 30 });
  if (has('department_id')) {
    out.department_id = b.department_id ? num(b.department_id, { field: 'Department', int: true, min: 1 }) : null;
    if (out.department_id && !q.get('SELECT 1 FROM departments WHERE id = ?', [out.department_id])) throw bad('Selected department does not exist');
  }
  if (has('manager_id')) {
    out.manager_id = b.manager_id ? num(b.manager_id, { field: 'Reporting manager', int: true, min: 1 }) : null;
    if (out.manager_id && !q.get("SELECT 1 FROM employees WHERE id = ? AND status = 'active'", [out.manager_id])) throw bad('The selected reporting manager is not an active employee');
  }
  if (has('designation')) out.designation = str(b.designation, { field: 'Designation', max: 100 });
  if (has('employment_type')) out.employment_type = oneOf(b.employment_type, EMPLOYMENT_TYPES, { field: 'Employment type', def: 'full_time' });
  if (has('date_of_joining')) out.date_of_joining = date(b.date_of_joining, { field: 'Date of joining', required: true });
  if (has('date_of_exit')) out.date_of_exit = date(b.date_of_exit, { field: 'Date of exit' });
  if (has('dob')) out.dob = date(b.dob, { field: 'Date of birth' });
  if (has('gender')) out.gender = oneOf(b.gender ?? '', GENDERS, { field: 'Gender', def: '' });
  if (has('blood_group')) out.blood_group = str(b.blood_group, { field: 'Blood group', max: 5 });
  if (has('address')) out.address = str(b.address, { field: 'Address', max: 500 });
  if (has('emergency_contact_name')) out.emergency_contact_name = str(b.emergency_contact_name, { field: 'Emergency contact name', max: 100 });
  if (has('emergency_contact_phone')) out.emergency_contact_phone = str(b.emergency_contact_phone, { field: 'Emergency contact phone', max: 30 });
  if (has('bank_name')) out.bank_name = str(b.bank_name, { field: 'Bank name', max: 100 });
  if (has('bank_account')) out.bank_account = str(b.bank_account, { field: 'Bank account', max: 40 });
  if (has('bank_ifsc')) out.bank_ifsc = str(b.bank_ifsc, { field: 'IFSC', max: 20 }).toUpperCase();
  if (has('pan')) out.pan = str(b.pan, { field: 'PAN', max: 20 }).toUpperCase();
  if (has('uan')) out.uan = str(b.uan, { field: 'UAN', max: 20 });
  if (out.dob && out.date_of_joining && out.dob >= out.date_of_joining) throw bad('Date of birth must be before the date of joining');
  return out;
}

export default function employeeRoutes() {
  const r = Router();

  // ----- self service -----
  r.get('/me', requireAuth, (req, res) => {
    res.json(getEmployee(req.user.id));
  });

  r.put('/me', requireAuth, (req, res) => {
    const b = req.body || {};
    const allowed = ['phone', 'address', 'emergency_contact_name', 'emergency_contact_phone', 'blood_group'];
    const picked = {};
    for (const k of allowed) if (k in b) picked[k] = b[k];
    const data = parseProfile(picked, { partial: true });
    const keys = Object.keys(data);
    if (!keys.length) throw bad('Nothing to update');
    q.run(`UPDATE employees SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...keys.map((k) => data[k]), req.user.id]);
    res.json(getEmployee(req.user.id));
  });

  // ----- directory (everyone) -----
  r.get('/directory', requireAuth, (_req, res) => {
    const rows = q.all(
      `SELECT e.id, e.emp_code, e.first_name, e.last_name, e.email, e.phone, e.designation, d.name AS department,
              e.date_of_joining, CASE WHEN e.dob IS NULL THEN NULL ELSE substr(e.dob, 6) END AS birthday, e.role,
              e.manager_id, m.first_name AS manager_first_name, m.last_name AS manager_last_name
       ${EMP_JOINS}
       WHERE e.status = 'active' ORDER BY e.first_name, e.last_name`,
    );
    res.json(rows);
  });

  // ----- admin -----
  r.get('/employees', requireAdmin, (req, res) => {
    const status = req.query.status || 'active';
    const where = status === 'all' ? '1=1' : 'e.status = ?';
    const params = status === 'all' ? [] : [oneOf(status, ['active', 'inactive'], { field: 'status' })];
    const rows = q.all(
      `SELECT ${SAFE_COLUMNS}, (s.basic + s.hra + s.special_allowance + s.other_allowance) AS monthly_gross
       ${EMP_JOINS} LEFT JOIN salary_structures s ON s.employee_id = e.id
       WHERE ${where} ORDER BY e.status, e.emp_code`,
      params,
    );
    res.json(rows);
  });

  r.get('/employees/next-code', requireAdmin, (_req, res) => res.json({ emp_code: nextEmpCode() }));

  r.get('/employees/:id', requireAdmin, (req, res) => {
    const emp = getEmployee(idParam(req.params.id));
    if (!emp) throw notFound('Employee not found');
    emp.direct_reports = q.all(
      "SELECT id, emp_code, first_name, last_name, designation FROM employees WHERE manager_id = ? AND status = 'active' ORDER BY first_name, last_name",
      [emp.id],
    );
    res.json(emp);
  });

  r.post('/employees', requireAdmin, (req, res) => {
    const b = req.body || {};
    const data = parseProfile(b);
    data.emp_code = str(b.emp_code, { field: 'Employee code', max: 20 }).toUpperCase() || nextEmpCode();
    if (!/^[A-Z0-9-]+$/.test(data.emp_code)) throw bad('Employee code may only contain letters, numbers and dashes');
    let password = b.password ? String(b.password) : '';
    if (password) validatePasswordStrength(password);
    else password = randomPassword();
    if (data.date_of_exit) throw bad('A new employee cannot have an exit date');

    const id = tx(() => {
      if (q.get('SELECT 1 FROM employees WHERE email = ?', [data.email])) throw conflict('An employee with this email already exists');
      if (q.get('SELECT 1 FROM employees WHERE emp_code = ?', [data.emp_code])) throw conflict('This employee code is already in use');
      const keys = Object.keys(data);
      const info = q.run(
        `INSERT INTO employees (${keys.join(', ')}, password_hash, role, must_change_password) VALUES (${keys.map(() => '?').join(', ')}, ?, 'employee', 1)`,
        [...keys.map((k) => data[k]), hashPassword(password)],
      );
      const newId = Number(info.lastInsertRowid);
      q.run('INSERT INTO salary_structures (employee_id) VALUES (?)', [newId]);
      logActivity(req.user.id, 'employee.created', `${data.emp_code} ${data.first_name} ${data.last_name}`.trim());
      return newId;
    });
    res.status(201).json({ employee: getEmployee(id), temporary_password: password });
  });

  r.put('/employees/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const existing = getEmployee(id);
    if (!existing) throw notFound('Employee not found');
    const b = req.body || {};
    const data = parseProfile(b, { partial: true });
    if ('emp_code' in b) {
      data.emp_code = str(b.emp_code, { field: 'Employee code', max: 20, required: true }).toUpperCase();
      if (!/^[A-Z0-9-]+$/.test(data.emp_code)) throw bad('Employee code may only contain letters, numbers and dashes');
    }
    if ('status' in b) {
      data.status = oneOf(b.status, ['active', 'inactive'], { field: 'Status' });
      if (existing.role === 'admin' && data.status === 'inactive') throw bad('The administrator account cannot be deactivated');
      if (data.status === 'inactive' && !(data.date_of_exit ?? existing.date_of_exit)) data.date_of_exit = todayInTz(getSettings().timezone);
      if (data.status === 'active' && existing.status === 'inactive' && !('date_of_exit' in b)) data.date_of_exit = null;
    }
    const doj = data.date_of_joining ?? existing.date_of_joining;
    const doe = 'date_of_exit' in data ? data.date_of_exit : existing.date_of_exit;
    const dob = 'dob' in data ? data.dob : existing.dob;
    if (doe && doe < doj) throw bad('Date of exit cannot be before the date of joining');
    if (dob && dob >= doj) throw bad('Date of birth must be before the date of joining');
    if (data.manager_id) {
      // walk up the chain: the new manager must not report (directly or indirectly) to this employee
      let cur = data.manager_id;
      for (let i = 0; cur && i < 1000; i++) {
        if (cur === id) throw bad(data.manager_id === id ? 'An employee cannot be their own reporting manager' : 'This would create a circular reporting line');
        cur = q.get('SELECT manager_id FROM employees WHERE id = ?', [cur])?.manager_id;
      }
    }

    tx(() => {
      if (data.email && q.get('SELECT 1 FROM employees WHERE email = ? AND id != ?', [data.email, id])) throw conflict('Another employee already uses this email');
      if (data.emp_code && q.get('SELECT 1 FROM employees WHERE emp_code = ? AND id != ?', [data.emp_code, id])) throw conflict('This employee code is already in use');
      const keys = Object.keys(data);
      if (keys.length) {
        q.run(`UPDATE employees SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, [...keys.map((k) => data[k]), id]);
      }
      if (data.status === 'inactive') {
        q.run('DELETE FROM sessions WHERE employee_id = ?', [id]);
        // people who reported to a leaving employee now go straight to the administrator
        q.run('UPDATE employees SET manager_id = NULL WHERE manager_id = ?', [id]);
      }
    });
    if (data.status && data.status !== existing.status) logActivity(req.user.id, data.status === 'inactive' ? 'employee.deactivated' : 'employee.reactivated', existing.emp_code);
    else logActivity(req.user.id, 'employee.updated', existing.emp_code);
    res.json(getEmployee(id));
  });

  r.post('/employees/:id/reset-password', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const emp = getEmployee(id);
    if (!emp) throw notFound('Employee not found');
    if (id === req.user.id) throw forbidden('Use "Change password" to change your own password');
    const password = randomPassword();
    tx(() => {
      q.run('UPDATE employees SET password_hash = ?, must_change_password = 1 WHERE id = ?', [hashPassword(password), id]);
      q.run('DELETE FROM sessions WHERE employee_id = ?', [id]);
    });
    logActivity(req.user.id, 'employee.password_reset', emp.emp_code);
    res.json({ temporary_password: password });
  });

  r.get('/employees/:id/salary', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!getEmployee(id)) throw notFound('Employee not found');
    const s = q.get('SELECT * FROM salary_structures WHERE employee_id = ?', [id]);
    res.json(s || { employee_id: id, basic: 0, hra: 0, special_allowance: 0, other_allowance: 0, pf_applicable: 0, professional_tax: 0, tds: 0, other_deduction: 0 });
  });

  r.put('/employees/:id/salary', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const emp = getEmployee(id);
    if (!emp) throw notFound('Employee not found');
    const b = req.body || {};
    const money = (k, label) => num(b[k], { field: label, min: 0, max: 100000000 });
    const s = {
      basic: money('basic', 'Basic'),
      hra: money('hra', 'HRA'),
      special_allowance: money('special_allowance', 'Special allowance'),
      other_allowance: money('other_allowance', 'Other allowance'),
      pf_applicable: bool(b.pf_applicable) ? 1 : 0,
      professional_tax: money('professional_tax', 'Professional tax'),
      tds: money('tds', 'TDS'),
      other_deduction: money('other_deduction', 'Other deduction'),
    };
    q.run(
      `INSERT INTO salary_structures (employee_id, basic, hra, special_allowance, other_allowance, pf_applicable, professional_tax, tds, other_deduction, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
       ON CONFLICT(employee_id) DO UPDATE SET basic=excluded.basic, hra=excluded.hra, special_allowance=excluded.special_allowance,
         other_allowance=excluded.other_allowance, pf_applicable=excluded.pf_applicable, professional_tax=excluded.professional_tax,
         tds=excluded.tds, other_deduction=excluded.other_deduction, updated_at=excluded.updated_at`,
      [id, s.basic, s.hra, s.special_allowance, s.other_allowance, s.pf_applicable, s.professional_tax, s.tds, s.other_deduction],
    );
    logActivity(req.user.id, 'salary.updated', emp.emp_code);
    res.json(q.get('SELECT * FROM salary_structures WHERE employee_id = ?', [id]));
  });

  return r;
}
