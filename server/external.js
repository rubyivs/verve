import fs from 'node:fs';
import { getCache, setCache } from './db.js';
import { estimateGraph } from './algorithms.js';
const apiKey = () => process.env.ORS_API_KEY?.trim();
async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(8500),
    headers: {
      'User-Agent': 'VERVE student cultural project/1.0 (local demo)',
      'Accept': 'application/json',
      ...options.headers
    }
  });
  if (!res.ok) throw Error('HTTP ' + res.status);
  return res.json();
}
let orsDay = 0,
  orsCalls = 0;
async function ors(path, body) {
  const day = Math.floor(Date.now() / 86400000);
  if (day !== orsDay) {
    orsDay = day;
    orsCalls = 0;
  }
  if (orsCalls >= 400) throw Error('Daily local ORS request cap');
  orsCalls++;
  return request('https://api.openrouteservice.org/v2/' + path, {
    method: 'POST',
    headers: {
      Authorization: apiKey(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
}
function validMatrix(data, n) {
  return [data?.durations, data?.distances].every(m => Array.isArray(m) && m.length === n && m.every(row => Array.isArray(row) && row.length === n && row.every(v => v === null || Number.isFinite(v) && v >= 0)));
}
export async function getGraph(db, points) {
  if (!apiKey()) return {
    ...estimateGraph(points),
    reason: 'no-key'
  };
  const locations = points.map(p => [p.lon, p.lat]);
  const key = 'matrix:' + JSON.stringify(locations);
  try {
    let data = getCache(db, key);
    if (!data) {
      data = await ors('matrix/foot-walking', {
        locations,
        metrics: ['duration', 'distance']
      });
      if (!validMatrix(data, points.length)) throw Error('Invalid matrix');
      setCache(db, key, data);
    }
    if (!validMatrix(data, points.length)) throw Error('Invalid matrix');
    return {
      mode: 'street',
      minutes: data.durations.map(row => row.map(v => v === null ? Infinity : Math.ceil(v / 60))),
      km: data.distances.map(row => row.map(v => v === null ? Infinity : v / 1000))
    };
  } catch {
    return {
      ...estimateGraph(points),
      reason: 'api-unavailable'
    };
  }
}
export async function getGeometry(db, points) {
  if (points.length < 2) return null;
  const coordinates = points.map(p => [p.lon, p.lat]);
  const key = 'directions:' + JSON.stringify(coordinates);
  try {
    let data = getCache(db, key);
    if (!data) {
      data = await ors('directions/foot-walking/geojson', {
        coordinates
      });
      if (!data.features?.[0]?.geometry?.coordinates) throw Error('Invalid geometry');
      setCache(db, key, data);
    }
    return data.features[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]);
  } catch {
    return null;
  }
}
function strip(s = '') {
  return s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
}
// Перевірені обкладинки не залежать від доступності API метаданих.
export const curatedPhotos = JSON.parse(fs.readFileSync(new URL('../data/photos.json', import.meta.url), 'utf8'));
export async function getPhoto(db, title) {
  if (Object.hasOwn(curatedPhotos, title)) return curatedPhotos[title];
  const key = 'photo-v2:' + title;
  const cached = getCache(db, key);
  if (cached) return cached;
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    redirects: '1',
    prop: 'pageimages',
    piprop: 'name',
    pilicense: 'free',
    titles: title
  });
  const data = await request('https://en.wikipedia.org/w/api.php?' + q);
  const page = Object.values(data.query?.pages || {})[0];
  if (!page?.pageimage) return null;
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime',
    iiurlwidth: '960',
    titles: 'File:' + page.pageimage
  });
  const commons = await request('https://commons.wikimedia.org/w/api.php?' + params);
  const info = Object.values(commons.query?.pages || {})[0]?.imageinfo?.[0];
  if (!info) return null;
  const m = info.extmetadata || {};
  const license = strip(m.LicenseShortName?.value || '');
  if (!/^(CC BY(?:-SA)?(?: [1234]\.[05])?|CC0(?: 1\.0)?|Public domain|PDM)$/i.test(license)) return null;
  if (info.mime && !/^image\//.test(info.mime)) return null;
  const url = info.thumburl || info.url;
  const alternates = [info.thumburl?.replace('://upload.wikimedia.org/', '://thumb.wikimedia.org/'), info.thumburl?.replace('://thumb.wikimedia.org/', '://upload.wikimedia.org/'), info.url].filter(x => x && x !== url);
  const photo = {
    url,
    alternates: [...new Set(alternates)],
    source: info.descriptionurl,
    author: strip(m.Artist?.value || ''),
    license,
    licenseUrl: m.LicenseUrl?.value || (/cc0/i.test(license) ? 'https://creativecommons.org/publicdomain/zero/1.0/' : /public domain|pdm/i.test(license) ? 'https://creativecommons.org/publicdomain/mark/1.0/' : 'https://creativecommons.org/licenses/' + (license.includes('SA') ? 'by-sa' : 'by') + '/' + (license.match(/\d\.\d/)?.[0] || '4.0') + '/')
  };
  if (!photo.author && !/public domain|cc0|pdm/i.test(license)) return null;
  setCache(db, key, photo, 30 * 86400000);
  return photo;
}
