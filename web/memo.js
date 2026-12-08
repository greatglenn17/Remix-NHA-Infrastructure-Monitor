// Memorandums recommending an order for approval (MC 2020-053, formats of MC 2021-028), as an editable Word file built
// on the district's own memo (shared/memo-template.docx: its letterhead, styles and page set-up, with {{BODY}} where the
// memo goes and {{RUNNING}} in the later pages' header). Covers the suspension orders (WSO, CWSO, WRO), contract time
// extensions (CTE, Annex E-2) and variation orders (Annex F-2), and for a CTE or VO the letter to the contractor.
import * as L from './logic.js';
import { peso, longDate } from './print.js';
import { unzip } from './chart-excel.js';

/** The signatories a memo can need besides who prepares it, in rank order, with their usual position and office. */
export const MEMO_ROLES = [
  ['staff', 'Immediate Senior Technical Staff', 'Senior Technical Staff', ''], // '': the project's implementing office
  ['principal', 'Principal Engineer / Architect (Division Manager)', 'Principal Engineer A', ''],
  ['district', 'District Manager', 'District Manager', ''],
  ['regional', 'Regional Manager', 'Regional Manager', 'Region 3 Office'],
  ['gm', 'General Manager', 'General Manager', 'National Housing Authority'],
  // A VO's "Certified Budget Allocation" (Annex F, additive or with cost).
  ['fmd', 'Finance Management Department', 'Department Manager', 'FMD'],
  ['fsg', 'Financial Services Group', 'Group Manager', 'FSG'],
];
const TITLE = { district: 'District Manager', regional: 'Regional Manager', gm: 'General Manager' };

/**
 * MC 2020-053's tables for a work suspension: [checked and reviewed, recommending, approving] by the contract cost and
 * the days suspended so far, this order included. A resumption goes to whoever approved the suspension it ends.
 */
export function suspensionChain(cost, days) {
  if (days <= 30) return ['staff', 'principal', 'district'];
  if (cost <= 50_000_000 || days <= 90) return ['principal', 'district', 'regional'];
  return ['district', 'regional', 'gm'];
}

/** MC 2020-053's tables for a contract time extension or a variation order: by the contract cost alone. */
export const costChain = cost => (cost > 50_000_000 ? ['district', 'regional', 'gm'] : ['principal', 'district', 'regional']);

/** "Work Suspension Order No. 2" as the memos write it: "WSO No. 2", "CWSO 2.1", "PWRO No. 1". */
export function shortLabel(name) {
  const long = L.orderLabel(name);
  let m = /^(\d+)\w\w( Partial)? Continuance of Work Suspension Order No\. (\S+)$/.exec(long);
  if (m) return `${m[2] ? 'P' : ''}CWSO ${m[3]}.${m[1]}`;
  m = /^(Partial )?Work (Suspension|Resumption) Order No\. (\S+)$/.exec(long);
  return m ? `${m[1] ? 'P' : ''}W${m[2][0]}O No. ${m[3]}` : long;
}

const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
/** 90 as "Ninety", 215 as "Two Hundred Fifteen", 3,519,523 as "Three Million Five Hundred Nineteen Thousand Five Hundred Twenty-Three". */
export function inWords(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${inWords(n % 100)}` : ''}`;
  for (const [size, name] of [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']]) {
    if (n >= size) return `${inWords(Math.floor(n / size))} ${name}${n % size ? ` ${inWords(n % size)}` : ''}`;
  }
}
/** 3519523.58 as "Three Million … Twenty-Three Pesos and 58/100", as the memos and letters write amounts. */
export function pesoWords(n) {
  const cents = Math.round(Math.abs(Number(n) || 0) * 100);
  return `${inWords(Math.floor(cents / 100))} Pesos and ${String(cents % 100).padStart(2, '0')}/100`;
}
const daysText = n => `${inWords(n)} (${n}) calendar days`;

const isPartial = name => /^Partial|\bPartial Continuance/.test(L.orderLabel(name));
const days = d => Number(L.remarkField(d.remarks, 'Duration').split(' ')[0]) || 0;
const effective = d => L.remarkField(d.remarks, 'Effectivity');
const endOf = d => L.suspensionEnd(d.remarks);
const sameNo = (a, b) => /\bNo\. ?(\S+?)(?:\s|$|\))/.exec(a)?.[1] === /\bNo\. ?(\S+?)(?:\s|$|\))/.exec(b)?.[1];

