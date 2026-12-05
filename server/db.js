// SQLite data layer (uses Node's built-in node:sqlite — no native build needed).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let db = null;
let dbPath = null;

// Each entry upgrades the schema by one version. Never edit an existing entry
// once released — append a new one instead so old databases migrate safely.
const MIGRATIONS = [
  // v1 — initial schema
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE departments (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE
  );

  CREATE TABLE employees (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    emp_code                TEXT NOT NULL UNIQUE COLLATE NOCASE,
    first_name              TEXT NOT NULL,
    last_name               TEXT NOT NULL DEFAULT '',
    email                   TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone                   TEXT NOT NULL DEFAULT '',
    password_hash           TEXT NOT NULL,
    role                    TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','employee')),
    status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
    must_change_password    INTEGER NOT NULL DEFAULT 1,
    department_id           INTEGER REFERENCES departments(id) ON DELETE SET NULL,
    designation             TEXT NOT NULL DEFAULT '',
    employment_type         TEXT NOT NULL DEFAULT 'full_time',
    date_of_joining         TEXT NOT NULL,
    date_of_exit            TEXT,
    dob                     TEXT,
    gender                  TEXT NOT NULL DEFAULT '',
    blood_group             TEXT NOT NULL DEFAULT '',
    address                 TEXT NOT NULL DEFAULT '',
    emergency_contact_name  TEXT NOT NULL DEFAULT '',
    emergency_contact_phone TEXT NOT NULL DEFAULT '',
    bank_name               TEXT NOT NULL DEFAULT '',
    bank_account            TEXT NOT NULL DEFAULT '',
    bank_ifsc               TEXT NOT NULL DEFAULT '',
    pan                     TEXT NOT NULL DEFAULT '',
    uan                     TEXT NOT NULL DEFAULT '',
    last_login_at           TEXT,
    created_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE sessions (
    token_hash  TEXT PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    user_agent  TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_sessions_emp ON sessions(employee_id);

  CREATE TABLE salary_structures (
    employee_id       INTEGER PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
    basic             REAL NOT NULL DEFAULT 0,
    hra               REAL NOT NULL DEFAULT 0,
    special_allowance REAL NOT NULL DEFAULT 0,
    other_allowance   REAL NOT NULL DEFAULT 0,
    pf_applicable     INTEGER NOT NULL DEFAULT 0,
    professional_tax  REAL NOT NULL DEFAULT 0,
    tds               REAL NOT NULL DEFAULT 0,
    other_deduction   REAL NOT NULL DEFAULT 0,
    updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE attendance (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date        TEXT NOT NULL,
    check_in    TEXT,
    check_out   TEXT,
    status      TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present','half_day','absent')),
    work_mode   TEXT NOT NULL DEFAULT 'office' CHECK (work_mode IN ('office','wfh')),
    note        TEXT NOT NULL DEFAULT '',
    edited_by_admin INTEGER NOT NULL DEFAULT 0,
    UNIQUE (employee_id, date)
  );
  CREATE INDEX idx_att_date ON attendance(date);

  CREATE TABLE leave_types (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    code         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    annual_quota REAL NOT NULL DEFAULT 0,
    is_paid      INTEGER NOT NULL DEFAULT 1,
    active       INTEGER NOT NULL DEFAULT 1,
    color        TEXT NOT NULL DEFAULT 'blue'
  );

  CREATE TABLE leave_requests (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
    start_date    TEXT NOT NULL,
    end_date      TEXT NOT NULL,
    half_day      INTEGER NOT NULL DEFAULT 0,
    days          REAL NOT NULL,
    reason        TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
    review_note   TEXT NOT NULL DEFAULT '',
    reviewed_at   TEXT,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX idx_leave_emp ON leave_requests(employee_id, start_date);
  CREATE INDEX idx_leave_status ON leave_requests(status);

  CREATE TABLE leave_adjustments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    leave_type_id INTEGER NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
    year          INTEGER NOT NULL,
    days          REAL NOT NULL,
    reason        TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE holidays (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    date     TEXT NOT NULL UNIQUE,
    name     TEXT NOT NULL,
    optional INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE announcements (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL DEFAULT '',
    pinned     INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE payslips (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id       INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    month             TEXT NOT NULL,
    days_in_month     INTEGER NOT NULL,
    paid_days         REAL NOT NULL,
    lop_days          REAL NOT NULL,
    lop_override      INTEGER NOT NULL DEFAULT 0,
    basic             REAL NOT NULL DEFAULT 0,
    hra               REAL NOT NULL DEFAULT 0,
    special_allowance REAL NOT NULL DEFAULT 0,
    other_allowance   REAL NOT NULL DEFAULT 0,
    bonus             REAL NOT NULL DEFAULT 0,
    gross             REAL NOT NULL DEFAULT 0,
    pf                REAL NOT NULL DEFAULT 0,
    professional_tax  REAL NOT NULL DEFAULT 0,
    tds               REAL NOT NULL DEFAULT 0,
    other_deduction   REAL NOT NULL DEFAULT 0,
    total_deductions  REAL NOT NULL DEFAULT 0,
    reimbursement     REAL NOT NULL DEFAULT 0,
    net_pay           REAL NOT NULL DEFAULT 0,
    note              TEXT NOT NULL DEFAULT '',
    overrides         TEXT NOT NULL DEFAULT '{}',
    status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
    generated_at      TEXT NOT NULL,
    published_at      TEXT,
    UNIQUE (employee_id, month)
  );

  CREATE TABLE expenses (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    date        TEXT NOT NULL,
    category    TEXT NOT NULL,
    amount      REAL NOT NULL CHECK (amount > 0),
    description TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','paid')),
    review_note TEXT NOT NULL DEFAULT '',
    reviewed_at TEXT,
    payslip_id  INTEGER REFERENCES payslips(id) ON DELETE SET NULL,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX idx_exp_emp ON expenses(employee_id);

  CREATE TABLE activity_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id   INTEGER REFERENCES employees(id) ON DELETE SET NULL,
    action     TEXT NOT NULL,
    details    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  `,
  // v2 — reporting managers and who reviewed each leave request
  `
  ALTER TABLE employees ADD COLUMN manager_id INTEGER REFERENCES employees(id) ON DELETE SET NULL;
  CREATE INDEX idx_emp_manager ON employees(manager_id);
  ALTER TABLE leave_requests ADD COLUMN reviewed_by INTEGER REFERENCES employees(id) ON DELETE SET NULL;
  `,
];

export const REQUIRED_TABLES = [
  'settings', 'departments', 'employees', 'sessions', 'salary_structures', 'attendance',
  'leave_types', 'leave_requests', 'leave_adjustments', 'holidays', 'announcements',
  'payslips', 'expenses', 'activity_log',
];

export const DEFAULT_SETTINGS = {
  company_name: 'My Company',
  company_address: '',
  company_email: '',
  company_phone: '',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  working_days: '1,2,3,4,5', // 0=Sun … 6=Sat
  office_start_time: '10:00',
  lop_on_missing_attendance: 'false',
  expense_categories: 'Travel,Food,Internet,Office Supplies,Client Meeting,Other',
};

function migrate(conn) {
  const { user_version: version } = conn.prepare('PRAGMA user_version').get();
  for (let v = version; v < MIGRATIONS.length; v++) {
    conn.exec('BEGIN');
    try {
      conn.exec(MIGRATIONS[v]);
      conn.exec(`PRAGMA user_version = ${v + 1}`);
      conn.exec('COMMIT');
    } catch (err) {
      conn.exec('ROLLBACK');
      throw err;
    }
  }
  const ins = conn.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, val] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, val);
}

export function openDb(file) {
  if (db) db.close();
  dbPath = file;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db);
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

export function getDbPath() {
  return dbPath;
}

function clean(params) {
  if (params == null) return [];
  if (Array.isArray(params)) return params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
  const out = {};
  for (const [k, v] of Object.entries(params)) out[k] = v === undefined ? null : typeof v === 'boolean' ? Number(v) : v;
  return out;
}

function bind(stmt, method, params) {
  const p = clean(params);
  return Array.isArray(p) ? stmt[method](...p) : stmt[method](p);
}

export const q = {
  all: (sql, params) => bind(db.prepare(sql), 'all', params).map((r) => ({ ...r })),
  get: (sql, params) => {
    const r = bind(db.prepare(sql), 'get', params);
    return r ? { ...r } : undefined;
  },
  run: (sql, params) => bind(db.prepare(sql), 'run', params),
  exec: (sql) => db.exec(sql),
};

let txDepth = 0;
export function tx(fn) {
  if (txDepth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  txDepth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    txDepth--;
  }
}

export function getSettings() {
  const rows = q.all('SELECT key, value FROM settings');
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) s[r.key] = r.value;
  return s;
}

export function logActivity(actorId, action, details = '') {
  q.run('INSERT INTO activity_log (actor_id, action, details) VALUES (?, ?, ?)', [actorId ?? null, action, details]);
}
