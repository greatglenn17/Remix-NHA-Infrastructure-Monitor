// Run: node --test "web/*.test.mjs"
// The Progress, Payments, Documents and print rules copied from the app (logic.js, print.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './logic.js';
import * as P from './print.js';
import { readFileSync } from 'node:fs';

test('every icon the pages draw is in the icon font subset (index.html icon_names), or it shows as its name', () => {
  const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
  const subset = new Set(/icon_names=([^&"]+)/.exec(read('index.html'))[1].split(','));
  const used = new Set();
  for (const src of [read('app.js'), read('print.js')]) {
    // icon('name'), icon(x ? 'a' : 'b', 'sm'), and the section tabs' ['key', 'Label', 'icon'] rows.
    for (const [, args] of src.matchAll(/\bicon\(([^()]*)\)/g)) for (const [, n] of args.replace(/[!=]==? *'[^']*'/g, '').matchAll(/'([a-z][a-z0-9_]*)'/g)) if (n !== 'sm') used.add(n);
    for (const [, n] of src.matchAll(/\['[a-z]+', '[A-Z][^']*', '([a-z_]+)'\]/g)) used.add(n);
  }
  assert.deepEqual([...used].filter(n => !subset.has(n)).sort(), []);
});

test('weekly report lists read like the phone, with its defaults and older keys', () => {
  assert.deepEqual(L.manpowerOf('[{"designation":"Mason","count":"4"},{}]'), [
    { designation: 'Mason', count: 4, remarks: '' }, { designation: 'Personnel', count: 1, remarks: '' }]);
  assert.equal(L.equipmentOf('[{"description":"Mixer","count":1,"remarks":"Idle"}]')[0].status, 'Idle');
  assert.deepEqual(L.activitiesOf('[{"dayOfWeek":"Monday","activity":"Formworks"}]'), [{ day: 'Monday', description: 'Formworks', remarks: '' }]);
  assert.deepEqual(L.issuesOf('not json'), []);
  assert.deepEqual(L.manpowerOf(''), []);
  // A row without a target stops the list; the rows before it stay.
  const acc = L.accomplishmentOf('[{"itemDescription":"A","weightPct":60,"targetPct":40,"actualPct":35.5},{"itemDescription":"B","actualPct":1},{"itemDescription":"C","targetPct":1,"actualPct":1}]');
  assert.deepEqual(acc.map(a => a.itemDescription), L.ACCOMPLISHMENT_LINES);
  assert.equal(acc[1].variancePct, -4.5);
  assert.equal(acc[1].weightPct, 60);
  // Items saved one by one fold into the three lines: weighted, as is when one, plain when no weights.
  const lines = L.accomplishmentOf(JSON.stringify([
    { itemDescription: 'Land Acquisition', weightPct: 0, targetPct: 100, actualPct: 90 },
    { itemDescription: 'Roads', weightPct: 30, targetPct: 40, actualPct: 20 }, { itemDescription: 'Drainage', weightPct: 10, targetPct: 80, actualPct: 60 },
    { itemDescription: 'Housing units', weightPct: 0, targetPct: 10, actualPct: 4 }, { itemDescription: 'Row house', weightPct: 0, targetPct: 20, actualPct: 6 },
  ]));
  assert.deepEqual(lines.map(a => [a.itemDescription, a.weightPct, a.targetPct, a.actualPct]), [
    ['Land Acquisition', 0, 100, 90], ['Land Development', 40, 50, 30], ['Housing Construction', 0, 15, 5]]);
  assert.deepEqual(L.issuesOf('[{"description":"Rain","actionTaken":"Pumped","actionBy":"Contractor/Developer"}]')[0].actionBy, 'Contractor/Developer');
});

test('billings on the net: the total, and each share and balance after retention', () => {
  // Contract 1,000; two billings of 100 gross, 10% retention: saved 10%/900 then 10%/800 on the gross.
  const pays = [{ grossAmount: 100, retentionPct: 10, percentage: 10, balanceAmount: 900, balancePercentage: 90 },
    { grossAmount: 100, retentionPct: 10, percentage: 10, balanceAmount: 800, balancePercentage: 80 }];
  assert.equal(L.billedTotal(pays), 180);
  const net = L.netBillings(pays);
  assert.deepEqual(net.map(p => [p.percentage, p.balanceAmount, Math.round(p.balancePercentage * 100) / 100]), [[9, 910, 91], [9, 820, 82]]);
  assert.equal(pays[0].balanceAmount, 900); // the saved ones are left as they are
  // A variation order took the cost to 1,200: on it, the rows add up to the total (180 of 1,200 = 15%).
  const now = L.netBillings(pays, 1200);
  assert.deepEqual(now.map(p => [p.percentage, p.balanceAmount, p.balancePercentage]), [[7.5, 1110, 92.5], [7.5, 1020, 85]]);
  assert.equal(now.reduce((t, p) => t + p.percentage, 0), L.billedTotal(pays) / 1200 * 100);
  // Shown to 2 places, the shares add up to the total: 9M + 4M of 51.5M are 17.48% + 7.76% = 25.24%, not 17.48% + 7.77%.
  const vo = L.netBillings([{ grossAmount: 9e6 }, { grossAmount: 4e6 }], 51.5e6);
  assert.deepEqual(vo.map(p => [p.percentage, p.balancePercentage]), [[17.48, 82.52], [7.76, 74.76]]);
  assert.equal((vo[0].percentage + vo[1].percentage).toFixed(2), (13e6 / 51.5e6 * 100).toFixed(2));
  assert.match(L.costBaseNote(1000, 1200), /current contract cost, ₱1,200\.00\. Approved variation orders changed it from ₱1,000\.00/);
  assert.equal(L.costBaseNote(1000, 1000), '');
  assert.equal(L.costBaseNote(0, 1200), '');
  assert.equal(L.costBaseNote(1000, 0), ''); // no current cost: the saved shares show, so no note
  // A running total on a half rounds as the footer shows it: 1,809,000 of 20,000,000 is 9.045%, shown 9.04 in both.
  const half = L.netBillings([{ grossAmount: 2010000, retentionPct: 10 }], 20e6);
  assert.equal(half[0].percentage.toFixed(2), (1809000 / 20e6 * 100).toFixed(2));
});

test('billings by date, and two of one date keep their order when one is edited, as on the phone', () => {
  const a = { uuid: 'b1', date: '2026-10-05', updatedAt: 1 }, b = { uuid: 'a9', date: '2026-10-05', updatedAt: 2 }, early = { uuid: 'z', date: '2026-09-30', updatedAt: 3 };
  assert.deepEqual(L.byBillingDate([a, b, early]).map(p => p.uuid), ['z', 'a9', 'b1']);
  assert.deepEqual(L.byBillingDate([{ ...b, updatedAt: 99 }, a, early]).map(p => p.uuid), ['z', 'a9', 'b1']);
  // Same date: the 3rd before the 4th whatever their uuids, and the final billing last.
  const d = '2026-11-19', fourth = { uuid: 'a', date: d, name: '4th Progress Billing (114 Housing Units - M1)' },
    third = { uuid: 'b', date: d, name: '3rd Progress Billing - 131 Developed Lots' }, last = { uuid: '0', date: d, name: 'Final Billing' };
  assert.deepEqual(L.byBillingDate([last, fourth, third]).map(p => p.uuid), ['b', 'a', '0']);
});

test('a project page loads every synced record type but the audit log (RecordSyncSchema.TABLES)', () => {
  const kt = readFileSync(new URL('../app/src/main/java/com/example/data/local/RecordSyncSchema.kt', import.meta.url), 'utf8');
  const lists = Object.fromEntries([...kt.matchAll(/val (\w+_TABLES) = listOf\(([^)]*)\)/g)].map(([, name, body]) => [name, [...body.matchAll(/"(\w+)"/g)].map(m => m[1])]));
  const tables = /val TABLES = ([\w +]+)\r?\n/.exec(kt)[1].split('+').flatMap(n => lists[n.trim()]);
  assert.ok(tables.includes('audit_logs'));
  assert.deepEqual([...L.PAGE_TYPES].sort(), tables.filter(t => t !== 'audit_logs').sort());
  assert.ok(L.PAGE_TYPES.length <= 30); // Firestore's limit for an 'in' filter
});

test('photo lists in every shape older versions saved, and their titles', () => {
  const a = 'nhafile:11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-000000000001.jpg';
  assert.deepEqual(L.attachmentList(JSON.stringify([a, 'x.pdf'])), [a, 'x.pdf']);
  assert.deepEqual(L.attachmentList(JSON.stringify([JSON.stringify([a])])), [a]);
  assert.deepEqual(L.attachmentList('content://photo/1'), ['content://photo/1']);
  assert.deepEqual(L.attachmentList('[oops'), []);
  assert.equal(L.photoDetails(JSON.stringify({ [a]: { title: 'Footings', takenAt: 'Oct 24, 2026 9:00 AM' } }))[a].title, 'Footings');
  assert.deepEqual(L.photoDetails('[]'), {});
  assert.equal(L.isPdf('nhafile:x.pdf'), true);
});

test('reporting weeks: both label styles, week order, previous report', () => {
  assert.equal(L.weekStart('Oct 24, 2026 - Oct 30, 2026'), Date.UTC(2026, 9, 24));
  assert.equal(L.weekStart('Week 30: July 20 - July 26, 2026'), Date.UTC(2026, 6, 20));
  assert.equal(L.weekStart('Dec 26 - Jan 1, 2027'), Date.UTC(2027, 11, 26)); // the phone reads the start in the end's year too
  assert.equal(L.weekStart('This week'), null);
  const r = (week, day, at) => ({ reportingWeek: week, daysElapsed: day, createdAtTimestamp: at });
  const list = [r('Oct 31, 2026 - Nov 6, 2026', 14, 3), r('Oct 24, 2026 - Oct 30, 2026', 7, 2), r('odd', 1, 1)];
  assert.deepEqual([...list].sort(L.byWeek).map(x => x.daysElapsed), [1, 7, 14]);
  assert.equal(L.previousReport(list, list[0]).daysElapsed, 7);
  assert.equal(L.previousReport(list, list[2]), null);
});

test('monthly view: months from saved and weekly reports, and the weeks of a month', () => {
  const weekly = [{ reportingWeek: 'Oct 31, 2026 - Nov 6, 2026' }, { reportingWeek: 'Nov 7, 2026 - Nov 13, 2026' }, { reportingWeek: 'Oct 24, 2026 - Oct 30, 2026' }];
  assert.deepEqual(L.reportMonths(weekly, [{ reportingMonth: 'September 2026' }], '2026-11-09'), ['September 2026', 'October 2026', 'November 2026']);
  assert.deepEqual(L.reportMonths([], [], '2026-11-09'), ['November 2026']);
  // A week spanning two months counts in both, as on the phone.
  assert.deepEqual(L.monthReports(weekly, 'November 2026').map(r => r.reportingWeek), ['Oct 31, 2026 - Nov 6, 2026', 'Nov 7, 2026 - Nov 13, 2026']);
});

test('monthly view: a week over New Year counts in December and the next January, not January of the year before', () => {
  const weeks = [{ reportingWeek: 'Jan 10, 2026 - Jan 16, 2026' }, { reportingWeek: 'Dec 28, 2026 - Jan 3, 2027' }, { reportingWeek: 'Week 52: Dec 26 - Jan 1, 2027' }];
  assert.deepEqual(L.weekMonths('Dec 28, 2026 - Jan 3, 2027'), ['December 2026', 'January 2027']);
  assert.deepEqual(L.weekMonths('Week 52: Dec 26 - Jan 1, 2027'), ['December 2026', 'January 2027']);
  assert.deepEqual(L.weekMonths('Oct 24, 2026 - Oct 30, 2026'), ['October 2026']);
  assert.equal(L.weekMonths('This week'), null);
  assert.deepEqual(L.monthReports(weeks, 'January 2026').map(r => r.reportingWeek), ['Jan 10, 2026 - Jan 16, 2026']);
  assert.equal(L.monthReports(weeks, 'January 2027').length, 2);
  assert.equal(L.monthReports(weeks, 'December 2026').length, 2);
  assert.equal(L.monthReports([{ reportingWeek: 'Oct 24, 2026 - Oct 30, 2026' }], 'Oct 2026').length, 1, 'a short month name still finds its weeks');
  assert.equal(L.monthReports(weeks, 'jan 2027').length, 2, 'a short or lowercase month goes by dates too');
  assert.equal(L.monthReports(weeks, 'Jan 2026').length, 1);
  assert.deepEqual(L.reportMonths(weeks, [], '2027-01-05'), ['January 2026', 'December 2026']);
});

test('revised completion from approved time extensions, the start date as day 1', () => {
  const p = { dateStarted: '2026-01-01', contractDurationDays: 100, completionDateOriginal: '2026-04-10', completionDateRevised: '-' };
  const te = (days, status = 'Approved') => ({ documentName: `Time Extension No. 1 - ${days} Days`, status });
  assert.equal(L.lastDay('2026-01-01', 100), '2026-04-10');
  assert.equal(L.revisedCompletion(p, [te(30)]), '2026-05-10');
  assert.equal(L.revisedCompletion(p, [te(30), te(20, 'Pending')]), '2026-05-10');
  assert.equal(L.revisedCompletion(p, [te(20, 'Pending')]), null);
  assert.equal(L.revisedCompletion({ ...p, dateStarted: '' }, [te(30)]), null);
  assert.equal(L.revisedDurationDays(p, 30), 130);
  assert.equal(L.revisedDurationDays(p, 0), null);
  assert.equal(L.revisedDurationDays({ ...p, completionDateRevised: '2026-04-20' }, 0), 110);
  assert.equal(L.revisedDurationDays({ ...p, completionDateRevised: '2026-04-10' }, 0), null);
});

test('order names: older forms read like new ones; continuances follow their suspension', () => {
  assert.equal(L.orderLabel('Work Suspension No. 1 (Partial)'), 'Partial Work Suspension Order No. 1');
  assert.equal(L.orderLabel('work resumption order no. 2'), 'Work Resumption Order No. 2');
  assert.equal(L.orderLabel('Continuance No. 2 of Work Suspension No. 1 (Partial)'), '2nd Partial Continuance of Work Suspension Order No. 1');
  assert.equal(L.orderLabel('1st Continuance of Work Suspension Order No. 1'), '1st Continuance of Work Suspension Order No. 1');
  assert.equal(L.orderLabel('Time Extension No. 1 - 30 Days'), 'Time Extension No. 1 - 30 Days');
  assert.equal(L.ordinal(11), '11th');
  assert.equal(L.ordinal(22), '22nd');
  const ws = { documentName: 'Partial Work Suspension Order No. 1' };
  const docs = [ws, { documentName: '1st Partial Continuance of Work Suspension Order No. 1' }, { documentName: 'Work Suspension Order No. 2' }];
  assert.equal(L.isSuspension(ws), true);
  assert.equal(L.isSuspension(docs[1]), false);
  assert.deepEqual(L.continuances(ws, docs), [docs[1]]);
  // Key dates: a suspension, its continuances, then its resumption; the rest keep their place.
  const te = { documentName: 'Time Extension No. 1 - 30 Days' }, wr = { documentName: 'Work Resumption Order No. 1' };
  assert.deepEqual(L.chained([te, ws, wr, docs[1], docs[2]]), [te, ws, docs[1], wr, docs[2]]);
});

test('letters: old document letters merged in, newest first; related files leave out orders and letters', () => {
  const docs = [
    { uuid: 'd1', documentName: 'Letter to Contractor No. 1', remarks: 'Reason: Delay | Date Received: 2026-09-01', fileUrl: 'nhafile:x.jpg' },
    { uuid: 'd2', documentName: 'Building permit', status: 'Approved' },
    { uuid: 'd3', documentName: 'Variation Order No. 1 - PHP 5', status: 'Approved' },
  ];
  const merged = L.mergedLetters([{ uuid: 'l1', dateSent: '2026-10-01', subject: 'Manpower' }], docs);
  assert.deepEqual(merged.map(l => l.uuid), ['l1', 'd1']);
  assert.equal(merged[1].subject, 'Letter to Contractor No. 1: Delay');
  assert.equal(merged[1].receivedFileUrl, 'nhafile:x.jpg');
  assert.deepEqual(L.relatedFiles(docs).map(d => d.uuid), ['d2']);
  assert.deepEqual(L.variationLines({ documentName: 'Variation Order No. 1 (Additive) - PHP 5', status: 'Approved', remarks: 'Extra drainage | Date Approved: 2026-03-01' }),
    ['Type: Additive', 'Amount: ₱5.00', 'Date approved: Mar 1, 2026', 'Reason: Extra drainage']);
});

test('lots status: six bands, plans in use only, saleable lots only, latest progress wins', () => {
  assert.deepEqual([0, 1, 25, 26, 50, 51, 75, 76, 99, 100].map(L.lotBand), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5]);
  assert.equal(L.LOT_BANDS.length, 6);
  const plan = (uuid, version, isActive, siteName = '') => ({ type: 'sdp_plans', uuid, version, isActive, siteName });
  const lot = (uuid, planUuid, extra = {}) => ({ type: 'sdp_lots', uuid, _ref_sdpPlanId: planUuid, isActive: 1, blockNumber: '1', lotUse: '', ...extra });
  const prog = (lotUuid, physicalProgress, updatedAt) => ({ type: 'sdp_lot_progress', _ref_sdpLotId: lotUuid, physicalProgress, updatedAt });
  const records = [
    plan('old', 1, 0), plan('new', 2, 1), plan('b', 1, 0, 'Site B'),
    lot('l1', 'new'), lot('l2', 'new'), lot('l3', 'new'), lot('os', 'new', { blockNumber: 'OS' }), lot('road', 'new', { lotUse: 'Road Lot' }),
    lot('gone', 'new', { isActive: 0 }), lot('stale', 'old'), lot('b1', 'b'),
    prog('l1', 10, 1), prog('l1', 100, 2), prog('l2', 30, 1), prog('stale', 50, 1), prog('b1', 80, 1),
  ];
  const s = L.lotSummary(records);
  assert.equal(s.saleable, 4); // l1, l2, l3 and Site B's only (inactive) plan's b1
  assert.deepEqual(s.bands, [1, 0, 1, 0, 1, 1]);
  assert.equal(s.sites, 2);
  assert.deepEqual(L.lotSummary([]), { bands: [0, 0, 0, 0, 0, 0], saleable: 0, sites: 0 });
  const billing = L.billingStatus([{ billingType: 'M1 - Housing unit', units: 3 }, { billingType: 'M1 - Housing unit', units: 1 }], 8);
  assert.deepEqual(billing.map(b => [b.label, b.units, b.share]), [
    ['Land acquisition', 0, '0.00%'], ['Land development', 0, '0.00%'], ['M1 - Housing unit (80%)', 4, '50.00%'], ['M2 - Housing unit (20%)', 0, '0.00%']]);
  assert.equal(L.billingStatus([], 0)[0].share, '-');
  // Land development billed by amount counts as its gross over the amount per lot.
  assert.deepEqual(L.billingStatus([{ billingType: 'Land development', units: 0, unitPrice: 20000, grossAmount: 310000 }, { billingType: 'Land development', units: 2 }], 100)[1],
    { label: 'Land development', units: 17.5, share: '17.50%' });
});

test('print: activities in Saturday-to-Friday order with blank weekdays kept', () => {
  const rows = P.activityRows([
    { day: 'Tuesday', description: 'Rebar', remarks: '' }, { day: 'Saturday', description: 'Survey', remarks: 'Ok' },
    { day: 'Monday - Wednesday', description: 'Excavation', remarks: '' }, { day: 'tuesday', description: 'Forms', remarks: '' },
  ]);
  assert.deepEqual(rows.map(r => r.day), ['Saturday', 'Monday - Wednesday', 'Tuesday', 'Thursday', 'Friday']);
  assert.deepEqual(rows[2].descriptions, ['Rebar', 'Forms']);
  assert.deepEqual(rows[3].descriptions, []);
});

test('print: week documents come from the week only', () => {
  const report = { reportingWeek: 'Oct 24, 2026 - Oct 30, 2026' };
  const docs = P.weekDocuments(report, [{ subject: 'Letter No. 3', dateReceived: '2026-10-27' }, { subject: 'Old', dateReceived: '2026-10-01' }],
    [{ requestType: 'Time Extension', details: '30 days', dateReceived: '2026-10-24', dateRequested: '2026-10-20', datePackaged: '' }]);
  assert.deepEqual(docs, [
    ["Developer's request: Time Extension – 30 days", 'October 24, 2026', 'Received; not yet packaged', 'Requested October 20, 2026'],
    ['Letter No. 3', 'October 27, 2026', 'Letter issued', 'Received October 27, 2026'],
  ]);
  assert.deepEqual(P.weekDocuments({ reportingWeek: 'odd' }, [], []), []);
});

test('print: the weekly form has every section, escapes text, and marks orders for approval', () => {
  const project = { name: 'Phase <1>', location: 'Pandi', contractor: 'ABC', implementingOffice: 'NHA Bulacan', scopeOfWork: '[{"name":"Land development","amount":100}]',
    contractCostOriginal: 0, contractDurationDays: 100, dateStarted: '2026-01-01', completionDateOriginal: '2026-04-10', completionDateRevised: '-' };
  const docs = [{ documentName: 'Time Extension No. 1 - 30 Days', status: 'Approved' }, { documentName: 'Time Extension No. 2 - 10 Days', status: 'Pending' }];
  const report = { reportingWeek: 'Week 2: Jan 3 - Jan 9, 2026', daysElapsed: 9, remainingDays: 121, targetAccomplishmentPct: 5, actualAccomplishmentPct: 4.5,
    manpowerJson: '[{"designation":"Mason","count":4}]', equipmentJson: '[{"description":"Mixer","count":1,"status":"Idle"}]',
    activitiesJson: '[]', issuesJson: '[{"description":"Rain","actionTaken":"Pumped","actionBy":"Contractor/Developer"},{"description":"ROW","actionTaken":"Met owners"}]', accomplishmentItemsJson: '[]', _weather: [{ date: '2026-01-05', dayOfWeek: 'Monday', hourlyConditionsCsv: 'RAINY' }] };
  const html = P.weeklyReportHtml({ project, report, docs, letters: [], requests: [], photos: [['https://x/p.jpg', 'Footings']],
    signatories: P.weeklySignatories(project, { name: 'Juan Dela Cruz' }), banner: 'blue-book-header.png' });
  for (const s of ['I. BASIC INFORMATION', 'II. DAILY WEATHER CHART', 'III. MANPOWER', 'V. ACTIVITIES OF THE WEEK', 'VI. ISSUES', 'VII. WEEKLY ACCOMPLISHMENT STATUS',
    'VIII. DOCUMENTS ISSUED', 'IX. ATTACHED PHOTOS', 'For the Week of Jan 3 - Jan 9, 2026', 'Phase &lt;1&gt;', 'No. 1: 30 c.d.<br>No. 2: 10 c.d. (for approval)',
    'May 10, 2026', 'JUAN DELA CRUZ', 'Principal Engineer A', 'Checked and Reviewed by', "<img src='https://x/p.jpg'", 'Php 100.00', 'fill=\'#3B82F6\'']) {
    assert.ok(html.includes(s), s);
  }
  assert.equal((html.match(/&#10003;/g) || []).length, 1); // the Idle mixer
  // Each issue's action under who took it; a blank "action by" is the Implementing Office's.
  assert.ok(html.includes('<th>IMPLEMENTING OFFICE</th><th>CONTRACTOR/DEVELOPER</th>'));
  assert.ok(html.includes('<td>1. Rain</td><td></td><td>Pumped</td>'));
  assert.ok(html.includes('<td>2. ROW</td><td>Met owners</td><td></td>'));
  assert.ok(!html.includes('<1>'));
  // No approved variation order: the revised cost is N/A; the approved extension gives the revised date.
  assert.ok(html.includes("CONTRACT COST (REVISED)</td><td class='nw'>N/A</td>"));
  assert.ok(!html.includes("REVISED COMPLETION DATE</td><td>N/A</td>"));
  // No approved extension: N/A; an approved variation order: its revised cost. Activities keep the lines as typed.
  const plain = P.weeklyReportHtml({ project, report: { ...report, activitiesJson: '[{"day":"Saturday - Friday","description":"Housing units\\nRoad Lot 8"}]' },
    docs: [{ documentName: 'Variation Order No. 1 - PHP 50.00', status: 'Approved' }], letters: [], requests: [], photos: [], signatories: {}, banner: '' });
  assert.ok(plain.includes("REVISED COMPLETION DATE</td><td>N/A</td>"));
  assert.ok(plain.includes("CONTRACT COST (REVISED)</td><td class='nw'>Php 150.00</td>"));
  assert.ok(plain.includes('<td>Housing units<br>Road Lot 8</td>'));
  // Section VII has only its items' rows: no empty rows before the grand total.
  const vii = P.weeklyReportHtml({ project, report: { ...report, accomplishmentItemsJson: '[{"itemDescription":"Land Development","weightPct":100,"targetPct":40,"actualPct":35}]' },
    docs, letters: [], requests: [], photos: [], signatories: {}, banner: '' });
  assert.match(vii, /<td>Housing Construction<\/td>(<td class='n'>[^<]*<\/td>){3}<\/tr>\s*<tr class='tot'><td>GRAND TOTAL/);
  assert.equal(P.peso(1234.5), 'Php 1,234.50');
  assert.equal(P.longDate('2026-10-24'), 'October 24, 2026');
  assert.equal(P.longDate('soon'), 'soon');
});

test('print: monthly form pieces read months, orders, weather and signatories like the phone', () => {
  assert.equal(P.monthKey('September 2026'), '2026-09');
  assert.equal(P.monthKey(' july 2026 '), '2026-07');
  assert.equal(P.monthKey('Sept 2026'), null);
  assert.equal(P.monthName('2026-09'), 'September 2026');


  const { suspensions, variations } = P.ordersOf([
    { documentName: 'Work Suspension Order No. 1', status: 'Approved', remarks: 'Duration: 90 Days | Effectivity: 2026-08-24 | Reason: Rain' },
    { documentName: 'Variation Order No. 1 - PHP 1,500,000.00', status: 'Pending', remarks: 'Reason: Added road' },
    { documentName: 'Variation Order No. 2 (Deductive)', status: 'Approved' },
  ]);
  assert.deepEqual(suspensions, [{ label: 'Work Suspension Order No. 1', value: '90 calendar days – August 24, 2026 to November 21, 2026', reason: 'Rain', status: '' }]);
  // Cut short by its resumption order, the form prints the days it ran.
  assert.equal(P.ordersOf([{ documentName: 'Work Suspension Order No. 1', status: 'Approved', remarks: 'Duration: 90 Days | Effectivity: 2026-08-24 | Reason: Rain' },
    { documentName: 'Work Resumption Order No. 1', status: 'Approved', remarks: 'Effectivity: 2026-09-03' }]).suspensions[0].value, '10 calendar days – August 24, 2026 to September 2, 2026');
  assert.deepEqual(variations, [
    { label: 'Variation Order No. 1', value: 'Php 1,500,000.00', reason: 'Added road', status: '(for approval)' },
    { label: 'Variation Order No. 2', value: '', reason: '', status: '' }]);

  const s = P.monthlySignatories({ preparedByName: 'Ana', implementingOffice: 'NHA Bulacan' }, {});
  assert.equal(s.preparedName, 'Ana');
  assert.equal(s.checkedPosition, 'District Manager');
  assert.equal(s.checkedOffice, 'NHA Bulacan');
  assert.equal(s.notedPosition, 'Regional Manager');
  assert.equal(s.notedOffice, 'Region 3 Office');
});

test('print: the monthly form has every section and the month\'s figures', () => {
  const project = { name: 'Phase 1', contractDurationDays: 100, dateStarted: '2026-07-15', completionDateOriginal: '2026-10-22', scopeOfWork: 'Roads' };
  const docs = [{ documentName: 'Time Extension No. 1 - 30 Days', status: 'Approved', remarks: 'Reason: Rain' }];
  const weeks = [
    { reportingWeek: 'Sep 5, 2026 - Sep 11, 2026', targetAccomplishmentPct: 10, actualAccomplishmentPct: 8, accomplishmentItemsJson: '[]' },
    { reportingWeek: 'Sep 26, 2026 - Oct 2, 2026', targetAccomplishmentPct: 20, actualAccomplishmentPct: 18,
      accomplishmentItemsJson: '[{"itemDescription":"Roads","weightPct":100,"targetPct":20,"actualPct":18}]' },
  ];
  const html = P.monthlyReportHtml({
    project, month: '2026-09', weeks, docs, banner: '',
    payments: [{ name: '1st billing', date: '2026-09-30', grossAmount: 1000, balanceAmount: 9000, percentage: 10, balancePercentage: 90 },
      { name: 'Next', date: '2026-10-01', grossAmount: 1 }],
    issues: [{ description: 'Flooding', date: '2026-09-04', actionTaken: 'Pumped', actionBy: 'Contractor/Developer' }, { description: 'Old', date: '2026-08-01' }],
    weather: [{ date: '2026-09-02', hourlyConditionsCsv: 'FAIR' }], saved: { recommendations: 'Add crews\nWork Sundays' },
    signatories: P.monthlySignatories(project, { name: 'Juan' }),
  });
  for (const x of ['For the Month of September 2026', 'II. PROJECT STATUS', 'III. STATUS OF PAYMENT', 'IV. CONTRACT SCHEDULE STATUS',
    'V. SUMMARY OF UNWORKABLE DAYS', 'VI. STATUS OF SUBMISSION', 'VII. ISSUES / CONCERNS', 'VIII. RECOMMENDATIONS',
    '<td>Land Development</td><td class=\'n\'>100.00%</td><td class=\'n\'>20.00%</td><td class=\'n\'>18.00%</td><td class=\'n\'>18.00%</td>',
    '1. 1st billing', 'Php 1,000.00', 'Php 9,000.00 (90.00%)', '130 c.d.', 'November 21, 2026',
    "<td class='c'>3</td><td>September 2026</td>", '1. Flooding', 'September 4, 2026</td><td></td><td>Pumped</td>',
    'Add crews<br>Work Sundays', 'Checked by:', 'JUAN', 'on or before end of each month']) {
    assert.ok(html.includes(x), x);
  }
  assert.ok(!html.includes('Next') && !html.includes('Old'), 'October billing and August issue are left out');
  assert.ok(html.includes('<td>None</td>'), 'no variation or suspension orders');
  assert.ok(html.includes("<tr class='tot'><td colspan='3'>GRAND TOTAL</td><td class='n'>Php 1,000.00</td><td class='n'>10.00%</td><td class='n'>Php 9,000.00 (90.00%)</td></tr>"), 'payment grand total');
});

test('print: section V counts only the days the contractor declared, each contract month, with the month\'s remark', () => {
  const project = { dateStarted: '2026-11-01', contractDurationDays: 100,
    barChartJson: JSON.stringify([{ effective: '2026-11-01', items: [{ name: 'A', amount: 600, bars: [[1, 30]] }, { name: 'B', amount: 400, bars: [[1, 10]] }] }]) };
  const declarations = [{ month: '2026-11', updatedAt: 1, declaredDaysJson: '[{"date":"2026-11-03","reason":"RAIN"},{"date":"2026-11-12","reason":"RAIN"},{"date":"2026-11-20","reason":"HEAT"}]' }];
  const print = month => P.monthlyReportHtml({ project, month, weeks: [], docs: [], payments: [], issues: [], saved: {}, banner: '', signatories: P.monthlySignatories(project, {}), declarations });
  const november = print('2026-11');
  assert.ok(november.includes("<th>NO. OF WORKABLE DAYS</th><th>NO. OF UNWORKABLE DAYS</th><th>% OF PLANNED WORK</th></tr>"));
  assert.ok(!november.includes('DECLARED BY CONTRACTOR'));
  assert.ok(november.includes("<td class='c'>1</td><td>November 2026</td><td class='n'>27</td><td class='n'>3</td><td class='n'>10.00%</td>"), november);
  assert.ok(november.includes('Remark: The contractor declared 3 unworkable days for November 2026: Nov 3 (rain), Nov 12 (rain), Nov 20 (heat index), carrying 10.00% of planned work.'));
  const december = print('2026-12');
  assert.ok(december.includes("<td class='c'>2</td><td>December 2026</td><td class='n'>31</td><td class='n'>0</td><td class='n'>0.00%</td>"));
  assert.ok(december.includes("<td colspan='2'>GRAND TOTAL</td><td class='n'>58</td><td class='n'>3</td><td class='n'>10.00%</td>"));
  assert.ok(december.includes('Remark: The contractor declared no unworkable days for December 2026.'));
});

test('print: monthly balances follow the contract cost in date order, not the order the billings were entered', () => {
  const project = { name: 'Phase 1', contractCostOriginal: 10000000, scopeOfWork: 'Roads' };
  // November's billing was entered first, so October's saved balance also took it off.
  const payments = [
    { name: 'October billing', date: '2026-10-15', grossAmount: 1000000, percentage: 10, balanceAmount: 7000000, balancePercentage: 70 },
    { name: 'November billing', date: '2026-11-15', grossAmount: 2000000, percentage: 20, balanceAmount: 8000000, balancePercentage: 80 },
  ];
  const print = month => P.monthlyReportHtml({ project, month, weeks: [], docs: [], payments, issues: [], weather: [], saved: {}, banner: '',
    signatories: P.monthlySignatories(project, { name: 'Juan' }) });
  const october = print('2026-10'), november = print('2026-11');
  assert.ok(october.includes('Php 9,000,000.00 (90.00%)'), 'October leaves 90%');
  assert.ok(!october.includes('Php 7,000,000.00'), 'not the saved balance');
  assert.ok(november.includes("<td class='n'>Php 7,000,000.00 (70.00%)</td></tr></table>"), 'November ends at 70%');
});

test('print: extensions read either name style; one for approval does not move the schedule', () => {
  const docs = [{ documentName: 'Time Extension No. 1 (30 days)', status: 'Pending' }, { documentName: 'Time Extension No. 2 - 30 Days', status: 'Approved' }];
  assert.deepEqual(P.extensionsOf(docs).map(e => [e.no, e.days, e.status]), [['1', 30, '(for approval)'], ['2', 30, '']]);
  const html = P.monthlyReportHtml({ project: { contractDurationDays: 540, dateStarted: '2026-01-05' }, month: '2026-09', weeks: [], payments: [], issues: [],
    docs, weather: [], signatories: P.monthlySignatories({}, {}), banner: '' });
  assert.ok(html.includes("<td class='c'>1</td><td class='n'>30</td><td class='n'></td><td></td><td></td><td></td><td>(for approval)</td>"));
  assert.ok(html.includes("<td class='c'>2</td><td class='n'>30</td><td class='n'>570 c.d.</td>") && html.includes('July 28, 2027'));
  assert.ok(!html.includes('No weather logged'));
  assert.ok(html.includes("<td class='nw'>Php 0.00</td>"), 'contract costs stay on one line');
  assert.ok(html.includes("<td colspan='3'>GRAND TOTAL</td><td class='n'>Php 0.00</td><td class='n'>0.00%</td><td class='n'></td>"), 'no billings: zero totals');
});

test('lots: sites, labels, KPIs, filters, colours and blocks read like the phone', () => {
  const rec = (type, o) => ({ type, uuid: o.uuid || `${type}-${Math.random()}`, ...o });
  const records = [
    rec('sdp_plans', { uuid: 'old', version: 1, isActive: 0, uploadedDate: '2026-01-01', siteName: '' }),
    rec('sdp_plans', { uuid: 'p1', version: 2, isActive: 1, uploadedDate: '2026-02-01', siteName: '' }),
    rec('sdp_plans', { uuid: 'p2', version: 1, isActive: 0, uploadedDate: '2026-03-01', siteName: 'Phase 2' }),
    rec('sdp_lots', { uuid: 'a', _ref_sdpPlanId: 'p1', blockNumber: '10', lotNumber: '2', housingUnitNumber: 'U-7' }),
    rec('sdp_lots', { uuid: 'b', _ref_sdpPlanId: 'p1', blockNumber: '2', lotNumber: '10' }),
    rec('sdp_lots', { uuid: 'c', _ref_sdpPlanId: 'p1', blockNumber: '2', lotNumber: '9' }),
    rec('sdp_lots', { uuid: 'r', _ref_sdpPlanId: 'p1', blockNumber: 'RL', lotNumber: '1', lotUse: 'Road Lot' }),
    rec('sdp_lots', { uuid: 'o', _ref_sdpPlanId: 'p1', blockNumber: 'OS', lotNumber: '1' }),
    rec('sdp_lots', { uuid: 'u', _ref_sdpPlanId: 'p1', blockNumber: '', lotNumber: '' }),
    rec('sdp_lots', { uuid: 'x', _ref_sdpPlanId: 'p1', blockNumber: '2', lotNumber: '1', isActive: 0 }),
    rec('sdp_lots', { uuid: 'q', _ref_sdpPlanId: 'old', blockNumber: '1', lotNumber: '1' }),
    rec('sdp_lots', { uuid: 'z', _ref_sdpPlanId: 'p2', blockNumber: '1', lotNumber: '1' }),
    rec('sdp_lot_progress', { _ref_sdpLotId: 'a', physicalProgress: 10, updatedAt: 1 }),
    rec('sdp_lot_progress', { _ref_sdpLotId: 'a', physicalProgress: 100, billingStatus: 'BILLED', m2BillingStatus: 'BILLED', updatedAt: 2 }),
    rec('sdp_lot_progress', { _ref_sdpLotId: 'b', physicalProgress: 30, billingStatus: 'BILLED' }),
    rec('sdp_lot_progress', { _ref_sdpLotId: 'r', physicalProgress: 50 }),
  ];
  const sites = L.sdpSites(records);
  assert.deepEqual(sites.map(s => [s.site, s.plan.uuid, s.lots.length]), [['', 'p1', 6], ['Phase 2', 'p2', 1]]);
  const lots = sites[0].lots, by = id => lots.find(l => l.uuid === id);
  assert.deepEqual(['a', 'r', 'o', 'u'].map(id => L.lotLabel(by(id))), ['Block 10 Lot 2', 'Road Lot 1', 'Block OS Lot 1', 'Unassigned lot']);
  assert.equal(L.lotProgress(by('a')), 100); // the latest progress row
  assert.equal(L.lotBillingLabel(by('a').progress), 'M1 + M2 BILLED (100%)');
  assert.equal(L.lotBillingLabel(null), 'NOT BILLED');
  assert.deepEqual(L.lotStats(lots), { total: 4, m1: 2, m2: 1, notBilled: 2, completed: 1, avg: 32.5 });
  const all = { query: '', band: 'ALL', billing: 'ALL', completion: 'ALL' };
  const ids = f => lots.filter(l => L.lotMatches(l, { ...all, ...f })).map(l => l.uuid);
  assert.deepEqual(ids({ query: 'b2-l1' }), ['b']);
  assert.deepEqual(ids({ query: 'u-7' }), ['a']);
  assert.deepEqual(ids({ query: 'unassigned' }), ['u']);
  assert.deepEqual(ids({ billing: 'NOT BILLED', band: 'Not yet started' }), ['c', 'o', 'u']);
  assert.deepEqual(ids({ completion: 'COMPLETED' }), ['a']);
  assert.deepEqual(['a', 'b', 'c', 'r', 'o'].map(id => L.lotColour(by(id))), ['lot-5', 'lot-2', 'lot-0', 'lot-3', 'lot-n']);
  assert.deepEqual([0, 30, 100].map(L.roadState), [0, 1, 2]);
});

test('waiting orders: one alert per Documents chip, each with that chip\'s count', () => {
  const docs = [
    { documentName: 'Time Extension No. 1', status: 'Pending' },
    { documentName: 'Work Suspension Order No. 1', status: 'For review' },
    { documentName: 'Work Resumption Order No. 1', status: '' },
    { documentName: 'Variation Order No. 1', status: 'Approved' },
  ];
  const flag = { kind: 'waiting', level: 'warning', message: '3 orders waiting approval' };
  const alerts = L.waitingAlerts(flag, docs);
  assert.deepEqual(alerts.map(a => [a.message, L.flagTarget(a, docs).chip]), [
    ['2 suspension or resumption orders waiting approval', 'Suspension / Resumption'],
    ['1 time extension waiting approval', 'Time Extensions'],
  ]);
  // Each alert's count is its chip's count.
  const counts = L.chipCounts(docs);
  for (const a of alerts) assert.equal(Number(a.message.split(' ')[0]), counts[a.chip]);
  // All under one chip: the flag stays as it is.
  assert.deepEqual(L.waitingAlerts(flag, docs.slice(1, 3)), [flag]);
});

test('issues: overdue and the search and filter chips read like the phone', () => {
  const today = '2026-11-09';
  const a = { description: 'Right-of-way at Block 3', status: 'Pending', isCritical: 1, targetDate: '2026-11-01', loggedBy: 'Engr. Cruz' };
  const b = { description: 'Late delivery', actionTaken: 'Wrote the supplier', status: 'Resolved', isCritical: 0, targetDate: '2026-10-01' };
  const c = { description: 'Drainage', remarks: 'Await rain', status: 'Open', isCritical: 0, targetDate: '2026-12-01' };
  assert.deepEqual([a, b, c].map(i => L.isOverdueIssue(i, today)), [true, false, false]);
  // An issue approved before the statuses were Pending / Resolved is settled: not overdue, filed under Resolved.
  const old = { description: 'Old', status: 'Approved', targetDate: '2026-10-01' };
  assert.equal(L.isOverdueIssue(old, today), false);
  // Any unresolved issue past its target is overdue, not only one saved as Pending (isOverdue on the phone).
  assert.deepEqual(['Open', '', undefined].map(status => L.isOverdueIssue({ status, targetDate: '2026-11-01' }, today)), [true, true, true]);
  assert.deepEqual(['Resolved', 'Pending', 'Overdue'].map(f => L.issueMatches(old, '', f, today)), [true, false, false]);
  assert.equal(L.isOverdueIssue({ ...a, targetDate: 'Nov 1' }, today), false); // not a date
  const ids = (q, f) => [a, b, c].filter(i => L.issueMatches(i, q, f, today)).map(i => i.description[0]);
  assert.deepEqual(ids('', 'All'), ['R', 'L', 'D']);
  assert.deepEqual(ids('', 'Critical'), ['R']);
  assert.deepEqual(ids('', 'Pending'), ['R', 'D']);
  assert.deepEqual(ids('', 'Overdue'), ['R']);
  assert.deepEqual(ids('', 'Resolved'), ['L']);
  assert.deepEqual(ids('SUPPLIER', 'All'), ['L']);
  assert.deepEqual(ids('cruz', 'All'), ['R']);
  assert.deepEqual(ids('rain', 'Pending'), ['D']);
});

test('weather: the 7 days of a report, the logged months and month lengths read like the phone', () => {
  assert.deepEqual(L.weekDays('Oct 31, 2026 - Nov 6, 2026'), ['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
  assert.equal(L.weekDays('Week 30: July 20 - July 26, 2026')[0], '2026-07-20');
  assert.deepEqual(L.weekDays('sometime'), []);
  assert.deepEqual(L.weatherMonths([{ date: '2026-10-31' }, { date: '2026-11-02' }, { date: '2026-10-01' }, { date: '' }]), ['2026-11', '2026-10']);
  assert.deepEqual(['2026-02', '2028-02', '2026-11', '2026-12'].map(L.daysInMonth), [28, 29, 30, 31]);
  assert.match(P.weatherClock(null, 7), />7<\/text><\/svg>/); // a day with no log still shows its number
  assert.doesNotMatch(P.weatherClock(null), /font-weight='bold'/);
  assert.match(P.weatherClock({ date: '2026-11-05', hourlyConditionsCsv: '' }), />5<\/text><\/svg>/);
});

test('audit log: who sees it, the search and filter chips, and the badges read like the phone', () => {
  assert.deepEqual(['SUPER_ADMIN', 'ENGINEER_ADMIN', 'FIELD_ENGINEER', 'VIEWER', 'SUPER_VIEWER', undefined].map(role => L.canViewAuditLogs({ role })),
    [true, true, true, false, false, false]);
  const logs = [
    { actionType: 'Weekly Report Creation', user: 'Engr. Cruz', device: 'samsung SM-A155F', details: 'Week 3' },
    { actionType: 'Project Edit', user: 'Admin', oldValue: '41.25%', newValue: '45%' },
    { actionType: 'Database Backup', user: 'Admin' },
    { actionType: 'User Login', user: 'Engr. Cruz' },
  ];
  const ids = (q, f) => logs.filter(l => L.auditMatches(l, q, f)).map(l => logs.indexOf(l));
  assert.deepEqual(ids('', 'All'), [0, 1, 2, 3]);
  assert.deepEqual(ids('', 'Report'), [0]);
  assert.deepEqual(ids('', 'Project'), [1]);
  assert.deepEqual(ids('', 'User'), [3]);
  assert.deepEqual(ids('', 'Backup/Restore/Migration'), [2]);
  assert.deepEqual(ids('SM-A155', 'All'), [0]);
  assert.deepEqual(ids('45%', 'All'), [1]);
  assert.deepEqual(ids('cruz', 'Report'), [0]);
  assert.deepEqual(logs.map(l => L.auditBadge(l.actionType)), [['ok', 'add_circle'], ['link', 'edit'], ['watch', 'cloud_upload'], ['neutral', 'login']]);
  assert.deepEqual(L.auditBadge('Something else'), ['link', 'info']);
});

test('status of construction: frames, polygons, colours, summary and the form read like the phone', () => {
  assert.deepEqual(L.parseFrame('0.1, 0.2,0.9,0.8'), [0.1, 0.2, 0.9, 0.8]);
  assert.equal(L.parseFrame(''), null);
  assert.equal(L.parseFrame('0.5,0.2,0.4,0.8'), null); // not a box
  assert.equal(L.parseFrame('0,0,1.2,1'), null); // off the page
  assert.deepEqual(L.frameAround([[[0.5, 0.5], [0.6, 0.7]], [[0.01, 0.2]]]).map(x => +x.toFixed(2)), [0, 0.17, 0.63, 0.73]);
  assert.equal(L.frameAround([]), null);
  assert.deepEqual(L.lotPolygon({ polygonNormalizedJson: '[[0.1,0.2],[0.3,0.4]]' }), [[0.1, 0.2], [0.3, 0.4]]);
  assert.deepEqual(L.lotPolygon({ polygonNormalizedJson: 'oops' }), []);
  const lot = (use, p) => ({ lotUse: use, blockNumber: '1', lotNumber: '1', progress: { physicalProgress: p } });
  const lots = [lot('Saleable', 0), lot('Saleable', 30), lot('Saleable', 100), lot('Road Lot', 50), lot('Road Lot', 100), lot('Open Space', 0)];
  assert.deepEqual(lots.map(L.lotPrintHex), ['#B91C1C', '#EA580C', '#15803D', '#CA8A04', '#15803D', '#6B6B6B']);
  const one = L.sdpSummary(lots);
  assert.deepEqual(one, { bands: [1, 0, 1, 0, 0, 1], saleable: 3, roads: [0, 1, 1] });
  const project = { name: 'Sample <Homes>', location: 'Malolos' };
  const single = P.sdpPlanHtml({ project, sheets: [{ site: '', image: 'data:image/png;base64,AA', summary: one }], asOf: '2026-11-09', banner: 'b.png', landscape: false });
  assert.match(single, /STATUS OF CONSTRUCTION/);
  assert.match(single, /Sample &lt;Homes&gt;, Malolos &#183; as of November 9, 2026/);
  assert.match(single, /<th class='sub'>Units<\/th>/);
  assert.match(single, /Total units<\/td><td class='n'>3<\/td>/);
  assert.doesNotMatch(single, /max-height/); // one portrait plan fills the page
  const two = P.sdpPlanHtml({ project, sheets: [{ site: '', image: 'x', summary: one }, { site: 'Phase 2', image: 'y', summary: one }], asOf: '2026-11-09', landscape: true });
  assert.match(two, /class='plan multi row'/);
  assert.match(two, /<th class='sub'>Main site<\/th><th class='sub'>Phase 2<\/th><th class='sub'>Total<\/th>/);
  assert.match(two, /Total units<\/td><td class='n'>3<\/td><td class='n'>3<\/td><td class='n'>6<\/td>/);
  assert.match(two, /max-height:151mm/);
});

test('project profile: orders listed under their headings, revised cost only after an approved variation order', () => {
  const project = { name: 'P', contractCostOriginal: 1000, contractDurationDays: 100, actualAccomplishment: 40, targetAccomplishment: 45, status: 'Behind Schedule' };
  const preparer = { name: 'Juan', title: 'Engineer', office: 'Bulacan District Office' };
  const html = docs => P.projectProfileHtml({ project, docs, preparer, asOf: '2026-11-10' });
  const plain = html([]);
  assert.match(plain, /Contract Suspension\/s<\/td><td class='pc'>:<\/td><td>None/);
  assert.match(plain, /Revised Contract Cost<\/td><td class='pc'>:<\/td><td><\/td>/);
  assert.match(plain, /% Delay\/Advance<\/td><td class='pc'>:<\/td><td>-5.00%/);
  assert.match(plain, /<b>JUAN<\/b>/);
  const vo = html([{ documentName: 'Variation Order No. 1 - PHP 500', status: 'Approved', remarks: 'Reason: More units' }]);
  assert.match(vo, /Variation Order No. 1<\/td><td class='pc'>:<\/td><td>Php 500.00<br>\(More units\)/);
  assert.match(vo, /Revised Contract Cost<\/td><td class='pc'>:<\/td><td>Php 1,500.00/);
  assert.match(html([{ documentName: 'Work Suspension Order No. 1', status: 'Approved', remarks: 'Effectivity: 2026-05-26 | Duration: 90 days | End: 2026-08-23 | Reason: EO 110' }]),
    /Work Suspension Order No. 1<\/td><td class='pc'>:<\/td><td>90 calendar days<br>May 26, 2026 to August 23, 2026<br>\(EO 110\)/);
  // Whatever order the cloud gives them in, suspensions and resumptions list by date, time extensions and variation orders by number.
  const s = (documentName, remarks) => ({ documentName, status: 'Approved', remarks });
  const mixed = html([s('2nd Continuance of Work Suspension Order No. 1', 'Duration: 10 Days | Effectivity: 2026-03-01'), s('Work Suspension Order No. 1', 'Duration: 31 Days | Effectivity: 2026-01-01'),
    s('1st Continuance of Work Suspension Order No. 1', 'Duration: 28 Days | Effectivity: 2026-02-01'), s('Work Suspension Order No. 2', 'Duration: 5 Days'),
    s('Work Resumption Order No. 1', 'Effectivity: 2026-03-11'), s('Partial Work Resumption Order No. 1', 'Effectivity: 2026-02-10'),
    s('Time Extension No. 2 - 30 Days', ''), s('Time Extension No. 1 - 69 Days', ''), s('Variation Order No. 2 (Deductive)', ''), s('Variation Order No. 1 - PHP 500', '')]);
  const at = text => { const i = mixed.indexOf(text); assert.ok(i >= 0, text); return i; };
  const listed = ['>Work Suspension Order No. 1<', '>1st Continuance of', '>2nd Continuance of', '>Work Suspension Order No. 2<', '>Partial Work Resumption Order No. 1<', '>Work Resumption Order No. 1<',
    '>Time Extension No. 1<', '>Time Extension No. 2<', '>Variation Order No. 1<', '>Variation Order No. 2<'].map(at);
  assert.deepEqual(listed, [...listed].sort((a, b) => a - b));
  // Resumed halfway, the profile gives the days it ran, not the 90 approved.
  assert.match(html([{ documentName: 'Work Suspension Order No. 1', status: 'Approved', remarks: 'Effectivity: 2026-05-26 | Duration: 90 days | End: 2026-08-23 | Reason: EO 110' },
    { documentName: 'Work Resumption Order No. 1', status: 'Approved', remarks: 'Effectivity: 2026-07-10' }]),
  /Work Suspension Order No. 1<\/td><td class='pc'>:<\/td><td>45 calendar days<br>May 26, 2026 to July 9, 2026<br>\(EO 110\)/);
  assert.match(html([{ documentName: 'Work Resumption Order No. 1', status: 'Pending', remarks: 'Effectivity: 2026-08-16' }]),
    /Work Resumption Order No. 1<\/td><td class='pc'>:<\/td><td>August 16, 2026 \(for approval\)/);
  // A community facility has no beneficiaries, land area or units rows, even with values saved from when it was housing.
  const housingRows = /Projected Beneficiaries|Land Area|Number of Units/;
  assert.match(plain, housingRows);
  const facility = P.projectProfileHtml({ project: { ...project, projectType: 'Community Facility', landArea: '5 Hectares', numberOfUnits: '400', projectedBeneficiaries: 'ISFs' }, docs: [], preparer, asOf: '2026-11-10' });
  assert.doesNotMatch(facility, housingRows);
  assert.match(facility, /Date Commenced.*Original Contract Amount/s);
});

test('billing abstract: each line as quantity, amount and share before, in this billing and to date, with subtotals and the grand total', () => {
  const project = { name: 'P', contractDurationDays: 360, dateStarted: '2025-01-06', completionDateOriginal: '2025-12-31', targetAccomplishment: 12 };
  // The uploaded abstract gives the part amounts; the billing of March 15 is after its As-of date, so it is not in "previous".
  const abstract = { asOf: '2025-03-14', overallPct: 10.73, equivUnits: 100, rowsJson: JSON.stringify([{ kind: 'part', name: 'LAND ACQUISITION COST' }, { kind: 'subtotal', amount: 1000000, equiv: [1, 2, 3] },
    { kind: 'part', name: 'LAND DEVELOPMENT' }, { kind: 'subtotal', amount: 2000000 }, { kind: 'part', name: 'HOUSING CONSTRUCTION' }, { kind: 'subtotal', amount: 7000000 }]) };
  const payments = [{ uuid: 'a', billingType: 'Land acquisition', grossAmount: 400000, date: '2025-02-01' }, { uuid: 'adv', billingType: '', grossAmount: 1500000, date: '2025-02-02' },
    { uuid: 'late', billingType: 'Land development', grossAmount: 99, date: '2025-03-15' }];
  const signatories = P.billingSignatories({ ...project, billingPreparedByName: 'Pedro Santos', billingPreparedByPosition: 'General Manager', billingPreparedByOffice: 'PS Builders',
    billingReviewedByName: 'Rosa Diaz', checkedByName: 'Not Shown', notedByName: 'Lina Cruz' }, { name: 'Juan' });
  const sheet = period => P.billingAbstractHtml({ project, docs: [], payments, abstract, period, units: 100, signatories });
  const html = sheet({ covered: ' February 1 - 28, 2025 ', lots: 0, development: 15.5, m1: 0, m2: 0 });
  const row = (...cells) => new RegExp(cells.map(c => `>${c.replace(/[.()%]/g, '\\$&')}</td>`).join('<td[^>]*'));
  assert.match(html, /<h1>SUMMARY OF WORK ACCOMPLISHED<\/h1>\s*<div class='period'>Period covered: February 1 - 28, 2025<\/div>/);
  assert.match(sheet({ covered: ' ', lots: 0, development: 0, m1: 0, m2: 0 }), /<div class='period'>As of March 14, 2025<\/div>/); // no period typed
  assert.ok(!/equivalent/i.test(html)); // the billing format has no equivalent-units columns
  // Land acquisition: 40 of 100 lots billed before, nothing in this billing.
  assert.match(html, row('1', 'LAND ACQUISITION COST', '100.00', 'LOT', '10,000.00', '1,000,000.00', '40.00', '400,000.00', '40.00%', '0.00', '0.00', '0.00%', '40.00', '400,000.00', '40.00%'));
  // Land development is typed in lots, as land acquisition is: 15.5 lots at 20,000 a lot are 310,000.
  assert.match(html, row('2', 'LAND DEVELOPMENT', '100.00', 'LOT', '20,000.00', '2,000,000.00', '0.00', '0.00', '0.00%', '15.50', '310,000.00', '15.50%', '15.50', '310,000.00', '15.50%'));
  assert.match(html, row('3.1', 'MILESTONE 1 (80%)', '100.00', 'UNIT', '56,000.00', '5,600,000.00'));
  // Typed quantities become amounts: 2 units at Milestone 2 are 28,000.
  // A billing of housing construction alone is an abstract of milestones; with lots typed too it stays a summary of work.
  assert.match(sheet({ covered: '', lots: 0, development: 0, m1: 0, m2: 2 }), /<h1>ABSTRACT OF MILESTONE ACCOMPLISHMENT<\/h1>/);
  assert.match(sheet({ covered: '', lots: 1, development: 0, m1: 3, m2: 0 }), /<h1>SUMMARY OF WORK ACCOMPLISHED<\/h1>/);
  assert.match(sheet({ covered: '', lots: 0, development: 0, m1: 0, m2: 2 }), row('3.2', 'MILESTONE 2 (20%)', '100.00', 'UNIT', '14,000.00', '1,400,000.00', '0.00', '0.00', '0.00%', '2.00', '28,000.00', '2.00%'));
  assert.match(html, row('Subtotal (Housing Construction)', '', '', '70,000.00', '7,000,000.00'));
  // The advance payment has no type, so it is not in the abstract: 710,000 of 10,000,000 billed to date.
  assert.match(html, row('GRAND TOTAL', '', '', '100,000.00', '10,000,000.00', '', '400,000.00', '4.00%', '', '310,000.00', '3.10%', '', '710,000.00', '7.10%'));
  // One blank line between the contract cost and the target.
  assert.match(html, /CONTRACT COST<\/td>.*<\/tr>\s*<tr><td colspan='5'>&nbsp;<\/td><\/tr>\s*<tr><td class='pl'>TARGET ACCOMPLISHMENT/);
  assert.match(html, /TARGET ACCOMPLISHMENT<\/td><td class='pc'>:<\/td><td>12.00%/);
  assert.ok(!html.includes('BALANCE')); // the printed billing abstract has no BALANCE columns either
  assert.ok(html.includes(">400,000.00</td><td class='n'>40.00%</td></tr>")); // a line ends at its to date
  assert.ok(html.includes(">710,000.00</td><td class='n'>7.10%</td></tr>")); // and so does the grand total
  // The actual is the abstract's own, as on Print abstract, not the 7.10% billed to date.
  assert.match(html, /ACTUAL ACCOMPLISHMENT<\/td><td class='pc'>:<\/td><td>10.73%/);
  assert.match(html, /ADVANCE\/SLIPPAGE<\/td><td class='pc'>:<\/td><td>-1.27%/);
  // Its own four signers in one row; the last title has no colon, as on the district's sheet.
  assert.match(html, /<div class='keep'><table class='sig'><tr><td>Prepared by:<br><br><br><b>PEDRO SANTOS<\/b><div class='line'><\/div>General Manager<br>PS Builders<\/td>/);
  assert.match(html, /<td>Checked by:<br><br><br><b>JUAN<\/b>.*<td>Reviewed by:<br><br><br><b>ROSA DIAZ<\/b>.*<td>Recommending Approval<br><br><br><b>LINA CRUZ<\/b><div class='line'><\/div>Regional Manager<br>Region 3 Office<\/td><\/tr><\/table>/);
  assert.ok(!/Approved by|NOT SHOWN/.test(html));
});

test('billing abstract signatories: saved ones first, else the contractor, the signed-in engineer and the monthly report\'s checker and noter', () => {
  const project = { contractor: 'ABC Builders', implementingOffice: 'NHA Bulacan', checkedByName: 'Rosa Diaz', notedByName: 'Lina Cruz', notedByPosition: 'Officer-in-Charge' };
  assert.deepEqual(P.billingSignatories(project, { name: 'Juan', title: 'Principal Engineer C' }), {
    preparedName: '', preparedPosition: '', preparedOffice: 'ABC Builders',
    checkedName: 'Juan', checkedPosition: 'Principal Engineer C', checkedOffice: 'NHA Bulacan',
    reviewedName: 'Rosa Diaz', reviewedPosition: 'District Manager', reviewedOffice: 'NHA Bulacan',
    recommendedName: 'Lina Cruz', recommendedPosition: 'Officer-in-Charge', recommendedOffice: 'Region 3 Office',
  });
  const blank = P.billingSignatories({}, {});
  assert.deepEqual([blank.checkedPosition, blank.checkedOffice, blank.reviewedOffice, blank.recommendedPosition],
    ['Principal Engineer A', 'Bulacan District Office', 'Bulacan District Office', 'Regional Manager']);
  const saved = P.billingSignatories({ ...project, billingCheckedByName: 'Ana Reyes', billingRecommendedByOffice: 'Main Office' }, { name: 'Juan' });
  assert.equal(saved.checkedName, 'Ana Reyes');
  assert.equal(saved.recommendedOffice, 'Main Office');
});

test('abstract of the actual work: the billing format\'s top with the tab\'s target, every row in the abstract\'s columns, then the signatures', () => {
  const none = [null, null, null], blank = { qty: null, unit: '', unitCost: null, amount: null, prev: none, period: none, toDate: none, balance: [null, null] };
  const project = { name: 'P & Q', location: 'Pandi', contractor: 'C', contractDurationDays: 360, dateStarted: '2025-01-06', completionDateOriginal: '2025-12-31', targetAccomplishment: 12 };
  const abstract = { asOf: '2025-03-14', overallPct: 10.73, equivUnits: 100, rowsJson: JSON.stringify([
    { ...blank, kind: 'part', no: '2', name: 'LAND DEVELOPMENT' },
    { ...blank, kind: 'group', no: '2.1', name: 'GENERAL <REQUIREMENTS>' },
    { kind: 'item', no: '2.1.1', name: 'Mobilization/Demobilization', qty: 1, unit: 'l.s.', unitCost: 400000, amount: 400000, prev: [0, 0, 0], period: [0.25, 100000, 25], toDate: [0.25, 100000, 25], balance: [0.75, 300000], equiv: [0, 342.5, 1027.5] },
    { ...blank, kind: 'item', no: '2.2.1', name: 'Road Excavation', qty: 1234.56789, unit: 'cu.m.', amount: 1600000, toDate: [null, 404000, 25.25] },
    { ...blank, kind: 'subtotal', no: '', name: 'Subtotal (Land Development)', amount: 2000000, toDate: [null, 504000, 25.21] },
    { ...blank, kind: 'total', no: '', name: 'GRAND TOTAL', amount: 10000000, toDate: [null, 1074000, 10.73] },
  ]) };
  const signatories = { preparedName: 'Juan', preparedPosition: 'Engineer', checkedName: '', checkedPosition: 'District Manager', notedName: '', notedPosition: 'Regional Manager' };
  const html = P.actualAbstractHtml({ project, docs: [], abstract, signatories, banner: 'b.png' });
  const row = (...cells) => new RegExp(`${cells.map(c => `>${c.replace(/[.()%/]/g, '\\$&')}</td>`).join('<td[^>]*')}</tr>`);
  // The top is a table head of its own, so it prints over every page.
  assert.match(html, /^<table class='pages'><thead><tr><td><img class='banner' src='b.png'/);
  assert.match(html, /<\/table><\/td><\/tr><\/thead><tbody><tr><td>\s*<table class='apa'>/);
  assert.match(html, /<h1>ABSTRACT OF PHYSICAL ACCOMPLISHMENT<\/h1>\s*<div class='period'>As of March 14, 2025<\/div>/);
  // The contract's time is a table of its own down the right, so a long project name leaves no gap between its lines.
  assert.match(html, /PROJECT NAME<\/td><td class='pc'>:<\/td><td>P &amp; Q<\/td><td colspan='2' rowspan='4'><table><tr><td class='pl'>CONTRACT DURATION<\/td><td>: 360 C.D.<\/td><\/tr><tr><td class='pl'>DATE STARTED<\/td>/);
  // Without a bar chart the target is the project's stored one; the actual is the abstract's, not what was billed.
  // One blank line between the contract cost and the target.
  assert.match(html, /CONTRACT COST<\/td>.*<\/tr>\s*<tr><td colspan='5'>&nbsp;<\/td><\/tr>\s*<tr><td class='pl'>TARGET ACCOMPLISHMENT/);
  assert.match(html, /TARGET ACCOMPLISHMENT<\/td><td class='pc'>:<\/td><td>12.00%/);
  assert.match(html, /ACTUAL ACCOMPLISHMENT<\/td><td class='pc'>:<\/td><td>10.73%/);
  assert.match(html, /ADVANCE\/SLIPPAGE<\/td><td class='pc'>:<\/td><td>-1.27%/);
  // The header rows are a thead, so they repeat on every page of a long abstract.
  assert.match(html, /<thead><tr><th rowspan='3'>ITEM NO\.<\/th>.*<th>QTY<\/th><th>AMOUNT<\/th><th>% WT<\/th><\/tr><\/thead>/s);
  assert.ok(!html.includes('BALANCE')); // the printed abstract of the actual work has no BALANCE columns
  assert.ok(html.includes("<tr><td class='c'>2</td><td><b>LAND DEVELOPMENT</b></td>"));
  assert.ok(html.includes("<td class='c'>2.1</td><td><b>GENERAL &lt;REQUIREMENTS&gt;</b></td>"));
  // Every column of the row, ending at TO DATE: its balance and the equivalent units it carries are not shown.
  assert.match(html, row('2.1.1', 'Mobilization/Demobilization', '1.00', 'l.s.', '400,000.00', '400,000.00', '0.00', '0.00', '0.00%', '0.25', '100,000.00', '25.00%', '0.25', '100,000.00', '25.00%'));
  assert.ok(!/equivalent/i.test(html));
  // Empty cells stay blank; a quantity shows 4 decimals at most; subtotals and the grand total are bold rows.
  assert.match(html, row('2.2.1', 'Road Excavation', '1,234.5679', 'cu.m.', '', '1,600,000.00', '', '', '', '', '', '', '', '404,000.00', '25.25%'));
  assert.match(html, new RegExp(`<tr class='tot'><td class='c'></td><td${row('GRAND TOTAL', '', '', '', '10,000,000.00', '', '', '', '', '', '', '', '1,074,000.00', '10.73%').source}`));
  assert.match(html, /<div class='keep'><table class='sig'>.*Prepared by:.*Checked by:.*Approved by:/s);
  // A community facility's billing abstract is this sheet, titled as a summary of work over the period, signed by the billing four.
  const billing = covered => P.billingAbstractHtml({ project: { ...project, projectType: 'Community Facility' }, docs: [], payments: [], abstract,
    period: { covered, lots: 5, development: 5, m1: 0, m2: 0 }, units: 1, signatories: P.billingSignatories(project, { name: 'Juan' }) });
  const facility = billing(' May 1 - 25, 2025 ');
  assert.match(facility, /<h1>SUMMARY OF WORK ACCOMPLISHED<\/h1>\s*<div class='period'>Period covered: May 1 - 25, 2025<\/div>/);
  assert.match(billing(''), /<h1>SUMMARY OF WORK ACCOMPLISHED<\/h1>\s*<div class='period'>As of March 14, 2025<\/div>/);
  assert.match(facility, row('2.1.1', 'Mobilization/Demobilization', '1.00', 'l.s.', '400,000.00', '400,000.00', '0.00', '0.00', '0.00%', '0.25', '100,000.00', '25.00%', '0.25', '100,000.00', '25.00%'));
  assert.match(facility, /ACTUAL ACCOMPLISHMENT<\/td><td class='pc'>:<\/td><td>10.73%/);
  assert.match(facility, /Prepared by:.*Checked by:.*Reviewed by:.*Recommending Approval/s);
  assert.ok(!/LAND ACQUISITION COST|MILESTONE|Approved by/.test(facility)); // no billed lines, and the billing's signers
  // An approved time extension and variation order: the contract's own figures stay, and the REVISED lines say what they made of them.
  const orders = [{ documentName: 'Time Extension No. 1 - 30 Days', status: 'Approved' }, { documentName: 'Variation Order No. 1 - PHP 500.00', status: 'Approved' },
    { documentName: 'Time Extension No. 2 - 15 Days', status: 'Pending' }];
  const top = P.actualAbstractHtml({ project: { ...project, contractCostOriginal: 1000 }, docs: orders, abstract, signatories });
  assert.match(top, /CONTRACT DURATION<\/td><td>: 360 C\.D\.<\/td>/);
  assert.match(top, /COMPLETION DATE<\/td><td>: December 31, 2025<\/td>/);
  assert.match(top, /COMPLETION DATE<\/td><td>: December 31, 2025<\/td><\/tr><tr><td class='pl'>REVISED CONTRACT DURATION<\/td><td>: 360 C\.D\. \+ 30 C\.D\. \(T\.E\. 1\) = 390 C\.D\.<\/td><\/tr><tr><td class='pl'>REVISED COMPLETION DATE<\/td><td>: January 30, 2026<\/td><\/tr><\/table>/);
  assert.match(top, /CONTRACT COST<\/td><td class='pc'>:<\/td><td>Php 1,000\.00<\/td><\/tr><tr><td class='pl'>REVISED CONTRACT COST<\/td><td class='pc'>:<\/td><td>Php 1,500\.00<\/td><\/tr>/);
  assert.ok(!html.includes('REVISED')); // nothing approved: no REVISED lines
  // A time extension alone: no cost line, an empty one on the left as long as the right's five.
  const extended = P.actualAbstractHtml({ project, docs: orders.slice(0, 1), abstract, signatories });
  assert.match(extended, /rowspan='5'>.*CONTRACT COST<\/td><td class='pc'>:<\/td><td>Php [\d,.]+<\/td><\/tr><tr><td class='pl'><\/td><td class='pc'><\/td><td><\/td><\/tr>\s*<tr><td colspan='5'>/);
  // An abstract in terms of a variation order prints as its sheet: Original beside V.O.#1 under QTY, UNIT COST and AMOUNT.
  const revised = P.actualAbstractHtml({ project, docs: [], signatories, abstract: { ...abstract, rowsJson: JSON.stringify([
    { ...blank, kind: 'part', no: 'I', name: 'GENERAL REQUIREMENTS', was: [[null, null, null]] },
    { ...blank, kind: 'item', no: 'A', name: 'Mobilization', qty: 1, unit: 'lot', unitCost: 400, amount: 400, toDate: [0.5, 200, 50], was: [[1, 300, 300]] },
    { ...blank, kind: 'item', no: 'B', name: 'Extra work', qty: 2, unit: 'sets', unitCost: 50, amount: 100 }, // made after the upload: no `was`
    { ...blank, kind: 'total', no: '', name: 'GRAND TOTAL', amount: 500, toDate: [null, 200, 40], was: [[null, null, 300]] },
  ]) } });
  assert.match(revised, /<th rowspan='2' colspan='2'>QTY<\/th><th rowspan='3'>UNIT<\/th><th rowspan='2' colspan='2'>UNIT COST<\/th><th rowspan='2' colspan='2'>AMOUNT<\/th>/);
  assert.match(revised, /<tr>(<th>Original<\/th><th>V\.O\.#1<\/th>){3}<th>QTY<\/th>/);
  assert.match(revised, row('A', 'Mobilization', '1.00', '1.00', 'lot', '300.00', '400.00', '300.00', '400.00', '', '', '', '', '', '', '0.50', '200.00', '50.00%'));
  assert.match(revised, row('B', 'Extra work', '', '2.00', 'sets', '', '50.00', '', '100.00', '', '', '', '', '', '', '', '', ''));
  assert.match(revised, row('GRAND TOTAL', '', '', '', '', '', '300.00', '500.00', '', '', '', '', '', '', '', '200.00', '40.00%'));
});

test('actual accomplishment tab: every pay item of an uploaded abstract in the sheet\'s columns, a part to a block, then the grand total', () => {
  const none = [null, null, null];
  const rows = [
    { kind: 'part', no: '2', name: 'LAND DEVELOPMENT', qty: null, unit: '', unitCost: null, amount: null, prev: none, period: none, toDate: none, balance: [null, null] },
    { kind: 'group', no: '2.1', name: 'GENERAL <REQUIREMENTS>', qty: null, unit: '', unitCost: null, amount: null, prev: none, period: none, toDate: none, balance: [null, null] },
    { kind: 'item', no: '2.1.1', name: 'Mobilization/Demobilization', qty: 1, unit: 'l.s.', unitCost: 400000, amount: 400000, prev: [0, 0, 0], period: [0.25, 100000, 25], toDate: [0.25, 100000, 25], balance: [0.75, 300000], equiv: [0, 342.5, 1027.5] },
    { kind: 'item', no: '2.2.1', name: 'Road Excavation', qty: 1234.56789, unit: 'cu.m.', unitCost: null, amount: 1600000, prev: none, period: none, toDate: [null, 404000, 25.25], balance: [null, null] },
    { kind: 'subtotal', no: '', name: 'Subtotal (Land Development)', qty: null, unit: '', unitCost: null, amount: 2000000, prev: none, period: none, toDate: [null, 504000, 25.21], balance: [null, null] },
    { kind: 'part', no: '3', name: 'HOUSING CONSTRUCTION', qty: null, unit: '', unitCost: null, amount: null, prev: none, period: none, toDate: none, balance: [null, null] },
    { kind: 'total', no: '', name: 'GRAND TOTAL', qty: null, unit: '', unitCost: null, amount: 9000000, prev: none, period: none, toDate: [null, 504000, 5.6], balance: [null, null] },
  ];
  const html = P.abstractItemsHtml(rows);
  const cells = (...list) => list.map(c => `<td class="num">${c}</td>`).join('');
  // A part heads its block with its own subtotal's amount and % to date; one without a subtotal shows zeros and no table.
  assert.match(html, /<details class="card apa-part" open><summary>.*<b>2 LAND DEVELOPMENT<\/b>\s*<span class="num">2,000,000.00<\/span><span class="num">25.21%<\/span><\/summary><div class="scroll">/);
  assert.match(html, /<b>3 HOUSING CONSTRUCTION<\/b>\s*<span class="num">0.00<\/span><span class="num">0.00%<\/span><\/summary><\/details>/);
  assert.equal(html.match(/<details /g).length, 2);
  assert.ok(html.includes('<tr class="apa-group"><td>2.1</td><td colspan="14">GENERAL &lt;REQUIREMENTS&gt;</td></tr>'));
  assert.ok(html.includes(`<tr class="apa-item"><td>2.1.1</td><td>Mobilization/Demobilization</td>${cells('1')}<td>l.s.</td>${cells('400,000.00', '400,000.00', '0', '0.00', '0.00%', '0.25', '100,000.00', '25.00%', '0.25', '100,000.00', '25.00%')}</tr>`));
  // Empty cells stay blank; a quantity shows 4 decimals at most.
  assert.ok(html.includes(`<tr class="apa-item"><td>2.2.1</td><td>Road Excavation</td>${cells('1,234.5679')}<td>cu.m.</td>${cells('', '1,600,000.00', '', '', '', '', '', '', '', '404,000.00', '25.25%')}</tr>`));
  assert.ok(html.includes(`<tr class="apa-subtotal"><td></td><td>Subtotal (Land Development)</td>${cells('')}<td></td>${cells('', '2,000,000.00', '', '', '', '', '', '', '', '504,000.00', '25.21%')}</tr>`));
  // The grand total comes last, after the parts.
  assert.ok(html.lastIndexOf('<tr class="apa-total"><td></td><td>GRAND TOTAL</td>') > html.lastIndexOf('</details>'));
  assert.equal(html.match(/<th colspan="3">TO DATE<\/th>/g).length, 2);
  // The table ends at TO DATE: the sheet's BALANCE and equivalent-units columns are not shown, though the rows carry them.
  assert.ok(rows.some(r => r.equiv?.some(v => v != null)) && rows.some(r => r.balance?.some(v => v != null)));
  assert.ok(!html.includes('EQUIVALENT') && !html.includes('BALANCE'));
  assert.ok(html.includes('<th>QTY</th><th>AMOUNT</th><th>% WT</th></tr></thead>'));
  assert.equal(P.abstractItemsHtml([]), '');
});

test('a part that is its own pay item shows its quantity and figures under its heading', () => {
  const none = [null, null, null];
  const html = P.abstractItemsHtml([
    { kind: 'part', no: '1', name: 'LAND ACQUISITION COST', qty: 520, unit: 'LOT', unitCost: 65250.5, amount: 33930260, prev: none, period: none, toDate: [420, 27405210, 80.77], balance: [100, 6525050], equiv: none },
    { kind: 'subtotal', no: '', name: 'Subtotal (Land Acquisition Cost)', qty: null, unit: '', unitCost: null, amount: 33930260, prev: none, period: none, toDate: [null, 27405210, 80.77], balance: [null, null], equiv: none }]);
  assert.match(html, /<tr class="apa-item"><td>1<\/td><td>LAND ACQUISITION COST<\/td><td class="num">520<\/td><td>LOT<\/td>/);
});

test('bar chart print: bars to the day, each month\'s share, the S-curve, the cash flow rows and five signers', () => {
  // Two 30-day months share the 176 mm right of the 109 mm of columns: a month is 88 mm and a day 88/30; rows are 6 mm under a 9 mm head.
  const version = { label: 'Revised No. 1', effective: '2026-06-01', items: [{ name: 'Roads & <drainage>', amount: 600, bars: [[1, 30]] }, { name: 'Housing', amount: 400, bars: [[21, 30], [36, 45]] }] };
  const svg = P.barChartSvg(version, 40);
  assert.match(svg, /<rect x='109' y='10' width='88' height='4' fill='#92D050'\/>/); // Roads: all of month 1
  assert.match(svg, /<rect x='167\.67' y='16' width='29\.33' height='4'/); // Housing: days 21-30
  assert.match(svg, /<rect x='211\.67' y='16' width='29\.33' height='4'/); // and days 36-45, between the 5-day cells
  assert.ok(svg.includes('>Roads &amp; &lt;drainage&gt;</text>') && svg.includes('>1st Month</text>') && svg.includes('>2nd Month</text>'));
  // Roads is 60% of the project in month 1; Housing 20% in each month, which is also month 2's accomplishment.
  assert.equal(svg.split('>60.00%</text>').length - 1, 2); // its percent column and its share on the bar
  assert.equal(svg.split('>20.00%</text>').length - 1, 3);
  for (const figure of ['80.00%', '100.00%', '800.00', '200.00', '1,000.00', 'TOTAL COST', 'CUMULATIVE CASHFLOW (PHP)']) assert.ok(svg.includes(`>${figure}</text>`), figure);
  assert.ok(svg.includes('>40</text>')); // the total's days are the contract duration handed in
  assert.match(svg, /points='109,21 197,11\.4 285,9'/); // the S-curve: 0%, 80%, 100% from the bottom of the bars to the top
  // Twenty-one months: 8.38 mm each, so a month is headed by its number and a cash figure is squeezed into its column.
  const long = P.barChartSvg({ items: [{ name: 'Housing', amount: 73112000, bars: [[1, 630]] }] });
  assert.ok(long.includes('>21</text>') && !long.includes('Month</text>'));
  assert.match(long, /textLength='7\.38' lengthAdjust='spacingAndGlyphs'>73,112,000\.00</);
  assert.match(P.barChartSvg({ items: [] }), /^<svg /); // nothing to draw is still a sheet

  const project = { name: 'P & Q', location: 'L', contractor: 'C', contractDurationDays: 215, dateStarted: '2024-12-10', completionDateOriginal: '2025-07-12', completionDateRevised: '2026-01-15' };
  const sheet = index => P.barChartPages({ project, docs: [], version, index, signatories: P.billingSignatories(project, { name: 'Juan' }) }).join('');
  assert.match(sheet(1), /<div class='period'>Revised No\. 1 &#183; from June 1, 2026<\/div>/);
  assert.match(sheet(0), /<div class='period'>Revised No\. 1<\/div>/);
  assert.match(sheet(0), /CONTRACT PERIOD<\/td><td>: December 10, 2024 - July 12, 2025</);
  assert.match(sheet(1), /CONTRACT PERIOD<\/td><td>: December 10, 2024 - January 15, 2026</);
  assert.match(sheet(1), /PROJECT TITLE<\/td><td class='pc'>:<\/td><td>P &amp; Q<\/td><td class='pl'>CONTRACT COST<\/td><td>: Php 1,000\.00</);
  assert.deepEqual(sheet(1).match(/(Prepared by|Checked by|Reviewed by|Recommending Approval|Approved by):/g), ['Prepared by:', 'Checked by:', 'Reviewed by:', 'Recommending Approval:', 'Approved by:']);
  assert.match(sheet(1), /<b>JUAN<\/b>/);
  assert.ok(sheet(0).includes('>215</text>') && !sheet(1).includes('>215</text>')); // the contract duration under the original's days only

  // The chart's own colours: days 11-15 are a suspension (no work, off the bar), days 26-30 a variation order's work; the legend names them.
  const coloured = { label: 'Revised No. 2', effective: '2026-07-01', colors: [{ name: 'Suspension <1>', color: '#FFD966', work: false }, { name: 'VO 1', color: '#FF7C80', work: true }],
    items: [{ name: 'Roads', amount: 1000, bars: [[1, 10], [16, 30], [61, 70]], marks: [[11, 15, 0], [26, 30, 1]] }] };
  const whole = P.barChartSvg(coloured);
  assert.match(whole, /<rect x='128\.56' y='10' width='9\.78' height='4' fill='#FFD966'\/>/); // 3 months share 176 mm: a day is 1.956 mm
  assert.match(whole, /width='9\.78' height='4' fill='#FF7C80'\/>/);
  assert.ok(whole.includes('>Work</text>') && whole.includes('>Suspension &lt;1&gt; (no work)</text>') && whole.includes('>VO 1</text>'));
  assert.ok(!svg.includes('>Work</text>')); // no legend on a chart without a colour
  // One long sheet on two pages to tape side by side: 570 mm, and each page is its own 285 mm of the same sheet, so the project, every month and the signers run across both.
  const pages = P.barChartPages({ project, docs: [], version: coloured, index: 1, pages: 2, signatories: P.billingSignatories(project, { name: 'Juan' }) });
  assert.equal(pages.length, 2);
  assert.ok(pages[0].includes("<div style='width:570mm;margin-left:0mm'>") && pages[1].includes("<div style='width:570mm;margin-left:-285mm'>"));
  assert.equal(pages[0].replace('margin-left:0mm', 'margin-left:-285mm'), pages[1]);
  assert.ok(pages[0].includes('PROJECT TITLE') && pages[0].includes('Prepared by:') && pages[0].includes('>1st Month</text>') && pages[0].includes('>3rd Month</text>'));
  assert.match(pages[0], /viewBox='0 0 570 /);
  assert.match(pages[0], /<rect x='416\.33' y='10' width='51\.22' height='4' fill='#92D050'\/>/); // 3 months share 461 mm: days 61-70
  // A sheet too tall for the page is drawn wider, to be shrunk onto it: 300 mm pages of a 600 mm sheet.
  const wider = P.barChartPages({ project, docs: [], version: coloured, index: 1, pages: 2, wide: 300, signatories: {} });
  assert.ok(wider[1].includes("<div class='bc-slice' style='width:300mm'><div style='width:600mm;margin-left:-300mm'>") && wider[1].includes("viewBox='0 0 600 "));
  // Left to itself: a page for every eight months.
  assert.equal(P.barChartPages({ project, docs: [], version: coloured, index: 1, signatories: {} }).length, 1);
  assert.equal(P.barChartPages({ project, docs: [], version: { items: [{ name: 'A', amount: 1, bars: [[1, 270]] }] }, index: 0, signatories: {} }).length, 2);
});

test('print: the monthly inspection report fills itself from the month\'s records', () => {
  const project = { name: 'Phase 1', location: 'Bulacan', contractor: 'ARR', implementingOffice: 'Bulacan District Office', contractCostOriginal: 1000,
    contractDurationDays: 100, dateStarted: '2026-07-01', completionDateOriginal: '2026-10-08' };
  const hours = rainy => Array.from({ length: 24 }, (_, h) => (h >= 8 && h < 8 + rainy ? 'RAINY' : 'CLOUDY')).join(',');
  const week = (label, target, actual, extra = {}) => ({ reportingWeek: label, targetAccomplishmentPct: target, actualAccomplishmentPct: actual, ...extra });
  const all = [
    week('Aug 22, 2026 - Aug 28, 2026', 10, 9),
    week('Aug 29, 2026 - Sep 4, 2026', 12, 11, { manpowerJson: '[{"designation":"Mason","count":4}]', activitiesJson: '[{"day":"Monday","description":"Formworks","remarks":"Blk 1"}]' }),
    week('Sep 26, 2026 - Oct 2, 2026', 20, 21, { manpowerJson: '[{"designation":"mason","count":2},{"designation":"Labor","count":5}]',
      equipmentJson: '[{"description":"Backhoe","count":1,"status":"Idle"}]', activitiesJson: '[{"day":"Monday","description":"formworks","remarks":"Blk 2"}]' }),
  ];
  const { weeks, previous } = P.inspectionWeeks(all, '2026-09');
  assert.deepEqual(weeks.map(w => w.targetAccomplishmentPct), [12, 20]);
  assert.equal(previous.targetAccomplishmentPct, 10);
  const args = {
    project, month: '2026-09', weeks, previous, docs: [], issues: [{ description: 'Flooding', date: '2026-09-04', actionTaken: 'Pumped', remarks: 'Done' }],
    weather: [{ date: '2026-09-01', hourlyConditionsCsv: hours(0) }, { date: '2026-09-02', hourlyConditionsCsv: hours(5) }, { date: '2026-08-31', hourlyConditionsCsv: hours(9) }],
    letters: [{ dateSent: '2026-09-10', subject: 'Site Instruction No. 3', dateReceived: '2026-09-11' }],
    inspection: L.inspectionOf('{"planned":[{"description":"Pour Blk 3","target":"Oct 15"},{"description":" ","target":""}],"accidents":"0","lostTime":""}'),
    photos: [{ src: 'a.jpg', title: 'Road', takenAt: 'Sep 3, 2026' }], banner: '',
    declarations: [{ month: '2026-09', declaredDaysJson: '[{"date":"2026-09-02","reason":"RAIN"}]', updatedAt: 1 }],
    signatories: P.monthlySignatories(project, { name: 'Juan' }),
  };
  const html = P.monthlyInspectionHtml(args);
  for (const x of ["<td class='lab'>MIR NO.</td><td>3</td>", 'September 1, 2026 to September 30, 2026', '92 calendar days', '92.00%', '8 calendar days',
    // Sep 1 cloudy, Sep 2 rainy and declared unworkable (29 of the month's 30 contract days left); August's log is left out.
    "<td class='c'>0</td><td class='c'>1</td><td class='c'>0</td><td class='c'>1</td><td class='c'>0</td><td class='c'>29</td><td class='c'>1</td>",
    '<th>WEATHER</th><td>C</td><td>R</td><td></td>', '<th>NO WORK</th><td></td><td>&#10005;</td>',
    "<td class='lab'>PLANNED</td><td class='n'>10.00%</td><td class='n'>10.00%</td><td class='n'>20.00%</td>",
    "<td class='lab'>ACTUAL</td><td class='n'>9.00%</td><td class='n'>12.00%</td><td class='n'>21.00%</td>",
    "<td class='n'>-1.00%</td><td class='n'>+2.00%</td><td class='n'>+1.00%</td>", '&#9746; Ahead of Schedule',
    // Mason: 4 a day the first week (Sep 1-4 less Sep 2: 3 days), 2 the last (Sep 26-30: 5 days).
    "<td>Mason</td><td class='n'>3</td><td class='n'>22</td><td>Backhoe</td><td class='n'>1</td><td class='c'></td><td class='c'>&#10003;</td>",
    "<td>Labor</td><td class='n'>2.5</td><td class='n'>25</td>", "<td>TOTAL</td><td class='n'>5.5</td><td class='n'>47</td>",
    '1. Formworks</td><td>Blk 1; Blk 2</td>', '1. Pour Blk 3</td><td>Oct 15</td>', '1. Flooding</td><td>Pumped; Done</td>',
    'this month: <b>0</b>', 'Lost-time incidents: ________', '<td>September 10, 2026</td><td>Site Instruction No. 3</td><td>Received September 11, 2026</td>',
    'Photo 1: Road</div><div>Date taken: Sep 3, 2026', 'Prepared by:', 'Noted by:', 'JUAN']) {
    assert.ok(html.includes(x), x);
  }
  assert.ok(!html.includes('Checked by'), 'only Prepared and Noted by');
  // The weather log alone marks nothing: Sep 2 rained, but undeclared it is a workable day.
  const undeclared = P.monthlyInspectionHtml({ ...args, declarations: [] });
  assert.ok(undeclared.includes("<td class='c'>30</td><td class='c'>0</td></tr>") && undeclared.includes('<th>NO WORK</th><td></td><td></td>'), 'nothing declared');
  // Two a week for five weeks: all ten print, two to a row.
  const ten = P.monthlyInspectionHtml({ ...args, photos: Array.from({ length: 10 }, (_, i) => ({ src: `${i}.jpg`, title: `P${i + 1}`, takenAt: '' })) });
  assert.ok(ten.includes('Photo 10: P10'), 'all ten photos');
  assert.equal(P.dayCode({ hourlyConditionsCsv: '' }), '');
  assert.equal(L.inspectionJson({ planned: [{ description: ' A ', target: '' }, { description: '', target: '' }], accidents: ' 1', lostTime: '' }),
    '{"planned":[{"description":"A","target":""}],"accidents":"1","lostTime":"","photos":[]}');
  assert.deepEqual(L.inspectionOf('{"photos":["a","","a","b"]}'), { planned: [], accidents: '', lostTime: '', photos: ['a', 'b'], created: true });
  assert.equal(L.inspectionOf('{}').created, false);
});
