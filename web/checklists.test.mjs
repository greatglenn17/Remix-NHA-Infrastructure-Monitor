// The packaging checklists (checklists.js): the right MC 2022-083 / MC 2021-027 list for each developer request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECKLISTS, checklistsFor, itemsOf, checklistHtml, billingAsRequest, signersOf } from './checklists.js';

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
  assert.match(cbia, /Checklist 2 - CBIA CONTRACTS/i);
  assert.match(cbia, /From Contractor/);
  assert.match(cbia, /4\.a|>a</);
  assert.match(cbia, /Date Notarized:/);
  assert.match(cbia, /Division Manager/);
});

test("a billing gets its family's checklist for what it bills", () => {
  const housing = { projectType: 'Housing' }, facility = { projectType: 'Community Facility' };
  const first = (r, o) => checklistsFor({ requestType: 'Request for billing', ...r }, o).first;
  assert.equal(first({ billingType: 'Land acquisition' }, { project: housing }), 'CBIA-1');
  assert.equal(first({ billingType: 'Land acquisition', paymentUuid: 'b' }, { project: housing, payments: [{ uuid: 'a', billingType: 'Land acquisition' }] }), 'CBIA-2');
  assert.equal(first({ billingType: 'M1 - Housing unit' }, { project: housing, cbia: false }), 'BID-5');
  assert.equal(first({ billingType: 'Land development' }, { project: housing, cbia: false }), 'BID-4');
  assert.equal(first(billingAsRequest({ uuid: 'x', billingType: 'Advance payment', name: 'Advance payment' }), { project: facility }), 'INF-1');
  assert.equal(first(billingAsRequest({ uuid: 'x', billingType: '', name: '1st progress billing' }), { project: facility, payments: [{ uuid: 'x' }] }), 'INF-2');
  assert.equal(first(billingAsRequest({ uuid: 'y', billingType: '', name: '2nd progress billing' }), { project: facility, payments: [{ uuid: 'x' }, { uuid: 'y' }] }), 'INF-3');
  assert.equal(first(billingAsRequest({ uuid: 'z', billingType: '', name: 'Final billing' }), { project: facility }), 'INF-4');
  assert.equal(first(billingAsRequest({ uuid: 'z', billingType: '', name: 'Release of retention' }), { project: facility }), 'INF-5');
  // A developer's request for an advance or a progress billing, before any billing is saved from it.
  const ask = billingType => ({ uuid: 'r', requestType: 'Request for billing', billingType, details: '' });
  assert.equal(first(ask('Advance payment'), { project: facility }), 'INF-1');
  assert.equal(first(ask('Progress billing'), { project: facility, payments: [{ uuid: 'a', billingType: 'Advance payment' }] }), 'INF-2');
  assert.equal(first(ask('Progress billing'), { project: facility, payments: [{ uuid: 'b', billingType: '' }] }), 'INF-3');
  const { lists } = checklistsFor({ requestType: 'Request for billing', billingType: 'Land development' }, { project: housing });
  assert.equal(lists.length, 21);
  assert.equal(lists[0].id, 'CBIA-1');
});

test('the billing forms print their remarks, sub-headings and signers', () => {
  const inf2 = checklistHtml({ c: CHECKLISTS.find(x => x.id === 'INF-2'), project: { name: 'Multi-purpose hall' } });
  assert.match(inf2, /FIRST PROGRESS PAYMENT/);
  assert.match(inf2, /class="part"[^>]*>Additional Documents if no advance payment has been made/);
  assert.match(inf2, /Reviewed by:/);
  assert.match(inf2, /OR no:/);
  const bid1 = checklistHtml({ c: CHECKLISTS.find(x => x.id === 'BID-1') });
  assert.match(bid1, /ANNEX A/);
  assert.match(bid1, /Bonds - 30% of the Contract Cost/);
  assert.match(checklistHtml({ c: CHECKLISTS.find(x => x.id === 'BID-2') }), /required if no advance payment has been made/);
});

test('the names typed for the signers print on the form, the first falling back to the preparer', () => {
  const g4 = CHECKLISTS.find(x => x.id === 'G-4'), cbia = CHECKLISTS.find(x => x.id === 'CBIA-2'), bid = CHECKLISTS.find(x => x.id === 'BID-1');
  assert.deepEqual([g4, cbia, bid].map(c => signersOf(c).kind), ['G', 'CBIA', 'BILL']);
  assert.equal(signersOf(g4).list.length, 2);
  assert.equal(signersOf(g4, 60_000_000).list.length, 3);
  const html = checklistHtml({ c: bid, names: ['', 'Verifier Name', 'Reviewer Name'], preparer: 'Preparer Name' });
  assert.match(html, /Prepared\/Checked by:<b>Preparer Name<\/b>/);
  assert.match(html, /Verified by: \(Program Office\)<b>Verifier Name<\/b>/);
  assert.match(html, /Reviewed by:<b>Reviewer Name<\/b>/);
  const big = checklistHtml({ c: g4, cost: 60_000_000, names: ['A', 'B', 'C'] });
  assert.match(big, /\(For project with contract cost above 50M\)<\/i><\/p><div class="sign">Verified by:<b>C<\/b>Name \/ Signature<br>Focal Team Head/);
  assert.match(checklistHtml({ c: cbia, names: ['', 'Div Head'] }), /Verified by:<b>Div Head<\/b>Name \/ Signature<br>Position: Division Manager<br>Regional Office \(Program Office\)/);
});
