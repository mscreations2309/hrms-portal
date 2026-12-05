import { Router } from 'express';
import { q, tx, getSettings, logActivity } from '../db.js';
import { requireAuth, requireAdmin } from '../auth.js';
import { computePayslip, amountInWords } from '../hr.js';
import { getEmployee } from './employees.js';
import { publicSettings } from './auth.js';
import {
  bad, conflict, notFound, str, num, date, oneOf, idParam, isValidMonth, monthRange, todayInTz,
} from '../util.js';

const PAYSLIP_FIELDS = [
  'days_in_month', 'paid_days', 'lop_days', 'lop_override', 'basic', 'hra', 'special_allowance', 'other_allowance', 'bonus', 'gross',
  'pf', 'professional_tax', 'tds', 'other_deduction', 'total_deductions', 'reimbursement', 'net_pay',
];

function monthParam(v) {
  if (!isValidMonth(v)) throw bad('Month must be in YYYY-MM format');
  return v;
}

function employeesForMonth(month) {
  const { start, end } = monthRange(month);
  return q.all(
    `SELECT id, emp_code, first_name, last_name, designation, date_of_joining, date_of_exit, status FROM employees
     WHERE date_of_joining <= ? AND (date_of_exit IS NULL OR date_of_exit >= ?) AND (status = 'active' OR date_of_exit IS NOT NULL)
     ORDER BY emp_code`,
    [end, start],
  );
}

/**
 * Create or refresh a draft payslip. Admin overrides (bonus, LOP, deductions) are stored on the
 * payslip and re-applied whenever the draft is recalculated. Pass `overrides` to replace them.
 */
export function upsertDraft(emp, month, overrides = null) {
  const existing = q.get('SELECT * FROM payslips WHERE employee_id = ? AND month = ?', [emp.id, month]);
  if (existing?.status === 'published') return { skipped: true, payslip: existing };
  let stored = {};
  try {
    stored = JSON.parse(existing?.overrides || '{}');
  } catch {
    stored = {};
  }
  const { note, ...o } = overrides ?? stored;
  const finalNote = overrides ? note ?? '' : existing?.note ?? '';
  const { end } = monthRange(month);
  const p = computePayslip(emp, month, { ...o, payslip_id: existing?.id ?? null });
  const now = new Date().toISOString();
  const overridesJson = JSON.stringify(o);
  let id = existing?.id;
  if (existing) {
    q.run(
      `UPDATE payslips SET ${PAYSLIP_FIELDS.map((f) => `${f} = ?`).join(', ')}, note = ?, overrides = ?, generated_at = ? WHERE id = ?`,
      [...PAYSLIP_FIELDS.map((f) => p[f]), finalNote, overridesJson, now, id],
    );
  } else {
    const info = q.run(
      `INSERT INTO payslips (employee_id, month, ${PAYSLIP_FIELDS.join(', ')}, note, overrides, generated_at)
       VALUES (?, ?, ${PAYSLIP_FIELDS.map(() => '?').join(', ')}, ?, ?, ?)`,
      [emp.id, month, ...PAYSLIP_FIELDS.map((f) => p[f]), finalNote, overridesJson, now],
    );
    id = Number(info.lastInsertRowid);
  }
  // link reimbursable expenses to this draft
  q.run("UPDATE expenses SET payslip_id = NULL WHERE payslip_id = ? AND status = 'approved'", [id]);
  q.run("UPDATE expenses SET payslip_id = ? WHERE employee_id = ? AND status = 'approved' AND payslip_id IS NULL AND date <= ?", [id, emp.id, end]);
  return { skipped: false, payslip: q.get('SELECT * FROM payslips WHERE id = ?', [id]) };
}

function payslipDetail(id) {
  const p = q.get('SELECT * FROM payslips WHERE id = ?', [id]);
  if (!p) return null;
  const s = getSettings();
  return {
    ...p,
    employee: getEmployee(p.employee_id),
    company: publicSettings(s),
    net_pay_words: amountInWords(p.net_pay),
    expenses: q.all('SELECT id, date, category, amount, description FROM expenses WHERE payslip_id = ? ORDER BY date', [id]),
  };
}

