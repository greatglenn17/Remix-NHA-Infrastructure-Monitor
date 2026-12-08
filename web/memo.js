// Memorandums recommending an order for approval (MC 2020-053, formats of MC 2021-028), as an editable Word file built
// on the district's own memo (shared/memo-template.docx: its letterhead, styles and page set-up, with {{BODY}} where the
// memo goes and {{RUNNING}} in the later pages' header). Covers the suspension orders for now: WSO, CWSO and WRO.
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
/** 90 as "Ninety", 215 as "Two Hundred Fifteen" (days, so below a million). */
export function inWords(n) {
  n = Math.floor(Number(n) || 0);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${inWords(n % 100)}` : ''}`;
  return `${inWords(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${inWords(n % 1000)}` : ''}`;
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

/**
 * Everything the memo says about `order` (a WSO, CWSO or WRO document of `docs`): its names, the contractual data, the
 * signatory roles and the draft justification. `letterDate` is the contractor's letter (yyyy-MM-dd or '').
 */
export function suspensionMemo({ project, docs, order, letterDate = '' }) {
  const long = L.orderLabel(order.documentName), short = shortLabel(order.documentName);
  const tag = short.replace(' No. ', ' ').replace(/^(P?CWSO) /, '$1'); // "WRO 2", "CWSO1.1", as in the subject
  const resumption = /work resumption/i.test(order.documentName), kind = resumption ? 'WRO' : /continuance/i.test(long) ? 'CWSO' : 'WSO';
  const cost = L.currentCost(project, docs), { ws, chain, total } = suspensionOf(order, docs);
  const roles = suspensionChain(cost, total);
  const eff = effective(order), partial = isPartial(order.documentName), reason = ws ? L.remarkField(ws.remarks, 'Reason') : '';
  const where = project.location ? ` located at ${project.location}` : '';

  // Contractual data: the contract, then each order before this one in date order, the VOs and TEs, this order last.
  const rows = [];
  const row = (label, value, sub = '') => { if (String(value ?? '').trim()) rows.push([label, String(value), sub]); };
  const duration = Number(project.contractDurationDays) || 0;
  row('Project Title', project.name);
  row('Contractor', project.contractor);
  row('Original Contract Cost', peso(L.originalCost(project)));
  row('Original Contract Duration', duration ? `${duration} Calendar Days` : '');
  row('Board Resolution', project.boardResolution);
  row('Notice of Award', longDate(project.noticeOfAward));
  row('Notice to Proceed', longDate(project.noticeToProceed));
  row('Start-up Date', longDate(project.dateStarted));
  row('Original Completion Date', longDate(project.completionDateOriginal || L.lastDay(project.dateStarted, duration) || ''));
  const mark = d => (/^approved$/i.test(d.status || '') ? '' : ' (for approval)');
  const orderRow = (d, label = shortLabel(d.documentName)) => {
    if (/work resumption/i.test(d.documentName)) { row(label, longDate(effective(d)) + mark(d)); return; }
    const why = L.isSuspension(d) ? L.remarkField(d.remarks, 'Reason') : '';
    const end = endOf(d);
    row(label, `${days(d)} calendar days${mark(d)}`, `(${longDate(effective(d))}${end ? ` – ${longDate(end)}` : ''})${why ? ` due to ${why}` : ''}`);
  };
  L.byEffectivity(docs.filter(d => d !== order && /work (suspension|resumption)/i.test(d.documentName || '') && (!eff || !effective(d) || effective(d) < eff)))
    .forEach(d => orderRow(d));
  const vos = L.byOrderNumber(docs.filter(d => /^variation order/i.test(d.documentName || '')));
  vos.forEach(d => {
    const name = d.documentName, cut = name.indexOf(' - '), n = Number(name.slice(cut + 3).replace(/PHP|,/gi, '').trim());
    const why = L.remarkField(d.remarks, 'Reason');
    row(`V.O. No. ${/\bNo\.\s*(\S+)/.exec(name)?.[1] || ''}`, `${cut > 0 && Number.isFinite(n) ? peso(n) : name}${why ? ` (due to ${why})` : ''}${mark(d)}`);
  });
  if (vos.some(d => /^approved$/i.test(d.status || ''))) row('Revised Contract Cost', peso(cost));
  const tes = L.byOrderNumber(docs.filter(d => /^time extension/i.test(d.documentName || '')));
  tes.forEach(d => {
    const no = /\bNo\.\s*([^\s(-]+)/i.exec(d.documentName)?.[1] || '', n = Number(/(\d+)\s*Days/i.exec(d.documentName)?.[1]) || 0;
    const why = L.remarkField(d.remarks, 'Reason');
    row(`Time Extension No. ${no}`, `${n} Calendar Days${why ? ` (due to ${why})` : ''}${mark(d)}`);
  });
  const added = L.addedDays(docs);
  if (added > 0) {
    row('Revised Contract Duration', `${duration + added} Calendar Days`);
    row('Revised Completion Date', longDate(L.revisedCompletion(project, docs)));
  }
  orderRow(order, `${short} (This ${kind})`);

  // The justification, drafted from the records for the engineer to check and finish.
  const letter = letterDate ? `In a letter dated ${longDate(letterDate)}, the contractor` : 'The contractor';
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
  const contract = `the contract: ${project.name}${where}`;
  const recommendation = kind === 'WRO'
    ? `That the ${long} (${tag}) effective on ${longDate(eff)} for ${contract}, BE APPROVED, subject to existing laws, rules and regulations.`
    : `That the proposed ${long} (${tag}) equivalent to ${daysText(days(order))} due to the above-mentioned reasons that affect the schedule of date of completion of ${contract}, BE APPROVED, subject to existing laws and regulations.`;
  return {
    kind, long, short, partial, cost, totalDays: total, roles,
    subject: `REQUEST FOR APPROVAL OF ${long} (${tag}) COVERING THE CONTRACT OF ${project.contractor || '-'} FOR ${project.name}${where}`.toUpperCase(),
    running: `Request for Approval of ${long} covering the contract of ${project.contractor || '-'} for ${project.name}${where}`,
    opening: `We are respectfully submitting for consideration and approval of the ${TITLE[roles[2]]} the ${long} (${tag}) for ${contract} being undertaken by ${(project.contractor || '-').replace(/\.$/, '')}.`,
    rows, justification: justification.join('\n\n'), affected, recommendation,
    fileName: `${short} - ${project.name}`.replace(/[^A-Za-z0-9 .,()_-]/g, '_').trim().slice(0, 120),
  };
}

/** What the AI draft is given besides the letter (functions/memoDraft.js): the order, the contractual data and the records draft. */
export const factsText = (m, order) => [
  `Order: ${m.long} (${m.partial ? 'partial' : 'full'})`, `Order remarks: ${order.remarks || '-'}`,
  `Days suspended with this order: ${m.totalDays}`, '', 'Contractual data:',
  ...m.rows.map(([label, value, sub]) => `${label}: ${value}${sub ? ` ${sub}` : ''}`),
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
/** A table without borders: `widths` in twentieths of a point, `rows` of cells, each cell its paragraphs' XML. */
const grid = (widths, rows) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblLook w:val="0000"/></w:tblPr>`
  + `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  + rows.map(r => `<w:tr>${r.map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${cell || p('')}</w:tc>`).join('')}</w:tr>`).join('') + '</w:tbl>';
