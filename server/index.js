import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { closeDb, openDb } from './db.js';
import { backupTo, dailyBackup } from './routes/admin.js';
import { cloudBackupFromEnv } from './cloudbackup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const dbFile = path.join(dataDir, 'hrms.db');
const backupDir = path.join(dataDir, 'backups');
const port = Number(process.env.PORT) || 3000;
const production = process.env.NODE_ENV === 'production';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ----- off-site backup (for hosts without a persistent disk) -----
const cloud = cloudBackupFromEnv();
if (cloud) {
  cloud.setSnapshot((file) => backupTo(file));
  // Never start with an empty database because GitHub was briefly unreachable: retry, then give up
  // (the host restarts the service) rather than risk overwriting real data.
  for (let attempt = 1; ; attempt++) {
    try {
      await cloud.restore(dbFile);
      break;
    } catch (err) {
      console.error(`Cloud backup: restore attempt ${attempt} failed: ${err.message}`);
      if (attempt >= 5 || /decrypt/.test(err.message)) {
        console.error('Cloud backup: cannot restore data — refusing to start with an empty database.');
        process.exit(1);
      }
      await sleep(attempt * 3000);
    }
  }
}

const app = createApp({
  dbFile,
  secureCookies: process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === 'true' : production,
  trustProxy: process.env.TRUST_PROXY ? process.env.TRUST_PROXY === 'true' : production,
  backupDir,
  staticDir: path.join(root, 'dist'),
  setupKey: process.env.SETUP_KEY || '',
  cloud,
});

function runBackup() {
  try {
    dailyBackup(backupDir, Number(process.env.BACKUP_KEEP_DAYS) || 30);
  } catch (err) {
    console.error('Automatic backup failed:', err);
  }
}
runBackup();
setInterval(runBackup, 6 * 3600 * 1000).unref();

const server = app.listen(port, () => {
  console.log(`HRMS running on http://localhost:${port}  (data: ${dataDir}${cloud ? `, cloud backup: ${cloud.state.repo}` : ''})`);
});

if (cloud) {
  // During a redeploy the previous instance saves its final changes when it is stopped, which can
  // be after this instance restored. If nothing has changed here yet, pick up that newer copy.
  const reconcile = async () => {
    const s = cloud.state;
    if (s.dirty || s.saving || s.last_saved_name) return;
    try {
      const newest = await cloud.latestName();
      if (newest && newest !== s.restored_from) {
        const tmp = path.join(os.tmpdir(), `hrms-reconcile-${process.pid}.db`);
        const previous = s.restored_from;
        await cloud.restore(tmp); // download first; the live database stays open meanwhile
        if (s.dirty || s.saving || s.last_saved_name) {
          s.restored_from = previous; // a change arrived while downloading: keep local data
        } else {
          // swap synchronously, so no request can see a closed database
          closeDb();
          for (const ext of ['', '-wal', '-shm']) fs.rmSync(dbFile + ext, { force: true });
          fs.copyFileSync(tmp, dbFile);
          openDb(dbFile);
          console.log(`Cloud backup: switched to newer copy ${newest} saved by the previous instance.`);
        }
        fs.rmSync(tmp, { force: true });
      }
    } catch (err) {
      console.error('Cloud backup: reconcile failed:', err.message);
    }
  };
  for (const s of [30, 90, 180]) setTimeout(reconcile, s * 1000).unref();
}

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    setTimeout(() => process.exit(0), 25000).unref(); // hosts allow ~30 s to shut down
    if (cloud) {
      try {
        await cloud.flush();
        if (cloud.state.last_saved_name) console.log(`Cloud backup: saved ${cloud.state.last_saved_name} before shutdown.`);
      } catch (err) {
        console.error('Cloud backup: final save failed:', err.message);
      }
    }
    process.exit(0);
  });
}
