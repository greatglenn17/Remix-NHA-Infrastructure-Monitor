// The order memos (memo.js) against the district's own WRO 2 memo of the 3-storey office building (Nov 23, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import './shared/export.js';
import { unzip } from './chart-excel.js';
import { suspensionMemo, suspensionChain, costChain, shortLabel, inWords, pesoWords, memoKind, orderMemo, memoDocx, letterDocx, billingMemo, nth, notarizedOf, orderOfRequest } from './memo.js';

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
  assert.equal(pesoWords(1000), 'One Thousand Pesos');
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

test('over 50M: the memo FOR the GM, with no office under the GM, and the signatures a row each', async () => {
  const big = { ...project, contractCostOriginal: 92877434 };
  const m = orderMemo({ project: big, docs, order: docs.at(-1), letterDate: '2026-11-20' });
  assert.equal(m.roles[2], 'gm');
  const person = name => ({ name, position: 'Position', office: `${name} Office` });
  const sig = Object.fromEntries(['prepared', 'principal', 'district', 'regional', 'gm'].map(r => [r, person(r.toUpperCase())]));
  const template = await readFile(new URL('./shared/memo-template.docx', import.meta.url));
  const body = new TextDecoder().decode((await unzip(await memoDocx(template, m, '2026-11-23', sig), true))['word/document.xml']);
  assert.ok(body.includes('THRU:') && body.includes('REGIONAL Office') && !body.includes('GM Office'));
  // A row each that cannot split: "For consideration." with Prepared and Checked, then Recommending and Approved centered.
  const rows = body.slice(body.lastIndexOf('<w:tr>', body.indexOf('For consideration.'))).split('<w:tr>').slice(1);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(r => r.includes('<w:cantSplit/>')) && /For consideration\..*PREPARED.*DISTRICT/.test(rows[0]));
  assert.ok(/Recommending Approval:.*REGIONAL/.test(rows[1]) && /Approved By:.*GM</.test(rows[2]) && rows.slice(1).every(r => r.includes('<w:jc w:val="center"/>'))); // both centered
  const letter = new TextDecoder().decode((await unzip(await letterDocx(template, { ...m, letter: ['Body.'] }, '2026-11-23', { name: 'X' }, { name: 'GM', position: 'General Manager' }, big.contractor), true))['word/document.xml']);
  assert.ok(letter.includes('General Manager') && !letter.includes('GM Office'));
});

