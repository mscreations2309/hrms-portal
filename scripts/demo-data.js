// Loads realistic demo data (5 employees with ~3 months of history) into an existing portal,
// or removes it again.
//
//   node scripts/demo-data.js                 add demo data   (DATA_DIR defaults to ./data)
//   node scripts/demo-data.js --remove        remove demo data
//
// Stop the portal before running this. A backup of the database is written to
// DATA_DIR/backups/ before anything is changed. Every demo employee uses an
// @cubnet-demo.in email address, which is how --remove finds them again.
import fs from 'node:fs';
import path from 'node:path';
import { openDb, closeDb, q, tx, getSettings, logActivity } from '../server/db.js';
import { validateLeaveRequest } from '../server/hr.js';
import { upsertDraft, publish } from '../server/routes/payroll.js';
import { hashPassword, eachDate, dayOfWeek, todayInTz, addDays, monthRange } from '../server/util.js';

const DATA_DIR = process.env.DATA_DIR || './data';
const DB = path.join(DATA_DIR, 'hrms.db');
const DOMAIN = '@cubnet-demo.in';
const PASSWORD = 'Demo@2026';
const REMOVE = process.argv.includes('--remove');

if (!fs.existsSync(DB)) {
  console.error(`No database found at ${DB}. Set DATA_DIR to your data folder.`);
  process.exit(1);
}
openDb(DB);

