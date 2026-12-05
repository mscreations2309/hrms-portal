import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { dailyBackup } from './routes/admin.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const backupDir = path.join(dataDir, 'backups');
const port = Number(process.env.PORT) || 3000;
const production = process.env.NODE_ENV === 'production';

const app = createApp({
  dbFile: path.join(dataDir, 'hrms.db'),
  secureCookies: process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === 'true' : production,
  trustProxy: process.env.TRUST_PROXY ? process.env.TRUST_PROXY === 'true' : production,
  backupDir,
  staticDir: path.join(root, 'dist'),
  setupKey: process.env.SETUP_KEY || '',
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
  console.log(`HRMS running on http://localhost:${port}  (data: ${dataDir})`);
});
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