// The district's billing memos: San Ildefonso Heights (CBIA housing, 2026) and the office building (a bid contract).
const plain = t => t.replaceAll('**', '');
test('billing memo, CBIA housing over 50M: FOR the GM THRU the Regional Manager, as the district writes it', async () => {
  const heights = { name: 'San Ildefonso Heights', location: 'Brgy. Gabihan, San Ildefonso, Bulacan', contractor: 'Developer Inc.', projectType: 'Housing Project',
    contractCostOriginal: 286822098.20, boardResolution: 'NHA-BR-7570 dated December 11, 2025' };
  const bill = (uuid, date, billingType, grossAmount, units = 0, unitPrice = 0) => ({ uuid, date, billingType, grossAmount, units, unitPrice });
  const payments = [bill('a', '2026-05-25', 'Land acquisition', 13117806.10, 100, 131178.061), bill('b', '2026-07-06', 'Land acquisition', 10494244.88, 100, 104942.4488),
    bill('c', '2026-11-19', 'Land development', 11266000, 0, 86000), bill('d', '2026-11-19', 'M1 - Housing unit', 56387847.36, 114, 494630.24)];
  const memo = payment => billingMemo({ project: heights, docs: [], payment, payments, cbia: true, notarized: '2026-03-27' });
  const m1 = memo(payments[3]);
  assert.deepEqual(m1.roles, ['district', 'regional', 'gm']);
  assert.equal(m1.subject, 'CLAIM FOR PAYMENT FOR THE 4TH PROGRESS BILLING (MILESTONE 1 – 114 HOUSING UNITS) UNDER THE CONTRACT: SAN ILDEFONSO HEIGHTS LOCATED AT BRGY. GABIHAN, SAN ILDEFONSO, BULACAN');
  const [p1, p2, p3] = plain(m1.body).split('\n\n');
  assert.equal(p1, 'May we recommend the approval of the claim for payment for the 4th Progress Billing for Housing Construction – Milestone 1 (80%) covering one hundred fourteen (114) housing units amounting to FIFTY-SIX MILLION THREE HUNDRED EIGHTY-SEVEN THOUSAND EIGHT HUNDRED FORTY-SEVEN PESOS AND 36/100 (Php56,387,847.36), under the contract: SAN ILDEFONSO HEIGHTS located at Brgy. Gabihan, San Ildefonso, Bulacan.');
  assert.equal(p2, 'We wish to inform the General Manager that the aforementioned project amounting to TWO HUNDRED EIGHTY-SIX MILLION EIGHT HUNDRED TWENTY-TWO THOUSAND NINETY-EIGHT PESOS AND 20/100 (Php286,822,098.20), was approved by the Board under Resolution No. NHA-BR-7570 dated December 11, 2025, and duly covered by the notarized Memorandum of Agreement dated March 27, 2026.');
  assert.equal(p3, 'Should the General Manager approve the above recommendation, attached are pertinent documents duly reviewed and found to be proper and in order for his signature.');
  assert.match(memo(payments[2]).subject, /THE 3RD PROGRESS BILLING \(131 DEVELOPED LOTS\)/);
  assert.match(plain(memo(payments[2]).body), /3rd Progress Billing for Land Development covering one hundred thirty-one \(131\) developed lots amounting to ELEVEN MILLION TWO HUNDRED SIXTY-SIX THOUSAND PESOS \(Php11,266,000\.00\)/);
  assert.match(memo(payments[1]).subject, /THE 2ND PROGRESS BILLING \(40% COST OF LAND\)/);
  assert.match(memo(payments[0]).body, /1st Progress Billing – 50% Cost of Land amounting to \*\*THIRTEEN MILLION ONE HUNDRED SEVENTEEN THOUSAND EIGHT HUNDRED SIX PESOS AND 10\/100 \(Php13,117,806\.10\)\*\*/);
  const person = name => ({ name, position: 'Position', office: `${name} Office` });
  const sig = { district: person('Signer'), regional: person('Thru'), gm: person('Boss') };
  const body = new TextDecoder().decode((await unzip(await memoDocx(await readFile(new URL('./shared/memo-template.docx', import.meta.url)), m1, '2026-11-19', sig), true))['word/document.xml']);
  assert.ok(body.includes('THRU:') && body.includes('Recommending Approval:') && body.includes('Approved By:') && body.includes('Prepared By:') && !body.includes('Boss Office'));
  assert.ok(body.indexOf('SIGNER') < body.indexOf('Recommending Approval:') && !body.includes('**'));
  assert.ok(/<w:b\/><w:bCs\/>.*?<w:t xml:space="preserve">FIFTY-SIX MILLION/.test(body)); // the amount in bold
});

test('billing memo, bid contract up to 50M: FOR the Regional Manager, with the share of the revised cost', () => {
  const payments = [{ uuid: 'adv', date: '2025-02-17', billingType: 'Advance payment', grossAmount: 6645863.06 },
    { uuid: '1', date: '2025-09-11', grossAmount: 9147281.52 }, { uuid: '2', date: '2026-02-25', grossAmount: 8976585.95 }];
  const at = { ...project, location: 'Brgy. San Manuel, City of San Jose del Monte, Bulacan' };
  const vo1 = docs.filter(d => /^Variation/.test(d.documentName));
  const m = billingMemo({ project: at, docs: vo1, payment: payments[2], payments, cbia: false, notarized: '2025-01-24' });
  assert.deepEqual(m.roles, ['district', 'regional']);
  assert.equal(m.subject, 'CLAIM FOR RELEASE OF PAYMENT FOR SECOND (2ND) PROGRESS BILLING UNDER THE CONTRACT: CONSTRUCTION OF 3-STOREY OFFICE BUILDING WITH COMMERCIAL UNITS FOR BULACAN DISTRICT OFFICE AT BRGY. SAN MANUEL, CITY OF SAN JOSE DEL MONTE, BULACAN');
  const [p1, p2, p3] = plain(m.body).split('\n\n');
  assert.equal(p1, 'May we recommend approval of the request of LAK-K Builders Co. for the release of payment for the Second (2nd) Progress Billing under the contract: Construction of 3-Storey Office Building with Commercial Units for Bulacan District Office at Brgy. San Manuel, City of San Jose del Monte, Bulacan, amounting to Eight Million Nine Hundred Seventy-Six Thousand Five Hundred Eighty-Five Pesos and 95/100 (Php8,976,585.95) equivalent to 19.85% (please refer to the attached Statement of Work Accomplishment) of the total revised project cost.');
  assert.equal(p2, 'We wish to inform the Regional Manager that the Board approved the award of the said contract under NHA-BR-7409 dated December 12, 2024, and that the contract was notarized on January 24, 2025.');
  assert.match(p3, /for her signature\.$/);
  const adv = billingMemo({ project: at, docs: [], payment: payments[0], payments, cbia: false, notarized: '2025-01-24' });
  assert.match(adv.subject, /^CLAIM FOR RELEASE OF FIFTEEN PERCENT \(15%\) ADVANCE PAYMENT FOR THE CONTRACT: /);
  assert.match(plain(adv.body), /amounting to Six Million Six Hundred Forty-Five Thousand Eight Hundred Sixty-Three Pesos and 06\/100 \(Php6,645,863\.06\)\./);
  assert.match(plain(adv.body), /in accordance with Annex E of the 2016 Revised IRR of R\.A\. 9184\.$/m);
  assert.equal(billingMemo({ project: at, docs: [], payment: payments[1], payments, cbia: false }).number, 1); // the advance is not a progress billing
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 112].map(nth), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '112th']);
});