/** The suspension an order belongs to (itself, the one it continues or the one it resumes) and the days of that chain to `order`. */
function suspensionOf(order, docs) {
  const resumption = /work resumption/i.test(order.documentName || '');
  const ws = L.isSuspension(order) ? order
    : L.suspensionsByNo(docs).find(s => (resumption ? sameNo(s.documentName, order.documentName) : L.continuances(s, docs).includes(order)));
  if (!ws) return { ws: null, chain: [], total: days(order) };
  const all = [ws, ...L.continuances(ws, docs)];
  const chain = resumption ? all.filter(d => effective(d) && effective(d) < effective(order)) : all.slice(0, all.indexOf(order) + 1);
  return { ws, chain, total: chain.length ? chain.reduce((t, d) => t + days(d), 0) : days(order) };
}

const approved = d => /^approved$/i.test(d.status || '');
const mark = d => (approved(d) ? '' : ' (for approval)');
/** "2" of "Time Extension No. 2 - 30 Days" or "Variation Order No. 2 (Additive) - PHP 1,000.00". */
const orderNo = name => /\bNo\.\s*([^\s(-]+)/i.exec(name || '')?.[1] || '';
const teDays = d => Number(/(\d+)\s*Days/i.exec(d.documentName || '')?.[1]) || 0;
// A VO's signed amount (a deductive one negative), read from its name as currentCost reads it.
const voAmount = d => L.currentCost({}, [{ ...d, status: 'Approved' }]);
const isOrder = d => /work (suspension|resumption)/i.test(d.documentName || '');
const vosOf = docs => L.byOrderNumber(docs.filter(d => /^variation order/i.test(d.documentName || '')));
const tesOf = docs => L.byOrderNumber(docs.filter(d => /^time extension/i.test(d.documentName || '')));
const originalEnd = p => p.completionDateOriginal || L.lastDay(p.dateStarted, Number(p.contractDurationDays) || 0) || '';
/** "WRO 2", "CWSO1.1": an order as the subject and the justification tag it. */
const compact = name => shortLabel(name).replace(' No. ', ' ').replace(/^(P?CWSO) /, '$1');
const and = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || '');
const where = project => (project.location ? ` located at ${project.location}` : '');
const contractOf = project => `the contract: ${project.name}${where(project)}`;
const letterOf = date => (date ? `In a letter dated ${longDate(date)}, the contractor` : 'The contractor');
const fileNameOf = (short, project) => `${short} - ${project.name}`.replace(/[^A-Za-z0-9 .,()_-]/g, '_').trim().slice(0, 120);

const push = (rows, label, value, sub = '') => { if (String(value ?? '').trim()) rows.push([label, String(value), sub]); };
/** A suspension's or a resumption's row: its days, dates and cause, or its effectivity. */
function orderRow(rows, d, label = shortLabel(d.documentName)) {
  if (/work resumption/i.test(d.documentName)) { push(rows, label, longDate(effective(d)) + mark(d)); return; }
  const why = L.isSuspension(d) ? L.remarkField(d.remarks, 'Reason') : '';
  const end = endOf(d);
  push(rows, label, `${days(d)} calendar days${mark(d)}`, `(${longDate(effective(d))}${end ? ` – ${longDate(end)}` : ''})${why ? ` due to ${why}` : ''}`);
}

/**
 * The contractual data: the contract, then `orders` (suspensions and resumptions) by date, `vos` with the revised cost
 * `cost` once one of them is approved, `tes` (`current` marked as this memo's) with the duration `added` days longer.
 */
function contractRows(project, { orders, vos, cost, tes, added, current = null }) {
  const rows = [], row = (label, value, sub) => push(rows, label, value, sub), duration = Number(project.contractDurationDays) || 0;
  row('Project Title', project.name);
  row('Contractor', project.contractor);
  row('Original Contract Cost', peso(L.originalCost(project)));
  row('Original Contract Duration', duration ? `${duration} Calendar Days` : '');
  row('Board Resolution', project.boardResolution);
  row('Notice of Award', longDate(project.noticeOfAward));
  row('Notice to Proceed', longDate(project.noticeToProceed));
  row('Start-up Date', longDate(project.dateStarted));
  row('Original Completion Date', longDate(originalEnd(project)));
  L.byEffectivity(orders).forEach(d => orderRow(rows, d));
  vos.forEach(d => {
    const amount = voAmount(d), why = L.remarkField(d.remarks, 'Reason');
    row(`V.O. No. ${orderNo(d.documentName)}`, `${amount ? peso(amount) : d.documentName}${why ? ` (due to ${why})` : ''}${mark(d)}`);
  });
  if (vos.some(approved)) row('Revised Contract Cost', peso(cost));
  tes.forEach(d => {
    const why = L.remarkField(d.remarks, 'Reason');
    row(`C.T.E. No. ${orderNo(d.documentName)}${d === current ? ' (This CTE)' : ''}`, `${teDays(d)} Calendar Days${why ? ` (due to ${why})` : ''}${mark(d)}`);
  });
  if (added > 0) {
    row('Revised Contract Duration', `${duration + added} Calendar Days`);
    row('Revised Completion Date', longDate(L.lastDay(project.dateStarted, duration + added) || ''));
  }
  return rows;
}

