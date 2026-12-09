// The packaging checklists (checklists.js): the right MC 2022-083 / MC 2021-027 list for each developer request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLISTS, checklistsFor, itemsOf } from './checklists.js';

test('each developer request gets its checklist first', () => {
  const first = (requestType, details = '', billingType = '') => checklistsFor({ requestType, details, billingType }).first;
  assert.equal(first('Work Suspension Order'), 'G-1');
  assert.equal(first('Continuance of Work Suspension Order'), 'G-2');
  assert.equal(first('Work Resumption Order'), 'G-3');
  assert.equal(first('Time Extension', 'Due to rainy days'), 'G-4');
  assert.equal(first('Time Extension', 'force majeure'), 'G-5');
  assert.equal(first('Time Extension', 'due to WSO 1'), 'G-6');
  assert.equal(first('Variation Order'), 'G-7');
  assert.equal(first('Request for billing', '', 'Land acquisition'), 'CBIA-1');
  assert.equal(first('Request for billing', '', 'Land development'), 'CBIA-3');
  assert.equal(first('Request for billing', '', 'M1 - Housing unit'), 'CBIA-4');
  assert.deepEqual(checklistsFor({ requestType: 'Other' }).lists, []);
});

test('every checklist has items with unique keys, and G-1 carries G-9', () => {
  for (const c of CHECKLISTS) {
    const keys = itemsOf(c).map(([k]) => k);
    assert.ok(keys.length > 3, c.id);
    assert.equal(new Set(keys).size, keys.length, c.id);
  }
  assert.ok(itemsOf(CHECKLISTS[0]).some(([, g]) => g.startsWith('G-9 · Force majeure')));
});
