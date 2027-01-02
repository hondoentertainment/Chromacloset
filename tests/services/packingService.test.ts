import test from 'node:test';
import assert from 'node:assert/strict';
import { capsuleSize, isSmart, planTrip, type Trip } from '../../services/packingService.js';
import { buildSampleCloset } from '../../services/sampleCloset.js';
import { Category } from '../../types.js';

const closet = buildSampleCloset(1);
const trip = (part: Partial<Trip> = {}): Trip => ({
  name: '', days: 4, weather: 'mild', hasEvening: false, leftOut: [], packed: [], ...part,
});
const plan = (part: Partial<Trip> = {}) => {
  const result = planTrip(closet, trip(part));
  assert.ok(result);
  return result;
};
const core = (ids: string[]) => ids.slice(0, 2).join('+');
const names = (part: Partial<Trip>) => plan(part).items.map((item) => item.subcategory);

test('a capsule always has enough pairs for every day', () => {
  for (let days = 1; days <= 21; days += 1) {
    const { tops, bottoms } = capsuleSize(days);
    assert.ok(tops * bottoms >= days, `${days} days`);
    assert.ok(tops <= Math.max(days, 1));
  }
});

test('four days need few pieces and never repeat a look', () => {
  const { items, looks } = plan();
  assert.equal(looks.length, 4);
  assert.equal(new Set(looks.map((look) => core(look.itemIds))).size, 4);
  assert.equal(items.filter((item) => item.category === Category.TOP).length, 2);
  assert.equal(items.filter((item) => item.category === Category.BOTTOM).length, 2);
});

test('every piece worn is on the list, and no top is worn two days running', () => {
  for (const days of [1, 2, 5, 7, 10]) {
    const { items, looks } = plan({ days, hasEvening: true });
    const packed = new Set(items.map((item) => item.id));
    assert.ok(looks.every((look) => look.itemIds.every((id) => packed.has(id))));
    assert.equal(packed.size, items.length);
    const tops = looks.slice(0, days).map((look) => look.itemIds[0]);
    assert.ok(tops.every((top, index) => index === 0 || top !== tops[index - 1]), `${days} days`);
  }
});

test('the weather decides what stays home', () => {
  assert.ok(!names({ weather: 'warm' }).some((name) => /sweater|flannel|boots|jacket|wool/.test(name)));
  assert.ok(names({ weather: 'rain' }).includes('rain jacket'));
  assert.ok(names({ weather: 'cold' }).includes('crew sweater'));
  assert.ok(plan({ weather: 'rain' }).extras.includes('Umbrella'));
});

test('a dressy evening brings smart pieces and its own look', () => {
  const { items, looks } = plan({ hasEvening: true });
  const evening = looks.at(-1)!;
  assert.equal(evening.label, 'Dressy evening');
  const pieces = items.filter((item) => evening.itemIds.includes(item.id));
  assert.ok(pieces.filter(isSmart).length >= 3);

  const rainy = plan({ hasEvening: true, weather: 'rain' });
  const jacket = rainy.items.find((item) => item.subcategory === 'rain jacket')!;
  assert.ok(rainy.looks.slice(0, 4).every((look) => look.itemIds.includes(jacket.id)));
});

test('a piece left out is replaced', () => {
  const first = plan().items[0];
  const next = plan({ leftOut: [first.id] });
  assert.ok(!next.items.includes(first));
  assert.equal(next.looks.length, 4);
});

test('a small closet says what repeats and what is missing', () => {
  const small = closet.filter((item) => ['oxford shirt', 'jeans'].includes(item.subcategory));
  const result = planTrip(small, trip({ days: 3, weather: 'cold' }));
  assert.ok(result);
  assert.equal(result.looks.length, 3);
  assert.match(result.notes.join(' '), /washing once/);
  assert.match(result.notes.join(' '), /1 look for 3 days/);
  assert.match(result.notes.join(' '), /no shoes/);
  assert.match(result.notes.join(' '), /jacket or coat/);
  assert.equal(planTrip(closet.filter((item) => item.category === Category.TOP), trip()), null);
});
