# HRMS Portal

A self-hosted HR portal for small teams: **one administrator** and up to ~50 employees.
It runs on a single Node.js server with an embedded SQLite database (a single file that's easy to back up), and has no other dependencies to run.

## Features

**Employees (self-service)**
- One-click **check-in / check-out** (office or work-from-home) with a live clock
- Personal **attendance calendar** with monthly summary
- **Leave**: apply (full or half day), live day count that skips weekends & holidays, balances per type, cancel, team leave calendar
- **Payslips**: view, print or save as PDF (amount in words, reimbursements itemised)
- **Expense claims**: submit, track, automatic payout via the next payslip
- Holidays, announcements, team directory, profile (personal details editable)

**Reporting managers**
- Anyone who has people reporting to them gets a **My Team** page: approve or reject their team's leave (with notes), and view the team's daily attendance and monthly register
- A "My team today" card on the dashboard shows who's in, who's on leave and what's waiting for approval
- Leave from people without a manager goes to the administrator, who can also approve any request

**Administrator (founder)**
- Dashboard: headcount, who's in, who's away, pending approvals, birthdays & work anniversaries
- **Employees**: add / edit / deactivate, set each person's reporting manager, temporary password + forced change on first sign-in, password reset
- **Salary structures**: basic, HRA, allowances, PF (12 % capped), professional tax, TDS, other deductions
- **Attendance**: daily view, monthly register (click any day to correct), CSV export
- **Leave**: approve / reject with notes, record leave for employees, revoke, balance adjustments (carry-forward, comp-off, proration)
- **Payroll**: calculate drafts (prorated for loss-of-pay, joiners/leavers), adjust bonus / LOP / tax, publish, unpublish, bank-transfer CSV
- **Expense approvals**: approve / reject / mark paid
- **Reports**: employee master, attendance register, leave report, payroll sheet (CSV — opens in Excel)
- **Settings**: company details, timezone & currency, working days, leave types, departments, expense categories
- **Backup & restore**: one-click download, restore from file, automatic daily server backups (30 kept), activity log

**Security**: scrypt-hashed passwords, http-only session cookies, CSRF protection, login rate-limiting, strict security headers, role checks on every API route.

---

## Run it on your computer (local)

Requirements: **Node.js 22.13 or newer** (Node 24 recommended).

```bash
npm install
npm run build
npm start
```

Open http://localhost:3000. The first visit shows the **setup wizard**, where you create your company and your administrator account.

For development with hot reload: `npm run dev`, then open http://localhost:5173.

> **Windows tip:** double-click `start-hrms.bat`. It installs, builds and starts the portal, and stores data in `C:\HRMS-Data`.
> Keep the data folder **outside OneDrive / Dropbox**, because sync tools can corrupt a live database.

## Deploying for long-term use (4–5 years)

The app needs a server that keeps running and a **persistent disk** for the database file. GitHub Pages cannot host it, because it only serves static files.

### Option A — Render (recommended, about US $7/month)
1. Sign in to https://render.com with your GitHub account.
2. Click **New → Blueprint**, pick this repository, and click **Apply**. `render.yaml` sets up everything: Node 24, a 1 GB persistent disk, health checks and auto-deploy on every push to `main`.
3. In the Render dashboard, open the service → **Environment** and copy the generated **`SETUP_KEY`**.
4. Open your new `https://….onrender.com` URL. In the setup wizard, expand **"Have a setup key?"** and paste the key. Only someone with the key can create the admin account.

⚠️ Do **not** switch to Render's *free* plan. It has no persistent disk, and all data would be erased on every restart.

### Option A2: Render free plan with encrypted GitHub backup
Render's free plan has no persistent disk, and its storage is wiped whenever the service sleeps or redeploys. To run there for free, the portal can keep its database in a **private GitHub repository**:
- A compressed, AES-256 encrypted copy is uploaded about a minute after every change, and again before shutdown.
- The latest copy is restored automatically on start-up.
- The newest 30 copies are kept, plus one per day for 90 days.

Set these environment variables on the Render service:

| Variable | Value |
|---|---|
| `CLOUD_BACKUP_REPO` | `owner/private-repo`, e.g. `mscreations2309/hrms-data` |
| `CLOUD_BACKUP_TOKEN` | A GitHub fine-grained token with access to **only that repository**, with **Contents: Read and write** |
| `CLOUD_BACKUP_KEY` | A long random passphrase (at least 16 characters). **Keep a copy somewhere safe: without it the backups cannot be decrypted.** |
| `SETUP_KEY` | Any secret phrase; it is needed to complete the first-run setup |

The admin can see the backup status, and trigger a save, under **Settings → Backup & data → Cloud backup**.

If the latest copy cannot be downloaded or decrypted, the portal refuses to start, rather than starting empty and overwriting your data.

### Option B — Any VPS or office server with Docker
```bash
docker build -t hrms .
docker run -d --name hrms -p 3000:3000 -v hrms-data:/data --restart unless-stopped hrms
```
Put it behind HTTPS (for example Caddy or Nginx). If you serve it over plain `http://` on a local network, add `-e SECURE_COOKIES=false`, otherwise browsers will refuse the login cookie.

### Option C — An always-on office PC (local network only)
Run `start-hrms.bat`. Colleagues open `http://<PC-name>:3000`. Allow port 3000 in Windows Firewall when prompted.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Folder for `hrms.db` and `backups/` |
| `NODE_ENV` | – | `production` turns on secure cookies & proxy trust |
| `SECURE_COOKIES` | `true` in production | Set `false` when serving over plain HTTP |
| `TRUST_PROXY` | `true` in production | Set `false` if not behind a reverse proxy |
| `SETUP_KEY` | – | If set, the first-run setup requires this key |
| `BACKUP_KEEP_DAYS` | `30` | Number of daily automatic backups to keep |

## Demo data (optional)

To try the portal with realistic data, stop the portal and run:

```bash
DATA_DIR=C:/HRMS-Data node scripts/demo-data.js            # add 5 demo employees with history since 1 Sep 2026
DATA_DIR=C:/HRMS-Data node scripts/demo-data.js --remove   # remove them again
```

This adds five employees (one is a reporting manager), with attendance, leave, expense claims and published payslips for September to November, plus some holidays and announcements. The demo employees sign in with `<first>.<last>@cubnet-demo.in` and the password `Demo@2026`. A backup is saved in `DATA_DIR/backups/` before any change.

## Backups — please read

- The server writes a backup to `DATA_DIR/backups/` every day automatically.
- About once a month, also download a backup from **Settings → Backup & data** and keep it somewhere safe (for example Google Drive). It contains personal and salary data, so treat it as confidential.
- To move to a new server: install the app, complete setup with any temporary details, then **restore** your backup file. Everything (including the admin account) is replaced.

## How payroll is calculated

- Monthly amounts are prorated: `amount × paid days ÷ days in month`.
- **Loss-of-pay (LOP) days** come from approved *unpaid* leave, days marked **Absent**, half-days on working days (0.5), and days before joining or after exit. Optionally, days with no attendance at all also count (Settings → Work rules).
- PF = 12 % of earned basic, with basic capped at ₹15,000. Professional tax, TDS and other deductions come from each employee's salary structure and can be overridden per payslip.
- Approved expense claims are added to the next payslip as reimbursements and marked **paid** when it is published.
- Drafts are recalculated on publish. Published payslips are locked until you unpublish them.

Statutory amounts (TDS, PT, PF) depend on your state and each employee's tax situation, so please verify them with your accountant.

## Development

```bash
npm run lint        # ESLint
npm test            # 46 API / business-rule tests (node:test)
npm run test:e2e    # browser tests (Playwright), needs `npm run build` first:
                    #   e2e/journey.spec.js: the main journey (10 steps)
                    #   e2e/audit.spec.js: full audit of every screen for every role (89 scenarios)
```

GitHub Actions runs all of the above on every push (see `.github/workflows/ci.yml`). The audit log (`e2e-audit/AUDIT-LOG.md`) and screenshots are uploaded as a build artifact. The latest full test report is in [docs/TEST-REPORT.md](docs/TEST-REPORT.md).

**Tech stack:** Node.js 24 · Express 5 · SQLite (`node:sqlite`) · React 19 · React Router 7 · Tailwind CSS 4 · Vite · Playwright.

**Project layout**
```
server/          API server (routes/, business rules in hr.js, schema & migrations in db.js)
web/src/         React app (pages/, pages/admin/, components/, lib/)
tests/           API tests
e2e/             Browser tests
```

Database schema changes go in `MIGRATIONS` in `server/db.js` as **new entries only**, so existing databases upgrade automatically on start-up.