export function publish(id) {
  const p = q.get('SELECT * FROM payslips WHERE id = ?', [id]);
  if (!p) throw notFound('Payslip not found');
  if (p.status === 'published') return false;
  // recalculate so late changes (approved leave, attendance fixes, new claims) are reflected
  const emp = q.get('SELECT id, date_of_joining, date_of_exit FROM employees WHERE id = ?', [p.employee_id]);
  upsertDraft(emp, p.month);
  q.run("UPDATE payslips SET status = 'published', published_at = ? WHERE id = ?", [new Date().toISOString(), id]);
  q.run("UPDATE expenses SET status = 'paid' WHERE payslip_id = ? AND status = 'approved'", [id]);
  return true;
}

export default function payrollRoutes() {
  const r = Router();

  // ----- employee -----
  r.get('/payslips/my', requireAuth, (req, res) => {
    res.json(q.all("SELECT id, month, paid_days, gross, total_deductions, reimbursement, net_pay, published_at FROM payslips WHERE employee_id = ? AND status = 'published' ORDER BY month DESC", [req.user.id]));
  });

  r.get('/payslips/:id', requireAuth, (req, res) => {
    const id = idParam(req.params.id);
    const p = q.get('SELECT employee_id, status FROM payslips WHERE id = ?', [id]);
    const isAdmin = req.user.role === 'admin';
    if (!p || (!isAdmin && (p.employee_id !== req.user.id || p.status !== 'published'))) throw notFound('Payslip not found');
    res.json(payslipDetail(id));
  });

  // ----- admin -----
  r.get('/admin/payroll', requireAdmin, (req, res) => {
    const month = monthParam(req.query.month);
    const emps = employeesForMonth(month);
    const slips = q.all('SELECT * FROM payslips WHERE month = ?', [month]);
    const rows = emps.map((e) => {
      const slip = slips.find((s) => s.employee_id === e.id);
      const sal = q.get('SELECT basic + hra + special_allowance + other_allowance AS gross FROM salary_structures WHERE employee_id = ?', [e.id]);
      return { employee: e, payslip: slip || null, monthly_gross: sal?.gross || 0 };
    });
    // include payslips of employees no longer in range (edge: dates edited after generation)
    for (const s of slips) {
      if (!emps.find((e) => e.id === s.employee_id)) rows.push({ employee: getEmployee(s.employee_id), payslip: s, monthly_gross: 0, out_of_range: true });
    }
    const totals = slips.reduce(
      (t, s) => ({ gross: t.gross + s.gross, deductions: t.deductions + s.total_deductions, reimbursement: t.reimbursement + s.reimbursement, net: t.net + s.net_pay }),
      { gross: 0, deductions: 0, reimbursement: 0, net: 0 },
    );
    res.json({ month, rows, totals, counts: { draft: slips.filter((s) => s.status === 'draft').length, published: slips.filter((s) => s.status === 'published').length } });
  });

  r.post('/admin/payroll/generate', requireAdmin, (req, res) => {
    const month = monthParam(req.body?.month);
    const s = getSettings();
    if (month > todayInTz(s.timezone).slice(0, 7)) throw bad('Payroll cannot be generated for a future month');
    const ids = Array.isArray(req.body?.employee_ids) ? req.body.employee_ids.map(Number) : null;
    const result = tx(() => {
      let generated = 0;
      let skipped = 0;
      let noSalary = 0;
      for (const e of employeesForMonth(month)) {
        if (ids && !ids.includes(e.id)) continue;
        // employees without a salary structure (e.g. a founder not on payroll) get no payslip
        const sal = q.get('SELECT basic + hra + special_allowance + other_allowance AS gross FROM salary_structures WHERE employee_id = ?', [e.id]);
        const hasSlip = q.get('SELECT 1 FROM payslips WHERE employee_id = ? AND month = ?', [e.id, month]);
        if (!sal?.gross && !hasSlip) {
          noSalary++;
          continue;
        }
        const { skipped: sk } = upsertDraft(e, month);
        if (sk) skipped++;
        else generated++;
      }
      return { generated, skipped, no_salary: noSalary };
    });
    logActivity(req.user.id, 'payroll.generated', `${month}: ${result.generated} draft(s)`);
    res.json(result);
  });

  r.put('/admin/payslips/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const b = req.body || {};
    const existing = q.get('SELECT * FROM payslips WHERE id = ?', [id]);
    if (!existing) throw notFound('Payslip not found');
    if (existing.status === 'published') throw conflict('Published payslips cannot be edited. Unpublish it first.');
    const emp = q.get('SELECT id, date_of_joining, date_of_exit FROM employees WHERE id = ?', [existing.employee_id]);
    const money = (k, label) => (b[k] === undefined || b[k] === null || b[k] === '' ? undefined : num(b[k], { field: label, min: 0, max: 100000000 }));
    const overrides = {
      lop_days: b.lop_days === null || b.lop_days === '' || b.lop_days === undefined ? undefined : num(b.lop_days, { field: 'LOP days', min: 0, max: existing.days_in_month }),
      bonus: money('bonus', 'Bonus') ?? 0,
      tds: money('tds', 'TDS'),
      professional_tax: money('professional_tax', 'Professional tax'),
      other_deduction: money('other_deduction', 'Other deduction'),
      note: str(b.note, { field: 'Note', max: 500 }),
    };
    if (overrides.lop_days !== undefined && Math.round(overrides.lop_days * 2) !== overrides.lop_days * 2) throw bad('LOP days must be in steps of 0.5');
    const { payslip } = tx(() => upsertDraft(emp, existing.month, overrides));
    logActivity(req.user.id, 'payslip.edited', `#${id}`);
    res.json(payslip);
  });

  r.post('/admin/payslips/:id/publish', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    const changed = tx(() => publish(id));
    if (changed) logActivity(req.user.id, 'payslip.published', `#${id}`);
    res.json(q.get('SELECT * FROM payslips WHERE id = ?', [id]));
  });

  r.post('/admin/payroll/publish', requireAdmin, (req, res) => {
    const month = monthParam(req.body?.month);
    const n = tx(() => {
      const drafts = q.all("SELECT id FROM payslips WHERE month = ? AND status = 'draft'", [month]);
      drafts.forEach((d) => publish(d.id));
      return drafts.length;
    });
    logActivity(req.user.id, 'payroll.published', `${month}: ${n} payslip(s)`);
    res.json({ published: n });
  });

  r.post('/admin/payslips/:id/unpublish', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    tx(() => {
      const p = q.get('SELECT * FROM payslips WHERE id = ?', [id]);
      if (!p) throw notFound('Payslip not found');
      if (p.status !== 'published') throw conflict('Payslip is not published');
      q.run("UPDATE payslips SET status = 'draft', published_at = NULL WHERE id = ?", [id]);
      q.run("UPDATE expenses SET status = 'approved' WHERE payslip_id = ? AND status = 'paid'", [id]);
    });
    logActivity(req.user.id, 'payslip.unpublished', `#${id}`);
    res.json(q.get('SELECT * FROM payslips WHERE id = ?', [id]));
  });

  r.delete('/admin/payslips/:id', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    tx(() => {
      const p = q.get('SELECT * FROM payslips WHERE id = ?', [id]);
      if (!p) throw notFound('Payslip not found');
      if (p.status === 'published') throw conflict('Published payslips cannot be deleted. Unpublish it first.');
      q.run('UPDATE expenses SET payslip_id = NULL WHERE payslip_id = ?', [id]);
      q.run('DELETE FROM payslips WHERE id = ?', [id]);
    });
    logActivity(req.user.id, 'payslip.deleted', `#${id}`);
    res.json({ ok: true });
  });

  // ----- expenses / reimbursements -----
  const EXP_SELECT = `SELECT x.*, e.first_name, e.last_name, e.emp_code, p.month AS payslip_month
    FROM expenses x JOIN employees e ON e.id = x.employee_id LEFT JOIN payslips p ON p.id = x.payslip_id`;

  r.get('/expenses/my', requireAuth, (req, res) => {
    res.json(q.all(`${EXP_SELECT} WHERE x.employee_id = ? ORDER BY x.date DESC, x.id DESC LIMIT 500`, [req.user.id]));
  });

  r.post('/expenses', requireAuth, (req, res) => {
    const b = req.body || {};
    const s = getSettings();
    const d = date(b.date, { field: 'Date', required: true });
    if (d > todayInTz(s.timezone)) throw bad('Expense date cannot be in the future');
    const categories = s.expense_categories.split(',').map((c) => c.trim()).filter(Boolean);
    const category = oneOf(b.category, categories, { field: 'Category' });
    const amount = num(b.amount, { field: 'Amount', required: true, min: 1, max: 10000000 });
    if (Math.round(amount * 100) !== amount * 100) throw bad('Amount can have at most 2 decimal places');
    const description = str(b.description, { field: 'Description', required: true, max: 500 });
    const info = q.run('INSERT INTO expenses (employee_id, date, category, amount, description) VALUES (?,?,?,?,?)', [req.user.id, d, category, amount, description]);
    logActivity(req.user.id, 'expense.submitted', `#${info.lastInsertRowid} ${amount}`);
    res.status(201).json(q.get(`${EXP_SELECT} WHERE x.id = ?`, [info.lastInsertRowid]));
  });

  r.delete('/expenses/:id', requireAuth, (req, res) => {
    const id = idParam(req.params.id);
    const x = q.get('SELECT * FROM expenses WHERE id = ?', [id]);
    if (!x || x.employee_id !== req.user.id) throw notFound('Expense not found');
    if (x.status !== 'pending') throw bad('Only pending claims can be withdrawn');
    q.run('DELETE FROM expenses WHERE id = ?', [id]);
    res.json({ ok: true });
  });

  r.get('/admin/expenses', requireAdmin, (req, res) => {
    const status = req.query.status || 'pending';
    if (status === 'all') return res.json(q.all(`${EXP_SELECT} ORDER BY x.date DESC, x.id DESC LIMIT 1000`));
    oneOf(status, ['pending', 'approved', 'rejected', 'paid'], { field: 'status' });
    res.json(q.all(`${EXP_SELECT} WHERE x.status = ? ORDER BY x.date ${status === 'pending' ? 'ASC' : 'DESC'}, x.id DESC LIMIT 1000`, [status]));
  });

  for (const action of ['approve', 'reject']) {
    r.post(`/admin/expenses/:id/${action}`, requireAdmin, (req, res) => {
      const id = idParam(req.params.id);
      const note = str(req.body?.review_note, { field: 'Note', max: 500 });
      tx(() => {
        const x = q.get('SELECT * FROM expenses WHERE id = ?', [id]);
        if (!x) throw notFound('Expense not found');
        if (x.status !== 'pending') throw conflict(`This claim has already been ${x.status}`);
        q.run('UPDATE expenses SET status = ?, review_note = ?, reviewed_at = ? WHERE id = ?', [action === 'approve' ? 'approved' : 'rejected', note, new Date().toISOString(), id]);
      });
      logActivity(req.user.id, `expense.${action === 'approve' ? 'approved' : 'rejected'}`, `#${id}`);
      res.json(q.get(`${EXP_SELECT} WHERE x.id = ?`, [id]));
    });
  }

  // Reimburse outside payroll (e.g. bank transfer)
  r.post('/admin/expenses/:id/mark-paid', requireAdmin, (req, res) => {
    const id = idParam(req.params.id);
    tx(() => {
      const x = q.get('SELECT x.*, p.status AS payslip_status FROM expenses x LEFT JOIN payslips p ON p.id = x.payslip_id WHERE x.id = ?', [id]);
      if (!x) throw notFound('Expense not found');
      if (x.status !== 'approved') throw conflict('Only approved claims can be marked as paid');
      q.run("UPDATE expenses SET status = 'paid', payslip_id = NULL WHERE id = ?", [id]);
      // refresh the draft payslip it was linked to, so the reimbursement is not paid twice
      if (x.payslip_id && x.payslip_status === 'draft') {
        const p = q.get('SELECT * FROM payslips WHERE id = ?', [x.payslip_id]);
        const emp = q.get('SELECT id, date_of_joining, date_of_exit FROM employees WHERE id = ?', [p.employee_id]);
        upsertDraft(emp, p.month);
      }
    });
    logActivity(req.user.id, 'expense.paid', `#${id}`);
    res.json(q.get(`${EXP_SELECT} WHERE x.id = ?`, [id]));
  });

  return r;
}
