// Encrypted off-site copies of the database, stored as assets of a GitHub release in a private
// repository. This lets the portal run on hosts without a persistent disk (e.g. Render's free
// plan): the latest copy is restored on start-up and a fresh copy is uploaded shortly after
// every change and before shutdown.
//
// File format: "HRMSENC1" | salt(16) | iv(12) | auth tag(16) | AES-256-GCM(gzip(sqlite file))
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const MAGIC = Buffer.from('HRMSENC1');
const TAG = 'hrms-db-backups';
const NAME_RE = /^hrms-(\d{8}T\d{6}Z)\.db\.gz\.enc$/;

export function encrypt(plain, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(zlib.gzipSync(plain)), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob, passphrase) {
  if (blob.length < 52 || !blob.subarray(0, 8).equals(MAGIC)) throw new Error('Not an HRMS cloud backup');
  const salt = blob.subarray(8, 24);
  const iv = blob.subarray(24, 36);
  const tag = blob.subarray(36, 52);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  let packed;
  try {
    packed = Buffer.concat([decipher.update(blob.subarray(52)), decipher.final()]);
  } catch {
    throw new Error('Cloud backup could not be decrypted — is CLOUD_BACKUP_KEY correct?');
  }
  return zlib.gunzipSync(packed);
}

const stampName = (d = new Date()) => `hrms-${d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.db.gz.enc`;

