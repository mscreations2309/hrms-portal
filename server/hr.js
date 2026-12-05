// Core HR business rules shared by routes: leave day counting, balances,
// daily attendance status and payroll computation.
import { q, getSettings } from './db.js';
import { eachDate, dayOfWeek, monthRange, parseWorkingDays, round2, todayInTz, bad } from './util.js';

export function holidaySet(start, end) {
  return new Set(q.all('SELECT date FROM holidays WHERE date BETWEEN ? AND ? AND optional = 0', [start, end]).map((r) => r.date));
}

export function workingDaySet(settings = getSettings()) {
  return parseWorkingDays(settings.working_days);
}

/** Number of leave days a request consumes: working days in range that are not holidays. */
export function countLeaveDays(start, end, halfDay, settings = getSettings()) {
  const wd = workingDaySet(settings);
  const hol = holidaySet(start, end);
  const days = eachDate(start, end).filter((d) => wd.has(dayOfWeek(d)) && !hol.has(d)).length;
  if (halfDay) return days > 0 ? 0.5 : 0;
  return days;
}

/** Leave balances for an employee for a calendar year, per active leave type (plus types with usage). */
export function leaveBalances(employeeId, year) {
  const types = q.all('SELECT * FROM leave_types ORDER BY id');
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const usage = q.all(
    `SELECT leave_type_id, status, SUM(days) AS days FROM leave_requests
     WHERE employee_id = ? AND start_date BETWEEN ? AND ? AND status IN ('approved','pending')
     GROUP BY leave_type_id, status`,
    [employeeId, start, end],
  );
  const adj = q.all(
    'SELECT leave_type_id, SUM(days) AS days FROM leave_adjustments WHERE employee_id = ? AND year = ? GROUP BY leave_type_id',
    [employeeId, year],
  );
  return types
    .map((t) => {
      const used = usage.filter((u) => u.leave_type_id === t.id && u.status === 'approved').reduce((a, u) => a + u.days, 0);
      const pending = usage.filter((u) => u.leave_type_id === t.id && u.status === 'pending').reduce((a, u) => a + u.days, 0);
      const adjustment = adj.find((a) => a.leave_type_id === t.id)?.days || 0;
      const entitled = t.is_paid ? t.annual_quota + adjustment : null;
      return {
        leave_type_id: t.id,
        name: t.name,
        code: t.code,
        color: t.color,
        is_paid: !!t.is_paid,
        active: !!t.active,
        quota: t.annual_quota,
        adjustment: round2(adjustment),
        entitled: entitled === null ? null : round2(entitled),
        used: round2(used),
        pending: round2(pending),
        available: entitled === null ? null : round2(entitled - used - pending),
      };
    })
    .filter((b) => b.active || b.used > 0 || b.pending > 0);
}

/**
 * Validate and compute a new leave request. Throws HttpError on invalid input.
 * Returns { days }.
 */
export function validateLeaveRequest({ employee, leaveTypeId, start, end, halfDay, excludeId = null, allowPast = false }) {
  const settings = getSettings();
  const type = q.get('SELECT * FROM leave_types WHERE id = ?', [leaveTypeId]);
  if (!type || !type.active) throw bad('Please choose a valid leave type');
  if (end < start) throw bad('End date cannot be before start date');
  if (start.slice(0, 4) !== end.slice(0, 4)) throw bad('A leave request cannot span two calendar years. Please split it into two requests.');
  if (halfDay && start !== end) throw bad('Half-day leave must start and end on the same day');
  if (start < employee.date_of_joining) throw bad('Leave cannot start before your date of joining');
  if (employee.date_of_exit && end > employee.date_of_exit) throw bad('Leave cannot extend beyond the date of exit');
  const today = todayInTz(settings.timezone);
  const span = eachDate(start, end).length;
  if (span > 92) throw bad('A single leave request cannot exceed 3 months');
  // allow back-dated requests only within ~2 months (forgotten applications)
  const oldest = new Date(today + 'T00:00:00Z');
  oldest.setUTCDate(oldest.getUTCDate() - 60);
  if (!allowPast && start < oldest.toISOString().slice(0, 10)) throw bad('Leave cannot be applied for dates more than 60 days in the past');

  const days = countLeaveDays(start, end, halfDay, settings);
  if (days <= 0) throw bad('The selected dates fall entirely on weekends or holidays — no leave is needed');

  const overlap = q.get(
    `SELECT id, start_date, end_date FROM leave_requests WHERE employee_id = ? AND status IN ('pending','approved')
     AND start_date <= ? AND end_date >= ? AND (? IS NULL OR id != ?)`,
    [employee.id, end, start, excludeId, excludeId],
  );
  if (overlap) throw bad(`These dates overlap with another leave request (${overlap.start_date} to ${overlap.end_date})`);

  if (type.is_paid) {
    const bal = leaveBalances(employee.id, Number(start.slice(0, 4))).find((b) => b.leave_type_id === type.id);
    const available = bal ? bal.available : type.annual_quota;
    if (days > available + 1e-9) {
      throw bad(`Insufficient ${type.name} balance: ${Math.max(available, 0)} day(s) available, ${days} requested`);
    }
  }
  return { days, type };
}

