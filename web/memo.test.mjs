// The order memos (memo.js) against the district's own WRO 2 memo of the 3-storey office building (Nov 23, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import './shared/export.js';
import { unzip } from './chart-excel.js';
import { suspensionMemo, suspensionChain, shortLabel, inWords, memoDocx } from './memo.js';

const project = {
  name: 'Construction of 3-Storey Office Building with Commercial Units for Bulacan District Office',
  location: 'Brgy. San Manuel, City of San Jose del Monte, Bulacan', contractor: 'LAK-K Builders Co.', projectType: 'Community Facility',
  contractCostOriginal: 44305753.70, contractDurationDays: 360, boardResolution: 'NHA-BR-7409 dated December 12, 2024',
  noticeOfAward: '2024-12-12', noticeToProceed: '2025-01-31', dateStarted: '2025-02-04',
};
const ok = (documentName, remarks) => ({ documentName, remarks, status: 'Approved' });
const docs = [
  ok('Work Suspension Order No. 1', 'Duration: 90 Days | Effectivity: 2025-04-10 | Reason: the need to conduct the necessary soil tests'),
  ok('1st Continuance of Work Suspension Order No. 1', 'Duration: 75 Days | Effectivity: 2025-07-09'),
  ok('Partial Work Resumption Order No. 1', 'Effectivity: 2025-08-08 | Remarks: '),
  ok('2nd Continuance of Work Suspension Order No. 1', 'Duration: 90 Days | Effectivity: 2025-09-22'),
  ok('3rd Continuance of Work Suspension Order No. 1', 'Duration: 36 Days | Effectivity: 2025-12-21'),
  ok('Work Resumption Order No. 1', 'Effectivity: 2026-01-26 | Remarks: '),
  ok('Variation Order No. 1 (Additive) - PHP 910,698.17', 'Reason: revision of structural plans'),
  ok('Time Extension No. 1 - 291 Days', 'Reason: suspension'),
  ok('Work Suspension Order No. 2', 'Duration: 90 Days | Effectivity: 2026-05-26 | Reason: Executive Order No. 110'),
  ok('1st Continuance of Work Suspension Order No. 2', 'Duration: 90 Days | Effectivity: 2026-08-24'),
  { documentName: 'Work Resumption Order No. 2', remarks: 'Effectivity: 2026-11-22 | Remarks: ', status: 'Pending' },
];

test('order names as the memos abbreviate them', () => {
  assert.equal(shortLabel('Work Suspension Order No. 2'), 'WSO No. 2');
  assert.equal(shortLabel('1st Continuance of Work Suspension Order No. 2'), 'CWSO 2.1');
  assert.equal(shortLabel('Partial Work Resumption Order No. 1'), 'PWRO No. 1');
  assert.equal(inWords(90), 'Ninety');
  assert.equal(inWords(215), 'Two Hundred Fifteen');
  assert.equal(inWords(36), 'Thirty-Six');
});

test("MC 2020-053's signatories by contract cost and days suspended", () => {
  assert.deepEqual(suspensionChain(92_877_434, 30), ['staff', 'principal', 'district']);
  assert.deepEqual(suspensionChain(92_877_434, 90), ['principal', 'district', 'regional']);
  assert.deepEqual(suspensionChain(92_877_434, 180), ['district', 'regional', 'gm']);
  assert.deepEqual(suspensionChain(44_305_753.70, 180), ['principal', 'district', 'regional']);
});

test('the WRO 2 memo reads as the district wrote it', () => {
  const m = suspensionMemo({ project, docs, order: docs.at(-1), letterDate: '2026-11-20' });
  assert.equal(m.kind, 'WRO');
  assert.equal(m.totalDays, 180); // WSO 2 and CWSO 2.1
  assert.deepEqual(m.roles, ['principal', 'district', 'regional']);
  assert.match(m.subject, /^REQUEST FOR APPROVAL OF WORK RESUMPTION ORDER NO\. 2 \(WRO 2\) COVERING THE CONTRACT OF LAK-K BUILDERS CO\. FOR CONSTRUCTION/);
  assert.match(m.opening, /approval of the Regional Manager the Work Resumption Order No\. 2 \(WRO 2\) for the contract: Construction/);
  const rows = Object.fromEntries(m.rows.map(([label, value, sub]) => [label, sub ? `${value} ${sub}` : value]));
  assert.equal(rows['Original Contract Cost'], 'Php 44,305,753.70');
  assert.equal(rows['Original Completion Date'], 'January 29, 2026');
  assert.equal(rows['CWSO 1.1'], '75 calendar days (July 9, 2025 – September 21, 2025)');
  assert.equal(rows['PWRO No. 1'], 'August 8, 2025');
  assert.equal(rows['Revised Contract Cost'], 'Php 45,216,451.87');
  assert.equal(rows['Revised Contract Duration'], '651 Calendar Days');
  assert.equal(rows['Revised Completion Date'], 'November 16, 2026');
  assert.equal(rows['WSO No. 2'], '90 calendar days (May 26, 2026 – August 23, 2026) due to Executive Order No. 110');
  assert.equal(m.rows.at(-1)[0], 'WRO No. 2 (This WRO)');
  assert.equal(m.rows.at(-1)[1], 'November 22, 2026 (for approval)');
  assert.match(m.justification, /^In a letter dated November 20, 2026, the contractor requested for the full work resumption .* effective November 22, 2026\./);
  assert.match(m.justification, /suspended under WSO No\. 2 and CWSO 2\.1 due to Executive Order No\. 110\./);
  assert.equal(m.affected, ''); // not a housing project
  assert.match(m.recommendation, /^That the Work Resumption Order No\. 2 \(WRO 2\) effective on November 22, 2026 for the contract: .* BE APPROVED/);
});

test('a continuance memo: days in words, and the housing units it affects', () => {
  const housing = { ...project, projectType: 'Housing Project', contractCostOriginal: 92877434 };
  const m = suspensionMemo({ project: housing, docs, order: docs[9] });
  assert.equal(m.kind, 'CWSO');
  assert.deepEqual(m.roles, ['district', 'regional', 'gm']);
  assert.match(m.subject, /\(CWSO2\.1\)/);
  assert.match(m.justification, /Work Suspension Order No\. 2 is set to expire on August 23, 2026/);
  assert.match(m.justification, /Ninety \(90\) calendar days of suspension through this CWSO2\.1, from August 24, 2026 to November 21, 2026/);
  assert.equal(m.affected, 'All housing units will be affected by the 1st Continuance of Work Suspension Order No. 2.');
});

test('the Word file: the template with the memo in it', async () => {
  const m = suspensionMemo({ project, docs, order: docs.at(-1), letterDate: '2026-11-20' });
  const person = name => ({ name, position: 'Position', office: 'Office' });
  const sig = { prepared: person('Preparer'), principal: person('Checker & Co'), district: person('Recommender'), regional: person('Approver') };
  const bytes = await memoDocx(await readFile(new URL('./shared/memo-template.docx', import.meta.url)), m, '2026-11-23', sig);
  const files = await unzip(bytes, true), text = name => new TextDecoder().decode(files[name]);
  const body = text('word/document.xml');
  assert.ok(!body.includes('{{BODY}}') && body.includes('CHECKER &amp; CO') && body.includes('November 23, 2026'));
  assert.ok(body.indexOf('FOR:') < body.indexOf('APPROVER') && !body.includes('THRU:')); // 50M and below: no THRU
  assert.ok(text('word/header1.xml').includes('Request for Approval of Work Resumption Order No. 2'));
  assert.ok(files['word/media/image1.png'].length > 1000); // the letterhead
});
