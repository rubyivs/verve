const $ = (q, el = document) => el.querySelector(q),
  $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[c]);
function read(key, def) {
  try {
    return JSON.parse(localStorage.getItem('verve-' + key)) ?? def;
  } catch {
    return def;
  }
}
function store(key, val) {
  try {
    localStorage.setItem('verve-' + key, JSON.stringify(val));
  } catch {}
}
let lang = read('language', 'uk');
const t = (uk, en) => lang === 'uk' ? uk : en;
const name = p => p?.[lang] || '';
const styles = {
  antiquity: ['Античність', 'Antiquity'],
  renaissance: ['Відродження', 'Renaissance'],
  baroque: ['Бароко', 'Baroque'],
  gothic: ['Готика', 'Gothic'],
  impressionism: ['Імпресіонізм', 'Impressionism'],
  modern: ['Модерне мистецтво', 'Modern art'],
  neoclassical: ['Неокласицизм', 'Neoclassicism'],
  history: ['Історія', 'History']
};
const types = {
  museum: ['Музеї', 'Museums'],
  gallery: ['Галереї', 'Galleries'],
  church: ['Сакральна архітектура', 'Sacred architecture'],
  monument: ['Пам’ятки', 'Landmarks']
};
const label = (dict, key) => dict[key]?.[lang === 'uk' ? 0 : 1] || key;
let catalog = {
    cities: [],
    places: []
  },
  page = 'home',
  filters = {
    query: '',
    country: '',
    city: '',
    style: '',
    type: ''
  },
  plan = {
    city: 'rome',
    start: 'center',
    budget: 240,
    styles: [],
    types: [],
    required: [],
    excluded: []
  },
  result = null,
  busy = false,
  favorites = read('favorites', []),
  saved = read('routes', []),
  inspire = [],
  inspTypes = [],
  menuOpen = false,
  leaflet = null,
  photoQueue = [],
  photoActive = 0,
  photos = new Map(),
  toastTimer;
const pages = {
  home: ['Головна', 'Home'],
  explore: ['Досліджувати', 'Explore'],
  planner: ['Планувальник', 'Planner'],
  inspire: ['Надихни мене', 'Inspire me'],
  themes: ['Тематичні маршрути', 'Themes'],
  saved: ['Обране', 'Saved'],
  feedback: ['Зворотний зв’язок', 'Feedback']
};
const themes = [{
  city: 'rome',
  style: 'antiquity',
  uk: 'Античний Рим',
  en: 'Ancient Rome',
  descUk: 'Від амфітеатру до серця імперії.',
  descEn: 'From the amphitheatre to the heart of the empire.',
  wiki: 'Colosseum'
}, {
  city: 'florence',
  style: 'renaissance',
  uk: 'Слідами Відродження',
  en: 'Renaissance footsteps',
  descUk: 'Мистецтво, куполи й спадщина Медічі.',
  descEn: 'Art, domes and the Medici legacy.',
  wiki: 'Florence Cathedral'
}, {
  city: 'paris',
  style: 'impressionism',
  uk: 'Світ імпресіонізму',
  en: 'The Impressionist world',
  descUk: 'Світло, колір і музейні колекції Парижа.',
  descEn: 'Light, colour and Parisian collections.',
  wiki: "Musée d'Orsay"
}, {
  city: 'vienna',
  style: 'baroque',
  uk: 'Відень епохи бароко',
  en: 'Baroque Vienna',
  descUk: 'Палаци, куполи й імперські колекції.',
  descEn: 'Palaces, domes and imperial collections.',
  wiki: 'Belvedere, Vienna'
}, {
  city: 'amsterdam',
  style: 'baroque',
  uk: 'Золотий вік Амстердама',
  en: 'Amsterdam’s Golden Age',
  descUk: 'Рембрандт, канали та історичні будинки.',
  descEn: 'Rembrandt, canals and historic houses.',
  wiki: 'Rijksmuseum'
}, {
  city: 'lviv',
  style: 'baroque',
  uk: 'Бароковий Львів',
  en: 'Baroque Lviv',
  descUk: 'Сакральна архітектура та історичні вулиці.',
  descEn: 'Sacred architecture and historic streets.',
  wiki: 'Dominican Church, Lviv'
}];
const findCity = id => catalog.cities.find(c => c.id === id),
  findPlace = id => catalog.places.find(p => p.id === id);
const cityPlaces = id => catalog.places.filter(p => p.city === id);
const themeWiki = x => catalog.places.find(p => p.wiki === x.wiki || p.en === x.wiki)?.wiki || findCity(x.city)?.wiki;
async function api(url, data) {
  const r = await fetch(url, data === undefined ? {} : {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(data)
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || 'Request failed');
  return j;
}
const arch = `<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.1" aria-hidden="true"><path d="M8 85h84M12 80h76M20 76V38h60v38M15 38h70L50 15 15 38Zm10 5v32m12-32v32m26-32v32m12-32v32M43 76V59a7 7 0 0 1 14 0v17M30 32h40M45 24h10"/><circle cx="50" cy="34" r="2.5"/></svg>`;
function media(wiki) {
  return `<div class="media" data-photo="${esc(wiki)}"><div class="fallback">${arch}</div></div>`;
}
const photoObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
  for (const {
    target,
    isIntersecting
  } of entries) {
    if (!isIntersecting) continue;
    photoObserver.unobserve(target);
    queuePhoto(target);
  }
}, {
  rootMargin: '240px'
}) : null;
const photoPending = new Set(),
  photoAttempts = new Map();
