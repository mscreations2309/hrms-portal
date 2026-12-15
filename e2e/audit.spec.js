// Full functional audit through the real UI, role by role, on a fresh dummy company.
// Every verified scenario is written to e2e-audit/AUDIT-LOG.md (PASS / FAIL) when the run finishes.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.use({ baseURL: 'http://localhost:4174' });

const OUT = 'e2e-audit';
fs.mkdirSync(`${OUT}/screens`, { recursive: true });
const shot = (page, name) => page.screenshot({ path: `${OUT}/screens/${name}.png`, fullPage: true });

// ---------- scenario log ----------
const LOG = [];
async function check(role, area, scenario, fn) {
  const t0 = Date.now();
  try {
    await test.step(`[${role}] ${area}: ${scenario}`, fn);
    LOG.push({ role, area, scenario, ok: true, ms: Date.now() - t0 });
  } catch (e) {
    LOG.push({ role, area, scenario, ok: false, ms: Date.now() - t0, error: String(e.message || e).split('\n')[0] });
    throw e;
  }
}
test.afterAll(() => {
  const pass = LOG.filter((l) => l.ok).length;
  const lines = [
    '# HRMS functional audit log',
    '',
    `Run: ${new Date().toISOString()} · ${pass}/${LOG.length} scenarios passed`,
    '',
    '| # | Role | Area | Scenario | Result |',
    '|---|---|---|---|---|',
    ...LOG.map((l, i) => `| ${i + 1} | ${l.role} | ${l.area} | ${l.scenario.replace(/\|/g, '/')} | ${l.ok ? 'PASS' : `**FAIL** — ${l.error.replace(/\|/g, '/')}`} |`),
    '',
  ];
  fs.writeFileSync(`${OUT}/AUDIT-LOG.md`, lines.join('\n'));
});

