// End-to-end journey through the real UI: setup → onboarding → attendance → leave → expenses → payroll.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

test.describe.configure({ mode: 'serial' });

const SHOTS = 'e2e-screenshots';
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

const ADMIN = { email: 'founder@acme.test', password: 'Founder2026' };
const EMP = { email: 'ravi@acme.test', password: 'Ravi2026pass', temp: '' };

function nextMonday() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  d.setUTCDate(d.getUTCDate() + 7);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const plus = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const consoleErrors = [];
test.beforeEach(({ page }) => {
  page.on('console', (m) => {
    if (m.type() === 'error' && !/401|403|Failed to load resource/.test(m.text())) consoleErrors.push(`${page.url()} :: ${m.text()}`);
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

test('first-run setup creates the company and admin', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup/);
  await shot(page, '01-setup');
  await page.locator('input[name=company_name]').fill('Acme Labs Pvt Ltd');
  await page.locator('input[name=first_name]').fill('Asha');
  await page.locator('input[name=last_name]').fill('Mehta');
  await page.locator('input[name=email]').fill(ADMIN.email);
  await page.locator('input[name=password]').fill(ADMIN.password);
  await page.locator('input[name=confirm]').fill(ADMIN.password);
  await page.getByRole('button', { name: /Create company/ }).click();
  await expect(page.getByRole('heading', { name: /Asha/ })).toBeVisible();
  await expect(page.getByText('Active employees')).toBeVisible();
  await shot(page, '02-admin-dashboard-empty');
});

test('wrong password shows a friendly error', async ({ page }) => {
  await login(page, { email: ADMIN.email, password: 'wrongpass1' });
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password');
  await shot(page, '03-login-error');
});

test('admin configures holidays, announcement and settings', async ({ page }) => {
  await login(page, ADMIN);
  await page.getByRole('link', { name: 'Holidays' }).click();
  await page.getByRole('button', { name: 'Add holiday' }).first().click();
  const year = new Date().getFullYear();
  await page.getByLabel('Holiday name').fill('Founders Day');
  // a date in the current year that can never fall inside the leave week used below
  await page.getByLabel('Date').fill(new Date().getMonth() >= 2 ? `${year}-01-14` : `${year}-11-18`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Holiday added')).toBeVisible();
  await expect(page.getByText('Founders Day')).toBeVisible();

  await page.getByRole('link', { name: 'Announcements' }).click();
  await page.getByRole('button', { name: 'New announcement' }).click();
  await page.getByLabel('Title').fill('Welcome to the new HR portal');
  await page.getByLabel('Message').fill('Please check in every morning and apply for leave here.');
  await page.getByRole('switch').click();
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page.getByText('Announcement posted')).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Address').fill('12 MG Road, Bengaluru 560001');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Company details saved')).toBeVisible();
  for (const tab of ['Work rules', 'Leave types', 'Departments', 'Backup & data', 'Activity log']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(200);
    await shot(page, `04-settings-${tab.replace(/\W+/g, '-').toLowerCase()}`);
  }
  await page.getByRole('tab', { name: 'Activity log' }).click();
  await expect(page.getByRole('cell', { name: 'Updated settings' }).first()).toBeVisible();
});

