import { Router } from 'express';
import { q, tx, getSettings, logActivity } from '../db.js';
import { requireAuth, requireAdmin, requireManager, isManagerOf } from '../auth.js';
import { leaveBalances, validateLeaveRequest, countLeaveDays } from '../hr.js';
import {
  bad, conflict, notFound, forbidden, str, num, date, bool, oneOf, idParam, todayInTz, isValidMonth, monthRange,
} from '../util.js';

const LEAVE_SELECT = `SELECT lr.*, lt.name AS leave_type, lt.code AS leave_code, lt.color, lt.is_paid,
  e.first_name, e.last_name, e.emp_code, e.manager_id, rv.first_name AS reviewer_first_name, rv.last_name AS reviewer_last_name
  FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id
  LEFT JOIN employees rv ON rv.id = lr.reviewed_by`;

const COLORS = ['blue', 'rose', 'emerald', 'amber', 'violet', 'cyan', 'slate', 'orange'];

function yearParam(v, tz) {
  const y = v ? Number(v) : Number(todayInTz(tz).slice(0, 4));
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw bad('Invalid year');
  return y;
}

function loadEmployee(id) {
  const e = q.get('SELECT id, emp_code, role, status, date_of_joining, date_of_exit FROM employees WHERE id = ?', [id]);
  if (!e) throw notFound('Employee not found');
  return e;
}

function parseRequest(b) {
  const leaveTypeId = num(b.leave_type_id, { field: 'Leave type', required: true, int: true, min: 1 });
  const start = date(b.start_date, { field: 'Start date', required: true });
  const end = date(b.end_date, { field: 'End date' }) || start;
  const halfDay = bool(b.half_day);
  const reason = str(b.reason, { field: 'Reason', max: 1000 });
  return { leaveTypeId, start, end, halfDay, reason };
}

