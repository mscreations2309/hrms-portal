// Starts the production server on a fresh, throw-away data directory for browser tests.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const dir = path.join(os.tmpdir(), 'hrms-e2e-data');
fs.rmSync(dir, { recursive: true, force: true });
process.env.DATA_DIR = dir;
process.env.PORT = process.env.PORT || '4173';
await import('../server/index.js');
