// The order memos (memo.js) against the district's own WRO 2 memo of the 3-storey office building (Nov 23, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import './shared/export.js';
import { unzip } from './chart-excel.js';
import { suspensionMemo, suspensionChain, costChain, shortLabel, inWords, pesoWords, memoKind, orderMemo, memoDocx, letterDocx, memoBodyXml, letterBodyXml } from './memo.js';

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
  assert.equal(pesoWords(3519523.58), 'Three Million Five Hundred Nineteen Thousand Five Hundred Twenty-Three Pesos and 58/100');
  assert.equal(pesoWords(48735975.45), 'Forty-Eight Million Seven Hundred Thirty-Five Thousand Nine Hundred Seventy-Five Pesos and 45/100');
  assert.equal(pesoWords(1000), 'One Thousand Pesos and 00/100');
  assert.deepEqual(['1st Continuance of Work Suspension Order No. 2', 'Time Extension No. 1 - 291 Days', 'Variation Order No. 2 (Additive) - PHP 1.00', 'Letter to contractor'].map(memoKind), ['WSO', 'CTE', 'VO', '']);
});

test("MC 2020-053's signatories by contract cost and days suspended", () => {
  assert.deepEqual(suspensionChain(92_877_434, 30), ['staff', 'principal', 'district']);
  assert.deepEqual(suspensionChain(92_877_434, 90), ['principal', 'district', 'regional']);
  assert.deepEqual(suspensionChain(92_877_434, 180), ['district', 'regional', 'gm']);
  assert.deepEqual(suspensionChain(44_305_753.70, 180), ['principal', 'district', 'regional']);
  assert.deepEqual(costChain(44_305_753.70), ['principal', 'district', 'regional']);
  assert.deepEqual(costChain(92_877_434), ['district', 'regional', 'gm']);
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

// The district's CTE 1 memo and letter (Jan 30, 2026) and VO 2 memo (Oct 5, 2026) of the same building.
const cte = { ...docs[7], status: 'Pending' };
const vo2 = { documentName: 'Variation Order No. 2 (Additive) - PHP 3,519,523.58', remarks: 'Reason: revision of structural plans for the roof framing', status: 'Pending' };
const rowsOf = m => Object.fromEntries(m.rows.map(([label, value, sub]) => [label, sub ? `${value} ${sub}` : value]));

test('the CTE 1 memo: the suspension orders its days cover, and the letter granting it', () => {
  const all = docs.map(d => (d === docs[7] ? cte : d));
  const m = orderMemo({ project, docs: all, order: cte, letterDate: '2026-01-29' });
  assert.equal(m.kind, 'CTE');
  assert.deepEqual(m.roles, ['principal', 'district', 'regional']);
  assert.match(m.subject, /^REQUEST FOR APPROVAL OF CONTRACT TIME EXTENSION NO\. 1 \(CTE NO\. 1\) COVERING THE CONTRACT OF LAK-K BUILDERS CO\. FOR CONSTRUCTION/);
  assert.match(m.justification, /^In a letter dated January 29, 2026, the contractor requested for Contract Time Extension No\. 1 for 291 calendar days due to Work Suspension Order No\. 1 \(WSO 1\) from April 10, 2025 to July 8, 2025 \(90 calendar days\), /);
  assert.match(m.justification, / and 3rd Continuance of Work Suspension Order No\. 1 \(CWSO1\.3\) from December 21, 2025 to January 25, 2026 \(36 calendar days\)\./);
  assert.ok(!m.justification.includes('Order No. 2'));
  assert.match(m.justification, /issued to the contractor due to the need to conduct the necessary soil tests\. A resumption order was issued to the contractor effective January 26, 2026\./);
  assert.match(m.justification, /an additional two hundred ninety-one \(291\) calendar days adjustment/);
  const rows = rowsOf(m);
  assert.equal(rows['C.T.E. No. 1 (This CTE)'], '291 Calendar Days (due to suspension) (for approval)');
  assert.equal(rows['Revised Contract Duration'], '651 Calendar Days');
  assert.equal(rows['Revised Completion Date'], 'November 16, 2026');
  assert.deepEqual(m.table.rows, [
    ['Original', '', '360 c.d.', 'January 29, 2026', ''],
    ['1 (This CTE)', '291 c.d.', '651 c.d.', 'November 16, 2026', 'Due to the suspension brought by the need to conduct the necessary soil tests.'],
  ]);
  assert.match(m.recommendation, /^That the Contract Time Extension No\. 1 \(CTE No\. 1\) equivalent to two hundred ninety-one \(291\) calendar days due to the suspension brought by/);
  assert.match(m.letter[1], /equivalent to two hundred ninety-one \(291\) calendar days is hereby granted and will reset the contract expiration date from January 29, 2026 to November 16, 2026\./);
});

test('the VO 2 memo: amounts in words, the percent, the 10% check and the budget certifiers', () => {
  const m = orderMemo({ project, docs: [...docs, vo2], order: vo2, letterDate: '2026-10-01' });
  assert.equal(m.kind, 'VO');
  assert.deepEqual(m.roles, ['principal', 'district', 'regional']);
  assert.deepEqual(m.budget, ['fmd', 'fsg']);
  assert.match(m.subject, /^REQUEST FOR APPROVAL OF VARIATION ORDER NO\. 2 \(V\.O\. NO\. 2\) FOR THE CONTRACT: CONSTRUCTION/);
  assert.equal(rowsOf(m)['Revised Contract Cost'], 'Php 45,216,451.87');
  assert.ok(!rowsOf(m)['V.O. No. 2']);
  assert.deepEqual(m.table.rows.at(-1), ['2 (This V.O.)', 'Php 3,519,523.58', 'Php 48,735,975.45', 'To cover the increase of work items due to revision of structural plans for the roof framing.']);
  assert.match(m.recommendation, /amounting to Three Million Five Hundred Nineteen Thousand Five Hundred Twenty-Three Pesos and 58\/100 \(Php 3,519,523\.58\) representing an increase of 7\.94% from the original contract cost/);
  assert.match(m.recommendation, /amounts to Forty-Eight Million Seven Hundred Thirty-Five Thousand Nine Hundred Seventy-Five Pesos and 45\/100 \(Php 48,735,975\.45\)\.$/);
  assert.equal(m.additivePercent.toFixed(4), '9.9992');
  assert.match(m.letter[1], /involving an increase in the amount of Three Million .* \(Php 3,519,523\.58\) is hereby approved\. The said adjustment was requested by the contractor due to revision of structural plans for the roof framing\./);
});

test('the Word files: the VO memo with its table and budget block, and the letter', async () => {
  const template = await readFile(new URL('./shared/memo-template.docx', import.meta.url));
  const person = name => ({ name, position: 'Position', office: 'Office' });
  const m = orderMemo({ project, docs: [...docs, vo2], order: vo2 });
  const sig = { prepared: person('Preparer'), principal: person('Checker'), district: person('Recommender'), regional: person('Approver'), fmd: person('Budget One'), fsg: person('Budget Two') };
  const body = async bytes => new TextDecoder().decode((await unzip(bytes, true))['word/document.xml']);
  const memo = await body(await memoDocx(template, m, '2026-10-05', sig));
  assert.ok(memo.includes('2 (This V.O.)') && memo.includes('w:val="single"') && memo.includes('Certified Budget Allocation'));
  assert.ok(memo.indexOf('BUDGET ONE') < memo.lastIndexOf('APPROVER') && memo.includes('Funds for this purpose'));
  const letter = await body(await letterDocx(template, m, '2026-10-05', { name: 'Juan Dela Cruz', position: 'General Manager', address: 'Quezon City', salutation: 'Dear Sir:' }, sig.regional, project.contractor));
  assert.ok(letter.includes('JUAN DELA CRUZ') && letter.includes('LAK-K Builders Co.') && letter.includes('RECEIPT ACKNOWLEDGED AND CONFORME') && letter.includes('October 5, 2026'));
});

test('the General Manager has no office line, and the signatories stay on one page', () => {
  const housing = { ...project, projectType: 'Housing Project', contractCostOriginal: 92877434 };
  const m = suspensionMemo({ project: housing, docs, order: docs[9] });
  const person = (name, office = 'Some Office') => ({ name, position: 'Position', office });
  const sig = { prepared: person('Preparer'), district: person('Checker'), regional: person('Recommender', 'Region 3 Office'), gm: person('Boss', 'National Housing Authority') };
  const body = memoBodyXml(m, '2026-11-23', sig);
  assert.ok(body.includes('THRU:') && body.includes('Region 3 Office') && !body.includes('National Housing Authority'));
  // From "For consideration." to the end, every paragraph keeps with the next: Word moves the signatures whole.
  const block = body.slice(body.lastIndexOf('<w:p>', body.indexOf('For consideration.')));
  assert.equal(block.split('<w:p>').length - 1, block.split('<w:keepNext/>').length - 1);
  assert.ok(block.split('<w:p>').length > 20);
  // Below the GM, the office stays.
  const regional = memoBodyXml(orderMemo({ project, docs: [...docs, vo2], order: vo2 }), '2026-10-05', { ...sig, regional: person('Approver', 'Region 3 Office') });
  assert.ok(regional.includes('Region 3 Office'));
  const letter = letterBodyXml({ ...m, letter: ['Body.'] }, '2026-11-23', { name: 'X' }, sig.gm, 'Contractor');
  assert.ok(letter.includes('BOSS') && !letter.includes('National Housing Authority'));
});