/** Which memo an order gets: 'WSO' for a suspension, continuance or resumption, 'CTE', 'VO', or '' for none. */
export const memoKind = name => (/work (suspension|resumption)/i.test(name || '') ? 'WSO' : /^time extension/i.test(name || '') ? 'CTE' : /^variation order/i.test(name || '') ? 'VO' : '');
/** The memo of any order that has one: suspensionMemo, extensionMemo or variationMemo. */
export const orderMemo = a => ({ WSO: suspensionMemo, CTE: extensionMemo, VO: variationMemo }[memoKind(a.order.documentName)](a));

/**
 * Everything the memo says about `order` (a WSO, CWSO or WRO document of `docs`): its names, the contractual data, the
 * signatory roles and the draft justification. `letterDate` is the contractor's letter (yyyy-MM-dd or '').
 */
export function suspensionMemo({ project, docs, order, letterDate = '' }) {
  const long = L.orderLabel(order.documentName), short = shortLabel(order.documentName), tag = compact(order.documentName);
  const resumption = /work resumption/i.test(order.documentName), kind = resumption ? 'WRO' : /continuance/i.test(long) ? 'CWSO' : 'WSO';
  const cost = L.currentCost(project, docs), { ws, chain, total } = suspensionOf(order, docs);
  const roles = suspensionChain(cost, total);
  const eff = effective(order), partial = isPartial(order.documentName), reason = ws ? L.remarkField(ws.remarks, 'Reason') : '';

  // Contractual data: the contract, then each order before this one in date order, the VOs and TEs, this order last.
  const rows = contractRows(project, {
    orders: docs.filter(d => d !== order && isOrder(d) && (!eff || !effective(d) || effective(d) < eff)),
    vos: vosOf(docs), cost, tes: tesOf(docs), added: L.addedDays(docs),
  });
  orderRow(rows, order, `${short} (This ${kind})`);

  // The justification, drafted from the records for the engineer to check and finish.
  const letter = letterOf(letterDate);
  const span = `${longDate(eff)}${endOf(order) ? ` to ${longDate(endOf(order))}` : ''}`;
  let justification;
  if (kind === 'WSO') {
    justification = [
      `${letter} requested for the ${partial ? 'partial' : 'full'} suspension of work of the above-stated project effective ${longDate(eff)}${reason ? ` due to ${reason}` : ''}.`,
      `In view of the foregoing, a ${partial ? 'Partial' : 'Full'} Work Suspension Order of ${daysText(days(order))}, from ${span}, is hereby recommended.`,
    ];
  } else if (kind === 'CWSO') {
    const before = chain.slice(0, -1).at(-1);
    justification = [
      ws ? `The ${L.orderLabel(ws.documentName)} (${shortLabel(ws.documentName)}), with a duration of ${days(ws)} calendar days, was issued to the contractor effective ${longDate(effective(ws))}${reason ? ` due to ${reason}` : ''}.` : '',
      `Considering that the ${before ? `${L.orderLabel(before.documentName)} is set to expire on ${longDate(endOf(before))}` : 'suspension is set to expire'} and the cause of the suspension has not yet been resolved, an additional ${daysText(days(order))} of suspension through this ${tag}, from ${span}, is hereby recommended. However, a resumption order shall be issued immediately once the cause of the suspension is resolved.`,
    ].filter(Boolean);
  } else {
    const under = chain.map(d => shortLabel(d.documentName));
    const why = L.remarkField(order.remarks, 'Remarks');
    justification = [
      `${letter} requested for the ${partial ? 'partial' : 'full'} work resumption of the above-stated project effective ${longDate(eff)}.`,
      `It would be noted that the works were suspended${under.length ? ` under ${under.join(' and ')}` : ''}${reason ? ` due to ${reason}` : ''}.${why ? ` ${why.replace(/\.?$/, '.')}` : ''} With this, a ${partial ? 'Partial' : 'Full'} Work Resumption Order shall be issued to the contractor effective ${longDate(eff)}.`,
    ];
  }

  const housing = !L.isCommunityFacility(project.projectType);
  const items = ws ? L.remarkField(ws.remarks, 'Items') : '';
  const affected = housing && kind !== 'WRO'
    ? (partial && items ? `The following will be affected by the ${long}: ${items.split(';').map(s => s.trim()).filter(Boolean).join(', ')}.` : `All housing units will be affected by the ${long}.`)
    : '';
  const contract = contractOf(project);
  const recommendation = kind === 'WRO'
    ? `That the ${long} (${tag}) effective on ${longDate(eff)} for ${contract}, BE APPROVED, subject to existing laws, rules and regulations.`
    : `That the proposed ${long} (${tag}) equivalent to ${daysText(days(order))} due to the above-mentioned reasons that affect the schedule of date of completion of ${contract}, BE APPROVED, subject to existing laws and regulations.`;
  return {
    kind, long, short, partial, cost, totalDays: total, roles,
    subject: `REQUEST FOR APPROVAL OF ${long} (${tag}) COVERING THE CONTRACT OF ${project.contractor || '-'} FOR ${project.name}${where(project)}`.toUpperCase(),
    running: `Request for Approval of ${long} covering the contract of ${project.contractor || '-'} for ${project.name}${where(project)}`,
    opening: `We are respectfully submitting for consideration and approval of the ${TITLE[roles[2]]} the ${long} (${tag}) for ${contract} being undertaken by ${(project.contractor || '-').replace(/\.$/, '')}.`,
    rows, justification: justification.join('\n\n'), affected, recommendation, fileName: fileNameOf(short, project),
  };
}