// ---------- backup first ----------
const backupDir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backupFile = path.join(backupDir, `before-demo-${REMOVE ? 'removal' : 'data'}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
q.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
console.log(`Backup written to ${backupFile}`);

const HOLIDAYS = [
  ['2026-10-02', 'Gandhi Jayanti', 0],
  ['2026-10-20', 'Dussehra', 0],
  ['2026-11-09', 'Diwali (observed)', 0],
  ['2026-11-24', 'Guru Nanak Jayanti', 1],
  ['2026-12-25', 'Christmas', 0],
];
const ANNOUNCEMENT_TITLES = ['Welcome to the Cubnet HR portal', 'Diwali celebrations', 'Year-end town hall on 19 December'];

if (REMOVE) {
  tx(() => {
    const ids = q.all('SELECT id FROM employees WHERE email LIKE ?', [`%${DOMAIN}`]).map((r) => r.id);
    for (const id of ids) {
      q.run('DELETE FROM activity_log WHERE actor_id = ?', [id]);
      q.run('UPDATE leave_requests SET reviewed_by = NULL WHERE reviewed_by = ?', [id]);
      q.run('UPDATE employees SET manager_id = NULL WHERE manager_id = ?', [id]);
    }
    for (const id of ids) q.run('DELETE FROM employees WHERE id = ?', [id]); // cascades to attendance, leave, payslips, expenses…
    for (const [d, n] of HOLIDAYS) q.run('DELETE FROM holidays WHERE date = ? AND name = ?', [d, n]);
    for (const t of ANNOUNCEMENT_TITLES) q.run('DELETE FROM announcements WHERE title = ?', [t]);
    q.run("DELETE FROM activity_log WHERE action = 'demo.loaded'");
    console.log(`Removed ${ids.length} demo employees and their history, demo holidays and announcements.`);
  });
  closeDb();
  process.exit(0);
}

if (q.get('SELECT 1 FROM employees WHERE email LIKE ?', [`%${DOMAIN}`])) {
  console.error('Demo data is already loaded. Run with --remove first if you want to reload it.');
  process.exit(1);
}
const admin = q.get("SELECT id FROM employees WHERE role = 'admin'");
if (!admin) {
  console.error('Complete the setup wizard first.');
  process.exit(1);
}

// deterministic pseudo-random numbers so the data is the same every time
let seed = 20260905;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));
const hhmm = (mins) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const ts = (d, time = '10:00') => new Date(`${d}T${time}:00+05:30`).toISOString();

const settings = getSettings();
const TODAY = todayInTz(settings.timezone);
const FROM = '2026-09-01';
const LAST_WORKDAY = addDays(TODAY, -1); // history up to yesterday
const dept = (name) => q.get('SELECT id FROM departments WHERE name = ?', [name])?.id ?? null;
const leaveType = (code) => q.get('SELECT * FROM leave_types WHERE code = ?', [code]);

const PEOPLE = [
  {
    key: 'rahul', first_name: 'Rahul', last_name: 'Verma', designation: 'Engineering Manager', dept: 'Engineering', doj: '2025-04-07',
    dob: '1988-07-19', gender: 'male', blood_group: 'B+', phone: '9845012345', address: '14, 2nd Cross, HSR Layout, Bengaluru 560102',
    emergency: ['Kavita Verma', '9845098765'], bank: ['HDFC Bank', '50100234567812', 'HDFC0000523'], pan: 'AKPPV4521R', uan: '101234567890',
    salary: { basic: 45000, hra: 22500, special_allowance: 22500, other_allowance: 0, pf_applicable: 1, professional_tax: 200, tds: 6500 },
  },
  {
    key: 'sneha', first_name: 'Sneha', last_name: 'Iyer', designation: 'Senior Software Engineer', dept: 'Engineering', doj: '2025-08-18', manager: 'rahul',
    dob: '1993-02-11', gender: 'female', blood_group: 'O+', phone: '9900123456', address: '302, Lakeview Apartments, Koramangala, Bengaluru 560034',
    emergency: ['R. Iyer', '9900654321'], bank: ['ICICI Bank', '003901567823', 'ICIC0000039'], pan: 'BQRPI7734K', uan: '101234567891',
    salary: { basic: 34000, hra: 17000, special_allowance: 17000, other_allowance: 0, pf_applicable: 1, professional_tax: 200, tds: 3200 },
  },
  {
    key: 'amit', first_name: 'Amit', last_name: 'Patel', designation: 'Frontend Developer', dept: 'Engineering', doj: '2026-02-02', manager: 'rahul',
    dob: '1998-12-14', gender: 'male', blood_group: 'A+', phone: '9725012233', address: '7, Shanti Nagar, BTM Layout, Bengaluru 560076',
    emergency: ['Mahesh Patel', '9725044556'], bank: ['State Bank of India', '38912345671', 'SBIN0001234'], pan: 'CDXPP2219M', uan: '101234567892',
    salary: { basic: 22500, hra: 11250, special_allowance: 11250, other_allowance: 0, pf_applicable: 1, professional_tax: 200, tds: 0 },
  },
  {
    key: 'pooja', first_name: 'Pooja', last_name: 'Reddy', designation: 'HR & Admin Executive', dept: 'Operations', doj: '2025-11-10',
    dob: '1996-05-27', gender: 'female', blood_group: 'AB+', phone: '9886077889', address: '51, 5th Main, Indiranagar, Bengaluru 560038',
    emergency: ['Srinivas Reddy', '9886011223'], bank: ['Axis Bank', '921010045678123', 'UTIB0000009'], pan: 'EFGPR8812C', uan: '',
    salary: { basic: 16500, hra: 8250, special_allowance: 7250, other_allowance: 1000, pf_applicable: 0, professional_tax: 200, tds: 0 },
  },
  {
    key: 'vikram', first_name: 'Vikram', last_name: 'Singh', designation: 'Business Development Executive', dept: 'Sales & Marketing', doj: '2026-09-14',
    dob: '1995-09-30', gender: 'male', blood_group: 'B-', phone: '9811234567', address: '22, Sector 4, Whitefield, Bengaluru 560066',
    emergency: ['Harpreet Singh', '9811765432'], bank: ['Kotak Mahindra Bank', '7612345890', 'KKBK0008042'], pan: 'GHJPS5567L', uan: '',
    salary: { basic: 19000, hra: 9500, special_allowance: 9500, other_allowance: 0, pf_applicable: 0, professional_tax: 200, tds: 0 },
  },
];

// Leave history: [person, type, start, end, halfDay, status, reason, reviewNote]
const LEAVES = [
  ['rahul', 'SL', '2026-09-17', '2026-09-17', false, 'approved', 'Fever', ''],
  ['rahul', 'EL', '2026-10-26', '2026-10-28', false, 'approved', 'Family trip to Coorg', 'Enjoy!'],
  ['sneha', 'CL', '2026-09-25', '2026-09-25', false, 'approved', 'Personal work', ''],
  ['sneha', 'CL', '2026-10-09', '2026-10-09', true, 'approved', 'Bank appointment in the morning', ''],
  ['sneha', 'SL', '2026-11-12', '2026-11-13', false, 'approved', 'Viral infection', 'Get well soon'],
  ['sneha', 'EL', '2026-12-21', '2026-12-24', false, 'pending', 'Year-end vacation with family', ''],
  ['amit', 'CL', '2026-10-05', '2026-10-05', false, 'approved', 'Sister\'s graduation', ''],
  ['amit', 'LWP', '2026-11-16', '2026-11-17', false, 'approved', 'Travelling home — out of paid leave plan', 'Approved as unpaid leave'],
  ['amit', 'CL', '2026-12-11', '2026-12-11', false, 'rejected', 'Personal', 'Release day — please pick another date'],
  ['amit', 'CL', '2026-12-31', '2026-12-31', false, 'pending', 'New Year\'s Eve travel', ''],
  ['pooja', 'CL', '2026-09-07', '2026-09-08', false, 'approved', 'Housewarming ceremony', ''],
  ['pooja', 'CL', '2026-10-16', '2026-10-16', false, 'cancelled', 'Personal', ''],
  ['pooja', 'EL', '2026-11-02', '2026-11-06', false, 'approved', 'Diwali at hometown (Hyderabad)', 'Happy Diwali!'],
  ['vikram', 'SL', '2026-10-13', '2026-10-13', false, 'approved', 'Migraine', ''],
  ['vikram', 'CL', '2026-11-27', '2026-11-27', true, 'approved', 'Vehicle registration at RTO', ''],
  ['vikram', 'CL', '2026-12-08', '2026-12-08', false, 'pending', 'Cousin\'s engagement', ''],
];

// Expense claims: [person, date, category, amount, description, status, reviewNote]
const EXPENSES = [
  ['rahul', '2026-09-22', 'Client Meeting', 3200, 'Lunch with Acme Retail team — project kickoff', 'approved', ''],
  ['rahul', '2026-11-18', 'Travel', 1450, 'Cab to and from client office, Manyata Tech Park', 'approved', ''],
  ['rahul', '2026-12-02', 'Internet', 999, 'Home broadband — November', 'pending', ''],
  ['sneha', '2026-10-07', 'Internet', 799, 'Home broadband — September', 'approved', ''],
  ['sneha', '2026-11-25', 'Office Supplies', 2350, 'Ergonomic keyboard', 'rejected', 'Please raise a purchase request with IT instead'],
  ['amit', '2026-09-29', 'Travel', 640, 'Auto fare for late-night release', 'approved', ''],
  ['amit', '2026-12-03', 'Food', 520, 'Dinner during release night', 'pending', ''],
  ['pooja', '2026-10-14', 'Office Supplies', 1875, 'Printer cartridges and stationery', 'approved', ''],
  ['pooja', '2026-11-20', 'Travel', 860, 'Courier and bank visits for statutory filings', 'approved', ''],
  ['vikram', '2026-10-21', 'Travel', 2780, 'Client visits — Whitefield and Electronic City', 'approved', ''],
  ['vikram', '2026-11-11', 'Client Meeting', 1640, 'Coffee meeting with prospect (Brightline Logistics)', 'approved', ''],
  ['vikram', '2026-11-30', 'Travel', 2100, 'Client visits — Hebbal and Yelahanka', 'approved', ''],
  ['vikram', '2026-12-04', 'Travel', 1320, 'Client demo at Marathahalli', 'approved', ''],
];

const ids = {};
tx(() => {
  // ---------- holidays & announcements ----------
  for (const [d, n, opt] of HOLIDAYS) q.run('INSERT OR IGNORE INTO holidays (date, name, optional) VALUES (?,?,?)', [d, n, opt]);
  const ann = [
    [ANNOUNCEMENT_TITLES[0], 'All attendance, leave, payslips and expense claims are now managed here. Please check in when you start work and apply for leave through the portal.', 1, '2026-09-01'],
    [ANNOUNCEMENT_TITLES[1], 'Diwali lunch and celebrations in the office on Friday, 6 November at 1 pm. The office is closed on Monday, 9 November.', 0, '2026-10-30'],
    [ANNOUNCEMENT_TITLES[2], 'Join us on Friday, 19 December at 4 pm for the year-end review and plans for 2027. Snacks provided!', 0, '2026-12-01'],
  ];
  for (const [t, b, pin, d] of ann) q.run('INSERT INTO announcements (title, body, pinned, created_by, created_at) VALUES (?,?,?,?,?)', [t, b, pin, admin.id, ts(d, '09:30')]);

  // ---------- employees ----------
  let codeNo = Math.max(1, ...q.all("SELECT emp_code FROM employees WHERE emp_code LIKE 'EMP%'").map((r) => Number(r.emp_code.slice(3)) || 0));
  for (const p of PEOPLE) {
    codeNo += 1;
    const info = q.run(
      `INSERT INTO employees (emp_code, first_name, last_name, email, phone, password_hash, role, status, must_change_password, department_id,
         designation, employment_type, date_of_joining, dob, gender, blood_group, address, emergency_contact_name, emergency_contact_phone,
         bank_name, bank_account, bank_ifsc, pan, uan, manager_id, last_login_at, created_at)
       VALUES (?,?,?,?,?,?,'employee','active',0,?,?,'full_time',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [`EMP${String(codeNo).padStart(3, '0')}`, p.first_name, p.last_name, `${p.first_name}.${p.last_name}`.toLowerCase() + DOMAIN, p.phone,
        hashPassword(PASSWORD), dept(p.dept), p.designation, p.doj, p.dob, p.gender, p.blood_group, p.address, p.emergency[0], p.emergency[1],
        p.bank[0], p.bank[1], p.bank[2], p.pan, p.uan, p.manager ? ids[p.manager] : null, ts(LAST_WORKDAY, '09:45'), ts(p.doj, '09:00')],
    );
    ids[p.key] = Number(info.lastInsertRowid);
    const s = p.salary;
    q.run(
      `INSERT INTO salary_structures (employee_id, basic, hra, special_allowance, other_allowance, pf_applicable, professional_tax, tds, other_deduction)
       VALUES (?,?,?,?,?,?,?,?,0)`,
      [ids[p.key], s.basic, s.hra, s.special_allowance, s.other_allowance, s.pf_applicable, s.professional_tax, s.tds],
    );
  }
  const byKey = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
  const reviewerFor = (key) => (byKey[key].manager ? ids[byKey[key].manager] : admin.id);

  // ---------- leave ----------
  const onLeave = new Map(); // `${id}|${date}` -> halfDay
  for (const [key, code, start, end, half, status, reason, note] of LEAVES) {
    const emp = q.get('SELECT * FROM employees WHERE id = ?', [ids[key]]);
    const type = leaveType(code);
    const { days } = validateLeaveRequest({ employee: emp, leaveTypeId: type.id, start, end, halfDay: half, allowPast: true });
    const applied = addDays(start, start <= TODAY ? -6 : -3);
    const reviewed = ['approved', 'rejected'].includes(status) ? ts(addDays(applied, 1), '11:15') : status === 'cancelled' ? ts(addDays(applied, 2), '16:00') : null;
    q.run(
      `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, half_day, days, reason, status, review_note, reviewed_at, reviewed_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [emp.id, type.id, start, end, half ? 1 : 0, days, reason, status, note, reviewed,
        ['approved', 'rejected'].includes(status) ? reviewerFor(key) : null, ts(applied, '18:20')],
    );
    if (status === 'approved') for (const d of eachDate(start, end)) onLeave.set(`${emp.id}|${d}`, half);
  }

  // ---------- attendance ----------
  const holidays = new Set(q.all('SELECT date FROM holidays').map((h) => h.date));
  const working = new Set(settings.working_days.split(',').map(Number));
  const special = {
    // one-off events that make the register look real
    [`amit|2026-10-22`]: { status: 'absent', note: 'No show — did not inform', admin: true },
    [`vikram|2026-11-19`]: { status: 'half_day', in: '10:05', out: '14:10', note: 'Left early — not feeling well', admin: true },
    [`sneha|2026-11-03`]: { in: '09:50', out: null, note: '' }, // forgot to check out
    [`pooja|2026-09-24`]: { in: '09:40', out: '18:30', note: 'Forgot to check in — confirmed with manager', admin: true },
  };
  for (const p of PEOPLE) {
    const id = ids[p.key];
    const from = p.doj > FROM ? p.doj : FROM;
    for (const d of eachDate(from, LAST_WORKDAY)) {
      if (!working.has(dayOfWeek(d)) || holidays.has(d)) continue;
      const leave = onLeave.get(`${id}|${d}`);
      if (leave === false) continue; // full-day leave: nothing to record
      const sp = special[`${p.key}|${d}`];
      const wfh = !leave && (dayOfWeek(d) === 5 ? rand() < 0.45 : rand() < 0.12);
      let checkIn = hhmm(between(9 * 60 + 35, 10 * 60 + 20));
      let checkOut = hhmm(between(18 * 60 + 10, 19 * 60 + 40));
      if (leave === true) {
        checkIn = hhmm(between(13 * 60 + 50, 14 * 60 + 15)); // morning off
        checkOut = hhmm(between(18 * 60 + 30, 19 * 60 + 10));
      }
      if (!sp && !leave && rand() < 0.05) checkIn = hhmm(between(10 * 60 + 25, 11 * 60 + 5)); // the odd late day
      const status = sp?.status || 'present';
      q.run(
        `INSERT INTO attendance (employee_id, date, check_in, check_out, status, work_mode, note, edited_by_admin) VALUES (?,?,?,?,?,?,?,?)`,
        [id, d, status === 'absent' ? null : sp?.in ?? checkIn, status === 'absent' ? null : sp && 'out' in sp ? sp.out : checkOut,
          status, wfh ? 'wfh' : 'office', sp?.note ?? '', sp?.admin ? 1 : 0],
      );
    }
  }

  // ---------- expense claims ----------
  for (const [key, d, cat, amount, desc, status, note] of EXPENSES) {
    q.run(
      `INSERT INTO expenses (employee_id, date, category, amount, description, status, review_note, reviewed_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [ids[key], d, cat, amount, desc, status, note, status === 'pending' ? null : ts(addDays(d, 2), '12:00'), ts(addDays(d, 1), '19:00')],
    );
  }

  // ---------- payroll: September, October, November (published) ----------
  for (const month of ['2026-09', '2026-10', '2026-11']) {
    const { end } = monthRange(month);
    for (const p of PEOPLE) {
      const emp = q.get('SELECT id, date_of_joining, date_of_exit FROM employees WHERE id = ?', [ids[p.key]]);
      if (emp.date_of_joining > end) continue;
      const overrides = month === '2026-10' ? { bonus: p.key === 'vikram' ? 2500 : 5000, note: 'Includes Diwali bonus' } : null;
      const { payslip } = upsertDraft(emp, month, overrides);
      publish(payslip.id);
      const payDay = addDays(end, 1);
      q.run('UPDATE payslips SET generated_at = ?, published_at = ? WHERE id = ?', [ts(end, '17:00'), ts(payDay, '10:00'), payslip.id]);
    }
  }
  logActivity(admin.id, 'demo.loaded', '5 demo employees with history since 1 Sep 2026');
});

const count = (t) => q.get(`SELECT COUNT(*) AS n FROM ${t}`).n;
console.log('Demo data loaded:');
console.log(`  employees ${count('employees')} · attendance ${count('attendance')} · leave requests ${count('leave_requests')} · expenses ${count('expenses')} · payslips ${count('payslips')}`);
for (const p of PEOPLE) console.log(`  ${p.first_name} ${p.last_name}: ${`${p.first_name}.${p.last_name}`.toLowerCase()}${DOMAIN} / ${PASSWORD}`);
closeDb();
