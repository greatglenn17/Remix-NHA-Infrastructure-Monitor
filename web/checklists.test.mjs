// The packaging checklists (checklists.js): the right MC 2022-083 / MC 2021-027 list for each developer request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLISTS, checklistsFor, itemsOf, checklistHtml } from './checklists.js';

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

test('a checklist prints as its circular form, ticked items marked', () => {
  const g1 = CHECKLISTS[0], [first] = itemsOf(g1)[0], g9 = itemsOf(g1).find(([, g]) => g.startsWith('G-9'))[0];
  const html = checklistHtml({ c: g1, project: { name: 'Pabahay <Ph 2>', location: 'Bulacan' }, ticks: [first], ref: 'WSO No. 2', cost: 60e6, preparer: 'Juan' });
  assert.match(html, /Annex G-1: WORK SUSPENSION ORDER \(WSO\)/);
  assert.match(html, /Pabahay &lt;Ph 2&gt;/);
  assert.match(html, /WSO No\.<\/td><td>:<\/td><td class="v">WSO No\. 2/);
  assert.equal((html.match(/<td class="c">&#10003;<\/td>/g) || []).length, 1);
  assert.match(html, /Focal Team Head/);
  assert.doesNotMatch(html, /Annex G-9: ADDITIONAL/);
  assert.match(checklistHtml({ c: g1, ticks: [g9] }), /Annex G-9: ADDITIONAL/);
  assert.doesNotMatch(checklistHtml({ c: g1, cost: 10e6 }), /Focal Team Head/);
  assert.match(checklistHtml({ c: CHECKLISTS[3], ref: 'Time Extension No. 2 - 30 Days' }), /class="v">CTE No\. 2</);
  const cbia = checklistHtml({ c: CHECKLISTS.find(x => x.id === 'CBIA-2'), project: { contractor: 'ABC' } });
  assert.match(cbia, /CHECKLIST 2 - CBIA CONTRACTS/);
  assert.match(cbia, /FROM CONTRACTOR/);
  assert.match(cbia, /Division Manager/);
});
