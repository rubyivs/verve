import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';
import { createFeedbackStore } from '../server/feedback.js';
import { openDb } from '../server/db.js';
let server, base, db;
before(async () => {
  delete process.env.ORS_API_KEY;
  db = openDb(':memory:');
  server = createServer(db, {
    survey: createFeedbackStore(db, {
      mode: 'sqlite',
      token: 'test-token-at-least-24-characters'
    })
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await new Promise(r => server.close(r));
  db.close();
});
async function post(path, obj) {
  const r = await fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(obj)
  });
  return {
    status: r.status,
    data: await r.json()
  };
}
test('catalog: 6 cities, 60 distinct records', async () => {
  const j = await (await fetch(base + '/api/catalog')).json();
  assert.equal(j.cities.length, 6);
  assert.equal(j.places.length, 60);
  assert.equal(new Set(j.places.map(p => p.id)).size, 60);
});
test('plan obeys budget and reports estimate', async () => {
  const {
    status,
    data
  } = await post('/api/plan', {
    city: 'rome',
    budget: 240,
    styles: ['antiquity']
  });
  assert.equal(status, 200);
  assert.ok(data.stops.length);
  assert.ok(data.totalMinutes <= 240);
  assert.equal(data.mode, 'estimate');
  assert.ok(data.stops.every(p => p.styles.includes('antiquity')));
});
test('manual order and over budget', async () => {
  const {
    data
  } = await post('/api/plan', {
    city: 'rome',
    budget: 30,
    order: ['rome-04', 'rome-01']
  });
  assert.deepEqual(data.stops.map(p => p.id), ['rome-04', 'rome-01']);
  assert.equal(data.overBudget, true);
});
test('impossible required reported', async () => {
  const {
    data
  } = await post('/api/plan', {
    city: 'rome',
    budget: 30,
    required: ['rome-04']
  });
  assert.deepEqual(data.unfulfilled, ['rome-04']);
});
test('reject invalid city and ids', async () => {
  assert.equal((await post('/api/plan', {
    city: 'mars',
    budget: 240
  })).status, 400);
  assert.equal((await post('/api/plan', {
    city: 'rome',
    budget: 240,
    order: ['paris-01']
  })).status, 400);
});
test('all cities generate a route', async () => {
  for (const city of ['rome', 'florence', 'paris', 'vienna', 'amsterdam', 'lviv']) {
    const {
      data
    } = await post('/api/plan', {
      city,
      budget: 240
    });
    assert.ok(data.stops.length);
    assert.ok(data.stops.every(p => p.city === city));
    assert.ok(data.totalMinutes <= 240);
  }
});
test('SUS maximum and minimum, export', async () => {
  assert.equal((await post('/api/feedback', {
    consent: true,
    answers: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1]
  })).data.score, 100);
  assert.equal((await post('/api/feedback', {
    consent: true,
    answers: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5]
  })).data.score, 0);
  const rows = await (await fetch(base + '/api/feedback', {
    headers: {
      Authorization: 'Bearer test-token-at-least-24-characters'
    }
  })).json();
  assert.equal(rows.length, 2);
});
test('reject invalid SUS', async () => assert.equal((await post('/api/feedback', {
  consent: true,
  answers: [5]
})).status, 400));
test('static files available', async () => {
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/app.js')).status, 200);
  assert.equal((await fetch(base + '/data/catalog.json')).status, 404);
});
test('all catalogue photos are bundled and attributed without remote API', async () => {
  const catalog = await (await fetch(base + '/api/catalog')).json();
  const titles = new Set([...catalog.cities, ...catalog.places].map(p => p.wiki));
  assert.equal(titles.size, 66);
  assert.equal(Object.keys(catalog.photos).length, titles.size);
  for (const title of titles) {
    const r = await fetch(base + '/api/photo?title=' + encodeURIComponent(title));
    assert.equal(r.status, 200, title);
    const { photo } = await r.json();
    assert.deepEqual(photo, catalog.photos[title]);
    assert.equal(photo.curated, true);
    assert.match(photo.url, /^\/photos\/[a-f0-9]+\.jpg$/);
    assert.ok(photo.author && photo.license && photo.source && photo.licenseUrl && photo.alternates.length >= 1, title);
    const response = await fetch(base + photo.url);
    assert.equal(response.status, 200, title);
    assert.equal(response.headers.get('content-type'), 'image/jpeg');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, title);
  }
});
test('all six city cover photos have attribution', async () => {
  for (const title of ['Rome', 'Florence', 'Paris', 'Vienna', 'Amsterdam', 'Lviv']) {
    const {
      photo
    } = await (await fetch(base + '/api/photo?title=' + title)).json();
    assert.ok(photo?.author && photo?.licenseUrl);
  }
});
test('private survey export, no anonymous access or query-token access', async () => {
  for (const path of ['/api/feedback', '/api/feedback?token=test-token-at-least-24-characters']) assert.equal((await fetch(base + path)).status, 401);
  assert.equal((await fetch(base + '/api/feedback', {
    headers: {
      Authorization: 'Bearer wrong'
    }
  })).status, 401);
});
test('survey consent required; comments are not collected', async () => {
  const answers = Array(10).fill(3);
  assert.equal((await post('/api/feedback', {
    answers
  })).status, 400);
  assert.equal((await post('/api/feedback', {
    answers,
    consent: true,
    comment: 'ignore me'
  })).status, 200);
  const rows = await (await fetch(base + '/api/feedback', {
    headers: {
      Authorization: 'Bearer test-token-at-least-24-characters'
    }
  })).json();
  assert.equal(rows.at(-1).score, 50);
  assert.equal('comment' in rows.at(-1), false);
});
test('health check and security headers', async () => {
  const r = await fetch(base + '/health');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).version, '1.4.1');
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
test('reject malformed JSON body and cross-site submission', async () => {
  assert.equal((await post('/api/plan', null)).status, 400);
  assert.equal((await fetch(base + '/api/plan', {
    method: 'POST',
    body: '{}'
  })).status, 415);
  assert.equal((await fetch(base + '/api/plan', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site'
    },
    body: '{}'
  })).status, 403);
});

test('manual editing keeps first occurrences, accepts clearing and respects optimize', async () => {
  const input = {city: 'rome', budget: 30, required: ['rome-01']};
  const order = ['rome-08', 'rome-02', 'rome-08'];
  const manual = await post('/api/plan', {...input, order});
  assert.deepEqual(manual.data.stops.map(p => p.id), order.slice(0, 2));
  assert.deepEqual(manual.data.unfulfilled, input.required);
  assert.equal(manual.data.overBudget, true);
  const optimized = await post('/api/plan', {...input, order, optimize: true});
  assert.deepEqual(optimized.data.stops.map(p => p.id), ['rome-02', 'rome-08']);
  const empty = await post('/api/plan', {...input, order: []});
  assert.deepEqual(empty.data.stops, []);
  assert.equal(empty.data.totalMinutes, 0);
});
