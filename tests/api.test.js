import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, setupCompany, createEmployee, ADMIN, addDays, dow, nextWeekday } from './helpers.js';
import { todayInTz, monthRange } from '../server/util.js';

let srv;
let admin;
const TZ = 'Asia/Kolkata';
const today = () => todayInTz(TZ);

before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv.stop();
});

describe('setup & authentication', () => {
  test('fresh install requires setup', async () => {
    const c = client(srv.base);
    const r = await c.get('/api/setup/status');
    assert.equal(r.data.needs_setup, true);
    const me = await c.get('/api/auth/me');
    assert.equal(me.status, 401);
  });

  test('setup validates password strength', async () => {
    const c = client(srv.base);
    const r = await c.post('/api/setup', { company_name: 'X', first_name: 'A', email: 'a@b.co', password: 'short' });
    assert.equal(r.status, 400);
  });

  test('setup creates the single admin and signs in', async () => {
    admin = await setupCompany(srv.base);
    const me = await admin.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.role, 'admin');
    assert.equal(me.data.settings.company_name, 'Acme Labs');
    const status = await admin.get('/api/setup/status');
    assert.equal(status.data.needs_setup, false);
    const types = await admin.get('/api/leave-types');
    assert.equal(types.data.length, 4);
  });

  test('setup cannot run twice', async () => {
    const c = client(srv.base);
    const r = await c.post('/api/setup', { company_name: 'Evil', first_name: 'E', email: 'evil@x.com', password: 'Password123' });
    assert.equal(r.status, 409);
  });

  test('state-changing requests without the security header are blocked (CSRF)', async () => {
    const res = await fetch(srv.base + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ADMIN),
    });
    assert.equal(res.status, 403);
  });

  test('wrong password is rejected; login is rate limited', async () => {
    const c = client(srv.base);
    const r = await c.post('/api/auth/login', { email: ADMIN.email, password: 'nope-wrong1' });
    assert.equal(r.status, 401);
    for (let i = 0; i < 8; i++) await c.post('/api/auth/login', { email: 'victim@example.com', password: 'bad' });
    const blocked = await c.post('/api/auth/login', { email: 'victim@example.com', password: 'bad' });
    assert.equal(blocked.status, 429);
  });

  test('email login is case-insensitive', async () => {
    const c = client(srv.base);
    const r = await c.post('/api/auth/login', { email: ADMIN.email.toUpperCase(), password: ADMIN.password });
    assert.equal(r.status, 200);
  });

  test('logout ends the session', async () => {
    const c = client(srv.base);
    await c.post('/api/auth/login', ADMIN);
    assert.equal((await c.get('/api/auth/me')).status, 200);
    await c.post('/api/auth/logout');
    assert.equal((await c.get('/api/auth/me')).status, 401);
  });

  test('unknown API routes return JSON 404', async () => {
    const r = await admin.get('/api/does-not-exist');
    assert.equal(r.status, 404);
    assert.ok(r.data.error);
  });
});