test('the notarized date from the MOA or contract under Related Files', () => {
  const files = [{ documentName: 'Memorandum of Agreement', remarks: 'Ref: MOA-1 | Date: 2026-03-27 | notarized' }, { documentName: 'Contract Agreement', remarks: 'Notarized 2025-01-24' },
    { documentName: 'Notice to Proceed', remarks: 'Date: 2025-01-31' }];
  assert.equal(notarizedOf(files, true), '2026-03-27');
  assert.equal(notarizedOf(files, false), '2025-01-24');
  assert.equal(notarizedOf([{ documentName: 'Memorandum of Agreement', remarks: 'no date yet' }], true), '');
});

test('the order a developer request asks for, for its Memo button', () => {
  const orders = [{ documentName: 'Time Extension No. 1 (30 days)' }, { documentName: 'Time Extension No. 2 - 30 Days' }, { documentName: 'Work Suspension No. 1 (Partial)' },
    { documentName: '1st Partial Continuance of Work Suspension Order No. 1' }, { documentName: 'Partial Work Resumption Order No. 1' },
    { documentName: 'Variation Order No. 2 (Additive) - PHP 3,519,523.58' }, { documentName: 'Building permit' }];
  const of = (requestType, details = '') => orderOfRequest({ requestType, details }, orders)?.documentName;
  assert.equal(of('Variation Order', '2'), 'Variation Order No. 2 (Additive) - PHP 3,519,523.58');
  assert.equal(of('Time Extension', '1'), 'Time Extension No. 1 (30 days)');
  assert.equal(of('Time Extension', '30 days for rain'), 'Time Extension No. 2 - 30 Days'); // no number: the last one
  assert.equal(of('Work Suspension Order', '1'), 'Work Suspension No. 1 (Partial)');
  assert.equal(of('Continuance of Work Suspension Order', '1.1'), '1st Partial Continuance of Work Suspension Order No. 1');
  assert.equal(of('Continuance of Work Suspension Order'), '1st Partial Continuance of Work Suspension Order No. 1');
  assert.equal(of('Work Resumption Order', '1'), 'Partial Work Resumption Order No. 1');
  assert.equal(of('Variation Order', '5'), undefined);
  assert.equal(of('Request for billing'), undefined);
});

