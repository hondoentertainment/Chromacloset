import test from 'node:test';
import assert from 'node:assert/strict';
import { evennessScore } from '../../services/balanceService.js';

test('evennessScore stays between 0 and 100', () => {
  assert.equal(evennessScore([], 5), 0);
  assert.equal(evennessScore([7], 5), 0);
  assert.equal(evennessScore([2, 2, 2, 2, 2], 5), 100);
  assert.equal(evennessScore([1, 1], 5), 100);
  assert.ok(evennessScore([9, 1], 5) < evennessScore([5, 5], 5));
});