describe('employees', () => {
  test('new employee must change temporary password first', async () => {
    const r = await admin.post('/api/employees', { first_name: 'Ravi', last_name: 'Kumar', email: 'ravi@example.com', date_of_joining: '2024-03-01' });
    assert.equal(r.status, 201);
    assert.equal(r.data.employee.emp_code, 'EMP002');
    assert.ok(r.data.temporary_password.length >= 8);
    const c = client(srv.base);
    const login = await c.post('/api/auth/login', { email: 'ravi@example.com', password: r.data.temporary_password });
    assert.equal(login.data.user.must_change_password, 1);
    const blocked = await c.get('/api/dashboard');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'MUST_CHANGE_PASSWORD');
    const wrong = await c.post('/api/auth/change-password', { current_password: 'x', new_password: 'Newpass123' });
    assert.equal(wrong.status, 400);
    const ok = await c.post('/api/auth/change-password', { current_password: r.data.temporary_password, new_password: 'Newpass123' });
    assert.equal(ok.status, 200);
    assert.equal((await c.get('/api/dashboard')).status, 200);
  });

  test('duplicate email and code are rejected', async () => {
    const r = await admin.post('/api/employees', { first_name: 'Dup', email: 'RAVI@example.com', date_of_joining: '2024-01-01' });
    assert.equal(r.status, 409);
    const r2 = await admin.post('/api/employees', { first_name: 'Dup', email: 'dup@example.com', emp_code: 'emp002', date_of_joining: '2024-01-01' });
    assert.equal(r2.status, 409);
  });

  test('validation errors are friendly', async () => {
    const r = await admin.post('/api/employees', { first_name: '', email: 'bad', date_of_joining: '2024-01-01' });
    assert.equal(r.status, 400);
    const r2 = await admin.post('/api/employees', { first_name: 'A', email: 'a1@example.com', date_of_joining: '2024-02-30' });
    assert.equal(r2.status, 400);
    assert.match(r2.data.error, /valid date/);
    const r3 = await admin.post('/api/employees', { first_name: 'A', email: 'a2@example.com', date_of_joining: '2024-01-01', dob: '2025-01-01' });
    assert.equal(r3.status, 400);
  });

  test('employees cannot use admin endpoints', async () => {
    const { client: c } = await createEmployee(srv.base, admin);
    assert.equal((await c.get('/api/employees')).status, 403);
    assert.equal((await c.post('/api/admin/holidays', { date: '2030-01-01', name: 'x' })).status, 403);
    assert.equal((await c.get('/api/admin/backup')).status, 403);
    assert.equal((await c.get('/api/admin/payroll?month=2026-01')).status, 403);
  });

  test('self-service profile edit is limited to personal fields', async () => {
    const { client: c, employee } = await createEmployee(srv.base, admin);
    const r = await c.put('/api/me', { phone: '9999999999', email: 'hacker@example.com', role: 'admin', designation: 'CEO' });
    assert.equal(r.status, 200);
    assert.equal(r.data.phone, '9999999999');
    assert.equal(r.data.email, employee.email);
    assert.equal(r.data.role, 'employee');
    assert.equal(r.data.designation, 'Engineer');
  });

  test('deactivating an employee ends sessions and blocks login', async () => {
    const { client: c, employee, password } = await createEmployee(srv.base, admin);
    const r = await admin.put(`/api/employees/${employee.id}`, { status: 'inactive' });
    assert.equal(r.status, 200);
    assert.equal(r.data.status, 'inactive');
    assert.equal(r.data.date_of_exit, today());
    assert.equal((await c.get('/api/auth/me')).status, 401);
    const login = await client(srv.base).post('/api/auth/login', { email: employee.email, password });
    assert.equal(login.status, 403);
    // reactivate clears exit date
    const back = await admin.put(`/api/employees/${employee.id}`, { status: 'active' });
    assert.equal(back.data.date_of_exit, null);
  });

  test('admin cannot be deactivated', async () => {
    const me = await admin.get('/api/auth/me');
    const r = await admin.put(`/api/employees/${me.data.user.id}`, { status: 'inactive' });
    assert.equal(r.status, 400);
  });

  test('password reset issues a new temporary password', async () => {
    const { employee, password } = await createEmployee(srv.base, admin);
    const r = await admin.post(`/api/employees/${employee.id}/reset-password`);
    assert.equal(r.status, 200);
    const c = client(srv.base);
    assert.equal((await c.post('/api/auth/login', { email: employee.email, password })).status, 401);
    const ok = await c.post('/api/auth/login', { email: employee.email, password: r.data.temporary_password });
    assert.equal(ok.data.user.must_change_password, 1);
  });

  test('directory hides sensitive data', async () => {
    const r = await admin.get('/api/directory');
    assert.ok(r.data.length >= 2);
    for (const row of r.data) {
      assert.equal(row.bank_account, undefined);
      assert.equal(row.password_hash, undefined);
    }
  });

  test('salary structure validation', async () => {
    const { employee } = await createEmployee(srv.base, admin);
    const bad = await admin.put(`/api/employees/${employee.id}/salary`, { basic: -5 });
    assert.equal(bad.status, 400);
    const ok = await admin.put(`/api/employees/${employee.id}/salary`, { basic: 20000, hra: 8000, pf_applicable: true });
    assert.equal(ok.data.basic, 20000);
    assert.equal(ok.data.pf_applicable, 1);
  });
});