test('the notice to the contractor (xlsx) of a resumption, as the district wrote WRO 2', async () => {
  const { noticeXlsx } = await import('./memo.js');
  const order = docs.at(-1), m = suspensionMemo({ project, docs, order, letterDate: '2026-11-20' });
  assert.equal(m.notice.title, 'WORK RESUMPTION ORDER NO. 2 (WRO 2)');
  assert.equal(m.notice.body, "In view of the Contractor's letter dated November 20, 2026, requesting the resumption of the suspended works for the Construction of 3-Storey Office Building with Commercial Units for Bulacan District Office, located at Brgy. San Manuel, City of San Jose del Monte, Bulacan, you are hereby instructed to resume the suspended works effective November 22, 2026.");
  assert.equal(m.notice.items.length, 4);
  assert.equal(m.notice.moa, '');
  const sig = { prepared: { name: 'Preparer', position: 'Principal Engineer C', office: 'District Office' }, principal: { name: 'Checker', position: 'Principal Architect A', office: 'District Office' },
    district: { name: 'Recommender', position: 'Officer-in-Charge', office: 'District Office' }, regional: { name: 'Approver', position: 'Regional Manager', office: 'Region III' } };
  const files = await unzip(await noticeXlsx(await readFile(new URL('./shared/notice-template.xlsx', import.meta.url)), m, '2026-11-23',
    { name: 'Juan Dela Cruz', position: 'General Manager', address: 'Unit 606 Jocfer Bldg.,\nCommonwealth Ave., Quezon City' }, sig, project.contractor, project), true);
  const sheet = new TextDecoder().decode(files['xl/worksheets/sheet1.xml']), cell = ref => new RegExp(`<c r="${ref}"[^>]*><is><t[^>]*>([^<]*)</t>`).exec(sheet)?.[1];
  assert.equal(cell('B5'), 'WORK RESUMPTION ORDER NO. 2 (WRO 2)');
  assert.equal(cell('E8'), 'NOVEMBER 23, 2026');
  assert.equal(cell('C11'), 'JUAN DELA CRUZ');
  assert.equal(cell('C15'), 'Commonwealth Ave., Quezon City');
  assert.equal(cell('J11'), 'FULL RESUMPTION');
  assert.equal(cell('D24'), 'Proposed revised PERT-CPM and Bar Chart');
  assert.deepEqual(['C31', 'J31', 'C54', 'J54', 'J40'].map(cell), ['PREPARER', 'CHECKER', 'RECOMMENDER', 'APPROVER', 'LAK-K BUILDERS CO.']);
  assert.match(new TextDecoder().decode(files['xl/ctrlProps/ctrlProp1.xml']), /checked="Checked"/);
  assert.doesNotMatch(new TextDecoder().decode(files['xl/ctrlProps/ctrlProp2.xml']), /checked/);
  const vml = new TextDecoder().decode(files['xl/drawings/vmlDrawing1.vml']);
  assert.deepEqual(vml.split('<v:shape id=').slice(1).map(x => x.includes('<x:Checked>1</x:Checked>')), [true, false]);
  assert.match(new TextDecoder().decode(files['xl/workbook.xml']), /name="WRO No. 2"/);
  assert.equal((sheet.match(/<row r="18"[^>]*>/)[0].match(/ ht=/g) || []).length, 1);
});

test('a CBIA suspension notice ends with the MOA line; the contract mode picks the law a CTE or VO cites', async () => {
  const { contractModeOf } = await import('./memo.js');
  const m = suspensionMemo({ project, docs, order: docs[0], mode: 'CBIA' });
  assert.equal(m.notice.body, 'You are hereby directed to suspend construction operations for a period of ninety (90) calendar days effective April 10, 2025 due to the need to conduct the necessary soil tests.');
  assert.equal(m.notice.moa, 'This shall form part of the Memorandum of Agreement.');
  assert.match(suspensionMemo({ project, docs, order: docs[1] }).notice.body, /^You are hereby directed to suspend construction operations for another seventy-five \(75\) calendar days effective July 9, 2025/);
  const cte = mode => orderMemo({ project, docs, order: docs[7], mode }).justification;
  assert.match(cte('R.A. 9184'), /Annex E of the Revised IRR of RA 9184/);
  assert.match(cte('R.A. 12009'), /Section 71\.2\.3 of the IRR of R\.A\. 12009/);
  assert.doesNotMatch(cte('R.A. 12009'), /9184/);
  assert.match(orderMemo({ project, docs, order: docs[6], mode: 'R.A. 12009' }).justification, /Section 71\.2\.1 of the IRR of R\.A\. 12009/);
  assert.equal(contractModeOf({}, { projectType: 'Housing' }), 'CBIA');
  assert.equal(contractModeOf({}, project), 'R.A. 9184');
  assert.equal(contractModeOf({ billingCbia: false, billingLaw: 'R.A. 12009' }, project), 'R.A. 12009');
  assert.equal(contractModeOf({ contractMode: 'R.A. 12009', billingCbia: true }, project), 'R.A. 12009');
});
