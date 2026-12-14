import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const catalog = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
export function openDb(filename) {
  if (filename === undefined) {
    const dir = process.env.VERVE_DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url));
    fs.mkdirSync(dir, {
      recursive: true
    });
    filename = path.join(dir, 'verve.sqlite');
  }
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000');
  db.exec('CREATE TABLE IF NOT EXISTS places (id TEXT PRIMARY KEY, city TEXT NOT NULL, json TEXT NOT NULL); CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, json TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, created TEXT, answers TEXT, score REAL, comment TEXT)');
  const insert = db.prepare('INSERT OR REPLACE INTO places VALUES(?,?,?)');
  db.exec('BEGIN');
  for (const p of catalog.places) insert.run(p.id, p.city, JSON.stringify(p));
  db.exec('COMMIT');
  return db;
}
export const cities = catalog.cities;
export const getPlaces = db => db.prepare('SELECT json FROM places ORDER BY id').all().map(r => JSON.parse(r.json));
export function getCache(db, key) {
  const row = db.prepare('SELECT json FROM cache WHERE key=? AND expires>?').get(key, Date.now());
  return row ? JSON.parse(row.json) : null;
}
export function setCache(db, key, value, ttl = 86400000 * 7) {
  db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?)').run(key, JSON.stringify(value), Date.now() + ttl);
}