describe('attendance', () => {
  test('check in / check out once per day', async () => {
    const { client: c } = await createEmployee(srv.base, admin);
    assert.equal((await c.post('/api/attendance/check-out')).status, 400);
    const ci = await c.post('/api/attendance/check-in', { work_mode: 'wfh' });
    assert.equal(ci.status, 200);
    assert.equal(ci.data.work_mode, 'wfh');
    assert.match(ci.data.check_in, /^\d{2}:\d{2}$/);
    assert.equal((await c.post('/api/attendance/check-in')).status, 409);
    const co = await c.post('/api/attendance/check-out');
    assert.equal(co.status, 200);
    assert.ok(co.data.check_out >= co.data.check_in);
    assert.equal((await c.post('/api/attendance/check-out')).status, 409);
    const t = await c.get('/api/attendance/today');
    assert.ok(t.data.record.check_out);
    const my = await c.get(`/api/attendance/my?month=${today().slice(0, 7)}`);
    assert.equal(my.data.days.find((d) => d.date === today()).code, 'P');
  });

  test('admin corrections are validated', async () => {
    const { employee } = await createEmployee(srv.base, admin, { date_of_joining: '2025-01-01' });
    const future = await admin.put('/api/admin/attendance', { employee_id: employee.id, date: addDays(today(), 3), status: 'present' });
    assert.equal(future.status, 400);
    const before = await admin.put('/api/admin/attendance', { employee_id: employee.id, date: '2024-12-31', status: 'present' });
    assert.equal(before.status, 400);
    const inverted = await admin.put('/api/admin/attendance', { employee_id: employee.id, date: '2025-02-03', check_in: '18:00', check_out: '09:00' });
    assert.equal(inverted.status, 400);
    const ok = await admin.put('/api/admin/attendance', { employee_id: employee.id, date: '2025-02-03', check_in: '09:30', check_out: '18:15', status: 'present' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.minutes, 525);
    const upd = await admin.put('/api/admin/attendance', { employee_id: employee.id, date: '2025-02-03', status: 'absent', check_in: '09:30' });
    assert.equal(upd.data.status, 'absent');
    assert.equal(upd.data.check_in, null);
    const del = await admin.del(`/api/admin/attendance/${upd.data.id}`);
    assert.equal(del.status, 200);
  });

  test('day view and monthly register', async () => {
    const d = await admin.get('/api/admin/attendance/day');
    assert.equal(d.status, 200);
    assert.ok(d.data.rows.length > 0);
    const reg = await admin.get('/api/admin/attendance/register?month=2025-02');
    assert.equal(reg.data.dates.length, 28);
    assert.equal((await admin.get('/api/admin/attendance/register?month=2025-13')).status, 400);
  });
});

describe('leave', () => {
  let emp;
  let types;
  before(async () => {
    emp = await createEmployee(srv.base, admin);
    types = (await admin.get('/api/leave-types')).data;
  });
  const type = (code) => types.find((t) => t.code === code).id;

  // A Mon–Fri week safely in the future (and within the current year if possible)
  function futureWeek(offsetWeeks = 0) {
    const mon = addDays(nextWeekday(addDays(today(), 7), 1), offsetWeeks * 7);
    return { mon, fri: addDays(mon, 4), sat: addDays(mon, 5), sun: addDays(mon, 6) };
  }

  test('leave days exclude weekends and holidays', async () => {
    const w = futureWeek(0);
    const calc = await emp.client.get(`/api/leaves/calc?start_date=${w.mon}&end_date=${w.sun}`);
    assert.equal(calc.data.days, 5);
    const h = await admin.post('/api/admin/holidays', { date: addDays(w.mon, 2), name: 'Test Festival' });
    assert.equal(h.status, 201);
    const calc2 = await emp.client.get(`/api/leaves/calc?start_date=${w.mon}&end_date=${w.sun}`);
    assert.equal(calc2.data.days, 4);
    const half = await emp.client.get(`/api/leaves/calc?start_date=${w.mon}&end_date=${w.mon}&half_day=1`);
    assert.equal(half.data.days, 0.5);
    await admin.del(`/api/admin/holidays/${h.data.id}`);
  });

  test('weekend-only request is rejected', async () => {
    const w = futureWeek(1);
    const r = await emp.client.post('/api/leaves', { leave_type_id: type('CL'), start_date: w.sat, end_date: w.sun });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /weekends or holidays/);
  });

  test('apply, overlap check, approve, balances', async () => {
    const w = futureWeek(2);
    if (w.mon.slice(0, 4) !== w.fri.slice(0, 4)) return; // skip around new year boundary
    const year = w.mon.slice(0, 4);
    const r = await emp.client.post('/api/leaves', { leave_type_id: type('CL'), start_date: w.mon, end_date: addDays(w.mon, 1), reason: 'Family function' });
    assert.equal(r.status, 201);
    assert.equal(r.data.status, 'pending');
    assert.equal(r.data.days, 2);
    const overlap = await emp.client.post('/api/leaves', { leave_type_id: type('SL'), start_date: addDays(w.mon, 1), end_date: addDays(w.mon, 2) });
    assert.equal(overlap.status, 400);
    assert.match(overlap.data.error, /overlap/);

    let bal = (await emp.client.get(`/api/leaves/balances?year=${year}`)).data.balances.find((b) => b.code === 'CL');
    assert.equal(bal.pending, 2);
    assert.equal(bal.available, 10);

    // employee cannot approve own leave
    assert.equal((await emp.client.post(`/api/admin/leaves/${r.data.id}/approve`)).status, 403);
    const pending = await admin.get('/api/admin/leaves?status=pending');
    assert.ok(pending.data.some((l) => l.id === r.data.id));
    const ap = await admin.post(`/api/admin/leaves/${r.data.id}/approve`, { review_note: 'Enjoy' });
    assert.equal(ap.data.status, 'approved');
    assert.equal((await admin.post(`/api/admin/leaves/${r.data.id}/reject`)).status, 409);

    bal = (await emp.client.get(`/api/leaves/balances?year=${year}`)).data.balances.find((b) => b.code === 'CL');
    assert.equal(bal.used, 2);
    assert.equal(bal.pending, 0);
    assert.equal(bal.available, 10);

    // future approved leave can be cancelled by the employee, restoring balance
    const cancel = await emp.client.post(`/api/leaves/${r.data.id}/cancel`);
    assert.equal(cancel.data.status, 'cancelled');
    bal = (await emp.client.get(`/api/leaves/balances?year=${year}`)).data.balances.find((b) => b.code === 'CL');
    assert.equal(bal.available, 12);
  });

  test('insufficient balance is rejected; unpaid leave has no limit', async () => {
    const w = futureWeek(3);
    const start = w.mon;
    const end = addDays(w.mon, 25); // ~4 weeks → >6 sick days
    if (start.slice(0, 4) !== end.slice(0, 4)) return;
    const r = await emp.client.post('/api/leaves', { leave_type_id: type('SL'), start_date: start, end_date: end });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /Insufficient/);
    const lwp = await emp.client.post('/api/leaves', { leave_type_id: type('LWP'), start_date: start, end_date: end });
    assert.equal(lwp.status, 201);
    await emp.client.post(`/api/leaves/${lwp.data.id}/cancel`);
  });

  test('balance adjustments add to entitlement', async () => {
    const year = Number(today().slice(0, 4));
    const r = await admin.post('/api/admin/leave-adjustments', { employee_id: emp.employee.id, leave_type_id: type('EL'), year, days: 3.5, reason: 'Carry forward' });
    assert.equal(r.status, 201);
    const bal = (await admin.get(`/api/leaves/balances?year=${year}&employee_id=${emp.employee.id}`)).data.balances.find((b) => b.code === 'EL');
    assert.equal(bal.entitled, 15.5);
    assert.equal((await admin.post('/api/admin/leave-adjustments', { employee_id: emp.employee.id, leave_type_id: type('LWP'), year, days: 2, reason: 'x' })).status, 400);
    assert.equal((await admin.del(`/api/admin/leave-adjustments/${r.data.id}`)).status, 200);
  });

  test('employee cannot view other employees balances', async () => {
    const other = await createEmployee(srv.base, admin);
    const r = await emp.client.get(`/api/leaves/balances?employee_id=${other.employee.id}`);
    assert.equal(r.status, 403);
  });

  test('rejected leave is reported with note; half day validation', async () => {
    const w = futureWeek(5);
    const bad = await emp.client.post('/api/leaves', { leave_type_id: type('CL'), start_date: w.mon, end_date: addDays(w.mon, 1), half_day: true });
    assert.equal(bad.status, 400);
    const r = await emp.client.post('/api/leaves', { leave_type_id: type('CL'), start_date: w.mon, half_day: true });
    assert.equal(r.status, 201);
    assert.equal(r.data.days, 0.5);
    const rej = await admin.post(`/api/admin/leaves/${r.data.id}/reject`, { review_note: 'Release week' });
    assert.equal(rej.data.status, 'rejected');
    assert.equal(rej.data.review_note, 'Release week');
  });

  test('admin leave is auto-approved', async () => {
    const w = futureWeek(6);
    const r = await admin.post('/api/leaves', { leave_type_id: type('CL'), start_date: w.mon });
    assert.equal(r.status, 201);
    assert.equal(r.data.status, 'approved');
  });

  test('leave types: cannot delete a used type', async () => {
    const r = await admin.del(`/api/admin/leave-types/${type('CL')}`);
    assert.equal(r.status, 409);
    const n = await admin.post('/api/admin/leave-types', { name: 'Comp Off', code: 'CO', annual_quota: 0, is_paid: true });
    assert.equal(n.status, 201);
    assert.equal((await admin.del(`/api/admin/leave-types/${n.data.id}`)).status, 200);
  });
});

