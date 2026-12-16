import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { surveyConfig, createFeedbackStore, authorized } from './feedback.js';
import { openDb, cities, getPlaces } from './db.js';
import { getGraph, getGeometry, getPhoto, curatedPhotos } from './external.js';
import { buildOrder, optimizeOrder, totalFor, relevance } from './algorithms.js';
import metadata from '../package.json' with { type: 'json' };

const { version } = metadata;
const root = fileURLToPath(new URL('../', import.meta.url));
try {
  process.loadEnvFile(path.join(root, '.env'));
} catch {}
export function createServer(db = openDb(), {
  survey = createFeedbackStore(db),
  limits = {
    plan: 60,
    photo: 300,
    feedback: 30,
    export: 10
  },
  windowMs = 60000
} = {}) {
  const places = getPlaces(db);
  const photoTitles = new Set([...places, ...cities].map(p => p.wiki));
  const knownStyles = new Set(places.flatMap(p => p.styles));
  const types = new Set(places.map(p => p.type));
  const send = (res, code, value) => {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(value));
  };
  const fail = (m, status = 400) => Object.assign(Error(m), {
    status
  });
  const counters = new Map(),
    active = new Map();
  function take(kind, res) {
    const now = Date.now();
    let c = counters.get(kind);
    if (!c || c.until <= now) {
      c = {
        count: 0,
        until: now + windowMs
      };
      counters.set(kind, c);
    }
    const maxActive = {
      plan: 8,
      photo: 20,
      feedback: 8,
      export: 2
    }[kind];
    if (c.count >= limits[kind] || (active.get(kind) || 0) >= maxActive) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((c.until - now) / 1000))));
      throw fail('Too many requests; try again later', 429);
    }
    c.count++;
    active.set(kind, (active.get(kind) || 0) + 1);
    return () => active.set(kind, active.get(kind) - 1);
  }
  async function body(req) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw fail('JSON required', 415);
    if (req.headers['sec-fetch-site'] === 'cross-site') throw fail('Cross-site submission blocked', 403);
    if (Number(req.headers['content-length']) > 50000) throw fail('Request too large', 413);
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > 50000) throw fail('Request too large', 413);
      chunks.push(c);
    }
    try {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error();
      return value;
    } catch {
      throw fail('Invalid JSON object');
    }
  }
  function array(value, allowed) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some(x => !allowed.has(x))) throw fail('Invalid selection');
    return [...new Set(value)];
  }
  async function planRoute(input) {
    const city = cities.find(c => c.id === input.city);
    if (!city) throw fail('Unknown city');
    const budget = Number(input.budget);
    if (!Number.isInteger(budget) || budget < 30 || budget > 720) throw fail('Budget: 30–720 min');
    const pool = places.filter(p => p.city === city.id),
      ids = new Set(pool.map(p => p.id));
    const styles = array(input.styles, knownStyles),
      selectedTypes = array(input.types, types),
      required = array(input.required, ids),
      excluded = array(input.excluded, ids);
    const start = input.start && input.start !== 'center' ? pool.find(p => p.id === input.start) : city;
    if (!start) throw fail('Unknown start');
    const points = [{
      id: 'start',
      uk: start === city ? 'Центр міста' : start.uk,
      en: start === city ? 'City centre' : start.en,
      lat: start.lat,
      lon: start.lon,
      minutes: 0
    }, ...pool];
    const manual = input.order === undefined ? null : array(input.order, ids);
    const graph = await getGraph(db, points);
    const toIndex = id => points.findIndex(p => p.id === id);
    let order = manual ? manual.map(toIndex) : buildOrder(points, graph, {
      budget,
      styles,
      types: selectedTypes,
      required,
      excluded
    });
    if (input.optimize || !manual) order = optimizeOrder(order, graph);
    const result = totalFor(order, points, graph);
    const geometry = graph.mode === 'street' ? await getGeometry(db, [points[0], ...result.stops]) : null;
    return {
      ...result,
      mode: graph.mode,
      reason: graph.reason || null,
      geometry,
      start: points[0],
      budget,
      unfulfilled: required.filter(id => !result.stops.some(p => p.id === id)),
      overBudget: result.totalMinutes > budget,
      stops: result.stops.map(p => ({
        ...p,
        score: relevance(p, styles, selectedTypes),
        matchedStyles: p.styles.filter(s => styles.includes(s)),
        matchedType: selectedTypes.includes(p.type),
        required: required.includes(p.id)
      }))
    };
  }

  const server = http.createServer(async (req, res) => {
    let release;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://*.wikimedia.org https://tile.openstreetmap.org https://unpkg.com; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const u = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && u.pathname === '/health') return send(res, 200, {
        status: 'ok',
        version
      });
      if (req.method === 'GET' && u.pathname === '/api/catalog') return send(res, 200, {
        cities,
        places,
        photos: curatedPhotos,
        streetConfigured: !!process.env.ORS_API_KEY?.trim(),
        feedbackEnabled: survey.mode !== 'off'
      });
      if (req.method === 'GET' && u.pathname === '/api/photo') {
        release = take('photo', res);
        const title = u.searchParams.get('title');
        if (!photoTitles.has(title)) throw fail('Unknown title');
        let photo = null;
        try {
          photo = await getPhoto(db, title);
        } catch {}
        return send(res, 200, {
          photo
        });
      }
      if (req.method === 'POST' && u.pathname === '/api/plan') {
        release = take('plan', res);
        const input = await body(req);
        return send(res, 200, await planRoute(input));
      }
      if (req.method === 'POST' && u.pathname === '/api/feedback') {
        release = take('feedback', res);
        if (survey.mode === 'off') throw fail('Survey collection is not enabled', 503);
        const b = await body(req);
        if (b.consent !== true) throw fail('Voluntary consent required');
        if (!Array.isArray(b.answers) || b.answers.length !== 10 || b.answers.some(x => !Number.isInteger(x) || x < 1 || x > 5)) throw fail('Answer all 10 questions');
        const score = b.answers.reduce((s, a, i) => s + (i % 2 === 0 ? a - 1 : 5 - a), 0) * 2.5;
        try {
          await survey.insert({
            created: new Date().toISOString(),
            answers: b.answers,
            score
          });
        } catch {
          throw fail('Survey could not be saved; please try later', 503);
        }
        return send(res, 200, {
          score
        });
      }
      if (req.method === 'GET' && u.pathname === '/api/feedback') {
        release = take('export', res);
        if (!authorized(req.headers.authorization, survey.token)) throw fail('Private export: authorization required', 401);
        if (survey.mode === 'off') throw fail('Survey collection is not enabled', 503);
        try {
          return send(res, 200, await survey.list());
        } catch {
          throw fail('Survey export unavailable', 503);
        }
      }
      if (req.method !== 'GET') return send(res, 405, {
        error: 'Method not allowed'
      });
      const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1));
      const file = path.resolve(root, 'public', rel);
      if (!file.startsWith(path.resolve(root, 'public') + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, {
        error: 'Not found'
      });
      const mime = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.jpg': 'image/jpeg',
        '.png': 'image/png'
      };
      res.writeHead(200, {
        'Content-Type': mime[path.extname(file)] || 'application/octet-stream'
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, {
        error: e.status ? e.message : 'Unable to complete request'
      });else res.end();
      if (!e.status) console.error('Server request failed:', e.name);
    } finally {
      release?.();
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173),
    host = process.env.HOST || (process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1');
  surveyConfig();
  createServer().listen(port, host, () => console.log('VERVE: http://' + (host === '0.0.0.0' ? '127.0.0.1' : host) + ':' + port));
}