/**
 * The memo of a contract time extension (Annex E-2; E-1 above PhP 50M), with its Revision of Contract table and the
 * letter granting it. A CTE for a suspension names the suspension orders its days cover, those earlier CTEs did not.
 */
export function extensionMemo({ project, docs, order, letterDate = '' }) {
  const no = orderNo(order.documentName), n = teDays(order), long = `Contract Time Extension No. ${no}`, tag = `CTE No. ${no}`;
  const cost = L.currentCost(project, docs), roles = costChain(cost), duration = Number(project.contractDurationDays) || 0;
  const reason = L.remarkField(order.remarks, 'Reason'), forSuspension = !reason || /suspen/i.test(reason);
  const before = tesOf(docs).filter(d => d !== order && approved(d) && Number(orderNo(d.documentName)) < Number(no));
  const priorDays = before.reduce((t, d) => t + teDays(d), 0);

  // The suspension orders this CTE covers: skip the days earlier CTEs for suspensions took, then take this one's days.
  const covered = [];
  if (forSuspension) {
    let skip = before.filter(d => /suspen/i.test(L.remarkField(d.remarks, 'Reason'))).reduce((t, d) => t + teDays(d), 0), take = n;
    for (const d of L.byEffectivity(docs.filter(d => /work suspension/i.test(d.documentName || '')))) {
      if (skip > 0) { skip -= days(d); continue; }
      if (take <= 0) break;
      covered.push(d);
      take -= days(d);
    }
  }
  const suspensions = [...new Set(covered.map(d => suspensionOf(d, docs).ws).filter(Boolean))];
  const causes = [...new Set(suspensions.map(ws => L.remarkField(ws.remarks, 'Reason')).filter(Boolean))];
  const last = suspensions.at(-1);
  const wro = last && L.byEffectivity(docs.filter(d => /work resumption/i.test(d.documentName || '') && !isPartial(d.documentName) && sameNo(d.documentName, last.documentName))).at(-1);
  const cause = covered.length && causes.length ? `the suspension brought by ${and(causes)}` : reason || 'the reasons stated in the letter';
  const words = `${inWords(n).toLowerCase()} (${n}) calendar days`, contract = contractOf(project);
  const span = d => `${L.orderLabel(d.documentName)} (${compact(d.documentName)}) from ${longDate(effective(d))}${endOf(d) ? ` to ${longDate(endOf(d))}` : ''} (${days(d)} calendar days)`;

  const justification = covered.length ? [
    `${letterOf(letterDate)} requested for ${long} for ${n} calendar days due to ${and(covered.map(span))}.`,
    `It would be noted that the aforementioned suspension orders were issued to the contractor${causes.length ? ` due to ${and(causes)}` : ''}.${wro ? ` A resumption order was issued to the contractor effective ${longDate(effective(wro))}.` : ''}`,
    `To formalize the documentation of the contract time extension and to compensate for the time lost between the effectivity of the order suspending the works and the order to resume them, a corresponding adjustment of the contract time is necessary pursuant to Section Nos. 9.3 and 10.3 of Annex E of the Revised IRR of RA 9184, as amended. Based on the evaluation of this Office, an additional ${words} adjustment to the contract time is necessary.`,
  ] : [
    `${letterOf(letterDate)} requested for ${long} for ${n} calendar days due to ${cause}.`,
    `Based on the evaluation of this Office, an additional ${words} adjustment to the contract time is necessary pursuant to Annex E of the Revised IRR of RA 9184, as amended.`,
  ];

  let total = duration;
  const table = {
    title: 'Revision of Contract', intro: 'Summary of approved Contract Time Extension/s including this CTE:',
    widths: [1500, 1300, 1700, 1900, 2672],
    head: ['CTE No.', 'Duration of CTE', 'Revised Contract Duration', 'Revised Completion Date', 'Reason for granting CTE'],
    rows: [['Original', '', `${duration} c.d.`, longDate(originalEnd(project)), ''], ...[...before, order].map(d => {
      total += teDays(d);
      const why = d === order ? cause : L.remarkField(d.remarks, 'Reason');
      return [`${orderNo(d.documentName)}${d === order ? ' (This CTE)' : ''}`, `${teDays(d)} c.d.`, `${total} c.d.`, longDate(L.lastDay(project.dateStarted, total) || ''), why ? `Due to ${why}.` : ''];
    })],
  };
  const office = project.implementingOffice || 'this Office';
  return {
    kind: 'CTE', long, short: tag, partial: false, cost, totalDays: n, roles,
    subject: `REQUEST FOR APPROVAL OF ${long} (${tag}) COVERING THE CONTRACT OF ${project.contractor || '-'} FOR ${project.name}${where(project)}`.toUpperCase(),
    running: `Request for Approval of ${long} covering the contract of ${project.contractor || '-'} for ${project.name}${where(project)}`,
    opening: `We are respectfully submitting for consideration and approval of the ${TITLE[roles[2]]} the ${long} (${tag}) for ${contract} being undertaken by ${(project.contractor || '-').replace(/\.$/, '')}.`,
    rows: contractRows(project, { orders: docs.filter(isOrder), vos: vosOf(docs), cost, tes: [...before, order], current: order, added: priorDays + n }),
    justification: justification.join('\n\n'),
    affected: L.isCommunityFacility(project.projectType) ? '' : `All housing units are affected by the ${long}.`,
    table,
    recommendation: `That the ${long} (${tag}) equivalent to ${words} due to ${cause} for ${contract}, BE APPROVED, subject to existing laws, rules and regulations.`,
    letter: [
      `This has reference to your request for ${long} (${tag}) for ${contract}.`,
      `We wish to inform you that based on the evaluation of ${office}, an extension of the project duration for the said contract equivalent to ${words} is hereby granted and will reset the contract expiration date from ${longDate(L.lastDay(project.dateStarted, duration + priorDays) || '')} to ${longDate(L.lastDay(project.dateStarted, duration + priorDays + n) || '')}.`,
      'This shall form part of the contract documents.',
    ],
    fileName: fileNameOf(tag, project),
  };
}