describe('payroll & expenses', () => {
  // previous full month relative to today
  const prevMonth = () => {
    const [y, m] = today().slice(0, 7).split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  };
  let emp;
  let lwpType;
  before(async () => {
    emp = await createEmployee(srv.base, admin, { date_of_joining: '2024-01-01' });
    await admin.put(`/api/employees/${emp.employee.id}/salary`, {
      basic: 30000, hra: 15000, special_allowance: 5000, pf_applicable: true, professional_tax: 200,
    });
    lwpType = (await admin.get('/api/leave-types')).data.find((t) => t.code === 'LWP').id;
  });

  test('cannot generate payroll for a future month', async () => {
    const r = await admin.post('/api/admin/payroll/generate', { month: '2099-01' });
    assert.equal(r.status, 400);
  });

  test('payslip reflects unpaid leave, PF and reimbursements', async () => {
    const month = prevMonth();
    const { start, days: D } = monthRange(month);
    // two working days of unpaid leave in the previous month (recorded by admin)
    let d = start;
    while (![1, 2, 3, 4].includes(dow(d))) d = addDays(d, 1);
    const holidays = (await admin.get(`/api/holidays?year=${month.slice(0, 4)}`)).data.map((h) => h.date);
    while (holidays.includes(d) || holidays.includes(addDays(d, 1))) d = addDays(d, 7);
    const lv = await admin.post('/api/admin/leaves', { employee_id: emp.employee.id, leave_type_id: lwpType, start_date: d, end_date: addDays(d, 1) });
    assert.equal(lv.status, 201, JSON.stringify(lv.data));
    assert.equal(lv.data.days, 2);

    // an approved expense claim dated in that month
    const ex = await emp.client.post('/api/expenses', { date: start, category: 'Travel', amount: 750.5, description: 'Cab to client' });
    assert.equal(ex.status, 201);
    assert.equal((await emp.client.post('/api/expenses', { date: start, category: 'Nope', amount: 5, description: 'x' })).status, 400);
    assert.equal((await admin.post(`/api/admin/expenses/${ex.data.id}/approve`)).data.status, 'approved');

    const g = await admin.post('/api/admin/payroll/generate', { month });
    assert.equal(g.status, 200);
    assert.ok(g.data.generated >= 1);
    const list = await admin.get(`/api/admin/payroll?month=${month}`);
    const slip = list.data.rows.find((r) => r.employee.id === emp.employee.id).payslip;
    assert.equal(slip.status, 'draft');
    assert.equal(slip.lop_days, 2);
    assert.equal(slip.paid_days, D - 2);
    const ratio = (D - 2) / D;
    const r2 = (n) => Math.round(n * 100) / 100;
    assert.equal(slip.basic, r2(30000 * ratio));
    assert.equal(slip.hra, r2(15000 * ratio));
    assert.equal(slip.gross, r2(r2(30000 * ratio) + r2(15000 * ratio) + r2(5000 * ratio)));
    assert.equal(slip.pf, 1800);
    assert.equal(slip.professional_tax, 200);
    assert.equal(slip.reimbursement, 750.5);
    assert.equal(slip.net_pay, r2(slip.gross - 2000 + 750.5));

    // draft is invisible to the employee
    assert.equal((await emp.client.get(`/api/payslips/${slip.id}`)).status, 404);
    assert.equal((await emp.client.get('/api/payslips/my')).data.length, 0);

    // admin edits: bonus + TDS + LOP override survive regeneration
    const ed = await admin.put(`/api/admin/payslips/${slip.id}`, { bonus: 1000, tds: 500, lop_days: 1, note: 'Diwali bonus' });
    assert.equal(ed.status, 200);
    assert.equal(ed.data.lop_days, 1);
    assert.equal(ed.data.bonus, 1000);
    assert.equal(ed.data.tds, 500);
    await admin.post('/api/admin/payroll/generate', { month });
    const again = (await admin.get(`/api/admin/payroll?month=${month}`)).data.rows.find((r) => r.employee.id === emp.employee.id).payslip;
    assert.equal(again.bonus, 1000);
    assert.equal(again.tds, 500);
    assert.equal(again.lop_days, 1);
    assert.equal(again.note, 'Diwali bonus');
    assert.equal(again.paid_days, D - 1);

    // publish → visible to employee, expense marked paid, immutable
    const pub = await admin.post(`/api/admin/payslips/${slip.id}/publish`);
    assert.equal(pub.data.status, 'published');
    assert.equal((await admin.put(`/api/admin/payslips/${slip.id}`, { bonus: 5 })).status, 409);
    assert.equal((await admin.del(`/api/admin/payslips/${slip.id}`)).status, 409);
    const mine = await emp.client.get('/api/payslips/my');
    assert.equal(mine.data.length, 1);
    const detail = await emp.client.get(`/api/payslips/${slip.id}`);
    assert.equal(detail.status, 200);
    assert.match(detail.data.net_pay_words, /Rupees/);
    assert.equal(detail.data.expenses.length, 1);
    const exps = await emp.client.get('/api/expenses/my');
    assert.equal(exps.data.find((x) => x.id === ex.data.id).status, 'paid');

    // other employees cannot see it
    const other = await createEmployee(srv.base, admin);
    assert.equal((await other.client.get(`/api/payslips/${slip.id}`)).status, 404);

    // regenerate does not touch published slips
    const g2 = await admin.post('/api/admin/payroll/generate', { month, employee_ids: [emp.employee.id] });
    assert.equal(g2.data.skipped, 1);

    // unpublish → expense back to approved
    const un = await admin.post(`/api/admin/payslips/${slip.id}/unpublish`);
    assert.equal(un.data.status, 'draft');
    assert.equal((await emp.client.get('/api/expenses/my')).data.find((x) => x.id === ex.data.id).status, 'approved');
    // csv
    const csv = await admin.get(`/api/admin/reports/payroll.csv?month=${month}`, { raw: true });
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /Net Pay/);
  });

  test('mid-month joiner is paid only from joining date', async () => {
    const month = prevMonth();
    const { days: D } = monthRange(month);
    const j = await createEmployee(srv.base, admin, { date_of_joining: `${month}-15` });
    await admin.put(`/api/employees/${j.employee.id}/salary`, { basic: 31000 });
    await admin.post('/api/admin/payroll/generate', { month, employee_ids: [j.employee.id] });
    const slip = (await admin.get(`/api/admin/payroll?month=${month}`)).data.rows.find((r) => r.employee.id === j.employee.id).payslip;
    assert.equal(slip.lop_days, 14);
    assert.equal(slip.paid_days, D - 14);
    assert.equal(slip.basic, Math.round(31000 * ((D - 14) / D) * 100) / 100);
  });

  test('employees without a salary structure are skipped by payroll', async () => {
    const month = prevMonth();
    const n = await createEmployee(srv.base, admin, { date_of_joining: '2024-01-01' });
    const g = await admin.post('/api/admin/payroll/generate', { month, employee_ids: [n.employee.id] });
    assert.equal(g.data.generated, 0);
    assert.equal(g.data.no_salary, 1);
    const row = (await admin.get(`/api/admin/payroll?month=${month}`)).data.rows.find((r) => r.employee.id === n.employee.id);
    assert.equal(row.payslip, null);
  });

  test('expense workflow: reject, withdraw, mark paid', async () => {
    const a = await emp.client.post('/api/expenses', { date: today(), category: 'Food', amount: 200, description: 'Team lunch' });
    const rej = await admin.post(`/api/admin/expenses/${a.data.id}/reject`, { review_note: 'Not reimbursable' });
    assert.equal(rej.data.status, 'rejected');
    assert.equal((await emp.client.del(`/api/expenses/${a.data.id}`)).status, 400);
    const b = await emp.client.post('/api/expenses', { date: today(), category: 'Food', amount: 300, description: 'Snacks' });
    assert.equal((await emp.client.del(`/api/expenses/${b.data.id}`)).status, 200);
    const c = await emp.client.post('/api/expenses', { date: today(), category: 'Internet', amount: 999, description: 'Broadband' });
    assert.equal((await admin.post(`/api/admin/expenses/${c.data.id}/mark-paid`)).status, 409);
    await admin.post(`/api/admin/expenses/${c.data.id}/approve`);
    const paid = await admin.post(`/api/admin/expenses/${c.data.id}/mark-paid`);
    assert.equal(paid.data.status, 'paid');
    assert.equal((await emp.client.post('/api/expenses', { date: addDays(today(), 2), category: 'Food', amount: 10, description: 'x' })).status, 400);
  });
});

