import { Router } from 'express';
import { q, getSettings, logActivity, DEFAULT_SETTINGS } from '../db.js';
import { requireAuth, requireAdmin, requireManager, directReportIds } from '../auth.js';
import { leaveBalances, dayStatuses } from '../hr.js';
import {
  bad, conflict, notFound, str, date, bool, idParam, todayInTz, addDays, isValidTime, parseWorkingDays, email,
} from '../util.js';

export default function miscRoutes() {
  const r = Router();

  // ----- departments -----
  r.get('/departments', requireAuth, (_req, res) => {
    res.json(q.all(`SELECT d.*, (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id AND e.status = 'active') AS employee_count
                    FROM departments d ORDER BY d.name`));
  });
  r.post('/admin/departments', requireAdmin, (req, res) => {
    const name = str(req.body?.name, { field: 'Name', required: true, max: 80 });
    if (q.get('SELECT 1 FROM departments WHERE name = ?', [name])) throw conflict('A department with this name already exists');
    const info = q.run('INSERT INTO departments (name) VALUES (?)', [name]);
    logActivity(req.user.id, 'department.created', name);
    res.status(201).json(q.get('SELECT * FROM departments WHERE id = ?', [info.lastInsertRowid]));
  });
  r.put('/admin/departments/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM departments WHERE id = ?', [id])) throw notFound('Department not found');
    const name = str(req.body?.name, { field: 'Name', required: true, max: 80 });
    if (q.get('SELECT 1 FROM departments WHERE name = ? AND id != ?', [name, id])) throw conflict('A department with this name already exists');
    q.run('UPDATE departments SET name = ? WHERE id = ?', [name, id]);
    res.json(q.get('SELECT * FROM departments WHERE id = ?', [id]));
  });
  r.delete('/admin/departments/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const d = q.get('SELECT * FROM departments WHERE id = ?', [id]);
    if (!d) throw notFound('Department not found');
    if (q.get('SELECT 1 FROM employees WHERE department_id = ?', [id])) throw conflict('This department still has employees. Move them to another department first.');
    q.run('DELETE FROM departments WHERE id = ?', [id]);
    logActivity(req.user.id, 'department.deleted', d.name);
    res.json({ ok: true });
  });

  // ----- holidays -----
  r.get('/holidays', requireAuth, (req, res) => {
    const year = Number(req.query.year) || Number(todayInTz(getSettings().timezone).slice(0, 4));
    res.json(q.all("SELECT * FROM holidays WHERE substr(date, 1, 4) = ? ORDER BY date", [String(year)]));
  });
  const parseHoliday = (b) => ({
    date: date(b.date, { field: 'Date', required: true }),
    name: str(b.name, { field: 'Name', required: true, max: 100 }),
    optional: bool(b.optional) ? 1 : 0,
  });
  r.post('/admin/holidays', requireAdmin, (req, res) => {
    const h = parseHoliday(req.body || {});
    if (q.get('SELECT 1 FROM holidays WHERE date = ?', [h.date])) throw conflict('A holiday already exists on this date');
    const info = q.run('INSERT INTO holidays (date, name, optional) VALUES (?,?,?)', [h.date, h.name, h.optional]);
    logActivity(req.user.id, 'holiday.created', `${h.date} ${h.name}`);
    res.status(201).json(q.get('SELECT * FROM holidays WHERE id = ?', [info.lastInsertRowid]));
  });
  r.put('/admin/holidays/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM holidays WHERE id = ?', [id])) throw notFound('Holiday not found');
    const h = parseHoliday(req.body || {});
    if (q.get('SELECT 1 FROM holidays WHERE date = ? AND id != ?', [h.date, id])) throw conflict('A holiday already exists on this date');
    q.run('UPDATE holidays SET date = ?, name = ?, optional = ? WHERE id = ?', [h.date, h.name, h.optional, id]);
    res.json(q.get('SELECT * FROM holidays WHERE id = ?', [id]));
  });
  r.delete('/admin/holidays/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const h = q.get('SELECT * FROM holidays WHERE id = ?', [id]);
    if (!h) throw notFound('Holiday not found');
    q.run('DELETE FROM holidays WHERE id = ?', [id]);
    logActivity(req.user.id, 'holiday.deleted', `${h.date} ${h.name}`);
    res.json({ ok: true });
  });

  // ----- announcements -----
  const ANN_SELECT = `SELECT a.*, e.first_name || ' ' || e.last_name AS author FROM announcements a LEFT JOIN employees e ON e.id = a.created_by`;
  r.get('/announcements', requireAuth, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    res.json(q.all(`${ANN_SELECT} ORDER BY a.pinned DESC, a.created_at DESC LIMIT ?`, [limit]));
  });
  const parseAnn = (b) => ({
    title: str(b.title, { field: 'Title', required: true, max: 150 }),
    body: str(b.body, { field: 'Message', max: 5000 }),
    pinned: bool(b.pinned) ? 1 : 0,
  });
  r.post('/admin/announcements', requireAdmin, (req, res) => {
    const a = parseAnn(req.body || {});
    const info = q.run('INSERT INTO announcements (title, body, pinned, created_by) VALUES (?,?,?,?)', [a.title, a.body, a.pinned, req.user.id]);
    logActivity(req.user.id, 'announcement.created', a.title);
    res.status(201).json(q.get(`${ANN_SELECT} WHERE a.id = ?`, [info.lastInsertRowid]));
  });
  r.put('/admin/announcements/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM announcements WHERE id = ?', [id])) throw notFound('Announcement not found');
    const a = parseAnn(req.body || {});
    q.run('UPDATE announcements SET title = ?, body = ?, pinned = ? WHERE id = ?', [a.title, a.body, a.pinned, id]);
    res.json(q.get(`${ANN_SELECT} WHERE a.id = ?`, [id]));
  });
  r.delete('/admin/announcements/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    if (!q.get('SELECT 1 FROM announcements WHERE id = ?', [id])) throw notFound('Announcement not found');
    q.run('DELETE FROM announcements WHERE id = ?', [id]);
    res.json({ ok: true });
  });

  // ----- settings -----
  r.get('/admin/settings', requireAdmin, (_req, res) => res.json(getSettings()));
  r.put('/admin/settings', requireAdmin, (req, res) => {
    const b = req.body || {};
    const updates = {};
    if ('company_name' in b) updates.company_name = str(b.company_name, { field: 'Company name', required: true, max: 120 });
    if ('company_address' in b) updates.company_address = str(b.company_address, { field: 'Company address', max: 500 });
    if ('company_email' in b) updates.company_email = b.company_email ? email(b.company_email, { field: 'Company email' }) : '';
    if ('company_phone' in b) updates.company_phone = str(b.company_phone, { field: 'Company phone', max: 30 });
    if ('timezone' in b) {
      const tz = str(b.timezone, { field: 'Timezone', required: true, max: 60 });
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
      } catch {
        throw bad('Invalid timezone');
      }
      updates.timezone = tz;
    }
    if ('currency' in b) {
      const c = str(b.currency, { field: 'Currency', required: true, max: 3 }).toUpperCase();
      if (!/^[A-Z]{3}$/.test(c)) throw bad('Currency must be a 3-letter code such as INR');
      updates.currency = c;
    }
    if ('working_days' in b) {
      const set = parseWorkingDays(Array.isArray(b.working_days) ? b.working_days.join(',') : b.working_days);
      if (!set.size) throw bad('Select at least one working day');
      updates.working_days = [...set].sort().join(',');
    }
    if ('office_start_time' in b) {
      if (!isValidTime(b.office_start_time)) throw bad('Office start time must be HH:MM');
      updates.office_start_time = b.office_start_time;
    }
    if ('lop_on_missing_attendance' in b) updates.lop_on_missing_attendance = bool(b.lop_on_missing_attendance) ? 'true' : 'false';
    if ('expense_categories' in b) {
      const cats = String(b.expense_categories || '').split(',').map((c) => c.trim()).filter(Boolean);
      if (!cats.length) throw bad('Provide at least one expense category');
      if (cats.some((c) => c.length > 40)) throw bad('Expense category names must be at most 40 characters');
      updates.expense_categories = [...new Set(cats)].join(',');
    }
    for (const [k, v] of Object.entries(updates)) {
      if (!(k in DEFAULT_SETTINGS)) continue;
      q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, v]);
    }
    logActivity(req.user.id, 'settings.updated', Object.keys(updates).join(', '));
    res.json(getSettings());
  });

  // ----- dashboard -----
  r.get('/dashboard', requireAuth, (req, res) => {
    const s = getSettings();
    const today = todayInTz(s.timezone);
    const year = Number(today.slice(0, 4));
    const in30 = addDays(today, 30);
    const isAdmin = req.user.role === 'admin';

    const upcomingHolidays = q.all('SELECT * FROM holidays WHERE date >= ? ORDER BY date LIMIT 5', [today]);
    const announcements = q.all(
      `SELECT a.*, e.first_name || ' ' || e.last_name AS author FROM announcements a LEFT JOIN employees e ON e.id = a.created_by
       ORDER BY a.pinned DESC, a.created_at DESC LIMIT 5`,
    );

    // birthdays & work anniversaries in the next 30 days
    const active = q.all("SELECT id, first_name, last_name, dob, date_of_joining, designation FROM employees WHERE status = 'active'");
    const celebrations = [];
    for (const e of active) {
      for (const [kind, src] of [['birthday', e.dob], ['anniversary', e.date_of_joining]]) {
        if (!src) continue;
        for (const y of [year, year + 1]) {
          let d = `${y}${src.slice(4)}`;
          if (src.slice(5) === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) d = `${y}-02-28`;
          if (d >= today && d <= in30) {
            const years = y - Number(src.slice(0, 4));
            if (kind === 'anniversary' && years < 1) continue;
            celebrations.push({ kind, date: d, employee_id: e.id, name: `${e.first_name} ${e.last_name}`.trim(), years });
          }
        }
      }
    }
    celebrations.sort((a, b) => a.date.localeCompare(b.date));

    const onLeaveToday = q.all(
      `SELECT lr.employee_id, lr.half_day, lt.name AS leave_type, e.first_name, e.last_name FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id JOIN employees e ON e.id = lr.employee_id
       WHERE lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ? AND e.status = 'active' ORDER BY e.first_name`,
      [today, today],
    );

    const out = {
      today,
      upcoming_holidays: upcomingHolidays,
      announcements,
      celebrations: celebrations.slice(0, 8),
      on_leave_today: onLeaveToday,
      my_balances: leaveBalances(req.user.id, year),
      my_recent_leaves: q.all(
        `SELECT lr.*, lt.name AS leave_type, lt.color FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id
         WHERE lr.employee_id = ? ORDER BY lr.created_at DESC LIMIT 5`,
        [req.user.id],
      ),
    };

    if (isAdmin) {
      const emps = q.all(
        "SELECT id, first_name, last_name, designation, date_of_joining, date_of_exit FROM employees WHERE status = 'active' ORDER BY first_name",
      );
      const st = dayStatuses(emps, today, today, s);
      const todayRows = emps.map((e) => {
        const v = st.get(e.id)[today];
        return { employee: e, code: v.code, attendance: v.attendance, leave: v.leave };
      });
      out.admin = {
        headcount: emps.length,
        present_today: todayRows.filter((r2) => r2.attendance && r2.attendance.status !== 'absent' && r2.attendance.check_in).length,
        wfh_today: todayRows.filter((r2) => r2.attendance?.work_mode === 'wfh' && r2.attendance.check_in).length,
        on_leave_today: onLeaveToday.length,
        not_checked_in: todayRows.filter((r2) => !r2.attendance && !r2.leave && (r2.code === 'T' || r2.code === 'M')).map((r2) => r2.employee),
        pending_leaves: q.get("SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending'").n,
        pending_expenses: q.get("SELECT COUNT(*) AS n FROM expenses WHERE status = 'pending'").n,
        today_attendance: todayRows,
        departments: q.all(
          `SELECT COALESCE(d.name, 'Unassigned') AS name, COUNT(*) AS count FROM employees e LEFT JOIN departments d ON d.id = e.department_id
           WHERE e.status = 'active' GROUP BY d.name ORDER BY count DESC`,
        ),
        last_payroll: q.get(
          "SELECT month, COUNT(*) AS count, SUM(net_pay) AS net FROM payslips WHERE status = 'published' GROUP BY month ORDER BY month DESC LIMIT 1",
        ) || null,
      };
    }
    const teamIds = directReportIds(req.user.id);
    if (teamIds.length) {
      const emps = q.all(
        `SELECT id, first_name, last_name, designation, date_of_joining, date_of_exit FROM employees WHERE id IN (${teamIds.map(() => '?').join(',')}) ORDER BY first_name`,
        teamIds,
      );
      const st = dayStatuses(emps, today, today, s);
      out.team = {
        size: emps.length,
        pending_leaves: q.get(
          `SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending' AND employee_id IN (${teamIds.map(() => '?').join(',')})`, teamIds,
        ).n,
        today: emps.map((e) => {
          const v = st.get(e.id)[today];
          return { employee: e, code: v.code, attendance: v.attendance, leave: v.leave };
        }),
      };
    }
    res.json(out);
  });

  r.get('/team/counts', requireManager, (req, res) => {
    const ids = directReportIds(req.user.id);
    res.json({
      pending_leaves: q.get(`SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending' AND employee_id IN (${ids.map(() => '?').join(',')})`, ids).n,
    });
  });

  // Sidebar badge counts
  r.get('/admin/counts', requireAdmin, (_req, res) => {
    res.json({
      pending_leaves: q.get("SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending'").n,
      pending_expenses: q.get("SELECT COUNT(*) AS n FROM expenses WHERE status = 'pending'").n,
    });
  });

  r.get('/admin/activity', requireAdmin, (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    res.json(q.all(
      `SELECT l.*, e.first_name || ' ' || e.last_name AS actor FROM activity_log l LEFT JOIN employees e ON e.id = l.actor_id
       ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [limit, offset],
    ));
  });

  return r;
}