test('admin adds an employee and sets salary', async ({ page }) => {
  await login(page, ADMIN);
  await page.getByRole('link', { name: 'Employees' }).click();
  await page.getByRole('button', { name: 'Add employee' }).first().click();
  await expect(page.getByLabel('Employee code')).toHaveValue('EMP002');
  await page.getByLabel('First name', { exact: false }).first().fill('Ravi');
  await page.getByLabel('Last name').fill('Kumar');
  await page.getByLabel('Work email').fill(EMP.email);
  await page.getByLabel('Phone', { exact: true }).fill('9876543210');
  await page.getByLabel('Department').selectOption({ label: 'Engineering' });
  await page.getByLabel('Designation').fill('Software Engineer');
  await page.getByLabel('Date of birth').fill('1996-04-15');
  await page.getByLabel('PAN').fill('abcde1234f');
  await shot(page, '05-employee-form');
  await page.getByRole('button', { name: 'Create employee' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Employee created')).toBeVisible();
  EMP.temp = (await dialog.locator('strong').textContent()).trim();
  expect(EMP.temp.length).toBeGreaterThanOrEqual(8);
  await shot(page, '06-temp-password');
  await dialog.getByRole('button', { name: 'Done' }).click();

  await expect(page.getByRole('tab', { name: 'Salary' })).toHaveAttribute('aria-selected', 'true');
  await page.getByLabel('Basic salary').fill('30000');
  await page.getByLabel('House rent allowance (HRA)').fill('12000');
  await page.getByLabel('Special allowance').fill('8000');
  await page.getByRole('switch').click();
  await page.getByLabel('Professional tax').fill('200');
  await expect(page.getByText('₹50,000.00').first()).toBeVisible();
  await page.getByRole('button', { name: 'Save salary' }).click();
  await expect(page.getByText('Salary structure saved')).toBeVisible();
  await shot(page, '07-salary');

  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByText('ABCDE1234F')).toBeVisible();
  await page.getByRole('link', { name: 'All employees' }).click();
  await expect(page.getByRole('link', { name: 'Ravi Kumar' })).toBeVisible();
  await shot(page, '08-employees');
});

test('employee signs in, must change password, checks in', async ({ page }) => {
  await login(page, { email: EMP.email, password: EMP.temp });
  await expect(page).toHaveURL(/change-password/);
  await shot(page, '09-force-change-password');
  await page.locator('input[name=current_password]').fill(EMP.temp);
  await page.locator('input[name=new_password]').fill(EMP.password);
  await page.locator('input[name=confirm]').fill(EMP.password);
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByRole('heading', { name: /Ravi/ })).toBeVisible();
  // employee has no admin menu
  await expect(page.getByRole('link', { name: 'Payroll' })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Work from home' }).click();
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(page.getByText(/Checked in at/)).toBeVisible();
  await expect(page.getByText('Working', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Check out' }).click();
  await expect(page.getByText(/Attendance recorded for today/)).toBeVisible();
  await shot(page, '10-employee-dashboard');

  // admin pages are blocked for employees
  await page.goto('/admin/payroll');
  await expect(page).toHaveURL(/\/$/);
});

test('employee applies for leave and submits an expense', async ({ page }) => {
  await login(page, { email: EMP.email, password: EMP.password });
  await page.getByRole('link', { name: 'My Leave' }).click();
  await page.getByRole('button', { name: 'Apply for leave' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Leave type').selectOption({ label: 'Casual Leave — 12 available' });
  const mon = nextMonday();
  await dialog.getByLabel('From').fill(mon);
  await dialog.getByLabel('To').fill(plus(mon, 6));
  await expect(dialog.getByText(/uses/)).toContainText('5 days');
  await dialog.getByLabel('To').fill(plus(mon, 1));
  await expect(dialog.getByText(/uses/)).toContainText('2 days');
  await dialog.getByLabel('Reason').fill('Sister\'s wedding');
  await shot(page, '11-apply-leave');
  await dialog.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByText('Leave request submitted')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Pending' })).toBeVisible();
  await expect(page.getByText('2 pending').first()).toBeVisible();
  await shot(page, '12-my-leave');

  await page.getByRole('tab', { name: 'Team calendar' }).click();
  await shot(page, '13-team-calendar');

  await page.getByRole('link', { name: 'Expense Claims' }).click();
  await page.getByRole('button', { name: 'New claim' }).first().click();
  await page.getByRole('dialog').getByLabel('Amount').fill('1250.50');
  await page.getByRole('dialog').getByLabel('Category').selectOption('Travel');
  await page.getByRole('dialog').getByLabel('Description').fill('Cab to client office');
  await page.getByRole('button', { name: 'Submit claim' }).click();
  await expect(page.getByText('Expense claim submitted')).toBeVisible();
  await expect(page.getByRole('cell', { name: '₹1,250.50' })).toBeVisible();
  await shot(page, '14-expenses');

  for (const [link, name] of [['My Attendance', '15-my-attendance'], ['Team Directory', '16-directory'], ['Holidays', '17-holidays'], ['Announcements', '18-announcements']]) {
    await page.getByRole('link', { name: link }).click();
    await page.waitForLoadState('networkidle');
    await shot(page, name);
  }
  await page.locator('header button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'My profile' }).click();
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByRole('dialog').getByLabel('Emergency contact name').fill('Sunita Kumar');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Profile updated')).toBeVisible();
  await expect(page.getByText('Sunita Kumar')).toBeVisible();
  await shot(page, '19-profile');
  await logout(page);
});

test('admin approves leave and expense', async ({ page }) => {
  await login(page, ADMIN);
  await expect(page.getByText('awaiting approval').first()).toBeVisible();
  await shot(page, '20-admin-dashboard');
  await page.getByRole('link', { name: /Leave Requests/ }).click();
  await shot(page, '21-leave-requests');
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('dialog')).toContainText('Sister');
  await expect(page.getByRole('dialog')).toContainText('left after approval');
  await page.getByRole('dialog').getByLabel(/Note to employee/).fill('Congratulations!');
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Leave approved')).toBeVisible();
  await expect(page.getByText('All caught up!')).toBeVisible();

  await page.getByRole('link', { name: /Expense Approvals/ }).click();
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText(/Approved ₹1,250.50/)).toBeVisible();

  await page.getByRole('link', { name: 'Attendance', exact: true }).click();
  await expect(page.getByText('Ravi Kumar')).toBeVisible();
  await shot(page, '22-attendance-daily');
  await page.getByRole('tab', { name: 'Monthly register' }).click();
  await expect(page.getByRole('cell', { name: 'Ravi Kumar' })).toBeVisible();
  await shot(page, '23-attendance-register');
});

test('admin runs payroll and employee views payslip', async ({ page }) => {
  await login(page, ADMIN);
  await page.getByRole('link', { name: 'Payroll', exact: true }).click();
  await page.getByRole('button', { name: 'Calculate payroll' }).click();
  await expect(page.getByText(/draft payslips? calculated/)).toBeVisible();
  await expect(page.getByRole('cell', { name: /Draft/ }).first()).toBeVisible();
  await shot(page, '24-payroll-draft');

  // add a bonus to Ravi
  const row = page.getByRole('row', { name: /Ravi Kumar/ });
  await row.getByRole('button', { name: 'Adjust' }).click();
  await page.getByRole('dialog').getByLabel('Bonus / incentive').fill('5000');
  await page.getByRole('dialog').getByLabel('Note on payslip').fill('Includes joining bonus');
  await page.getByRole('button', { name: /Save & recalculate/ }).click();
  await expect(page.getByText('Payslip updated')).toBeVisible();
  await expect(row).toContainText('incl. bonus');

  await page.getByRole('button', { name: /Publish \d+ draft/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish all' }).click();
  await expect(page.getByText(/payslip\(s\) published/)).toBeVisible();
  await shot(page, '25-payroll-published');
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await shot(page, '26-reports');
  await logout(page);

  await login(page, { email: EMP.email, password: EMP.password });
  await page.getByRole('link', { name: 'Payslips', exact: true }).click();
  await page.locator('a[href^="/payslips/"]').first().click();
  await expect(page.getByText('Net pay').first()).toBeVisible();
  await expect(page.getByText('Includes joining bonus')).toBeVisible();
  await expect(page.getByText('Cab to client office', { exact: false })).toBeVisible();
  await expect(page.getByText(/Rupees/)).toBeVisible();
  await shot(page, '27-payslip');

  await page.getByRole('link', { name: 'Expense Claims' }).click();
  await expect(page.getByRole('cell', { name: /Paid/ })).toBeVisible();
});

test('mobile layout works', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata', isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await login(page, { email: EMP.email, password: EMP.password });
  await expect(page.getByRole('heading', { name: /Ravi/ })).toBeVisible();
  await shot(page, '28-mobile-dashboard');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await shot(page, '29-mobile-menu');
  await page.getByRole('link', { name: 'My Leave' }).click();
  await expect(page.getByRole('heading', { name: 'My Leave' })).toBeVisible();
  await shot(page, '30-mobile-leave');
  await ctx.close();
});

test('no browser console errors during the journey', () => {
  expect(consoleErrors).toEqual([]);
});