/** The memo of a variation order (Annex F-2; F-1 above PhP 50M), with its Revision of Contract table and the letter approving it. */
export function variationMemo({ project, docs, order, letterDate = '' }) {
  const no = orderNo(order.documentName), long = `Variation Order No. ${no}`, tag = `V.O. No. ${no}`;
  const amount = voAmount(order), size = Math.abs(amount), up = amount >= 0, change = up ? 'increase' : 'decrease';
  const original = L.originalCost(project), contract = contractOf(project);
  const before = vosOf(docs).filter(d => d !== order && Number(orderNo(d.documentName)) < Number(no)), done = before.filter(approved);
  const costBefore = original + done.reduce((t, d) => t + voAmount(d), 0), revised = costBefore + amount, roles = costChain(costBefore);
  const reason = L.remarkField(order.remarks, 'Reason'), due = reason ? ` due to ${reason}` : '';
  const pct = original ? (size / original) * 100 : 0;
  const additive = original ? ([...done, order].map(voAmount).filter(a => a > 0).reduce((t, a) => t + a, 0) / original) * 100 : 0;

  let running = original;
  const table = {
    title: 'Revision of Contract', intro: 'Summary of approved Variation Order/s including this VO:',
    widths: [1700, 1900, 2100, 3372],
    head: ['VO', 'Amount in Php', 'Revised Contract Cost in Php', 'Item/s of Work subject to Variation Order'],
    rows: [['Original Contract Cost', '', peso(original), ''], ...[...done, order].map(d => {
      running += voAmount(d);
      const why = L.remarkField(d.remarks, 'Reason'), more = voAmount(d) >= 0 ? 'increase' : 'decrease';
      return [`${orderNo(d.documentName)}${d === order ? ' (This V.O.)' : ''}`, peso(voAmount(d)), peso(running), why ? `To cover the ${more} of work items due to ${why}.` : ''];
    })],
  };
  return {
    kind: 'VO', long, short: tag, partial: false, cost: costBefore, totalDays: 0, roles, budget: up && amount ? ['fmd', 'fsg'] : [],
    amount, percent: pct, additivePercent: additive,
    subject: `REQUEST FOR APPROVAL OF ${long} (${tag}) FOR THE CONTRACT: ${project.name}${where(project)}`.toUpperCase(),
    running: `Request for Approval of ${long} for the contract: ${project.name}${where(project)}`,
    opening: `We are respectfully submitting for consideration and approval of the ${TITLE[roles[2]]} the ${long} (${tag}) for ${contract} being undertaken by ${(project.contractor || '-').replace(/\.$/, '')}.`,
    rows: contractRows(project, { orders: docs.filter(isOrder), vos: before, cost: costBefore, tes: tesOf(docs), added: L.addedDays(docs) }),
    justification: [
      `${letterOf(letterDate)} requested ${long}${due}.`,
      `In view of this development, this ${long}${due} is deemed necessary to cover the ${change} of work items, in accordance with the Revised IRR of R.A. 9184. It ${up ? 'increases' : 'decreases'} the contract cost by ${peso(size)}, from ${peso(costBefore)} to ${peso(revised)}.`,
    ].join('\n\n'),
    affected: '', table,
    recommendation: `The proposed ${long} amounting to ${pesoWords(size)} (${peso(size)}) representing ${up ? 'an increase' : 'a decrease'} of ${pct.toFixed(2)}% from the original contract cost to cover the ${change} of work items${due} for ${contract}, BE APPROVED, subject to existing laws, rules and regulations. The revised contract cost of the project including this ${long} amounts to ${pesoWords(revised)} (${peso(revised)}).`,
    funds: up && amount ? 'Funds for this purpose shall be sourced from the _________________________.' : '',
    letter: [
      `This has reference to ${long} under ${contract}.`,
      `Please be informed that upon evaluation by ${project.implementingOffice || 'this Office'}, the ${long} involving ${up ? 'an increase' : 'a decrease'} in the amount of ${pesoWords(size)} (${peso(size)}) is hereby approved.${reason ? ` The said adjustment was requested by the contractor due to ${reason}.` : ''} Consequently, the revised total contract cost now amounts to ${pesoWords(revised)} (${peso(revised)}).`,
      'Relative to the above, you are hereby advised to coordinate with our project office for the updating of the pertinent documents (e.g. PERT/CPM, Time Extension Diagram, etc.) required under the existing government auditing laws, rules and regulations.',
      'This shall form part of the contract documents.',
    ],
    fileName: fileNameOf(tag, project),
  };
}