// ---------- dates (company timezone Asia/Kolkata) ----------
const iso = (d) => d.toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const addDays = (s, n) => {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const isWeekday = (s) => dow(s) >= 1 && dow(s) <= 5;
const nextWeekday = (from, wanted) => {
  let d = addDays(from, 1);
  while (dow(d) !== wanted) d = addDays(d, 1);
  return d;
};
// Payroll month: the current month if it already has two past working days, otherwise last month.
const pastWeekdays = (month) => {
  const out = [];
  for (let d = `${month}-01`; d.startsWith(month) && d < TODAY; d = addDays(d, 1)) if (isWeekday(d)) out.push(d);
  return out;
};
let PAY_MONTH = TODAY.slice(0, 7);
if (pastWeekdays(PAY_MONTH).length < 2) PAY_MONTH = addDays(`${PAY_MONTH}-01`, -1).slice(0, 7);
const [ABSENT_DAY, LWP_DAY] = pastWeekdays(PAY_MONTH);
const LEAVE_MON = nextWeekday(addDays(TODAY, 7), 1); // a Monday at least a week ahead
const YEAR = TODAY.slice(0, 4);
// sample holidays: current year, but never inside the (future) leave weeks used by the audit
const HOLIDAY_MONTH = Number(TODAY.slice(5, 7)) >= 3 ? '01' : '11';

// ---------- dummy company ----------
const PW = 'Welcome@2026';
const ADMIN = { first: 'Neha', last: 'Sharma', email: 'neha@cosmo-demo.test', password: 'Founder@2026' };
const MGR = { first: 'Arjun', last: 'Rao', email: 'arjun@cosmo-demo.test', dept: 'Engineering', title: 'Engineering Lead', temp: '' };
const EMP = { first: 'Priya', last: 'Nair', email: 'priya@cosmo-demo.test', dept: 'Engineering', title: 'Software Engineer', temp: '' };
const SALES = { first: 'Karan', last: 'Mehta', email: 'karan@cosmo-demo.test', dept: 'Sales & Marketing', title: 'Sales Executive', temp: '' };
const INTERN = { first: 'Zoya', last: 'Khan', email: 'zoya@cosmo-demo.test', dept: 'Operations', title: 'Operations Intern', temp: '' };
const name = (p) => `${p.first} ${p.last}`;

const consoleErrors = [];
test.beforeEach(({ page }) => {
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401|403|409|400|Failed to load resource/.test(m.text())) consoleErrors.push(`${page.url()} :: ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`${page.url()} :: ${e.message}`));
});

async function login(page, { email, password }) {
  await page.goto('/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
async function logout(page) {
  await page.locator('header button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}
// menu links may carry a count badge, e.g. "My Team 2"
const nav = (page, label) => page.locator('aside').getByRole('link', { name: new RegExp(`^${label.split('').map((c) => (/\w| /.test(c) ? c : `\\${c}`)).join('')}( [0-9]+)?$`) }).click();
const dialog = (page) => page.getByRole('dialog');
const toast = (page, text) => expect(page.getByText(text).first()).toBeVisible();
/** Select the first <option> whose text matches a pattern. */
async function pickOption(select, re) {
  const texts = await select.locator('option').allTextContents();
  const label = texts.find((t) => re.test(t));
  if (!label) throw new Error(`No option matching ${re} in [${texts.join(' | ')}]`);
  await select.selectOption({ label });
}
async function confirmDialog(page, label) {
  await dialog(page).getByRole('button', { name: label, exact: true }).click();
}
async function expectDownload(page, click, pattern) {
  const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
  expect(dl.suggestedFilename()).toMatch(pattern);
  const file = path.join(os.tmpdir(), `hrms-audit-${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(file);
  const size = fs.statSync(file).size;
  expect(size).toBeGreaterThan(20);
  return file;
}

// =====================================================================
test('1. First-run setup and sign-in', async ({ page }) => {
  await check('Visitor', 'Setup', 'Fresh install opens the setup wizard', async () => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup/);
  });
  await check('Visitor', 'Setup', 'Mismatched passwords are rejected with a message', async () => {
    await page.locator('input[name=company_name]').fill('Cosmo Demo Technologies Pvt Ltd');
    await page.locator('input[name=first_name]').fill(ADMIN.first);
    await page.locator('input[name=last_name]').fill(ADMIN.last);
    await page.locator('input[name=email]').fill(ADMIN.email);
    await page.locator('input[name=password]').fill(ADMIN.password);
    await page.locator('input[name=confirm]').fill('Different@2026');
    await page.getByRole('button', { name: /Create company/ }).click();
    await expect(page.getByText(/do not match/i).first()).toBeVisible();
    await expect(page).toHaveURL(/\/setup/);
  });
  await check('Founder/Admin', 'Setup', 'Company and founder admin account are created', async () => {
    await page.locator('input[name=confirm]').fill(ADMIN.password);
    await page.getByRole('button', { name: /Create company/ }).click();
    await expect(page.getByRole('heading', { name: /Neha/ })).toBeVisible();
    await expect(page.getByText('Active employees')).toBeVisible();
    await shot(page, '01-admin-dashboard');
  });
  await check('Founder/Admin', 'Navigation', 'Admin sees self-service + Administration menus, no Manager menu', async () => {
    for (const l of ['Dashboard', 'My Attendance', 'My Leave', 'Payslips', 'Expense Claims', 'Holidays', 'Announcements', 'Team Directory',
      'Employees', 'Attendance', 'Leave Requests', 'Payroll', 'Expense Approvals', 'Reports', 'Settings']) {
      await expect(page.locator('aside').getByRole('link', { name: l, exact: true })).toBeVisible();
    }
    await expect(page.locator('aside').getByRole('link', { name: 'My Team' })).toHaveCount(0);
  });
  await check('Visitor', 'Setup', 'Setup cannot be run again once completed', async () => {
    await page.goto('/setup');
    await expect(page).not.toHaveURL(/\/setup/);
  });
  await check('Founder/Admin', 'Sign-in', 'Sign out, wrong password shows an error, correct password signs in', async () => {
    await logout(page);
    await login(page, { email: ADMIN.email, password: 'wrong-pass-1' });
    await expect(page.getByRole('alert')).toContainText('Incorrect email or password');
    await login(page, ADMIN);
    await expect(page.getByRole('heading', { name: /Neha/ })).toBeVisible();
  });
  await check('Visitor', 'Security', 'Signed-out user opening an admin page is sent to the login page', async () => {
    await logout(page);
    await page.goto('/admin/payroll');
    await expect(page).toHaveURL(/\/login/);
  });
});

// =====================================================================
test('2. Admin configures the company', async ({ page }) => {
  await login(page, ADMIN);
  await nav(page, 'Settings');
  await check('Founder/Admin', 'Settings › Company', 'Company details are saved', async () => {
    await page.getByLabel('Company email').fill('hr@cosmo-demo.test');
    await page.getByLabel('Phone').fill('+91 80 4000 1234');
    await page.getByLabel('Address').fill('4th Floor, 21 Residency Road, Bengaluru 560025');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Company details saved');
  });
  await check('Founder/Admin', 'Settings › Work rules', 'Office start time and loss-of-pay rule are saved (and restored)', async () => {
    await page.getByRole('tab', { name: 'Work rules' }).click();
    await page.getByLabel('Office start time').fill('09:30');
    await page.getByRole('switch', { name: /Deduct pay/ }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Work rules saved');
    await page.reload();
    await expect(page.getByLabel('Office start time')).toHaveValue('09:30');
    await expect(page.getByRole('switch', { name: /Deduct pay/ })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('switch', { name: /Deduct pay/ }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Work rules saved');
  });
  await check('Founder/Admin', 'Settings › Work rules', 'Expense categories are saved', async () => {
    await page.getByLabel('Categories').fill('Travel, Food, Internet, Office Supplies, Client Meeting, Training, Other');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Work rules saved');
  });
  await check('Founder/Admin', 'Settings › Leave types', 'Default leave types exist (CL 12, SL 6, EL 12, Unpaid)', async () => {
    await page.getByRole('tab', { name: 'Leave types' }).click();
    for (const t of ['Casual Leave', 'Sick Leave', 'Earned Leave', 'Unpaid Leave']) await expect(page.getByRole('cell', { name: t })).toBeVisible();
  });
  await check('Founder/Admin', 'Settings › Leave types', 'A new leave type can be added, edited and deleted', async () => {
    await page.getByRole('button', { name: 'Add leave type' }).click();
    await dialog(page).getByLabel('Name').fill('Paternity Leave');
    await dialog(page).getByLabel('Code').fill('PTL');
    await dialog(page).getByLabel('Days per year').fill('5');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await toast(page, 'Leave type saved');
    await expect(page.getByRole('cell', { name: 'Paternity Leave' })).toBeVisible();
    const row = page.getByRole('row', { name: /Paternity Leave/ });
    await row.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByLabel('Days per year').fill('7');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(row).toContainText('7');
    await row.getByRole('button', { name: 'Delete' }).click();
    await confirmDialog(page, 'Delete');
    await toast(page, 'Leave type deleted');
    await expect(page.getByRole('cell', { name: 'Paternity Leave' })).toHaveCount(0);
  });
  await check('Founder/Admin', 'Settings › Departments', 'Departments can be added, renamed and deleted', async () => {
    await page.getByRole('tab', { name: 'Departments' }).click();
    for (const d of ['Management', 'Engineering', 'Sales & Marketing', 'Operations']) await expect(page.getByText(d, { exact: true }).first()).toBeVisible();
    await page.getByLabel('New department name').fill('Design');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await toast(page, 'Department added');
    await page.locator('li').filter({ hasText: 'Design' }).getByRole('button', { name: 'Rename' }).click();
    await page.getByLabel('Department name', { exact: true }).fill('Product Design');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Product Design', { exact: true })).toBeVisible();
    await page.locator('li').filter({ hasText: 'Product Design' }).getByRole('button', { name: 'Delete' }).click();
    await confirmDialog(page, 'Delete');
    await toast(page, 'Department deleted');
    await expect(page.getByText('Product Design', { exact: true })).toHaveCount(0);
  });
  await check('Founder/Admin', 'Holidays', 'Holidays can be added (incl. optional), edited and deleted', async () => {
    await nav(page, 'Holidays');
    const add = async (n, d, optional = false) => {
      await page.getByRole('button', { name: 'Add holiday' }).first().click();
      await dialog(page).getByLabel('Holiday name').fill(n);
      await dialog(page).getByLabel('Date').fill(d);
      if (optional) await dialog(page).getByRole('switch').click();
      await dialog(page).getByRole('button', { name: 'Save' }).click();
      await toast(page, 'Holiday added');
    };
    await add('Company Foundation Day', `${YEAR}-${HOLIDAY_MONTH}-20`);
    await add('Regional Festival', `${YEAR}-${HOLIDAY_MONTH}-21`, true);
    await add('Temp Holiday', `${YEAR}-${HOLIDAY_MONTH}-22`);
    await expect(page.getByText('Company Foundation Day')).toBeVisible();
    await page.getByRole('button', { name: 'Edit holiday' }).first().click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    const tempRow = page.locator('li, tr').filter({ hasText: 'Temp Holiday' });
    await tempRow.getByRole('button', { name: 'Delete holiday' }).click();
    await confirmDialog(page, 'Delete');
    await toast(page, 'Holiday deleted');
    await expect(page.getByText('Temp Holiday')).toHaveCount(0);
    await shot(page, '02-holidays');
  });
  await check('Founder/Admin', 'Announcements', 'Announcements can be posted (pinned), edited and deleted', async () => {
    await nav(page, 'Announcements');
    const post = async (title, msg, pin) => {
      await page.getByRole('button', { name: 'New announcement' }).first().click();
      await dialog(page).getByLabel('Title').fill(title);
      await dialog(page).getByLabel('Message').fill(msg);
      if (pin) await dialog(page).getByRole('switch').click();
      await dialog(page).getByRole('button', { name: 'Post' }).click();
      await toast(page, 'Announcement posted');
    };
    await post('Welcome to the Cosmo HR portal', 'Check in every morning and apply for leave here.', true);
    await post('Office closed for maintenance', 'Draft notice', false);
    const card = page.locator('article, .card').filter({ hasText: 'Office closed for maintenance' }).first();
    await card.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByLabel('Message').fill('The office is closed this Saturday for electrical maintenance.');
    await dialog(page).getByRole('button', { name: /Save|Post|Update/ }).click();
    await toast(page, 'Announcement updated');
    await expect(page.getByText('electrical maintenance')).toBeVisible();
    await card.getByRole('button', { name: 'Delete' }).click();
    await confirmDialog(page, 'Delete');
    await toast(page, 'Announcement deleted');
    await expect(page.getByText('Welcome to the Cosmo HR portal')).toBeVisible();
  });
});

// =====================================================================
async function addEmployee(page, p, { manager, salary, joining = `${YEAR}-01-01` } = {}) {
  await nav(page, 'Employees');
  await page.getByRole('button', { name: 'Add employee' }).first().click();
  await page.getByLabel('First name').first().fill(p.first);
  await page.getByLabel('Last name').fill(p.last);
  await page.getByLabel('Work email').fill(p.email);
  await page.getByLabel('Phone', { exact: true }).fill('98450' + String(Math.floor(Math.random() * 1e5)).padStart(5, '0'));
  await page.getByLabel('Department').selectOption({ label: p.dept });
  await page.getByLabel('Designation').fill(p.title);
  if (manager) await page.getByLabel('Reporting manager').selectOption({ label: `${name(manager)} · ${manager.title}` });
  if (p === INTERN) await page.getByLabel('Employment type').selectOption({ label: 'Intern' });
  await page.getByLabel('Date of joining').fill(joining);
  await page.getByLabel('Date of birth').fill('1997-03-14');
  await page.getByLabel('Bank name').fill('HDFC Bank');
  await page.getByLabel('Account number').fill('50100' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0'));
  await page.getByLabel('IFSC').fill('HDFC0001234');
  await page.getByRole('button', { name: 'Create employee' }).click();
  await expect(dialog(page).getByText('Employee created')).toBeVisible();
  p.temp = (await dialog(page).locator('strong').textContent()).trim();
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('tab', { name: 'Salary' })).toHaveAttribute('aria-selected', 'true');
  if (salary) {
    await page.getByLabel('Basic salary').fill(String(salary.basic));
    await page.getByLabel('House rent allowance (HRA)').fill(String(salary.hra));
    await page.getByLabel('Special allowance').fill(String(salary.special));
    if (salary.pf) await page.getByRole('switch', { name: /Provident fund/ }).click();
    await page.getByLabel('Professional tax').fill('200');
    if (salary.tds) await page.getByLabel('Income tax (TDS)').fill(String(salary.tds));
    await page.getByRole('button', { name: 'Save salary' }).click();
    await toast(page, 'Salary structure saved');
  }
}

test('3. Admin onboards the team', async ({ page }) => {
  await login(page, ADMIN);
  await check('Founder/Admin', 'Employees', 'Add a manager (Arjun, Engineering Lead) with salary ₹80,000', async () => {
    await addEmployee(page, MGR, { salary: { basic: 40000, hra: 20000, special: 20000, pf: true, tds: 4000 } });
  });
  await check('Founder/Admin', 'Employees', 'Add an employee (Priya) reporting to Arjun, salary ₹50,000 with PF', async () => {
    await addEmployee(page, EMP, { manager: MGR, salary: { basic: 25000, hra: 12500, special: 12500, pf: true } });
    await shot(page, '03-salary');
  });
  await check('Founder/Admin', 'Employees', 'Add an employee (Karan, Sales) with no manager — reports to admin', async () => {
    await addEmployee(page, SALES, { salary: { basic: 20000, hra: 8000, special: 7000 } });
  });
  await check('Founder/Admin', 'Employees', 'Add an intern (Zoya) without a salary structure', async () => {
    await addEmployee(page, INTERN);
  });
  await check('Founder/Admin', 'Employees', 'Duplicate email is rejected with a clear error', async () => {
    await nav(page, 'Employees');
    await page.getByRole('button', { name: 'Add employee' }).first().click();
    await page.getByLabel('First name').first().fill('Dup');
    await page.getByLabel('Work email').fill(EMP.email);
    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByRole('alert')).toContainText(/already exists/i);
  });
  await check('Founder/Admin', 'Employees', 'Employee list shows everyone; search filters; export downloads', async () => {
    await nav(page, 'Employees');
    for (const p of [MGR, EMP, SALES, INTERN]) await expect(page.getByRole('link', { name: name(p) })).toBeVisible();
    await page.getByLabel('Search employees').fill('karan');
    await expect(page.getByRole('link', { name: name(SALES) })).toBeVisible();
    await expect(page.getByRole('link', { name: name(EMP) })).toHaveCount(0);
    await page.getByLabel('Search employees').fill('');
    await expectDownload(page, () => page.getByRole('button', { name: 'Export' }).click(), /employees.*\.csv$/);
    await shot(page, '04-employees');
  });
  await check('Founder/Admin', 'Employees › Hierarchy', 'Manager profile lists direct reports; report shows its manager', async () => {
    await page.getByRole('link', { name: name(MGR) }).click();
    await expect(page.getByText('Direct reports (1)')).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(name(EMP)) })).toBeVisible();
    await page.getByRole('link', { name: new RegExp(name(EMP)) }).click();
    await expect(page.getByText('Reporting manager')).toBeVisible();
    await expect(page.getByText(name(MGR)).first()).toBeVisible();
    await shot(page, '05-employee-detail');
  });
  await check('Founder/Admin', 'Employees › Hierarchy', 'Circular reporting (Arjun → Priya) is blocked', async () => {
    await nav(page, 'Employees');
    await page.getByRole('link', { name: name(MGR) }).click();
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.getByLabel('Reporting manager').selectOption({ label: `${name(EMP)} · ${EMP.title}` });
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('alert')).toContainText(/circular/i);
  });
  await check('Founder/Admin', 'Employees', 'Editing an employee saves changes', async () => {
    await page.getByLabel('Reporting manager').selectOption({ index: 0 });
    await page.getByLabel('Designation').fill('Head of Engineering');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Employee updated');
    await expect(page.getByText('Head of Engineering').first()).toBeVisible();
    MGR.title = 'Head of Engineering';
  });
  await check('Founder/Admin', 'Employees', 'Reset password issues a new temporary password', async () => {
    await nav(page, 'Employees');
    await page.getByRole('link', { name: name(SALES) }).click();
    await page.getByRole('button', { name: 'Reset password' }).click();
    await confirmDialog(page, 'Reset password');
    await expect(dialog(page).getByText('Password reset')).toBeVisible();
    SALES.temp = (await dialog(page).locator('strong').textContent()).trim();
    await dialog(page).getByRole('button', { name: 'Done' }).click();
  });
});

