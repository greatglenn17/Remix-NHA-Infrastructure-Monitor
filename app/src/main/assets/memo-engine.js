// The phone's side of the website's memos: MemoEngine.kt loads this page in a hidden WebView and calls these
// functions with the project's records in the website's shape, so the app makes the same Word files as the website
// (web/memo.js, copied into the app's assets at build time; see app/build.gradle.kts).
import './export.js'; // globalThis.SheetExport: the zip writer the .docx comes out of
import * as M from './memo/memo.js';
import * as L from './memo/logic.js';
import * as K from './memo/checklists.js';
import { peso } from './memo/print.js';

const base64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const asset = name => fetch(name).then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); });
const template = () => asset('memo-template.docx');
/** [role, label, position, office] of MEMO_ROLES. */
const role = r => M.MEMO_ROLES.find(x => x[0] === r);
// The memos tell an order or billing from the others by identity: take the list's own copy of the one sent.
const own = (list, x) => list.find(d => d.uuid && d.uuid === x.uuid) || x;

export const engine = {
  /**
   * The checklists of a developer request (or a billing as one), each with its items as [key, group, text] and its
   * printed form's signers ({kind, labels}), and which to show first.
   */
  checklists: (r, project, cbia, payments, docs) => {
    const { lists, first } = K.checklistsFor(r, { project, cbia, payments: payments || [] }), cost = L.currentCost(project, docs || []);
    return { first, lists: lists.map(c => {
      const { kind, list } = K.signersOf(c, cost);
      return { id: c.id, title: c.title, items: K.itemsOf(c), signers: { kind, labels: list.map(([label]) => label.replace(/:$/, '').replace(/ as to completeness.*$/, '')) } };
    }) };
  },
  /** Checklist `id` of request `r` on its circular's printed form (K.checklistHtml), a whole A4 page for BlueBookPrint; `names` typed for its signers. */
  checklistPage: (r, project, docs, id, ticks, preparer, names) => {
    const c = K.CHECKLISTS.find(x => x.id === id), order = r.paymentUuid ? null : M.orderOfRequest(r, docs);
    const sheet = K.checklistHtml({ c, project, ticks, ref: order ? M.shortLabel(order.documentName) : '', cost: L.currentCost(project, docs), preparer, names: names || [] });
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page { size: A4; margin: 12mm; } body { margin: 0; }</style></head><body>${sheet}</body></html>`;
  },
  /** Billing `p` (a ProjectPayment) as the request the checklists take (K.billingAsRequest). */
  billingAsRequest: p => K.billingAsRequest(p),
  /** The order a request asks for, or null (M.orderOfRequest). */
  orderOfRequest: (r, docs) => M.orderOfRequest(r, docs) || null,
  /** The memo of `order` with the line the form shows above it, and its signatories' labels. */
  orderMemo: (project, docs, order, letterDate, mode) => {
    const m = M.orderMemo({ project, docs, order: own(docs, order), letterDate, mode: mode || M.contractModeOf({}, project) });
    const why = m.kind === 'CTE' ? `${m.totalDays} days asked` : m.kind === 'VO' ? `${peso(Math.abs(m.amount))}, ${m.percent.toFixed(2)}% of the original cost` : `${m.totalDays} days suspended with this order`;
    const cap = m.kind === 'VO' ? ` Additive VOs with this one: ${m.additivePercent.toFixed(2)}% of the original cost${m.additivePercent > 10 ? ', past the 10% limit: check before you send it.' : ' (limit 10%).'}` : '';
    const signers = [...m.roles.map((r, i) => [r, `${['Checked and reviewed by', 'Recommending approval', 'Approved by'][i]} (${role(r)[1]})`, role(r)[2], role(r)[3]]),
      ...(m.budget || []).map(r => [r, `Certified budget allocation (${role(r)[1]})`, role(r)[2], role(r)[3]])];
    return { ...m, note: `Contract cost ${peso(m.cost)}, ${why}: MC 2020-053 has it approved by the ${role(m.roles[2])[1]}.${cap}`, signers };
  },
  /** What the AI draft is told about the order (M.factsText). */
  facts: (project, docs, order, letterDate) => {
    const o = own(docs, order);
    return M.factsText(M.orderMemo({ project, docs, order: o, letterDate }), o);
  },
  memoDocx: async (m, date, sig) => base64(await M.memoDocx(await template(), m, date, sig)),
  letterDocx: async (m, date, to, sig, contractor) => base64(await M.letterDocx(await template(), m, date, to, M.signatoryOf(sig, m.roles[2]), contractor)),
  /** A suspension's, continuance's or resumption's notice to the contractor, as an .xlsx (M.noticeXlsx). */
  noticeXlsx: async (m, date, to, sig, contractor, project) => base64(await M.noticeXlsx(await asset('notice-template.xlsx'), m, date, to, sig, contractor, project)),
  /** The contract modes as [key, label], and the one kept (or implied) for `project` by its memo settings `kept`. */
  contractModes: () => Object.entries(M.CONTRACT_MODES),
  contractMode: (kept, project) => M.contractModeOf(kept || {}, project),
  /** The billing memo of `payment`, with its line and signatories, and the laws an advance can cite. */
  billingMemo: args => {
    const m = M.billingMemo({ ...args, payment: own(args.payments, args.payment) });
    const signers = m.roles.map((r, i) => [r, `${i === 0 ? 'Signed by' : i === m.roles.length - 1 ? 'Approved by' : 'Recommending approval'} (${role(r)[1]})`, role(r)[2], role(r)[3]]);
    const note = `${peso(m.amount)} of a ${peso(m.cost)} contract: ${m.roles.length > 2 ? 'over PHP 50M, FOR the General Manager THRU the Regional Manager' : 'PHP 50M and below, FOR the Regional Manager'}.`;
    return { ...m, note, signers, advance: L.isAdvance(args.payment), laws: Object.keys(M.BILLING_LAWS) };
  },
  notarizedOf: (docs, cbia) => M.notarizedOf(docs, cbia) || '',
  /** Whether `ref` is an uploaded attachment the AI can read. */
  uploaded: ref => Boolean(L.storagePathOf(ref)),
};

globalThis.nhaCall = async (id, name, json) => {
  try {
    const value = await engine[name](...JSON.parse(json));
    globalThis.NhaMemo.result(id, true, JSON.stringify(value ?? null));
  } catch (e) {
    globalThis.NhaMemo.result(id, false, String((e && e.stack) || e));
  }
};
globalThis.NhaMemo?.ready();