function queuePhoto(el) {
  const title = el.dataset.photo;
  if (!title) return;
  if (photos.has(title)) {
    paintPhoto(el, photos.get(title));
    return;
  }
  if (photoPending.has(title) || photoQueue.includes(title)) return;
  photoQueue.push(title);
  pumpPhotos();
}
function hydratePhotos() {
  for (const el of $$('[data-photo]')) {
    if (photos.has(el.dataset.photo)) paintPhoto(el, photos.get(el.dataset.photo));else if (photoObserver) photoObserver.observe(el);else queuePhoto(el);
  }
}
function showPhotoRetry(el) {
  if (el.querySelector('.photo-retry')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'photo-retry';
  b.textContent = t('Повторити завантаження фото', 'Retry photo');
  b.addEventListener('click', () => {
    b.remove();
    photoAttempts.delete(el.dataset.photo);
    photos.delete(el.dataset.photo);
    queuePhoto(el);
  });
  el.append(b);
}
function paintPhoto(el, p) {
  if (!p || el.querySelector('img')) return;
  el.querySelector('.photo-retry')?.remove();
  const urls = [...new Set([p.url, ...(p.alternates || [])].filter(Boolean))];
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  let i = 0;
  img.style.visibility = 'hidden';
  const credit = document.createElement('div');
  credit.className = 'photo-credit';
  credit.hidden = true;
  const a = document.createElement('a');
  a.href = p.source;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = p.author || 'Wikimedia Commons';
  a.title = p.author || 'Wikimedia Commons';
  const l = document.createElement('a');
  l.href = p.licenseUrl;
  l.target = '_blank';
  l.rel = 'noopener';
  l.textContent = p.license;
  credit.append(a, ' · ', l);
  img.onload = () => {
    img.style.visibility = '';
    credit.hidden = false;
  };
  img.onerror = () => {
    if (++i < urls.length) {
      img.src = urls[i];
      return;
    }
    img.remove();
    credit.remove();
    showPhotoRetry(el);
  };
  el.append(img, credit);
  img.src = urls[0];
}
function photoTargets(title) {
  return $$('[data-photo]').filter(e => e.dataset.photo === title);
}
async function pumpPhotos() {
  while (photoActive < 2 && photoQueue.length) {
    const title = photoQueue.shift();
    if (photos.has(title) || photoPending.has(title)) continue;
    photoPending.add(title);
    photoActive++;
    api('/api/photo?title=' + encodeURIComponent(title)).then(({
      photo
    }) => {
      if (!photo) throw Error('No photo');
      photos.set(title, photo);
      photoAttempts.delete(title);
      photoTargets(title).forEach(e => paintPhoto(e, photo));
    }).catch(() => {
      const n = (photoAttempts.get(title) || 0) + 1;
      photoAttempts.set(title, n);
      if (n === 1) setTimeout(() => {
        const el = photoTargets(title)[0];
        if (el) queuePhoto(el);
      }, 2500);else photoTargets(title).forEach(showPhotoRetry);
    }).finally(() => {
      photoPending.delete(title);
      photoActive--;
      pumpPhotos();
    });
  }
}
const btn = (txt, action, klass = '') => `<button type="button" class="btn ${klass}" data-action="${action}">${txt}</button>`;
const link = (txt, to, klass = '') => `<a class="btn ${klass}" href="#${to}">${txt}</a>`;
const option = (v, txt, current) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(txt)}</option>`;
const tag = s => `<span class="tag">${esc(label(styles, s))}</span>`;
const heading = (k, title, desc) => `<div class="pagehead"><div class="eyebrow">${k}</div><h1>${title}</h1><p>${desc}</p></div>`;
const empty = txt => `<div class="empty">${txt}</div>`;
function header() {
  document.documentElement.lang = lang;
  $('#header').innerHTML = `<div class="shell header"><a href="#home" class="logo" aria-label="VERVE">VERVE<i>.</i></a><nav class="nav ${menuOpen ? 'open' : ''}" aria-label="${t('Навігація', 'Navigation')}">${['explore', 'planner', 'inspire', 'themes', 'saved'].map(p => `<a href="#${p}" class="${page === p ? 'active' : ''}" ${page === p ? 'aria-current="page"' : ''}>${label(pages, p)}</a>`).join('')}</nav><div class="lang"><button data-lang="uk" class="${lang === 'uk' ? 'active' : ''}" aria-pressed="${lang === 'uk'}">UA</button><button data-lang="en" class="${lang === 'en' ? 'active' : ''}" aria-pressed="${lang === 'en'}">EN</button></div><button class="iconbtn menu" data-action="menu" aria-label="${t('Меню', 'Menu')}" aria-expanded="${menuOpen}">☰</button></div>`;
  $('#footer').innerHTML = `<div class="footer"><div class="shell footer-inner"><div><a class="logo" href="#home">VERVE<i>.</i></a><p class="small">${t('Мистецтво. Культура. Подорожі.', 'Art. Culture. Travel.')}</p></div><div class="small">${t('Навчальний проєкт • 6 міст Європи', 'Student project • 6 European cities')}<br>${t('Дані: локальний каталог, Wikimedia, OpenStreetMap.', 'Data: local catalogue, Wikimedia, OpenStreetMap.')}</div><div><a href="#feedback">${label(pages, 'feedback')}</a><br><a href="#explore">${label(pages, 'explore')}</a></div></div></div>`;
}
function cityCard(c) {
  return `<article class="citycard">${media(c.wiki)}<div class="content"><div><div class="eyebrow">${esc(t(c.countryUk, c.countryEn))}</div><h3>${esc(name(c))}</h3><p class="small muted">${cityPlaces(c.id).length} ${t('місць', 'places')}</p></div><button class="iconbtn" data-city="${c.id}" aria-label="${t('Дослідити', 'Explore')} ${esc(name(c))}">↗</button></div></article>`;
}
function placeCard(p) {
  return `<article class="placecard">${media(p.wiki)}<div class="content"><div class="eyebrow">${esc(name(findCity(p.city)))} · ${esc(label(types, p.type))}</div><h3>${esc(name(p))}</h3><div class="tags">${p.styles.map(tag).join('')}</div><p>${esc(t(p.descUk, p.descEn))}</p><p class="small">◷ ${p.minutes} ${t('хв огляду', 'min visit')}</p><div class="actions">${btn(t('Деталі', 'Details'), 'detail:' + p.id, 'secondary smallbtn')}${btn(t('+ Маршрут', '+ Route'), 'add:' + p.id, 'smallbtn')}<button class="iconbtn ${favorites.includes(p.id) ? 'active' : ''}" data-action="fav:${p.id}" aria-label="${t('Обране', 'Favourite')} ${esc(name(p))}" aria-pressed="${favorites.includes(p.id)}">${favorites.includes(p.id) ? '♥' : '♡'}</button></div></div></article>`;
}
function themeCard(x) {
  return `<article class="theme-card">${media(themeWiki(x))}<div class="content"><div class="eyebrow">${esc(name(findCity(x.city)))}</div><h3>${esc(name(x))}</h3><p class="muted small">${esc(t(x.descUk, x.descEn))}</p>${btn(t('Побудувати маршрут', 'Plan this route'), 'theme:' + x.city + ':' + x.style, 'secondary smallbtn')}</div></article>`;
}
function home() {
  return `<section class="hero"><svg class="hero-fallback" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width=".4" aria-hidden="true"><path d="M5 90h90M8 80h84M12 80V33h76v47M8 33h84L50 7 8 33ZM20 38v41m15-41v41m15-41v41m15-41v41m15-41v41M15 44h70M15 60h70M20 25h60"/></svg><img class="hero-photo" src="${esc(photos.get('Colosseum')?.url || 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/53/Colosseum_in_Rome%2C_Italy_-_April_2007.jpg/1280px-Colosseum_in_Rome%2C_Italy_-_April_2007.jpg')}" alt="" data-hero><div class="copy"><div class="eyebrow">THE ART OF DISCOVERY · 01</div><h1>${t('Подорожуй тим, що тебе надихає.', 'Travel through what inspires you.')}</h1><p>${t('Відкривай культурну спадщину Європи. Знаходь музеї, пам’ятки та мистецтво, а VERVE складе твій власний маршрут.', 'Discover Europe’s cultural heritage. Find museums, landmarks and art, and let VERVE create your own route.')}</p><div class="actions">${link(t('Створити маршрут', 'Create a route'), 'planner', 'light')}${link(t('Надихни мене', 'Inspire me'), 'inspire', 'ghost')}</div></div><div class="hero-note"><a href="https://commons.wikimedia.org/wiki/File:Colosseum_in_Rome,_Italy_-_April_2007.jpg" target="_blank" rel="noopener">Photo by DAVID ILIFF</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a></div></section><div class="shell home-shell"><section class="section"><div class="section-head"><div><div class="eyebrow">01 / ${t('ДЕСТИНАЦІЇ', 'DESTINATIONS')}</div><h2>${t('Міста з історією', 'Cities with a story')}</h2><p class="muted">${t('Шість міст, п’ять країн, десятки причин вирушити.', 'Six cities, five countries, dozens of reasons to explore.')}</p></div>${link(t('Усі місця ↗', 'All places ↗'), 'explore', 'secondary')}</div><div class="citygrid">${catalog.cities.map(cityCard).join('')}</div></section><section class="band"><div><div class="eyebrow">02 / CURATED FOR YOU</div><h2>${t('Знайди свій напрямок', 'Find your direction')}</h2><p>${t('Обери улюблену епоху, стиль або вид мистецтва.', 'Choose your favourite era, style or type of art.')}</p></div>${link(t('Відкрити рекомендації', 'Discover recommendations'), 'inspire', 'light')}</section><section class="section"><div class="section-head"><div><div class="eyebrow">03 / ${t('КОЛЕКЦІЇ', 'COLLECTIONS')}</div><h2>${t('Подорожі з історією', 'Journeys with a story')}</h2></div>${link(t('Усі маршрути', 'All themes'), 'themes', 'secondary')}</div><div class="themegrid">${themes.slice(0, 3).map(themeCard).join('')}</div></section></div>`;
}
function explore() {
  const countries = [...new Map(catalog.cities.map(c => [c.country, c])).values()];
  return `<div class="shell">${heading('01 / EXPLORE', t('Відкривай Європу', 'Explore Europe'), t('Музеї, галереї, архітектура та місця, які варті уваги.', 'Museums, galleries, architecture and places worth discovering.'))}<div class="panel stack"><div class="filterbar"><div class="field"><label for="search">${t('Пошук', 'Search')}</label><input type="search" id="search" data-filter="query" value="${esc(filters.query)}" placeholder="${t('Назва музею або міста', 'Museum or city name')}"></div><div class="field"><label for="country">${t('Країна', 'Country')}</label><select id="country" data-filter="country">${option('', t('Усі країни', 'All countries'), filters.country)}${countries.map(c => option(c.country, t(c.countryUk, c.countryEn), filters.country)).join('')}</select></div><div class="field"><label for="cityfilter">${t('Місто', 'City')}</label><select id="cityfilter" data-filter="city">${option('', t('Усі міста', 'All cities'), filters.city)}${catalog.cities.filter(c => !filters.country || c.country === filters.country).map(c => option(c.id, name(c), filters.city)).join('')}</select></div><div class="field"><label for="typefilter">${t('Тип місця', 'Place type')}</label><select id="typefilter" data-filter="type">${option('', t('Усі типи', 'All types'), filters.type)}${Object.keys(types).map(k => option(k, label(types, k), filters.type)).join('')}</select></div></div><div class="tags">${['', ...Object.keys(styles)].map(k => `<button class="chip ${filters.style === k ? 'active' : ''}" data-style="${k}" aria-pressed="${filters.style === k}">${k ? label(styles, k) : t('Усі стилі', 'All styles')}</button>`).join('')}${btn(t('Очистити', 'Reset'), 'reset-filters', 'secondary smallbtn')}</div></div><section class="section" id="explore-results"></section></div>`;
}
function renderExploreResults() {
  const el = $('#explore-results');
  if (!el) return;
  const q = filters.query.trim().toLowerCase();
  const arr = catalog.places.filter(p => {
    const c = findCity(p.city);
    return (!filters.country || c.country === filters.country) && (!filters.city || p.city === filters.city) && (!filters.type || p.type === filters.type) && (!filters.style || p.styles.includes(filters.style)) && (!q || [p.uk, p.en, c.uk, c.en, p.descUk, p.descEn].some(x => x.toLowerCase().includes(q)));
  });
  el.innerHTML = `<div class="section-head"><h3>${arr.length} ${t('культурних об’єктів', 'cultural places')}</h3><span class="muted small">${t('Перевіряйте години роботи перед візитом.', 'Check opening hours before visiting.')}</span></div>${arr.length ? `<div class="placegrid">${arr.map(placeCard).join('')}</div>` : empty(t('Немає збігів. Спробуй інші фільтри.', 'No matches. Try different filters.'))}`;
  hydratePhotos();
}
function chips(dict, selected, group) {
  return `<div class="tags">${Object.keys(dict).map(k => `<button type="button" data-chip="${group}:${k}" class="chip ${selected.includes(k) ? 'active' : ''}" aria-pressed="${selected.includes(k)}">${label(dict, k)}</button>`).join('')}</div>`;
}
function planner() {
  return `<div class="shell planner-shell">${heading('02 / PLAN', t('Твоя культурна подорож', 'Your cultural journey'), t('Обери місто, інтереси та час. Ми запропонуємо маршрут, а ти зможеш його змінити.', 'Choose a city, interests and time. We’ll suggest a route you can edit.'))}<div class="twocol"><form id="plan-form" class="formgrid"><section class="panel plan-group"><div class="group-title"><span>01</span><h3>${t('Місто та час', 'City & time')}</h3></div><div class="field"><label for="plancity">${t('Місто', 'City')}</label><select id="plancity" data-plan="city">${catalog.cities.map(c => option(c.id, name(c), plan.city)).join('')}</select></div><div class="field"><label for="start">${t('Початкова точка', 'Starting point')}</label><select id="start" data-plan="start">${option('center', t('Центр міста', 'City centre'), plan.start)}${cityPlaces(plan.city).map(p => option(p.id, name(p), plan.start)).join('')}</select></div><div class="field"><label for="budget">${t('Доступний час (хвилини)', 'Available time (minutes)')}</label><input id="budget" data-plan="budget" type="number" min="30" max="720" step="1" required value="${plan.budget}"><span class="small muted">${t('Наприклад, 240 хв = 4 години.', 'For example, 240 min = 4 hours.')}</span></div></section><section class="panel plan-group"><div class="group-title"><span>02</span><h3>${t('Твої інтереси', 'Your interests')}</h3></div><fieldset><legend>${t('Стилі та епохи', 'Styles & eras')}</legend>${chips(styles, plan.styles, 'styles')}</fieldset><fieldset><legend>${t('Типи місць', 'Place types')}</legend>${chips(types, plan.types, 'types')}</fieldset></section><section class="panel plan-group"><div class="group-title"><span>03</span><h3>${t('Місця для відвідування', 'Places to visit')}</h3></div><fieldset><legend>${t('Обов’язкові місця', 'Must-visit places')}</legend><p class="small muted required-hint">${t('Ці місця мають пріоритет. Якщо часу замало, частина може не потрапити до маршруту.', 'These places are prioritized. If time is limited, some may not fit.')}</p><div class="checklist">${cityPlaces(plan.city).map(p => `<label><input type="checkbox" data-required="${p.id}" ${plan.required.includes(p.id) ? 'checked' : ''}>${esc(name(p))}</label>`).join('')}</div></fieldset><button class="btn plan-submit" type="submit" ${busy ? 'disabled' : ''}>${busy ? t('Розрахунок…', 'Calculating…') : t('Побудувати маршрут →', 'Build route →')}</button><div class="small muted">${t('Лише пішки · час огляду орієнтовний.', 'Walking only · estimated visit times.')}</div></section></form><section id="route-result" class="stack" aria-live="polite">${routeHtml()}</section></div></div>`;
}
function routeHtml() {
  if (busy) return `<div class="panel loading">${t('Розраховуємо маршрут…', 'Calculating your route…')}</div>`;
  if (!result) return `<div class="panel"><div class="eyebrow">VERVE / ROUTE</div><h2 style="margin:10px 0">${t('Твій день починається тут', 'Your day starts here')}</h2><p class="muted">${t('Вибери параметри зліва і натисни кнопку побудови маршруту.', 'Choose your preferences and build a route.')}</p><div style="margin-top:24px">${empty(t('Майбутній маршрут з’явиться тут.', 'Your route will appear here.'))}</div></div>`;
  const r = result;
  const note = r.mode === 'street' ? r.geometry ? t('Пішохідні дороги: OpenRouteService.', 'Walking paths: OpenRouteService.') : t('Час за дорожньою матрицею; геометрія шляху недоступна.', 'Time from street matrix; route geometry unavailable.') : t('Приблизна оцінка за координатами, не фактична пішохідна навігація. Маршрути вулицями наразі недоступні.', 'Approximate coordinate-based estimate, not actual pedestrian navigation. Street routing is currently unavailable.');
  return `<div class="panel stack route-overview"><div class="eyebrow">${esc(name(findCity(plan.city)))} / ${t('ПЛАН ДНЯ', 'DAY PLAN')}</div><h2>${t('Твій маршрут', 'Your route')}</h2><div class="summary"><div class="metric"><strong>${r.totalMinutes}</strong><span>${t('хв загалом', 'min total')}</span></div><div class="metric"><strong>${r.km.toFixed(1)}</strong><span>${t('км пішки', 'km walking')}</span></div><div class="metric"><strong>${r.stops.length}</strong><span>${t('місць', 'places')}</span></div></div><div class="small muted">${t('Переходи', 'Walking')}: ${r.walkMinutes} ${t('хв', 'min')} · ${t('Огляд', 'Visits')}: ${r.viewMinutes} ${t('хв', 'min')}</div><div class="notice">${note} ${t('Години роботи, квитки та доступність не враховано.', 'Opening hours, tickets and accessibility are not accounted for.')}</div>${r.overBudget ? `<div class="notice">${t('Маршрут перевищує бюджет на', 'Route exceeds budget by')} ${r.totalMinutes - r.budget} ${t('хв. Видали місце або збільш час.', 'min. Remove a stop or increase time.')}</div>` : ''}${r.unfulfilled.length ? `<div class="notice">${t('Не вдалося включити обов’язкові місця:', 'Must-visit places not included:')} ${r.unfulfilled.map(id => esc(name(findPlace(id)))).join(', ')}</div>` : ''}<div><div id="map" class="map" aria-label="${t('Карта маршруту', 'Route map')}"></div><p id="map-note" class="map-note"></p></div><div class="actions">${btn(t('Оптимізувати порядок', 'Optimize order'), 'optimize', 'secondary smallbtn')}${btn(t('Зберегти маршрут', 'Save route'), 'save-route', 'smallbtn')}<a class="small" href="https://www.openstreetmap.org/?mlat=${r.start.lat}&mlon=${r.start.lon}#map=15/${r.start.lat}/${r.start.lon}" target="_blank" rel="noopener">OpenStreetMap ↗</a></div></div><div class="panel stack route-stops"><h3>${t('Зупинки маршруту', 'Route stops')}</h3><div class="small muted">${t('Старт', 'Start')}: ${esc(name(r.start))}</div><div class="route-list">${r.stops.length ? r.stops.map((p, i) => `<article class="stop"><span class="num">${i + 1}</span><div><h3>${esc(name(p))}</h3><div class="small muted">${t('Пішки', 'Walk')} ${p.walkMinutes} ${t('хв', 'min')} · ${t('Огляд', 'Visit')} ${p.minutes} ${t('хв', 'min')}</div><div class="tags">${p.styles.map(tag).join('')}</div><p class="small muted">${p.required ? t('Обов’язкове місце.', 'Must-visit stop.') : p.matchedStyles.length ? t('Збіг з інтересами: ', 'Matches your interests: ') + p.matchedStyles.map(s => label(styles, s)).join(', ') : p.matchedType ? t('Відповідає вибраному типу.', 'Matches selected place type.') : t('Додано за доступним часом або вручну.', 'Added by available time or manually.')}</p></div><div class="actions"><button class="iconbtn" data-action="up:${i}" ${i === 0 ? 'disabled' : ''} aria-label="${t('Вище', 'Move up')}">↑</button><button class="iconbtn" data-action="down:${i}" ${i === r.stops.length - 1 ? 'disabled' : ''} aria-label="${t('Нижче', 'Move down')}">↓</button><button class="iconbtn" data-action="remove:${p.id}" aria-label="${t('Видалити', 'Remove')}">×</button></div></article>`).join('') : empty(t('За заданими параметрами місця не знайдено. Збільш час або зміни інтереси.', 'No stops fit. Increase the time or change interests.'))}</div><div class="actions"><select id="add-stop" aria-label="${t('Додати місце', 'Add stop')}">${cityPlaces(plan.city).filter(p => !r.stops.some(s => s.id === p.id)).map(p => option(p.id, name(p), '')).join('')}</select>${btn(t('+ Додати місце', '+ Add stop'), 'append-stop', 'secondary smallbtn')}</div></div>`;
}
// Leaflet needs its own stylesheet. If it fails, show a clearly labelled coordinate diagram.
function clearMap() {
  leaflet?.remove();
  leaflet = null;
}

function mapRender() {
  const el = $('#map');
  if (!el || !result) return;
  clearMap();
  const points = [result.start, ...result.stops],
    coords = points.map(p => [p.lat, p.lon]);
  const note = $('#map-note');
  const path = Array.isArray(result.geometry) && result.geometry.length > 1 ? result.geometry : coords;
  const isStreet = path !== coords;
  const baseNote = isStreet ? t('Маршрут вулицями · OpenRouteService', 'Street route · OpenRouteService') : t('Пунктир — приблизний маршрут між точками, не шлях вулицями.', 'Dashed line — approximate connection, not a street route.');
  if (window.L && $('#leaflet-css')?.sheet) {
    try {
      const map = leaflet = L.map(el, {
        scrollWheelZoom: false,
        zoomControl: true
      });
      const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      });
      note.textContent = baseNote;
      tiles.on('tileerror', () => {
        note.textContent = baseNote + ' ' + t('Деякі фрагменти карти недоступні.', 'Some map tiles are unavailable.');
      });
      tiles.addTo(map);
      if (points.length > 1) {
        L.polyline(path, {
          color: '#fff6e9',
          weight: 9,
          opacity: .95,
          lineCap: 'round',
          dashArray: isStreet ? null : '10 8',
          interactive: false
        }).addTo(map);
        L.polyline(path, {
          color: '#702e43',
          weight: 5,
          opacity: 1,
          lineCap: 'round',
          dashArray: isStreet ? null : '10 8',
          interactive: false
        }).addTo(map);
      }
      points.forEach((p, i) => L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: 'verve-marker',
          html: `<span class="num ${i ? '' : 'start-marker'}">${i || 'S'}</span>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          popupAnchor: [0, -17]
        })
      }).addTo(map).bindPopup(esc((i ? i + '. ' : t('Старт: ', 'Start: ')) + name(p))));
      if (points.length > 1) map.fitBounds([...coords, ...path], {
        padding: [42, 42],
        maxZoom: 16
      });else map.setView(coords[0], 14);
      requestAnimationFrame(() => {
        if (leaflet === map) map.invalidateSize({
          pan: false
        });
      });
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(() => {
          if (leaflet === map) map.invalidateSize({
            pan: false
          });
        });
        ro.observe(el);
        map.once('unload', () => ro.disconnect());
      }
      return;
    } catch (err) {
      console.warn('Map unavailable', err);
      clearMap();
      el.innerHTML = '';
    }
  }
  const minLat = Math.min(...points.map(p => p.lat)),
    maxLat = Math.max(...points.map(p => p.lat)),
    minLon = Math.min(...points.map(p => p.lon)),
    maxLon = Math.max(...points.map(p => p.lon));
  const midLat = (minLat + maxLat) / 2,
    midLon = (minLon + maxLon) / 2,
    cos = Math.cos(midLat * Math.PI / 180);
  const scale = Math.min(480 / Math.max(.0005, (maxLon - minLon) * cos), 220 / Math.max(.0005, maxLat - minLat));
  const x = p => 300 + (p.lon - midLon) * cos * scale,
    y = p => 165 - (p.lat - midLat) * scale;
  el.innerHTML = `<svg viewBox="0 0 600 330" role="img" aria-label="${t('Схема за координатами', 'Coordinate overview')}"><defs><pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#c7b6a4" stroke-width="1"/></pattern></defs><rect width="600" height="330" fill="#e8dece"/><rect width="600" height="330" fill="url(#grid)"/><polyline points="${points.map(p => `${x(p)},${y(p)}`).join(' ')}" fill="none" stroke="#702e43" stroke-width="4" stroke-dasharray="8 6"/>${points.map((p, i) => `<circle cx="${x(p)}" cy="${y(p)}" r="15" fill="#702e43" stroke="#fff" stroke-width="2"/><text x="${x(p)}" y="${y(p) + 4}" text-anchor="middle" fill="white" font-size="12">${i || 'S'}</text>`).join('')}<text x="20" y="25" fill="#4b3438" font-size="12">${t('СХЕМА · НЕ ВУЛИЧНА КАРТА', 'SCHEMATIC · NOT STREET MAP')}</text></svg>`;
  note.textContent = t('Карта недоступна. Показано схему координат, а не вулиці.', 'Map unavailable. Coordinate diagram, not a street map.');
}
function inspirePage() {
  const ranked = catalog.cities.map(c => ({
    c,
    match: cityPlaces(c.id).filter(p => (!inspire.length || inspire.some(s => p.styles.includes(s))) && (!inspTypes.length || inspTypes.includes(p.type))).length
  })).sort((a, b) => b.match - a.match);
  return `<div class="shell">${heading('03 / INSPIRE', t('Що тебе надихає?', 'What inspires you?'), t('Обери інтереси, а VERVE знайде міста з відповідними культурними місцями.', 'Choose your interests and VERVE will find cities with matching cultural places.'))}<div class="panel stack"><h3>${t('Стилі та епохи', 'Styles & eras')}</h3>${chips(styles, inspire, 'inspire')}<h3>${t('Типи місць', 'Place types')}</h3>${chips(types, inspTypes, 'inspTypes')}</div><section class="section"><div class="section-head"><h2>${t('Твої напрямки', 'Your destinations')}</h2><span class="small muted">${t('За кількістю збігів у нашому каталозі', 'Ranked by matches in our catalogue')}</span></div><div class="citygrid">${ranked.filter(o => o.match > 0).map(({
    c,
    match
  }) => `<article class="citycard">${media(c.wiki)}<div class="content"><div><div class="eyebrow">${esc(t(c.countryUk, c.countryEn))}</div><h3>${esc(name(c))}</h3><p class="small muted">${match} ${t('збігів', 'matches')}</p></div>${btn(t('Маршрут', 'Route'), 'inspire-city:' + c.id, 'smallbtn')}</div></article>`).join('') || empty(t('Немає збігів. Зміни інтереси.', 'No matches. Change interests.'))}</div></section></div>`;
}
function themesPage() {
  return `<div class="shell">${heading('04 / THEMES', t('Подорожі з історією', 'Journeys with a story'), t('Готові ідеї для культурного дня. Кожен маршрут можна змінити.', 'Curated ideas for a cultural day. Edit every route to suit you.'))}<div class="themegrid">${themes.map(themeCard).join('')}</div></div>`;
}
function savedPage() {
  const ps = favorites.map(findPlace).filter(Boolean);
  return `<div class="shell">${heading('05 / SAVED', t('Твоє обране', 'Your saved places'), t('Місця та маршрути зберігаються в цьому браузері без реєстрації.', 'Places and routes are saved in this browser without registration.'))}<h2>${t('Збережені маршрути', 'Saved routes')}</h2><div class="stack" style="margin:20px 0 36px">${saved.length ? saved.map((s, i) => `<div class="panel"><div class="section-head" style="margin:0"><div><h3>${esc(name(findCity(s.plan.city)))}</h3><p class="small muted">${s.order.length} ${t('місць', 'places')} · ${s.total} ${t('хв', 'min')} · ${esc(s.date.slice(0, 10))}</p></div><div class="actions">${btn(t('Відкрити', 'Open'), 'load:' + i, 'smallbtn')}${btn(t('Видалити', 'Delete'), 'delete-saved:' + i, 'secondary smallbtn')}</div></div></div>`).join('') : empty(t('Збережених маршрутів ще немає.', 'No saved routes yet.'))}</div><h2 style="margin-bottom:20px">${t('Улюблені місця', 'Favourite places')}</h2>${ps.length ? `<div class="placegrid">${ps.map(placeCard).join('')}</div>` : empty(t('Додай улюблені музеї з каталогу.', 'Add favourite museums from the catalogue.'))}</div>`;
}
const sus = [['Я хотів/хотіла б часто користуватися цією системою.', 'I think that I would like to use this system frequently.'], ['Система здалася мені надмірно складною.', 'I found the system unnecessarily complex.'], ['Системою було легко користуватися.', 'I thought the system was easy to use.'], ['Мені знадобилася б допомога технічного фахівця.', 'I think that I would need the support of a technical person to be able to use this system.'], ['Функції системи добре інтегровані.', 'I found the various functions in this system were well integrated.'], ['У системі забагато непослідовностей.', 'I thought there was too much inconsistency in this system.'], ['Більшість людей швидко навчилися б користуватися системою.', 'I would imagine that most people would learn to use this system very quickly.'], ['Користуватися системою було незручно.', 'I found the system very cumbersome to use.'], ['Я почувався/почувалася впевнено під час користування.', 'I felt very confident using the system.'], ['Перш ніж користуватися системою, потрібно було багато чого навчитися.', 'I needed to learn a lot of things before I could get going with this system.']];
function feedback() {
  return `<div class="shell">${heading('06 / FEEDBACK', t('Оціни зручність VERVE', 'Rate VERVE usability'), t('Анкета SUS після використання сайту. Не вводь імена чи персональні дані.', 'SUS questionnaire after using the site. Do not enter names or personal information.'))}${!catalog.feedbackEnabled ? `<div class="panel stack"><p class="notice">${t('Збір анкет поки не активовано. Відповіді не зберігаються.', 'Survey collection is not enabled. Responses are not stored.')}</p></div>` : ''}<form id="sus-form" class="panel stack" style="max-width:800px"><p class="notice">${t('1 — зовсім не погоджуюсь, 5 — повністю погоджуюсь. Відповідай на всі 10 тверджень.', '1 — strongly disagree, 5 — strongly agree. Answer all 10 statements.')}</p>${sus.map((s, i) => `<fieldset class="susrow"><legend>${i + 1}. ${s[lang === 'uk' ? 0 : 1]}</legend><div class="susopts">${[1, 2, 3, 4, 5].map(n => `<label><input required type="radio" name="q${i}" value="${n}">${n}</label>`).join('')}</div></fieldset>`).join('')}<label class="small"><input type="checkbox" name="consent" required> ${t('Добровільно погоджуюсь на збереження 10 відповідей, часу надсилання та бала SUS для навчального дослідження. Відповіді не публікуються окремо.', 'I voluntarily agree to storing the 10 answers, submission time and SUS score for this student study. Individual responses will not be published.')}</label><p class="small muted">${t('Участь необов’язкова. Не збираємо імена, контакти чи коментарі. Після надсилання не можна надійно знайти саме твою анкету для видалення.', 'Participation is optional. We do not collect names, contact details or comments. After submission we cannot reliably identify your individual response for deletion.')}</p><div class="actions"><button class="btn" type="submit" ${catalog.feedbackEnabled ? '' : 'disabled'}>${t('Надіслати анкету', 'Submit feedback')}</button></div><p id="sus-result" aria-live="polite"></p></form></div>`;
}
function render() {
  photoObserver?.disconnect();
  clearMap();
  header();
  $('#main').innerHTML = ({
    home,
    explore,
    planner,
    inspire: inspirePage,
    themes: themesPage,
    saved: savedPage,
    feedback
  }[page] || home)();
  if (page === 'explore') renderExploreResults();
  if (page === 'planner') {
    mapRender();
    setFormBusy();
  }
  const h = $('[data-hero]');
  if (h) {
    h.addEventListener('error', () => {
      h.remove();
      $('.hero-note')?.remove();
    });
    if (h.complete && !h.naturalWidth) {
      h.remove();
      $('.hero-note')?.remove();
    }
  }
  hydratePhotos();
}
function toast(msg) {
  const el = $('#toast');
  el.className = 'toast';
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = '';
    el.textContent = '';
  }, 3000);
}
function go(p) {
  if (location.hash === '#' + p) {
    page = p;
    menuOpen = false;
    render();
    window.scrollTo(0, 0);
  } else location.hash = p;
}
function setCity(id) {
  planRequest++;
  busy = false;
  plan = {
    city: id,
    start: 'center',
    budget: plan.budget,
    styles: [],
    types: [],
    required: [],
    excluded: []
  };
  result = null;
}
function setFormBusy() {
  for (const el of $$('#plan-form input,#plan-form select,#plan-form button')) el.disabled = busy;
}
function routeUpdate() {
  if (page !== 'planner') return;
  const el = $('#route-result');
  if (el) {
    clearMap();
    el.innerHTML = routeHtml();
    mapRender();
  }
  const submit = $('#plan-form button[type=submit]');
  setFormBusy();
  if (submit) {
    submit.textContent = busy ? t('Розрахунок…', 'Calculating…') : t('Побудувати маршрут →', 'Build route →');
  }
}
let planRequest = 0;
async function calculate(extra = {}) {
  if (busy) return;
  const id = ++planRequest;
  const input = {
    ...plan,
    ...extra
  };
  busy = true;
  routeUpdate();
  try {
    const r = await api('/api/plan', input);
    if (id === planRequest && input.city === plan.city) result = r;
  } catch (e) {
    toast(t('Не вдалося розрахувати маршрут. ', 'Could not calculate route. ') + e.message);
  } finally {
    if (id === planRequest) {
      busy = false;
      routeUpdate();
    }
  }
}
function detail(p) {
  if (!p) return;
  const d = $('#detail');
  d.innerHTML = `<button class="iconbtn close" data-action="close" aria-label="${t('Закрити', 'Close')}">×</button>${media(p.wiki)}<div class="content"><div class="eyebrow">${esc(name(findCity(p.city)))} · ${esc(label(types, p.type))}</div><h2>${esc(name(p))}</h2><div class="tags">${p.styles.map(tag).join('')}</div><p>${esc(t(p.descUk, p.descEn))}</p><p class="muted">${t('Орієнтовний час огляду', 'Estimated visit time')}: ${p.minutes} ${t('хв', 'min')}</p><p class="small muted">${t('Координати приблизні. Перевіряй години роботи, квитки та доступність.', 'Coordinates are approximate. Check opening hours, tickets and accessibility.')}</p><div class="actions"><a href="${esc(p.source)}" target="_blank" rel="noopener">${t('Джерело інформації', 'Information source')} ↗</a><a href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}" target="_blank" rel="noopener">${t('На карті', 'On map')} ↗</a></div><div class="actions">${btn(t('+ Маршрут', '+ Route'), 'add:' + p.id)}${btn(favorites.includes(p.id) ? t('Видалити з обраного', 'Remove favourite') : t('Зберегти в обране', 'Save favourite'), 'fav:' + p.id, 'secondary')}</div></div>`;
  if (!d.open) d.showModal();
  hydratePhotos();
}
function orderIds() {
  return result?.stops.map(p => p.id) || [];
}
function toggle(arr, v) {
  return arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v];
}
document.addEventListener('click', e => {
  const b = e.target.closest('button,[data-city]');
  if (!b) return;
  if (b.dataset.lang) {
    lang = b.dataset.lang;
    store('language', lang);
    const d = $('#detail');
    if (d.open) d.close();
    render();
    return;
  }
  if (b.dataset.city) {
    filters = {
      query: '',
      country: '',
      city: b.dataset.city,
      style: '',
      type: ''
    };
    go('explore');
    return;
  }
  if (b.dataset.style !== undefined) {
    filters.style = b.dataset.style;
    render();
    return;
  }
  if (b.dataset.chip) {
    const [g, v] = b.dataset.chip.split(':');
    if (g === 'inspire') inspire = toggle(inspire, v);else if (g === 'inspTypes') inspTypes = toggle(inspTypes, v);else {
      plan[g] = toggle(plan[g], v);
      result = null;
    }
    render();
    return;
  }
  const [a, v, w] = (b.dataset.action || '').split(':');
  if (!a) return;
  if (a === 'menu') {
    menuOpen = !menuOpen;
    header();
  }
  if (a === 'reset-filters') {
    filters = {
      query: '',
      country: '',
      city: '',
      style: '',
      type: ''
    };
    render();
  }
  if (a === 'detail') detail(findPlace(v));
  if (a === 'close') $('#detail').close();
  if (a === 'fav') {
    favorites = toggle(favorites, v);
    store('favorites', favorites);
    const opened = $('#detail').open;
    render();
    if (opened) detail(findPlace(v));
    toast(favorites.includes(v) ? t('Збережено', 'Saved') : t('Видалено', 'Removed'));
  }
  if (a === 'add') {
    const p = findPlace(v);
    if (!p) return;
    if ($('#detail').open) $('#detail').close();
    if (plan.city !== p.city) setCity(p.city);
    plan.required = [...new Set([...plan.required, p.id])];
    plan.excluded = plan.excluded.filter(x => x !== p.id);
    result = null;
    go('planner');
    toast(t('Додано до обов’язкових місць', 'Added to must-visit places'));
  }
  if (a === 'theme' || a === 'inspire-city') {
    setCity(v);
    plan.styles = a === 'theme' ? [w] : inspire.slice();
    plan.types = a === 'theme' ? [] : inspTypes.slice();
    go('planner');
    calculate();
  }
  if (a === 'append-stop' && !busy) {
    const id = $('#add-stop')?.value;
    if (id) {
      plan.excluded = plan.excluded.filter(x => x !== id);
      calculate({
        order: [...orderIds(), id]
      });
    }
  }
  if (a === 'remove' && !busy) {
    plan.required = plan.required.filter(x => x !== v);
    plan.excluded = [...new Set([...plan.excluded, v])];
    const order = orderIds().filter(x => x !== v);
    render();
    calculate({
      order
    });
  }
  if ((a === 'up' || a === 'down') && !busy) {
    const order = orderIds(),
      i = Number(v),
      j = i + (a === 'up' ? -1 : 1);
    if (j >= 0 && j < order.length) {
      [order[i], order[j]] = [order[j], order[i]];
      calculate({
        order
      });
    }
  }
  if (a === 'optimize' && !busy) calculate({
    order: orderIds(),
    optimize: true
  });
  if (a === 'save-route' && result) {
    if (!result.stops.length) {
      toast(t('Додай хоча б одне місце', 'Add at least one place'));
      return;
    }
    saved.unshift({
      plan: JSON.parse(JSON.stringify(plan)),
      order: orderIds(),
      total: result.totalMinutes,
      date: new Date().toISOString()
    });
    store('routes', saved);
    toast(t('Маршрут збережено', 'Route saved'));
  }
  if (a === 'load') {
    const s = saved[Number(v)];
    if (s) {
      plan = JSON.parse(JSON.stringify(s.plan));
      result = null;
      go('planner');
      calculate({
        order: s.order
      });
    }
  }
  if (a === 'delete-saved') {
    saved.splice(Number(v), 1);
    store('routes', saved);
    render();
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.filter === 'query') {
    filters.query = el.value;
    renderExploreResults();
  }
  if (el.dataset.plan === 'budget') {
    plan.budget = Number(el.value);
    result = null;
    routeUpdate();
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.filter && el.dataset.filter !== 'query') {
    filters[el.dataset.filter] = el.value;
    if (el.dataset.filter === 'country') filters.city = '';
    render();
  }
  if (el.dataset.plan === 'city') {
    setCity(el.value);
    render();
  }
  if (el.dataset.plan === 'start') {
    plan.start = el.value;
    result = null;
    routeUpdate();
  }
  if (el.dataset.required) {
    plan.required = toggle(plan.required, el.dataset.required);
    if (el.checked) plan.excluded = plan.excluded.filter(x => x !== el.dataset.required);
    result = null;
    routeUpdate();
  }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'plan-form') {
    e.preventDefault();
    calculate();
  }
  if (e.target.id === 'sus-form') {
    e.preventDefault();
    if (!catalog.feedbackEnabled) return;
    const f = new FormData(e.target);
    const b = $('button[type=submit]', e.target);
    b.disabled = true;
    try {
      const r = await api('/api/feedback', {
        answers: sus.map((_, i) => Number(f.get('q' + i))),
        consent: f.get('consent') === 'on'
      });
      $('#sus-result').textContent = t('Дякуємо! Бал SUS: ', 'Thank you! SUS score: ') + r.score + '/100';
      e.target.reset();
    } catch (err) {
      toast(err.message);
    } finally {
      b.disabled = false;
    }
  }
});
window.addEventListener('hashchange', () => {
  page = location.hash.slice(1) in pages ? location.hash.slice(1) : 'home';
  menuOpen = false;
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('load', () => {
  if (page === 'planner' && result && window.L) mapRender();
});
try {
  catalog = await api('/api/catalog');
  photos = new Map(Object.entries(catalog.photos || {}));
  page = location.hash.slice(1) in pages ? location.hash.slice(1) : 'home';
  render();
} catch (e) {
  $('#main').innerHTML = `<div class="shell loading">${t('Не вдалося завантажити каталог. Перезапусти сервер.', 'Catalogue could not load. Restart the server.')}</div>`;
  console.error(e);
}
