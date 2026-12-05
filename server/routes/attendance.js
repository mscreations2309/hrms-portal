import { Router } from 'express';
import { q, getSettings, logActivity } from '../db.js';
import { requireAuth, requireAdmin, requireManager, directReportIds } from '../auth.js';
import { dayStatuses, summarise } from '../hr.js';
import {
  bad, conflict, notFound, str, date, oneOf, idParam, isValidMonth, isValidTime, monthRange, eachDate, nowInTz, minutesBetween, todayInTz,
} from '../util.js';

function monthParam(v, tz) {
  const m = v || todayInTz(tz).slice(0, 7);
  if (!isValidMonth(m)) throw bad('Month must be in YYYY-MM format');
  return m;
}

const withHours = (a) => (a ? { ...a, minutes: a.check_in && a.check_out ? minutesBetween(a.check_in, a.check_out) : null } : null);

export default function attendanceRoutes() {
  const r = Router();

  r.get('/attendance/today', requireAuth, (req, res) => {
    const s = getSettings();
    const { date: today, time } = nowInTz(s.timezone);
    const rec = q.get('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [req.user.id, today]);
    const leave = q.get(
      `SELECT lr.id, lr.half_day, lt.name FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.employee_id = ? AND lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?`,
      [req.user.id, today, today],
    );
    const holiday = q.get('SELECT name FROM holidays WHERE date = ?', [today]);
    res.json({ date: today, time, record: withHours(rec), leave: leave || null, holiday: holiday?.name || null, office_start_time: s.office_start_time });
  });

  r.post('/attendance/check-in', requireAuth, (req, res) => {
    const s = getSettings();
    const { date: today, time } = nowInTz(s.timezone);
    const mode = oneOf(req.body?.work_mode, ['office', 'wfh'], { field: 'Work mode', def: 'office' });
    const note = str(req.body?.note, { field: 'Note', max: 300 });
    const existing = q.get('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [req.user.id, today]);
    if (existing?.check_in) throw conflict(`You already checked in today at ${existing.check_in}`);
    if (existing) {
      q.run("UPDATE attendance SET check_in = ?, work_mode = ?, status = 'present', note = ? WHERE id = ?", [time, mode, note, existing.id]);
    } else {
      q.run('INSERT INTO attendance (employee_id, date, check_in, work_mode, note) VALUES (?,?,?,?,?)', [req.user.id, today, time, mode, note]);
    }
    res.json(withHours(q.get('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [req.user.id, today])));
  });

  r.post('/attendance/check-out', requireAuth, (req, res) => {
    const s = getSettings();
    const { date: today, time } = nowInTz(s.timezone);
    const rec = q.get('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [req.user.id, today]);
    if (!rec?.check_in) throw bad('You have not checked in today');
    if (rec.check_out) throw conflict(`You already checked out today at ${rec.check_out}`);
    const note = req.body?.note !== undefined ? str(req.body.note, { field: 'Note', max: 300 }) : rec.note;
    // guard against clock oddities: check-out can never be before check-in
    const out = time < rec.check_in ? rec.check_in : time;
    q.run('UPDATE attendance SET check_out = ?, note = ? WHERE id = ?', [out, note, rec.id]);
    res.json(withHours(q.get('SELECT * FROM attendance WHERE id = ?', [rec.id])));
  });

  // Personal monthly calendar
  r.get('/attendance/my', requireAuth, (req, res) => {
    const s = getSettings();
    const month = monthParam(req.query.month, s.timezone);
    const { start, end } = monthRange(month);
    const emp = q.get('SELECT id, date_of_joining, date_of_exit FROM employees WHERE id = ?', [req.user.id]);
    const row = dayStatuses([emp], start, end, s).get(emp.id);
    const days = Object.entries(row).map(([d, v]) => ({ date: d, code: v.code, holiday: v.holiday, leave: v.leave, attendance: withHours(v.attendance) }));
    res.json({ month, days, summary: summarise(row, s) });
  });

  // ----- admin -----
  // `ids` limits the result to these employees (used for a manager's team); null means everyone.
  const idFilter = (ids, col) => (ids ? ` AND ${col} IN (${ids.map(() => '?').join(',') || 'NULL'})` : '');

  const dayView = (req, ids) => {
    const s = getSettings();
    const d = date(req.query.date, { field: 'Date' }) || todayInTz(s.timezone);
    const emps = q.all(
      `SELECT e.id, e.emp_code, e.first_name, e.last_name, e.designation, e.date_of_joining, e.date_of_exit
       FROM employees e WHERE e.date_of_joining <= ? AND (e.date_of_exit IS NULL OR e.date_of_exit >= ?) AND (e.status = 'active' OR e.date_of_exit IS NOT NULL)${idFilter(ids, 'e.id')}
       ORDER BY e.first_name, e.last_name`,
      [d, d, ...(ids || [])],
    );
    const statuses = dayStatuses(emps, d, d, s);
    return {
      date: d,
      rows: emps.map((e) => {
        const v = statuses.get(e.id)[d];
        return { employee: e, code: v.code, holiday: v.holiday, leave: v.leave, attendance: withHours(v.attendance) };
      }),
    };
  };

  const registerView = (req, ids) => {
    const s = getSettings();
    const month = monthParam(req.query.month, s.timezone);
    const { start, end } = monthRange(month);
    const emps = q.all(
      `SELECT id, emp_code, first_name, last_name, date_of_joining, date_of_exit FROM employees
       WHERE date_of_joining <= ? AND (date_of_exit IS NULL OR date_of_exit >= ?) AND (status = 'active' OR date_of_exit IS NOT NULL)${idFilter(ids, 'id')}
       ORDER BY first_name, last_name`,
      [end, start, ...(ids || [])],
    );
    const statuses = dayStatuses(emps, start, end, s);
    return {
      month,
      dates: eachDate(start, end),
      rows: emps.map((e) => {
        const row = statuses.get(e.id);
        return {
          employee: e,
          days: Object.fromEntries(Object.entries(row).map(([d, v]) => [d, { code: v.code, wfh: v.attendance?.work_mode === 'wfh' }])),
          summary: summarise(row, s),
        };
      }),
    };
  };

  r.get('/admin/attendance/day', requireAdmin, (req, res) => res.json(dayView(req, null)));
  r.get('/admin/attendance/register', requireAdmin, (req, res) => res.json(registerView(req, null)));
  // Reporting managers get a read-only view of their direct reports
  r.get('/team/attendance/day', requireManager, (req, res) => res.json(dayView(req, directReportIds(req.user.id))));
  r.get('/team/attendance/register', requireManager, (req, res) => res.json(registerView(req, directReportIds(req.user.id))));

  // Create or correct an attendance record
  r.put('/admin/attendance', requireAdmin, (req, res) => {
    const b = req.body || {};
    const employeeId = idParam(b.employee_id);
    const emp = q.get('SELECT id, emp_code, date_of_joining, date_of_exit FROM employees WHERE id = ?', [employeeId]);
    if (!emp) throw notFound('Employee not found');
    const d = date(b.date, { field: 'Date', required: true });
    const s = getSettings();
    if (d > todayInTz(s.timezone)) throw bad('Attendance cannot be recorded for a future date');
    if (d < emp.date_of_joining || (emp.date_of_exit && d > emp.date_of_exit)) throw bad('The employee was not employed on this date');
    const status = oneOf(b.status, ['present', 'half_day', 'absent'], { field: 'Status', def: 'present' });
    const mode = oneOf(b.work_mode, ['office', 'wfh'], { field: 'Work mode', def: 'office' });
    const checkIn = b.check_in || null;
    const checkOut = b.check_out || null;
    if (checkIn && !isValidTime(checkIn)) throw bad('Check-in time must be HH:MM');
    if (checkOut && !isValidTime(checkOut)) throw bad('Check-out time must be HH:MM');
    if (checkOut && !checkIn) throw bad('Check-out requires a check-in time');
    if (checkIn && checkOut && checkOut < checkIn) throw bad('Check-out cannot be before check-in');
    const note = str(b.note, { field: 'Note', max: 300 });
    q.run(
      `INSERT INTO attendance (employee_id, date, check_in, check_out, status, work_mode, note, edited_by_admin) VALUES (?,?,?,?,?,?,?,1)
       ON CONFLICT(employee_id, date) DO UPDATE SET check_in=excluded.check_in, check_out=excluded.check_out, status=excluded.status,
         work_mode=excluded.work_mode, note=excluded.note, edited_by_admin=1`,
      [employeeId, d, status === 'absent' ? null : checkIn, status === 'absent' ? null : checkOut, status, mode, note],
    );
    logActivity(req.user.id, 'attendance.edited', `${emp.emp_code} ${d} ${status}`);
    res.json(withHours(q.get('SELECT * FROM attendance WHERE employee_id = ? AND date = ?', [employeeId, d])));
  });

  r.delete('/admin/attendance/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const rec = q.get('SELECT a.*, e.emp_code FROM attendance a JOIN employees e ON e.id = a.employee_id WHERE a.id = ?', [id]);
    if (!rec) throw notFound('Attendance record not found');
    q.run('DELETE FROM attendance WHERE id = ?', [id]);
    logActivity(req.user.id, 'attendance.deleted', `${rec.emp_code} ${rec.date}`);
    res.json({ ok: true });
  });

  return r;
}
