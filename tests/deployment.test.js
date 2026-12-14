import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createServer } from '../server/index.js';
import { createFeedbackStore, surveyConfig, authorized } from '../server/feedback.js';
const token = 'this-is-a-test-export-token-only';
test('public defaults to off; unsafe public SQLite and incomplete Supabase configuration fail', () => {
  assert.equal(surveyConfig({
    RENDER: 'true'
  }).mode, 'off');
  assert.equal(surveyConfig({}).mode, 'sqlite');
  assert.throws(() => surveyConfig({
    RENDER: 'true',
    FEEDBACK_MODE: 'sqlite'
  }));
  assert.throws(() => surveyConfig({
    FEEDBACK_MODE: 'supabase'
  }));
  assert.throws(() => surveyConfig({
    FEEDBACK_EXPORT_TOKEN: 'short'
  }));
  assert.equal(authorized('Bearer ' + token, token), true);
  assert.equal(authorized('Bearer wrong', token), false);
});
test('SQLite survey survives reopening database', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verve-'));
  const file = path.join(dir, 'verve.sqlite');
  let db = openDb(file);
  try {
    await createFeedbackStore(db, {
      mode: 'sqlite',
      token
    }).insert({
      created: '2026-12-01T00:00:00Z',
      answers: Array(10).fill(3),
      score: 50
    });
    db.close();
    db = openDb(file);
    assert.equal((await createFeedbackStore(db, {
      mode: 'sqlite',
      token
    }).list())[0].score, 50);
  } finally {
    db.close();
    fs.rmSync(dir, {
      recursive: true,
      force: true
    });
  }
});
test('Supabase storage uses secret server-side and paginates; mock transport', async () => {
  const db = openDb(':memory:');
  try {
    const config = surveyConfig({
      FEEDBACK_MODE: 'supabase',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SECRET_KEY: 'sb_secret_mock',
      FEEDBACK_EXPORT_TOKEN: token
    });
    let calls = 0;
    const store = createFeedbackStore(db, config, async (url, opts) => {
      calls++;
      assert.equal(opts.headers.apikey, 'sb_secret_mock');
      assert.ok(url.startsWith('https://example.supabase.co/rest/v1/verve_feedback'));
      if (opts.method === 'POST') {
        assert.equal(JSON.parse(opts.body).score, 50);
        return new Response(null, {
          status: 201
        });
      }
      return Response.json(url.endsWith('gt.0') ? [{
        id: 1,
        score: 50
      }] : []);
    });
    await store.insert({
      created: 'now',
      answers: Array(10).fill(3),
      score: 50
    });
    assert.deepEqual(await store.list(), [{
      id: 1,
      score: 50
    }]);
    assert.equal(calls, 3);
  } finally {
    db.close();
  }
});
test('public demo rejects feedback and limits requests', async () => {
  const db = openDb(':memory:');
  const server = createServer(db, {
    survey: createFeedbackStore(db, {
      mode: 'off',
      token: ''
    }),
    limits: {
      plan: 1,
      photo: 1,
      feedback: 1,
      export: 1
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const cat = await (await fetch(base + '/api/catalog')).json();
    assert.equal(cat.feedbackEnabled, false);
    const post = (url, body) => fetch(base + url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });
    assert.equal((await post('/api/feedback', {
      consent: true,
      answers: Array(10).fill(3)
    })).status, 503);
    assert.equal((await post('/api/plan', {
      city: 'rome',
      budget: 240
    })).status, 200);
    const r = await post('/api/plan', {
      city: 'rome',
      budget: 240
    });
    assert.equal(r.status, 429);
    assert.ok(r.headers.get('retry-after'));
  } finally {
    await new Promise(r => server.close(r));
    db.close();
  }
});
