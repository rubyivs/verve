// Survey storage: never silently fall back to ephemeral storage on a public host.
import { createHash, timingSafeEqual } from 'node:crypto';
export function surveyConfig(env = process.env) {
  const mode = env.FEEDBACK_MODE || (env.RENDER === 'true' || env.HOST === '0.0.0.0' || env.NODE_ENV === 'production' ? 'off' : 'sqlite');
  if (!['off', 'sqlite', 'supabase'].includes(mode)) throw Error('Invalid FEEDBACK_MODE');
  const token = env.FEEDBACK_EXPORT_TOKEN?.trim() || '';
  if (token && token.length < 24) throw Error('FEEDBACK_EXPORT_TOKEN must be at least 24 characters');
  if (mode === 'sqlite' && (env.RENDER === 'true' || env.NODE_ENV === 'production' || env.HOST === '0.0.0.0') && !env.VERVE_DATA_DIR) throw Error('Public SQLite surveys require VERVE_DATA_DIR on a persistent disk');
  const url = env.SUPABASE_URL?.trim() || '',
    secret = env.SUPABASE_SECRET_KEY?.trim() || '';
  if (mode === 'supabase' && (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !secret.startsWith('sb_secret_'))) throw Error('Configure SUPABASE_URL and server-only SUPABASE_SECRET_KEY');
  if (mode === 'supabase' && !token) throw Error('Configure FEEDBACK_EXPORT_TOKEN before collecting responses');
  if (mode === 'sqlite' && (env.RENDER === 'true' || env.NODE_ENV === 'production' || env.HOST === '0.0.0.0') && !token) throw Error('Configure FEEDBACK_EXPORT_TOKEN before collecting responses');
  return {
    mode,
    token,
    url: url.replace(/\/$/, ''),
    secret
  };
}
export function authorized(header, token) {
  if (!token || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const digest = s => createHash('sha256').update(s).digest();
  return timingSafeEqual(digest(header.slice(7)), digest(token));
}
export function createFeedbackStore(db, config = surveyConfig(), request = fetch) {
  async function remote(query = '', record) {
    const r = await request(config.url + '/rest/v1/verve_feedback' + query, {
      method: record ? 'POST' : 'GET',
      headers: {
        apikey: config.secret,
        Accept: 'application/json',
        ...(record ? {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        } : {})
      },
      ...(record ? {
        body: JSON.stringify(record)
      } : {}),
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) throw Error('Survey database unavailable');
    return record ? undefined : r.json();
  }
  return {
    mode: config.mode,
    token: config.token,
    async insert(record) {
      if (config.mode === 'supabase') return remote('', record);
      if (config.mode !== 'sqlite') throw Error('Survey disabled');
      db.prepare('INSERT INTO feedback(created,answers,score,comment) VALUES(?,?,?,?)').run(record.created, JSON.stringify(record.answers), record.score, '');
    },
    async list() {
      if (config.mode === 'sqlite') return db.prepare('SELECT id,created,answers,score FROM feedback ORDER BY id').all().map(r => ({
        ...r,
        answers: JSON.parse(r.answers)
      }));
      if (config.mode !== 'supabase') return [];
      const rows = [];
      let cursor = 0;
      while (true) {
        const batch = await remote('?select=id,created,answers,score&order=id.asc&limit=1000&id=gt.' + cursor);
        if (!Array.isArray(batch)) throw Error('Invalid survey database response');
        if (!batch.length) return rows;
        rows.push(...batch);
        const next = batch.at(-1).id;
        if (!Number.isSafeInteger(next) || next <= cursor) throw Error('Invalid survey cursor');
        cursor = next;
        if (rows.length > 20000) throw Error('Export limit exceeded; use database dashboard');
      }
    }
  };
}