/** What the AI draft is given besides the letter (functions/memoDraft.js): the order, the contractual data and the records draft. */
export const factsText = (m, order) => [
  `Order: ${m.long}${['WSO', 'CWSO', 'WRO'].includes(m.kind) ? ` (${m.partial ? 'partial' : 'full'})` : ''}`, `Order record: ${order.documentName} | ${order.remarks || '-'}`,
  ...(['WSO', 'CWSO', 'WRO'].includes(m.kind) ? [`Days suspended with this order: ${m.totalDays}`] : []), '', 'Contractual data:',
  ...m.rows.map(([label, value, sub]) => `${label}: ${value}${sub ? ` ${sub}` : ''}`),
  ...(m.table ? ['', m.table.intro, m.table.head.join(' | '), ...m.table.rows.map(r => r.join(' | '))] : []),
  ...(m.affected ? ['', `Affected housing units: ${m.affected}`] : []), '', 'Draft from the records:', m.justification,
].join('\n');

/* ---------- The Word file ---------- */

const xml = v => String(v ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rPr = (bold, size = 24) => `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? '<w:b/><w:bCs/>' : ''}${size ? `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` : ''}</w:rPr>`;
const run = (text, bold, size) => `<w:r>${rPr(bold, size)}${String(text).split('\t').map((t, i) => `${i ? '<w:tab/>' : ''}<w:t xml:space="preserve">${xml(t)}</w:t>`).join('')}</w:r>`;
/** A paragraph; its properties go in the order Word's schema wants them. */
function p(runs, { jc = 'both', keep = false, num = false, border = false, tabs = '', after = 0, ind = '', bold = false, size = 24 } = {}) {
  return `<w:p><w:pPr><w:pStyle w:val="NoSpacing"/>${keep ? '<w:keepNext/>' : ''}${num ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`
    + `${border ? '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="1" w:color="auto"/></w:pBdr>' : ''}${tabs}`
    + `${after ? `<w:spacing w:after="${after}" w:line="276" w:lineRule="auto"/>` : ''}${ind}<w:jc w:val="${jc}"/>${rPr(bold, size)}</w:pPr>${runs}</w:p>`;
}
const blank = () => p('');
const text = (t, o = {}) => p(run(t, o.bold, o.size ?? 24), o);
const DATA = { tabs: '<w:tabs><w:tab w:val="left" w:pos="3600"/><w:tab w:val="left" w:pos="3960"/></w:tabs>', ind: '<w:ind w:left="3960" w:hanging="3240"/>', size: 0 };
/** A table, without borders unless `lines`: `widths` in twentieths of a point, `rows` of cells, each cell its paragraphs' XML. */
const grid = (widths, rows, lines = false) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="${lines ? 'single' : 'none'}" w:sz="${lines ? 4 : 0}" w:space="0" w:color="auto"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="0000"/></w:tblPr>`
  + `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  + rows.map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${cell || p('')}</w:tc>`).join('')}</w:tr>`).join('') + '</w:tbl>';
