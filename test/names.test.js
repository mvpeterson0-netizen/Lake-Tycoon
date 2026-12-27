import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, lakeIdeas, roadIdeas, pageOf, escapeHtml, NAME_MAX } from '../src/names.js';

test('lake names start with the town and skip real lakes', () => {
  const list = lakeIdeas('Osceola', 3, ['osceola lake']);
  assert.equal(list[0], 'Lake Osceola');
  assert.ok(!list.includes('Osceola Lake'));
  assert.ok(lakeIdeas('', -7).length >= 8, 'works without a town');
});
test('road names come from the lake name', () => {
  const list = roadIdeas('Lake Osceola');
  assert.ok(list.includes('Lake Osceola Drive') && list.includes('Osceola Loop'));
  assert.ok(roadIdeas('Lake').every((n) => n.trim() === n && n.length <= NAME_MAX));
});
test('names are tidied, and safe to put on a page', () => {
  assert.equal(cleanName('  Big   Lake  '), 'Big Lake');
  assert.equal(cleanName('x'.repeat(99)).length, NAME_MAX);
  assert.ok(!/[<>"]/.test(escapeHtml('<img src="x">')));
});
test('More shows other names each time', () => {
  const list = roadIdeas('Lake Osceola');
  assert.notDeepEqual(pageOf(list, 0), pageOf(list, 1));
  assert.equal(pageOf(list, 2).length, 4);
});
