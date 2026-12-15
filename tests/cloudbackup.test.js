// Cloud (GitHub release) backup: encryption, retention, and a full save → fresh-instance restore cycle
// against a fake GitHub API.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encrypt, decrypt, selectForDeletion, createCloudBackup, cloudBackupFromEnv } from '../server/cloudbackup.js';
import { createApp } from '../server/app.js';
import { closeDb } from '../server/db.js';
import { backupTo } from '../server/routes/admin.js';
import { resetLoginLimiter } from '../server/auth.js';
import { client, setupCompany, ADMIN } from './helpers.js';

const KEY = 'correct horse battery staple 42';
const TOKEN = 'test-token';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- minimal fake of the GitHub releases API ----------
function fakeGitHub() {
  let release = null;
  const assets = new Map(); // id -> { id, name, data }
  let nextId = 1;
  let failUploads = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://x');
    const json = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(obj === undefined ? '' : JSON.stringify(obj));
    };
    if (url.pathname.startsWith('/download/')) {
      // like S3: no GitHub token must be forwarded here
      if (req.headers.authorization) return json(400, { message: 'auth header leaked to storage' });
      const a = assets.get(Number(url.pathname.split('/')[2]));
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(a.data);
    }
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(401, { message: 'Bad credentials' });
    let m;
    if (req.method === 'GET' && url.pathname === '/repos/acme/hr-data/releases/tags/hrms-db-backups') {
      return release ? json(200, release) : json(404, { message: 'Not Found' });
    }
    if (req.method === 'POST' && url.pathname === '/repos/acme/hr-data/releases') {
      release = { id: 77, tag_name: JSON.parse(body).tag_name };
      return json(201, release);
    }
    if ((m = url.pathname.match(/^\/repos\/acme\/hr-data\/releases\/77\/assets$/))) {
      if (req.method === 'GET') {
        const all = [...assets.values()].map(({ id, name }) => ({ id, name }));
        const per = Number(url.searchParams.get('per_page')) || 30;
        const page = Number(url.searchParams.get('page')) || 1;
        return json(200, all.slice((page - 1) * per, page * per));
      }
      if (req.method === 'POST') {
        if (failUploads > 0) {
          failUploads--;
          return json(502, { message: 'Bad gateway' });
        }
        const id = nextId++;
        assets.set(id, { id, name: url.searchParams.get('name'), data: body });
        return json(201, { id });
      }
    }
    if ((m = url.pathname.match(/^\/repos\/acme\/hr-data\/releases\/assets\/(\d+)$/))) {
      const id = Number(m[1]);
      if (req.method === 'DELETE') {
        assets.delete(id);
        return json(204);
      }
      if (req.method === 'GET' && req.headers.accept === 'application/octet-stream') {
        res.writeHead(302, { Location: `http://127.0.0.1:${server.address().port}/download/${id}` });
        return res.end();
      }
    }
    return json(404, { message: `unhandled ${req.method} ${url.pathname}` });
  });
  return {
    server,
    assets,
    failNextUploads: (n) => {
      failUploads = n;
    },
    start: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`))),
    stop: () => new Promise((r) => server.close(r)),
  };
}

const quiet = { log() {}, error() {} };

describe('cloud backup building blocks', () => {
  test('encrypt / decrypt round trip; wrong key or tampering is rejected', () => {
    const plain = Buffer.from('SQLite format 3\u0000' + 'x'.repeat(5000));
    const blob = encrypt(plain, KEY);
    assert.ok(blob.length < plain.length, 'data is compressed');
    assert.ok(!blob.includes(Buffer.from('xxxxxxxx')), 'data is not readable');
    assert.deepEqual(decrypt(blob, KEY), plain);
    assert.throws(() => decrypt(blob, 'another key that is wrong!!'), /decrypted/);
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;
    assert.throws(() => decrypt(tampered, KEY), /decrypted/);
    assert.throws(() => decrypt(Buffer.from('nope'), KEY), /Not an HRMS/);
  });

  test('retention keeps the 30 newest plus one per day for 90 days', () => {
    const names = [];
    const now = new Date('2026-12-15T12:00:00Z');
    for (let d = 0; d < 120; d++) {
      for (const h of ['09', '13', '17']) {
        const day = new Date(now.getTime() - d * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
        names.push(`hrms-${day}T${h}0000Z.db.gz.enc`);
      }
    }
    names.push('something-else.txt');
    const drop = new Set(selectForDeletion(names, { now }));
    const kept = names.filter((n) => n.startsWith('hrms-') && !drop.has(n));
    assert.ok(!drop.has('something-else.txt'), 'unknown files are never deleted');
    assert.ok(kept.includes(names[0]), 'newest kept');
    assert.ok(kept.length >= 90 && kept.length <= 30 + 91, `kept ${kept.length}`);
    assert.ok(!kept.some((n) => n < 'hrms-20260915'), 'nothing older than 90 days');
  });

  test('configuration from environment', () => {
    assert.equal(cloudBackupFromEnv({}), null);
    assert.throws(() => cloudBackupFromEnv({ CLOUD_BACKUP_REPO: 'a/b' }), /missing CLOUD_BACKUP_TOKEN, CLOUD_BACKUP_KEY/);
    assert.throws(() => cloudBackupFromEnv({ CLOUD_BACKUP_REPO: 'nope', CLOUD_BACKUP_TOKEN: 't', CLOUD_BACKUP_KEY: KEY }), /owner\/repository/);
    assert.throws(() => cloudBackupFromEnv({ CLOUD_BACKUP_REPO: 'a/b', CLOUD_BACKUP_TOKEN: 't', CLOUD_BACKUP_KEY: 'short' }), /16 characters/);
    assert.ok(cloudBackupFromEnv({ CLOUD_BACKUP_REPO: 'a/b', CLOUD_BACKUP_TOKEN: 't', CLOUD_BACKUP_KEY: KEY }));
  });
});

describe('cloud backup with the real app', () => {
  let gh;
  let base;
  const dirs = [];
  before(async () => {
    gh = fakeGitHub();
    base = await gh.start();
  });
  after(async () => {
    await gh.stop();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  });

  const newCloud = (opts = {}) => {
    const c = createCloudBackup({ repo: 'acme/hr-data', token: TOKEN, passphrase: KEY, apiBase: base, uploadBase: base, delayMs: 50, log: quiet, ...opts });
    c.setSnapshot((file) => backupTo(file));
    return c;
  };
  async function startInstance(cloud) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-cloud-'));
    dirs.push(dir);
    const dbFile = path.join(dir, 'hrms.db');
    const restored = await cloud.restore(dbFile);
    const app = createApp({ dbFile, backupDir: path.join(dir, 'backups'), cloud });
    resetLoginLimiter();
    const server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    return {
      restored, url: `http://127.0.0.1:${server.address().port}`,
      stop: async () => {
        await new Promise((r) => server.close(r));
        closeDb();
      },
    };
  }
  const waitFor = async (fn, ms = 5000) => {
    const t0 = Date.now();
    while (!(await fn())) {
      if (Date.now() - t0 > ms) throw new Error('timed out');
      await sleep(25);
    }
  };

  test('first start has no copy; a change is saved encrypted; a fresh instance restores it', async () => {
    const cloud1 = newCloud();
    const a = await startInstance(cloud1);
    assert.equal(a.restored, null);
    const admin = await setupCompany(a.url);
    await admin.post('/api/admin/departments', { name: 'Cloud Team' });
    await waitFor(() => gh.assets.size > 0 && !cloud1.state.dirty && !cloud1.state.saving);
    const [asset] = [...gh.assets.values()];
    assert.match(asset.name, /^hrms-\d{8}T\d{6}Z\.db\.gz\.enc$/);
    assert.ok(!asset.data.includes(Buffer.from('Acme Labs')), 'company name is not readable in the stored file');
    const status = (await admin.get('/api/admin/cloud-backup')).data;
    assert.equal(status.enabled, true);
    assert.equal(status.repo, 'acme/hr-data');
    assert.ok(status.last_saved_at);
    await a.stop();

    // a brand new instance (empty disk) gets everything back
    const b = await startInstance(newCloud());
    const newest = [...gh.assets.values()].map((x) => x.name).sort().pop();
    assert.equal(b.restored, newest);
    const c = client(b.url);
    assert.equal((await c.post('/api/auth/login', ADMIN)).status, 200);
    const depts = (await c.get('/api/departments')).data.map((d) => d.name);
    assert.ok(depts.includes('Cloud Team'));
    assert.equal((await c.get('/api/settings/public')).data.company_name, 'Acme Labs');
    await b.stop();
  });

  test('failed uploads are reported and retried; flush saves pending changes before shutdown', async () => {
    const cloud = newCloud();
    const a = await startInstance(cloud);
    const admin = client(a.url);
    assert.equal((await admin.post('/api/auth/login', ADMIN)).status, 200);
    const before = gh.assets.size;
    gh.failNextUploads(1);
    await admin.post('/api/admin/departments', { name: 'Retry Team' });
    await waitFor(() => cloud.state.last_error);
    assert.match((await admin.get('/api/admin/cloud-backup')).data.last_error, /502/);
    await waitFor(() => !cloud.state.last_error && gh.assets.size > before);

    // a change right before shutdown is saved by flush()
    await admin.post('/api/admin/departments', { name: 'Last Minute Team' });
    await cloud.flush();
    assert.equal(cloud.state.dirty, false);
    await a.stop();
    const b = await startInstance(newCloud());
    const c = client(b.url);
    await c.post('/api/auth/login', ADMIN);
    assert.ok((await c.get('/api/departments')).data.some((d) => d.name === 'Last Minute Team'));
    // manual "Save now" works and is admin-only
    assert.equal((await c.post('/api/admin/cloud-backup')).status, 200);
    assert.equal((await client(b.url).post('/api/admin/cloud-backup')).status, 401);
    await b.stop();
  });

  test('a wrong key refuses to restore instead of starting empty', async () => {
    const wrong = newCloud({ passphrase: 'this is not the right key!!' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-cloud-'));
    dirs.push(dir);
    await assert.rejects(() => wrong.restore(path.join(dir, 'hrms.db')), /decrypted/);
    assert.equal(fs.existsSync(path.join(dir, 'hrms.db')), false);
  });

  test('servers without cloud backup report it as disabled', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hrms-cloud-'));
    dirs.push(dir);
    const app = createApp({ dbFile: path.join(dir, 'hrms.db') });
    const server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    const url = `http://127.0.0.1:${server.address().port}`;
    const admin = await setupCompany(url);
    assert.deepEqual((await admin.get('/api/admin/cloud-backup')).data, { enabled: false });
    assert.equal((await admin.post('/api/admin/cloud-backup')).status, 400);
    await new Promise((r) => server.close(r));
    closeDb();
  });
});