/** A signature: its caption, room to sign, then the name in capitals and bold, the position and the office (if any). */
const signature = (caption, s = {}, jc = 'left') => [caption ? text(caption, { jc, keep: true }) : '', blank(), blank(), blank(),
  text((s.name || '').toUpperCase(), { jc, bold: true, keep: true }), text(s.position || '', { jc, keep: true }), s.office ? text(s.office, { jc }) : ''].join('');
/** Every paragraph of `x` kept with the next, so Word moves the block to the next page whole rather than split it. */
const together = x => x.replace(/<w:pStyle w:val="NoSpacing"\/>(?!<w:keepNext\/>)/g, '<w:pStyle w:val="NoSpacing"/><w:keepNext/>');
/** The General Manager signs and is addressed by name and position only, without an office line (user, 2026-12-09). */
const approverOf = (m, s = {}) => (m.roles[2] === 'gm' ? { ...s, office: '' } : s);

/**
 * The memo's body XML. `m` is suspensionMemo's, with the engineer's edits; `date` the memo's date (yyyy-MM-dd); `sig`
 * the signatories by role, `prepared` included, each {name, position, office}.
 */
export function memoBodyXml(m, date, sig) {
  const [checked, recommending] = m.roles.map(r => sig[r] || {}), approving = approverOf(m, sig[m.roles[2]]);
  const person = s => [text((s.name || '').toUpperCase(), { bold: true, jc: 'left' }), text(s.position || '', { jc: 'left' }), s.office ? text(s.office, { jc: 'left' }) : ''].join('');
  const head = [['FOR:', person(approving)], ...(m.roles[2] === 'gm' ? [['THRU:', person(recommending)]] : []), ['SUBJECT:', text(m.subject, { bold: true })]];
  const paras = t => t.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).flatMap(x => [text(x.replace(/\s*\n\s*/g, ' ')), blank()]).join('');
  const section = (title, body) => (body.trim() ? text(title, { bold: true, num: true }) + blank() + paras(body) : '');
  // The Revision of Contract: a bordered table, its head in bold, in 10-point type.
  const cell = (t, bold, last) => String(t).split('\n').map(x => text(x, { bold, size: 20, jc: last ? 'left' : 'center' })).join('');
  const t = m.table;
  const revision = t ? text(t.title, { bold: true, num: true }) + blank() + text(t.intro) + blank()
    + grid(t.widths, [t.head, ...t.rows].map((r, i) => r.map((x, j) => cell(x, i === 0, j === r.length - 1))), true) + blank() : '';
  const [fmd, fsg] = (m.budget || []).map(r => sig[r] || {});
  return [
    blank(), blank(), // below the letterhead, as in the template's own memo
    text(longDate(date)), blank(), text('MEMORANDUM', { bold: true }), blank(),
    grid([1980, 7092], head.flatMap(([label, cell], i) => [[text(label), cell], ...(i < head.length - 1 ? [[blank(), blank()]] : [])])),
    p('', { border: true }), blank(),
    text(m.opening), blank(), text('Hereunder are pertinent data and information, to wit:'), blank(),
    text('Contractual Data:', { bold: true, num: true }), blank(),
    ...m.rows.map(([label, value, sub]) => p(`${run(label, false, 0)}${run(`\t:\t${value}`, false, 0)}`, { ...DATA, after: sub ? 0 : 240 })
      + (sub ? p(run(sub, false, 0), { ...DATA, ind: '<w:ind w:left="3960"/>', after: 240 }) : '')),
    section('Justification', m.justification),
    m.affected ? section('Number of Affected Housing Units', m.affected) : '',
    revision,
    section('Recommendation', m.recommendation),
    m.funds ? text(m.funds) + blank() : '',
    // All the signatories on one page, with their room to sign (user, 2026-12-09).
    together([
      text('For consideration.'), blank(), blank(),
      grid([4536, 4536], [[signature('Prepared By:', sig.prepared), signature('Checked and reviewed by:', checked)]]),
      blank(), blank(), signature('Recommending Approval:', recommending, 'center'),
      // A VO with cost: the budget certified by FMD and FSG before the approver signs (Annex F).
      ...(m.budget?.length ? [blank(), blank(), text('Certified Budget Allocation: ___________', { jc: 'left' }), grid([4536, 4536], [[signature('', fmd), signature('', fsg)]])] : []),
      blank(), blank(), signature('Approved By:', approving, 'center'), // the last keepNext has nothing after it to pull
    ].join('')),
  ].join('');
}