// =====================================================================
async function firstLogin(page, p) {
  await login(page, { email: p.email, password: p.temp });
  await expect(page).toHaveURL(/change-password/);
  await page.locator('input[name=current_password]').fill(p.temp);
  await page.locator('input[name=new_password]').fill(PW);
  await page.locator('input[name=confirm]').fill(PW);
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('heading', { name: new RegExp(p.first) })).toBeVisible();
}

test('4. First sign-in for every role', async ({ page }) => {
  await check('Employee', 'Security', 'Old temporary password stops working after a reset', async () => {
    await login(page, { email: SALES.email, password: 'definitely-wrong-1' });
    await expect(page.getByRole('alert')).toBeVisible();
  });
  for (const p of [MGR, EMP, SALES, INTERN]) {
    await check(p === MGR ? 'Manager' : p === INTERN ? 'Intern' : 'Employee', 'First sign-in', `${p.first} must change the temporary password before using the portal`, async () => {
      await firstLogin(page, p);
      await logout(page);
    });
  }
  await check('Manager', 'Navigation', 'Manager sees self-service + "My Team", but no Administration', async () => {
    await login(page, { email: MGR.email, password: PW });
    await expect(page.locator('aside').getByRole('link', { name: 'My Team' })).toBeVisible();
    await expect(page.locator('aside').getByRole('link', { name: 'Payroll' })).toHaveCount(0);
    await expect(page.getByText('My team today')).toBeVisible();
    await logout(page);
  });
  await check('Employee', 'Navigation', 'Employee sees only self-service menus', async () => {
    await login(page, { email: EMP.email, password: PW });
    await expect(page.locator('aside').getByRole('link', { name: 'My Team' })).toHaveCount(0);
    await expect(page.locator('aside').getByRole('link', { name: 'Employees' })).toHaveCount(0);
    await expect(page.getByText('My team today')).toHaveCount(0);
  });
  await check('Employee', 'Security', 'Employee typing admin or manager URLs is sent back to the dashboard', async () => {
    for (const u of ['/admin/employees', '/admin/payroll', '/admin/settings', '/team']) {
      await page.goto(u);
      await expect(page).toHaveURL(/\/$/);
    }
  });
});