/**
 * Build a day-by-day status map for the given employees over [start,end].
 * Status codes: P present, HD half-day, A absent (marked), L leave (paid), LH half leave,
 * U unpaid leave, UH half unpaid leave, H holiday, W weekly off, M missing (no record, past working day),
 * F future, N not employed.
 */
export function dayStatuses(employees, start, end, settings = getSettings()) {
  const wd = workingDaySet(settings);
  const hol = new Map(q.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ? AND optional = 0', [start, end]).map((h) => [h.date, h.name]));
  const today = todayInTz(settings.timezone);
  const ids = employees.map((e) => e.id);
  if (!ids.length) return new Map();
  const ph = ids.map(() => '?').join(',');
  const att = q.all(`SELECT * FROM attendance WHERE employee_id IN (${ph}) AND date BETWEEN ? AND ?`, [...ids, start, end]);
  const leaves = q.all(
    `SELECT lr.*, lt.is_paid, lt.code FROM leave_requests lr JOIN leave_types lt ON lt.id = lr.leave_type_id
     WHERE lr.employee_id IN (${ph}) AND lr.status = 'approved' AND lr.start_date <= ? AND lr.end_date >= ?`,
    [...ids, end, start],
  );
  const attMap = new Map(att.map((a) => [`${a.employee_id}|${a.date}`, a]));
  const result = new Map();
  const dates = eachDate(start, end);
  for (const e of employees) {
    const row = {};
    const empLeaves = leaves.filter((l) => l.employee_id === e.id);
    for (const d of dates) {
      const a = attMap.get(`${e.id}|${d}`);
      const lv = empLeaves.find((l) => l.start_date <= d && l.end_date >= d);
      let code;
      if (d < e.date_of_joining || (e.date_of_exit && d > e.date_of_exit)) code = 'N';
      else if (hol.has(d)) code = a && a.status !== 'absent' ? (a.status === 'half_day' ? 'HD' : 'P') : 'H';
      else if (!wd.has(dayOfWeek(d))) code = a && a.status !== 'absent' ? (a.status === 'half_day' ? 'HD' : 'P') : 'W';
      else if (lv) code = lv.half_day ? (lv.is_paid ? 'LH' : 'UH') : lv.is_paid ? 'L' : 'U';
      else if (a) code = a.status === 'absent' ? 'A' : a.status === 'half_day' ? 'HD' : 'P';
      else code = d > today ? 'F' : d === today ? 'T' : 'M';
      const working = wd.has(dayOfWeek(d)) && !hol.has(d);
      row[d] = { code, working, attendance: a || null, leave: lv ? { id: lv.id, code: lv.code, half_day: !!lv.half_day } : null, holiday: hol.get(d) || null };
    }
    result.set(e.id, row);
  }
  return result;
}

/** Summarise a status row into counts. */
export function summarise(row, settings = getSettings()) {
  const lopOnMissing = settings.lop_on_missing_attendance === 'true';
  const s = { present: 0, half_day: 0, absent: 0, leave: 0, unpaid_leave: 0, holiday: 0, weekly_off: 0, missing: 0, not_employed: 0, wfh: 0, lop: 0 };
  for (const { code, attendance, working } of Object.values(row)) {
    if (attendance?.work_mode === 'wfh' && attendance.status !== 'absent') s.wfh++;
    switch (code) {
      case 'P': s.present++; break;
      case 'HD':
        s.half_day++;
        // half-day on a regular working day costs 0.5 LOP; on a holiday/weekly-off it is extra work
        if (working) s.lop += 0.5;
        break;
      case 'A': s.absent++; s.lop += 1; break;
      case 'L': s.leave++; break;
      case 'LH': s.leave += 0.5; s.present += 0.5; break;
      case 'U': s.unpaid_leave++; s.lop += 1; break;
      case 'UH': s.unpaid_leave += 0.5; s.lop += 0.5; s.present += 0.5; break;
      case 'H': s.holiday++; break;
      case 'W': s.weekly_off++; break;
      case 'M': s.missing++; if (lopOnMissing) s.lop += 1; break;
      case 'N': s.not_employed++; s.lop += 1; break;
      default: break;
    }
  }
  return s;
}

/**
 * Compute a payslip for one employee/month. Returns plain object with all figures.
 * overrides: { lop_days?, bonus?, tds?, professional_tax?, other_deduction? }
 */
export function computePayslip(employee, month, overrides = {}, settings = getSettings()) {
  const { start, end, days: daysInMonth } = monthRange(month);
  const salary = q.get('SELECT * FROM salary_structures WHERE employee_id = ?', [employee.id]) || {
    basic: 0, hra: 0, special_allowance: 0, other_allowance: 0, pf_applicable: 0, professional_tax: 0, tds: 0, other_deduction: 0,
  };
  const row = dayStatuses([employee], start, end, settings).get(employee.id);
  const summary = summarise(row, settings);
  const autoLop = round2(summary.lop);

  const lopOverride = overrides.lop_days !== undefined && overrides.lop_days !== null;
  const lop = Math.min(daysInMonth, Math.max(0, lopOverride ? Number(overrides.lop_days) : autoLop));
  const paidDays = round2(daysInMonth - lop);
  const ratio = paidDays / daysInMonth;

  const basic = round2(salary.basic * ratio);
  const hra = round2(salary.hra * ratio);
  const special = round2(salary.special_allowance * ratio);
  const other = round2(salary.other_allowance * ratio);
  const bonus = round2(overrides.bonus ?? 0);
  const gross = round2(basic + hra + special + other + bonus);

  const pf = salary.pf_applicable ? Math.round(0.12 * Math.min(basic, 15000)) : 0;
  const active = paidDays > 0;
  const pt = round2(overrides.professional_tax ?? (active ? salary.professional_tax : 0));
  const tds = round2(overrides.tds ?? (active ? salary.tds : 0));
  const otherDed = round2(overrides.other_deduction ?? (active ? salary.other_deduction : 0));
  const totalDed = round2(pf + pt + tds + otherDed);

  const reimb = q.get(
    `SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE employee_id = ? AND status = 'approved' AND date <= ?
     AND (payslip_id IS NULL OR payslip_id = ?)`,
    [employee.id, end, overrides.payslip_id ?? -1],
  ).total;
  const net = round2(gross - totalDed + reimb);

  return {
    employee_id: employee.id,
    month,
    days_in_month: daysInMonth,
    paid_days: paidDays,
    lop_days: round2(lop),
    auto_lop_days: autoLop,
    lop_override: lopOverride ? 1 : 0,
    basic, hra, special_allowance: special, other_allowance: other, bonus, gross,
    pf, professional_tax: pt, tds, other_deduction: otherDed, total_deductions: totalDed,
    reimbursement: round2(reimb),
    net_pay: net,
    summary,
    has_salary: salary.basic + salary.hra + salary.special_allowance + salary.other_allowance > 0,
  };
}

// ---------- amount in words (Indian numbering) ----------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function twoDigits(n) {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}
function threeDigits(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? ONES[h] + ' Hundred' : '', r ? twoDigits(r) : ''].filter(Boolean).join(' ');
}
export function amountInWords(amount) {
  const neg = amount < 0;
  amount = Math.abs(amount);
  let rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(threeDigits(crore) + ' Crore');
  if (lakh) parts.push(twoDigits(lakh) + ' Lakh');
  if (thousand) parts.push(twoDigits(thousand) + ' Thousand');
  if (rupees) parts.push(threeDigits(rupees));
  let words = parts.join(' ');
  words = words ? words + ' Rupees' : '';
  if (paise) words += (words ? ' and ' : '') + twoDigits(paise) + ' Paise';
  return (neg ? 'Minus ' : '') + words + ' Only';
}