/** Which assets to keep: the newest `keepRecent`, plus the newest of each day for `keepDays` days. */
export function selectForDeletion(names, { keepRecent = 30, keepDays = 90, now = new Date() } = {}) {
  const sorted = names.filter((n) => NAME_RE.test(n)).sort().reverse();
  const keep = new Set(sorted.slice(0, keepRecent));
  const cutoff = new Date(now.getTime() - keepDays * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
  const seenDays = new Set();
  for (const n of sorted) {
    const day = NAME_RE.exec(n)[1].slice(0, 8);
    if (day >= cutoff && !seenDays.has(day)) {
      seenDays.add(day);
      keep.add(n);
    }
  }
  return sorted.filter((n) => !keep.has(n));
}

export function createCloudBackup({
  repo, token, passphrase, apiBase = 'https://api.github.com', uploadBase = 'https://uploads.github.com',
  delayMs = 60_000, log = console, snapshot = null,
}) {
  const state = {
    enabled: true, repo, restored_from: null, last_saved_at: null, last_saved_name: null, last_error: null,
    dirty: false, saving: false,
  };
  let releaseId = null;
  let timer = null;
  let running = null;

  async function gh(method, url, { body, headers = {}, raw = false } = {}) {
    const res = await fetch(url.startsWith('http') ? url : apiBase + url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'hrms-portal',
        Accept: 'application/vnd.github+json', ...headers,
      },
      body,
      redirect: 'follow',
    });
    if (res.status === 404 && method === 'GET' && !raw) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub ${method} ${url} failed: ${res.status} ${text.slice(0, 200)}`);
    }
    if (raw) return Buffer.from(await res.arrayBuffer());
    return res.status === 204 ? null : res.json();
  }

  // Asset downloads redirect to a storage URL; follow it ourselves so the token is never sent there.
  async function download(assetId) {
    const res = await fetch(`${apiBase}/repos/${repo}/releases/assets/${assetId}`, {
      headers: { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'hrms-portal', Accept: 'application/octet-stream' },
      redirect: 'manual',
    });
    let final = res;
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      final = await fetch(res.headers.get('location'), { headers: { 'User-Agent': 'hrms-portal' } });
    }
    if (!final.ok) throw new Error(`GitHub asset download failed: ${final.status}`);
    return Buffer.from(await final.arrayBuffer());
  }

  async function release() {
    if (releaseId) return releaseId;
    let rel = await gh('GET', `/repos/${repo}/releases/tags/${TAG}`);
    if (!rel) {
      rel = await gh('POST', `/repos/${repo}/releases`, {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag_name: TAG, name: 'HRMS database backups',
          body: 'Encrypted backups written automatically by the HRMS portal. Do not edit or delete.',
        }),
      });
    }
    releaseId = rel.id;
    return releaseId;
  }

  async function listAssets() {
    const id = await release();
    const out = [];
    for (let page = 1; page < 50; page++) {
      const batch = await gh('GET', `/repos/${repo}/releases/${id}/assets?per_page=100&page=${page}`);
      out.push(...(batch || []).filter((a) => NAME_RE.test(a.name)));
      if (!batch || batch.length < 100) break;
    }
    return out.sort((a, b) => b.name.localeCompare(a.name));
  }

  async function latestName() {
    return (await listAssets())[0]?.name ?? null;
  }

  /** Download the newest copy into `dbFile`. Returns the asset name, or null when none exist yet. */
  async function restore(dbFile) {
    const [latest] = await listAssets();
    if (!latest) {
      log.log('Cloud backup: no copies yet — starting with an empty database.');
      return null;
    }
    const blob = await download(latest.id);
    const plain = decrypt(blob, passphrase);
    if (plain.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') throw new Error('Cloud backup does not contain a database');
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(dbFile + ext, { force: true });
    fs.writeFileSync(dbFile, plain);
    state.restored_from = latest.name;
    log.log(`Cloud backup: restored ${latest.name} (${Math.round(plain.length / 1024)} KB).`);
    return latest.name;
  }

  /** Upload a snapshot now. `snapshot(file)` must write a consistent copy of the database to `file`. */
  async function save() {
    if (!snapshot) throw new Error('Cloud backup has no snapshot function');
    if (running) {
      state.dirty = true;
      return running;
    }
    state.dirty = false;
    state.saving = true;
    running = (async () => {
      const tmp = path.join(os.tmpdir(), `hrms-cloud-${process.pid}-${Date.now()}.db`);
      try {
        snapshot(tmp);
        const blob = encrypt(fs.readFileSync(tmp), passphrase);
        const id = await release();
        let name = stampName();
        if (name === state.last_saved_name) name = stampName(new Date(Date.now() + 1000));
        await gh('POST', `${uploadBase}/repos/${repo}/releases/${id}/assets?name=${encodeURIComponent(name)}`, {
          headers: { 'Content-Type': 'application/octet-stream' }, body: blob,
        });
        state.last_saved_at = new Date().toISOString();
        state.last_saved_name = name;
        state.last_error = null;
        // prune old copies (failures here are not fatal)
        try {
          const assets = await listAssets();
          const drop = new Set(selectForDeletion(assets.map((a) => a.name)));
          for (const a of assets) if (drop.has(a.name)) await gh('DELETE', `/repos/${repo}/releases/assets/${a.id}`);
        } catch (err) {
          log.error('Cloud backup: pruning failed:', err.message);
        }
      } catch (err) {
        state.dirty = true; // try again later
        state.last_error = err.message;
        log.error('Cloud backup: upload failed:', err.message);
        throw err;
      } finally {
        fs.rmSync(tmp, { force: true });
        state.saving = false;
        running = null;
      }
    })();
    try {
      await running;
    } finally {
      if (state.dirty && !timer) schedule();
    }
    return undefined;
  }

  function schedule() {
    state.dirty = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      save().catch(() => {});
    }, delayMs);
    timer.unref?.();
  }

  /** Upload any pending change immediately (used on shutdown). */
  async function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (running) await running.catch(() => {});
    if (state.dirty) await save();
  }

  const setSnapshot = (fn) => {
    snapshot = fn;
  };
  return { state, restore, save, schedule, flush, latestName, listAssets, setSnapshot };
}

/** Build from environment variables; returns null when cloud backup is not configured. */
export function cloudBackupFromEnv(env = process.env) {
  const repo = env.CLOUD_BACKUP_REPO;
  const token = env.CLOUD_BACKUP_TOKEN;
  const passphrase = env.CLOUD_BACKUP_KEY;
  if (!repo && !token && !passphrase) return null;
  const missing = [['CLOUD_BACKUP_REPO', repo], ['CLOUD_BACKUP_TOKEN', token], ['CLOUD_BACKUP_KEY', passphrase]].filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Cloud backup is partly configured — missing ${missing.join(', ')}`);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('CLOUD_BACKUP_REPO must look like owner/repository');
  if (passphrase.length < 16) throw new Error('CLOUD_BACKUP_KEY must be at least 16 characters');
  return createCloudBackup({
    repo, token, passphrase,
    apiBase: env.CLOUD_BACKUP_API || 'https://api.github.com',
    uploadBase: env.CLOUD_BACKUP_UPLOADS || env.CLOUD_BACKUP_API || 'https://uploads.github.com',
    delayMs: (Number(env.CLOUD_BACKUP_DELAY_SECONDS) || 60) * 1000,
  });
}
