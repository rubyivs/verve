// Відстань між координатами на сфері, у кілометрах.
export function haversine(a, b) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat),
    dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Симетрія справедлива лише для оцінки за координатами. Матриці ORS напрямлені.
export function estimateGraph(points) {
  const matrix = () => points.map(() => Array(points.length).fill(0));
  const minutes = matrix();
  const km = matrix();
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const distance = haversine(points[i], points[j]) * 1.3;
      km[i][j] = km[j][i] = distance;
      minutes[i][j] = minutes[j][i] = Math.ceil(distance / 4.5 * 60);
    }
  }
  return { mode: 'estimate', minutes, km };
}

export function relevance(p, styles = [], types = []) {
  return styles.filter(s => p.styles.includes(s)).length * 3 + (types.includes(p.type) ? 2 : 0) + 1;
}
export function matches(p, styles, types) {
  return (!styles.length || styles.some(s => p.styles.includes(s))) && (!types.length || types.includes(p.type));
}
export function totalFor(order, points, graph) {
  let prev = 0,
    walk = 0,
    view = 0,
    km = 0;
  const stops = [];
  for (const i of order) {
    const m = graph.minutes[prev][i],
      d = graph.km[prev][i];
    if (!Number.isFinite(m) || !Number.isFinite(d)) throw Error('Unreachable location');
    walk += m;
    km += d;
    view += points[i].minutes;
    stops.push({
      ...points[i],
      walkMinutes: m,
      walkKm: Math.round(d * 100) / 100,
      elapsed: walk + view
    });
    prev = i;
  }
  return {
    stops,
    walkMinutes: walk,
    viewMinutes: view,
    totalMinutes: walk + view,
    km: Math.round(km * 100) / 100
  };
}
// Спочатку пріоритетні місця, далі відношення балів до додаткового часу.
// Оцінка жадібна: глобальний оптимум не гарантується.
export function buildOrder(points, graph, {
  budget,
  styles = [],
  types = [],
  required = [],
  excluded = []
}) {
  let current = 0,
    used = 0;
  const order = [],
    remaining = new Set(points.slice(1).map((_, i) => i + 1));
  const mandatory = new Set(required);
  const skipped = new Set(excluded);
  for (const priority of [true, false]) {
    while (true) {
      let best = null;
      for (const i of remaining) {
        const p = points[i];
        if (skipped.has(p.id) || mandatory.has(p.id) !== priority || !priority && !matches(p, styles, types)) continue;
        const cost = graph.minutes[current][i] + p.minutes;
        if (!Number.isFinite(cost) || used + cost > budget) continue;
        const score = priority ? 1 / Math.max(1, cost) : relevance(p, styles, types) / Math.max(1, cost);
        if (!best || score > best.score) best = {
          i,
          cost,
          score
        };
      }
      if (!best) break;
      order.push(best.i);
      remaining.delete(best.i);
      used += best.cost;
      current = best.i;
    }
  }
  return order;
}

// Строге порівняння зберігає першу вершину за рівних ваг, навіть за Infinity.
function nearestOrder(order, minutes) {
  const remaining = new Set(order);
  const path = [];
  let current = 0;
  while (remaining.size) {
    let nearest;
    for (const next of remaining) {
      if (nearest === undefined || minutes[current][next] < minutes[current][nearest]) {
        nearest = next;
      }
    }
    path.push(nearest);
    remaining.delete(nearest);
    current = nearest;
  }
  return path;
}

function walkCost(order, minutes) {
  let previous = 0;
  let total = 0;
  for (const next of order) {
    total += minutes[previous][next];
    previous = next;
  }
  return total;
}

export function optimizeOrder(order, { minutes }) {
  let path = nearestOrder(order, minutes);
  let cost = walkCost(path, minutes);
  let improved;
  do {
    improved = false;
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        // Відкритий маршрут. Перевіряємо й внутрішні дуги розвернутого відрізка.
        const candidate = [
          ...path.slice(0, i),
          ...path.slice(i, j + 1).reverse(),
          ...path.slice(j + 1)
        ];
        const nextCost = walkCost(candidate, minutes);
        if (nextCost + 1e-8 < cost) {
          path = candidate;
          cost = nextCost;
          improved = true;
        }
      }
    }
  } while (improved);
  return cost <= walkCost(order, minutes) ? path : order.slice();
}