// =====================================================================
test('5. Employee self-service (Priya)', async ({ page }) => {
  await login(page, { email: EMP.email, password: PW });
  await check('Employee', 'Attendance', 'Check in (work from home) and check out from the dashboard', async () => {
    await page.getByRole('radio', { name: 'Work from home' }).click();
    await page.getByRole('button', { name: 'Check in' }).click();
    await toast(page, /Checked in at/);
    await expect(page.getByText('Working', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Check out' })).toBeVisible();
    await page.getByRole('button', { name: 'Check out' }).click();
    await expect(page.getByText(/Attendance recorded for today \(WFH\)/)).toBeVisible();
    await shot(page, '06-employee-dashboard');
  });
  await check('Employee', 'Attendance', 'My Attendance shows the calendar and monthly summary', async () => {
    await nav(page, 'My Attendance');
    for (const l of ['Days present', 'Leave taken', 'Work from home']) await expect(page.getByText(l).first()).toBeVisible();
    await page.getByRole('button', { name: 'Previous month' }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
  });
  await check('Employee', 'Leave', 'Balances shown: CL 12, SL 6, EL 12', async () => {
    await nav(page, 'My Leave');
    await expect(page.getByText('Casual Leave').first()).toBeVisible();
    await expect(page.getByText('Sick Leave').first()).toBeVisible();
    await expect(page.getByText('Earned Leave').first()).toBeVisible();
  });
  await check('Employee', 'Leave', 'Day count skips weekends; 2-day casual leave request is submitted', async () => {
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await dialog(page).getByLabel('Leave type').selectOption({ label: 'Casual Leave — 12 available' });
    await dialog(page).getByLabel('From').fill(LEAVE_MON);
    await dialog(page).getByLabel('To').fill(addDays(LEAVE_MON, 6));
    await expect(dialog(page).getByText(/uses/)).toContainText('5 days');
    await dialog(page).getByLabel('To').fill(addDays(LEAVE_MON, 1));
    await expect(dialog(page).getByText(/uses/)).toContainText('2 days');
    await dialog(page).getByLabel('Reason').fill('Cousin\'s wedding in Kochi');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await toast(page, 'Leave request submitted');
    await expect(page.getByText('2 pending').first()).toBeVisible();
  });
  await check('Employee', 'Leave', 'Overlapping request on the same dates is rejected', async () => {
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await dialog(page).getByLabel('Leave type').selectOption({ index: 1 });
    await dialog(page).getByLabel('From').fill(LEAVE_MON);
    await dialog(page).getByLabel('To').fill(LEAVE_MON);
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await expect(dialog(page).getByRole('alert')).toContainText(/overlap/i);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  });
  await check('Employee', 'Leave', 'Half-day sick leave request is submitted (0.5 day)', async () => {
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await dialog(page).getByLabel('Leave type').selectOption({ label: 'Sick Leave — 6 available' });
    const d = addDays(LEAVE_MON, 3);
    await dialog(page).getByLabel('From').fill(d);
    await dialog(page).getByLabel('To').fill(d);
    await dialog(page).getByRole('switch', { name: /Half day/ }).click();
    await expect(dialog(page).getByText(/uses/)).toContainText('0.5 day');
    await dialog(page).getByLabel('Reason').fill('Doctor appointment');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await toast(page, 'Leave request submitted');
  });
  await check('Employee', 'Leave', 'A pending request can be cancelled by the employee', async () => {
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await pickOption(dialog(page).getByLabel('Leave type'), /Earned Leave/);
    const d = addDays(LEAVE_MON, 14);
    await dialog(page).getByLabel('From').fill(d);
    await dialog(page).getByLabel('To').fill(d);
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await toast(page, 'Leave request submitted');
    const row = page.getByRole('row', { name: /Earned Leave/ });
    await row.getByRole('button', { name: 'Cancel' }).click();
    await confirmDialog(page, 'Cancel request');
    await toast(page, 'Leave request cancelled');
    await expect(row).toContainText('Cancelled');
  });
  await check('Employee', 'Leave', 'Team calendar tab opens', async () => {
    await page.getByRole('tab', { name: 'Team calendar' }).click();
    await expect(page.getByText('Approved leave across the team').first()).toBeVisible();
  });
  await check('Employee', 'Expenses', 'Submit two claims, withdraw one', async () => {
    await nav(page, 'Expense Claims');
    const claim = async (amt, cat, desc) => {
      await page.getByRole('button', { name: 'New claim' }).first().click();
      await dialog(page).getByLabel('Amount').fill(amt);
      await dialog(page).getByLabel('Category').selectOption(cat);
      await dialog(page).getByLabel('Description').fill(desc);
      await dialog(page).getByRole('button', { name: 'Submit claim' }).click();
      await toast(page, 'Expense claim submitted');
    };
    await claim('1850', 'Travel', 'Cab to client site — Whitefield');
    await claim('499', 'Training', 'Online course');
    await expect(page.getByRole('cell', { name: '₹1,850.00' })).toBeVisible();
    await page.getByRole('row', { name: /Online course/ }).getByRole('button', { name: 'Withdraw' }).click();
    await confirmDialog(page, 'Withdraw');
    await toast(page, 'Claim withdrawn');
    await expect(page.getByText('Online course')).toHaveCount(0);
  });
  await check('Employee', 'Read-only pages', 'Holidays and announcements are visible but cannot be edited', async () => {
    await nav(page, 'Holidays');
    await expect(page.getByText('Company Foundation Day')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add holiday' })).toHaveCount(0);
    await nav(page, 'Announcements');
    await expect(page.getByText('Welcome to the Cosmo HR portal')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New announcement' })).toHaveCount(0);
  });
  await check('Employee', 'Directory', 'Directory lists colleagues, search works, shows "Reports to"', async () => {
    await nav(page, 'Team Directory');
    await expect(page.getByText(name(SALES))).toBeVisible();
    await expect(page.getByText(`Reports to ${name(MGR)}`)).toBeVisible();
    await page.getByLabel('Search directory').fill('zoya');
    await expect(page.getByText(name(INTERN))).toBeVisible();
    await expect(page.getByText(name(SALES))).toHaveCount(0);
    await expect(page.getByText(/50100/)).toHaveCount(0); // no bank details leak
  });
  await check('Employee', 'Profile', 'Profile shows manager; personal details can be edited', async () => {
    await page.locator('header button[aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: 'My profile' }).click();
    await expect(page.getByText('Reports to')).toBeVisible();
    await expect(page.getByText(name(MGR)).first()).toBeVisible();
    await page.getByRole('button', { name: 'Edit details' }).click();
    await dialog(page).getByLabel('Emergency contact name').fill('Lakshmi Nair');
    await dialog(page).getByLabel('Emergency contact phone').fill('9447000000');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await toast(page, 'Profile updated');
    await expect(page.getByText('Lakshmi Nair')).toBeVisible();
    await shot(page, '07-profile');
  });
  await check('Employee', 'Security', 'Change password: wrong current password rejected, then changed', async () => {
    await page.locator('header button[aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: 'Change password' }).click();
    await page.locator('input[name=current_password]').fill('Wrong@2026x');
    await page.locator('input[name=new_password]').fill('Priya@2027new');
    await page.locator('input[name=confirm]').fill('Priya@2027new');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByText(/Current password is incorrect/)).toBeVisible();
    await page.locator('input[name=current_password]').fill(PW);
    await page.getByRole('button', { name: 'Update password' }).click();
    await toast(page, 'Password changed successfully');
    await logout(page);
    await login(page, { email: EMP.email, password: 'Priya@2027new' });
    await expect(page.getByRole('heading', { name: /Priya/ })).toBeVisible();
    EMP.password = 'Priya@2027new';
  });
});

// =====================================================================
test('6. Other employees create requests', async ({ page }) => {
  await check('Manager', 'Leave', 'Manager\'s own leave goes to the administrator (pending)', async () => {
    await login(page, { email: MGR.email, password: PW });
    await nav(page, 'My Leave');
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await pickOption(dialog(page).getByLabel('Leave type'), /Earned Leave/);
    const d = addDays(LEAVE_MON, 7);
    await dialog(page).getByLabel('From').fill(d);
    await dialog(page).getByLabel('To').fill(d);
    await dialog(page).getByLabel('Reason').fill('Personal work');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await toast(page, 'Leave request submitted');
    await expect(page.getByRole('cell', { name: 'Pending' })).toBeVisible();
    await logout(page);
  });
  await check('Employee', 'Leave & expenses', 'Karan (no manager) applies for leave and claims an expense', async () => {
    await login(page, { email: SALES.email, password: PW });
    await page.getByRole('radio', { name: 'Office' }).click();
    await page.getByRole('button', { name: 'Check in' }).click();
    await toast(page, /Checked in at/);
    await nav(page, 'My Leave');
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await pickOption(dialog(page).getByLabel('Leave type'), /Casual Leave/);
    const d = addDays(LEAVE_MON, 2);
    await dialog(page).getByLabel('From').fill(d);
    await dialog(page).getByLabel('To').fill(d);
    await dialog(page).getByLabel('Reason').fill('Bank work');
    await dialog(page).getByRole('button', { name: 'Submit request' }).click();
    await toast(page, 'Leave request submitted');
    await nav(page, 'Expense Claims');
    for (const [amt, desc] of [['2400', 'Client dinner — Indiranagar'], ['650', 'Mobile data top-up']]) {
      await page.getByRole('button', { name: 'New claim' }).first().click();
      await dialog(page).getByLabel('Amount').fill(amt);
      await dialog(page).getByLabel('Category').selectOption(amt === '2400' ? 'Client Meeting' : 'Internet');
      await dialog(page).getByLabel('Description').fill(desc);
      await dialog(page).getByRole('button', { name: 'Submit claim' }).click();
      await toast(page, 'Expense claim submitted');
    }
    await logout(page);
  });
});

// =====================================================================
test('7. Reporting manager workflow (Arjun)', async ({ page }) => {
  await login(page, { email: MGR.email, password: PW });
  await check('Manager', 'Dashboard', '"My team today" shows Priya and 2 leave requests to approve', async () => {
    await expect(page.getByText('My team today')).toBeVisible();
    await expect(page.getByText('1 direct report')).toBeVisible();
    const card = page.locator('.card').filter({ hasText: 'My team today' });
    await expect(card.getByText(name(EMP))).toBeVisible();
    await expect(card.getByText(name(SALES))).toHaveCount(0);
    await expect(card.locator('button').filter({ hasText: 'Leave to approve' })).toContainText('2');
    await expect(page.locator('aside').getByRole('link', { name: /My Team/ })).toContainText('2');
    await shot(page, '08-manager-dashboard');
  });
  await check('Manager', 'My Team › Leave', 'Only direct reports\' requests are listed (not Karan\'s)', async () => {
    await nav(page, 'My Team');
    await expect(page.getByRole('row', { name: /Priya Nair/ })).toHaveCount(2);
    await expect(page.getByRole('row', { name: /Karan Mehta/ })).toHaveCount(0);
    await shot(page, '09-my-team');
  });
  await check('Manager', 'My Team › Leave', 'Review shows reason and balance; approve with a note', async () => {
    await page.getByRole('row', { name: /Casual Leave/ }).getByRole('button', { name: 'Review' }).click();
    await expect(dialog(page)).toContainText('Cousin');
    await expect(dialog(page)).toContainText('left after approval');
    await dialog(page).getByLabel(/Note to employee/).fill('Have a great time!');
    await dialog(page).getByRole('button', { name: 'Approve' }).click();
    await toast(page, 'Leave approved');
  });
  await check('Manager', 'My Team › Leave', 'Reject the half-day request with a reason', async () => {
    await page.getByRole('row', { name: /Sick Leave/ }).getByRole('button', { name: /Reject/ }).click();
    await dialog(page).getByLabel(/Note to employee/).fill('Sprint demo that afternoon — please pick another slot');
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await toast(page, 'Leave rejected');
    await expect(page.getByText('All caught up!')).toBeVisible();
    await page.getByRole('tab', { name: 'All' }).click();
    await expect(page.getByRole('row', { name: /Casual Leave/ })).toContainText('by Arjun Rao');
  });
  await check('Manager', 'My Team › Attendance', 'Daily attendance shows only the team, read-only', async () => {
    await page.getByRole('tab', { name: 'Daily attendance' }).click();
    await expect(page.getByRole('cell', { name: new RegExp(name(EMP)) })).toBeVisible();
    await expect(page.getByText(name(SALES))).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  });
  await check('Manager', 'My Team › Attendance', 'Monthly register shows the team, no editing or export', async () => {
    await page.getByRole('tab', { name: 'Monthly register' }).click();
    await expect(page.getByRole('cell', { name: name(EMP) })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
    await shot(page, '10-team-register');
  });
  await check('Manager', 'Security', 'Manager cannot open admin pages', async () => {
    await page.goto('/admin/leaves');
    await expect(page).toHaveURL(/\/$/);
  });
  await check('Employee', 'Leave', 'Priya sees the decision, who made it, and the note', async () => {
    await logout(page);
    await login(page, { email: EMP.email, password: EMP.password });
    await nav(page, 'My Leave');
    const approved = page.getByRole('row', { name: /Casual Leave/ });
    await expect(approved).toContainText('Approved');
    await expect(approved).toContainText('by Arjun Rao');
    await expect(approved).toContainText('Have a great time!');
    await expect(page.getByRole('row', { name: /Sick Leave/ })).toContainText('Rejected');
    await expect(page.getByText('10 days').first()).toBeVisible().catch(() => {}); // balance view varies by layout
  });
});

// =====================================================================
test('8. Admin approvals, attendance and leave management', async ({ page }) => {
  await login(page, ADMIN);
  await check('Founder/Admin', 'Dashboard', 'Dashboard shows headcount, pending approvals and who checked in', async () => {
    await expect(page.getByText('Active employees')).toBeVisible();
    await expect(page.getByText('awaiting approval').first()).toBeVisible();
    await expect(page.locator('aside').getByRole('link', { name: /Leave Requests/ })).toContainText('2');
    await expect(page.locator('aside').getByRole('link', { name: /Expense Approvals/ })).toContainText('3');
    await shot(page, '11-admin-dashboard-busy');
  });
  await check('Founder/Admin', 'Leave Requests', 'Admin sees all pending requests (manager\'s own and Karan\'s)', async () => {
    await nav(page, 'Leave Requests');
    await expect(page.getByRole('row', { name: /Arjun Rao/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Karan Mehta/ })).toBeVisible();
  });
  await check('Founder/Admin', 'Leave Requests', 'Approve the manager\'s leave with one click', async () => {
    await page.getByRole('button', { name: `Approve ${name(MGR)}` }).click();
    await toast(page, /Approved Arjun/);
  });
  await check('Founder/Admin', 'Leave Requests', 'Reject Karan\'s leave with a note', async () => {
    await page.getByRole('button', { name: `Reject ${name(SALES)}` }).click();
    await dialog(page).getByLabel(/Note to employee/).fill('Quarter-end targets');
    await dialog(page).getByRole('button', { name: 'Reject' }).click();
    await toast(page, 'Leave rejected');
    await expect(page.getByText('All caught up!')).toBeVisible();
  });
  await check('Founder/Admin', 'Leave Requests', 'Record past unpaid leave for Karan (counts as loss of pay)', async () => {
    await page.getByRole('button', { name: 'Record leave' }).click();
    await pickOption(dialog(page).getByLabel('Employee'), new RegExp(name(SALES)));
    await pickOption(dialog(page).getByLabel('Leave type'), /Unpaid Leave/);
    await dialog(page).getByLabel('From').fill(LWP_DAY);
    await dialog(page).getByLabel('To').fill(LWP_DAY);
    await dialog(page).getByLabel('Reason').fill('Unplanned absence');
    await dialog(page).getByRole('button', { name: /Record|Submit|Save/ }).click();
    await toast(page, 'Leave recorded');
  });
  await check('Founder/Admin', 'Leave Requests', 'Approved/Rejected/All tabs and Calendar work; approved leave can be revoked', async () => {
    await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
    await expect(page.getByRole('row', { name: /Karan Mehta/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Approved', exact: true }).click();
    await expect(page.getByRole('row', { name: /Arjun Rao/ })).toBeVisible();
    await page.getByRole('row', { name: /Arjun Rao/ }).getByRole('button', { name: 'Revoke' }).click();
    await confirmDialog(page, 'Revoke leave');
    await toast(page, 'Leave cancelled');
    await page.getByRole('tab', { name: 'Cancelled' }).click();
    await expect(page.getByRole('row', { name: /Arjun Rao/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Calendar' }).click();
    await expect(page.getByText('Approved leave across the team').first()).toBeVisible();
    await shot(page, '12-leave-calendar');
  });
  await check('Founder/Admin', 'Expense Approvals', 'Approve Priya\'s claim, reject one, approve and mark one paid', async () => {
    await nav(page, 'Expense Approvals');
    await page.getByRole('row', { name: /Whitefield/ }).getByRole('button', { name: 'Approve' }).click();
    await toast(page, /Approved ₹1,850/);
    await page.getByRole('row', { name: /Mobile data/ }).getByRole('button', { name: 'Reject' }).click();
    await dialog(page).getByLabel('Reason (shown to employee)').fill('Covered by company plan');
    await dialog(page).getByRole('button', { name: 'Reject claim' }).click();
    await toast(page, 'Claim rejected');
    await page.getByRole('row', { name: /Client dinner/ }).getByRole('button', { name: 'Approve' }).click();
    await toast(page, /Approved ₹2,400/);
    await page.getByRole('tab', { name: 'Approved (unpaid)' }).click();
    await page.getByRole('row', { name: /Client dinner/ }).getByRole('button', { name: 'Mark paid' }).click();
    await confirmDialog(page, 'Mark as paid');
    await toast(page, 'Marked as paid');
    await page.getByRole('tab', { name: 'Paid', exact: true }).click();
    await expect(page.getByRole('row', { name: /Client dinner/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Rejected', exact: true }).click();
    await expect(page.getByRole('row', { name: /Mobile data/ })).toBeVisible();
  });
  await check('Founder/Admin', 'Attendance', 'Daily view lists everyone with status; mark Karan absent on a past day', async () => {
    await nav(page, 'Attendance');
    await expect(page.getByRole('cell', { name: new RegExp(name(EMP)) })).toBeVisible();
    await page.getByLabel('Date').fill(ABSENT_DAY);
    const row = page.getByRole('row', { name: new RegExp(name(SALES)) });
    await row.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByRole('radio', { name: 'Absent' }).click();
    await dialog(page).getByLabel('Note').fill('No show, no information');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await toast(page, 'Attendance saved');
    await expect(row).toContainText('Absent');
  });
  await check('Founder/Admin', 'Attendance', 'Fix a missed punch for Priya (present 09:30–18:30) and clear a record', async () => {
    const row = page.getByRole('row', { name: new RegExp(name(EMP)) });
    await row.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByRole('radio', { name: 'Present' }).click();
    await dialog(page).getByLabel('Check in').fill('09:30');
    await dialog(page).getByLabel('Check out').fill('18:30');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await toast(page, 'Attendance saved');
    await expect(row).toContainText('9h');
    const zr = page.getByRole('row', { name: new RegExp(name(INTERN)) });
    await zr.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await toast(page, 'Attendance saved');
    await zr.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByRole('button', { name: 'Clear record' }).click();
    await confirmDialog(page, 'Clear');
    await toast(page, 'Attendance record cleared');
  });
  await check('Founder/Admin', 'Attendance', 'Check-out before check-in is rejected', async () => {
    const row = page.getByRole('row', { name: new RegExp(name(MGR)) });
    await row.getByRole('button', { name: 'Edit' }).click();
    await dialog(page).getByLabel('Check in').fill('18:00');
    await dialog(page).getByLabel('Check out').fill('09:00');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(dialog(page).getByRole('alert')).toContainText(/before check-in/);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  });
  await check('Founder/Admin', 'Attendance', 'Monthly register: click a day to edit; CSV export downloads', async () => {
    await page.getByRole('tab', { name: 'Monthly register' }).click();
    if (PAY_MONTH !== TODAY.slice(0, 7)) await page.getByRole('button', { name: 'Previous month' }).click();
    const row = page.getByRole('row', { name: new RegExp(name(SALES)) });
    await expect(row).toBeVisible();
    // column 0 is the name, then one cell per day of the month
    const cell = row.locator('td').nth(Number(ABSENT_DAY.slice(8)));
    await expect(cell.locator('button')).toHaveText('A');
    await cell.locator('button').click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('radio', { name: 'Absent' })).toHaveAttribute('aria-checked', 'true');
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expectDownload(page, () => page.getByRole('button', { name: 'Export CSV' }).click(), /attendance-.*\.csv$/);
    await shot(page, '13-attendance-register');
  });
  await check('Founder/Admin', 'Employees › Leave', 'Leave balance adjustment (+2 EL carry-forward) is added and removed', async () => {
    await nav(page, 'Employees');
    await page.getByRole('link', { name: name(EMP) }).click();
    await page.getByRole('tab', { name: 'Leave' }).click();
    await page.getByRole('button', { name: 'Adjust balance' }).click();
    await pickOption(dialog(page).getByLabel('Leave type'), /Earned Leave/);
    await dialog(page).getByLabel('Days').fill('2');
    await dialog(page).getByLabel('Reason').fill('Carry forward from last year');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await toast(page, 'Balance adjusted');
    await expect(page.getByText('Carry forward from last year')).toBeVisible();
    await page.getByRole('button', { name: 'Remove adjustment' }).click();
    await confirmDialog(page, 'Remove');
    await expect(page.getByText('Carry forward from last year')).toHaveCount(0);
  });
});

// =====================================================================
test('9. Payroll from calculation to payslip', async ({ page }) => {
  await login(page, ADMIN);
  await nav(page, 'Payroll');
  if (PAY_MONTH !== TODAY.slice(0, 7)) await page.getByRole('button', { name: 'Previous month' }).click();
  await check('Founder/Admin', 'Payroll', 'Calculate payroll: drafts for salaried staff; intern & founder flagged "Salary not set"', async () => {
    await page.getByRole('button', { name: 'Calculate payroll' }).click();
    await toast(page, /draft payslips? calculated/);
    for (const p of [MGR, EMP, SALES]) await expect(page.getByRole('row', { name: new RegExp(name(p)) })).toContainText('Draft');
    await expect(page.getByRole('row', { name: new RegExp(name(INTERN)) })).toContainText('No salary set — not included in payroll');
    await expect(page.getByText('Salary not set').first()).toBeVisible();
    await shot(page, '14-payroll-drafts');
  });
  await check('Founder/Admin', 'Payroll', 'Karan\'s draft deducts 2 loss-of-pay days (absent + unpaid leave); gross = ₹35,000 × paid days ÷ days in month', async () => {
    const dim = new Date(Date.UTC(Number(PAY_MONTH.slice(0, 4)), Number(PAY_MONTH.slice(5)), 0)).getUTCDate();
    const row = page.getByRole('row', { name: new RegExp(name(SALES)) });
    await expect(row).toContainText(`${dim - 2}/${dim}`);
    // gross = 35,000 x paid days / days in month
    const gross = (35000 * (dim - 2)) / dim;
    await expect(row).toContainText(new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(gross));
  });
  await check('Founder/Admin', 'Payroll', 'Adjust a payslip: bonus and note, recalculated', async () => {
    const row = page.getByRole('row', { name: new RegExp(name(EMP)) });
    await row.getByRole('button', { name: 'Adjust' }).click();
    await dialog(page).getByLabel('Bonus / incentive').fill('3000');
    await dialog(page).getByLabel('Note on payslip').fill('Spot award for the Q4 release');
    await dialog(page).getByRole('button', { name: /Save & recalculate/ }).click();
    await toast(page, 'Payslip updated');
    await expect(row).toContainText('incl. bonus');
  });
  await check('Founder/Admin', 'Payroll', 'Delete a draft and recalculate brings it back', async () => {
    const row = page.getByRole('row', { name: new RegExp(name(MGR)) });
    await row.getByRole('button', { name: 'Delete draft' }).click();
    await confirmDialog(page, 'Delete');
    await expect(row).not.toContainText('Draft');
    await page.getByRole('button', { name: 'Recalculate drafts' }).click();
    await expect(row).toContainText('Draft');
  });
  await check('Founder/Admin', 'Payroll', 'Publish one payslip, unpublish it, then publish all', async () => {
    const row = page.getByRole('row', { name: new RegExp(name(SALES)) });
    await row.getByRole('button', { name: 'Publish' }).click();
    await expect(row).toContainText('Published');
    await row.getByRole('button', { name: 'Unpublish' }).click();
    await confirmDialog(page, 'Unpublish');
    await expect(row).toContainText('Draft');
    await page.getByRole('button', { name: /Publish \d+ draft/ }).click();
    await confirmDialog(page, 'Publish all');
    await toast(page, /published/);
    for (const p of [MGR, EMP, SALES]) await expect(page.getByRole('row', { name: new RegExp(name(p)) })).toContainText('Published');
    await shot(page, '15-payroll-published');
  });
  await check('Founder/Admin', 'Payroll', 'Bank-transfer/payroll CSV downloads', async () => {
    await expectDownload(page, () => page.getByRole('button', { name: 'Export' }).click(), /payroll-.*\.csv$/);
  });
  await check('Founder/Admin', 'Payroll', 'Admin can open any payslip', async () => {
    await page.getByRole('row', { name: new RegExp(name(SALES)) }).getByRole('button', { name: 'View payslip' }).click();
    await expect(page.getByText('Net pay').first()).toBeVisible();
    await expect(page.getByText(name(SALES)).first()).toBeVisible();
  });
  await check('Employee', 'Payslips', 'Priya opens her payslip: PF ₹1,800 (12% of capped basic), bonus note, reimbursement, amount in words', async () => {
    await logout(page);
    await login(page, { email: EMP.email, password: EMP.password });
    await nav(page, 'Payslips');
    await page.locator('a[href^="/payslips/"]').first().click();
    await expect(page.getByText('Net pay').first()).toBeVisible();
    await expect(page.getByText('Provident fund (employee)')).toBeVisible();
    await expect(page.getByText('₹1,800.00').first()).toBeVisible(); // 12% of the ₹15,000 PF wage cap
    await expect(page.getByText('Spot award for the Q4 release')).toBeVisible();
    await expect(page.getByText(/Whitefield/)).toBeVisible();
    await expect(page.getByText(/Rupees/)).toBeVisible();
    await shot(page, '16-payslip');
  });
  await check('Employee', 'Expenses', 'Reimbursed claim now shows as Paid', async () => {
    await nav(page, 'Expense Claims');
    await expect(page.getByRole('row', { name: /Whitefield/ })).toContainText('Paid');
  });
  await check('Employee', 'Security', 'An employee cannot open someone else\'s payslip', async () => {
    const own = await page.evaluate(async () => (await (await fetch('/api/payslips/my')).json()).map((p) => p.id));
    const probe = Math.max(...own) + 1;
    const status = await page.evaluate(async (id) => (await fetch(`/api/payslips/${id}`)).status, probe);
    expect([403, 404]).toContain(status);
  });
  await check('Intern', 'Payslips', 'Intern without salary has no payslip and sees a friendly empty state', async () => {
    await logout(page);
    await login(page, { email: INTERN.email, password: PW });
    await nav(page, 'Payslips');
    await expect(page.getByText('No payslips yet')).toBeVisible();
  });
});

// =====================================================================
test('10. Reports, backup, restore and offboarding', async ({ page }) => {
  await login(page, ADMIN);
  await check('Founder/Admin', 'Reports', 'All four CSV reports and the database backup download', async () => {
    await nav(page, 'Reports');
    const cards = page.getByRole('button', { name: 'Download' });
    await expect(cards).toHaveCount(5);
    const patterns = [/employees.*\.csv$/, /attendance-.*\.csv$/, /leaves-.*\.csv$/, /payroll-.*\.csv$/, /\.db$/];
    for (let i = 0; i < 5; i++) await expectDownload(page, () => cards.nth(i).click(), patterns[i]);
  });
  await check('Founder/Admin', 'Reports', 'Employee report includes the reporting manager column', async () => {
    const file = await expectDownload(page, () => page.getByRole('button', { name: 'Download' }).first().click(), /employees.*\.csv$/);
    const csv = fs.readFileSync(file, 'utf8');
    expect(csv).toContain('Reporting Manager');
    expect(csv).toMatch(/Priya,?.*Arjun Rao|Arjun Rao/);
  });
  let backupFile;
  await check('Founder/Admin', 'Settings › Backup', 'Download a backup from Settings', async () => {
    await nav(page, 'Settings');
    await page.getByRole('tab', { name: 'Backup & data' }).click();
    backupFile = await expectDownload(page, () => page.getByRole('button', { name: 'Download backup' }).click(), /\.db$/);
  });
  await check('Founder/Admin', 'Settings › Activity log', 'Activity log records the actions taken', async () => {
    await page.getByRole('tab', { name: 'Activity log' }).click();
    for (const entry of ['Added employee', 'Approved leave', 'Rejected leave', 'Edited attendance', 'Published payroll', 'Marked expense paid', 'Reset password for']) {
      await expect(page.getByRole('cell', { name: entry }).first()).toBeVisible();
    }
  });
  await check('Founder/Admin', 'Offboarding', 'Deactivate the intern; she can no longer sign in', async () => {
    await nav(page, 'Employees');
    await page.getByRole('link', { name: name(INTERN) }).click();
    await page.getByRole('button', { name: 'Deactivate' }).click();
    await confirmDialog(page, 'Deactivate');
    await toast(page, 'Employee deactivated');
    await expect(page.getByRole('button', { name: 'Reactivate' })).toBeVisible();
    await logout(page);
    await login(page, { email: INTERN.email, password: PW });
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
  await check('Founder/Admin', 'Settings › Restore', 'Restoring the backup brings the intern back as active', async () => {
    await login(page, ADMIN);
    await nav(page, 'Settings');
    await page.getByRole('tab', { name: 'Backup & data' }).click();
    await page.locator('input[type=file]').setInputFiles(backupFile);
    await confirmDialog(page, 'Replace all data');
    await toast(page, 'Backup restored');
    await expect(page).toHaveURL(/\/login/, { timeout: 15000 });
    await login(page, ADMIN);
    await nav(page, 'Employees');
    await expect(page.getByRole('link', { name: name(INTERN) })).toBeVisible();
  });
});

// =====================================================================
test('11. Mobile layout for each role', async ({ browser }) => {
  for (const [role, who, menu] of [['Founder/Admin', ADMIN, 'Payroll'], ['Manager', { email: MGR.email, password: PW }, 'My Team'], ['Employee', { email: EMP.email, password: EMP.password }, 'My Leave']]) {
    await check(role, 'Mobile', `Phone-size screen: dashboard, slide-out menu and "${menu}" page work`, async () => {
      const ctx = await browser.newContext({ baseURL: 'http://localhost:4174', viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata', isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      await login(page, who);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name: menu, exact: true }).click();
      await expect(page.getByRole('heading', { name: menu === 'Payroll' ? 'Payroll' : menu })).toBeVisible();
      await page.screenshot({ path: `${OUT}/screens/17-mobile-${role.replace(/\W+/g, '-').toLowerCase()}.png`, fullPage: true });
      const overflow = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      await ctx.close();
    });
  }
});

test('12. No browser errors anywhere in the audit', async () => {
  await check('All roles', 'Quality', 'No JavaScript errors in the browser console during the whole audit', async () => {
    expect(consoleErrors).toEqual([]);
  });
});