describe('admin tools', () => {
  test('holidays, announcements, departments, settings', async () => {
    const h = await admin.post('/api/admin/holidays', { date: '2030-01-26', name: 'Republic Day' });
    assert.equal(h.status, 201);
    assert.equal((await admin.post('/api/admin/holidays', { date: '2030-01-26', name: 'Dup' })).status, 409);
    const a = await admin.post('/api/admin/announcements', { title: 'Welcome', body: 'Hello team', pinned: true });
    assert.equal(a.status, 201);
    const list = await admin.get('/api/announcements');
    assert.equal(list.data[0].title, 'Welcome');
    const d = await admin.post('/api/admin/departments', { name: 'Design' });
    assert.equal(d.status, 201);
    assert.equal((await admin.post('/api/admin/departments', { name: 'design' })).status, 409);
    assert.equal((await admin.del(`/api/admin/departments/${d.data.id}`)).status, 200);
    const s = await admin.put('/api/admin/settings', { company_name: 'Acme Labs Pvt Ltd', working_days: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata' });
    assert.equal(s.data.company_name, 'Acme Labs Pvt Ltd');
    assert.equal(s.data.working_days, '1,2,3,4,5,6');
    assert.equal((await admin.put('/api/admin/settings', { timezone: 'Mars/Base' })).status, 400);
    assert.equal((await admin.put('/api/admin/settings', { working_days: [] })).status, 400);
    await admin.put('/api/admin/settings', { working_days: '1,2,3,4,5' });
  });

  test('dashboards', async () => {
    const r = await admin.get('/api/dashboard');
    assert.equal(r.status, 200);
    assert.ok(r.data.admin.headcount >= 2);
    assert.ok(Array.isArray(r.data.my_balances));
    const e = await createEmployee(srv.base, admin);
    const r2 = await e.client.get('/api/dashboard');
    assert.equal(r2.data.admin, undefined);
    const counts = await admin.get('/api/admin/counts');
    assert.equal(typeof counts.data.pending_leaves, 'number');
  });

  test('csv reports', async () => {
    for (const u of ['/api/admin/reports/employees.csv', '/api/admin/reports/attendance.csv?month=2025-02', '/api/admin/reports/leaves.csv?year=2026']) {
      const res = await admin.get(u, { raw: true });
      assert.equal(res.status, 200, u);
      assert.match(res.headers.get('content-type'), /text\/csv/);
    }
  });

  test('backup and restore round trip', async () => {
    const res = await admin.get('/api/admin/backup', { raw: true });
    assert.equal(res.status, 200);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(0, 15).toString(), 'SQLite format 3');
    // change something after the backup
    const tmp = await admin.post('/api/admin/departments', { name: 'Temp Dept After Backup' });
    assert.equal(tmp.status, 201);
    // invalid file rejected
    assert.equal((await admin.post('/api/admin/restore', Buffer.from('not a database at all, definitely not sqlite'.repeat(5)))).status, 400);
    const ok = await admin.post('/api/admin/restore', buf);
    assert.equal(ok.status, 200, JSON.stringify(ok.data));
    // sign in again (sessions table restored) and verify state rolled back
    const c = client(srv.base);
    assert.equal((await c.post('/api/auth/login', ADMIN)).status, 200);
    const depts = (await c.get('/api/departments')).data;
    assert.ok(!depts.some((d) => d.name === 'Temp Dept After Backup'));
    admin = c;
  });

  test('activity log records actions', async () => {
    const r = await admin.get('/api/admin/activity');
    assert.ok(r.data.length > 5);
    assert.ok(r.data.some((a) => a.action === 'employee.created'));
  });
});

describe('reporting managers', () => {
  let mgr;
  let rep1;
  let other;
  let cl;
  const leaveDay = () => nextWeekday(addDays(today(), 90), 3);

  test('assign a reporting manager; invalid lines are rejected', async () => {
    mgr = await createEmployee(srv.base, admin, { first_name: 'Maya', designation: 'Engineering Lead' });
    rep1 = await createEmployee(srv.base, admin, { first_name: 'Ravi', manager_id: mgr.employee.id });
    other = await createEmployee(srv.base, admin, { first_name: 'Omar' });
    assert.equal(rep1.employee.manager_id, mgr.employee.id);
    assert.equal(rep1.employee.manager_first_name, 'Maya');

    const me = (await mgr.client.get('/api/auth/me')).data.user;
    assert.equal(me.is_manager, true);
    const me2 = (await rep1.client.get('/api/auth/me')).data.user;
    assert.equal(me2.is_manager, false);
    assert.equal(me2.manager.first_name, 'Maya');

    // own manager / circular line / unknown manager
    assert.equal((await admin.put(`/api/employees/${mgr.employee.id}`, { manager_id: mgr.employee.id })).status, 400);
    const cyc = await admin.put(`/api/employees/${mgr.employee.id}`, { manager_id: rep1.employee.id });
    assert.equal(cyc.status, 400);
    assert.match(cyc.data.error, /circular/i);
    assert.equal((await admin.put(`/api/employees/${other.employee.id}`, { manager_id: 99999 })).status, 400);

    const detail = (await admin.get(`/api/employees/${mgr.employee.id}`)).data;
    assert.deepEqual(detail.direct_reports.map((p) => p.id), [rep1.employee.id]);
    const dir = (await other.client.get('/api/directory')).data.find((p) => p.id === rep1.employee.id);
    assert.equal(dir.manager_first_name, 'Maya');
    assert.equal(dir.bank_account, undefined);
  });

  test('only managers can use team endpoints', async () => {
    assert.equal((await other.client.get('/api/team/leaves')).status, 403);
    assert.equal((await other.client.get('/api/team/attendance/day')).status, 403);
    assert.equal((await other.client.get('/api/team/counts')).status, 403);
    assert.equal((await mgr.client.get('/api/admin/leaves')).status, 403);
  });

  test('manager approves a direct report but not anyone else', async () => {
    cl = (await admin.get('/api/leave-types')).data.find((t) => t.code === 'CL');
    const d = leaveDay();
    const mine = await rep1.client.post('/api/leaves', { leave_type_id: cl.id, start_date: d, end_date: d, reason: 'Family function' });
    assert.equal(mine.status, 201, JSON.stringify(mine.data));
    const notMine = await other.client.post('/api/leaves', { leave_type_id: cl.id, start_date: d, end_date: d, reason: 'Errand' });
    assert.equal(notMine.status, 201);

    const list = (await mgr.client.get('/api/team/leaves?status=pending')).data;
    assert.deepEqual(list.map((l) => l.id), [mine.data.id]);
    assert.equal((await mgr.client.get('/api/team/counts')).data.pending_leaves, 1);

    // team balance visible, others' not
    assert.equal((await mgr.client.get(`/api/leaves/balances?employee_id=${rep1.employee.id}`)).status, 200);
    assert.equal((await mgr.client.get(`/api/leaves/balances?employee_id=${other.employee.id}`)).status, 403);

    assert.equal((await mgr.client.post(`/api/team/leaves/${notMine.data.id}/approve`, {})).status, 404);
    const ok = await mgr.client.post(`/api/team/leaves/${mine.data.id}/approve`, { review_note: 'Enjoy' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.status, 'approved');
    assert.equal(ok.data.reviewer_first_name, 'Maya');
    assert.equal((await mgr.client.post(`/api/team/leaves/${mine.data.id}/reject`, {})).status, 409);

    // the employee sees who approved it
    const my = (await rep1.client.get('/api/leaves/my')).data.find((l) => l.id === mine.data.id);
    assert.equal(my.reviewer_first_name, 'Maya');
    // admin can still approve anybody
    const adm = await admin.post(`/api/admin/leaves/${notMine.data.id}/approve`, {});
    assert.equal(adm.data.reviewer_first_name, 'Asha');
    // the leave report shows the reviewer
    const csv = await (await admin.get(`/api/admin/reports/leaves.csv?year=${leaveDay().slice(0, 4)}`, { raw: true })).text();
    assert.match(csv, /Reviewed By/);
    assert.match(csv, /Maya/);
  });

  test('manager rejects with a note; team attendance is limited to reports', async () => {
    const d = addDays(leaveDay(), 7);
    const req = await rep1.client.post('/api/leaves', { leave_type_id: cl.id, start_date: d, end_date: d });
    const rej = await mgr.client.post(`/api/team/leaves/${req.data.id}/reject`, { review_note: 'Release week' });
    assert.equal(rej.data.status, 'rejected');
    assert.equal(rej.data.review_note, 'Release week');

    const day = (await mgr.client.get('/api/team/attendance/day')).data;
    assert.deepEqual(day.rows.map((r) => r.employee.id), [rep1.employee.id]);
    const reg = (await mgr.client.get('/api/team/attendance/register')).data;
    assert.deepEqual(reg.rows.map((r) => r.employee.id), [rep1.employee.id]);
    const dash = (await mgr.client.get('/api/dashboard')).data;
    assert.equal(dash.team.size, 1);
    assert.equal((await other.client.get('/api/dashboard')).data.team, undefined);
  });

  test('deactivating a manager moves their reports to the administrator', async () => {
    assert.equal((await admin.put(`/api/employees/${mgr.employee.id}`, { status: 'inactive' })).status, 200);
    const r = (await admin.get(`/api/employees/${rep1.employee.id}`)).data;
    assert.equal(r.manager_id, null);
    // an inactive person cannot be chosen as a manager
    assert.equal((await admin.put(`/api/employees/${other.employee.id}`, { manager_id: mgr.employee.id })).status, 400);
    const emps = (await admin.get('/api/employees/next-code')).status;
    assert.equal(emps, 200);
  });
});
