import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine, estimateGraph, buildOrder, optimizeOrder, totalFor, relevance, matches } from '../server/algorithms.js';
const points = [{
  id: 'start',
  lat: 0,
  lon: 0,
  minutes: 0
}, {
  id: 'a',
  lat: 0,
  lon: .01,
  minutes: 20,
  styles: ['baroque'],
  type: 'museum'
}, {
  id: 'b',
  lat: 0,
  lon: .02,
  minutes: 30,
  styles: ['renaissance'],
  type: 'gallery'
}, {
  id: 'c',
  lat: 0,
  lon: .005,
  minutes: 10,
  styles: ['baroque'],
  type: 'church'
}];
const g = estimateGraph(points);
test('haversine same point', () => assert.equal(haversine(points[0], points[0]), 0));
test('haversine known scale', () => assert.ok(Math.abs(haversine(points[0], points[1]) - 1.112) < .01));
test('matrix diagonal and symmetry', () => {
  assert.equal(g.minutes[0][0], 0);
  assert.equal(g.minutes[0][1], g.minutes[1][0]);
});
test('filter style and type', () => {
  assert.equal(matches(points[1], ['baroque'], ['museum']), true);
  assert.equal(matches(points[1], ['baroque'], ['gallery']), false);
});
test('score', () => assert.ok(relevance(points[1], ['baroque'], ['museum']) > relevance(points[2], ['baroque'], ['museum'])));
test('greedy fits time', () => {
  const order = buildOrder(points, g, {
    budget: 50,
    styles: ['baroque']
  });
  assert.ok(order.length);
  assert.ok(totalFor(order, points, g).totalMinutes <= 50);
  assert.ok(order.every(i => points[i].styles.includes('baroque')));
});
test('required can override filter', () => {
  const order = buildOrder(points, g, {
    budget: 150,
    styles: ['baroque'],
    required: ['b']
  });
  assert.ok(order.includes(2));
});
test('excluded stays out', () => assert.ok(!buildOrder(points, g, {
  budget: 150,
  excluded: ['a']
}).includes(1)));
test('empty budget returns no stops', () => assert.deepEqual(buildOrder(points, g, {
  budget: 1
}), []));
test('optimization never worsens route', () => {
  const order = [2, 1, 3],
    o = optimizeOrder(order, g);
  assert.deepEqual([...o].sort(), [1, 2, 3]);
  assert.ok(totalFor(o, points, g).totalMinutes <= totalFor(order, points, g).totalMinutes);
});
test('unreachable edges not picked', () => {
  const graph = {
    ...g,
    minutes: g.minutes.map(r => r.slice())
  };
  graph.minutes[0][1] = Infinity;
  assert.ok(!buildOrder(points, graph, {
    budget: 150,
    required: ['a'],
    excluded: ['b', 'c']
  }).includes(1));
});

test('all matrix entries match the independent ordered-pair formula', () => {
  const sample = [...points, {lat: 48.856, lon: 2.35}, {...points[0]}];
  const graph = estimateGraph(sample);
  for (const [i, a] of sample.entries()) {
    for (const [j, b] of sample.entries()) {
      const expected = haversine(a, b) * 1.3;
      assert.equal(graph.km[i][j], expected);
      assert.equal(graph.minutes[i][j], Math.ceil(expected / 4.5 * 60));
    }
  }
});

test('equal distances preserve input order, including when all edges are unreachable', () => {
  const order = Object.freeze([3, 1, 2]);
  for (const weight of [2, Infinity]) {
    const minutes = points.map(() => points.map(() => weight));
    assert.deepEqual(optimizeOrder(order, {minutes}), order);
  }
});

test('empty routes require no return edge', () => {
  assert.deepEqual(optimizeOrder([], g), []);
  assert.equal(totalFor([], points, g).totalMinutes, 0);
});

test('a priority stop fits exactly at the limit unless excluded', () => {
  const budget = points[2].minutes + g.minutes[0][2];
  const options = {budget, required: ['b'], styles: ['baroque']};
  assert.deepEqual(buildOrder(points, g, options), [2]);
  assert.ok(!buildOrder(points, g, {...options, budget: budget - 1}).includes(2));
  assert.ok(!buildOrder(points, g, {...options, excluded: ['b']}).includes(2));
});

test('directed edges and open end determine whether a reversal helps', () => {
  const minutes = [[0, 1, 3, 9], [50, 0, 2, 3], [50, 28, 0, 20], [1, 5, 1, 0]];
  assert.deepEqual(optimizeOrder([1, 2, 3], {minutes}), [1, 3, 2]);
  minutes[3][2] = Infinity;
  minutes[2][3] = 2;
  assert.deepEqual(optimizeOrder([1, 2, 3], {minutes}), [1, 2, 3]);
});
