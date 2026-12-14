// Run locally. Token is read from environment or .env, never from URL/arguments.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
} catch {}
const token = process.env.FEEDBACK_EXPORT_TOKEN?.trim();
const base = new URL(process.env.VERVE_EXPORT_URL || 'http://127.0.0.1:4173');
if (!token || token.length < 24) throw Error('Set FEEDBACK_EXPORT_TOKEN locally');
if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname))) throw Error('Remote export requires HTTPS');
const r = await fetch(new URL('/api/feedback', base), {
  headers: {
    Authorization: 'Bearer ' + token
  },
  redirect: 'error',
  signal: AbortSignal.timeout(60000)
});
if (!r.ok) throw Error('Export failed: HTTP ' + r.status);
const rows = await r.json();
if (!Array.isArray(rows)) throw Error('Invalid export');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = path.resolve('private-exports');
fs.mkdirSync(dir, {
  recursive: true
});
const file = path.join(dir, 'verve-sus-' + stamp + '.json');
fs.writeFileSync(file, JSON.stringify(rows, null, 2), {
  flag: 'wx',
  mode: 0o600
});
console.log('Exported ' + rows.length + ' responses to ' + file);