/** A signature: its caption, room to sign, then the name in capitals and bold, the position and the office. */
const signature = (caption, s = {}, jc = 'left') => [text(caption, { jc, keep: true }), blank(), blank(), blank(),
  text((s.name || '').toUpperCase(), { jc, bold: true, keep: true }), text(s.position || '', { jc, keep: true }), text(s.office || '', { jc })].join('');

/**
 * The memo's body XML. `m` is suspensionMemo's, with the engineer's edits; `date` the memo's date (yyyy-MM-dd); `sig`
 * the signatories by role, `prepared` included, each {name, position, office}.
 */
export function memoBodyXml(m, date, sig) {
  const [checked, recommending, approving] = m.roles.map(r => sig[r] || {});
  const person = s => [text((s.name || '').toUpperCase(), { bold: true, jc: 'left' }), text(s.position || '', { jc: 'left' }), text(s.office || '', { jc: 'left' })].join('');
  const head = [['FOR:', person(approving)], ...(m.roles[2] === 'gm' ? [['THRU:', person(recommending)]] : []), ['SUBJECT:', text(m.subject, { bold: true })]];
  const paras = t => t.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean).flatMap(x => [text(x.replace(/\s*\n\s*/g, ' ')), blank()]).join('');
  const section = (title, body) => (body.trim() ? text(title, { bold: true, num: true }) + blank() + paras(body) : '');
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
    section('Recommendation', m.recommendation),
    text('For consideration.'), blank(), blank(),
    grid([4536, 4536], [[signature('Prepared By:', sig.prepared), signature('Checked and reviewed by:', checked)]]),
    blank(), blank(), signature('Recommending Approval:', recommending, 'center'), blank(), blank(), signature('Approved By:', approving, 'center'),
  ].join('');
}

/** The memo as a .docx: the template's parts with the body and the running header filled in. */
export async function memoDocx(template, m, date, sig) {
  const files = await unzip(template, true), utf8 = new TextDecoder(), put = (name, f) => { files[name] = new TextEncoder().encode(f(utf8.decode(files[name]))); };
  put('word/document.xml', x => x.replace('{{BODY}}', () => memoBodyXml(m, date, sig)));
  if (files['word/header1.xml']) put('word/header1.xml', x => x.replace('{{RUNNING}}', () => xml(m.running)));
  return globalThis.SheetExport.zip(Object.entries(files));
}
