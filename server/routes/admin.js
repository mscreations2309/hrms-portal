import { Router } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { q, getDbPath, openDb, closeDb, getSettings, logActivity, REQUIRED_TABLES } from '../db.js';
import { requireAdmin } from '../auth.js';
import { dayStatuses, summarise } from '../hr.js';
import { bad, toCsv, isValidMonth, monthRange, todayInTz } from '../util.js';

const MAX_SCHEMA_VERSION = () => q.get('PRAGMA user_version').user_version;

export function backupTo(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.unlinkSync(file);
  q.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

/** Keep a rolling set of daily backups next to the database. */
export function dailyBackup(dir, keep = 30) {
  const stamp = new Date().toISOString().slice(0, 10);
  const file = path.join(dir, `hrms-${stamp}.db`);
  if (!fs.existsSync(file)) backupTo(file);
  const files = fs.readdirSync(dir).filter((f) => /^hrms-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - keep))) fs.unlinkSync(path.join(dir, f));
  return file;
}

function sendCsv(res, name, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(csv);
}

export default function adminRoutes({ backupDir, cloud = null }) {
  const r = Router();

  // Off-site (GitHub) backup status and manual trigger
  r.get('/admin/cloud-backup', requireAdmin, (_req, res) => {
    if (!cloud) return res.json({ enabled: false });
    const { dirty, saving, ...rest } = cloud.state;
    res.json({ ...rest, pending: dirty || saving });
  });
  r.post('/admin/cloud-backup', requireAdmin, async (req, res) => {
    if (!cloud) throw bad('Cloud backup is not configured on this server');
    try {
      await cloud.save();
    } catch (err) {
      throw bad(`Cloud backup failed: ${err.message}`);
    }
    logActivity(req.user.id, 'backup.cloud_saved');
    const { dirty, saving, ...rest } = cloud.state;
    res.json({ ...rest, pending: dirty || saving });
  });

  r.get('/admin/backup', requireAdmin, (req, res) => {
    const tmp = path.join(os.tmpdir(), `hrms-backup-${process.pid}-${Date.now()}.db`);
    backupTo(tmp);
    logActivity(req.user.id, 'backup.downloaded');
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    res.download(tmp, `hrms-backup-${stamp}.db`, () => fs.rm(tmp, { force: true }, () => {}));
  });

  r.get('/admin/backups', requireAdmin, (_req, res) => {
    if (!backupDir || !fs.existsSync(backupDir)) return res.json([]);
    res.json(fs.readdirSync(backupDir).filter((f) => f.endsWith('.db')).sort().reverse()
      .map((f) => ({ name: f, size: fs.statSync(path.join(backupDir, f)).size })));
  });

  r.post('/admin/restore', requireAdmin, express.raw({ type: 'application/octet-stream', limit: '200mb' }), (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 100 || buf.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') {
      throw bad('This file is not a valid HRMS backup (.db)');
    }
    const dbFile = getDbPath();
    if (!dbFile || dbFile === ':memory:') throw bad('Restore is not available for in-memory databases');
    const tmp = path.join(os.tmpdir(), `hrms-restore-${process.pid}-${Date.now()}.db`);
    fs.writeFileSync(tmp, buf);
    try {
      const check = new DatabaseSync(tmp, { readOnly: true });
      try {
        const integrity = check.prepare('PRAGMA integrity_check').get();
        if (Object.values(integrity)[0] !== 'ok') throw bad('The backup file is corrupted');
        const tables = new Set(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
        const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
        if (missing.length) throw bad('This file is not an HRMS backup (missing tables)');
        const { user_version: v } = check.prepare('PRAGMA user_version').get();
        if (v > MAX_SCHEMA_VERSION()) throw bad('This backup was created by a newer version of the app. Update the app first.');
        if (!check.prepare("SELECT 1 FROM employees WHERE role = 'admin' AND status = 'active'").get()) throw bad('The backup has no active administrator account');
      } finally {
        check.close();
      }
      // safety copy of the current data before replacing it
      if (backupDir) backupTo(path.join(backupDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`));
      logActivity(req.user.id, 'backup.restored');
      closeDb();
      for (const ext of ['-wal', '-shm']) fs.rmSync(dbFile + ext, { force: true });
      fs.copyFileSync(tmp, dbFile);
      openDb(dbFile);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
    res.clearCookie('hrms_sid', { path: '/' });
    res.json({ ok: true });
  });

  // ----- CSV reports -----
  r.get('/admin/reports/employees.csv', requireAdmin, (_req, res) => {
    const rows = q.all(
      `SELECT e.*, d.name AS department, s.basic, s.hra, s.special_allowance, s.other_allowance,
              TRIM(COALESCE(m.first_name || ' ' || m.last_name, '')) AS manager
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN employees m ON m.id = e.manager_id LEFT JOIN salary_structures s ON s.employee_id = e.id ORDER BY e.emp_code`,
    ).map((e) => ({ ...e, name: `${e.first_name} ${e.last_name}`.trim(), monthly_gross: (e.basic || 0) + (e.hra || 0) + (e.special_allowance || 0) + (e.other_allowance || 0) }));
    sendCsv(res, 'employees.csv', toCsv([
      { key: 'emp_code', label: 'Employee Code' }, { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
      { key: 'department', label: 'Department' }, { key: 'designation', label: 'Designation' }, { key: 'manager', label: 'Reporting Manager' }, { key: 'employment_type', label: 'Employment Type' },
      { key: 'status', label: 'Status' }, { key: 'date_of_joining', label: 'Date of Joining' }, { key: 'date_of_exit', label: 'Date of Exit' },
      { key: 'dob', label: 'Date of Birth' }, { key: 'gender', label: 'Gender' }, { key: 'pan', label: 'PAN' }, { key: 'uan', label: 'UAN' },
      { key: 'bank_name', label: 'Bank' }, { key: 'bank_account', label: 'Account No' }, { key: 'bank_ifsc', label: 'IFSC' },
      { key: 'monthly_gross', label: 'Monthly Gross' },
    ], rows));
  });

  r.get('/admin/reports/attendance.csv', requireAdmin, (req, res) => {
    const s = getSettings();
    const month = req.query.month || todayInTz(s.timezone).slice(0, 7);
    if (!isValidMonth(month)) throw bad('Month must be in YYYY-MM format');
    const { start, end } = monthRange(month);
    const emps = q.all(
      `SELECT id, emp_code, first_name, last_name, date_of_joining, date_of_exit FROM employees
       WHERE date_of_joining <= ? AND (date_of_exit IS NULL OR date_of_exit >= ?) ORDER BY emp_code`, [end, start],
    );
    const st = dayStatuses(emps, start, end, s);
    const dates = Object.keys(st.get(emps[0]?.id) || {});
    const rows = emps.map((e) => {
      const row = st.get(e.id);
      const sum = summarise(row, s);
      const o = { emp_code: e.emp_code, name: `${e.first_name} ${e.last_name}`.trim(), ...sum };
      for (const d of dates) o[d] = row[d].code;
      return o;
    });
    sendCsv(res, `attendance-${month}.csv`, toCsv([
      { key: 'emp_code', label: 'Employee Code' }, { key: 'name', label: 'Name' },
      ...dates.map((d) => ({ key: d, label: d.slice(8) })),
      { key: 'present', label: 'Present' }, { key: 'half_day', label: 'Half Days' }, { key: 'leave', label: 'Paid Leave' },
      { key: 'unpaid_leave', label: 'Unpaid Leave' }, { key: 'absent', label: 'Absent' }, { key: 'missing', label: 'Not Marked' },
      { key: 'holiday', label: 'Holidays' }, { key: 'weekly_off', label: 'Weekly Off' }, { key: 'wfh', label: 'WFH Days' }, { key: 'lop', label: 'LOP Days' },
    ], rows));
  });

  r.get('/admin/reports/leaves.csv', requireAdmin, (req, res) => {
    const year = Number(req.query.year) || Number(todayInTz(getSettings().timezone).slice(0, 4));
    const rows = q.all(
      `SELECT lr.*, lt.name AS leave_type, e.emp_code, e.first_name || ' ' || e.last_name AS name,
              TRIM(COALESCE(rv.first_name || ' ' || rv.last_name, '')) AS reviewer FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id LEFT JOIN employees rv ON rv.id = lr.reviewed_by
       WHERE substr(lr.start_date, 1, 4) = ? ORDER BY lr.start_date`, [String(year)],
    ).map((r2) => ({ ...r2, half_day: r2.half_day ? 'Yes' : 'No' }));
    sendCsv(res, `leaves-${year}.csv`, toCsv([
      { key: 'emp_code', label: 'Employee Code' }, { key: 'name', label: 'Name' }, { key: 'leave_type', label: 'Leave Type' },
      { key: 'start_date', label: 'From' }, { key: 'end_date', label: 'To' }, { key: 'half_day', label: 'Half Day' }, { key: 'days', label: 'Days' },
      { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'reviewer', label: 'Reviewed By' }, { key: 'review_note', label: 'Review Note' }, { key: 'created_at', label: 'Applied On' },
    ], rows));
  });

  r.get('/admin/reports/payroll.csv', requireAdmin, (req, res) => {
    const month = req.query.month;
    if (!isValidMonth(month)) throw bad('Month must be in YYYY-MM format');
    const rows = q.all(
      `SELECT p.*, e.emp_code, e.first_name || ' ' || e.last_name AS name, e.bank_name, e.bank_account, e.bank_ifsc, e.pan
       FROM payslips p JOIN employees e ON e.id = p.employee_id WHERE p.month = ? ORDER BY e.emp_code`, [month],
    );
    sendCsv(res, `payroll-${month}.csv`, toCsv([
      { key: 'emp_code', label: 'Employee Code' }, { key: 'name', label: 'Name' }, { key: 'status', label: 'Status' },
      { key: 'days_in_month', label: 'Days in Month' }, { key: 'paid_days', label: 'Paid Days' }, { key: 'lop_days', label: 'LOP Days' },
      { key: 'basic', label: 'Basic' }, { key: 'hra', label: 'HRA' }, { key: 'special_allowance', label: 'Special Allowance' },
      { key: 'other_allowance', label: 'Other Allowance' }, { key: 'bonus', label: 'Bonus' }, { key: 'gross', label: 'Gross' },
      { key: 'pf', label: 'PF' }, { key: 'professional_tax', label: 'Professional Tax' }, { key: 'tds', label: 'TDS' },
      { key: 'other_deduction', label: 'Other Deduction' }, { key: 'total_deductions', label: 'Total Deductions' },
      { key: 'reimbursement', label: 'Reimbursement' }, { key: 'net_pay', label: 'Net Pay' },
      { key: 'bank_name', label: 'Bank' }, { key: 'bank_account', label: 'Account No' }, { key: 'bank_ifsc', label: 'IFSC' }, { key: 'pan', label: 'PAN' },
    ], rows));
  });

  return r;
}