function insertLeave(employee, p, status, allowPast = false, reviewerId = null) {
  return tx(() => {
    const { days } = validateLeaveRequest({ employee, leaveTypeId: p.leaveTypeId, start: p.start, end: p.end, halfDay: p.halfDay, allowPast });
    const info = q.run(
      `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, half_day, days, reason, status, reviewed_at, reviewed_by)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [employee.id, p.leaveTypeId, p.start, p.end, p.halfDay ? 1 : 0, days, p.reason, status, status === 'approved' ? new Date().toISOString() : null, status === 'approved' ? reviewerId : null],
    );
    return Number(info.lastInsertRowid);
  });
}

export default function leaveRoutes() {
  const r = Router();

  r.get('/leave-types', requireAuth, (_req, res) => {
    res.json(q.all('SELECT * FROM leave_types ORDER BY active DESC, id'));
  });

  r.get('/leaves/balances', requireAuth, (req, res) => {
    const s = getSettings();
    const year = yearParam(req.query.year, s.timezone);
    let empId = req.user.id;
    if (req.query.employee_id && Number(req.query.employee_id) !== req.user.id) {
      const other = idParam(req.query.employee_id);
      if (req.user.role !== 'admin' && !isManagerOf(req.user.id, other)) throw forbidden();
      empId = loadEmployee(other).id;
    }
    res.json({ year, balances: leaveBalances(empId, year) });
  });

  // Preview how many days a request would consume
  r.get('/leaves/calc', requireAuth, (req, res) => {
    const start = date(req.query.start_date, { field: 'Start date', required: true });
    const end = date(req.query.end_date, { field: 'End date' }) || start;
    if (end < start) throw bad('End date cannot be before start date');
    if (end > start && Number(end.slice(0, 4)) - Number(start.slice(0, 4)) > 1) throw bad('Date range too long');
    res.json({ days: countLeaveDays(start, end, bool(req.query.half_day) && start === end) });
  });

  r.get('/leaves/my', requireAuth, (req, res) => {
    res.json(q.all(`${LEAVE_SELECT} WHERE lr.employee_id = ? ORDER BY lr.start_date DESC, lr.id DESC LIMIT 500`, [req.user.id]));
  });

  r.post('/leaves', requireAuth, (req, res) => {
    const p = parseRequest(req.body || {});
    const emp = loadEmployee(req.user.id);
    // The administrator has nobody to approve their leave, so it is recorded as approved.
    const status = emp.role === 'admin' ? 'approved' : 'pending';
    const id = insertLeave(emp, p, status, false, status === 'approved' ? req.user.id : null);
    logActivity(req.user.id, 'leave.applied', `#${id} ${p.start}..${p.end}`);
    res.status(201).json(q.get(`${LEAVE_SELECT} WHERE lr.id = ?`, [id]));
  });

  r.post('/leaves/:id/cancel', requireAuth, (req, res) => {
    const id = idParam(req.params.id);
    const lr = q.get('SELECT * FROM leave_requests WHERE id = ?', [id]);
    if (!lr || (lr.employee_id !== req.user.id && req.user.role !== 'admin')) throw notFound('Leave request not found');
    if (!['pending', 'approved'].includes(lr.status)) throw bad(`This request is already ${lr.status}`);
    const today = todayInTz(getSettings().timezone);
    if (lr.status === 'approved' && req.user.role !== 'admin' && lr.start_date <= today) {
      throw bad('Approved leave that has already started cannot be cancelled. Please contact the administrator.');
    }
    q.run("UPDATE leave_requests SET status = 'cancelled', reviewed_at = COALESCE(reviewed_at, ?) WHERE id = ?", [new Date().toISOString(), id]);
    logActivity(req.user.id, 'leave.cancelled', `#${id}`);
    res.json(q.get(`${LEAVE_SELECT} WHERE lr.id = ?`, [id]));
  });

  // Team leave calendar — who is away (no reasons exposed)
  r.get('/leaves/calendar', requireAuth, (req, res) => {
    const s = getSettings();
    const month = req.query.month || todayInTz(s.timezone).slice(0, 7);
    if (!isValidMonth(month)) throw bad('Month must be in YYYY-MM format');
    const { start, end } = monthRange(month);
    const rows = q.all(
      `SELECT lr.id, lr.employee_id, lr.start_date, lr.end_date, lr.half_day, lr.days, lt.name AS leave_type, lt.color,
              e.first_name, e.last_name
       FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id
       WHERE lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ? AND e.status = 'active'
       ORDER BY lr.start_date`,
      [end, start],
    );
    res.json({ month, leaves: rows });
  });

  // ----- admin -----
  r.get('/admin/leaves', requireAdmin, (req, res) => {
    const status = req.query.status || 'pending';
    const params = [];
    let where = '1=1';
    if (status !== 'all') {
      where += ' AND lr.status = ?';
      params.push(oneOf(status, ['pending', 'approved', 'rejected', 'cancelled'], { field: 'status' }));
    }
    if (req.query.employee_id) {
      where += ' AND lr.employee_id = ?';
      params.push(idParam(req.query.employee_id));
    }
    if (req.query.year) {
      where += ' AND substr(lr.start_date, 1, 4) = ?';
      params.push(String(yearParam(req.query.year)));
    }
    const order = status === 'pending' ? 'lr.start_date ASC' : 'lr.start_date DESC, lr.id DESC';
    res.json(q.all(`${LEAVE_SELECT} WHERE ${where} ORDER BY ${order} LIMIT 1000`, params));
  });

  // Admin records leave on behalf of an employee (auto-approved)
  r.post('/admin/leaves', requireAdmin, (req, res) => {
    const b = req.body || {};
    const emp = loadEmployee(idParam(b.employee_id));
    const p = parseRequest(b);
    const id = insertLeave(emp, p, 'approved', true, req.user.id);
    if (b.review_note) q.run('UPDATE leave_requests SET review_note = ? WHERE id = ?', [str(b.review_note, { field: 'Note', max: 500 }), id]);
    logActivity(req.user.id, 'leave.recorded', `#${id} ${emp.emp_code} ${p.start}..${p.end}`);
    res.status(201).json(q.get(`${LEAVE_SELECT} WHERE lr.id = ?`, [id]));
  });

  const review = (action, team) => (req, res) => {
    const id = idParam(req.params.id);
    const note = str(req.body?.review_note, { field: 'Note', max: 500 });
    tx(() => {
      const lr = q.get('SELECT * FROM leave_requests WHERE id = ?', [id]);
      // a manager may only review requests from their own direct reports
      if (!lr || (team && !isManagerOf(req.user.id, lr.employee_id))) throw notFound('Leave request not found');
      if (lr.employee_id === req.user.id) throw forbidden('You cannot review your own leave request');
      if (lr.status !== 'pending') throw conflict(`This request has already been ${lr.status}`);
      q.run('UPDATE leave_requests SET status = ?, review_note = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?', [
        action === 'approve' ? 'approved' : 'rejected', note, new Date().toISOString(), req.user.id, id,
      ]);
    });
    logActivity(req.user.id, `leave.${action === 'approve' ? 'approved' : 'rejected'}`, `#${id}${team ? ' (as manager)' : ''}`);
    res.json(q.get(`${LEAVE_SELECT} WHERE lr.id = ?`, [id]));
  };
  for (const action of ['approve', 'reject']) {
    r.post(`/admin/leaves/:id/${action}`, requireAdmin, review(action, false));
    r.post(`/team/leaves/:id/${action}`, requireManager, review(action, true));
  }

  // ----- reporting manager -----
  r.get('/team/leaves', requireManager, (req, res) => {
    const status = req.query.status || 'pending';
    const params = [req.user.id];
    let where = "e.manager_id = ? AND e.status = 'active'";
    if (status !== 'all') {
      where += ' AND lr.status = ?';
      params.push(oneOf(status, ['pending', 'approved', 'rejected', 'cancelled'], { field: 'status' }));
    }
    const order = status === 'pending' ? 'lr.start_date ASC' : 'lr.start_date DESC, lr.id DESC';
    res.json(q.all(`${LEAVE_SELECT} WHERE ${where} ORDER BY ${order} LIMIT 1000`, params));
  });

  // Leave types
  const parseType = (b) => ({
    name: str(b.name, { field: 'Name', required: true, max: 60 }),
    code: str(b.code, { field: 'Code', required: true, max: 10 }).toUpperCase(),
    annual_quota: num(b.annual_quota, { field: 'Annual quota', min: 0, max: 365 }),
    is_paid: bool(b.is_paid) ? 1 : 0,
    active: b.active === undefined ? 1 : bool(b.active) ? 1 : 0,
    color: COLORS.includes(b.color) ? b.color : 'blue',
  });

  r.post('/admin/leave-types', requireAdmin, (req, res) => {
    const t = parseType(req.body || {});
    if (q.get('SELECT 1 FROM leave_types WHERE name = ? OR code = ?', [t.name, t.code])) throw conflict('A leave type with this name or code already exists');
    const info = q.run('INSERT INTO leave_types (name, code, annual_quota, is_paid, active, color) VALUES (?,?,?,?,?,?)', [t.name, t.code, t.annual_quota, t.is_paid, t.active, t.color]);
    logActivity(req.user.id, 'leave_type.created', t.name);
    res.status(201).json(q.get('SELECT * FROM leave_types WHERE id = ?', [info.lastInsertRowid]));
  });

  r.put('/admin/leave-types/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM leave_types WHERE id = ?', [id])) throw notFound('Leave type not found');
    const t = parseType(req.body || {});
    if (q.get('SELECT 1 FROM leave_types WHERE (name = ? OR code = ?) AND id != ?', [t.name, t.code, id])) throw conflict('A leave type with this name or code already exists');
    q.run('UPDATE leave_types SET name=?, code=?, annual_quota=?, is_paid=?, active=?, color=? WHERE id=?', [t.name, t.code, t.annual_quota, t.is_paid, t.active, t.color, id]);
    logActivity(req.user.id, 'leave_type.updated', t.name);
    res.json(q.get('SELECT * FROM leave_types WHERE id = ?', [id]));
  });

  r.delete('/admin/leave-types/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const t = q.get('SELECT * FROM leave_types WHERE id = ?', [id]);
    if (!t) throw notFound('Leave type not found');
    if (q.get('SELECT 1 FROM leave_requests WHERE leave_type_id = ?', [id])) {
      throw conflict('This leave type has been used and cannot be deleted. Mark it inactive instead.');
    }
    q.run('DELETE FROM leave_types WHERE id = ?', [id]);
    logActivity(req.user.id, 'leave_type.deleted', t.name);
    res.json({ ok: true });
  });

  // Balance adjustments (carry-forward, joining proration, comp-off, corrections)
  r.get('/admin/leave-adjustments', requireAdmin, (req, res) => {
    const empId = idParam(req.query.employee_id);
    const year = yearParam(req.query.year, getSettings().timezone);
    res.json(q.all(
      `SELECT la.*, lt.name AS leave_type FROM leave_adjustments la JOIN leave_types lt ON lt.id = la.leave_type_id
       WHERE la.employee_id = ? AND la.year = ? ORDER BY la.id DESC`,
      [empId, year],
    ));
  });

  r.post('/admin/leave-adjustments', requireAdmin, (req, res) => {
    const b = req.body || {};
    const emp = loadEmployee(idParam(b.employee_id));
    const typeId = num(b.leave_type_id, { field: 'Leave type', required: true, int: true, min: 1 });
    const type = q.get('SELECT * FROM leave_types WHERE id = ?', [typeId]);
    if (!type) throw bad('Invalid leave type');
    if (!type.is_paid) throw bad('Balances are not tracked for unpaid leave types');
    const year = yearParam(b.year);
    const days = num(b.days, { field: 'Days', required: true, min: -365, max: 365 });
    if (days === 0) throw bad('Days cannot be zero');
    if (Math.round(days * 2) !== days * 2) throw bad('Days must be in steps of 0.5');
    const reason = str(b.reason, { field: 'Reason', required: true, max: 300 });
    const info = q.run('INSERT INTO leave_adjustments (employee_id, leave_type_id, year, days, reason) VALUES (?,?,?,?,?)', [emp.id, typeId, year, days, reason]);
    logActivity(req.user.id, 'leave.adjusted', `${emp.emp_code} ${type.code} ${days > 0 ? '+' : ''}${days} (${year})`);
    res.status(201).json(q.get('SELECT * FROM leave_adjustments WHERE id = ?', [info.lastInsertRowid]));
  });

  r.delete('/admin/leave-adjustments/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM leave_adjustments WHERE id = ?', [id])) throw notFound('Adjustment not found');
    q.run('DELETE FROM leave_adjustments WHERE id = ?', [id]);
    logActivity(req.user.id, 'leave.adjustment_deleted', `#${id}`);
    res.json({ ok: true });
  });

  return r;
}