/**
 * The letter to the contractor (a CTE's or a VO's `m.letter` paragraphs), from the approver, with the contractor's
 * receipt and conforme. `to` is {name, position, address (lines), salutation}; `signer` {name, position, office}.
 */
export function letterBodyXml(m, date, to, signer, contractor) {
  const left = o => ({ jc: 'left', ...o });
  signer = approverOf(m, signer);
  return [
    blank(), blank(), text(longDate(date), left()), blank(), blank(),
    text((to.name || '').toUpperCase(), left({ bold: true })),
    ...[to.position, contractor, ...String(to.address || '').split('\n')].map(x => (x || '').trim()).filter(Boolean).map(x => text(x, left())), blank(),
    text(to.salutation || 'Dear Sir/Madam:', left()), blank(),
    ...m.letter.flatMap(x => [text(x), blank()]),
    text('Very truly yours,', left({ keep: true })), blank(), blank(), blank(),
    text((signer.name || '').toUpperCase(), left({ bold: true, keep: true })), text(signer.position || '', left({ keep: !!signer.office })), signer.office ? text(signer.office, left()) : '', blank(),
    text('RECEIPT ACKNOWLEDGED AND CONFORME:', left({ bold: true, keep: true })),
    ...['Signature over Printed Name', 'Official Designation', 'Date'].flatMap(x => [blank(), text('_______________________________', left({ keep: true })), text(x, left())]),
  ].join('');
}

/** The template's parts with `body` and the running header filled in, as a .docx. */
async function fill(template, body, running) {
  const files = await unzip(template, true), utf8 = new TextDecoder(), put = (name, f) => { files[name] = new TextEncoder().encode(f(utf8.decode(files[name]))); };
  put('word/document.xml', x => x.replace('{{BODY}}', () => body));
  if (files['word/header1.xml']) put('word/header1.xml', x => x.replace('{{RUNNING}}', () => xml(running)));
  return globalThis.SheetExport.zip(Object.entries(files));
}
/** The letter to the contractor as a .docx, on the same letterhead. */
export const letterDocx = (template, m, date, to, signer, contractor) => fill(template, letterBodyXml(m, date, to, signer, contractor), '');

/** The memo as a .docx: the template's parts with the body and the running header filled in. */
export const memoDocx = (template, m, date, sig) => fill(template, memoBodyXml(m, date, sig), m.running);
