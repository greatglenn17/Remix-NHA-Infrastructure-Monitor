// Web viewer. Screens mirror the Android app (ui/dashboard, ui/detail). It writes only a new or edited issue, a weekly report's weather (saveEdit),
// made the way RecordSync writes so the phones take it, a new account's profile (signUp), your own name, position and
// office (editProfile), and the Super Admin's approvals and roles on the Users page (setUser).
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail,
  createUserWithEmailAndPassword,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, terminate, clearIndexedDbPersistence, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, updateDoc, query, where, onSnapshot, runTransaction, writeBatch,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getStorage, connectStorageEmulator, ref, getDownloadURL, getBytes, uploadBytes } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js';
import { firebaseConfig, driveClientId } from './firebase-config.js';
import { DRIVE_SCOPE, driveFiles, copyToDrive } from './drive.js';
import * as L from './logic.js';
import * as P from './print.js';
import * as M from './memo.js';
import * as K from './checklists.js';
import { readChartWorkbook } from './chart-excel.js';
import { readAbstractWorkbook } from './apa-excel.js';
import './shared/export.js'; // sets globalThis.SheetExport: the Excel and Word downloads of the print pages

// `?emulator` on localhost talks to `firebase emulators:start --project demo-nha` instead of the live project.
const emulator = new URLSearchParams(location.search).has('emulator') && ['localhost', '127.0.0.1'].includes(location.hostname);
const app = initializeApp(emulator
  ? { apiKey: 'demo', projectId: 'demo-nha', authDomain: 'localhost', storageBucket: 'demo-nha.appspot.com' }
  : firebaseConfig);
// getAuth() without its popup/redirect helper: email and password only, so no Google sign-in iframe or
// script loads and the Content-Security-Policy in firebase.json can block frames and other script hosts.
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
// Records kept in the browser, as Room keeps them on the phone: a page shows them at once, and the server sends only what changed.
const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const storage = getStorage(app);
if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
}

const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Admin', ENGINEER_ADMIN: 'Engineer Admin', FIELD_ENGINEER: 'Field Engineer',
  VIEWER: 'Viewer', SUPER_VIEWER: 'Super Viewer',
};
const SCHEDULE_ORDER = /time extension|work suspension|work resumption/i;
// PortfolioCounts: the banner's one row of filters, each a count of projects. Red for the critical ones, quiet for the rest.
// The last two are web only: the phone shows a late critical issue on its Issues tab and a quiet project on its card.
const COUNTS = [
  { kind: 'overdue', label: 'Overdue', icon: 'warning', tone: 'behind' },
  { kind: 'behind', label: 'Behind schedule', icon: 'trending_down', tone: 'behind' },
  { kind: 'billingAhead', label: 'Billing ahead of work', icon: 'payments', tone: 'watch' },
  { kind: 'waiting', label: 'Waiting approval', icon: 'hourglass_top', tone: 'watch' },
  { kind: 'dueSoon', label: 'Due in 30 days', icon: 'event', tone: 'watch' },
  { kind: 'issue', label: 'Late critical issue', icon: 'notification_important', tone: 'behind' },
  { kind: 'stale', label: 'No recent field update', icon: 'update', tone: 'watch' },
];
// The dashboard's Sort (L.dashboardOrder); the first is the default.
const SORTS = { attention: 'Needs attention first', name: 'Name, A to Z', done: 'Work done, least first', due: 'Days left, fewest first', cost: 'Contract cost, largest first' };
// PortfolioCounts.TERM_HELP, from the same thresholds as ProjectAttention (the phone's sync chip terms are left out).
const TERM_HELP = [
  ['Overdue', 'Unfinished projects past their completion date (the revised one, if any).'],
  ['Behind schedule', 'Work done is 10% or more behind the plan. A smaller gap reads "slipping" on the card and the project stays On-going.'],
  ['Billing ahead of work', 'Billed is more than 10% ahead of work done, for example billed 65%, work done 38.50%.'],
  ['Waiting approval', 'Projects with a variation order, time extension, suspension or resumption not yet approved.'],
  ['Due in 30 days', 'Unfinished projects whose completion date (the revised one, if any) is 30 days away or less.'],
  ['Late critical issue', 'Projects with a critical issue still Pending after its target date.'],
  ['No recent field update', 'Unfinished projects, not suspended, with no weekly report added in 14 days or more (counted from the start date until the first report).'],
  ['Bar colours', 'Work done is blue on plan or slipping, amber from 10% behind, red from 15% behind or once overdue, green when finished. Billed is violet.'],
];
// A project's figures, each with the day it is for: the header's plan is today's; a report's and an abstract's are their own day's.
const FIGURE_HELP = [
  ['Work done', "The project's actual accomplishment: the latest abstract's overall, or without one the latest weekly report's actual."],
  ['Bar chart plan today', "What the approved bar chart plans to be done by today: a revised chart from the day it takes effect, with days under approved suspensions not counted. A time extension moves the completion date, not this plan. Without a chart it reads \"target\", the project's own."],
  ['Behind, slipping, ahead', 'Work done minus the plan, in % of the whole project: plan 78.00% and work done 41.25% is 36.75% behind. From 10% behind it is Behind schedule; less reads "slipping".'],
  ['Filed against', "The target a weekly report states, as the bar chart stood when it was filed: Filed against on the Weekly reports tab, Target % on the Monthly tab, and Target Accomplishment in the report prints. The Summary leaves it out and keeps one plan, the header's; its weekly card shows the report's actual for the week's last day."],
  ['Abstract plan (Target) and +/-', "An abstract sets the bar chart's plan on its \"As of\" date beside the work it measured, so its figures are for that day, not today, and its +/- can differ from the header's, which is against today's plan. Without a bar chart the lines have no target and Overall uses the project's own."],
  ['Billed', "Net billings under Payments in pesos, as a share of the current contract cost. Status of billing counts lots, not pesos."],
  ['Lots and units', "Status of construction and the Lots tab count the saleable lots drawn on the plan, which can differ from the profile's No. of units. Status of billing counts against the profile's No. of units when it has one, as the Billing abstract does, else against the lots drawn. The Lots tab's billed marks are set lot by lot, so they can differ from the billings under Payments; its average lot progress counts every lot alike and covers the lots only, so it is not Work done."],
];
const figuresHelp = () => `<button type="button" class="text-btn help-btn" data-figures-help>${icon('info', 'sm')}What these figures mean</button>`;

// Big screens and projectors zoom the page (style.css, .zoomable) only where the browser reports the zoom
// (Element.currentCSSZoom): the plan editor needs it to turn a click into a point on the plan.
if ('currentCSSZoom' in Element.prototype) document.documentElement.classList.add('zoomable');

const main = document.getElementById('app');
// "What these figures mean" (figuresHelp) on any redraw, whole page or one sheet.
main.addEventListener('click', e => { if (e.target.closest('[data-figures-help]')) showTermHelp(FIGURE_HELP); });
const who = document.getElementById('who');
const side = document.getElementById('side');
const s = {
  user: null, claims: {}, profile: {}, projects: null, projectsError: null, loaded: {},
  payments: new Map(), docs: new Map(), requests: new Map(), weekly: new Map(), issues: new Map(), unsub: [], unsubPage: [], page: null,
  filter: null, mineOnly: false, q: '', sort: 'attention',
};

/** Escapes text for HTML; every value from Firestore goes through it. */
// The loading picture (a crane raising a house beside an NHA signboard) stands in for the word; the word stays for screen readers.
const loading = what => `<img src="loading.svg" alt="" width="150" height="100"><span class="sr-only">${what}</span>`;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name, cls = '') => `<span class="icon ${cls}" aria-hidden="true">${name}</span>`;
/**
 * The house confirm, in place of the browser's: a small dialog with the question, what it means, Cancel (focused, so
 * Enter or Esc keeps things as they are) and the action named on its button ("Delete billing"), rose when it destroys.
 * Resolves true when the action is chosen.
 */
function ask(question, { action = 'OK', cancel = 'Cancel', danger = false, detail = '' } = {}) {
  if (cancel && document.querySelector('dialog.ask[data-question]')) return Promise.resolve(false);
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'help ask';
    if (cancel) d.dataset.question = '';
    d.innerHTML = `<h2>${esc(question)}</h2>${detail ? `<p>${esc(detail)}</p>` : ''}
      <div class="actions">${cancel ? `<button type="button" class="text-btn" data-no>${esc(cancel)}</button>` : ''}<button type="button" class="btn${danger ? ' danger' : ''}" data-yes>${esc(action)}</button></div>`;
    const finish = ok => {
      d.close(); d.remove(); resolve(ok);
      if (s.page?.redraw) { s.page.redraw = false; setTimeout(() => drawProject(s.page)); }
    };
    if (cancel) d.querySelector('[data-no]').onclick = () => finish(false);
    d.querySelector('[data-yes]').onclick = () => finish(true);
    d.addEventListener('cancel', e => { e.preventDefault(); finish(false); });
    document.body.append(named(d));
    d.showModal();
    d.querySelector(cancel ? '[data-no]' : '[data-yes]').focus();
  });
}
/** The house alert: a short title, what happened under it, and OK. */
const tell = (title, detail = '') => ask(title, { action: 'OK', cancel: null, detail });
const DISCARD = { action: 'Discard', cancel: 'Keep editing', danger: true };
/** A delete or remove question, "Delete X? What goes. This cannot be undone.", asked with its first sentence as the title. */
function askDanger(text, action = text.split(' ')[0]) {
  const cut = text.lastIndexOf('? ');
  return ask(cut < 0 ? text : text.slice(0, cut + 1), { action, danger: true, detail: cut < 0 ? '' : text.slice(cut + 2) });
}

let dialogCount = 0;
/** Names a dialog by its heading, so a screen reader announces it. */
const named = d => { const h = d.querySelector('h2'); if (h) { h.id ||= `dialog-title-${++dialogCount}`; d.setAttribute('aria-labelledby', h.id); } return d; };
/** A form's errors one to a line, as the bar chart lists them, in its error box (role="alert", so they are still read out). */
const showErrors = (err, errors) => { err.innerHTML = `<ul class="bc-errors">${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`; };
const today = () => new Date().toLocaleDateString('en-CA'); // yyyy-MM-dd in the viewer's time zone
const pct = n => `${(Number(n) || 0).toFixed(2)}%`;
const clamp = f => Math.max(0, Math.min(1, f || 0));
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

// Cmd+K (Ctrl+K elsewhere) jumps to the dashboard search.
document.addEventListener('keydown', e => {
  const q = document.getElementById('q');
  if (q && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); q.focus(); q.select(); }
});

/**
 * Once a new page has drawn, focus goes to its heading (or, for another section of the open project, to the tab just
 * chosen; on a print view or an error, to its back link), so keyboard and screen-reader users start there and hear
 * where they are. main itself is not a live region: every live snapshot redraws it, and a screen reader would read
 * the whole page each time. What must be heard goes through announce, or is a role="alert" message.
 */
function land() {
  if (!s.land) return;
  const to = (s.land === 'tab' && currentTab()) || main.querySelector('.print-bar .back') || main.querySelector('h1') || main.querySelector('.back');
  if (!to) return; // still loading: the next draw lands
  s.land = null;
  const note = document.getElementById('saved');
  announce(note.hidden ? '' : note.textContent); // a save that opened this page (New project) is still said
  // The user already moved on while it loaded (typing in search, a header link): focus stays where they put it.
  const at = document.activeElement;
  if (at && at !== document.body && at !== s.landFrom && at.isConnected) return;
  if (to.tagName === 'H1') to.tabIndex = -1;
  to.focus({ preventScroll: true });
}

/** The open section's link the user can see: the sidebar's (this very address first, so a Progress view's own link), else the project's tab. */
const currentTab = () => [side.querySelector(`a[href="${CSS.escape(location.hash)}"]`), side.querySelector('[aria-current="page"]'), main.querySelector('nav.tabs [aria-current="page"]')].find(e => e?.offsetParent);

/**
 * The sidebar (768px and up; style.css): All projects, the open project's five sections under its name (the open section's
 * views under it) and its audit log, and Users for the Super Admin. Hidden when signed out and on a print view. Under 768px the project's tab row does this job.
 */
function drawSide() {
  const m = PAGE.exec(location.hash), open = m && s.page?.id === m[1] ? s.page : null;
  side.hidden = !s.user || m?.[2] === 'print';
  if (side.hidden) return;
  const admin = s.claims.role === 'SUPER_ADMIN';
  // The audit log is a view of Documents by its address, and a place of its own here, after Documents.
  const audits = L.canViewAuditLogs(s.claims), onAudit = audits && m?.[2] === 'documents' && m[3] === 'audit-log';
  const at = m ? (onAudit ? 'audit' : SECTIONS.some(x => x[0] === m[2]) ? m[2] : 'summary') : location.hash === '#/users' && admin ? 'users' : 'home';
  const link = (href, ic, label, key) => `<a href="${href}"${key === at ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
  const name = open?.project?.name || '';
  // The open section's views (Progress, Documents, Actual Accomplishment) as links under it, once the project has loaded; the
  // full sidebar only, where they take the place of the chips on its page (style.css), so each carries its chip's count as a
  // number. Only the open section's, so the sidebar fits a laptop's window without scrolling.
  const recs = type => (open?.records || []).filter(r => r.type === type);
  const counts = open?.project ? L.chipCounts(recs('pending_documents'), recs('developer_requests'), recs('project_issues')) : {};
  const word = x => L.CHIP_COUNT_WORDS[x] || 'waiting'; // in the tooltip and read aloud: the number alone keeps each name to one line
  const sub = (key, label) => {
    // Actual Accomplishment's two are its switch's (abstractSwitch): there once the project has an abstract, Weekly at the tab's own address.
    const actual = key === 'actual', views = actual ? (recs('project_abstracts').length ? ['Weekly', 'Monthly'] : []) : CHIPS[key] || [];
    const list = !open?.project || key !== at ? [] : key === 'progress' ? progressViews(open.project) : views;
    const view = actual ? (/^monthly/.test(m[3] || '') ? 'Monthly' : 'Weekly') : list.find(x => L.chipSlug(x) === m[3]) || open?.chips[key];
    const to = x => (actual ? (x === 'Monthly' ? '/monthly' : '') : `/${L.chipSlug(x)}`);
    return list.length ? `<div class="side-sub" role="group" aria-label="${label.replace(/<[^>]+>/g, '')}">${list.map(x => `<a href="#/p/${esc(m[1])}/${key}${to(x)}"${x === view ? ' aria-current="true"' : ''}>${esc(x)}${counts[x] ? ` <span class="chip-n" title="${counts[x]} ${word(x)}">${counts[x]}<span class="sr-only"> ${word(x)}</span></span>` : ''}</a>`).join('')}</div>` : '';
  };
  // On the home page (full sidebar only): every project by name, with its Work done and the bar's colour, to jump straight in.
  const jump = at === 'home' && s.projects?.length ? `<div class="side-projects" role="group" aria-label="Go to a project"><p class="side-name">Projects</p>
    ${[...s.projects].sort((a, b) => String(a.name).localeCompare(b.name)).map(p => `<a href="#/p/${esc(p.projectUuid)}"><i class="dot t-${workTone(p)}" aria-hidden="true"></i>
      <span class="sp-body"><span class="sp-name">${esc(p.name)}</span>
      <span class="sp-bar t-${workTone(p)}"><i style="width:${clamp((Number(p.actualAccomplishment) || 0) / 100) * 100}%"></i></span><small>${esc(pct(p.actualAccomplishment))} done</small></span></a>`).join('')}</div>` : '';
  const html =`${link('#/', 'apartment', '<span class="tab-long">All projects</span><span class="tab-short">Projects</span>', 'home')}${jump}
    ${m && !open?.error && open?.project !== null ? `<div class="side-group" role="group" aria-label="${esc(name || 'Project')}"><p class="side-name" aria-hidden="true">${esc(name)}</p>
      ${SECTIONS.map(([key, label, ic]) => link(`#/p/${esc(m[1])}${key === 'summary' ? '' : `/${key}`}`, ic, label, key) + sub(key, label)).join('')}
      ${audits ? link(`#/p/${esc(m[1])}/documents/audit-log`, 'history', 'Audit log', 'audit') : ''}</div>` : ''}
    ${appCard()}
    <a class="side-about" href="#/" role="button">${icon('info')}<span>About</span></a>
    ${admin ? link('#/users', 'manage_accounts', 'Users', 'users') : ''}`;
  // A live redraw (the project's name arriving) keeps focus on the link that had it; a new page lands by itself (land).
  const had = !s.land && side.contains(document.activeElement) && document.activeElement.getAttribute('href');
  drawOnce(side, html);
  if (had && !side.contains(document.activeElement)) side.querySelector(`a[href="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
}

// The latest Android release, from the update.json the phones check (same site); the sidebar offers its APK.
let appRelease = null;
fetch('update.json', { cache: 'no-cache' }).then(r => r.json()).then(u => { appRelease = u; drawSide(); }).catch(() => {});
// About opens a dialog, not a page: its link only looks like the others.
side.addEventListener('click', e => { if (e.target.closest('.side-about')) { e.preventDefault(); showAbout(); } });

/** The app's "About NHA Monitor", for the website: what it is (and is not), who made it, the current app version. */
function showAbout() {
  const d = document.createElement('dialog');
  d.className = 'help about';
  d.innerHTML = `<h2>About NHA Monitor</h2>
    <h3>About this site</h3>
    <p>This is not an official application of the National Housing Authority (NHA). It was made by Engr. Glenn C. Aprovechado for the
      Bulacan District Office to help monitor its projects. Other NHA district offices are welcome to try it.</p>
    <p>For official records and reports, follow NHA's own systems and documents.</p>
    <h3>Made by</h3>
    <p><b>ENGR. GLENN C. APROVECHADO</b><br><span class="muted">Principal Engineer C · Bulacan District Office</span></p>
    <h3>Website and app</h3>
    <p>Made for NHA Bulacan District Office · Region III. The website and the Android app share the same records.${appRelease?.versionName ? ` Latest app: version ${esc(appRelease.versionName)}.` : ''}</p>
    <form method="dialog"><button class="text-btn">Close</button></form>`;
  d.addEventListener('close', () => d.remove());
  document.body.append(named(d));
  d.showModal();
}

function appCard() {
  const url = appRelease?.apkDownloadUrl || '';
  if (!/^https:\/\/github\.com\/greatglenn17\//.test(url)) return ''; // only our own releases
  return `<a class="side-app" href="${esc(url)}" rel="noopener" title="Download the NHA Monitor app for Android, version ${esc(appRelease.versionName)}">${icon('phone_android')}
    <span class="tab-short">App</span><span class="tab-long sa-text">Android app <small>v${esc(appRelease.versionName)}</small></span><span class="tab-long sa-dl">${icon('download', 'sm')}</span></a>`;
}

/** Writes `html` into `el` unless it already holds exactly that (drawn here, untouched since), so an alert is read once. */
function drawOnce(el, html) {
  if (el.drawn === html && el.drawnFirst && el.drawnFirst === el.firstChild) return;
  el.innerHTML = el.drawn = html;
  el.drawnFirst = el.firstChild;
}

/** Says `text` to screen readers through one status line outside main, which redraws never replace; '' clears it. */
function announce(text, wait = 100) {
  const say = document.getElementById('say');
  clearTimeout(announce.t);
  say.textContent = '';
  // Emptied first and filled a moment later, so the same words twice are read twice.
  if (text) announce.t = setTimeout(() => { say.textContent = text; }, wait);
}

/**
 * After a save: one quiet line at the foot of the window, there until the next key or click, and the same words for
 * screen readers. Only called once the write has gone through.
 */
function savedNote(text = 'Saved. Phones get it on their next sync.') {
  const note = document.getElementById('saved');
  note.textContent = text; note.hidden = false;
  announce(text);
}
for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, e => { if (!e.repeat) document.getElementById('saved').hidden = true; }, true);

/** Every bar on a freshly opened screen fills in once; later redraws (typing in search) stay still. */
function freshScreen() {
  main.dataset.fresh = '';
  clearTimeout(freshScreen.t);
  freshScreen.t = setTimeout(() => delete main.dataset.fresh, 900);
}

/** A Firestore query this account may run: non-seesAll accounts must filter by assignedUids or the rules reject it. */
function scoped(name, ...filters) {
  const base = collection(db, name);
  return L.seesAll(s.claims) ? query(base, ...filters) : query(base, ...filters, where('assignedUids', 'array-contains', s.user.uid));
}

/** Live records of one type grouped by project, for the dashboard. */
function listenRecords(type, into) {
  return onSnapshot(scoped('records', where('type', '==', type)), snap => {
    into.clear();
    for (const d of snap.docs) {
      const r = L.parseRecord({ ...d.data(), uuid: d.id });
      if (r.isDeleted) continue;
      const pid = d.data().projectUuid;
      if (!into.has(pid)) into.set(pid, []);
      into.get(pid).push(r);
    }
    s.loaded[type] = true;
    redrawDashboard();
  }, e => {
    // A listener that fails stops for good: say so on the dashboard instead of showing its records as none.
    console.warn(`records ${type}:`, e.code || e);
    s.loaded[type] = L.errorText(e, 'this account cannot read them', 'they could not be read');
    redrawDashboard();
  });
}

onAuthStateChanged(auth, async user => {
  // signUp signs the new account in and out again; the sign-in screen stays until it is done.
  if (user && signingUp) return;
  s.unsub.forEach(u => u()); s.unsub = [];
  s.unsubPage.forEach(u => u()); s.unsubPage = [];
  s.user = user; s.projects = null; s.projectsError = null; s.loaded = {}; s.payments.clear(); s.docs.clear(); s.requests.clear(); s.weekly.clear(); s.issues.clear(); s.page = null; s.profile = {};
  document.body.classList.toggle('signed-out', !user);
  if (!user) {
    who.innerHTML = '';
    drawSide();
    const after = afterSignUp; afterSignUp = null;
    if (after) return renderSignIn('', after.note, after.email);
    // A failed sign-up signs out too; its form and message stay.
    return document.getElementById('signup') ? undefined : renderSignIn();
  }
  // Fresh token: the role claim may have changed since this browser last signed in.
  s.claims = (await user.getIdTokenResult(true)).claims;
  // Name and position for the weekly form's "Prepared by" when the project has none saved (signatoriesFor).
  getDoc(doc(db, 'users', user.uid)).then(d => {
    s.profile = { name: d.get('displayName') || '', title: d.get('position') || '', office: d.get('office') || '', about: d.get('aboutMe') || '', photo: d.get('photoDataUrl') || '' };
    drawWho(); redrawDashboard(); // the greeting's name
  }).catch(() => {});
  drawWho();
  s.unsub.push(onSnapshot(scoped('projects'), snap => {
    s.projectsError = null;
    s.projects = snap.docs.map(d => ({ ...d.data(), projectUuid: d.id }))
      .filter(p => p.isDeleted !== true && p.name);
    redrawDashboard();
  }, e => { console.warn('projects:', e.code || e); s.projectsError = L.errorText(e, 'This account cannot read the project list.', 'Reload the page to try again.'); redrawDashboard(); }));
  s.unsub.push(listenRecords('project_payments', s.payments), listenRecords('pending_documents', s.docs),
    // For the attention flags: requests not yet packaged, the newest weekly report (no field update in 14 days), critical issues past target.
    listenRecords('developer_requests', s.requests), listenRecords('weekly_reports', s.weekly), listenRecords('project_issues', s.issues));
  route();
});

window.addEventListener('hashchange', () => s.user && route());
// A print page's top over every printed page (P.repeatTop), for Print and the browser's own Ctrl+P alike.
window.addEventListener('beforeprint', () => { const sheet = document.getElementById('sheet'); if (sheet) P.repeatTop(sheet); });
window.addEventListener('afterprint', () => { const sheet = document.getElementById('sheet'); if (sheet) P.undoRepeatTop(sheet); });

// #/p/<project>[/progress|/chart|/actual[/<as-of date>|/monthly[/<date>]]|/payments|/documents|/print/<weekly report>|/drive]
const PAGE = /^#\/p\/([\w-]+)(?:\/(progress|chart|actual|payments|documents|print|drive)(?:\/(monthly\/[\d-]*|[\w-]+))?)?$/;

function route() {
  const m = PAGE.exec(location.hash);
  // Leaving the dashboard for a project: Back brings the dashboard to the same place, focus on that project's card.
  if (m && document.getElementById('grid')) s.back = { y: window.scrollY, id: m[1] };
  window.scrollTo(0, 0);
  s.land = m && s.page?.id === m[1] ? 'tab' : 'page';
  s.landFrom = document.activeElement;
  drawSide();
  // The Saved line belongs to the page it was said on; only a save that opens a page itself (New project) carries it over.
  if (!savedNote.keep) document.getElementById('saved').hidden = true;
  savedNote.keep = false;
  document.title = 'NHA Monitor';
  // Another section of the open project: keep its listeners and redraw.
  if (m && s.page?.id === m[1]) {
    Object.assign(s.page, { section: m[2] || 'summary', sub: m[3] || null, note: '', billing: null, next: null });
    freshScreen();
    return drawProject(s.page);
  }
  s.unsubPage.forEach(u => u()); s.unsubPage = []; s.page = null;
  if (location.hash === '#/users' && s.claims.role === 'SUPER_ADMIN') return renderUsers();
  if (m) renderProject(m[1], m[2] || 'summary', m[3] || null); else renderDashboard();
}

/* ---------- Sign in (LoginScreen: brand gradient hero beside the form) ---------- */

/** Messages for errors that say nothing about whether an account exists; null for the rest. */
const authTrouble = err => (err.code === 'auth/too-many-requests' ? 'Too many tries. Wait a few minutes, then try again.'
  : err.code === 'auth/network-request-failed' ? 'No internet connection. Check it and try again.' : null);

function renderSignIn(message = '', note = '', email = '') {
  main.innerHTML = `
    <div class="signin">
      <section class="hero">
        <img class="hero-logo" src="logo.svg" alt="" width="72" height="72">
        <h1>National Housing Authority</h1>
        <p>Infrastructure Monitoring System</p>
        <small>REGION III • BULACAN DISTRICT OFFICE</small>
        <p class="unofficial">Unofficial app. Not issued or endorsed by the National Housing Authority. Made for the Bulacan District Office; other district offices are welcome to try it.</p>
      </section>
      <form id="signin" class="signin-form" novalidate>
        <h2>Sign in</h2>
        <p class="muted">Use the same email and password as the NHA Monitor app.${emulator ? ' <b>Local emulator.</b>' : ''}</p>
        <label class="field">Email address <input name="email" type="email" autocomplete="username" value="${esc(email)}" required></label>
        <label class="field">Password <input name="password" type="password" autocomplete="current-password" required></label>
        <p class="error" role="alert">${esc(message)}</p>
        ${note ? `<p class="note" role="status">${esc(note)}</p>` : ''}
        <button type="submit" class="btn">Sign in</button>
        <div class="row"><button type="button" id="reset" class="text-btn">Forgot password?</button></div>
        <p class="muted switch">Don't have an account? <button type="button" id="to-sign-up" class="text-btn">Create account</button></p>
      </form>
    </div>`;
  const form = document.getElementById('signin');
  form.onsubmit = async e => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!email || !form.password.value) return renderSignIn('Enter your email and password.');
    form.querySelector('[type=submit]').disabled = true;
    try {
      await signInWithEmailAndPassword(auth, email, form.password.value);
    } catch (err) {
      // One message for unknown email and wrong password, so the page never says which emails have accounts.
      renderSignIn(['auth/invalid-credential', 'auth/user-not-found', 'auth/wrong-password', 'auth/invalid-email', 'auth/user-disabled'].includes(err.code)
        ? 'Wrong email or password. Try again, or reset your password.'
        : authTrouble(err) || 'Could not sign in. Try again in a moment.');
      document.querySelector('#signin [name=email]').value = email;
    }
  };
  document.getElementById('to-sign-up').onclick = () => renderSignUp();
  if (email) form.password.focus();
  document.getElementById('reset').onclick = async () => {
    const email = form.email.value.trim();
    if (!email) return renderSignIn('Type your email first, then choose Forgot password.');
    // The same note whether or not the email has an account.
    const sent = 'If this email has an NHA Monitor account, a password reset link is on its way. Check your inbox and spam folder.';
    try { await sendPasswordResetEmail(auth, email); renderSignIn('', sent); } catch (err) {
      const trouble = authTrouble(err);
      if (trouble) renderSignIn(trouble); else renderSignIn('', sent);
    }
  };
}

let signingUp = false, afterSignUp = null;

/** LoginScreen in sign-up mode: the same fields, and only the Field Engineer and Viewer roles. */
function renderSignUp(message = '', f = { role: 'FIELD_ENGINEER' }) {
  const v = name => esc(f[name] || '');
  const role = (value, title, sub) => `<label class="check role"><input type="radio" name="role" value="${value}"${f.role === value ? ' checked' : ''}>
    <span><b>${title}</b><small class="muted">${sub}</small></span></label>`;
  main.innerHTML = `
    <div class="signin">
      <section class="hero">
        <img class="hero-logo" src="logo.svg" alt="" width="72" height="72">
        <h1>National Housing Authority</h1>
        <p>Infrastructure Monitoring System</p>
        <small>REGION III • BULACAN DISTRICT OFFICE</small>
        <p class="unofficial">Unofficial app. Not issued or endorsed by the National Housing Authority. Made for the Bulacan District Office; other district offices are welcome to try it.</p>
      </section>
      <form id="signup" class="signin-form" novalidate>
        <button type="button" id="to-sign-in" class="text-btn back">${icon('arrow_back', 'sm')}Back to sign in</button>
        <h2>Create account</h2>
        <p class="muted">The same account works in the NHA Monitor app.${emulator ? ' <b>Local emulator.</b>' : ''}</p>
        <div class="name-row">
          <label class="field">First name <input name="firstName" autocomplete="given-name" value="${v('firstName')}" required></label>
          <label class="field mi">M.I. <input name="middleInitial" maxlength="3" autocomplete="additional-name" value="${v('middleInitial')}"></label>
          <label class="field">Last name <input name="lastName" autocomplete="family-name" value="${v('lastName')}" required></label>
        </div>
        <label class="field">Email address <input name="email" type="email" autocomplete="email" value="${v('email')}" required></label>
        <label class="field">Password <input name="password" type="password" autocomplete="new-password" minlength="6" required></label>
        <label class="field">Retype password <input name="confirm" type="password" autocomplete="new-password" required></label>
        <label class="field">Position / designation (optional) <input name="position" autocomplete="organization-title" placeholder="e.g. Supervising Project Engineer" value="${v('position')}"></label>
        <label class="field">Office / department / region (optional) <input name="office" autocomplete="organization" placeholder="e.g. NHA Regional Office III" value="${v('office')}"></label>
        <fieldset class="roles"><legend>Initial user role</legend>
          ${role('FIELD_ENGINEER', 'Field Engineer', 'Reports, payments, weather and issues')}
          ${role('VIEWER', 'Viewer', 'Read-only dashboard')}
        </fieldset>
        <p class="muted small">Engineer Admin access is given by the Super Admin after you register. Adding and editing start once the Super Admin approves your account.</p>
        <p class="error" role="alert">${esc(message)}</p>
        <button type="submit" class="btn">Create account</button>
      </form>
    </div>`;
  const form = document.getElementById('signup');
  document.getElementById('to-sign-in').onclick = () => renderSignIn('', '', form.email.value.trim());
  form.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const errors = L.signUpErrors(f);
    if (errors.length) return renderSignUp(errors.join(' '), f);
    form.querySelector('[type=submit]').disabled = true;
    const trouble = await signUp(f);
    if (trouble) renderSignUp(trouble, f);
  };
}

/**
 * ProjectViewModel.authenticateWithFirebase(isSignUp): the Auth account, then its users/{uid} profile (from which
 * syncUserCustomClaims sets the role and alerts the Super Admin), then back to sign in like the app. An account whose
 * profile never saved gets it on the next try. Returns the error to show, or null.
 */
async function signUp(f) {
  const email = f.email.trim().toLowerCase(), password = f.password.trim();
  signingUp = true;
  try {
    let user;
    try {
      ({ user } = await createUserWithEmailAndPassword(auth, email, password));
    } catch (err) {
      if (err.code !== 'auth/email-already-in-use') throw err;
      // The app's retry: the same email and password sign in, and finish a profile an earlier try left unsaved.
      ({ user } = await signInWithEmailAndPassword(auth, email, password).catch(() => ({})));
      if (!user || (await getDoc(doc(db, 'users', user.uid))).exists()) throw err;
    }
    await setDoc(doc(db, 'users', user.uid), L.newProfile(user.uid, f, Date.now()));
    afterSignUp = { email, note: `Account created for ${email}. Type your password to sign in. You can view projects now; adding and editing start once the Super Admin approves your account.` };
    await signOut(auth);
    return null;
  } catch (err) {
    if (auth.currentUser) await signOut(auth).catch(() => {});
    return err.code === 'auth/email-already-in-use' ? 'This email is already registered. Go back and sign in instead.'
      : err.code === 'auth/invalid-email' ? 'Invalid email address format.'
        : err.code === 'auth/weak-password' ? 'Password must be at least 6 characters long.'
          : authTrouble(err) || 'Registration failed. Check your details and try again.';
  } finally {
    signingUp = false;
  }
}

/* ---------- Profile (EditProfileDialog) ---------- */

/** The profile picture, else the first letter of the name or email, in a circle. */
const avatar = (cls = '') => (s.profile.photo
  ? `<img class="avatar ${cls}" src="${esc(s.profile.photo)}" alt="">`
  : `<span class="avatar ${cls}" aria-hidden="true">${esc((s.profile.name || s.user.email || '?').charAt(0).toUpperCase())}</span>`);

/**
 * The header's account menu: picture, name and role; opened, the email, position, About me, then Edit profile, the theme
 * and Sign out. The theme button (theme.js) moves in here, keeping its handler.
 */
function drawWho() {
  if (!s.user) return;
  const role = `${ROLE_LABELS[s.claims.role] || 'No role yet'} · ${L.isWriter(s.claims) ? 'can edit' : 'read only'}`;
  const name = s.profile.name || s.user.email, wasOpen = who.querySelector('details')?.open;
  const theme = document.getElementById('theme');
  who.innerHTML = `
    ${s.claims.role === 'SUPER_ADMIN' ? `<a class="text-btn who-users" href="#/users">${icon('manage_accounts', 'sm')}<span class="lbl">Users</span></a>` : ''}
    <details class="acct"${wasOpen ? ' open' : ''}>
      <summary aria-label="Account: ${esc(name)}">${avatar()}<span class="acct-who"><b>${esc(name)}</b><small>${icon(L.isWriter(s.claims) ? 'edit' : 'visibility', 'sm')}${esc(role)}</small></span>${icon('expand_more', 'sm')}</summary>
      <div class="acct-menu">
        <div class="acct-head">${avatar('big')}<div><b>${esc(name)}</b><small>${esc(s.user.email)}</small><small class="acct-role">${esc(role)}</small>
          ${s.profile.title ? `<small>${esc(s.profile.title)}${s.profile.office ? `, ${esc(s.profile.office)}` : ''}</small>` : ''}</div></div>
        <div class="acct-about"><h3>About me</h3><p>${s.profile.about ? esc(s.profile.about) : '<span class="muted">Nothing yet. Add a few words in Edit profile.</span>'}</p></div>
        <button id="profile" class="acct-item" type="button">${icon('person', 'sm')}Edit profile</button>
        <span class="acct-theme"></span>
        <button id="out" class="acct-item" type="button">${icon('logout', 'sm')}Sign out</button>
      </div>
    </details>`;
  if (theme) { theme.className = 'acct-item'; who.querySelector('.acct-theme').replaceWith(theme); }
  document.getElementById('out').onclick = async () => {
    await signOut(auth);
    // A shared office computer: the next person must not see this account's kept records and plans.
    // shortcut: with this site open in another tab the records stay until the last tab signs out; fine for one tab a desk.
    await Promise.allSettled([terminate(db).then(() => clearIndexedDbPersistence(db)), globalThis.caches?.delete(PLAN_CACHE)]);
    location.reload();
  };
  document.getElementById('profile').onclick = () => { who.querySelector('details').open = false; editProfile(); };
}
// The account menu closes on a click outside it or Esc.
document.addEventListener('click', e => { const m = who.querySelector('details[open]'); if (m && !m.contains(e.target)) m.open = false; });
document.addEventListener('keydown', e => {
  const m = who.querySelector('details[open]');
  if (e.key === 'Escape' && m) { m.open = false; m.querySelector('summary').focus(); }
});

/** A picked image as a small square JPEG data URL (center crop), small enough to keep in the profile document. */
async function squareJpeg(file, size = 192) {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
  img.close();
  return c.toDataURL('image/jpeg', 0.85);
}

/** "Update Profile & Position": the name, position and office every phone and printed form shows for this account. */
async function editProfile() {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const done = () => { d.close(); d.remove(); };
  let stored;
  let loadError = '';
  try { stored = await getDoc(doc(db, 'users', s.user.uid)); } catch (x) { stored = null; loadError = `Your profile could not be loaded. ${L.errorText(x, 'This account cannot read its profile.', 'Close this and try again.')}`; }
  const v = name => esc(stored?.get(name) || '');
  d.innerHTML = `<form novalidate>
    <h2>Update profile &amp; position</h2>
    <p class="muted">Your name, picture, position and office, and a few words about you.</p>
    <label class="field">Full name<input name="fullName" autocomplete="name" value="${v('displayName')}" required></label>
    <label class="field">Position / title<input name="position" autocomplete="organization-title" placeholder="e.g. Supervising Project Engineer" value="${v('position')}" required></label>
    <label class="field">Office / department / region<input name="office" autocomplete="organization" placeholder="e.g. NHA Regional Office III" value="${v('office')}" required></label>
    <div class="field">Profile picture<div class="pic-row"><span class="pic-preview"></span>
      <label class="text-btn pic-pick">${icon('photo_camera', 'sm')}Choose a picture<input type="file" name="pic" accept="image/*" class="sr-only"></label>
      <button type="button" class="text-btn" data-pic-remove>Remove</button></div></div>
    <label class="field">About me<textarea name="about" rows="3" maxlength="500" placeholder="e.g. Project engineer for the Bulacan housing projects since 2019.">${v('aboutMe')}</textarea></label>
    <div class="form-foot"><p class="error" role="alert">${esc(loadError)}</p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn"${loadError ? ' disabled' : ''}>Save changes</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  let photo = stored?.get('photoDataUrl') || '';
  const preview = d.querySelector('.pic-preview'), remove = d.querySelector('[data-pic-remove]');
  const showPic = () => {
    preview.innerHTML = photo ? `<img class="avatar big" src="${esc(photo)}" alt="Your profile picture">` : `<span class="avatar big" aria-hidden="true">${esc((form.fullName.value || s.user.email || '?').charAt(0).toUpperCase())}</span>`;
    remove.hidden = !photo;
  };
  form.pic.onchange = async () => {
    const file = form.pic.files[0];
    if (!file) return;
    try { photo = await squareJpeg(file); err.textContent = ''; } catch { err.textContent = 'That file could not be read as a picture. Choose a JPG or PNG.'; }
    form.pic.value = '';
    showPic();
  };
  remove.onclick = () => { photo = ''; showPic(); };
  showPic();
  const values = () => ({ name: form.fullName.value.trim(), position: form.position.value.trim(), office: form.office.value.trim(), about: form.about.value.trim(), photo });
  const initial = JSON.stringify(values());
  const close = async () => (JSON.stringify(values()) === initial || await ask('Discard your changes to your profile?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values();
    if (!f.name || !f.position || !f.office) { err.textContent = 'Fill in your full name, position and office.'; return; }
    if (JSON.stringify(f) === initial) { done(); return; }
    // An account without a profile gets it from the app; a profile made here would have no role for the claims function.
    if (!stored?.exists()) { err.textContent = 'Sign in to the NHA Monitor app once to set up your profile, then try again.'; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      // syncUserProfile's fields; role, approval and "See all projects" stay as they are.
      await updateDoc(doc(db, 'users', s.user.uid), { displayName: f.name, position: f.position, office: f.office, aboutMe: f.about, photoDataUrl: f.photo, updatedAt: Date.now() });
      s.profile = { name: f.name, title: f.position, office: f.office, about: f.about, photo: f.photo };
      drawWho(); redrawDashboard();
      done(); savedNote('Profile saved.');
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot change its profile.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/* ---------- Users (ManageUsersDialog), Super Admin only ---------- */

function renderUsers() {
  document.title = 'Users · NHA Monitor';
  main.innerHTML = `
    <a class="text-btn back" href="#/">${icon('arrow_back', 'sm')}All projects</a>
    <div class="users-head"><h1>Manage users &amp; roles</h1>
      <p class="muted">A new role or approval applies the next time that person opens the app or this website.</p></div>
    <p class="note users-msg" hidden></p>
    <ul class="user-cards" id="users"><li class="empty">${loading('Loading users…')}</li></ul>`;
  const list = document.getElementById('users'), msg = main.querySelector('.users-msg');
  let users = [];
  const say = text => { msg.textContent = text; msg.hidden = !text; announce(text); };
  land();
  s.unsubPage.push(onSnapshot(collection(db, 'users'), snap => {
    users = L.manageableUsers(snap.docs.map(d => L.userRow(d.id, d.data())));
    // The list is rebuilt: focus goes back to the same control of the same person (Approve is gone once approved).
    const at = document.activeElement?.closest?.('#users [data-uid], #users [data-sees-all]');
    const uid = at && (at.dataset.uid || at.dataset.seesAll);
    const again = at && (at.dataset.role ? `[data-uid="${CSS.escape(uid)}"][data-role="${at.dataset.role}"]` : at.dataset.seesAll ? `[data-sees-all="${CSS.escape(uid)}"]` : `[data-uid="${CSS.escape(uid)}"][data-approve], [data-uid="${CSS.escape(uid)}"][aria-pressed="true"]`);
    list.innerHTML = users.length ? users.map(userCard).join('') : '<li class="empty">No other users have registered yet.</li>';
    if (again) list.querySelector(again)?.focus();
  }, e => { list.innerHTML = `<li class="empty error"><span role="alert">Could not load users. ${esc(L.errorText(e, 'This account cannot read the user list.', 'Reload the page to try again.'))}</span></li>`; }));
  list.onclick = async e => {
    const b = e.target.closest('button[data-uid]');
    const user = b && users.find(u => u.uid === b.dataset.uid);
    if (!user || b.getAttribute('aria-pressed') === 'true') return;
    if (b.dataset.approve !== undefined) setUser(user, { approved: true }, `${user.name} is approved. It applies the next time they open the app.`, say);
    // One click on the wrong segment would change what a person can open, so a role change asks first.
    else if (await ask(`Change ${user.name} to ${ROLE_LABELS[b.dataset.role]}?`, { action: 'Change role',
      detail: `They are ${ROLE_LABELS[user.role || 'FIELD_ENGINEER']} now. The new role applies the next time they open the app or this website.` })) {
      setUser(user, { role: b.dataset.role }, `${user.name} is now ${ROLE_LABELS[b.dataset.role]}. It applies the next time they open the app.`, say);
    }
  };
  list.onchange = e => {
    const user = users.find(u => u.uid === e.target.dataset.seesAll);
    if (!user) return;
    const on = e.target.checked;
    setUser(user, { seesAllProjects: on }, on ? `${user.name} can now open every project, view only. It applies the next time they open the app.`
      : `${user.name} now sees only their own projects. It applies the next time they open the app.`, say);
  };
}

/** One account: approval, the four roles and "See all projects" (not for a Super Viewer, who already sees all). */
function userCard(u) {
  const role = u.role || 'FIELD_ENGINEER'; // as the claims function reads a profile without one
  const about = [u.position, u.office].filter(Boolean).join(' · ');
  return `<li class="card user-card">
    <div class="uc-who"><b>${esc(u.name)}</b>
      ${u.email && u.email !== u.name ? `<span class="muted small">${esc(u.email)}</span>` : ''}
      ${about ? `<span class="muted small">${esc(about)}</span>` : ''}</div>
    ${u.approved ? '' : `<div class="uc-approve"><span class="waiting">Waiting for approval: can only view</span>
      <button class="btn" data-uid="${esc(u.uid)}" data-approve>Approve</button></div>`}
    <div class="seg" role="group" aria-label="Role of ${esc(u.name)}">${L.ASSIGNABLE_ROLES.map(r =>
      `<button data-uid="${esc(u.uid)}" data-role="${r}" aria-pressed="${r === role}">${ROLE_LABELS[r]}</button>`).join('')}</div>
    ${role === 'SUPER_VIEWER' ? '' : `<label class="check"><input type="checkbox" data-sees-all="${esc(u.uid)}"${u.seesAllProjects ? ' checked' : ''}>
      <span>See all projects <small class="muted">Others' projects open view only</small></span></label>`}
  </li>`;
}

/** ProjectViewModel.approveUser / setUserRole / setUserSeesAll: one users/{uid} update; syncUserCustomClaims does the rest. */
async function setUser(user, change, done, say) {
  if (!navigator.onLine) return say('You are offline. Connect to the internet, then try again.');
  main.querySelectorAll(`[data-uid="${CSS.escape(user.uid)}"], [data-sees-all="${CSS.escape(user.uid)}"]`).forEach(el => { el.disabled = true; });
  try {
    await updateDoc(doc(db, 'users', user.uid), L.userChange(user, change));
    say(done);
  } catch (err) {
    say(`Could not change it. ${L.errorText(err, 'This account cannot change users.', 'Try again.')}`);
    // The listener only redraws on a change, so put the controls back as they were.
    main.querySelectorAll(`[data-uid="${CSS.escape(user.uid)}"], [data-sees-all="${CSS.escape(user.uid)}"]`).forEach(el => { el.disabled = false; });
    const box = main.querySelector(`[data-sees-all="${CSS.escape(user.uid)}"]`);
    if (box) box.checked = user.seesAllProjects;
  }
}

/* ---------- Dashboard (DashboardScreen + PortfolioCounts + PortfolioRow) ---------- */

/** One project as the dashboard sees it (ProjectViewModel's PortfolioItem). */
const RECORD_TYPES = ['project_payments', 'pending_documents', 'developer_requests', 'weekly_reports', 'project_issues'];
const RECORD_WORDS = { project_payments: 'billings', pending_documents: 'orders', developer_requests: 'developer requests', weekly_reports: 'weekly reports', project_issues: 'issues' };
/** The record types whose listener failed. */
const failedTypes = () => RECORD_TYPES.filter(t => typeof s.loaded[t] === 'string');
/** The dashboard's one notice when some records could not load: what is missing and why, so no card reads as "none". */
function notLoaded() {
  const failed = failedTypes();
  if (!failed.length) return '';
  const words = failed.map(t => RECORD_WORDS[t]);
  const list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0];
  return `<p class="alert warning">${icon('warning', 'sm')}<span>The ${esc(list)} could not load (${esc(s.loaded[failed[0]])}). Flags that depend on them are left out. Reload the page to try again.</span></p>`;
}

function itemOf(project) {
  const docs = s.docs.get(project.projectUuid) || [];
  // Without the orders the chart's plan would drop approved suspensions: keep the target and status the phone saved.
  const p = typeof s.loaded.pending_documents === 'string' ? project : L.withSchedule(project, docs, today());
  const billed = L.billedTotal((s.payments.get(p.projectUuid) || []).filter(x => !L.isAdvance(x)));
  const cost = L.currentCost(p, docs);
  const lastUpdate = L.latestReportDay(s.weekly.get(p.projectUuid) || []);
  const flags = L.flagsWithout(L.attentionFlags(p, docs, billed, today(), s.requests.get(p.projectUuid) || [], lastUpdate, s.issues.get(p.projectUuid) || []), failedTypes());
  return { p, docs, billed, cost, lastUpdate, flags, waiting: L.waitingApproval(docs) };
}

/** Label on the left; value and a note (schedule variance, amount) on the right; the bar beneath. A figure (`L.isFigure`) is set in the mono; a value in words is not. */
function progressLine(label, value, note, noteTone, fraction, tone, big = false) {
  return `<div class="pl${big ? ' big' : ''}">
    <div class="pl-head"><span>${esc(label)}</span><b class="${L.isFigure(value) ? 'fig' : 'word'}">${esc(value)}</b>${note ? `<small class="n-${noteTone}">${note}</small>` : ''}</div>
    <div class="bar ${tone}" role="img" aria-label="${esc(label)} ${esc(value)}"><i style="width:${(clamp(fraction) * 100).toFixed(1)}%"></i></div>
  </div>`;
}

// Bar: green when finished; blue on plan or slipping under 10%; amber from 10% behind; red from 15% behind or
// once past the completion date (PortfolioRow.varianceColor's thresholds, plus the web's overdue rule).
const workTone = (p, level = L.varianceLevel(L.slippage(p))) => (L.isCompleted(p) ? 'ok' : L.daysOverdue(p, today()) > 0 ? 'behind' : level === 'ok' || level === 'neutral' ? 'primary' : level);
function workDone(p, big, plan = '') {
  const now = today(), level = L.varianceLevel(L.slippage(p));
  const tone = workTone(p, level);
  // The header names what the gap is measured against (today's bar chart plan, else the stored target).
  const basis = plan && !L.isCompleted(p) && L.daysOverdue(p, now) === 0 ? ` · ${plan}` : '';
  const note = (tone === 'watch' || tone === 'behind' ? icon('warning', 'sm') : '') + esc(L.scheduleText(p, now) + basis);
  const noteTone = tone !== 'primary' ? tone : level === 'ok' ? 'ok' : 'muted';
  return progressLine('Work done', pct(p.actualAccomplishment), note, noteTone, (Number(p.actualAccomplishment) || 0) / 100, tone, big);
}
// Billed % needs the billings and the orders (approved variation orders change the contract cost). A project page
// (onPage) has its own; a card's may not have loaded.
const billedFailed = () => ['project_payments', 'pending_documents'].some(t => typeof s.loaded[t] === 'string');
const billedLine = (it, big, onPage = big) => (billedFailed() && !onPage
  ? progressLine('Billed', 'Not loaded', '', 'muted', 0, 'billed') : progressLine('Billed', L.billedLabel(it.billed, it.cost),
  it.billed > 0 ? esc(L.formatPhp(it.billed)) : '', 'muted', it.cost > 0 ? it.billed / it.cost : 0, 'billed', big));
/** The status badge on cards and the project header; an overdue project says so instead of "On-going". */
function statusBadge(p) {
  const late = L.daysOverdue(p, today());
  return late ? `<span class="badge lv-behind">Overdue by ${late} ${late === 1 ? 'day' : 'days'}</span>`
    : (b => `<span class="badge lv-${b.level}">${esc(L.shownWord(b.text))}</span>`)(L.badgeStatus(p));
}

// The dashboard's view lives in the hash, #/?flag=overdue&q=road&mine=1&sort=name, so it can be linked and survives a
// reload. A bare #/ (the back link) keeps the view as it was; an unknown value is the default.
function readDashboardHash() {
  const at = location.hash.indexOf('?');
  if (at < 0) return;
  const h = new URLSearchParams(location.hash.slice(at + 1));
  s.filter = COUNTS.some(c => c.kind === h.get('flag')) ? h.get('flag') : null;
  s.q = h.get('q') || '';
  s.mineOnly = h.get('mine') === '1';
  s.sort = Object.hasOwn(SORTS, h.get('sort') ?? '') ? h.get('sort') : 'attention';
}
function writeDashboardHash() {
  const h = String(new URLSearchParams(Object.entries({ flag: s.filter, q: s.q, mine: s.mineOnly ? '1' : '', sort: s.sort === 'attention' ? '' : s.sort }).filter(([, v]) => v)));
  const want = h ? `#/?${h}` : '#/';
  if (location.hash !== want) history.replaceState(null, '', want);
}

function renderDashboard() {
  freshScreen();
  readDashboardHash();
  main.innerHTML = `
    <section class="card portfolio" id="portfolio"></section>
    <div class="toolbar">
      <label class="search">${icon('search')}<input id="q" type="search" placeholder="Search projects or staff" aria-label="Search projects" value="${esc(s.q)}"><kbd>${MAC ? '⌘' : 'Ctrl'} K</kbd></label>
      <div class="seg" id="scope" role="group" aria-label="Which projects"></div>
      <label class="sort">Sort<select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}"${k === s.sort ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <span class="count" id="shown" role="status"></span>
      ${L.canCreateProject(s.claims) ? `<button class="btn" id="project-add">${icon('add_circle', 'sm')}New project</button>` : ''}
      <button class="text-btn" id="csv" disabled>${icon('download', 'sm')}Download list</button>
      <button class="text-btn help-btn" id="help">${icon('info')}What these mean</button>
    </div>
    <div class="home">
      <ul class="grid" id="grid"></ul>
      <aside class="rail" id="rail" aria-label="Across your projects"></aside>
    </div>`;
  document.getElementById('q').oninput = e => { s.q = e.target.value; redrawDashboard(); };
  document.getElementById('sort').onchange = e => { s.sort = e.target.value; redrawDashboard(); };
  // The projects shown now, after filter, search and sort, with the figures on their cards.
  document.getElementById('csv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([L.dashboardCsv(s.shown, today(), !billedFailed())], { type: 'text/csv;charset=utf-8' }));
    a.download = `NHA projects ${today()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  document.getElementById('help').onclick = () => showTermHelp();
  if (L.canCreateProject(s.claims)) document.getElementById('project-add').onclick = () => projectForm();
  if (s.projects === null || RECORD_TYPES.some(t => !s.loaded[t])) announce('Loading projects…');
  redrawDashboard();
}

/**
 * CreateProjectDialog and EditProjectDialog. Without `c`: a new project, written as a phone uploads one, then its
 * "Project Creation" audit entry. With the open project's `c`: its saved fields that changed, one revision up, with
 * the "Project Edit" audit entry.
 */
function projectForm(c = null) {
  const project = c?.project;
  const d = document.createElement('dialog');
  d.className = 'help edit-form wk-form';
  const start = project ? L.projectStart(project, today()) : { implementingOffice: 'Bulacan District Office', projectType: L.PROJECT_TYPES[0], landUnit: L.LAND_UNITS[0],
    dateStarted: today(), assignedStaff: s.profile.name || '', completedOn: today(), final: '100', scope: [{}] };
  const v = key => esc(start[key] ?? '');
  const custom = !L.PROJECT_TYPES.includes(start.projectType);
  const opt = (value, cur) => `<option${value === cur ? ' selected' : ''}>${esc(value)}</option>`;
  // A saved item's weight rides along: with no amounts at all the items keep the weights they had.
  const row = (r = {}) => `<div class="wk-row"><label class="field">Item<input data-f="name" value="${esc(r.name ?? '')}"></label>
    <label class="field">Amount<input data-f="amount" inputmode="decimal" placeholder="0.00" value="${esc(r.amount ?? '')}"></label>
    <input type="hidden" data-f="weightPct" value="${esc(r.weightPct ?? '')}">
    <button type="button" class="icon-btn" data-drop-row aria-label="Remove this item">${icon('close', 'sm')}</button></div>`;
  const text = (label, key, attrs = '') => `<label class="field">${label}<input name="${key}" value="${v(key)}"${attrs}></label>`;
  d.innerHTML = `<form novalidate>
    <h2>${project ? 'Edit project' : 'New project'}</h2>
    ${text('Project name', 'name', ' required')}
    ${text('Location (optional)', 'location')}
    ${text('Implementing office (optional)', 'implementingOffice')}
    ${text('Contractor name', 'contractor', ' required')}
    <label class="field">Project type<select name="type">${[...L.PROJECT_TYPES, 'Custom...'].map(t => opt(t, custom ? 'Custom...' : start.projectType)).join('')}</select></label>
    <label class="field" id="pj-custom" hidden>Custom project type<input name="customType" value="${custom ? v('projectType') : ''}"></label>
    <div class="wk-row" id="pj-housing">
      ${text('Land area (optional)', 'landArea', ' inputmode="decimal"')}
      <label class="field">Unit<select name="landUnit">${L.LAND_UNITS.map(u => opt(u, start.landUnit)).join('')}</select></label>
      ${text('No. of units (optional)', 'numberOfUnits', ' inputmode="numeric"')}
    </div>
    ${project ? `${text('Projected beneficiaries (optional)', 'projectedBeneficiaries')}${text('Board resolution / date (optional)', 'boardResolution')}
      ${text('Notice of award (optional)', 'noticeOfAward')}${text('Notice to proceed (optional)', 'noticeToProceed')}` : ''}
    <h3>Scope of works</h3>
    <p class="muted small">Each item's weight is its share of the total, and the total is the original contract cost.</p>
    <div class="wk-rows" data-rows>${start.scope.map(row).join('')}</div>
    <button type="button" class="text-btn wk-add" data-add-row>${icon('add_circle', 'sm')}Add scope of works</button>
    <p class="wk-total" id="pj-cost" aria-live="polite"></p>
    <h3>Schedule</h3>
    <div class="wk-row">
      ${text('Contract duration (days)', 'days', ' inputmode="numeric" placeholder="365"')}
      <label class="field">Date started<input type="date" name="dateStarted" value="${v('dateStarted')}" required></label>
    </div>
    <p class="wk-total" id="pj-end" aria-live="polite"></p>
    ${project ? '' : text('Assigned field staff / manager', 'assignedStaff')}
    ${project && L.isCompleted(project) ? '' : `<label class="check"><input type="checkbox" name="completed"><span>${project ? 'Mark as completed' : 'Already completed'}<br>
      <small class="muted">${project ? 'Sets work done to the final accomplishment' : 'Finished before this app; no weekly reports needed'}</small></span></label>
    <div class="wk-row" id="pj-done" hidden>
      <label class="field">Actual completion<input type="date" name="completedOn" value="${v('completedOn')}"></label>
      ${text('Final accomplishment %', 'final', ' inputmode="decimal"')}
    </div>
    <p class="muted small" id="pj-final"></p>`}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${project && L.canDeleteProject(project, s.user.uid, s.claims) ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete project</button>` : ''}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  // form.elements: a form's own `name` property would shadow the Project name box.
  const form = d.querySelector('form'), el = form.elements, err = d.querySelector('.error'), save = d.querySelector('.actions .btn');
  const rows = form.querySelector('[data-rows]');
  // Boxes this form does not show (the staff on an edit, the switch on a completed project) keep their starting value.
  const values = () => ({
    ...Object.fromEntries(['name', 'location', 'implementingOffice', 'contractor', 'landArea', 'landUnit', 'numberOfUnits', 'days', 'dateStarted',
      'assignedStaff', 'completedOn', 'final', 'projectedBeneficiaries', 'boardResolution', 'noticeOfAward', 'noticeToProceed'].map(k => [k, el[k]?.value ?? start[k] ?? ''])),
    projectType: el.type.value === 'Custom...' ? el.customType.value : el.type.value,
    completed: el.completed?.checked ?? false,
    scope: [...rows.children].map(r => Object.fromEntries([...r.querySelectorAll('[data-f]')].map(i => [i.dataset.f, i.value]))),
  });
  const draw = () => {
    const f = values(), end = L.projectEnd(f);
    d.querySelector('#pj-custom').hidden = el.type.value !== 'Custom...';
    // Hidden, not cleared: what a housing project had comes back if the type is switched back.
    const facility = L.isCommunityFacility(f.projectType);
    d.querySelector('#pj-housing').hidden = facility;
    if (el.projectedBeneficiaries) el.projectedBeneficiaries.closest('label').hidden = facility;
    d.querySelector('#pj-cost').textContent = `Original contract cost: ${L.formatPhp(f.scope.reduce((t, r) => t + (L.parseAmount(r.amount) || 0), 0))}`;
    d.querySelector('#pj-end').textContent = end ? `Completion date: ${L.displayDate(end)}` : '';
    if (!el.completed) return;
    d.querySelector('#pj-done').hidden = !f.completed;
    d.querySelector('#pj-final').textContent = f.completed && Number(f.final) < 100 ? 'Below 100% is not counted as completed.' : '';
  };
  form.oninput = draw;
  form.onclick = e => {
    if (e.target.closest('[data-add-row]')) {
      rows.insertAdjacentHTML('beforeend', row());
      rows.lastElementChild.querySelector('input').focus();
    }
    if (e.target.closest('[data-drop-row]')) { e.target.closest('.wk-row').remove(); draw(); }
  };
  draw();
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask(project ? 'Discard your changes to this project?' : 'Discard this new project?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    // The phone checks for a project of the same name and location only when one is created.
    const f = values(), errors = L.projectErrors(f, project ? [] : s.projects || [], today());
    if (errors.length) { showErrors(err, errors); return; }
    const edit = project && L.editedProject(project, f);
    if (edit && !Object.keys(edit.fields).length) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    const uid = s.user.uid, now = Date.now(), uuid = crypto.randomUUID(), user = s.profile.name || s.user.email;
    if (edit) {
      try {
        await addRecords(c, [[ids => L.auditRecord({ ...ids, user, ...edit.audit }), []]], edit.fields);
        done(); savedNote();
      } catch (x) {
        err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
        save.disabled = false;
      }
      return;
    }
    const { project: made, audit } = L.newProject(f, { uuid, uid, now, user });
    try {
      await setDoc(doc(db, 'projects', uuid), made);
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot add a project.', 'Could not save. Try again.');
      save.disabled = false;
      return;
    }
    // firestore.rules reads the saved project before it lets a record in, so the audit entry goes second; the project stands without it.
    const entry = L.auditRecord({ uuid: crypto.randomUUID(), projectUuid: uuid, assignedUids: [uid], uid, now, user, ...audit });
    await setDoc(doc(db, 'records', entry.uuid), entry).catch(x => console.warn('The project was saved; its audit entry was not.', x));
    done(); savedNote();
    savedNote.keep = true;
    location.hash = `#/p/${uuid}`;
  };
  // deleteProject: the phone's own audit entry names no project, so it never reaches the cloud; the tombstone keeps who and when.
  if (project) bindDelete(d, `Delete “${project.name}”? It will be removed from this website and from every phone. This cannot be undone.`, async () => {
    await updateDoc(doc(db, 'projects', c.page.id), L.deletedProject(project, { uid: s.user.uid, now: Date.now() }));
    location.hash = '#/';
  });
  document.body.append(named(d));
  d.showModal();
}

/**
 * AssignStaffField, on its own: the Super Admin ticks the accounts this project is assigned to. Save writes the list
 * and their names to the project with the "Project Edit" audit entry; the cloud function (syncProjectAssignmentToRecords)
 * then copies the list to the project's records, as after an assignment made on a phone.
 */
async function assignForm(c) {
  const was = c.project.assignedUids || [];
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Assign people</h2>
    <p class="muted">Ticked accounts can open this project. What they can change in it still depends on their role.</p>
    <div class="assign-list" data-list><p class="empty">${loading('Loading accounts…')}</p></div>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn" disabled>Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.actions .btn'), list = d.querySelector('[data-list]');
  const values = () => [...list.querySelectorAll('input:checked')].map(i => i.value);
  let initial = '[]';
  const done = () => { d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask('Discard your changes to the assignment?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(named(d));
  d.showModal();
  let users;
  try {
    users = L.assignableUsers((await getDocs(collection(db, 'users'))).docs.map(u => L.userRow(u.id, u.data())), was);
  } catch {
    // Without the list a save could only clear the project, so there is no Save (the phone's read-only field).
    list.innerHTML = '';
    err.textContent = 'The account list could not be loaded, so the assignment cannot be changed right now.';
    return;
  }
  list.innerHTML = users.map(u => `<label class="check"><input type="checkbox" value="${esc(u.uid)}"${was.includes(u.uid) ? ' checked' : ''}>
    <span>${esc(u.name)}${u.role ? `<small class="muted">${esc(ROLE_LABELS[u.role] || u.role)}</small>` : ''}</span></label>`).join('') || '<p class="muted">No registered accounts</p>';
  initial = JSON.stringify(values());
  save.disabled = false;
  form.onsubmit = async e => {
    e.preventDefault();
    const fields = L.assignmentFields(c.project, values(), users);
    if (!Object.keys(fields).length) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      // The audit entry carries the new list, like every record of the project once the function has run.
      await addRecords(c, [[ids => L.auditRecord({ ...ids, assignedUids: fields.assignedUids, user: s.profile.name || s.user.email, ...L.projectEditAudit(c.project, fields) }), []]], fields);
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot assign people to this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
}

let driveWait; // the Google sign-in being waited for
/**
 * A Google sign-in window that lets this site add files to the chosen account's Drive; gives the access token (good for
 * an hour). Call it straight from a click, or the browser blocks the window. Google sends the window back to
 * drive-auth.html, which passes the answer on; `state` ties it to this request, so no other page can hand in a token.
 */
function driveToken() {
  driveWait?.close();
  const state = crypto.randomUUID(), channel = driveWait = new BroadcastChannel('nha-drive');
  const query = new URLSearchParams({ client_id: driveClientId, redirect_uri: `${location.origin}/drive-auth.html`, response_type: 'token', scope: DRIVE_SCOPE, state });
  if (!window.open(`https://accounts.google.com/o/oauth2/v2/auth?${query}`, 'nha-drive', 'popup,width=520,height=640')) {
    channel.close();
    return Promise.reject(new Error('Your browser blocked the Google sign-in window. Allow pop-ups for this site, then try again.'));
  }
  return new Promise((resolve, reject) => {
    channel.onmessage = e => {
      const answer = new URLSearchParams(e.data);
      if (answer.get('state') !== state) return;
      channel.close();
      if (answer.get('access_token')) resolve(answer.get('access_token'));
      else reject(new Error(answer.get('error') === 'access_denied' ? 'Google Drive access was not allowed, so nothing was copied.' : 'The Google sign-in did not finish. Try again.'));
    };
  });
}

/**
 * Copy to Google Drive (Super Admin): the project's photos and PDFs, copied into named folders in the Drive of the
 * Google account picked in the sign-in window. One way, and a later run adds only what is not there yet (drive.js).
 */
function driveForm(c) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Copy to Google Drive</h2>
    <p class="muted">Copies this project's photos and PDF files to your Google Drive, into the folder <b>NHA Monitor / ${esc(c.project.name)}</b>: the photos of each weekly report in that week's folder, then Billings, Documents, Letters to Contractor, Developer Requests and Subdivision Plan.</p>
    <p class="muted">Files already copied are skipped, so run it again any time to add the new ones. Nothing is removed from NHA Monitor, and the site can only see the Drive files it made itself.</p>
    <p role="status"></p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">${icon('cloud_upload', 'sm')}Sign in to Google and copy</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), status = d.querySelector('[role=status]'), go = d.querySelector('.actions .btn');
  let open = true;
  const done = () => { open = false; driveWait?.close(); d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  document.body.append(named(d));
  d.showModal();
  if (!driveClientId) { go.hidden = true; err.textContent = 'Google Drive is not set up for this site yet. The steps are in web/README.md, under "Copy to Google Drive".'; return; }
  form.onsubmit = async e => {
    e.preventDefault();
    err.textContent = '';
    const files = driveFiles(c.page.records);
    if (!files.length) { err.textContent = 'This project has no uploaded photos or PDF files yet.'; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then copy again.'; return; }
    try {
      const wait = driveToken();
      status.textContent = 'Waiting for the Google sign-in window…';
      const token = await wait;
      if (!open) return;
      go.disabled = true;
      const result = await copyToDrive({ token, projectId: c.page.id, projectName: c.project.name, files, bytes: planBytes,
        // Throwing here is how a closed dialog stops the copy before its next file.
        onProgress: (i, n, name) => { if (!open) throw new Error('stopped'); status.textContent = `Copying ${i} of ${n}: ${name}`; } });
      if (!open) return;
      status.innerHTML = `${esc(`${plural(result.copied, 'file')} copied${result.skipped ? `, ${result.skipped} already there` : ''}.`)}
        <a class="text-btn" href="${esc(result.folderUrl)}" target="_blank" rel="noopener">${icon('folder_open', 'sm')}Open the folder in Google Drive</a>`;
      if (result.failed.length) err.textContent = `${plural(result.failed.length, 'file')} could not be read from NHA Monitor and ${result.failed.length === 1 ? 'was' : 'were'} left out: ${result.failed.join(', ')}`;
      go.hidden = true;
      d.querySelector('[data-cancel]').textContent = 'Close';
    } catch (x) {
      if (!open) return;
      console.error('Copy to Drive', x);
      status.textContent = '';
      const again = 'Copy again: it goes on from where it stopped.';
      err.textContent = !x.status ? (x instanceof TypeError ? `The connection dropped. ${again}` : x.message)
        : x.status === 401 ? `The Google sign-in ran out (it lasts an hour). ${again}`
          : `Google Drive refused the copy (error ${x.status}). Check that the Drive has free space. ${again}`;
      go.disabled = false;
    }
  };
}

function redrawDashboard() {
  const grid = document.getElementById('grid');
  if (!grid || !s.user) return;
  // innerHTML, not outerHTML: #grid stays, so the next good snapshot can still draw.
  if (s.projectsError) { drawOnce(grid, `<li class="empty error"><span role="alert">Could not load projects. ${esc(s.projectsError)}</span></li>`); return; }
  if (s.projects === null || RECORD_TYPES.some(t => !s.loaded[t])) { grid.innerHTML = `<li class="empty">${loading('Loading projects…')}</li>`; return; }

  const mineAvailable = L.seesAll(s.claims) && s.claims.role !== 'SUPER_VIEWER';
  const all = s.projects.map(itemOf);
  const inScope = mineAvailable && s.mineOnly ? all.filter(it => L.isMine(it.p, s.user.uid, s.claims)) : all;

  // Portfolio banner: count and a status breakdown (no total contract cost: user's rule, 2026-11-08). Work done and billed are never averaged
  // across projects (user's rule, 2026-11-08); each card shows its own.
  const done = inScope.filter(it => L.isCompleted(it.p)).length;
  // PortfolioCounts: one row of filters, each counting projects; only non-zero ones; pressing the active one clears it.
  const counts = COUNTS.map(c => ({ ...c, n: inScope.filter(it => it.flags.some(f => f.kind === c.kind)).length })).filter(c => c.n > 0);
  if (s.filter && !counts.some(c => c.kind === s.filter)) s.filter = null;
  writeDashboardHash();
  const back = s.back; s.back = null;
  const banner = document.getElementById('portfolio');
  const focused = document.activeElement?.closest?.('#portfolio [data-kind]')?.dataset.kind;
  const onHead = document.activeElement?.matches?.('#portfolio h1');
  const weekAgo = new Date(Date.parse(today()) - 7 * 86400000).toLocaleDateString('en-CA');
  const fresh = inScope.filter(it => it.lastUpdate && it.lastUpdate >= weekAgo).length;
  const flagged = inScope.filter(it => it.flags.length).length;
  const stat = (n, label, tone = '') => `<div class="stat ${tone}"><b>${n}</b><span>${esc(label)}</span></div>`;
  const html = `
    <div class="pf-total">
      <p class="pf-hello">${esc(greeting())}</p>
      <h1>${inScope.length} ${inScope.length === 1 ? 'project' : 'projects'}</h1>
      <p class="pf-date">${icon('event', 'sm')}${esc(new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}</p>
    </div>
    <div class="pf-stats">
      ${stat(inScope.length - done, 'On-going')}${stat(done, 'Completed', done ? 'ok' : '')}
      ${stat(flagged, flagged === 1 ? 'Needs attention' : 'Need attention', flagged ? 'behind' : 'ok')}${stat(fresh, 'Field updates this week')}
    </div>
    ${counts.length ? `<div class="pills" role="group" aria-label="Show only projects that are">
      ${counts.map(c => `<button class="pill ${c.tone}" data-kind="${c.kind}" aria-pressed="${s.filter === c.kind}">${icon(c.icon, 'sm')}<b>${c.n}</b> ${esc(c.label)}</button>`).join('')}
    </div>` : ''}
    ${finding(inScope)}${notLoaded()}`;
  if (banner.drawn !== html) {
    banner.innerHTML = banner.drawn = html;
    banner.querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => { s.filter = s.filter === b.dataset.kind ? null : b.dataset.kind; redrawDashboard(); }; });
    // The banner was rebuilt: keep keyboard focus on the filter just pressed.
    if (focused) banner.querySelector(`[data-kind="${focused}"]`)?.focus();
    if (onHead) { const h = banner.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  keepInView(banner.querySelector('.pills'));
  land();
  drawRail(inScope);
  drawSide(); // the project list under All projects

  const scopeEl = document.getElementById('scope');
  const onScope = document.activeElement?.closest?.('#scope [data-mine]')?.dataset.mine;
  scopeEl.hidden = !mineAvailable;
  scopeEl.innerHTML = mineAvailable ? `
    <button data-mine="1" aria-pressed="${s.mineOnly}">My projects</button>
    <button data-mine="0" aria-pressed="${!s.mineOnly}">All projects</button>` : '';
  scopeEl.querySelectorAll('[data-mine]').forEach(b => { b.onclick = () => { s.mineOnly = b.dataset.mine === '1'; redrawDashboard(); announce(banner.querySelector('h1').textContent); }; });
  if (onScope) scopeEl.querySelector(`[data-mine="${onScope}"]`)?.focus();

  const q = s.q.trim().toLowerCase();
  const shown = inScope
    .filter(it => !s.filter || it.flags.some(f => f.kind === s.filter))
    // ProjectViewModel's search: name, location, contractor and assigned staff.
    .filter(it => !q || [it.p.name, it.p.location, it.p.contractor, it.p.assignedStaff].join(' ').toLowerCase().includes(q))
    // By default needs attention first, worst first (L.attentionOrder).
    .sort(L.dashboardOrder(s.sort, today()));
  s.shown = shown;
  document.getElementById('csv').disabled = !shown.length;
  document.getElementById('shown').textContent = shown.length === inScope.length ? '' : `Showing ${shown.length} of ${inScope.length}`;

  if (shown.length === 0) {
    grid.innerHTML = `<li class="empty">${inScope.length
      ? `No project matches.<button class="text-btn" id="clear">Clear search and filters</button>`
      : 'No projects for this account yet. Projects appear here once the Super Admin assigns them in the app.'}</li>`;
    document.getElementById('clear')?.addEventListener('click', () => {
      const box = document.getElementById('q');
      s.q = box.value = ''; s.filter = null;
      redrawDashboard();
      box.focus();
      announce(`Showing all ${banner.querySelector('h1').textContent}`);
    });
    return;
  }
  grid.innerHTML = shown.map(tile).join('');
  loadPhotos(grid);
  if (back) {
    window.scrollTo(0, back.y);
    grid.querySelector(`a[href="#/p/${CSS.escape(back.id)}"]`)?.focus({ preventScroll: true });
  }
}

/** "Good afternoon, Juan": the hour's greeting, with the name from the profile once it has loaded. */
function greeting() {
  const h = new Date().getHours();
  return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${s.profile.name ? `, ${s.profile.name}` : ''}`;
}

/** The home page's side panel: completion dates coming up, and the latest field updates, billings and issues. */
function drawRail(items) {
  const rail = document.getElementById('rail');
  if (!rail) return;
  const now = today(), go = (id, to = '') => `#/p/${esc(id)}${to}`;
  const due = L.upcomingCompletions(items.map(it => it.p), now);
  const acts = L.recentActivity(items.map(it => it.p), s.weekly, s.payments, s.issues);
  const left = n => (n < 0 ? `${-n} ${n === -1 ? 'day' : 'days'} overdue` : n === 0 ? 'Due today' : `${n} ${n === 1 ? 'day' : 'days'} left`);
  // As many activity rows as Coming up has (at least 2), so the two boxes end near the project cards.
  const shown = Math.max(due.length, 2);
  const KIND = { update: ['update', 'primary', '/progress/weekly'], billing: ['payments', 'billed', '/payments'], issue: ['notification_important', 'watch', '/progress/issues'] };
  const html = `
    <section class="card rail-box">
      <h2>${icon('event')}Coming up</h2>
      ${due.length ? `<ol class="due">${due.map(d => `<li><a href="${go(d.p.projectUuid)}">
        <span class="due-day"><b>${esc(L.displayDate(d.day).replace(/, \d{4}$/, ''))}</b><small>${esc(d.day.slice(0, 4))}</small></span>
        <span class="due-name"><span>${esc(d.p.name)}</span><small class="${d.left < 0 ? 'n-behind' : d.left <= 30 ? 'n-watch' : 'n-muted'}">${left(d.left)}</small></span></a></li>`).join('')}</ol>`
        : '<p class="muted">No completion dates ahead.</p>'}
    </section>
    <section class="card rail-box">
      <h2>${icon('history')}Latest activity</h2>
      ${acts.length ? `<ol class="feed">${acts.map((a, i) => {
        const [ic, tone, to] = KIND[a.kind];
        const tag = a.kind === 'issue' ? (a.resolved ? ' <span class="badge lv-ok">Resolved</span>' : a.critical ? ' <span class="badge lv-behind">Critical</span>' : '') : '';
        return `<li${i >= shown ? ' class="extra"' : ''}><a href="${go(a.id, to)}"><span class="feed-ic t-${tone}">${icon(ic, 'sm')}</span>
          <span class="feed-body"><span class="feed-text">${esc(a.text)}${a.amount ? ` · ${esc(L.formatPhp(a.amount))}` : ''}${tag}</span>
          <small>${esc(a.name)} · ${esc(L.displayDate(a.day))}</small></span></a></li>`;
      }).join('')}</ol>${acts.length > shown ? `<button type="button" class="text-btn rail-more"><span>Show all ${acts.length}</span><span>Show fewer</span></button>` : ''}`
        : '<p class="muted">Field updates, billings and issues show here once they are saved.</p>'}
    </section>`;
  if (rail.drawn !== html) rail.innerHTML = rail.drawn = html;
  if (!rail.wired) {
    rail.wired = true;
    rail.addEventListener('click', e => { if (e.target.closest('.rail-more')) rail.classList.toggle('all'); });
  }
}

function showTermHelp(terms = TERM_HELP) {
  const d = document.createElement('dialog');
  d.className = 'help';
  d.innerHTML = `<h2>What these mean</h2><dl>${terms.map(([t, m]) => `<div><dt>${esc(t)}</dt><dd>${esc(m)}</dd></div>`).join('')}</dl>
    <form method="dialog"><button class="text-btn">Close</button></form>`;
  d.addEventListener('close', () => d.remove());
  document.body.append(named(d));
  d.showModal();
}

// The screen's one finding: the project the sort puts first, with its worst flag.
function finding(items) {
  const flagged = items.filter(it => it.flags.length).sort((a, b) => L.attentionOrder(a, b, today()));
  // No all-clear while some records could not load: their flags were left out, not found clear.
  if (!flagged.length) return items.length && !failedTypes().length ? `<p class="finding calm">${icon('check_circle', 'sm')}No project needs attention.</p>` : '';
  const [first] = flagged, f = L.leadingFlag(first.flags), more = flagged.length - 1;
  return `<p class="finding">${icon('warning', 'sm')}<span>First to look at: <a href="#/p/${esc(first.p.projectUuid)}">${esc(first.p.name)}</a>,
    ${esc(f.message.charAt(0).toLowerCase() + f.message.slice(1))}${more ? `<span class="nw"> · ${more} more flagged</span>` : ''}</span></p>`;
}

function tile(it) {
  const { p } = it;
  // Overdue goes in the status badge; behind shows on the Work done line; waiting has its own footer badge.
  const flags = it.flags.filter(f => !['behind', 'waiting', 'overdue'].includes(f.kind));
  const completion = L.displayDate(L.effectiveCompletion(p));
  return `<li><a class="card tile" href="#/p/${esc(p.projectUuid)}">
    <div class="photo cover" data-ref="${esc(p.latestUpdatePhotoUrl || '')}">${icon(/housing/i.test(p.projectType || '') ? 'home_work' : 'construction')}</div>
    <div class="tile-top">
      <div class="tile-name">
        <h2>${esc(p.name)}</h2>
        <span class="loc" title="${esc(p.location || '')}">${esc(p.location || '-')}</span>
      </div>
      <div class="tile-badges">
        ${statusBadge(p)}
        ${L.isViewOnly(p, s.user.uid, s.claims) ? `<span class="badge view">${icon('visibility', 'sm')}View only</span>` : ''}
      </div>
    </div>
    <div class="tile-bars">${workDone(p)}${billedLine(it)}</div>
    ${flags[0] ? `<p class="flag t-${flags[0].level}">${esc(flags[0].message)}${flags.length > 1 ? `  +${flags.length - 1} more` : ''}</p>` : ''}
    <div class="meta">
      <span>${icon('event', 'sm')}Completion ${esc(completion)}</span>
      ${it.waiting ? `<span class="badge lv-watch">${icon('description', 'sm')}${it.waiting === 1 ? '1 order waiting approval' : `${it.waiting} orders waiting approval`}</span>` : ''}
      ${!it.lastUpdate && flags[0]?.kind === 'stale' ? '' : `<span>${icon('update', 'sm')}${it.lastUpdate ? `Field update ${esc(L.displayDate(it.lastUpdate))}` : typeof s.loaded.weekly_reports === 'string' ? 'Field updates not loaded' : 'No field update yet'}</span>`}
    </div>
  </a></li>`;
}

/* ---------- Project page (ProjectHeader, the five ProjectSection tabs) ---------- */

function renderProject(projectUuid, section, sub) {
  const page = s.page = { id: projectUuid, project: undefined, records: null, audits: null, error: null, section, sub, chips: {}, month: null };
  main.innerHTML = `<p class="empty">${loading('Loading project…')}</p>`;
  announce('Loading project…');
  freshScreen();
  const draw = () => drawProject(page);
  s.unsubPage.push(onSnapshot(doc(db, 'projects', projectUuid), d => {
    page.project = d.exists() && d.data().isDeleted !== true ? { ...d.data(), projectUuid: d.id } : null;
    draw();
  }, e => { console.warn('project:', e.code || e); page.error = L.errorText(e, 'This account cannot open this project. Ask the Super Admin to assign it to you.', 'Could not load this project. Reload the page to try again.'); draw(); }));
  s.unsubPage.push(onSnapshot(scoped('records', where('projectUuid', '==', projectUuid), where('type', 'in', L.PAGE_TYPES)), snap => {
    page.records = snap.docs.map(d => L.parseRecord({ ...d.data(), uuid: d.id })).filter(r => !r.isDeleted);
    draw();
  }, e => { console.warn('project records:', e.code || e); page.error = `Could not load this project's records. ${L.errorText(e, 'This account cannot read them.', 'Reload the page to try again.')}`; draw(); }));
}

const backLink = `<a class="text-btn back" href="#/">${icon('arrow_back', 'sm')}All projects</a>`;
const kv = (k, v, cls = '') => {
  const nil = v === '' || v == null || v === '-';
  return `<div class="kv"><span>${esc(k)}</span><b class="${nil ? 'nil' : `${cls}${L.isFigure(v) ? ' fig' : ''}`}">${nil ? '-' : esc(v)}</b></div>`;
};
const section = (title, ic, body, cls = '', action = '') => `<section class="card section ${cls}"><div class="section-head">${icon(ic)}<h2>${esc(title)}</h2>${action}</div>${body}</section>`;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const signedPct = v => `${v >= 0 ? '+' : ''}${(Number(v) || 0).toFixed(2)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const emptyLine = text => `<p class="none-note">${icon('info', 'sm')}${esc(text)}</p>`;
/** A link to an attached file (a scan, letter or photo); its address is filled in once Storage gives it. */
const fileLink = (refText, label) => (L.storagePathOf(refText)
  ? `<a class="file" data-file="${esc(refText)}" target="_blank" rel="noopener">${icon(L.isPdf(refText) ? 'picture_as_pdf' : 'attach_file', 'sm')}${esc(label)}</a>`
  : `<span class="file gone">${icon('attach_file', 'sm')}${esc(label)} not uploaded yet</span>`);
/** ProjectSection: the project screen's five sections. */
const SECTIONS = [['summary', 'Summary', 'dashboard'], ['progress', 'Progress', 'trending_up'], ['chart', '<span class="tab-long">Bar chart</span><span class="tab-short">Chart</span>', 'stacked_line_chart'], ['actual', 'Actual<span class="tab-long"> Accomplishment</span>', 'assignment'], // the long half shows where the row has room (style.css)
  ['payments', 'Payments', 'payments'], ['documents', 'Documents', 'folder_open']];
/** SectionChips: the views inside Progress (Lots only for housing) and Documents. */
const CHIPS = {
  progress: ['Weekly', 'Monthly', 'Photos', 'Weather', 'Issues'],
  documents: ['Suspension / Resumption', 'Time Extensions', 'Variation Orders', 'Letters to Contractor', 'Developer Requests', 'Related Files'],
};
/** Progress's views for this project: the chips on its page and the links under it in the sidebar. */
const progressViews = project => (/housing/i.test(project.projectType || '') ? ['Weekly', 'Monthly', 'Lots', 'Photos', 'Weather', 'Issues'] : CHIPS.progress);

function drawProject(page) {
  if (page !== s.page) return;
  if (document.querySelector('dialog.ask[data-question]')) { page.redraw = true; return; }
  drawSide(); // the project's name, once it has loaded
  const { project: stored, records, error } = page;
  // A page without a heading (an error, a print view) lands on its back link; it keeps focus through a redraw.
  let onBack = document.activeElement?.matches?.('main .back');
  const settle = () => {
    if (onBack && document.activeElement === document.body) main.querySelector('.back')?.focus({ preventScroll: true });
    land();
    onBack = document.activeElement?.matches?.('main .back');
  };
  if (error) { drawOnce(main, `${backLink}<p class="error" role="alert">${esc(error)}</p>`); settle(); return; }
  // Until both the project and its records have answered: an empty records list would read as "none yet".
  if (stored === undefined || (stored && records === null)) return;
  if (stored === null) { drawOnce(main, `${backLink}<p class="muted" role="alert">This project was deleted or does not exist.</p>`); settle(); return; }
  const of = type => (type === 'audit_logs' ? page.audits || [] : records.filter(r => r.type === type));
  const documents = of('pending_documents');
  const project = L.withSchedule(stored, documents, today());
  // A community facility's advance payment is not work billed: it stays out of every billed total and balance.
  const allPayments = L.byBillingDate(of('project_payments')), payments = allPayments.filter(p => !L.isAdvance(p)), advances = allPayments.filter(L.isAdvance);
  // The phone lists weekly reports newest added first.
  const weekly = of('weekly_reports').sort((a, b) => (b.createdAtTimestamp || 0) - (a.createdAtTimestamp || 0));
  const cost = L.currentCost(project, documents);
  const billed = L.billedTotal(payments);
  const c = { page, project, records, of, documents, payments, advances, weekly, cost, billed, now: today() };
  if (page.section === 'print') {
    const drawn = drawPrint(c);
    settle();
    return Promise.resolve(drawn).then(() => { if (page === s.page) settle(); });
  }
  // #/p/<project>/drive, the link the phone's Copy to Google Drive opens: the summary, with the copy dialog over it.
  if (page.section === 'drive') {
    page.section = 'summary';
    history.replaceState(null, '', `#/p/${page.id}`);
    if (L.canAssign(s.claims)) driveForm(c);
  }

  const chips = page.section === 'progress' ? progressViews(project)
    : page.section === 'documents' && L.canViewAuditLogs(s.claims) ? [...CHIPS.documents, 'Audit log'] : CHIPS[page.section];
  // A chip named in the URL (#/p/<id>/documents/variation-orders) wins, so a reload or a shared link opens it.
  const linked = chips?.find(x => L.chipSlug(x) === page.sub);
  if (linked) page.chips[page.section] = linked;
  // The audit log opens by its own address (its link in the sidebar), never as the Documents view remembered.
  else if (page.chips[page.section] === 'Audit log') delete page.chips[page.section];
  const counts = chips ? L.chipCounts(documents, of('developer_requests'), of('project_issues')) : {};
  const chip = chips && (chips.includes(page.chips[page.section]) ? page.chips[page.section]
    : (page.section === 'documents' && chips.find(x => counts[x])) || chips[0]);
  // The opening chip stays put once shown, so a count clearing on a redraw does not switch the view.
  if (chips) { page.chips[page.section] = chip; drawSide(); } // the view just settled, marked in the sidebar
  const body ={ progress: progressBody, chart: chartBody, actual: actualBody, payments: paymentsBody, documents: documentsBody }[page.section] || summaryBody;
  const focused = document.activeElement?.dataset?.chip;
  // The heading, back link or tab that had focus stays focused through a live redraw.
  const onHead = document.activeElement?.matches?.('main h1') ? 'h1' : document.activeElement?.matches?.('main .back') ? '.back' : document.activeElement?.matches?.('nav.tabs a') ? `nav.tabs a[href="${CSS.escape(document.activeElement.getAttribute('href'))}"]` : null;
  // The New abstract quantity being typed in, when a record arrives mid-typing: it keeps the cursor after the redraw.
  const typing = document.activeElement?.dataset?.next ? document.activeElement : null;
  // The same for the Bar chart sheet's box or button (data-bc).
  const charting = document.activeElement?.dataset?.bc ? document.activeElement : null;
  // A lot on the plan that had focus: the plan, drawn again once its picture loads, takes it back (bindLots).
  if (document.activeElement?.closest?.('#lot-stage') && page.lots) page.lots.refocus = true;
  // The full header (town, large figures) is the Summary's; the other tabs get a slim one, so their work starts higher.
  const full = page.section === 'summary';
  const head = `
    ${backLink}
    <header class="card project-head${full ? '' : ' slim'}">
      <div class="ph-top">
        <div class="ph-title"><h1>${esc(project.name)}</h1>
          ${full ? `<p class="ph-loc"><span>${icon('location_on', 'sm')}${esc(project.location || '-')}</span>${timeLeft(project)}</p>` : ''}</div>
        <div class="ph-badges">${statusBadge(project)}
          ${L.isViewOnly(project, s.user.uid, s.claims) ? `<span class="badge view">${icon('visibility', 'sm')}View only</span>` : ''}</div>
      </div>
      <div class="ph-bars">${workDone(project, full, full ? `${L.plannedTarget(stored, documents, today()) != null ? 'bar chart plan today' : 'target'} ${pct(project.targetAccomplishment)}` : '')}${billedLine({ billed, cost }, full, true)}</div>
      ${full ? figuresHelp() : ''}
    </header>
    <nav class="tabs" aria-label="Project sections">${SECTIONS.map(([key, label, ic]) => `
      <a href="#/p/${esc(page.id)}${key === 'summary' ? '' : `/${key}`}"${page.section === key ? ' aria-current="page"' : ''}>${icon(ic, 'sm')}${label}</a>`).join('')}
    </nav>`;
  const rest = `
    ${chips ? `<div class="chips views scroll-row in-side${chip === 'Audit log' ? ' on-audit' : ''}" role="group" aria-label="Show">${chips.map(x => `<button data-chip="${esc(x)}" aria-pressed="${x === chip}">${esc(x)}${counts[x] ? ` <span class="chip-n">${counts[x]} ${L.CHIP_COUNT_WORDS[x] || 'waiting'}</span>` : ''}</button>`).join('')}</div>` : ''}
    ${body(c, chip)}`;
  const kept = main.firstElementChild;
  if (kept?.classList.contains('ph-keep') && kept.drawn === head) {
    while (kept.nextSibling) kept.nextSibling.remove();
    kept.insertAdjacentHTML('afterend', rest);
  } else {
    main.innerHTML = `<div class="ph-keep">${head}</div>${rest}`;
    main.firstElementChild.drawn = head;
  }
  main.querySelectorAll('[data-chip]').forEach(b => { b.onclick = () => {
    page.chips[page.section] = b.dataset.chip; page.sub = L.chipSlug(b.dataset.chip);
    history.replaceState(null, '', `#/p/${page.id}/${page.section}/${page.sub}`);
    drawProject(page);
  }; });
  if (focused) main.querySelector(`[data-chip="${CSS.escape(focused)}"]`)?.focus();
  // On the way to another tab or page (Back, Forward, a link) land() focuses where it arrived, not the tab just left.
  const back = !s.land && onHead && document.activeElement === document.body && main.querySelector(onHead);
  if (back) { if (back.tagName === 'H1') back.tabIndex = -1; back.focus({ preventScroll: true }); }
  keepInView(main.querySelector('.chips.scroll-row'));
  land();
  const month = document.getElementById('month');
  if (month) month.onchange = async () => {
    // What is typed on another month's inspection report goes when this month's is typed into; ask first.
    if (page.mir && page.mir.month !== month.value) {
      if (inspectionChanged(c, page.mir) && !await ask('Discard your changes to the inspection report?', DISCARD)) { month.value = page.mir.month; return; }
      page.mir = null;
    }
    page.month = month.value; drawProject(page);
  };
  if (main.querySelector('.mir')) bindInspection(c);
  main.querySelectorAll('[data-wx]').forEach(el => { el[el.tagName === 'SELECT' ? 'onchange' : 'onclick'] = () => { page.wx[el.dataset.wx] = el.value; drawProject(page); }; });
  bindUnworkable(c);
  if (document.getElementById('site-photo')) showPhoto(project.latestUpdatePhotoUrl, document.getElementById('site-photo'));
  if (document.getElementById('lot-results')) bindLots(c);
  else if (page.lots) page.lots.refocus = false; // no plan drawn: a flag left by an unfinished one must not steal focus later
  const planUpload = document.getElementById('plan-upload');
  if (planUpload) planUpload.onclick = () => planForm(c);
  bindPlanTools(c);
  if (document.getElementById('issue-results')) bindIssues(c);
  if (document.getElementById('abstract-note')) bindActual(c);
  main.querySelectorAll('[data-abstracts]').forEach(b => { b.onclick = () => { location.hash = `#/p/${page.id}/actual${b.dataset.abstracts === 'Monthly' ? '/monthly' : ''}`; }; });
  const monthlyAsOf = document.getElementById('monthly-as-of');
  // A browser fires change at each key typed in a date box, so only the sheet under it is redrawn; the address follows without a second draw.
  if (monthlyAsOf) monthlyAsOf.onchange = () => {
    page.sub = `monthly/${monthlyAsOf.value}`;
    history.replaceState(null, '', `#/p/${page.id}/actual/${page.sub}`);
    const [card, items] = monthlySheet(c, monthlyAsOf.value);
    document.getElementById('monthly-sheet').innerHTML = card;
    document.getElementById('monthly-items').innerHTML = items;
  };
  if (typing) { const again = main.querySelector(`[data-next="${typing.dataset.next}"]`); again?.focus(); again?.setSelectionRange(typing.selectionStart, typing.selectionEnd); }
  if (charting) { const again = main.querySelector(`[data-bc="${CSS.escape(charting.dataset.bc)}"]`); again?.focus(); if (again?.type === 'text') again.setSelectionRange(charting.selectionStart, charting.selectionEnd); }
  // The critical-issue alert opens Issues filtered to the ones past their target date.
  main.querySelectorAll('[data-issues]').forEach(a => { a.onclick = () => { page.issues = { query: '', filter: a.dataset.issues }; }; });
  const projectEdit = document.getElementById('project-edit');
  if (projectEdit) projectEdit.onclick = () => projectForm(c);
  if (document.getElementById('bc-page')) bindChart(c);
  main.querySelectorAll('details[data-fold]').forEach(f => { f.ontoggle = () => { page.folds = { ...page.folds, [f.id]: f.open }; }; });
  const moreAlerts = document.getElementById('more-alerts');
  if (moreAlerts) moreAlerts.ontoggle = () => { page.moreAlerts = moreAlerts.open; };
  const chartCurve = document.getElementById('chart-curve');
  if (chartCurve) chartCurve.ontoggle = () => { c.page.curve = chartCurve.open; };
  const projectAssign = document.getElementById('project-assign');
  if (projectAssign) projectAssign.onclick = () => assignForm(c);
  const projectDrive = document.getElementById('project-drive');
  if (projectDrive) projectDrive.onclick = () => driveForm(c);
  const weeklyAdd = document.getElementById('weekly-add');
  if (weeklyAdd) weeklyAdd.onclick = () => weeklyForm(c);
  // Details shows the row under its report, and the page remembers it across a redraw.
  main.querySelectorAll('[data-rep-details]').forEach(b => { b.onclick = () => { const row = b.closest('tr').nextElementSibling; row.hidden = !row.hidden; b.setAttribute('aria-expanded', !row.hidden); page.openWeekly = { ...page.openWeekly, [b.dataset.repDetails]: !row.hidden }; }; });
  main.querySelectorAll('[data-edit-weekly]').forEach(b => { b.onclick = () => { const r = c.weekly.find(x => x.uuid === b.dataset.editWeekly); if (r) weeklyForm(c, r); }; });
  const billingAdd = document.getElementById('billing-add');
  if (billingAdd) billingAdd.onclick = () => billingForm(c);
  main.querySelectorAll('[data-bill-request]').forEach(b => { b.onclick = () => { const r = c.of('developer_requests').find(x => x.uuid === b.dataset.billRequest); if (r) billingForm(c, null, r); }; });
  // The saved billing, not the card's net one: an edit starts from what is stored.
  main.querySelectorAll('[data-edit-billing]').forEach(b => { b.onclick = () => { const p = allPayments.find(x => x.uuid === b.dataset.editBilling); if (p) billingForm(c, p); }; });
  main.querySelectorAll('[data-bill-memo]').forEach(b => { b.onclick = () => { const p = allPayments.find(x => x.uuid === b.dataset.billMemo); if (p) billingMemoForm(c, p, allPayments); }; });
  const letterAdd = document.getElementById('letter-add');
  if (letterAdd) letterAdd.onclick = () => editLetter(c, null);
  const requestAdd = document.getElementById('request-add');
  if (requestAdd) requestAdd.onclick = () => editRequest(c, null);
  const relatedAdd = document.getElementById('related-add');
  if (relatedAdd) relatedAdd.onclick = () => relatedFile(c, null);
  main.querySelectorAll('[data-edit-related]').forEach(b => { b.onclick = () => { const f = documents.find(x => x.uuid === b.dataset.editRelated); if (f) relatedFile(c, f); }; });
  main.querySelectorAll('[data-add-order]').forEach(b => { b.onclick = () => addOrder(c, b.dataset.addOrder); });
  main.querySelectorAll('[data-memo]').forEach(b => { b.onclick = () => { const o = documents.find(x => x.uuid === b.dataset.memo); if (o) memoForm(c, o, c.of('developer_requests').find(x => x.uuid === b.dataset.memoRequest)); }; });
  main.querySelectorAll('[data-edit-order]').forEach(b => { b.onclick = () => { const o = documents.find(x => x.uuid === b.dataset.editOrder); if (o) editOrder(c, o); }; });
  main.querySelectorAll('[data-edit-photos]').forEach(b => { b.onclick = () => { const r = c.weekly.find(x => x.uuid === b.dataset.editPhotos); if (r) editPhotos(c, r); }; });
  main.querySelectorAll('[data-edit-letter]').forEach(b => { b.onclick = () => { const l = c.of('contractor_letters').find(x => x.uuid === b.dataset.editLetter); if (l) editLetter(c, l); }; });
  main.querySelectorAll('[data-checklist]').forEach(b => { b.onclick = () => checklistForm(c, b.dataset.checklist); });
  main.querySelectorAll('[data-edit-request]').forEach(b => { b.onclick = () => { const r = c.of('developer_requests').find(x => x.uuid === b.dataset.editRequest); if (r) editRequest(c, r); }; });
  if (document.getElementById('audit-results')) bindAudit(c);
  loadFiles(main);
  loadMissingPhotos(c);
}

/* ---------- Summary (SummarySection) ---------- */

/** The Summary header's time line: the completion date (the revised one, if any) and the days left, red once overdue. */
function timeLeft(project) {
  const left = L.daysLeftText(project, today()), end = L.effectiveCompletion(project);
  if (left === 'Completed' || left === '-' || !ISO.test(end)) return '';
  const late = left.startsWith('Overdue');
  return `<span class="ph-time${late ? ' late' : ''}">${icon('event', 'sm')}Completion ${esc(L.displayDate(end))} · ${esc(late ? left : `${left} left`)}</span>`;
}

/** A Summary fold (reference detail under its card), kept open or shut through a live redraw. */
const fold = (page, id, title, body) => `<details class="fold" id="${id}" data-fold${page.folds?.[id] ? ' open' : ''}><summary>${icon('expand_more', 'sm')}${title}</summary>${body}</details>`;

function summaryBody({ page, project, records, of, documents, payments, weekly, cost, billed, now }) {
  const latest = weekly[0];
  const openIssues = of('project_issues').filter(L.isOpenIssue).length;
  const orders = L.chained(documents.filter(d => SCHEDULE_ORDER.test(d.documentName || '')));
  const flags = L.attentionFlags(project, documents, billed, now, of('developer_requests'), L.latestReportDay(weekly), of('project_issues'));
  const housing = /housing/i.test(project.projectType || '');
  const finished = L.isCompleted(project);
  // KeyDatesCard: approved time extensions first, else the stored revised date; Days left counts down to the same date
  // (withSchedule already moved an unfinished project's date to the orders').
  const fromOrders = L.revisedCompletion(project, documents);
  const stored = (project.completionDateRevised || '').trim();
  const revised = fromOrders || (stored !== '-' ? stored : '');
  const revisedDays = L.revisedDurationDays(project, L.addedDays(documents));

  // Needs attention: one alert box per flag, linking to the tab and chip where it is dealt with; critical ones carry a
  // pulsing dot. The three most urgent show (critical, then warnings, then a stale report, each kept in its order); the
  // rest fold under "N more", which stays open through a live redraw.
  const rank = { critical: 0, warning: 1, stale: 2 };
  const alerts = flags.flatMap(f => (f.kind === 'waiting' ? L.waitingAlerts(f, documents) : [f]))
    .sort((a, b) => (rank[a.level] ?? 1) - (rank[b.level] ?? 1)).map(f => {
    const to = L.flagTarget(f, documents), where = to.chip || SECTIONS.find(([key]) => key === to.section)?.[1] || 'Summary';
    return `
    <a class="alert ${f.level}"${f.kind === 'issue' ? ' data-issues="Overdue"' : ''} href="#/p/${esc(page.id)}${to.section === 'summary' ? '' : `/${to.section}`}${to.chip ? `/${L.chipSlug(to.chip)}` : ''}">${f.level === 'critical' ? '<i class="pulse" aria-hidden="true"></i>' : icon(f.level === 'stale' ? 'schedule' : 'warning', 'sm')}<b>${esc(f.message)}</b><span class="go">${esc(where)}${icon('chevron_right', 'sm')}</span></a>`;
  });
  const SHOWN = 3;
  const attention = alerts.length ? section('Needs attention', 'notification_important', `<div class="alerts">${alerts.slice(0, SHOWN).join('')}</div>${
    alerts.length > SHOWN ? `<details class="more-alerts" id="more-alerts"${page.moreAlerts ? ' open' : ''}><summary>${icon('expand_more', 'sm')}${alerts.length - SHOWN} more</summary>
      <div class="alerts">${alerts.slice(SHOWN).join('')}</div></details>` : ''}`) : '';
  const profile = section('Project profile', 'apartment', `
    <div class="site-photo" id="site-photo">${icon('architecture')}<span>No site photo yet</span></div>
    <div class="attrs">
      ${kv('Implementing office', project.implementingOffice)}
      ${kv('Contractor', project.contractor, 'hl')}
      ${kv('Project type', project.projectType)}
      ${housing ? kv('Land area', project.landArea) + kv('No. of units', project.numberOfUnits) : ''}
    </div>
    ${(() => { const items = L.scopeItems(project.scopeOfWork); return items.length ? fold(page, 'fold-scope', `Scope of works (${items.length})`, items.map((x, i) => `
      <div class="scope"><b>${i + 1}. ${esc(x.name)}</b><span class="num" title="Amount">${x.amount > 0 ? L.formatPhp(x.amount) : '-'}</span><span class="num" title="Weight">${x.weightPct.toFixed(2)}%</span></div>`).join('')) : ''; })()}
    ${L.canAssign(s.claims) ? `<button class="text-btn foot-btn" id="project-drive">${icon('cloud_upload', 'sm')}Copy files to Google Drive</button>` : ''}`,
    '', `${L.canAssign(s.claims) ? `<button class="text-btn" id="project-assign">${icon('person', 'sm')}Assign</button>` : ''}
      ${L.canEdit(project, s.user.uid, s.claims) ? `<button class="text-btn" id="project-edit">${icon('edit', 'sm')}Edit</button>` : ''}
      <a class="text-btn" href="#/p/${esc(page.id)}/print/profile">${icon('print', 'sm')}Print</a>`);

  // Key dates as a timeline: filled = passed, hollow = ahead, red (late) = a completion date passed on an unfinished project.
  const step = (label, date, completion) => {
    const has = ISO.test(date || '');
    const state = !has ? 'none' : date > now ? 'next' : completion && !finished ? 'late' : 'done';
    return `<li class="step ${state}"><span>${esc(label)}</span><b>${has ? esc(L.displayDate(date)) : '-'}</b></li>`;
  };
  const daysLeft = L.daysLeftText(project, now);
  const dates = section('Key dates', 'event', `
    <ol class="timeline">
      ${step('Date started', project.dateStarted, false)}
      ${step('Original completion', project.completionDateOriginal, true)}
      ${step('Revised completion', revised, true)}
    </ol>
    ${kv('Contract duration', `${project.contractDurationDays ?? 0} days`)}
    ${kv('Revised duration', revisedDays == null ? '-' : `${revisedDays} days`)}
    <div class="kv"><span>Days left</span><b><span class="badge ${daysLeft.startsWith('Overdue') ? 'lv-behind' : finished ? 'lv-ok' : 'lv-neutral'}">${esc(daysLeft)}</span></b></div>
    ${orders.length ? fold(page, 'fold-orders', `Time extensions &amp; suspensions (${orders.length})`, orders.map(d => `<div class="log"><b>${esc(L.orderLabel(d.documentName))}${orderBadge(d)}</b>${d.remarks ? `<span>${esc(L.remarksText(L.inEffect(d, documents)))}</span>` : ''}</div>`).join(''))
      : `<p class="none-note">${icon('info', 'sm')}No time extension or suspension orders.</p>`}`);
  const costCard = section('Contract cost', 'payments', `<div class="money">
    <div><span>${icon('work', 'sm')}Original cost</span><b>${esc(L.formatPhp(L.originalCost(project)))}</b></div>
    <div><span>${icon('receipt_long', 'sm')}Current cost</span><b>${esc(L.formatPhp(cost))}</b></div></div>`);
  const issues = `<span class="badge ${openIssues ? 'lv-watch' : 'lv-ok quiet'}">${openIssues} open ${openIssues === 1 ? 'issue' : 'issues'}</span>`;
  // No target on this card: the header's plan is the Summary's one plan figure. The report's filed target is on the
  // Weekly reports tab ("Filed against"); here its actual is dated to the week's last day.
  const weekEnd = latest && L.weekDays(latest.reportingWeek)[6];
  const report = section('Latest weekly report', 'assignment', latest ? `
    <div class="rep-top"><p>${esc(latest.reportingWeek)}</p>${issues}</div>
    ${kv(`Actual${weekEnd ? ` for ${L.displayDate(weekEnd)}` : ''}`, pct(latest.actualAccomplishmentPct))}${kv('Submitted by', latest.submittedByStaff)}`
    : `<div class="empty-row"><i class="ghost" aria-hidden="true"></i><p class="muted">No weekly reports yet</p>${issues}</div>`);
  const lots = housing && L.lotSummary(records);
  const construction = housing ? constructionCard(lots, now) : '';
  const billing = housing ? billingStatusCard(lots, payments, L.abstractUnits(project, lots.saleable)) : '';
  const paymentCard = section('Status of payment', 'receipt_long', payments.length === 0 ? `
    <div class="empty-ledger">${icon('receipt_long')}<p>No billings yet</p><div class="ghost-rows" aria-hidden="true"><i></i><i></i><i></i></div></div>` : `
    <div class="scroll"><table class="pay">
      <thead><tr><th>Billing / period covered</th><th>Date</th><th class="num">Net amount (₱)</th><th class="num">%</th><th class="num">Balance (₱)</th></tr></thead>
      <tbody>${L.netBillings(payments, cost).map(p => `<tr>
        <td>${esc(p.name || '-')}${p.periodCovered ? `<br><span class="muted">${esc(p.periodCovered)}</span>` : ''}<span class="pdate"><br>${esc(L.displayDate(p.date))}</span></td>
        <td>${esc(L.displayDate(p.date))}</td>
        <td class="num">${L.formatDecimal(L.netAmount(p))}</td>
        <td class="num">${pct(p.percentage)}</td>
        <td class="num">${L.formatDecimal(Number(p.balanceAmount) || 0)}</td></tr>`).join('')}
      </tbody>
      <tfoot><tr><th>Total</th><th></th>
        <th class="num">${L.formatDecimal(billed)}</th>
        <th class="num">${cost > 0 ? pct(billed / cost * 100) : '-'}</th>
        <th class="num">${L.formatDecimal(cost - billed)}</th></tr></tfoot>
    </table></div>${baseNote(project, cost)}`, 'wide pay-sum');

  // The phone's order (SummarySection.kt) read down the columns: report and construction, the profile, plan and dates,
  // then cost beside the payments. Without the housing card, Contract cost moves up under the report (at every width) so column 1 is
  // not one short card. Status of billing, inside Status of construction on the phone, is a full-width row above the money
  // here, so no column runs long. Those are the places the order leaves the phone's.
  return `
    <div class="bento">
      ${attention}
      <div class="col">${report}${construction || costCard}</div>
      <div class="col">${profile}</div>
      <div class="col">${barChartCard(project, documents, now, page.curve)}${dates}</div>
      ${billing}
      <div class="bento-foot">${construction ? costCard : ''}${paymentCard}</div>
    </div>`;
}

const curveTable = version => table(['Month', { text: 'Monthly', num: true }, { text: 'Cumulative', num: true }], L.chartMonths(version).map(m =>
  `<tr><td>${m.no}</td><td class="num">${m.monthlyPct.toFixed(2)}%</td><td class="num">${m.cumulativePct.toFixed(2)}%</td></tr>`).join(''));

/** BarChartCard: the chart in force, today's planned % and its S-curve by month; Edit, for those who manage the chart, opens the Bar chart page. */
function barChartCard(project, documents, now, curveOpen) {
  const edit = L.canEditChart(project, s.user.uid, s.claims) ? `<a class="text-btn" href="#/p/${esc(project.projectUuid)}/chart">${icon('edit', 'sm')}Edit</a>` : '';
  const plan = L.planOn(project, documents, now);
  if (!plan) return section('Approved bar chart', 'stacked_line_chart', emptyLine('No bar chart yet. The target % is typed in each weekly report.'), '', edit);
  const { version, day } = plan, last = L.chartLastDay(version), [month, cell] = L.cellOf(Math.min(Math.max(day, 1), last));
  const inForce = v => `${v.label} · from ${L.displayDate(v.effective)}`;
  return section('Approved bar chart', 'stacked_line_chart', `
    ${kv('In force', inForce(version))}
    ${kv('Planned as of today', `${plan.plannedPct.toFixed(2)}%${day >= 1 && day <= last ? ` · Month ${month}, cell ${cell}` : ''}`)}
    ${kv('Chart length', `${last} calendar days`)}
    ${plan.versions.filter(v => v !== version).map(v => kv('Also on file', inForce(v))).join('')}
    <details class="curve" id="chart-curve"${curveOpen ? ' open' : ''}><summary>${icon('expand_more', 'sm')}S-curve · ${plural(L.chartMonths(version).length, 'month')}</summary>${curveTable(version)}</details>`, '',
    `<a class="text-btn" href="#/p/${esc(project.projectUuid)}/print/chart-${plan.versions.indexOf(version)}">${icon('print', 'sm')}Print</a>${edit}`);
}

/** ConstructionCard: saleable lots by progress band in the lot map's colours; nothing without saleable lots. */
function constructionCard(summary, now) {
  if (!summary.saleable) return '';
  return section('Status of construction', 'home_work', `
    <p class="muted asof">As of ${esc(L.displayDate(now))}</p>
    <div class="lot-bar" role="img" aria-label="${esc(L.LOT_BANDS.map((b, i) => `${b}: ${summary.bands[i]}`).join(', '))}">${summary.bands.map((n, i) => (n ? `<i class="lot-${i}" style="flex:${n}"></i>` : '')).join('')}</div>
    ${L.LOT_BANDS.map((b, i) => `<div class="band"><i class="dot lot-${i}" aria-hidden="true"></i>${kv(b, String(summary.bands[i]))}</div>`).join('')}
    <div class="band total"><b>Grand total${summary.sites > 1 ? `, all ${summary.sites} sites` : ''}</b><b class="num words">${plural(summary.saleable, 'saleable lot')}</b></div>`);
}

/** BillingStatusCard: lots or units billed per housing billing type, a tile each across the page; nothing without saleable lots. */
function billingStatusCard(summary, payments, units) {
  if (!summary.saleable) return '';
  const word = units === summary.saleable ? 'lot' : 'unit';
  return section('Status of billing', 'request_quote', `
    <div class="money tiles">${L.billingStatus(payments, units).map(r => `<div><span>${esc(r.label)}</span>${r.units > 0
      ? `<b>${r.units}<small> of ${plural(units, word)} billed</small></b>` : '<b class="word">Not billed yet</b>'}</div>`).join('')}</div>
    ${word === 'lot' ? '' : `<p class="muted small">Counted against the profile's ${plural(units, 'unit')}, not the ${plural(summary.saleable, 'saleable lot')} drawn.</p>`}`);
}

/* ---------- Bar chart (the Approved bar chart as a sheet: items down, a cell a day across) ---------- */

const MONTH_CELLS = 30; // a month is 30 day cells, with a line and a label every five
const WORK_GREEN = '#92D050'; // the print sheet's green
const chartTabName = (st, i) => st.drafts[i].label.trim() || `Chart ${i + 1}`;
const dayColor = (f, colors) => (f == null ? '' : f === 'work' ? WORK_GREEN : colors[f].color);
const swatch = color => `<i class="bc-sw" style="background:${color}"></i>`;
const colorName = x => x.name.trim() || 'New colour';
/**
 * A row's days as one strip, as BarChartCard draws them on the phone: a run of days alike is one stop of a gradient
 * (the cell lines are drawn over it, style.css), so a long chart is a few dozen cells, not one a day.
 */
function dayStrip(fills, colors) {
  const at = x => `${(x / fills.length * 100).toFixed(4)}%`, stops = [];
  for (let a = 0, b; a < fills.length; a = b) {
    for (b = a + 1; b < fills.length && fills[b] === fills[a];) b++;
    stops.push(`${fills[a] == null ? 'transparent' : dayColor(fills[a], colors)} ${at(a)} ${at(b)}`);
  }
  return `linear-gradient(to right,${stops.join(',') || 'transparent 0 0'})`;
}
const dayCells = (fills, colors) => `<td class="bc-days" colspan="${fills.length}" style="--fill:${esc(dayStrip(fills, colors))}"></td>`;
const chartAmount = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The page's drafts (page.chart): the saved charts, or what this browser kept of an unsaved edit of them; null without a start date. */
function chartState(c) {
  const base = c.project.barChartJson || '', st = c.page.chart;
  // The saved chart arriving again (this page's save, or another screen's) is drawn from, unless an edit is open.
  if (st) { const changed = st.seen !== base; st.seen = base; if (!changed || L.chartJson(st.drafts) !== st.initial) return st; }
  const saved = L.chartDrafts(c.project);
  if (!saved) return (c.page.chart = null);
  const drafts = (L.canEditChart(c.project, s.user.uid, s.claims) && L.keptChart(kept(c, 'chart-draft'), base)) || saved;
  return (c.page.chart = { seen: base, initial: L.chartJson(saved), count: L.chartVersions(base).length, drafts, selected: Math.min(st?.selected ?? Infinity, drafts.length - 1), notes: [], sheets: [], open: {}, months: 0, tool: 'work', push: true, colNote: '', undo: [], help: false, zoom: st?.zoom ?? 1 });
}

function chartBody(c) {
  const st = chartState(c), can = L.canEditChart(c.project, s.user.uid, s.claims);
  const none = !st ? 'Set the project\'s start date first: the bar chart counts its days from it.' : !can && !st.count ? 'No bar chart yet. The target % is typed in each weekly report.' : '';
  return section('Approved bar chart', 'stacked_line_chart', none ? emptyLine(none) : `<div id="bc-page">${chartPage(c, st, can)}</div>`);
}

/**
 * What a click on the sheet paints: Work (the plain bar), one of the chart's own colours, or Erase. The colour picked
 * is named, recoloured, said to be days of work or of none, or removed on the line under the row.
 */
function chartPalette(st, v) {
  const tool = (value, body) => `<button type="button" class="bc-tool" data-bc="tool:${value}" data-tool="${value}" aria-pressed="${st.tool === value}">${body}</button>`;
  const picked = v.colors[st.tool];
  return `<div class="bc-tools"><b>Paint with</b><div class="chips" role="group" aria-label="Paint with">${tool('work', `${swatch(WORK_GREEN)}Work`)}
      ${v.colors.map((x, k) => tool(k, `${swatch(x.color)}<span>${esc(colorName(x))}</span>`)).join('')}${tool('erase', `${icon('close', 'sm')}Erase`)}
      ${tool('column', `${icon('add_circle', 'sm')}Add column`)}${tool('uncolumn', `${icon('delete', 'sm')}Remove column`)}
      <button type="button" data-bc="undo" data-undo${st.undo.length ? '' : ' disabled'}>${icon('history', 'sm')}Undo</button></div>
      <div class="bc-more"><button type="button" class="text-btn" data-bc="add-color" data-add-color>${icon('add_circle', 'sm')}Add colour</button>
        <label class="check"><input type="checkbox" data-bc="push" data-push${st.push ? ' checked' : ''}>Days with no work move the later work</label>
        <span class="small" data-col-note aria-live="polite">${esc(st.colNote)}</span></div></div>
    ${picked ? `<div class="bc-fields"><label class="field">Name of this colour<input data-bc="cname" data-cname placeholder="e.g. Suspension No. 1" value="${esc(picked.name)}"></label>
      <label class="field">Colour<input type="color" data-bc="ccolor" data-ccolor value="${esc(picked.color)}"></label>
      <label class="check"><input type="checkbox" data-bc="cwork" data-cwork${picked.work ? ' checked' : ''}>Work is done on these days</label>
      <button type="button" class="text-btn danger" data-drop-color>${icon('delete', 'sm')}Remove this colour</button></div>` : ''}`;
}

/** Under the sheet: what the green and each of the chart's colours stand for. Nothing without a colour. */
const chartLegend = v => (v.colors.length ? `<span>${swatch(WORK_GREEN)}Work</span>${v.colors.map(x => `<span>${swatch(x.color)}${esc(colorName(x))}${x.work ? '' : ' (no work)'}</span>`).join('')}` : '');

/** Under the sheet, for anyone: the sheet smaller or larger, back to 100%, or the whole chart across the screen (Fit). */
const chartZoom = st => `<div class="chips bc-zoom" role="group" aria-label="Zoom"><button type="button" data-bc="zoom:out" data-zoom="out" aria-label="Zoom out" title="Zoom out">−</button>
  <button type="button" data-bc="zoom:1" data-zoom="1" data-zoom-at title="Back to 100%">${Math.round(st.zoom * 100)}%</button>
  <button type="button" data-bc="zoom:in" data-zoom="in" aria-label="Zoom in" title="Zoom in">+</button>
  <button type="button" data-bc="zoom:fit" data-zoom="fit" title="The whole chart across the screen">Fit</button></div>`;

/** The page under its heading: a tab per chart, Import, Print and Save, the open chart's name and date, what to paint with, and its sheet. */
function chartPage(c, st, can) {
  const { project } = c, v = st.drafts[st.selected], revised = st.selected > 0;
  // A first chart not saved yet still holds the Scope of Works items until an import or an edit changes them.
  const scope = L.draftItems(L.scopeItems(project.scopeOfWork));
  const fromScope = can && v && !st.count && !revised && scope.length > 0 && scope.length === v.items.length && scope.every((x, k) => x.name === v.items[k].name && x.amount === v.items[k].amount);
  const total = items => items.reduce((t, x) => t + x.amount, 0);
  const legend = '<p class="bc-legend" data-legend></p>', sum = '<p class="bc-total" data-total aria-live="polite"></p>';
  return `<div class="bc-tools"><div class="chips" role="group" aria-label="Chart">${st.drafts.map((_, i) => `<button type="button" data-tab="${i}" aria-pressed="${i === st.selected}">${esc(chartTabName(st, i))}</button>`).join('')}
      ${can ? `<button type="button" data-add-chart>${icon('add_circle', 'sm')}${st.drafts.length ? 'Revised chart' : 'Add the chart'}</button>` : ''}</div>
      ${can ? `<button type="button" class="text-btn" data-bc="help" data-help aria-expanded="${st.help}">${icon('info', 'sm')}How to use</button>` : ''}
      ${can && v ? `<button type="button" class="text-btn" data-import>${icon('upload_file', 'sm')}Import Excel</button><input type="file" data-file hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">` : ''}
      <a class="text-btn" data-print href="#/p/${esc(project.projectUuid)}/print/chart-${st.selected}">${icon('print', 'sm')}Print</a>
      ${can ? `<button type="button" class="btn" data-save>${icon('check_circle', 'sm')}Save</button><button type="button" class="text-btn danger" data-discard>${icon('delete', 'sm')}Discard changes</button>` : ''}</div>
    ${can ? `<p class="muted small" data-help-text${st.help ? '' : ' hidden'}>A cell is a day, and a month is 30 days from the start date. Pick what to paint with, then click a day or drag across an item's row; click a day
      again to clear it. Add a colour for each reason the chart was revised and name it yourself. For a suspension, pick a colour with no work and drag the suspended days on the
      Whole project row: every item's work after them moves later by as many days, and the months are added. On one item's row it moves that item only.
      Clicking those days again takes them out and moves the work back. To put an empty column in, pick Add column and click the day where it goes: on the Whole project row
      every item gets an empty day there, on an item's row that item only, and the later work moves a day. Click once for each column you need. Remove column takes a day out
      the same way, where nothing works on it. Undo takes back the last column added or removed, the last days painted or the last month added, one at a time.
      Point at a day to see where the project is planned to be by the end of it. Under the sheet, − and + make it smaller or larger and Fit shows the whole chart across the screen. An item's cost is spread over its days of work, so the percentages and the
      cash flow under the sheet follow at once. To type a bar's days, press the item's days. What you change is kept in this browser until you save or discard it.</p>` : ''}
    <ul class="bc-errors" data-notes aria-live="polite">${st.notes.map(n => `<li${n.startsWith('Read ') ? ' class="muted"' : ''}>${esc(n)}</li>`).join('')}</ul>
    ${st.sheets.length ? `<div class="bc-tools" role="group" aria-label="Which sheet?"><b>Which sheet?</b>${st.sheets.map((sh, i) => `<button type="button" class="text-btn" data-pick="${i}">${esc(`${sh.name} · ${sh.items.length} items · ${L.formatPhp(total(sh.items))}`
      + (L.chartTotalMatches(st.selected, total(sh.items), project, c.documents) ? ' · matches the contract' : ''))}</button>`).join('')}<button type="button" class="text-btn" data-pick="-1">Cancel</button></div>` : ''}
    <ul class="bc-errors" data-errors aria-live="polite"></ul>
    <p class="error" role="alert" data-failed></p>
    ${!v ? '<p class="muted">No bar chart. Saving removes it, and the target % is typed in each weekly report again.</p>'
      : !can ? `<p class="wk-total">${esc(`${v.label} · from ${L.displayDate(v.effective)}`)}</p><div class="scroll" data-sheet>${chartSheet(c, st, can)}</div>${legend}<div class="bc-tools">${sum}${chartZoom(st)}</div>` : `
      <div class="bc-fields"><label class="field">Name<input data-bc="label" data-label value="${esc(v.label)}"></label>
        ${revised ? `<label class="field">Takes effect on<input type="date" data-bc="effective" data-effective value="${esc(v.effective)}"></label>`
          : `<p class="wk-total">Takes effect: start date · ${esc(L.displayDate(project.dateStarted))}</p>`}
        ${revised ? `<p class="muted small">Draw the revised chart from the start date, as approved. Where the approved revision changes the money, change an item's cost, or add and
          remove items: with a Variation Order the chart must total the revised contract.</p>`
          : '<p class="muted small">' + (fromScope ? '<b data-from-scope>These items are from the Scope of Works. Import Excel replaces them with the items in the file; the Scope of Works on the Summary stays as it is.</b> ' : '') + 'The original chart totals the original contract. For a suspension, a time extension or a Variation Order, add a Revised chart and change that one.</p>'}</div>
      <div class="bc-palette" data-palette>${chartPalette(st, v)}</div>
      <div class="scroll" data-sheet>${chartSheet(c, st, can)}</div>${legend}
      <div class="bc-tools">${sum}${chartZoom(st)}${revised ? `<button type="button" class="text-btn" data-bc="add-item" data-add-item>${icon('add_circle', 'sm')}Add item</button>` : ''}
        <button type="button" class="text-btn" data-bc="add-month" data-add-month>${icon('add_circle', 'sm')}Add month</button>
        <button type="button" class="text-btn danger" data-drop-chart>${icon('delete', 'sm')}${st.drafts.length === 1 ? 'Remove the bar chart' : 'Delete this chart'}</button></div>`}`;
}

/** Under the items: the chart's total, then each month's and the cumulative accomplishment (%) and cash flow, which follow the bars and the costs. */
function chartFoot(v, months) {
  const total = v.items.reduce((t, x) => t + x.amount, 0), curve = L.chartMonths(L.draftVersion(v));
  const line = (label, of) => `<tr><th scope="row" class="bc-name">${label}</th><td colspan="3"></td>${Array.from({ length: months }, (_, m) => `<td class="num m" colspan="${MONTH_CELLS}">${curve[m] ? of(curve[m]) : ''}</td>`).join('')}</tr>`;
  return `<tr><th scope="row" class="bc-name">Total</th><td class="num">${esc(L.formatPhp(total))}</td><td class="num">${total > 0 ? '100.000' : ''}</td><td></td><td class="m" colspan="${months * MONTH_CELLS}"></td></tr>
    ${line('Monthly %', m => m.monthlyPct.toFixed(2))}${line('Cumulative %', m => m.cumulativePct.toFixed(2))}
    ${line('Monthly cash flow (₱)', m => chartAmount(m.monthlyPct / 100 * total))}${line('Cumulative cash flow (₱)', m => chartAmount(m.cumulativePct / 100 * total))}`;
}

/**
 * The open chart as the contractor's sheet: Description, Cost, % and Days, then each month's 30 day cells, a day of
 * work green and a coloured day in its colour. Editors get the days as a button that opens the item's bars as From
 * and To month and day, and on a revised chart the name and cost as boxes.
 */
function chartSheet(c, st, can) {
  const v = st.drafts[st.selected], revised = st.selected > 0, months = L.sheetMonths(v, c.project.contractDurationDays, st.months), cells = months * MONTH_CELLS;
  const made = L.draftVersion(v), total = v.items.reduce((t, x) => t + x.amount, 0);
  const edge = k => (k % MONTH_CELLS ? (k % 5 ? '' : ' f') : ' m'); // where a month, or five days, start
  // The headings are dates: day 1 is the start date, so a month is headed by its 30 days and every fifth day by the date it falls on.
  const date = day => L.chartDayDate(c.project.dateStarted, day), short = day => L.displayDate(date(day)).replace(/, \d{4}$/, ''), dated = date(1) != null;
  const barRow = (b, i, j, many) => `<div class="wk-row" data-bar="${j}">${[['sm', 'From month'], ['sd', 'Day'], ['em', 'To month'], ['ed', 'Day']].map(([k, label]) =>
    `<label class="field n">${label}<input data-bc="bar:${i}:${j}:${k}" data-k="${k}" inputmode="numeric" value="${esc(b[k])}"></label>`).join('')}
    ${many ? `<button type="button" class="icon-btn" data-drop-bar aria-label="Remove this bar">${icon('close', 'sm')}</button>` : ''}</div>`;
  // A suspension of every item is drawn on this row; it shows the days of no work that an item has.
  const whole = can ? `<tr data-all><th scope="row" class="bc-name">Whole project<small>Every item: suspend or add a column here</small></th><td></td><td></td><td></td>
      ${dayCells(L.suspendedFills(made, v.colors, cells), v.colors)}</tr>` : '';
  const row = (item, i) => {
    const days = made.items[i].bars.reduce((n, [a, b]) => n + b - a + 1, 0), name = made.items[i].name || 'New item';
    return `<tr data-item="${i}"><th scope="row" class="bc-name">${can && revised ? `<span class="bc-edit"><input data-bc="name:${i}" data-name placeholder="Item name" aria-label="Item name" value="${esc(item.name)}">
        <button type="button" class="icon-btn" data-drop-item aria-label="Remove ${esc(name)}">${icon('delete', 'sm')}</button></span>` : esc(item.name)}</th>
      <td class="num">${can && revised ? `<input data-bc="amount:${i}" data-amount inputmode="decimal" placeholder="0.00" aria-label="Cost of ${esc(name)}" value="${item.amount || ''}">` : esc(L.formatPhp(item.amount))}</td>
      <td class="num" data-pct>${(total > 0 ? item.amount / total * 100 : 0).toFixed(3)}</td>
      <td class="num">${can ? `<button type="button" class="text-btn" data-bc="days:${i}" data-days aria-expanded="${Boolean(st.open[i])}" title="Type the bars to the day" aria-label="${days} days of ${esc(name)}: type the bars to the day">${days}</button>` : days}</td>
      ${dayCells(L.dayFills(made.items[i], v.colors, cells), v.colors)}</tr>
      ${can && st.open[i] ? `<tr class="bc-exact" data-item="${i}"><td colspan="${4 + cells}"><div class="bc-exact-in"><b>${esc(name)}</b>${item.bars.map((b, j) => barRow(b, i, j, item.bars.length > 1)).join('')}
        <button type="button" class="text-btn" data-bc="add-bar:${i}" data-add-bar>${icon('add_circle', 'sm')}Another bar</button></div></td></tr>` : ''}`;
  };
  return `<table class="grid-table bc-grid${can ? ' can' : ''}" data-months="${months}" style="--months:${months}">
    <thead><tr><th rowspan="2" class="bc-name">Description</th><th rowspan="2" class="num">Cost (₱)</th><th rowspan="2" class="num">%</th><th rowspan="2" class="num">Days</th>
      ${Array.from({ length: months }, (_, m) => `<th class="m" colspan="${MONTH_CELLS}">Month ${m + 1}${dated ? ` · ${short(m * MONTH_CELLS + 1)} – ${L.displayDate(date((m + 1) * MONTH_CELLS))}` : ''}</th>`).join('')}</tr>
      <tr>${Array.from({ length: cells / 5 }, (_, k) => `<th class="bc-day${edge(k * 5)}" colspan="5">${dated ? short((k + 1) * 5) : (k % 6 + 1) * 5}</th>`).join('')}</tr></thead>
    <tbody>${whole}${v.items.map(row).join('')}</tbody>
    <tbody class="bc-scroll" data-scroll-row hidden><tr><td colspan="${4 + cells}"><div class="bc-scrollbar" data-scrollbar><div></div></div></td></tr></tbody><tfoot>${chartFoot(v, months)}</tfoot></table>`;
}

/**
 * The page's controls. Typing and painting change the drafts and redraw only the figures, so the boxes keep the
 * cursor; a tab, an import or a row added redraws the page. Save writes `barChartJson` in the phone's shape with the
 * app's "Bar Chart" audit entry, as the phone's form does; until then the drafts are kept in this browser.
 */
function bindChart(c) {
  const { project, documents, page } = c, st = page.chart, el = document.getElementById('bc-page');
  const can = L.canEditChart(project, s.user.uid, s.claims), open = () => st.drafts[st.selected];
  // `bars`, while a drag paints, redraws only the days: the figures follow when the button is let go (onmouseup), as
  // writing them lays out the whole sheet again.
  const numbers = bars => {
    const v = open();
    if (!bars) {
      const errors = can ? L.chartErrors(st.drafts, project, documents) : [], dirty = L.chartJson(st.drafts) !== st.initial;
      el.querySelector('[data-errors]').innerHTML = errors.map(e => `<li>${esc(e)}</li>`).join('');
      el.querySelector('[data-print]').hidden = dirty || st.selected >= st.count; // the print page draws the saved chart
      if (v) {
        const note = L.chartTotalNote(st.selected, v.items.reduce((t, x) => t + x.amount, 0), project, documents), line = el.querySelector('[data-total]');
        line.textContent = v.items.length ? note.text : '';
        line.classList.toggle('warn', !note.ok);
        el.querySelector('[data-legend]').innerHTML = chartLegend(v);
      }
      if (!can) { scrollbar(); return; }
      el.querySelector('[data-save]').disabled = errors.length > 0 || !dirty;
      el.querySelector('[data-discard]').hidden = !dirty;
      keep(c, 'chart-draft', dirty ? L.chartKept(project.barChartJson || '', st.drafts) : null);
    }
    if (!v) return;
    const table = el.querySelector('.bc-grid'), months = L.sheetMonths(v, project.contractDurationDays, st.months);
    if (Number(table.dataset.months) !== months) { sheet(); return; } // a bar typed past the last month drawn, or taken back
    const made = L.draftVersion(v), total = v.items.reduce((t, x) => t + x.amount, 0), hues = v.colors.map(x => x.color).join();
    // Text is written only where it changed: any write in the sheet makes the browser lay out its thousands of cells again.
    const put = (node, text) => { if (node.textContent !== String(text)) node.textContent = text; };
    const days = (tr, fills) => {
      const drawn = `${fills.join()}|${hues}`;
      if (tr.dataset.drawn === drawn) return;
      tr.dataset.drawn = drawn;
      tr.children[4].style.setProperty('--fill', dayStrip(fills, v.colors));
    };
    table.querySelectorAll('tbody tr[data-item]:not(.bc-exact)').forEach((tr, i) => {
      if (!bars) {
        put(tr.querySelector('[data-pct]'), (total > 0 ? v.items[i].amount / total * 100 : 0).toFixed(3));
        put(tr.querySelector('[data-days]'), made.items[i].bars.reduce((n, [a, b]) => n + b - a + 1, 0));
      }
      // A row whose days did not change is left alone.
      days(tr, L.dayFills(made.items[i], v.colors, months * MONTH_CELLS));
    });
    const whole = table.querySelector('tr[data-all]');
    if (whole) days(whole, L.suspendedFills(made, v.colors, months * MONTH_CELLS));
    if (bars) return;
    const foot = chartFoot(v, months);
    if (table.tFoot.drawn !== foot) table.tFoot.innerHTML = table.tFoot.drawn = foot;
    put(el.querySelector(`[data-tab="${st.selected}"]`), chartTabName(st, st.selected));
    el.querySelector('[data-undo]').disabled = !st.undo.length;
    v.colors.forEach((x, k) => { const b = el.querySelector(`[data-tool="${k}"]`); b.firstElementChild.style.background = x.color; put(b.lastElementChild, colorName(x)); });
    scrollbar();
  };
  // The sheet's scroll bar, above the figures under the items (style.css hides the box's own): shown only when the
  // sheet is wider than the box, and as long as the sheet is wide.
  const scrollbar = () => {
    const box = el.querySelector('[data-sheet]'), row = box?.querySelector('[data-scroll-row]');
    if (!row) return;
    row.hidden = box.scrollWidth <= box.clientWidth;
    if (row.hidden) return;
    const bar = row.querySelector('[data-scrollbar]');
    bar.firstElementChild.style.width = `${box.scrollWidth - box.clientWidth + bar.clientWidth}px`; // the same distance to scroll
    bar.scrollLeft = box.scrollLeft;
  };
  // Moving either one moves the other (scroll does not bubble, so it is caught on the way down).
  el.addEventListener('scroll', e => {
    const box = el.querySelector('[data-sheet]'), bar = box?.querySelector('[data-scrollbar]');
    if (e.target === box && bar) bar.scrollLeft = box.scrollLeft;
    else if (e.target === bar) box.scrollLeft = bar.scrollLeft;
  }, true);
  // Drawn again, the box or button that had focus keeps it (they are named by data-bc).
  const again = draw => {
    const a = document.activeElement, key = el.contains(a) && a.dataset.bc, at = key && a.type === 'text' ? [a.selectionStart, a.selectionEnd] : null;
    draw();
    const b = key && el.querySelector(`[data-bc="${CSS.escape(key)}"]`);
    if (b) { b.focus(); if (at) b.setSelectionRange(...at); }
    numbers();
  };
  const sheet = () => again(() => { el.querySelector('[data-sheet]').innerHTML = chartSheet(c, st, can); });
  const palette = () => again(() => { el.querySelector('[data-palette]').innerHTML = chartPalette(st, open()); });
  const redraw = focus => { again(() => { el.innerHTML = chartPage(c, st, can); }); if (focus) el.querySelector(focus)?.focus(); };
  const leave = () => { st.notes = []; st.sheets = []; st.open = {}; st.months = 0; st.tool = 'work'; st.colNote = ''; st.undo = []; }; // they are about the chart that was open
  numbers();

  // The sheet's zoom, 5% to 200%, kept while the page is open. Fit measures the sheet at 100% and rounds down, so nothing is left to scroll.
  const zoomTo = z => { st.zoom = Math.min(2, Math.max(0.05, Math.round(z * 1000) / 1000)); el.style.setProperty('--bc-zoom', st.zoom); const at = el.querySelector('[data-zoom-at]'); if (at) at.textContent = `${Math.round(st.zoom * 100)}%`; scrollbar(); };
  const fitZoom = () => { el.style.setProperty('--bc-zoom', 1); const box = el.querySelector('[data-sheet]'); return Math.min(1, Math.floor(box.clientWidth / box.firstElementChild.getBoundingClientRect().width * 1000) / 1000); };
  zoomTo(st.zoom);
  document.fonts.ready.then(() => { if (el.isConnected) scrollbar(); }); // the sheet widens a little when its font arrives

  // The day pointed at, read from where the pointer is on its row's strip: the row (`i`, an item or 'all'), the day
  // (`k`, from 0) and its box on the screen (`at`). It is read before a drag paints, so a move lays the sheet out once.
  const dayAt = e => {
    const td = e.target.closest?.('.bc-days');
    if (!td) return null;
    const r = td.getBoundingClientRect(), w = r.width / td.colSpan, k = Math.min(td.colSpan - 1, Math.max(0, Math.floor((e.clientX - r.left) / w)));
    return { td, i: td.parentElement.dataset.item ?? 'all', k, at: { left: r.left + k * w, top: r.top, width: w, height: r.height } };
  };
  // Each move of the pointer: the day pointed at when it is another one than before (null off the days), else undefined.
  let pointed = null, last = null; // last: where the pointer is, for repoint
  const moved = e => { last = [e.clientX, e.clientY]; const hit = dayAt(e), key = hit && `${hit.i}:${hit.k}`; if (key === pointed) return undefined; pointed = key; return hit; };
  // Pointing at a day shows where the project is planned to be by the end of it: the cumulative %, to the day; where
  // the chart can be painted, the day is outlined too.
  const tipAt = hit => {
    const v = open(), made = (cls, show) => { let x = el.querySelector(`.${cls}`); if (!x && show) { x = el.appendChild(document.createElement('div')); x.className = cls; } if (x) x.hidden = !show; return x; };
    const tip = made('bc-tip', Boolean(hit && v)), mark = made('bc-at', Boolean(hit && v && can));
    if (!hit || !v) return;
    const day = hit.k + 1, date = L.chartDayDate(project.dateStarted, day), { at } = hit;
    tip.textContent = `${date ? `${L.displayDate(date)} · ` : ''}Month ${Math.ceil(day / MONTH_CELLS)}, day ${(day - 1) % MONTH_CELLS + 1} · Project at ${L.chartPctOn(L.draftVersion(v), day).toFixed(2)}%`;
    // Over the day, but kept inside the window at the chart's two ends (it is centred on `left`). Boxes are read in
    // screen pixels, and a zoomed page (big screens, .zoomable) multiplies what is set, so it is set divided by the zoom.
    const z = el.currentCSSZoom || 1, px = n => `${n / z}px`;
    const half = tip.getBoundingClientRect().width / 2, room = document.documentElement.clientWidth;
    tip.style.left = px(Math.max(half + 4, Math.min(room - half - 4, at.left + at.width / 2)));
    tip.style.top = px(at.top);
    if (mark) Object.assign(mark.style, { left: px(at.left), top: px(at.top), width: px(at.width), height: px(at.height) });
  };
  const untip = () => { pointed = last = null; tipAt(null); };
  // A scroll or zoom moves the days under a pointer that stays still, and no mousemove says so: the outline and tip
  // are put on the day now under it. Bound on the document, as the page scrolls too; it lets go once the sheet is gone.
  const repoint = () => {
    const target = last && document.elementFromPoint(...last), hit = target && el.contains(target) ? dayAt({ target, clientX: last[0] }) : null;
    pointed = hit && `${hit.i}:${hit.k}`;
    tipAt(hit);
  };
  const onScroll = () => { if (!el.isConnected) document.removeEventListener('scroll', onScroll, true); else if (last) repoint(); };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  el.onmousemove = e => { const hit = moved(e); if (hit !== undefined) tipAt(hit); };
  el.onmouseleave = untip;

  el.onclick = async e => {
    const on = sel => e.target.closest(sel), tab = on('[data-tab]'), v = open(), i = on('[data-item]')?.dataset.item;
    if (tab) { st.selected = Number(tab.dataset.tab); leave(); redraw(`[data-tab="${st.selected}"]`); return; }
    const zoom = on('[data-zoom]')?.dataset.zoom;
    if (zoom) { zoomTo(zoom === 'fit' ? fitZoom() : zoom === '1' ? 1 : st.zoom + (zoom === 'in' ? 0.1 : -0.1)); if (last) repoint(); return; }
    if (!can) return;
    // Undo holds the items and the months asked for as they were before each press on the sheet (a column, or days painted) and each Add month. Any other change to
    // the chart empties it, here and where a box is typed in, so it never takes back more than those presses.
    if (on('[data-pick], [data-drop-color], [data-add-item], [data-drop-item], [data-add-bar], [data-drop-bar]')) st.undo = [];
    if (on('[data-undo]')) { const was = st.undo.pop(); if (was) { v.items = was.items; st.months = was.months; el.querySelector('[data-col-note]').textContent = st.colNote = 'Took back the last change on the sheet.'; sheet(); } }
    else if (on('[data-help]')) { st.help = !st.help; on('[data-help]').setAttribute('aria-expanded', st.help); el.querySelector('[data-help-text]').hidden = !st.help; }
    else if (on('[data-import]')) el.querySelector('[data-file]').click();
    else if (on('[data-save]')) save();
    else if (on('[data-discard]')) { if (await ask('Discard your changes to the bar chart?', DISCARD)) { keep(c, 'chart-draft', null); page.chart = null; if (page === s.page) drawProject(page); } }
    else if (on('[data-pick]')) { const sh = st.sheets[on('[data-pick]').dataset.pick]; st.sheets = []; if (sh) { v.items = L.draftItems(sh.items); if (sh.colors) { v.colors = L.chartColors(sh); st.tool = 'work'; } st.notes = L.importNotes(sh); st.open = {}; } redraw('[data-import]'); }
    else if (on('[data-add-chart]')) { st.drafts.push(st.drafts.length ? L.revisedDraft(st.drafts) : L.chartDrafts({ ...project, barChartJson: '' })[0]); st.selected = st.drafts.length - 1; leave(); redraw(`[data-tab="${st.selected}"]`); }
    // The first chart left always runs from the start date.
    else if (on('[data-drop-chart]')) { st.drafts.splice(st.selected, 1); st.selected = Math.max(st.selected - 1, 0); if (st.drafts[0]) st.drafts[0].effective = project.dateStarted; leave(); redraw(st.drafts.length ? `[data-tab="${st.selected}"]` : '[data-add-chart]'); }
    else if (on('[data-tool]')) { const t = on('[data-tool]').dataset.tool; st.tool = /^\d+$/.test(t) ? Number(t) : t; palette(); }
    else if (on('[data-add-color]')) { v.colors.push(L.newColor(v.colors)); st.tool = v.colors.length - 1; palette(); el.querySelector('[data-cname]').focus(); }
    else if (on('[data-drop-color]')) { st.drafts[st.selected] = L.dropColor(v, st.tool); st.tool = 'work'; palette(); el.querySelector('[data-tool="work"]').focus(); }
    else if (on('[data-add-month]')) { undoable(v.items); st.months = L.sheetMonths(v, project.contractDurationDays, st.months) + 1; sheet(); }
    else if (on('[data-add-item]')) { v.items.push(L.emptyItem()); sheet(); el.querySelector(`[data-bc="name:${v.items.length - 1}"]`).focus(); }
    else if (on('[data-drop-item]')) { v.items.splice(i, 1); st.open = {}; sheet(); el.querySelector('[data-add-item]').focus(); }
    else if (on('[data-days]')) { st.open[i] = !st.open[i]; sheet(); }
    else if (on('[data-add-bar]')) { v.items[i].bars.push(L.emptyBar()); sheet(); el.querySelector(`[data-bc="bar:${i}:${v.items[i].bars.length - 1}:sm"]`).focus(); }
    else if (on('[data-drop-bar]')) { v.items[i].bars.splice(on('[data-bar]').dataset.bar, 1); sheet(); el.querySelector(`[data-bc="days:${i}"]`).focus(); }
  };
  if (!can) return;

  el.oninput = e => {
    const v = open(), t = e.target, i = t.closest('[data-item]')?.dataset.item;
    if (t.matches('[data-label]')) v.label = t.value;
    else if (t.matches('[data-effective]')) v.effective = t.value;
    else if (t.matches('[data-name]')) v.items[i].name = t.value;
    // A cost that does not read counts as nothing, which the item's % and the contract total then show.
    else if (t.matches('[data-amount]')) v.items[i].amount = L.parseAmount(t.value) ?? 0;
    else if (t.matches('[data-cname]')) v.colors[st.tool].name = t.value;
    else if (t.matches('[data-ccolor]')) v.colors[st.tool].color = t.value;
    else if (t.matches('[data-cwork]')) st.drafts[st.selected] = L.colorWork(v, st.tool, t.checked);
    else if (t.matches('[data-push]')) { st.push = t.checked; return; }
    else if (t.dataset.k) v.items[i].bars[t.closest('[data-bar]').dataset.bar][t.dataset.k] = t.value;
    else return;
    st.undo = []; // Undo is for presses on the sheet only (see onclick)
    if (t.matches('[data-cwork]') && Object.values(st.open).some(Boolean)) sheet(); else numbers(); // the bars typed to the day changed with it
  };

  // Painting: the day pressed takes what is picked above the sheet, or is cleared if it already had it, and so do the
  // days of that item dragged across, from the day pressed to the one the pointer is over. Each move of the pointer
  // paints again from the items as they were when the button went down, so dragging back gives the days back.
  // mousedown, not click: a touch sends it only for a tap, so scrolling the sheet with a finger paints nothing.
  let paint = null;
  const paintAt = hit => {
    const v = open();
    if (!hit || (paint && paint.i !== hit.i)) return;
    const { i } = hit, day = hit.k + 1;
    if (!paint) {
      const made = L.draftVersion(v), had = (i === 'all' ? L.suspendedFills(made, v.colors, day) : L.dayFills(made.items[i], v.colors, day))[day - 1];
      const idle = k => v.colors[k]?.work === false, erase = st.tool === 'erase' || had === st.tool;
      // Days of no work are put in, or taken out, with the later work moved (where that is ticked); the Whole project row does nothing else.
      const move = (st.push || i === 'all') && idle(erase ? had : st.tool);
      if (i === 'all' && !move) return;
      paint = { i, from: day, items: v.items, tool: erase ? 'erase' : st.tool, move };
    }
    const a = Math.min(paint.from, day), b = Math.max(paint.from, day), { tool, move } = paint;
    const one = item => (!move ? L.paintDays(item, a, b, tool, v.colors) : tool === 'erase' ? L.removeDays(item, a, b) ?? L.paintDays(item, a, b, tool, v.colors) : L.insertDays(item, a, b, tool));
    v.items = i === 'all' ? L.suspendDays(paint.items, a, b, tool) : paint.items.map((item, j) => (j === Number(i) ? one(item) : item));
    if (i === 'all' ? Object.values(st.open).some(Boolean) : st.open[i]) sheet(); else numbers(true);
  };
  // Add column and Remove column: a press is one day, put in empty where there is still work from there on (the later work a
  // day later), or taken out where nothing works on it. On the Whole project row that is every item; on an item's row, that
  // item only. One at a time, so the columns are counted by hand.
  const undoable = items => { st.undo = [...st.undo.slice(-49), { items, months: st.months }]; el.querySelector('[data-undo]').disabled = false; };
  const columnAt = hit => {
    const v = open(), day = hit.k + 1, was = v.items, at = `month ${Math.ceil(day / MONTH_CELLS)} day ${(day - 1) % MONTH_CELLS + 1}`;
    const i = hit.td.parentElement.dataset.item, who = i == null ? 'every item' : was[i].name || 'this item';
    const mine = (_, j) => i == null || j === Number(i), each = tool => was.map((x, j) => (mine(x, j) ? L.suspendDays([x], day, day, tool)[0] : x));
    if (st.tool === 'column') {
      v.items = each(null);
      st.colNote = v.items.some((x, j) => x !== was[j]) ? `Added an empty column to ${who} at ${at}: the later work moved a day.` : `No work on or after ${at} there, so nothing moved.`;
    } else if (was.filter(mine).some(x => L.removeDays(x, day, day) === null)) st.colNote = `There is work on ${at} there, so that column stays.`;
    else { v.items = each('erase'); st.colNote = `Removed the column from ${who} at ${at}: the later work moved back a day.`; }
    el.querySelector('[data-col-note]').textContent = st.colNote;
    if (v.items.some((x, j) => x !== was[j])) undoable(was);
    sheet();
  };
  el.onmousedown = e => {
    paint = null;
    const hit = e.button === 0 && dayAt(e);
    if (!hit) return;
    e.preventDefault();
    if (st.tool === 'column' || st.tool === 'uncolumn') columnAt(hit); else { paintAt(hit); if (paint) undoable(paint.items); }
  };
  el.onmousemove = e => { const hit = moved(e); if (hit === undefined) return; if (paint && e.buttons === 1) paintAt(hit); tipAt(hit); };
  el.onmouseup = () => { if (paint) numbers(); paint = null; };
  el.onmouseleave = () => { if (paint) numbers(); paint = null; untip(); };

  el.onchange = async e => {
    const input = e.target, file = input.matches('[data-file]') && input.files[0], v = open();
    if (!file) return;
    let found = null;
    try { if (file.size <= 20 * 1024 * 1024) found = await readChartWorkbook(await file.arrayBuffer()); } catch { /* not a workbook: the note below says so */ }
    input.value = ''; // so the same file, saved again, can be picked again
    if (page.chart !== st || open() !== v || !el.isConnected) return; // another chart was opened, or the page drawn again, meanwhile
    st.sheets = [];
    if (!found) st.notes = ['That file could not be read. Pick the bar chart saved as an Excel workbook (.xlsx).'];
    else if (!found.length) st.notes = ['No sheet in that file has the ITEMS / DESCRIPTION / COST header with a 1st Month row.'];
    else if (found.length === 1) { v.items = L.draftItems(found[0].items); if (found[0].colors) { v.colors = L.chartColors(found[0]); st.tool = 'work'; } st.notes = L.importNotes(found[0]); st.open = {}; st.undo = []; }
    else { st.notes = []; st.sheets = found; }
    redraw('[data-import]');
  };

  const save = async () => {
    const failed = el.querySelector('[data-failed]'), button = el.querySelector('[data-save]');
    if (L.chartErrors(st.drafts, project, documents).length) return;
    const json = L.chartJson(st.drafts);
    if (!navigator.onLine) { failed.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    button.disabled = true; failed.textContent = '';
    try {
      await addRecords(c, [[ids => L.auditRecord({ ...ids, user: s.profile.name || s.user.email, ...L.chartAudit(json) }), []]], { barChartJson: json });
      Object.assign(st, { initial: json, count: st.drafts.length });
      keep(c, 'chart-draft', null);
      savedNote();
      if (page === s.page && page.section === 'chart') drawProject(page);
    } catch (x) {
      failed.textContent = L.errorText(x, 'This account cannot change this project\'s bar chart.', 'Could not save. Try again.');
      button.disabled = false;
    }
  };
}

/* ---------- Progress (WeeklyReportsTab, MonthlyReportsTab, PhotoGalleryTab) ---------- */

function progressBody(c, chip) {
  if (chip === 'Monthly') return monthlyView(c);
  if (chip === 'Lots') return lotsView(c);
  if (chip === 'Photos') return photosView(c);
  if (chip === 'Weather') return weatherView(c);
  if (chip === 'Issues') return issuesView(c);
  const editable = L.canEdit(c.project, s.user.uid, s.claims);
  const add = editable ? `<button class="btn weekly-add" id="weekly-add">${icon('add_circle', 'sm')}New weekly report</button>` : '';
  if (!c.weekly.length) return `${add}<div class="card empty">${icon('event_note')}<p>No weekly engineer reports submitted yet</p></div>`;
  return `<section class="card section weekly-list"><div class="list-head">${add}<h2 class="list-title">NHA weekly project engineer's report</h2></div>
    ${table(['Reporting week', 'Submitted by', { text: 'Day', num: 1 }, { text: 'Days left', num: 1 }, { text: 'Target %', num: 1 }, { text: 'Actual %', num: 1 }, { text: 'Variance %', num: 1 }, { text: 'From previous', num: 1 }, { text: 'Photos', num: 1 }, ''],
      c.weekly.map(r => reportRows(r, c.weekly, c.page.id, editable, c.page.openWeekly?.[r.uuid], L.isCommunityFacility(c.project.projectType))).join(''))}</section>`;
}

const table = (head, rows, foot = '') => `<div class="scroll"><table class="grid-table"><thead><tr>${head.map(h => `<th${h.num ? ' class="num"' : ''}>${esc(h.text ?? h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>${foot}</table></div>`;
/** The Equipment table's status chip: Operational green, Idle or For Repair amber, anything else grey. */
const equipmentLevel = status => (/^operational$/i.test(status.trim()) ? 'ok' : /^(idle|for repair)$/i.test(status.trim()) ? 'watch' : 'neutral');

/** varianceColor as a text colour class; small slips stay grey. */
const noteLevel = v => { const lv = L.varianceLevel(Math.round(v * 100) / 100); return lv === 'neutral' ? 'muted' : lv; };

/** WeeklyReportCard as a table row: week, who and when, actual against target; the report's five tables and photos in the row under it, shown by Details. */
function reportRows(r, all, pid, editable = false, open = false, facility = false) {
  const target = Number(r.targetAccomplishmentPct) || 0, actual = Number(r.actualAccomplishmentPct) || 0;
  const prev = L.previousReport(all, r);
  const acc = L.accomplishmentOf(r.accomplishmentItemsJson, facility);
  const activities = L.activitiesOf(r.activitiesJson), manpower = L.manpowerOf(r.manpowerJson), equipment = L.equipmentOf(r.equipmentJson), issues = L.issuesOf(r.issuesJson);
  const photos = L.attachmentList(r.attachedPhotoUrlsJson);
  const vCell = (v, tag = 'td') => `<${tag} class="num n-${noteLevel(v)}">${signedPct(v)}</${tag}>`;
  const crew = manpower.reduce((t, m) => t + m.count, 0);
  return `<tr class="rep-row"><td><b>${esc(r.reportingWeek)}</b></td><td>${esc(r.submittedByStaff || '-')}</td><td class="num">${esc(r.daysElapsed ?? 0)}</td><td class="num">${esc(r.remainingDays ?? 0)}</td>
      <td class="num">${pct(target)}</td><td class="num"><b>${pct(actual)}</b></td>${vCell(actual - target)}<td class="num">${prev ? signedPct(actual - (Number(prev.actualAccomplishmentPct) || 0)) : '-'}</td><td class="num">${photos.length}</td>
      <td><div class="rep-actions"><button class="text-btn" data-rep-details="${esc(r.uuid)}" aria-expanded="${!!open}">${icon('expand_more', 'sm')}Details</button>
        ${editable ? `<button class="text-btn" data-edit-weekly="${esc(r.uuid)}">${icon('edit', 'sm')}Edit</button>` : ''}
        <a class="text-btn" href="#/p/${esc(pid)}/print/${esc(r.uuid)}">${icon('print', 'sm')}Print</a></div></td></tr>
    <tr class="rep-detail"${open ? '' : ' hidden'}><td colspan="10">
      <div class="rep-body">
        <h4>1. Weekly accomplishment status</h4>
        ${table(['Item', { text: 'Target', num: 1 }, { text: 'Actual', num: 1 }, { text: 'Variance', num: 1 }],
          acc.map(a => `<tr><td>${esc(a.itemDescription)} (${pct(a.weightPct)})</td><td class="num">${pct(a.targetPct)}</td><td class="num">${pct(a.actualPct)}</td>${vCell(a.variancePct)}</tr>`).join(''),
          `<tfoot><tr><th>Grand total</th><th class="num">${pct(target)}</th><th class="num">${pct(actual)}</th>${vCell(actual - target, 'th')}</tr></tfoot>`)}
        <h4>2. Activities of the week</h4>
        ${activities.length ? table(['Day of week', 'Activities', 'Remarks'], activities.map(a => `<tr><td><b>${esc(a.day)}</b></td><td>${esc(a.description).replace(/\r?\n/g, '<br>')}</td><td class="muted">${esc(a.remarks || '-').replace(/\r?\n/g, '<br>')}</td></tr>`).join(''))
          : /^\s*(\[\s*\])?\s*$/.test(r.activitiesJson || '') ? emptyLine('No activities logged.') : `<p class="raw">${esc(r.activitiesJson)}</p>`}
        <h4>3. Manpower summary</h4>
        ${manpower.length ? table(['Designation', { text: 'No. of personnel', num: 1 }], manpower.map(m => `<tr><td>${esc(m.designation)}</td><td class="num"><b>${m.count}</b></td></tr>`).join(''),
          `<tfoot><tr><th>Grand total weekly</th><th class="num">${plural(crew, 'personnel', 'personnel')}</th></tr></tfoot>`) : emptyLine('No manpower logged.')}
        <h4>4. Equipment summary</h4>
        ${equipment.length ? table(['Name of equipment', { text: 'No.', num: 1 }, 'Remarks / status'], equipment.map(e => `<tr><td>${esc(e.description)}</td><td class="num"><b>${e.count}</b></td><td><span class="badge lv-${equipmentLevel(e.status)}">${esc(e.status)}</span></td></tr>`).join(''))
          : emptyLine('No equipment logged.')}
        <h4>5. Issues encountered / action taken</h4>
        ${issues.length ? table(['Issues encountered', 'Action taken'], issues.map(i => `<tr><td>${esc(i.description)}</td><td><b>${esc([i.actionBy, i.actionTaken].filter(x => x.trim()).join(': '))}</b></td></tr>`).join(''))
          : emptyLine('No issues encountered for this reporting period.')}
        ${photos.length || editable ? `<h4>Attached site photos (${photos.length})</h4>` : ''}
        ${photos.length ? photoGrid(photos, L.photoDetails(r.photoDetailsJson)) : ''}
        ${editable ? photosButton(r, photos.length) : ''}
      </div>
    </td></tr>`;
}

/** Opens editPhotos for a weekly report. */
const photosButton = (r, count) => `<button class="text-btn entry-edit" data-edit-photos="${esc(r.uuid)}">${icon('photo_camera', 'sm')}${count ? 'Edit photos' : 'Add photos'}</button>`;

/** Photos as thumbnails that open full size; PDFs in the list as file links. */
function photoGrid(refs, details) {
  return `<ul class="photos">${refs.map(refText => {
    const d = details[refText] || {};
    const caption = [d.title, d.takenAt].filter(Boolean).map(esc).join('<br>');
    if (L.isPdf(refText)) return `<li>${fileLink(refText, d.title || 'Attached PDF')}</li>`;
    if (!L.storagePathOf(refText)) return `<li><span class="thumb gone">${icon('photo_camera')}<small>Not uploaded yet</small></span></li>`;
    return `<li><a class="thumb" data-file="${esc(refText)}" data-alt="${esc(d.title || 'Site photo')}" target="_blank" rel="noopener">${icon('photo_camera')}</a>${caption ? `<p>${caption}</p>` : ''}</li>`;
  }).join('')}</ul>`;
}

/** MonthlyReportSingleTableCard: the month's weekly figures; the month stands at its last week. */
function monthlyView(c) {
  const { page, weekly, of, now } = c;
  const months = L.reportMonths(weekly, of('monthly_reports'), now);
  const month = months.includes(page.month) ? page.month : months[0];
  const rows = L.monthReports(weekly, month);
  const last = rows[rows.length - 1];
  const t = Number(last?.targetAccomplishmentPct) || 0, a = Number(last?.actualAccomplishmentPct) || 0, v = a - t;
  const level = L.varianceLevel(Math.round(v * 100) / 100);
  const key = P.monthKey(month); // the phone prints only a month it can read ("September 2026")
  return `<section class="card section month">
    <div class="month-head">
      <label class="field">Month <select id="month">${months.map(m => `<option${m === month ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
      ${key ? `<a class="text-btn" href="#/p/${esc(page.id)}/print/${key}">${icon('print', 'sm')}Print</a>` : ''}
      <h2>Monthly accomplishment report – ${esc(month)}</h2>
      <span class="badge lv-${level}">${v >= 0 ? `Ahead (${signedPct(v)})` : `Slippage (${signedPct(v)})`}</span>
    </div>
    ${rows.length ? table(['Reporting week', { text: 'Target %', num: 1 }, { text: 'Actual %', num: 1 }, { text: 'Variance %', num: 1 }],
      rows.map(r => { const rv = (Number(r.actualAccomplishmentPct) || 0) - (Number(r.targetAccomplishmentPct) || 0);
        return `<tr><td>${esc(r.reportingWeek)}</td><td class="num">${pct(r.targetAccomplishmentPct)}</td><td class="num">${pct(r.actualAccomplishmentPct)}</td><td class="num n-${noteLevel(rv)}"><b>${signedPct(rv)}</b></td></tr>`; }).join(''),
      `<tfoot><tr><th>As of month end</th><th class="num">${pct(t)}</th><th class="num">${pct(a)}</th><th class="num n-${noteLevel(v)}">${signedPct(v)}</th></tr></tfoot>`)
      : emptyLine(`No weekly reports found for ${month}.`)}
  </section>${inspectionView(c, month)}`;
}

/**
 * MonthlyInspectionCard: Create until the month's inspection report is saved once, then what it holds with Edit and Print.
 * Create and Edit open the form (MonthlyInspectionDialog): the planned activities, with one empty row to type in, the
 * safety counts, and the photos to print, chosen from the month's weekly reports (none chosen to start). The open form
 * is page.mir until saved, so a redraw from a sync keeps it.
 */
function inspectionView(c, month) {
  const { page } = c;
  const key = P.monthKey(month);
  const can = L.canEdit(c.project, s.user.uid, s.claims);
  const done = L.inspectionOf(savedInspection(c, month)?.inspectionJson);
  const v = page.mir?.month === month ? page.mir : null;
  const head = actions => `<div class="month-head"><h2>Monthly inspection report – ${esc(month)}</h2>${actions}</div>`;
  if (!v && !done.created) {
    return `<section class="card section month mir">${head(can ? `<button class="btn" id="mir-open">${icon('add_circle', 'sm')}Create inspection report</button>` : '')}
      ${can ? '' : emptyLine('Not created yet.')}</section>`;
  }
  if (!v) {
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    return `<section class="card section month mir">${head(`${can ? `<button class="text-btn" id="mir-open">${icon('edit', 'sm')}Edit</button>` : ''}
      ${key ? `<a class="text-btn" href="#/p/${esc(page.id)}/print/mir-${key}">${icon('print', 'sm')}Print inspection report</a>` : ''}`)}
      <p class="mir-sum">${n(done.planned.length, 'planned activity', 'planned activities')} · Accidents ${esc(done.accidents || '–')} · Lost-time ${esc(done.lostTime || '–')} · ${n(done.photos.length, 'photo', 'photos')}</p>
    </section>`;
  }
  const rows = [...v.planned];
  if (!rows.length || rows.at(-1).description || rows.at(-1).target) rows.push({ description: '', target: '' });
  const hint = { description: 'Type an activity', target: 'Target date or remarks' };
  const cell = (i, k, label) => `<input data-mir="${k}" data-i="${i}" value="${esc(rows[i][k])}" placeholder="${hint[k]}" aria-label="${esc(label)}">`;
  const count = (k, label) => `<input data-mir="${k}" value="${esc(v[k])}" inputmode="numeric" aria-label="${esc(label)}">`;
  const weeks = key ? P.inspectionWeeks(c.weekly, key).weeks : [];
  const withPhotos = weeks.map(w => ({ w, refs: L.attachmentList(w.attachedPhotoUrlsJson).filter(x => !L.isPdf(x)), details: L.photoDetails(w.photoDetailsJson) }))
    .filter(x => x.refs.length);
  const pick = (w, details) => (ref, i) => {
    const title = details[ref]?.title || '';
    if (!L.storagePathOf(ref)) return `<li><span class="thumb gone">${icon('photo_camera')}<small>Not uploaded yet</small></span></li>`;
    return `<li><label class="pick"><input type="checkbox" data-mir-photo value="${esc(ref)}"${v.photos.includes(ref) ? ' checked' : ''} aria-label="${esc(`${title || `Photo ${i + 1}`}, ${w.reportingWeek}`)}">`
      + `<span class="thumb" data-file="${esc(ref)}" data-alt="">${icon('photo_camera')}</span>${title ? `<small>${esc(title)}</small>` : ''}</label></li>`;
  };
  return `<section class="card section month mir">${head('')}
    <div class="scroll"><table class="grid-table mir-sheet">
      <thead><tr><th colspan="3">Planned activities for next month</th></tr><tr><th class="no"></th><th>Description</th><th>Target date / remarks</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td class="no">${i + 1}.</td><td>${cell(i, 'description', `Activity ${i + 1} description`)}</td><td>${cell(i, 'target', `Activity ${i + 1} target date or remarks`)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="scroll"><table class="grid-table mir-sheet">
      <thead><tr><th colspan="4">Safety / accident report</th></tr></thead>
      <tbody><tr><th>No. of accidents / incidents this month</th><td class="num">${count('accidents', 'Accidents or incidents this month')}</td><th>Lost-time incidents</th><td class="num">${count('lostTime', 'Lost-time incidents')}</td></tr></tbody>
    </table></div>
    <h3 class="mir-photos-head">Photos to print <span class="muted" id="mir-count">· ${v.photos.length} chosen</span></h3>
    ${withPhotos.length ? withPhotos.map(({ w, refs, details }) => `<div class="mir-week">
      <p>${esc(w.reportingWeek)} <span class="muted" data-week-count>· ${refs.filter(r => v.photos.includes(r)).length} of ${refs.length}</span></p>
      <ul class="photos picks">${refs.map(pick(w, details)).join('')}</ul></div>`).join('') : emptyLine("No photos in this month's weekly reports.")}
    <div class="form-foot"><p class="error" role="alert" id="mir-error"></p><div class="actions">
      <button class="text-btn" id="mir-cancel">Cancel</button><button class="btn" id="mir-save">Save</button></div></div>
  </section>`;
}

/** The month's monthly record, which holds its inspection report. */
const savedInspection = (c, month) => c.of('monthly_reports').find(r => (r.reportingMonth || '').trim().toLowerCase() === month.toLowerCase());
/** Whether the open inspection form differs from what is saved. */
const inspectionChanged = (c, mir) => !!mir && L.inspectionJson(mir) !== L.inspectionJson(L.inspectionOf(savedInspection(c, mir.month)?.inspectionJson));

/** Create/Edit open the form; each keystroke and tick goes into page.mir; Save stores it on the month's record (making it when there is none). */
function bindInspection(c) {
  const { page } = c;
  const month = document.querySelector('.mir h2')?.textContent.replace(/^Monthly inspection report – /, '');
  const sheet = main.querySelector('.mir');
  if (!month) return;
  const open = document.getElementById('mir-open');
  if (open) open.onclick = () => { page.mir = { month, ...L.inspectionOf(savedInspection(c, month)?.inspectionJson) }; drawProject(page); };
  if (!sheet.querySelector('#mir-save')) return;
  const draft = page.mir;
  // Ticked photos in the form's order (week order); one in two weeks counts once.
  const ticks = () => [...new Set([...sheet.querySelectorAll('[data-mir-photo]:checked')].map(x => x.value))];
  sheet.onchange = e => {
    if (!e.target.matches('[data-mir-photo]')) return;
    sheet.querySelectorAll('[data-mir-photo]').forEach(x => { if (x.value === e.target.value) x.checked = e.target.checked; });
    draft.photos = ticks();
    document.getElementById('mir-count').textContent = `· ${draft.photos.length} chosen`;
    sheet.querySelectorAll('.mir-week').forEach(wk => {
      const on = [...wk.querySelectorAll('[data-mir-photo]')].filter(x => x.checked).length;
      wk.querySelector('[data-week-count]').textContent = `· ${on} of ${wk.querySelectorAll('li').length}`;
    });
  };
  sheet.oninput = e => {
    const k = e.target.dataset.mir;
    if (!k) return;
    if (k === 'accidents' || k === 'lostTime') { draft[k] = e.target.value; return; }
    const i = Number(e.target.dataset.i);
    draft.planned[i] ||= { description: '', target: '' };
    draft.planned[i][k] = e.target.value;
    // A row typed into last gets an empty one after it.
    if (i === sheet.querySelectorAll('[data-mir="description"]').length - 1 && e.target.value.trim()) {
      const active = { k, i, at: e.target.selectionStart };
      drawProject(page);
      const again = main.querySelector(`.mir [data-mir="${active.k}"][data-i="${active.i}"]`);
      again?.focus(); again?.setSelectionRange(active.at, active.at);
    }
  };
  document.getElementById('mir-cancel').onclick = async () => {
    if (inspectionChanged(c, page.mir) && !await ask('Discard your changes to the inspection report?', DISCARD)) return;
    page.mir = null; drawProject(page);
  };
  document.getElementById('mir-save').onclick = async () => {
    const btn = document.getElementById('mir-save'), err = document.getElementById('mir-error');
    const rec = savedInspection(c, month);
    draft.photos = ticks(); // a tick for a photo since taken out of its weekly report goes
    if (L.inspectionOf(rec?.inspectionJson).created && !inspectionChanged(c, draft)) { page.mir = null; drawProject(page); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    btn.disabled = true; err.textContent = '';
    const json = L.inspectionJson(draft), weeks = L.monthReports(c.weekly, month);
    try {
      await (rec ? saveEdit(c, rec, { inspectionJson: json }, 'monthly report', L.monthlyAudit(month, weeks, true))
        : addRecord(c, ids => L.newMonthlyRecord({ ...ids, preparedBy: s.profile.name || s.user.email }, month, weeks, '', json), L.monthlyAudit(month, weeks, false)));
      page.mir = null; savedNote(); drawProject(page);
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      btn.disabled = false;
    }
  };
}

/* ---------- Lots (SubdivisionPlanTab) ---------- */

// SubdivisionPlanTab in monitoring mode: the plan with each lot coloured over it. Drag to move, Ctrl/⌘ + wheel or pinch to zoom,
// double-click for 250%; click a lot for its card, and "History & details" for LotInfoDialog.
const lotState = page => (page.lots ||= { site: null, query: '', band: 'ALL', billing: 'ALL', completion: 'ALL', sel: null, more: false, view: null, draw: null, group: null, frame: null, renum: null, trace: false, setup: false });
// focus: the lot on the plan that last had focus (its Tab stop); refocus: the plan had focus before a redraw; setup: the Plan setup section is open; draw: the corners of a lot being added, or (draw.lot: its uuid) of a lot whose outline is being edited; trace: a click traces the lot around it instead of adding a corner; group: the lots picked for one update; frame: the print area being marked (its first corner); renum: the block being renumbered
const lotSite = (c, st) => { const sites = L.sdpSites(c.records); return { sites, site: sites.find(x => x.site === st.site) || sites[0] }; };
const ZOOMS = [[0.25, '25%'], [0.5, '50%'], [2.5, '250%']];
/** A row that scrolls sideways on a phone, redrawn at its start: scroll only the row (never the page) so its pressed button shows. */
function keepInView(rowEl) {
  const on = rowEl?.querySelector('[aria-pressed="true"]');
  if (!on || rowEl.scrollWidth <= rowEl.clientWidth) return;
  const r = on.getBoundingClientRect(), row = rowEl.getBoundingClientRect();
  if (r.right > row.right) rowEl.scrollLeft = r.left - row.left - 16;
}
/** "Filters", or "Filters (2)" with two of Progress, Billing and Status narrowed. */
const filterLabel = st => { const n = ['band', 'billing', 'completion'].filter(k => st[k] !== 'ALL').length; return n ? `Filters (${n})` : 'Filters'; };

function lotsView(c) {
  const st = lotState(c.page);
  const { sites, site } = lotSite(c, st);
  const upload = L.canManagePlans(c.project, s.user.uid, s.claims) ? `<button class="text-btn" id="plan-upload">${icon('cloud_upload', 'sm')}Upload plan</button>` : '';
  if (!site) return `<div class="card empty">${icon('home_work')}<p>No subdivision plan uploaded yet</p>${upload}</div>`;
  const edit = L.canEdit(c.project, s.user.uid, s.claims), manage = L.canManagePlans(c.project, s.user.uid, s.claims);
  const busy = st.draw || st.frame;
  const addLot = !busy && site.plan.pdfFileUrl && edit ? `<button class="text-btn" id="lot-add">${icon('add_circle', 'sm')}Add lot</button>` : '';
  // The plan's own tools (the phone's header and plan menu), put away while a lot is being drawn: the scale under the
  // title, Add lot as the one action beside the plan, and the rest folded under Plan setup.
  const scale = Number(site.plan.scaleDenominator) || 0, unfound = site.lots.filter(l => L.foundLot(l) && !l.progress).length;
  const scaleLine = busy ? '' : edit ? `<button class="text-btn" id="plan-scale">${scale ? `Scale 1:${scale} (change)` : 'Set the plan scale to work out lot areas'}</button>` : scale ? `<span class="muted small">Scale 1:${scale}</span>` : '';
  const findLots = !busy && manage && site.plan.pdfFileUrl ? `<button class="text-btn" id="lots-find">${icon('search', 'sm')}Find lots</button>` : '';
  const tools = busy ? '' : [
    findLots, upload,
    edit ? `<button class="text-btn" id="plan-turn">${icon('rotate_90_degrees_cw', 'sm')}Turn plan</button>` : '',
    edit && site.plan.pdfFileUrl ? '<button class="text-btn" id="plan-frame">Print area</button>' : '',
    edit && unfound ? `<button class="text-btn" id="lots-unfind">Remove found lots (${unfound})</button>` : '',
    manage ? `<button class="text-btn" id="plan-site">Make v${esc(site.plan.version ?? 1)} its own site</button>` : '',
    manage ? `<button class="text-btn danger" id="plan-delete">${icon('delete', 'sm')}Delete plan</button>` : '',
  ].join('');
  const name = p => `${p.planName || 'Subdivision plan'} · v${p.version ?? 1}`;
  const title = manage && !busy && site.plans.length > 1
    ? `<select id="plan-rev" aria-label="Revision in use">${site.plans.map(p => `<option value="${esc(p.uuid)}"${p === site.plan ? ' selected' : ''}>${esc(name(p))}</option>`).join('')}</select>`
    : `${esc(site.plan.planName || 'Subdivision plan')} <span class="muted">v${esc(site.plan.version ?? 1)}</span>`;
  const k = L.lotStats(site.lots);
  const select = (key, label) => `<label class="field">${label}<select data-lot-filter="${key}">${L.LOT_FILTERS[key].map(o => `<option value="${esc(o)}"${o === st[key] ? ' selected' : ''}>${esc(L.shownWord(o))}</option>`).join('')}</select></label>`;
  const legend = `<div class="lot-legend">${L.LOT_BANDS.map((b, i) => `<span><i class="dot lot-${i}"></i>${esc(b)}</span>`).join('')}<span><i class="dot lot-n"></i>Not a housing unit</span><span><i class="dot billed"></i>Billed</span></div>`;
  // One toolbar: the title, the scale and Plan setup, with the plan's links at the right; Plan setup opens its tools as a row of
  // buttons under it (user, 2026-11-25: buttons, no dead space). Then the search and the plan; the legend shares the zoom bar's row.
  return `<section class="card section lots">
    ${sites.length > 1 ? `<div class="seg lot-sites" role="group" aria-label="Site">${sites.map(x => `<button data-lot-site="${esc(x.site)}" aria-pressed="${x === site}">${esc(x.site || 'Main site')}</button>`).join('')}</div>` : ''}
    <div class="lots-head"><div><h2>${title}</h2>${scaleLine}${tools ? `<button class="text-btn" id="plan-setup" aria-expanded="${Boolean(st.setup)}" aria-controls="plan-tools">${icon('expand_more', 'sm')}Plan setup</button>` : ''}</div>
      <span class="lots-links">${site.plan.pdfFileUrl ? fileLink(site.plan.pdfFileUrl, 'Plan PDF') : ''}
        ${site.plan.pdfFileUrl ? `<a class="text-btn" href="#/p/${esc(c.page.id)}/print/sdp">${icon('print', 'sm')}Print</a>` : ''}${addLot}</span></div>
    ${tools ? `<div class="plan-panel" id="plan-tools" role="group" aria-label="Plan setup"${st.setup ? '' : ' hidden'}>${tools}</div>` : ''}
    <div class="lot-filters">
      <label class="field grow">Search<input type="search" id="lot-q" placeholder="Block, lot, unit (b3-l12)" value="${esc(st.query)}" autocomplete="off"></label>
      <button class="pill" id="lot-filter-toggle" aria-expanded="${Boolean(st.filters)}" aria-controls="lot-filter-set">${icon('filter_list', 'sm')}<span id="lot-filter-n">${filterLabel(st)}</span></button>
      <div class="lot-filter-set" id="lot-filter-set"${st.filters ? '' : ' hidden'}>${select('band', 'Progress')}${select('billing', 'Billing')}${select('completion', 'Status')}</div>
    </div>
    <p class="muted lot-count" id="lot-count" role="status"></p>
    <p class="sr-only" id="lot-keys">On the plan, the arrow keys move between lots, Enter or Space picks one and Escape clears it.</p>
    ${st.draw ? `<div class="lot-draw" role="group" aria-label="${st.draw.lot ? 'Edit outline' : 'Add lot'}"><p class="muted small" id="draw-hint" aria-live="polite"></p>
      ${st.draw.lot ? '' : `<button class="pill" id="draw-trace" aria-pressed="${Boolean(st.trace)}">Trace with a click</button>`}
      <button class="text-btn" id="draw-undo">Undo corner</button><button class="btn" id="draw-save">${st.draw.lot ? 'Save outline' : 'Save lot'}</button><button class="text-btn" id="draw-done">Done</button></div>` : ''}
    ${st.frame ? `<div class="lot-draw" role="group" aria-label="Plan area for printing"><p class="muted small" id="frame-hint" aria-live="polite"></p>
      <button class="text-btn" id="frame-close">Close</button><button class="text-btn" id="frame-page">Whole page</button><button class="text-btn" id="frame-fit">Fit to lots</button></div>` : ''}
    ${site.lots.length || busy ? `<div class="lot-frame"><div class="lot-viewer${busy ? ' drawing' : ''}" id="lot-plan">
      <div class="lot-stage" id="lot-stage"></div><p class="lot-wait">${loading('Drawing the plan…')}</p>
      <p class="wheel-hint" id="wheel-hint" aria-hidden="true">Hold ${MAC ? '⌘' : 'Ctrl'} and scroll to zoom</p>
    </div><div class="lot-card" id="lot-card" hidden></div>
    <div class="zoom-bar" id="zoom-bar" role="group" aria-label="Zoom">
      ${ZOOMS.map(([z, label]) => `<button data-zoom="${z}">${label}</button>`).join('')}
      <button data-zoom-step="0.8" aria-label="Zoom out">−</button><b id="zoom-pct">100%</b><button data-zoom-step="1.25" aria-label="Zoom in">+</button>
      <button data-zoom="reset">Reset</button></div>${legend}</div>` : emptyLine('No lots drawn on this plan yet.') + legend}
    <p class="muted lot-sum">${sites.length > 1 ? esc(site.site || 'Main site') : 'This plan'}: ${plural(k.total, 'saleable lot')}, and as marked on ${k.total === 1 ? 'it' : 'them'} ${k.m1} M1 billed, ${k.m2} M2 billed, ${k.notBilled} not billed, ${k.completed} completed. Average progress per lot ${k.avg.toFixed(2)}%, which is not Work done. ${figuresHelp()}</p>
    <div id="lot-results"></div>
  </section>`;
}

/**
 * The selected lot's card under the plan (the phone's bottom sheet): Update progress is its one filled action, with
 * Record inspection and History & details beside it; the rarer tools fold under More lot tools, open or shut as the
 * user left it (`tools`), and open until then for a lot still to be named.
 */
function lotCard(l, editable = false, tools) {
  const p = l.progress || {};
  const pct = L.lotProgress(l), billing = L.lotBillingLabel(l.progress), billed = billing !== 'NOT BILLED';
  const road = L.lotUse(l) === 'Road Lot';
  const line = (road ? `Road: ${L.ROAD_STATES[L.roadState(pct)]} • Drainage: ${Number(p.drainageProgress) >= 100 ? 'Completed' : 'Not completed'}`
    : `Progress: ${pct}% (${p.constructionStatus || 'Not Started'})`) + ` • Area: ${Number(l.lotAreaSqM) || 0} sq.m • Unit: ${l.housingUnitNumber || 'N/A'}`;
  return `<div class="lc-head"><span class="lot-pct ${L.lotColour(l)}">${icon('home_work', 'sm')}</span><b>${esc(L.lotLabel(l))}</b>
      <span class="lc-bill${billed ? ' on' : ''}">${esc(L.billingText(billing))}</span>
      <button class="icon-btn" id="lot-card-close" aria-label="Close">${icon('close', 'sm')}</button></div>
    <p>${esc(line)}</p>
    ${p.lastModifiedBy ? `<p class="lc-upd">Last updated: ${esc(p.lastModifiedDate ? L.displayDate(p.lastModifiedDate) : '')} by ${esc(p.lastModifiedBy)}</p>` : ''}
    <div class="lc-actions">${editable ? `<button class="btn lc-main" id="lot-edit">${icon('edit', 'sm')}Update progress</button>
      <button class="btn lc-more" id="lot-inspect">${icon('assignment', 'sm')}Record inspection</button>` : ''}
      <button class="btn lc-more" id="lot-more">${icon('history', 'sm')}History &amp; details</button></div>
    ${editable ? `<details class="plan-tools lc-tools" id="lot-tools"${tools ?? L.unassigned(l) ? ' open' : ''}><summary>${icon('expand_more', 'sm')}More lot tools</summary><div class="lc-actions">
      <button class="btn lc-more" id="lot-name">${icon('home_work', 'sm')}Name &amp; use</button>
      <button class="btn lc-more" id="lot-group">${icon('add_circle', 'sm')}Select more lots</button>
      <button class="btn lc-more" id="lot-outline">${icon('architecture', 'sm')}Edit outline</button>
      <button class="btn lc-more" id="lot-renum">${icon('edit', 'sm')}${L.unassigned(l) ? 'Number lots' : `Renumber Block ${esc(l.blockNumber)}`}</button></div></details>` : ''}`;
}

/** The group-select bar (the phone's "N lots selected" sheet): the lots picked get one use, one progress update, or one billing mark. */
const groupCard = n => `<div class="lc-head"><b>${plural(n, 'lot')} selected</b>
    <button class="icon-btn" id="group-cancel" aria-label="Cancel">${icon('close', 'sm')}</button></div>
  <p>Click lots on the plan to add or remove them.</p>
  <div class="lc-group"><label class="field">Set use<select id="group-use"${n ? '' : ' disabled'}><option value="">Choose…</option>${L.LOT_USES.map(u => `<option>${esc(u)}</option>`).join('')}</select></label>
    <button class="btn lc-more" id="group-update"${n ? '' : ' disabled'}>${icon('edit', 'sm')}Update progress</button>
    <button class="btn lc-more" id="group-billing"${n ? '' : ' disabled'}>${icon('receipt_long', 'sm')}Mark billed</button></div>`;

/** The renumber panel (the phone's RENUMBER BLOCK PANEL): the `n` lots picked get the block typed, and numbers from where they sit. */
function renumCard(r, n, notes) {
  const chip = (key, label, on) => `<button data-renum="${key}" aria-pressed="${Boolean(on)}">${label}</button>`;
  return `<div class="lc-head"><b>${esc(!n ? 'Renumber blocks' : r.block ? `Renumber Block ${r.block} (${plural(n, 'lot')})` : `Number lots (${plural(n, 'lot')})`)}</b>
      <button class="icon-btn" id="renum-close" aria-label="Close">${icon('close', 'sm')}</button></div>
    <p>${!n ? 'Saved. Click a lot to renumber its block.' : r.block ? 'Check the numbers on the shaded lots against the plan. Click a lot to add it to this block or take it out.'
      : 'Click the other lots of this block to add them, then type the block on the plan and its first lot.'}</p>
    ${notes.map(t => `<p class="lc-upd">${esc(t)}</p>`).join('')}
    ${n ? `<div class="lc-group"><label class="field">Block on plan<input id="renum-to" maxlength="10" autocomplete="off" value="${esc(r.to)}"></label>
        <label class="field">First lot<input id="renum-first" inputmode="numeric" maxlength="4" autocomplete="off" value="${esc(r.first)}"></label></div>
      <div class="chips" role="group" aria-label="Numbering">${chip('odd', 'Odd / even rows', !r.consecutive)}${chip('consecutive', 'Consecutive', r.consecutive)}${chip('otherEnd', 'Start from other end', r.otherEnd)}${chip('otherRow', 'Start on other row', r.otherRow)}</div>
      <p class="lc-upd" id="renum-others"></p><p class="error" role="alert" id="renum-err"></p>
      <div class="lc-actions"><button class="btn lc-more" id="renum-save">Save numbers</button></div>` : ''}`;
}

/** LotInfoDialog's current status and inspection history (`inspections`: L.lotInspections), read-only. */
function lotDetail(l, inspections) {
  const pctOf = x => Number(x.physicalProgress) || 0;
  const history = !inspections.length ? emptyLine('No inspection recorded yet.')
    : `<p class="muted small">Timeline: ${esc([...inspections].reverse().map(x => `${pctOf(x)}%`).join(' → '))}</p>${inspections.map(x => `<div class="insp">
      <i class="dot lot-${L.lotBand(pctOf(x))}"></i><b>${esc(`${pctOf(x)}% • ${x.constructionStatus || ''}`)}</b><span>${esc(L.billingText(x.billingStatus))}</span>
      <p>${esc(`${x.inspectionDate ? L.displayDate(x.inspectionDate) : ''} by ${x.inspectedBy || ''}${x.change ? ` (${x.change})` : ''}`)}</p>
      ${(x.remarks || '').trim() ? `<p>Remarks: ${esc(x.remarks)}</p>` : ''}</div>`).join('')}`;
  const p = l.progress || {};
  const road = L.lotUse(l) === 'Road Lot';
  const photos = L.attachmentList(p.photosJson);
  const bill = (status, date, ref) => (status === 'BILLED' ? ['Billed', date && L.displayDate(date), ref].filter(Boolean).join(' · ') : 'Not billed');
  return `<div class="lot-detail" id="lot-detail">
    <div class="ld-head"><h3>${esc(L.lotLabel(l))}</h3><span class="lot-pct ${L.lotColour(l)}">${L.lotProgress(l)}%</span>
      <button class="text-btn" id="lot-close">${icon('close', 'sm')}Close</button></div>
    ${kv('Use', L.lotUse(l))}
    ${kv('Physical progress', `${L.lotProgress(l)}% (${p.constructionStatus || 'Not Started'})`)}
    ${road ? kv('Drainage progress', `${Number(p.drainageProgress) || 0}%`) : ''}
    ${kv('Developer billing', L.billingText(L.lotBillingLabel(l.progress)))}
    ${kv('M1 (80%)', bill(p.billingStatus, p.billingDate, p.billingReference))}
    ${kv('M2 (20%)', bill(p.m2BillingStatus, p.m2BillingDate, p.m2BillingReference))}
    ${kv('Housing unit', l.housingUnitNumber || 'N/A')}
    ${kv('Area', Number(l.lotAreaSqM) > 0 ? `${Number(l.lotAreaSqM).toLocaleString('en-US', { maximumFractionDigits: 2 })} sq.m` : '-')}
    ${kv('Current activity', p.currentActivity)}${kv('Contractor', p.contractor)}
    ${kv('Start date', p.startDate && L.displayDate(p.startDate))}${kv('Target completion', p.targetCompletionDate && L.displayDate(p.targetCompletionDate))}
    ${kv('Remarks', p.remarks)}
    ${photos.length ? `<h4>Lot photos (${photos.length})</h4>${photoGrid(photos, {})}` : ''}
    <h4>Inspection history (${inspections.length})</h4>${history}
  </div>`;
}

/** A pick of the billings under Payments (latest first) that fills the billing reference box `name`; nothing without billings. */
const refPick = (c, name) => (c.payments.length ? `<label class="field">Billing under Payments<select data-ref-pick="${name}"><option value="">Choose a billing…</option>${
  [...c.payments].reverse().map(p => `<option>${esc(L.billingRef(p))}</option>`).join('')}</select></label>` : '');
const refPicked = form => form.querySelectorAll('[data-ref-pick]').forEach(pick => { pick.onchange = () => { form[pick.dataset.refPick].value = pick.value; }; });

/**
 * UpdateLotProgressDialog without the lot's name and use (those are lotForm's): the progress band (a road lot's
 * state and drainage), status, activity, remarks and photos, and the M1 and M2 billing marks, saved together.
 * A photo added here has no "Block X Lot Y" stamp.
 */
function editLot(c, lot) {
  const p = lot.progress || {}, pct = L.lotProgress(lot), road = L.lotUse(lot) === 'Road Lot', label = L.lotLabel(lot);
  const refs = L.attachmentList(p.photosJson), drained = Number(p.drainageProgress) >= 100;
  const billed = [p.billingStatus === 'BILLED', p.m2BillingStatus === 'BILLED'];
  const info = i => { const [date, by, refNo] = i ? [p.m2BillingDate, p.m2BilledBy, p.m2BillingReference] : [p.billingDate, p.billedBy, p.billingReference];
    return `${date ? L.displayDate(date) : 'N/A'} • By: ${by || 'N/A'}${refNo ? ` • Ref No: ${refNo}` : ''}`; };
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>${esc(label)} construction &amp; billing</h2>
    <label class="field">${road ? 'Road' : 'Physical progress'}<select name="band">${(road ? L.ROAD_STATES : L.LOT_BANDS).map((o, i) =>
      `<option value="${i}"${i === (road ? L.roadState(pct) : L.lotBand(pct)) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
    ${road ? `<label class="check"><input type="checkbox" name="drainage"${drained ? ' checked' : ''}>Drainage completed</label>` : ''}
    <label class="field">Construction status<input name="constructionStatus" value="${esc(p.constructionStatus ?? 'Not Started')}" autocomplete="off"></label>
    <label class="field">Current activity (e.g. rebar, concreting)<input name="currentActivity" value="${esc(p.currentActivity || '')}" autocomplete="off"></label>
    <label class="field">Remarks<input name="remarks" value="${esc(p.remarks || '')}" autocomplete="off"></label>
    <h3>Lot photos (${refs.length})</h3>
    ${refs.length ? `<ul class="photo-edit">${refs.map((refText, i) => `<li>
      ${L.storagePathOf(refText) ? `<a class="thumb" data-file="${esc(refText)}" data-alt="Photo of ${esc(label)}" target="_blank" rel="noopener">${icon('photo_camera')}</a>`
        : `<span class="thumb gone">${icon('photo_camera')}<small>Not uploaded yet</small></span>`}
      <label class="check"><input type="checkbox" data-drop="${i}">Remove this photo</label></li>`).join('')}</ul>` : ''}
    <label class="field">Add photos<input type="file" name="photos" accept="image/*" multiple></label>
    <fieldset class="lot-billing"><legend>Developer billing</legend>
      ${[0, 1].map(i => `<label class="check"><input type="checkbox" name="m${i + 1}"${billed[i] ? ' checked' : ''}><span>${i ? 'M2 · 20%' : 'M1 · 80%'} billed${billed[i] ? `<br><small class="muted">${esc(info(i))}</small>` : ''}</span></label>
      <div data-bill="${i}">${refPick(c, `ref${i + 1}`)}<label class="field">Billing reference / voucher no. (optional)<input name="ref${i + 1}" autocomplete="off"></label>
        <label class="field">Billing remarks (optional)<input name="note${i + 1}" autocomplete="off"></label></div>`).join('')}
      <small class="muted">M2 can be marked once M1 is billed.</small>
    </fieldset>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  // M2 follows M1: it is billed after M1 and unbilled before M1. A newly ticked mark asks for its reference.
  const billing = () => {
    form.m1.disabled = form.m1.checked && form.m2.checked;
    form.m2.disabled = !form.m1.checked && !form.m2.checked;
    [form.m1, form.m2].forEach((m, i) => { form.querySelector(`[data-bill="${i}"]`).style.display = m.checked && !billed[i] ? '' : 'none'; });
  };
  form.m1.onchange = form.m2.onchange = billing;
  billing();
  refPicked(form);
  // The status follows the band picked; it can still be retyped.
  form.band.onchange = () => { form.constructionStatus.value = L.statusForProgress(L.pickedProgress(pct, Number(form.band.value), road)); };
  const values = () => ({
    progress: L.pickedProgress(pct, Number(form.band.value), road),
    drainage: !road ? null : form.drainage.checked === drained ? Number(p.drainageProgress) || 0 : form.drainage.checked ? 100 : 0,
    constructionStatus: form.constructionStatus.value, currentActivity: form.currentActivity.value, remarks: form.remarks.value,
    photos: refs.filter((_, i) => !form.querySelector(`[data-drop="${i}"]`).checked),
    billing: [1, 2].map(i => ({ billed: form[`m${i}`].checked, reference: form[`ref${i}`].value, remarks: form[`note${i}`].value })),
  });
  const changed = () => JSON.stringify(values()) !== initial || form.photos.files.length > 0;
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => (!changed() || await ask('Discard your changes to this lot?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    if (!changed()) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const f = values();
      // Every photo is prepared before the first upload, so a file that is not a photo stops the save with nothing sent.
      const blobs = [];
      for (const file of form.photos.files) {
        const blob = await attachmentBlob(file, L.PHOTO_MAX_EDGE);
        if (blob[1] === 'pdf') throw new Error('Only photos can be added here.');
        blobs.push(blob);
      }
      for (const blob of blobs) f.photos.push(await uploadFile(c, blob));
      const saved = L.lotSave(lot, f, { user: s.profile.name || s.user.email, at: `${today()} ${new Date().toTimeString().slice(0, 5)}`, contractor: c.project.contractor || '' });
      if (!saved) { done(); return; }
      await (lot.progress ? saveEdits(c, [[lot.progress, saved.changes, saved.audits]], 'lot')
        : addRecords(c, [[ids => L.newLotProgressRecord(ids, lot, saved.changes), saved.audits]]));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  loadFiles(d);
  d.showModal();
}

const nowStamp = () => `${today()} ${new Date().toTimeString().slice(0, 5)}`; // "yyyy-MM-dd HH:mm", as the phone stamps a lot
const lotWho = c => ({ user: s.profile.name || s.user.email, at: nowStamp(), contractor: c.project.contractor || '' });

/**
 * RecordInspectionSnapshotDialog and GroupProgressDialog: a progress band (a road lot's state) with its status,
 * activity and remarks, and the contractor when one is given. `save` gets them as lotSave's `f`.
 */
function progressDialog({ title, note, pct = 0, road = false, status = 'Not Started', activity = '', contractor = null, remarksLabel = 'Remarks', saveLabel = 'Save' }, save) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>${esc(title)}</h2>
    <p class="muted small">${esc(note)}</p>
    <label class="field">${road ? 'Road' : 'Physical progress'}<select name="band">${(road ? L.ROAD_STATES : L.LOT_BANDS).map((o, i) =>
      `<option value="${i}"${i === (road ? L.roadState(pct) : L.lotBand(pct)) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
    <label class="field">Construction status<input name="constructionStatus" value="${esc(status)}" autocomplete="off"></label>
    <label class="field">Current activity (e.g. rebar, concreting)<input name="currentActivity" value="${esc(activity)}" autocomplete="off"></label>
    ${contractor == null ? '' : `<label class="field">Contractor<input name="contractor" value="${esc(contractor)}" autocomplete="off"></label>`}
    <label class="field">${esc(remarksLabel)}<input name="remarks" autocomplete="off"></label>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">${esc(saveLabel)}</button></div></div>
  </form>`;
  const form = d.querySelector('form'), el = form.elements, err = d.querySelector('.error'), button = d.querySelector('.btn');
  const picked = () => L.pickedProgress(pct, Number(el.band.value), road);
  // The status follows the band picked; it can still be retyped.
  el.band.onchange = () => { el.constructionStatus.value = L.statusForProgress(picked()); };
  const done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  form.onsubmit = async e => {
    e.preventDefault();
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    button.disabled = true; err.textContent = '';
    try {
      const wrote = await save({ progress: picked(), constructionStatus: el.constructionStatus.value, currentActivity: el.currentActivity.value, remarks: el.remarks.value,
        ...(contractor == null ? {} : { contractor: el.contractor.value }) });
      done();
      if (wrote !== false) savedNote(); // false: every lot picked already had these values, so nothing was written
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      button.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * Saves lotSave results (`saves`: [[lot, saved]]): a lot's progress record is edited, or added when it has none.
 * shortcut: 100 lots a write (Firestore takes 500 changes in one), so a save that stops partway leaves the earlier lots
 * saved; saving again skips those and finishes the rest, as long as the saves are built from freshLots.
 */
async function saveLots(c, saves, saved) {
  const lotEdits = saves.filter(([lot]) => lot.progress);
  const adds = saves.filter(([lot]) => !lot.progress).map(([lot, x]) => [ids => L.newLotProgressRecord(ids, lot, x.changes), x.audits]);
  for (let i = 0; i < lotEdits.length; i += 100) {
    const batch = lotEdits.slice(i, i + 100);
    await saveEdits(c, batch.map(([lot, x]) => [lot.progress, x.changes, x.audits]), 'lot');
    batch.forEach(([lot]) => saved.add(lot.uuid));
  }
  for (let i = 0; i < adds.length; i += 100) await addRecords(c, adds.slice(i, i + 100));
}

/**
 * `lots` with the progress record each has now, for the ones that had none when the form opened (after a save that
 * stopped partway they would still read as having none, and saving again would add a second one) and the ones this
 * form already saved (`saved`, lot uuids, kept across its retries). Any other lot keeps its record as opened, so
 * saveEdits still refuses a form opened before another device changed it.
 */
function freshLots(c, lots, saved) {
  const now = new Map(L.sdpSites(c.page.records || []).flatMap(x => x.lots).map(l => [l.uuid, l]));
  return lots.map(l => (l.progress && !saved.has(l.uuid) ? l : now.get(l.uuid) || l));
}

/** Record inspection on a lot's card: the snapshot joins the lot's inspection history, and the lot's progress is set to match it. */
function inspectLot(c, lot) {
  const p = lot.progress || {}, saved = new Set();
  progressDialog({
    title: `Record inspection: ${L.lotLabel(lot)}`, note: 'This keeps a snapshot of the lot as inspected, for its inspection history, and sets the lot\'s progress to match.',
    pct: L.lotProgress(lot), road: L.lotUse(lot) === 'Road Lot', status: p.constructionStatus ?? 'Not Started', activity: p.currentActivity || '',
    contractor: p.contractor || c.project.contractor || '', remarksLabel: 'Inspection field remarks', saveLabel: 'Record inspection',
  }, async f => {
    const [now] = freshLots(c, [lot], saved), x = L.lotInspection(now, f, lotWho(c));
    if (x.progress) await saveLots(c, [[now, x.progress]], saved);
    await addRecords(c, [[x.build, x.audit]]);
  });
}

/** Update progress for the lots picked with group select: one progress, status, activity and remarks for all of them. */
function groupProgress(c, lots, done) {
  const saved = new Set();
  progressDialog({
    title: `Update ${plural(lots.length, 'lot')}`, saveLabel: `Save to ${plural(lots.length, 'lot')}`,
    note: 'Every lot picked gets this progress, status, activity and remarks. Each keeps its own dates, contractor, photos and billing.',
  }, async f => { const saves = L.lotsProgressSave(freshLots(c, lots, saved), f, lotWho(c)); await saveLots(c, saves, saved); done(); return saves.length > 0; });
}

/**
 * Mark M1 or M2 billed (or not billed) on the lots picked with group select, with one reference and remarks. Lots that
 * already have the mark are left alone, and so are lots the M1-then-M2 order rules out; the form counts both.
 */
function groupBilling(c, lots, done) {
  const saved = new Set(), who = lotWho(c);
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Billing for ${esc(plural(lots.length, 'lot'))}</h2>
    <label class="field">Milestone<select name="milestone"><option value="0">M1 · 80%</option><option value="1">M2 · 20%</option></select></label>
    <label class="field">Mark as<select name="mark"><option value="1">Billed</option><option value="0">Not billed</option></select></label>
    <div data-bill>${refPick(c, 'reference')}<label class="field">Billing reference / voucher no. (optional)<input name="reference" autocomplete="off"></label>
      <label class="field">Billing remarks (optional)<input name="remarks" autocomplete="off"></label></div>
    <p class="muted small" data-count></p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), button = d.querySelector('.btn');
  const values = () => ({ milestone: Number(form.milestone.value), mark: form.mark.value === '1', reference: form.reference.value.trim(), remarks: form.remarks.value.trim() });
  const update = () => {
    const f = values(), { saves, skipped } = L.lotsBillingSave(lots, f, who), m = f.milestone ? 'M2' : 'M1';
    const already = lots.length - saves.length - skipped.length;
    d.querySelector('[data-bill]').style.display = f.mark ? '' : 'none';
    d.querySelector('[data-count]').textContent = [
      `${plural(saves.length, 'lot')} will be marked ${m} ${f.mark ? 'billed' : 'not billed'}.`,
      already ? `${plural(already, 'lot')} already ${already === 1 ? 'is' : 'are'}.` : '',
      skipped.length ? `${plural(skipped.length, 'lot')} left as ${skipped.length === 1 ? 'it is' : 'they are'}: ${f.milestone ? 'M2 can be marked once M1 is billed' : 'M1 can be unbilled once M2 is not billed'}.` : '',
    ].filter(Boolean).join(' ');
    button.textContent = saves.length ? `Save to ${plural(saves.length, 'lot')}` : 'Save';
    button.disabled = !saves.length;
  };
  form.milestone.onchange = form.mark.onchange = update;
  update();
  refPicked(form);
  const close = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    button.disabled = true; err.textContent = '';
    try {
      const { saves } = L.lotsBillingSave(freshLots(c, lots, saved), values(), lotWho(c));
      await saveLots(c, saves, saved);
      close(); done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      button.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/** Set use for the lots picked with group select, after a confirmation; a failure is an alert, as there is no form. */
async function groupUse(c, lots, select, done) {
  const use = select.value, edits = L.lotsUseSave(lots, use, lotWho(c));
  select.value = '';
  if (!edits.length) { tell('Nothing to change', `The lots picked are already ${use}.`); return; }
  if (!await ask(`Mark ${plural(edits.length, 'lot')} as ${use}?`, { action: `Mark ${plural(edits.length, 'lot')}` })) return;
  if (!navigator.onLine) { tell('You are offline', 'Connect to the internet, then try again.'); return; }
  try {
    for (let i = 0; i < edits.length; i += 200) await saveEdits(c, edits.slice(i, i + 200), 'lot');
    done(); savedNote();
  } catch (x) {
    tell('Not saved', L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.'));
    drawProject(c.page);
  }
}

/**
 * AddLotDialog for a lot drawn on the plan (`polygon`, in page fractions; `area` worked out from the plan's scale, 0
 * without one), or for a saved `lot` its use, block and lot (UpdateLotProgressDialog's) with Remove lot.
 */
function lotForm(c, site, lot, polygon = null, area = 0, onSaved = () => {}) {
  const use = lot ? L.lotUse(lot) : L.LOT_USES[0], label = lot ? L.lotLabel(lot) : '';
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>${lot ? `${esc(label)} name and use` : 'Save the lot drawn'}</h2>
    <label class="field">Lot use<select name="use">${L.LOT_USES.map(u => `<option${u === use ? ' selected' : ''}>${esc(u)}</option>`).join('')}</select></label>
    <label class="field" data-block>Block (e.g. 3)<input name="block" value="${esc(lot?.blockNumber || '')}" autocomplete="off"></label>
    <label class="field"><span data-lot-label></span><input name="lotNo" value="${esc(lot?.lotNumber || '')}" autocomplete="off"></label>
    ${lot ? '' : `<label class="field" data-unit>Housing unit (optional)<input name="unit" autocomplete="off"></label>
    <label class="field">Lot area (sq.m)<input name="area" inputmode="decimal" value="${area > 0 ? area : '50.0'}" autocomplete="off"></label>
    <label class="field">Description / remarks (optional)<input name="description" autocomplete="off"></label>`}
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions">${lot ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Remove lot</button>` : ''}
      <button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), el = form.elements, err = d.querySelector('.error'), save = d.querySelector('.btn');
  // A new road lot or easement has one number and no block of its own; a saved lot keeps the block it has.
  const fixed = () => (lot ? undefined : L.numberedBlock(el.use.value));
  const sync = () => {
    d.querySelector('[data-block]').hidden = Boolean(fixed());
    d.querySelector('[data-lot-label]').textContent = fixed() ? `${el.use.value} number (e.g. 3)` : 'Lot number (e.g. 25)';
    if (!lot) d.querySelector('[data-unit]').hidden = el.use.value !== 'Saleable';
  };
  el.use.onchange = sync;
  sync();
  const values = () => ({ use: el.use.value, block: fixed() || el.block.value, lotNo: el.lotNo.value, unit: el.unit?.value || '', area: el.area?.value, description: el.description?.value || '', polygon });
  const initial = JSON.stringify(values());
  const who = () => ({ user: s.profile.name || s.user.email, at: nowStamp() });
  const done = () => { d.close(); d.remove(); };
  // A lot not saved yet keeps its corners on the plan, so closing its form loses nothing.
  const close = async () => (!lot || JSON.stringify(values()) === initial || await ask('Discard your changes to this lot?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  bindDelete(d, `Remove ${label}? The lot is taken off the plan on this website and on every phone. Its progress and billing history stay in the audit log.`, async () => {
    const gone = L.lotRemoved(lot, who());
    await saveEdit(c, lot, gone.changes, 'lot', gone.audit);
    Object.assign(lotState(c.page), { sel: null, more: false });
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), problem = L.lotNameError(lot, f.block, f.lotNo, site.lots);
    if (problem) { err.textContent = problem; return; }
    const saved = lot ? L.lotNameSave(lot, f, who()) : L.newLot(site.plan, f, who());
    if (!saved) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      await (lot ? saveEdit(c, lot, saved.changes, 'lot', saved.audits) : addRecords(c, [[saved.build, saved.audit]]));
      done(); savedNote();
      onSaved();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * AddSdpPlanDialog: the plan PDF as the next revision of the site on screen, which becomes the one in use, or as the
 * first plan of another site under the contract (naming the first site when it has no name yet).
 * shortcut: the plan is added after the earlier plans are switched off or the first site is named, not in one write; if
 * the second step fails the site still shows its latest plan, and saving again finishes it.
 */
function planForm(c) {
  const { sites, site } = lotSite(c, lotState(c.page));
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Upload approved SDP plan</h2>
    ${site ? `<fieldset class="lot-billing"><legend>This plan is</legend>
      <label class="check"><input type="radio" name="kind" value="revised" checked>A revised plan for ${esc(site.site || 'Main site')}</label>
      <label class="check"><input type="radio" name="kind" value="site">Another site under this contract</label>
      <div data-site hidden>${site.site ? '' : '<label class="field">Name of the site already uploaded<input name="currentSiteName" autocomplete="off"></label>'}
        <label class="field">Name of the new site<input name="newSite" autocomplete="off"></label></div>
      <small class="muted" data-revised>A revised plan starts with no lots; the plan it replaces keeps its own.</small></fieldset>` : ''}
    <label class="field">Plan document name<input name="planName" autocomplete="off"></label>
    <label class="field">Plan (PDF)<input type="file" name="pdf" accept="application/pdf,.pdf"></label>
    <label class="field">Description / remarks (optional)<input name="description" autocomplete="off"></label>
    <p class="muted small">Its lots are then drawn here with Add lot, or found on the phone with Find lots.</p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save plan</button></div></div>
  </form>`;
  const form = d.querySelector('form'), el = form.elements, err = d.querySelector('.error'), save = d.querySelector('.btn');
  const fresh = () => el.kind?.value === 'site';
  form.onchange = () => { if (site) { d.querySelector('[data-site]').hidden = !fresh(); d.querySelector('[data-revised]').hidden = fresh(); } };
  const done = () => { d.close(); d.remove(); };
  const dirty = () => [el.planName, el.description, el.newSite, el.currentSiteName].some(i => i?.value) || el.pdf.files.length > 0;
  const close = async () => (!dirty() || await ask('Discard this plan?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = { planName: el.planName.value, description: el.description.value, newSite: fresh() ? el.newSite.value : null, currentSiteName: fresh() ? el.currentSiteName?.value || '' : '' };
    const problem = (fresh() && L.siteNameError(f.newSite, !site.site, f.currentSiteName, sites.map(x => x.site)))
      || (!f.planName.trim() && 'Enter the plan document name') || (!el.pdf.files[0] && 'Pick the plan PDF');
    if (problem) { err.textContent = problem; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      // The lots are drawn over the PDF's first page, so a photo of the plan will not do.
      if (new TextDecoder().decode(await el.pdf.files[0].slice(0, 4).arrayBuffer()) !== '%PDF') throw new Error('The plan must be a PDF file.');
      const up = L.planUpload(c.records.filter(r => r.type === 'sdp_plans'), site?.site || '', { ...f, pdfFileUrl: await uploadFile(c, await attachmentBlob(el.pdf.files[0])) },
        { user: s.profile.name || s.user.email, date: today() });
      if (up.edits.length) await saveEdits(c, up.edits, 'plan');
      await addRecords(c, [[up.build, up.audit]]);
      // Shows the new plan, as the phone does.
      Object.assign(lotState(c.page), { site: up.site, sel: null, more: false, view: null, draw: null, group: null, frame: null, renum: null });
      done(); savedNote();
      drawProject(c.page);
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot upload a plan for this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/** The plan scale dialog: the number printed after "SCALE 1:"; the areas nobody typed in are worked out from it. */
function scaleForm(c, site) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Plan scale</h2>
    <p class="muted small">Type the scale printed on the plan, e.g. SCALE 1:1000. Lot areas are worked out from it; areas someone typed in stay.</p>
    <label class="field">Scale 1 :<input name="scale" inputmode="numeric" maxlength="6" autocomplete="off" value="${Number(site.plan.scaleDenominator) || ''}"></label>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  const done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const scale = L.planScaleOf(form.elements.scale.value);
    if (!scale) { err.textContent = 'Enter the number after 1: on the plan, from 10 to 100000'; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      // The areas need the PDF page's size; when the PDF cannot be read only the scale is saved, as on the phone.
      const drawn = site.lots.length ? await planBase(site) : null;
      // shortcut: the plan and every lot whose area changes go in one write; split it if a plan passes a few thousand lots.
      await saveEdits(c, L.planScale(site.plan, site.lots, drawn && !drawn.problem ? drawn.page : null, scale, { user: s.profile.name || s.user.email, at: nowStamp() }), 'plan');
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/** MoveToSiteDialog: the plan on screen, uploaded as a revision, becomes the first plan of a site of its own. */
function ownSiteForm(c, sites, site) {
  const plan = site.plan, v = plan.version ?? 1;
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Make v${esc(v)} its own site</h2>
    <p class="muted small">${esc(`Use this when v${v} (${plan.planName || 'Subdivision plan'}) is another site under this contract, not a revision of ${site.site || 'Main site'}. Its lots, progress and inspections move with it. The other versions stay in ${site.site || 'the first site'}.`)}</p>
    ${site.site ? '' : '<label class="field">Name of the first site<input name="currentSiteName" autocomplete="off" value="Phase 1"></label>'}
    <label class="field">Name of the new site<input name="newSite" autocomplete="off" value="Phase ${sites.length + 1}"></label>
    <p class="muted small">v${esc(v)} becomes version 1 of this site.</p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Make site</button></div></div>
  </form>`;
  const form = d.querySelector('form'), el = form.elements, err = d.querySelector('.error'), save = d.querySelector('.btn');
  const done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const newSite = el.newSite.value, current = el.currentSiteName?.value || '';
    const problem = L.siteNameError(newSite, !site.site, current, sites.map(x => x.site));
    if (problem) { err.textContent = problem; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      await saveEdits(c, L.planOwnSite(c.records.filter(r => r.type === 'sdp_plans'), plan, newSite, current), 'plan');
      // Shows the new site, as the phone does.
      Object.assign(lotState(c.page), { site: newSite.trim(), sel: null, more: false, view: null, group: null, renum: null });
      done(); savedNote();
      drawProject(c.page);
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot change this plan.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/** Find lots (detectSdpLots): reads the plan PDF for closed lot outlines and the names printed on them, then asks which to add. */
async function findLots(c, site, el) {
  el.disabled = true;
  el.textContent = 'Finding…';
  try {
    const scan = await planScan(site.plan);
    await new Promise(next => setTimeout(next, 30)); // lets "Finding…" show before the page is searched
    const areas = L.findLots(scan.dark, scan.width, scan.height), lots = areas.filter(a => a.isLot);
    L.lotNames(lots.map(a => a.polygon), lots.map(a => a.block), scan.page).forEach(([block, lot], i) => Object.assign(lots[i], { blockName: block, lotName: lot }));
    foundLotsDialog(c, site, areas, [scan.page.width, scan.page.height]);
  } catch (x) {
    console.error('Find lots: the plan PDF could not be read', x);
    tell('The plan PDF could not be read', `This browser could not open it (${x.code || x.message || x}). Try another copy of the PDF.`);
  }
  el.disabled = false;
  el.innerHTML = `${icon('search', 'sm')}Find lots`;
}

/** The phone's "Lots found in the plan" review (or "No lots found"): what Find lots found, and what adding it replaces. */
function foundLotsDialog(c, site, areas, page) {
  const lots = areas.filter(a => a.isLot), large = areas.length - lots.length, withNames = lots.filter(a => a.lotName).length;
  const started = site.lots.filter(l => L.foundLot(l) && l.progress).length;
  const fix = 'Click a lot and set its block and lot in Name & use, or use Number lots to number a block at once (both under More lot tools).';
  const names = withNames === lots.length ? 'Each lot takes the block and lot printed on the plan. Check them, and use Renumber Block (under More lot tools) to fix a block.'
    : withNames ? `${plural(withNames, 'lot takes', 'lots take')} the block and lot printed on the plan; the other ${lots.length - withNames} come in without them. ${fix}`
      : `The plan's block and lot numbers could not be read, so the lots come in without them. ${fix}`;
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = lots.length ? `<form novalidate>
    <h2>Lots found in the plan</h2>
    <p>${esc(`Found ${plural(lots.length, 'lot')} in ${plural(new Set(lots.map(a => a.block)).size, 'block')}${large ? `, and ${plural(large, 'larger area')} (open spaces or facilities)` : ''}.`)}</p>
    <p class="muted small">${esc(`${names} Earlier found lots with no progress yet are replaced; renumbered lots stay${started ? `; the ${started} with progress stay` : ''}.`)}</p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button>${
      large ? '<button type="button" class="btn" data-add="all">Add lots and larger areas</button>' : ''}<button type="button" class="btn" data-add="lots">Add lots</button></div></div>
  </form>` : `<form novalidate>
    <h2>No lots found</h2>
    <p>Find lots works on a plan PDF exported from CAD, where each lot is a closed outline. A scanned plan or a photo has no clear outlines; add its lots by hand with Add lot.</p>
    <div class="actions"><button type="button" class="btn" data-cancel>OK</button></div>
  </form>`;
  const err = d.querySelector('.error'), done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  d.querySelectorAll('[data-add]').forEach(b => { b.onclick = async () => {
    const saved = L.foundLots(site.plan, site.lots, b.dataset.add === 'all' ? areas : lots, page, lotWho(c));
    if (!saved.builds.length) { err.textContent = 'Every lot found is already on the plan.'; return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then add them again.'; return; }
    d.querySelectorAll('button').forEach(x => { x.disabled = true; });
    err.textContent = '';
    try {
      // shortcut: 200 records a write, the earlier found lots first, so a save that stops partway leaves some of them; Find lots again finishes it.
      for (let i = 0; i < saved.stale.length; i += 200) await saveEdits(c, saved.stale.slice(i, i + 200), 'lot');
      for (let i = 0; i < saved.builds.length; i += 200) await addRecords(c, saved.builds.slice(i, i + 200).map((build, k) => [build, i + k ? [] : saved.audit]));
      Object.assign(lotState(c.page), { sel: null, more: false, view: null, group: null, renum: null });
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot change this plan.', 'Could not save. Try again.');
      d.querySelectorAll('button').forEach(x => { x.disabled = false; });
    }
    drawProject(c.page);
  }; });
  document.body.append(named(d));
  d.showModal();
}

// One click on the plan's tools with no form to show an error in, so a failure is an alert; the page is then drawn as saved.
async function planAct(c, el, run, note = true) {
  if (!navigator.onLine) { tell('You are offline', 'Connect to the internet, then try again.'); drawProject(c.page); return; }
  if (el) el.disabled = true;
  try {
    await run();
    if (note) savedNote(); // not after a delete: the plan or the lots going is the answer
    Object.assign(lotState(c.page), { sel: null, more: false, view: null, frame: null, renum: null });
  } catch (x) {
    tell('Not saved', L.errorText(x, 'This account cannot change this plan.', 'Could not save. Try again.'));
  }
  drawProject(c.page);
}

/**
 * Deletes a plan with its lots, roads, lot progress and inspections, as the phone's delete does: each is marked
 * deleted, and their files stay in the bucket.
 * shortcut: the records under the plan go first, in batches, then the plan with its audit entry, not one write; if it
 * stops partway the plan is still listed, and Delete plan again finishes it.
 */
async function deletePlan(c, plan) {
  const gone = L.planDeleted(plan, c.records), stamp = { uid: s.user.uid, now: Date.now(), assignedUids: c.project.assignedUids ?? [] };
  for (let i = 0; i < gone.children.length; i += 400) {
    const batch = writeBatch(db);
    for (const r of gone.children.slice(i, i + 400)) batch.update(doc(db, 'records', r.uuid), L.deletedRecord(r, stamp));
    await batch.commit();
  }
  await saveEdits(c, [[plan, null, gone.audit]], 'plan');
}

/** The plan's own tools on Progress → Lots: its scale, a quarter turn, its print area, the revision in use, a site of its own, and deleting it. */
function bindPlanTools(c) {
  const st = lotState(c.page), { sites, site } = lotSite(c, st);
  const bind = (id, event, run) => { const el = document.getElementById(id); if (el) el[event] = () => run(el); };
  const act = (el, run, note) => planAct(c, el, run, note);
  bind('plan-setup', 'onclick', el => { st.setup = !st.setup; el.setAttribute('aria-expanded', st.setup); document.getElementById('plan-tools').hidden = !st.setup; });
  bind('plan-scale', 'onclick', () => scaleForm(c, site));
  bind('plan-turn', 'onclick', el => act(el, () => saveEdit(c, site.plan, L.planTurned(site.plan), 'plan', null)));
  // The print area (setSdpPlanFrame): two clicks on the whole page mark it (bindLots), or the whole page, or the box around the lots.
  bind('plan-frame', 'onclick', () => { Object.assign(st, { frame: [], sel: null, more: false, view: null, group: null, renum: null }); drawProject(c.page); });
  bind('frame-close', 'onclick', () => { Object.assign(st, { frame: null, view: null }); drawProject(c.page); });
  bind('frame-page', 'onclick', el => act(el, () => saveEdit(c, site.plan, { frame: L.planFrame([0, 0], [1, 1]) }, 'plan', null)));
  bind('frame-fit', 'onclick', el => act(el, () => saveEdit(c, site.plan, { frame: '' }, 'plan', null)));
  bind('plan-site', 'onclick', () => ownSiteForm(c, sites, site));
  bind('lots-find', 'onclick', el => findLots(c, site, el));
  bind('lots-unfind', 'onclick', async el => {
    const found = site.lots.filter(L.foundLot), n = found.filter(l => !l.progress).length, kept = found.length - n;
    if (await askDanger(`Remove ${plural(n, 'found lot')}? Lots Find lots added that have no progress yet are taken off the plan on every phone and the website. Lots you added yourself or renumbered stay${
      kept ? `, and so ${kept === 1 ? 'does' : 'do'} the ${plural(kept, 'found lot')} that already ${kept === 1 ? 'has' : 'have'} progress` : ''}. Find lots can add them again.`, `Remove ${plural(n, 'lot')}`)) {
      act(el, async () => { const edits = L.foundLotsRemoved(site.plan, site.lots, lotWho(c)); for (let i = 0; i < edits.length; i += 200) await saveEdits(c, edits.slice(i, i + 200), 'lot'); }, false);
    }
  });
  bind('plan-rev', 'onchange', el => { const plan = site.plans.find(p => p.uuid === el.value); act(el, () => saveEdits(c, L.planInUse(site.plans, plan), 'plan')); });
  bind('plan-delete', 'onclick', async el => {
    const of = sites.length > 1 ? ` of ${site.site || 'Main site'}` : '';
    if (await askDanger(`Delete SDP v${site.plan.version ?? 1}${of}? This removes the plan and its ${plural(site.lots.length, 'lot')}, with their progress, billing and inspection records, from every phone and the website. This cannot be undone.`, `Delete SDP v${site.plan.version ?? 1}`)) {
      act(el, () => deletePlan(c, site.plan), false);
    }
  });
}

const planDrawings = new Map();
/** The plan page (without lots), drawn once per plan; `whole` is the whole page, so a lot can be drawn anywhere on it. */
function planBase(site, whole = false) {
  // Without a saved frame the page is cut around the lots, so a lot added outside it has the plan drawn again.
  const kind = `${site.plan.uuid}|${whole}|`;
  const key = kind + [site.plan.pdfFileUrl, whole ? '' : site.plan.frame || L.frameAround(site.lots.map(L.lotPolygon)), site.plan.rotation].join('|');
  if (!planDrawings.has(key)) {
    for (const k of [...planDrawings.keys()]) if (k.startsWith(kind)) planDrawings.delete(k);
    planDrawings.set(key, planDrawing(site, false, whole).then(d => { if (d.problem) planDrawings.delete(key); return d; }));
  }
  return planDrawings.get(key);
}

async function bindLots(c) {
  const st = lotState(c.page);
  const site = lotSite(c, st).site;
  const viewer = document.getElementById('lot-plan');
  const count = document.getElementById('lot-count');
  const card = document.getElementById('lot-card');
  const more = document.getElementById('lot-results');
  let d = null, svg = null, stage = null, traceNote = ''; // traceNote: what the last traced click found, in place of the hint
  // The card lies over the foot of the plan on a wide screen and under its zoom bar on a phone (style.css).
  const overlaid = () => card.getBoundingClientRect().top < viewer.getBoundingClientRect().bottom;

  // Renumber block: the lots picked and the numbers they would get, from where they sit on the plan as it is turned.
  const numbered = () => {
    const r = st.renum, lots = d ? site.lots.filter(l => r.ids.includes(l.uuid) && d.centres.has(l.uuid)) : [];
    return [lots, L.blockNumbers(lots.map(l => d.centres.get(l.uuid)), r.first === '' ? 1 : Number(r.first), r.consecutive, r.otherEnd, r.otherRow)];
  };
  // A lot's whole block (a lot without a name: the lot alone, the rest of its block is clicked).
  const startRenum = lot => {
    Object.assign(st, { renum: { block: lot.blockNumber || '', ids: L.unassigned(lot) ? [lot.uuid] : site.lots.filter(l => l.blockNumber === lot.blockNumber).map(l => l.uuid),
      to: lot.blockNumber || '', first: '1', consecutive: false, otherEnd: false, otherRow: false }, sel: null, more: false, group: null });
    paint();
  };
  // The lot being added: its corners so far (dots), joined in the order clicked. Marking the print area: the dashed box
  // that prints now, and the first corner clicked.
  const draft = () => {
    if (st.frame) {
      const f = L.parseFrame(site.plan.frame) || L.frameAround(site.lots.map(L.lotPolygon)) || [0, 0, 1, 1];
      const at = (x, y) => d.place(x, y).map(n => n.toFixed(1));
      return `<polygon class="frame" points="${[at(f[0], f[1]), at(f[2], f[1]), at(f[2], f[3]), at(f[0], f[3])].join(' ')}"/>${st.frame.map(p => `<path class="draft" d="M${at(...p).join(' ')}h0.01"/>`).join('')}`;
    }
    const pts = (st.draw || []).map(([x, y]) => d.place(x, y).map(n => n.toFixed(1)));
    return pts.length ? `<${pts.length > 2 ? 'polygon' : 'polyline'} class="draft" points="${pts.join(' ')}"/>${pts.map(([x, y]) => `<path class="draft" d="M${x} ${y}h0.01"/>`).join('')}` : '';
  };
  // Each lot is an option of one keyboard stop (the plan): the lot that last had focus, else the one picked, else the first.
  const usable = id => id && d.shapes.has(id) && id !== st.draw?.lot;
  let restoring = false; // focus being put back after a redraw: the plan stays where the user left it
  const restore = el => { restoring = true; el?.focus({ preventScroll: true }); restoring = false; };
  const rovingLot = () => [st.focus, st.sel].find(usable) || site.lots.find(l => usable(l.uuid) && L.lotMatches(l, st))?.uuid || site.lots.find(l => usable(l.uuid))?.uuid;
  // The lots as shapes over the plan: colour by band, the rest dimmed by the filters; a block being renumbered shows
  // the number each lot would get. The lots picked keep their band's colour and are ringed white over a dark halo,
  // drawn after every lot (all halos, then all rings) so neither a neighbour nor its halo covers a ring. The lot with
  // keyboard focus is ringed in blue over everything (focusRing).
  const shapes = () => {
    if (!svg) return;
    const had = svg.contains(document.activeElement) ? document.activeElement.dataset.lot : null; // redrawn, it keeps the focus
    const [lots, numbers] = st.renum ? numbered() : [[], []], no = new Map(lots.map((l, i) => [l.uuid, numbers[i]]));
    const rings = [], roving = rovingLot();
    svg.innerHTML = site.lots.map(l => {
      const pts = d.shapes.get(l.uuid);
      if (!pts || l.uuid === st.draw?.lot) return ''; // a lot whose outline is being edited shows as the draft only
      const billing = L.lotBillingLabel(l.progress), billed = billing !== 'NOT BILLED', match = L.lotMatches(l, st);
      const name = `${L.lotLabel(l)}, ${L.lotProgress(l)}%${billed ? `, ${L.billingText(billing)}` : ''}${match ? '' : ', outside the filters'}`;
      const lotNo = L.unassigned(l) ? '' : l.lotNumber.trim();
      const picked = st.renum ? st.renum.ids.includes(l.uuid) : st.group ? st.group.includes(l.uuid) : l.uuid === st.sel;
      const [x, y] = d.centres.get(l.uuid);
      if (picked) rings.push(pts);
      return `<polygon data-lot="${esc(l.uuid)}" role="option" aria-selected="${picked}" aria-label="${esc(name)}" tabindex="${l.uuid === roving ? 0 : -1}" class="${L.lotColour(l)}${match ? (billed ? ' billed' : '') : ' dim'}${picked ? ' sel' : ''}" points="${pts}"><title>${esc(`${L.lotLabel(l)} · ${L.lotProgress(l)}%`)}</title></polygon>${
        no.has(l.uuid) ? `<text class="renum-no" aria-hidden="true" x="${x.toFixed(1)}" y="${y.toFixed(1)}" style="--f: ${(d.spans.get(l.uuid) * 0.45).toFixed(1)}px">${no.get(l.uuid)}</text>`
        : lotNo ? `<text class="lot-no${match ? '' : ' dim'}" aria-hidden="true" x="${x.toFixed(1)}" y="${y.toFixed(1)}" data-c="${lotNo.length}" data-s="${d.spans.get(l.uuid).toFixed(1)}">${esc(lotNo)}</text>` : ''}`;
    }).join('') + rings.map(pts => `<polygon class="ring halo" aria-hidden="true" points="${pts}"/>`).join('')
      + rings.map(pts => `<polygon class="ring" aria-hidden="true" points="${pts}"/>`).join('') + draft();
    fitLabels();
    if (had) restore(svg.querySelector(`[data-lot="${CSS.escape(had)}"]`));
  };
  const paint = () => {
    const n = site.lots.filter(l => L.lotMatches(l, st)).length;
    const all = site.lots.length, sale = site.lots.filter(l => L.lotUse(l) === 'Saleable').length;
    count.textContent = n === all ? `${plural(all, 'lot')} drawn on this plan, ${sale} saleable` : `${n} of the ${plural(all, 'lot')} drawn on this plan match`;
    shapes();
    const frameHint = document.getElementById('frame-hint');
    if (frameHint) frameHint.textContent = st.frame.length ? 'Now click the opposite corner.' : 'The dashed box is what prints. Click one corner of the plan area, then the opposite corner.';
    const hint = document.getElementById('draw-hint');
    if (hint) {
      hint.textContent = traceNote || (st.trace && !st.draw.lot ? 'Click inside a lot on the plan: its outline is traced from the plan\'s lines, and its form opens. Dragging moves the plan and ' + (MAC ? '⌘' : 'Ctrl') + ' with the wheel zooms it.' : '') || `${st.draw.lot ? 'Drag a corner of the lot to move it; a click adds a corner after the last' : 'Click each corner of the lot on the plan, in order; drag a corner to move it'} (${
        plural(st.draw.length, 'corner')} so far). Dragging elsewhere moves the plan and ${MAC ? '⌘' : 'Ctrl'} with the wheel zooms it.`;
      document.getElementById('draw-save').disabled = st.draw.length < 3;
      document.getElementById('draw-undo').disabled = !st.draw.length;
    }
    const renum = st.renum, group = !renum && st.group && site.lots.filter(l => st.group.includes(l.uuid));
    const sel = group || renum ? null : site.lots.find(l => l.uuid === st.sel);
    if (card) {
      card.hidden = !sel && !group && !renum;
      card.innerHTML = renum ? renumCard(renum, site.lots.filter(l => renum.ids.includes(l.uuid)).length, L.renumberNotes(site.lots))
        : group ? groupCard(group.length) : sel ? lotCard(sel, L.canEdit(c.project, s.user.uid, s.claims), st.tools) : '';
      if (renum) {
        document.getElementById('renum-close').onclick = () => { st.renum = null; paint(); };
        const to = document.getElementById('renum-to'), first = document.getElementById('renum-first'), save = document.getElementById('renum-save');
        if (to) {
          const note = () => {
            const block = renum.to.trim(), others = site.lots.filter(l => (l.blockNumber || '') === block && !renum.ids.includes(l.uuid)).length;
            document.getElementById('renum-others').textContent = block && others ? `Block ${block} already has ${others} other ${others === 1 ? 'lot' : 'lots'}. They keep their numbers until you renumber them.` : '';
            save.disabled = !block || renum.first === '' || !d;
          };
          // Typing leaves the card as it is (the field keeps its place); only the numbers on the plan and the note follow.
          to.oninput = () => { renum.to = to.value; note(); };
          first.oninput = () => { renum.first = first.value = first.value.replace(/\D/g, ''); note(); shapes(); };
          card.querySelectorAll('[data-renum]').forEach(b => { b.onclick = () => {
            const k = b.dataset.renum;
            if (k === 'odd' || k === 'consecutive') renum.consecutive = k === 'consecutive'; else renum[k] = !renum[k];
            paint();
          }; });
          save.onclick = async () => {
            const [lots, numbers] = numbered(), err = document.getElementById('renum-err');
            if (!lots.length) return;
            if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
            save.disabled = true; err.textContent = '';
            try {
              // shortcut: the block's lots and the audit entry go in one write; split it if a block passes a few hundred lots.
              await saveEdits(c, L.lotsRenumbered(lots, numbers, renum.to.trim(), renum.block, lotWho(c)), 'lot');
              renum.ids = []; // stays open, so the next click picks the next block
              savedNote();
              drawProject(c.page);
            } catch (x) {
              err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
              save.disabled = false;
            }
          };
          note();
        }
      }
      if (group) {
        const saved = () => { st.group = null; drawProject(c.page); };
        document.getElementById('group-cancel').onclick = () => { st.group = null; paint(); };
        document.getElementById('group-update').onclick = () => groupProgress(c, group, saved);
        document.getElementById('group-billing').onclick = () => groupBilling(c, group, saved);
        document.getElementById('group-use').onchange = e => groupUse(c, group, e.target, saved);
      }
      if (sel) {
        const inspect = document.getElementById('lot-inspect');
        if (inspect) inspect.onclick = () => inspectLot(c, sel);
        const many = document.getElementById('lot-group');
        if (many) many.onclick = () => { Object.assign(st, { group: [sel.uuid], sel: null, more: false }); paint(); };
        const outline = document.getElementById('lot-outline');
        if (outline) outline.onclick = () => { Object.assign(st, { draw: Object.assign(L.lotPolygon(sel), { lot: sel.uuid }), sel: null, more: false, view: null, group: null, renum: null }); drawProject(c.page); };
        const renumber = document.getElementById('lot-renum');
        if (renumber) renumber.onclick = () => startRenum(sel);
        const edit = document.getElementById('lot-edit');
        if (edit) edit.onclick = () => editLot(c, sel);
        const name = document.getElementById('lot-name');
        if (name) name.onclick = () => lotForm(c, site, sel);
        document.getElementById('lot-card-close').onclick = () => { st.sel = null; st.more = false; paint(); };
        const tools = document.getElementById('lot-tools');
        if (tools) tools.ontoggle = () => { if (tools.open !== (st.tools ?? L.unassigned(sel))) st.tools = tools.open; };
        document.getElementById('lot-more').onclick = () => { st.more = !st.more; paint(); if (st.more) document.getElementById('lot-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
      }
    }
    more.innerHTML = sel && st.more ? lotDetail(sel, L.lotInspections(c.records, sel)) : '';
    loadFiles(more);
    const close = document.getElementById('lot-close');
    if (close) close.onclick = () => { st.more = false; paint(); };
  };
  const pick = id => { st.sel = id; st.more = false; paint(); if (id && !overlaid()) card.scrollIntoView({ block: 'nearest' }); };
  // A lot clicked or picked with the keyboard (none: a click off the lots).
  const choose = id => {
    if (st.renum) {
      // Renumbering: a click adds the lot to the block or takes it out (one always stays); after a save it picks the next block.
      const ids = st.renum.ids;
      if (id && !ids.length) startRenum(site.lots.find(l => l.uuid === id));
      else if (id) { st.renum.ids = !ids.includes(id) ? [...ids, id] : ids.length > 1 ? ids.filter(x => x !== id) : ids; paint(); }
      return;
    }
    if (st.group) {
      // Group select: a click adds the lot to the lots picked, or takes it out.
      if (id) { st.group = st.group.includes(id) ? st.group.filter(x => x !== id) : [...st.group, id]; paint(); }
      return;
    }
    pick(id && id !== st.sel ? id : null);
  };

  document.getElementById('lot-q').oninput = e => {
    st.query = e.target.value;
    // As on the phone: when the search finds one lot, it is selected and centred at 200%.
    const found = st.query.trim() ? site.lots.filter(l => L.lotMatches(l, st)) : [];
    if (found.length === 1 && d?.centres.has(found[0].uuid)) { st.sel = st.focus = found[0].uuid; centreOn(d.centres.get(found[0].uuid), 2); }
    // On a phone the found lot's card opens above the search: the box being typed in keeps its place on the screen.
    const y = e.target.getBoundingClientRect().top;
    paint();
    scrollBy(0, e.target.getBoundingClientRect().top - y);
  };
  main.querySelectorAll('[data-lot-filter]').forEach(sel => { sel.onchange = () => { st[sel.dataset.lotFilter] = sel.value; document.getElementById('lot-filter-n').textContent = filterLabel(st); paint(); }; });
  const filterToggle = document.getElementById('lot-filter-toggle');
  filterToggle.onclick = () => { st.filters = !st.filters; filterToggle.setAttribute('aria-expanded', st.filters); document.getElementById('lot-filter-set').hidden = !st.filters; };
  main.querySelectorAll('[data-lot-site]').forEach(b => { b.onclick = () => { Object.assign(st, { site: b.dataset.lotSite, sel: null, more: false, view: null, draw: null, group: null, frame: null, renum: null }); drawProject(c.page); }; });
  const add = document.getElementById('lot-add');
  if (add) add.onclick = () => { Object.assign(st, { draw: [], sel: null, more: false, view: null, group: null, renum: null }); drawProject(c.page); };
  if (st.draw) {
    document.getElementById('draw-undo').onclick = () => { st.draw.pop(); paint(); };
    const trace = document.getElementById('draw-trace');
    if (trace) trace.onclick = () => { st.trace = !st.trace; traceNote = ''; trace.setAttribute('aria-pressed', st.trace); paint(); };
    document.getElementById('draw-done').onclick = () => { Object.assign(st, { draw: null, view: null }); drawProject(c.page); };
    document.getElementById('draw-save').onclick = e => {
      const scale = Number(site.plan.scaleDenominator) || 0, page = d && !d.problem ? d.page : null;
      // The next lot is drawn straight after this one is saved.
      if (!st.draw.lot) { lotForm(c, site, null, st.draw, page ? L.lotAreaSqM(st.draw, ...page, scale) : 0, () => { st.draw = []; drawProject(c.page); }); return; }
      // An outline being edited is saved onto its lot, with no form: only its corners (and an area nobody typed) change.
      const lot = site.lots.find(l => l.uuid === st.draw.lot), saved = lot && L.lotOutline(lot, [...st.draw], page, scale, lotWho(c));
      if (!lot) { st.draw = null; drawProject(c.page); return; }
      if (!navigator.onLine) { tell('You are offline', 'Connect to the internet, then save again.'); return; }
      e.target.disabled = true;
      saveEdit(c, lot, saved.changes, 'lot', saved.audit).then(() => { Object.assign(st, { draw: null, view: null, sel: lot.uuid }); drawProject(c.page); savedNote(); },
        x => { tell('Not saved', L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.')); e.target.disabled = false; });
    };
  }
  paint();
  if (!viewer) return;
  const zoomBar = document.getElementById('zoom-bar');

  // The view: the plan fitted to the viewer is 100%; x, y move it, s zooms it (0.2 to 5, as on the phone).
  let fit = 1, W = 0, H = 0;
  const view = () => st.view;
  const apply = () => {
    const v = view();
    Object.assign(v, { W, H, fit }); // the viewer it was taken in, so a redraw at another size can carry it over
    stage.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.s})`;
    document.getElementById('zoom-pct').textContent = `${Math.round(v.s * 100)}%`;
    zoomBar.querySelectorAll('[data-zoom]').forEach(b => b.setAttribute('aria-pressed', Math.abs(Number(b.dataset.zoom) - v.s) < 0.08));
    fitLabels();
  };
  // Lot numbers stay 12px on screen at any zoom (--k: screen pixels to a plan pixel), shown only where one fits its lot.
  const fitLabels = () => {
    if (!svg || !st.view) return;
    const k = fit * st.view.s;
    svg.style.setProperty('--k', k);
    svg.querySelectorAll('text.lot-no').forEach(t => t.classList.toggle('hide', Number(t.dataset.c) * 8 + 4 > Number(t.dataset.s) * k));
  };
  const reset = () => { st.view = { s: 1, x: (W - d.width * fit) / 2, y: (H - d.height * fit) / 2 }; apply(); };
  const zoomAt = (s, px = W / 2, py = H / 2) => {
    const v = view(), ns = Math.min(5, Math.max(0.2, s));
    st.view = { s: ns, x: px - (px - v.x) * ns / v.s, y: py - (py - v.y) * ns / v.s };
    apply();
  };
  const centreOn = ([cx, cy], s) => { st.view = { s, x: W / 2 - cx * fit * s, y: H / 2 - cy * fit * s }; apply(); };
  // A view taken in a viewer of another size (the window or the phone turned, or the page opened again) keeps its zoom
  // and the plan point at its centre, not its offsets, which would leave the plan off-centre; none, or one taken while
  // the viewer had no size, fits the plan.
  const carry = k => (!(k?.fit > 0) || !(fit > 0) ? reset()
    : k.W !== W || k.H !== H ? centreOn([(k.W / 2 - k.x) / (k.fit * k.s), (k.H / 2 - k.y) / (k.fit * k.s)], k.s) : apply());

  d = await planBase(site, Boolean(st.draw || st.frame));
  if (!viewer.isConnected) return;
  // Each lot's points in plan-image pixels, its centre for the search, and its narrower side for a number drawn on it.
  d.shapes = new Map(); d.centres = new Map(); d.spans = new Map();
  for (const l of site.lots) {
    const pts = L.lotPolygon(l).map(([x, y]) => d.place(x, y));
    if (pts.length < 3) continue;
    d.spans.set(l.uuid, Math.min(...[0, 1].map(i => Math.max(...pts.map(q => q[i])) - Math.min(...pts.map(q => q[i])))));
    d.shapes.set(l.uuid, pts.map(q => q.map(n => n.toFixed(1)).join(',')).join(' '));
    d.centres.set(l.uuid, [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length]);
  }
  viewer.style.setProperty('--plan-ar', d.width / d.height); // on a phone the frame takes the plan's shape (style.css)
  W = viewer.clientWidth; H = viewer.clientHeight;
  fit = Math.min(W / d.width, H / d.height);
  stage = document.getElementById('lot-stage');
  stage.style.width = `${d.width * fit}px`;
  stage.style.height = `${d.height * fit}px`;
  stage.innerHTML = `<img src="${d.image}" alt="Subdivision plan" draggable="false">
    <svg viewBox="0 0 ${d.width} ${d.height}" preserveAspectRatio="none" role="listbox" aria-label="Lots on the plan" aria-describedby="lot-keys"></svg>`;
  svg = stage.querySelector('svg');
  // The keyboard: the arrow keys move to the nearest lot that way, brought into view; Enter or Space picks it as a
  // click would; Escape clears the lot picked.
  svg.onkeydown = e => {
    const at = e.target.dataset?.lot, dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (dir && at) {
      e.preventDefault();
      const ids = site.lots.filter(l => usable(l.uuid) && L.lotMatches(l, st)).map(l => l.uuid);
      const to = L.nextLot(new Map([at, ...ids].map(id => [id, d.centres.get(id)])), at, dir);
      (to && svg.querySelector(`[data-lot="${CSS.escape(to)}"]`))?.focus({ preventScroll: true });
    } else if ((e.key === 'Enter' || e.key === ' ') && at && !st.draw && !st.frame) {
      e.preventDefault();
      st.focus = at;
      choose(at);
    } else if (e.key === 'Escape' && st.sel) {
      e.preventDefault();
      pick(null);
    }
  };
  // Whichever lot gets focus (arrow key, Tab, click, a redraw) becomes the plan's one Tab stop. Focused from the
  // keyboard it is ringed blue above every other lot and ring and, unless focus is only being put back after a
  // redraw, brought into view; a mouse press never moves the plan under the pointer.
  const focusRing = () => svg.querySelector('polygon.ring.focus')?.remove();
  svg.addEventListener('focusin', e => {
    const id = e.target.dataset?.lot;
    if (!id) return;
    st.focus = id;
    svg.querySelectorAll('[data-lot][tabindex="0"]').forEach(x => { if (x !== e.target) x.tabIndex = -1; });
    e.target.tabIndex = 0;
    focusRing();
    if (!e.target.matches(':focus-visible')) return;
    svg.insertAdjacentHTML('beforeend', `<polygon class="ring focus" aria-hidden="true" points="${d.shapes.get(id)}"/>`);
    if (restoring) return;
    const v = view(), [cx, cy] = d.centres.get(id), x = cx * fit * v.s + v.x, y = cy * fit * v.s + v.y;
    if (x < 0 || y < 0 || x > W || y > H) centreOn([cx, cy], v.s);
  });
  svg.addEventListener('focusout', focusRing);
  if (d.problem) viewer.insertAdjacentHTML('afterbegin', `<p class="error lot-note">The plan PDF could not be loaded in this browser (${esc(d.problem)}), so the lots are drawn without it.</p>`);
  carry(st.view);
  paint();
  // The plan had focus before this redraw (drawProject): it takes it back, read only once the plan is on screen, so a
  // second redraw while the picture loads still finds the flag.
  if (st.refocus && document.activeElement === document.body) restore(svg.querySelector('[data-lot][tabindex="0"]'));
  st.refocus = false;
  // The frame follows the window, and on a big screen the page zoom (style.css): fit the plan again when its size changes.
  const refit = new ResizeObserver(() => {
    if (!viewer.isConnected) { refit.disconnect(); return; }
    if (viewer.clientWidth === W && viewer.clientHeight === H) return;
    W = viewer.clientWidth; H = viewer.clientHeight;
    fit = Math.min(W / d.width, H / d.height);
    stage.style.width = `${d.width * fit}px`;
    stage.style.height = `${d.height * fit}px`;
    carry(st.view);
  });
  refit.observe(viewer);

  zoomBar.querySelectorAll('[data-zoom]').forEach(b => { b.onclick = () => (b.dataset.zoom === 'reset' ? reset() : zoomAt(Number(b.dataset.zoom))); });
  zoomBar.querySelectorAll('[data-zoom-step]').forEach(b => { b.onclick = () => zoomAt(view().s * Number(b.dataset.zoomStep)); });

  // Drag to move, two fingers to pinch, a click without a drag picks the lot under it (or clears the selection).
  // Inside the viewer's border, where the stage is placed; a corner of a new lot lands exactly under the pointer.
  // Pointer and box are in screen pixels, the stage in CSS pixels: divide by the page zoom (big screens, .zoomable).
  const local = e => {
    const r = viewer.getBoundingClientRect(), z = viewer.currentCSSZoom || 1;
    return [(e.clientX - r.left) / z - viewer.clientLeft, (e.clientY - r.top) / z - viewer.clientTop];
  };
  // The point of the page under a place inside the viewer; a place off the page counts as its edge.
  const pageAt = ([px, py]) => { const v = view(), k = v.s * fit; return d.at((px - v.x) / k, (py - v.y) / k).map(n => Math.round(Math.min(1, Math.max(0, n)) * 1e6) / 1e6); };
  // traceSdpLot: the closed outline around a click becomes the lot being added, and its form opens (Save lot).
  const traceAt = async e => {
    const on = document.elementsFromPoint(e.clientX, e.clientY).find(el => el.dataset?.lot), pt = pageAt(local(e));
    const say = text => { traceNote = text; paint(); };
    if (on) { say(`${L.lotLabel(site.lots.find(l => l.uuid === on.dataset.lot))} is already a lot. Click a lot that is not shaded.`); return; }
    say('Reading the plan…');
    let outline = null;
    try {
      const scan = await planScan(site.plan);
      outline = L.traceLot(scan.dark, scan.width, scan.height, ...pt);
    } catch (x) { console.error('Trace a lot: the plan PDF could not be read', x); }
    if (!st.draw || !viewer.isConnected) return;
    if (!outline) { say('No closed lot outline there. Zoom in and click inside the lot, or turn Trace with a click off and click its corners.'); return; }
    st.draw = outline;
    say('');
    document.getElementById('draw-save').click();
  };
  const down = new Map();
  let moved = false, grab = -1; // grab: the corner of the outline being drawn that this press took hold of
  stage.onpointerdown = e => {
    const at = local(e);
    down.set(e.pointerId, at);
    if (down.size === 1) {
      moved = false;
      const v = view(), k = v.s * fit;
      grab = (st.draw || []).findIndex(p => { const [x, y] = d.place(...p); return Math.hypot(x * k + v.x - at[0], y * k + v.y - at[1]) < 10; });
    }
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove = e => {
    const was = down.get(e.pointerId);
    if (!was) return;
    const now = local(e);
    if (down.size === 1) {
      if (!moved && Math.hypot(now[0] - was[0], now[1] - was[1]) < 4) return;
      moved = true;
      if (grab >= 0) { st.draw[grab] = pageAt(now); shapes(); return; } // the corner follows the pointer
      const v = view();
      st.view = { ...v, x: v.x + now[0] - was[0], y: v.y + now[1] - was[1] };
      apply();
    } else if (down.size === 2) {
      moved = true;
      const other = [...down].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(was[0] - other[0], was[1] - other[1]), after = Math.hypot(now[0] - other[0], now[1] - other[1]);
      if (before > 0) zoomAt(view().s * after / before, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    }
    down.set(e.pointerId, now);
  };
  stage.onpointerup = stage.onpointercancel = e => {
    const tap = e.type === 'pointerup' && down.size === 1 && !moved, held = grab >= 0;
    down.delete(e.pointerId);
    grab = -1;
    if (!tap || held) return; // a click on a corner already there adds none
    if (st.frame) {
      // The print area: two opposite corners as points of the page.
      const pt = pageAt(local(e)), text = st.frame.length ? L.planFrame(st.frame[0], pt) : '';
      if (!st.frame.length) { st.frame = [pt]; paint(); }
      else if (L.parseFrame(text)) planAct(c, null, () => saveEdit(c, site.plan, { frame: text }, 'plan', null));
      return;
    }
    if (st.draw && st.trace && !st.draw.lot) { traceAt(e); return; }
    if (st.draw) {
      // A corner of the lot being added, as a point of the page; the second click of a double click is not another corner.
      const [px, py] = local(e), v = view(), k = v.s * fit, pt = d.at((px - v.x) / k, (py - v.y) / k).map(n => Math.round(n * 1e6) / 1e6);
      const here = d.place(...pt), last = st.draw.length ? d.place(...st.draw.at(-1)) : null;
      if (pt.every(n => n >= 0 && n <= 1) && !(last && Math.hypot(here[0] - last[0], here[1] - last[1]) * k < 4)) { st.draw.push(pt); paint(); }
      return;
    }
    choose(document.elementsFromPoint(e.clientX, e.clientY).find(el => el.dataset?.lot)?.dataset.lot);
  };
  stage.ondblclick = e => { if (st.draw || st.frame) return; const [px, py] = local(e); view().s > 1.2 ? reset() : zoomAt(2.5, px, py); };
  // The wheel scrolls the page; it zooms only with Ctrl or ⌘ held (a trackpad pinch sends Ctrl too, except in Safari), as on a map.
  const wheelHint = document.getElementById('wheel-hint');
  let hintOff = 0;
  // Over the card too while it lies over the plan, as when it was inside the viewer.
  card.onwheel = e => { if (overlaid()) viewer.onwheel(e); };
  viewer.onwheel = e => {
    if (!(e.ctrlKey || e.metaKey)) {
      wheelHint.classList.add('on'); clearTimeout(hintOff); hintOff = setTimeout(() => wheelHint.classList.remove('on'), 1200);
      return;
    }
    e.preventDefault(); wheelHint.classList.remove('on');
    const [px, py] = local(e); zoomAt(view().s * Math.exp(-e.deltaY * 0.0015), px, py);
  };
}

/* ---------- Weather (WeatherChartTab); writers edit a weekly report's 24-hour weather (AddWeeklyReportDialog) ---------- */

/** WeatherChartTab: each logged day as a 24-hour clock, by weekly report (7 days) or by month. */
function weatherView({ page, weekly, ...c }) {
  // Only logs saved with a weekly report reach the cloud, which matches the phone's submittedWeatherLogs.
  const logs = weekly.flatMap(r => (Array.isArray(r._weather) ? r._weather : []));
  if (!logs.length && !weekly.length) return `<div class="card empty">${icon('sunny')}<p>No Weather Logs Recorded Yet</p><small>Field staff can submit daily 24h weather logs when submitting weekly reports.</small></div>`;
  const st = (page.wx ||= { mode: weekly.length ? 'week' : 'month', report: '', month: '' });
  // label is HTML built from the date only.
  const clock = (log, day, label = '', mark = false) => `<figure class="wx-day">${label ? `<figcaption>${label}</figcaption>` : ''}${P.weatherClock(log, day)}${mark ? `<span class="wx-dec">Declared, ${esc(L.UNWORKABLE_REASONS[mark].toLowerCase())}</span>` : ''}</figure>`;
  let body;
  if (st.mode === 'week') {
    const report = weekly.find(r => r.uuid === st.report) || weekly[0];
    const own = Array.isArray(report?._weather) ? report._weather : [];
    const days = report ? L.weekDays(report.reportingWeek) : [];
    body = !report ? emptyLine('No weekly reports submitted yet.') : `
      <label class="field">Report<select data-wx="report">${weekly.map((r, i) => `<option value="${esc(r.uuid)}"${r === report ? ' selected' : ''}>Week ${weekly.length - i}: ${esc((r.reportingWeek || '').replace(/^Week \d+: /, ''))}</option>`).join('')}</select></label>
      <h2 class="wx-title">Weekly report weather mapping <span class="muted">7 days</span></h2>
      <p class="muted small">Reporting period: ${esc(report.reportingWeek)}</p>
      ${days.length ? `<div class="wx-grid">${days.map(d => {
        const t = new Date(`${d}T00:00:00Z`), fmt = o => t.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
        return clock(own.find(w => (w.date || '').trim() === d), Number(d.slice(8)), `${fmt({ weekday: 'short' })}<span>${fmt({ month: 'short', day: '2-digit' })}</span>`);
      }).join('')}</div>` : emptyLine('The site cannot read the dates of this report\'s week.')}`;
  } else {
    const months = L.weatherMonths(logs);
    const month = months.includes(st.month) ? st.month : months[0];
    body = !month ? emptyLine('No weather logs submitted with weekly reports yet.') : `
      <label class="field">Month<select data-wx="month">${months.map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${esc(P.monthName(m))}</option>`).join('')}</select></label>
      ${unworkableBlock({ page, ...c }, month, logs)}
      <div class="wx-grid month">${Array.from({ length: L.daysInMonth(month) }, (_, i) => {
        const d = `${month}-${String(i + 1).padStart(2, '0')}`;
        return clock(logs.find(w => (w.date || '').trim() === d), i + 1, '', st.dec.days.find(x => x.date === d)?.reason);
      }).join('')}</div>`;
  }
  const mode = (key, label, ic) => `<button data-wx="mode" value="${key}" aria-pressed="${st.mode === key}">${icon(ic, 'sm')}${label}</button>`;
  return `<section class="card section wx">
    <div class="chips views" role="group" aria-label="Weather view">${mode('week', 'Weekly report range', 'date_range')}${mode('month', 'Monthly view', 'calendar_month')}</div>
    ${body}
    <p class="wx-legend">${P.WEATHER.map(([, label, hex]) => `<span><i style="background:${hex}"></i>${esc(L.shownWord(label))}</span>`).join('')}</p>
    <p class="muted small">Inner ring 12 AM to 11 AM, outer ring 12 PM to 11 PM. A day with no log stays blank. Weather is logged in the weekly report's form (Weekly).</p>
  </section>`;
}

/**
 * UnworkableDaysCard: the days the contractor declared unworkable in the month (in a letter or only by telling the
 * engineer), for rain or for heat index, with the planned work of the approved bar chart on them; a day is unworkable
 * only when declared. Writers mark the declared days and save them (an unworkable_declarations record, one a month);
 * the figures follow the marks before they are saved.
 */
function unworkableBlock(c, month, logs) {
  const st = c.page.wx, rec = L.declarationOf(c.of('unworkable_declarations'), month);
  const editable = L.canEdit(c.project, s.user.uid, s.claims);
  // The marks being made stay until saved; otherwise they follow the saved declaration, live.
  if (!st.dec || st.dec.month !== month || !st.dec.dirty) st.dec = { month, days: L.declaredDays(rec), notice: rec?.notice || '', dirty: false };
  const dec = st.dec;
  const m = L.unworkableMonth({ project: c.project, docs: c.documents, declaration: L.declarationFields(dec), month });
  const name = P.monthName(month);
  const f2 = v => (v == null ? '-' : `${(Math.round(v * 100) / 100).toFixed(2)}%`);
  const sumRow = (label, r) => `<tr><th>${label}</th><td class="num">${r.days}</td><td class="num">${f2(r.pct)}</td><td class="num">${f2(r.time)}</td></tr>`;
  const days = Array.from({ length: L.daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const logOf = d => logs.find(w => (w.date || '').trim() === d);
  const on = new Set(m.declared.dates), why = d => dec.days.find(x => x.date === d)?.reason;
  const cells = f => days.map(f).join('');
  const weekday = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const planned = d => { const p = L.plannedWorkOn(c.project, c.documents, d); return p ? (Math.round(p.total * 100) / 100).toFixed(2).replace(/^0(?=\.)/, '') : ''; };
  const short = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const mark = d => (why(d) === 'HEAT' ? 'HI' : why(d) ? '✓' : '');
  return `<div class="ud card-in">
    <div class="section-head">${icon('event_busy')}<h2>Unworkable days, ${esc(name)}</h2></div>
    <p class="alert stale" id="ud-note">${esc(m.note)}</p>
    <div class="ud-pair">
      <div class="scroll"><table class="grid-table ud-sum">
        <thead><tr><th></th><th class="num">Days</th><th class="num">Of planned work</th><th class="num">Of contract time</th></tr></thead>
        <tbody>${sumRow('Declared by contractor', m.declared)}${sumRow('&nbsp;&nbsp;for rain', m.rain)}${sumRow('&nbsp;&nbsp;for heat index', m.heat)}
          <tr><th>Workable days</th><td class="num">${m.workable}</td><td></td><td></td></tr></tbody>
      </table></div>
      ${m.items.length ? `<div class="scroll"><table class="grid-table ud-sum">
        <thead><tr><th>Planned work on the declared days, by item</th><th class="num">Of the project</th></tr></thead>
        <tbody>${m.items.map(i => `<tr><th>${esc(i.name)}</th><td class="num">${f2(i.pct)}</td></tr>`).join('')}<tr class="tot"><th>Total</th><td class="num">${f2(m.declared.pct)}</td></tr></tbody>
      </table></div>` : ''}
    </div>
    <p class="muted small">A day is unworkable only when the contractor declares it.
      ${m.declared.days && m.declared.pct == null ? 'No approved bar chart covers this month, so planned work is not shown.' : 'Its planned work is what the approved bar chart in force that day spreads over it: each item\'s amount over its bar\'s days.'}
      ${m.duration ? `Contract time: ${m.duration} c.d.` : ''}</p>
    ${editable ? `<div class="ud-tools">
      <label class="field">How the contractor told you<input id="ud-notice" value="${esc(dec.notice)}" placeholder="e.g. Letter dated ${esc(short(`${month}-${String(L.daysInMonth(month)).padStart(2, '0')}`))}, or a text to the PE" autocomplete="off"></label>
      <button class="btn" id="ud-save"${dec.dirty ? '' : ' disabled'}>Save declaration</button>
      <span class="muted small" id="ud-failed" role="alert"></span>
    </div>` : dec.notice ? `<p class="small"><b>How the contractor told us:</b> ${esc(dec.notice)}</p>` : ''}
    ${editable ? '<p class="muted small">Mark each day the contractor declared unworkable, by letter or by telling you: click once for rain (✓), again for heat index (HI), again to clear. Then save.</p>' : ''}
    <div class="scroll"><table class="grid-table ud-days">
      <thead><tr><th></th>${cells(d => `<th>${Number(d.slice(8))}<br><span class="muted">${weekday(d)}</span></th>`)}</tr></thead>
      <tbody>
        <tr><th>Weather (8 AM–4 PM)</th>${cells(d => `<td>${logOf(d) ? P.dayCode(logOf(d)) : ''}</td>`)}</tr>
        <tr class="dec"><th>Declared by contractor</th>${cells(d => (editable
          ? `<td><button type="button" data-ud-day="${d}" aria-pressed="${on.has(d)}" aria-label="${esc(short(d))}: ${on.has(d) ? `declared for ${esc(L.UNWORKABLE_REASONS[why(d)].toLowerCase())}` : 'not declared'}">${mark(d)}</button></td>`
          : `<td>${mark(d)}</td>`))}</tr>
        ${L.plannedWorkOn(c.project, c.documents, days.at(-1)) ? `<tr class="pct"><th>Planned work %</th>${cells(d => `<td>${planned(d)}</td>`)}</tr>` : ''}
      </tbody>
    </table></div>
    <p class="ud-key muted small"><span><b>F</b> Fair · <b>C</b> Cloudy · <b>RS</b> Rain showers · <b>R</b> Rainy · <b>S</b> Stormy</span><span>✓ Declared for rain · <b>HI</b> declared for heat index</span></p>
  </div>`;
}

/** The Weather tab's declaration: mark a day (rain, heat index, none), say how it was told, save it (a new record the first time, else an edit). */
function bindUnworkable(c) {
  const st = c.page.wx, dec = st?.dec; // no wx until the Weather tab is drawn: every other screen comes through here too
  if (!dec || !document.getElementById('ud-note')) return;
  main.querySelectorAll('[data-ud-day]').forEach(b => { b.onclick = () => {
    const d = b.dataset.udDay;
    const was = dec.days.find(x => x.date === d)?.reason, next = { undefined: 'RAIN', RAIN: 'HEAT', HEAT: null }[was];
    dec.days = [...dec.days.filter(x => x.date !== d), ...(next ? [{ date: d, reason: next }] : [])].sort((a, b) => (a.date < b.date ? -1 : 1));
    dec.dirty = true;
    drawProject(c.page);
    main.querySelector(`[data-ud-day="${d}"]`)?.focus();
  }; });
  const notice = document.getElementById('ud-notice'), save = document.getElementById('ud-save'), failed = document.getElementById('ud-failed');
  if (!notice) return;
  notice.oninput = () => { dec.notice = notice.value; dec.dirty = true; save.disabled = false; };
  save.onclick = async () => {
    if (!navigator.onLine) { failed.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    const rec = L.declarationOf(c.of('unworkable_declarations'), dec.month);
    const f = { month: dec.month, days: dec.days, notice: dec.notice.trim() };
    save.disabled = true; failed.textContent = '';
    try {
      if (rec) await saveEdit(c, rec, L.declarationFields(f), 'declaration', L.declarationAudit(f, rec));
      else await addRecord(c, ids => L.newDeclarationRecord(ids, f), L.declarationAudit(f, null));
      dec.dirty = false;
      announce('Declaration saved');
      if (c.page === s.page) drawProject(c.page);
    } catch (x) {
      failed.textContent = L.errorText(x, 'This account cannot change this project\'s weather records.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
}

/* ---------- Audit log (AuditLogTab, AuditLogCard), read-only ---------- */

const auditState = page => (page.audit ||= { query: '', filter: 'All' });

/** The project's audit log, read the first time its tab opens and live after that (renderProject leaves it out). */
function listenAudits(page) {
  page.audits = undefined;
  s.unsubPage.push(onSnapshot(scoped('records', where('projectUuid', '==', page.id), where('type', '==', 'audit_logs')), snap => {
    page.audits = snap.docs.map(d => L.parseRecord({ ...d.data(), uuid: d.id })).filter(r => !r.isDeleted);
    if (page === s.page) drawProject(page);
  }, e => { console.warn('audit log:', e.code || e); page.audits = []; page.auditError = L.errorText(e, 'This account cannot read the audit log.', 'Could not load the audit log. Reload the page to try again.'); if (page === s.page) drawProject(page); }));
}

function auditView(c) {
  if (c.page.audits === null) listenAudits(c.page);
  if (c.page.auditError) return `<p class="error" role="alert">${esc(c.page.auditError)}</p>`;
  if (c.page.audits === undefined) return `<p class="empty">${loading('Loading audit log…')}</p>`;
  const st = auditState(c.page);
  return `<label class="field issue-q">Search<input type="search" id="audit-q" placeholder="Search audit logs (user, action, details, device)..." value="${esc(st.query)}" autocomplete="off"></label>
    <div class="chips" role="group" aria-label="Filter audit log">${L.AUDIT_FILTERS.map(f => `<button data-audit-filter="${f}" aria-pressed="${f === st.filter}">${f}</button>`).join('')}</div>
    <div id="audit-results">${auditResults(c, st)}</div>`;
}

function auditResults(c, st) {
  // ProjectDao.getAuditLogsForProject: newest first.
  const logs = c.of('audit_logs').sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)).filter(l => L.auditMatches(l, st.query, st.filter));
  if (!logs.length) return `<div class="card empty">${icon('history')}<p>No audit log records found</p></div>`;
  return `<ul class="issue-cards">${logs.map(auditCard).join('')}</ul>`;
}

function auditCard(log) {
  const [level, ic] = L.auditBadge(log.actionType);
  const t = new Date(Number(log.timestamp) || 0);
  const two = n => String(n).padStart(2, '0');
  const when = L.displayDate(`${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}:${two(t.getSeconds())}`);
  const value = (label, v, cls) => (v?.trim() ? `<p><b class="${cls}">${label}:</b> ${esc(v)}</p>` : '');
  return `<li class="card audit-card">
    <div class="ac-head"><span class="ac-badge n-${level}">${icon(ic, 'sm')}${esc(log.actionType || '-')}</span><time class="muted small">${when}</time></div>
    <p class="ac-who">${icon('person', 'sm')}<b>${esc(log.user || '-')}</b>${icon('phone_android', 'sm')}<span class="muted">${esc(log.device?.trim() || 'Android Device')}</span></p>
    ${log.details?.trim() ? `<p class="ac-details">${esc(log.details)}</p>` : ''}
    ${log.oldValue?.trim() || log.newValue?.trim() ? `<div class="ac-values">${value('Old Value', log.oldValue, 'n-neutral')}${value('New Value', log.newValue, 'n-ok')}</div>` : ''}
  </li>`;
}

/** "3 issues shown", or the empty line's own words. */
const resultCount = (results, card, one) => { const n = results.querySelectorAll(card).length; return n ? `${plural(n, one)} shown` : results.querySelector('p')?.textContent.trim() || ''; };

function bindAudit(c) {
  const st = auditState(c.page);
  const results = document.getElementById('audit-results');
  // Only the results redraw while typing, so the search box keeps its focus.
  const redraw = () => { results.innerHTML = auditResults(c, st); announce(resultCount(results, '.audit-card', 'audit log record'), 600); };
  document.getElementById('audit-q').oninput = e => { st.query = e.target.value; redraw(); };
  main.querySelectorAll('[data-audit-filter]').forEach(b => {
    b.onclick = () => {
      st.filter = b.dataset.auditFilter;
      main.querySelectorAll('[data-audit-filter]').forEach(x => x.setAttribute('aria-pressed', x === b));
      redraw();
    };
  });
}

/* ---------- Issues (IssuesTab, IssueCard); writers log and edit them (AddIssueDialog) ---------- */

const issueState = page => (page.issues ||= { query: '', filter: 'All' });

function issuesView(c) {
  const st = issueState(c.page);
  const add = L.canEdit(c.project, s.user.uid, s.claims) ? `<button class="btn issue-add" id="issue-add">${icon('add_circle', 'sm')}Log issue</button>` : '';
  return `<div class="issue-bar">${add}<label class="field issue-q">Search<input type="search" id="issue-q" placeholder="Search issues or actions taken..." value="${esc(st.query)}" autocomplete="off"></label>
    <div class="chips" role="group" aria-label="Filter issues">${L.ISSUE_FILTERS.map(f => `<button data-issue-filter="${f}" aria-pressed="${f === st.filter}">${f}</button>`).join('')}</div></div>
    <div id="issue-results">${issueResults(c, st)}</div>`;
}

function issueResults(c, st) {
  // ProjectDao lists issues newest logged first.
  const issues = c.of('project_issues').sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
    .filter(i => L.issueMatches(i, st.query, st.filter, c.now));
  if (!issues.length) return `<div class="card empty">${icon('warning')}<p>${st.query || st.filter !== 'All' ? 'No matching issues found' : 'No Issues Logged'}</p></div>`;
  const editable = L.canEdit(c.project, s.user.uid, s.claims);
  return `<ul class="issue-cards">${issues.map(i => issueCard(i, c.now, editable)).join('')}</ul>`;
}

function issueCard(i, now, editable = false) {
  const overdue = L.isOverdueIssue(i, now), critical = L.isCriticalIssue(i), status = L.issueStatus(i);
  const level = status === 'Resolved' ? 'ok' : 'watch';
  const block = (label, text, cls = '') => (text?.trim() ? `<h3 class="${cls}">${esc(label)}</h3><p>${esc(text)}</p>` : '');
  return `<li class="card issue-card${critical ? ' critical' : ''}">
    <div class="ic-head"><h2>${esc(i.description?.trim() || 'No description')}</h2>
      <div class="ic-badges">${critical ? '<span class="badge lv-behind">Critical</span>' : ''}<span class="badge lv-${level}">${esc(L.shownWord(status))}</span></div>
      <p class="ic-when muted">${icon('event', 'sm')}<span>Logged ${esc(L.displayDate(i.date))}${i.targetDate?.trim()
      ? `<span class="${overdue ? 'behind' : ''}"> · Target ${esc(L.displayDate(i.targetDate.trim()))}${overdue ? ' (overdue)' : ''}</span>` : ''}</span></p></div>
    ${block(`Action taken${i.actionBy?.trim() ? ` by ${i.actionBy.trim()}` : ''}`, i.actionTaken, 'link')}
    ${block('Remarks / notes', i.remarks)}
    <div class="ic-foot">${i.loggedBy?.trim() ? `<p class="muted small logged">Logged by: ${esc(i.loggedBy)}</p>` : ''}${editable ? `<div class="ic-actions"><button class="text-btn" data-edit-issue="${esc(i.uuid)}">${icon('edit', 'sm')}Edit</button></div>` : ''}</div>
  </li>`;
}

function bindIssues(c) {
  const st = issueState(c.page);
  const results = document.getElementById('issue-results');
  // Only the results redraw while typing, so the search box keeps its focus.
  const redraw = () => { results.innerHTML = issueResults(c, st); announce(resultCount(results, '.issue-card', 'issue'), 600); };
  results.onclick = e => {
    const uuid = e.target.closest('[data-edit-issue]')?.dataset.editIssue;
    const issue = uuid && c.of('project_issues').find(i => i.uuid === uuid);
    if (issue) editIssue(c, issue);
  };
  const add = document.getElementById('issue-add');
  if (add) add.onclick = () => editIssue(c, null);
  document.getElementById('issue-q').oninput = e => { st.query = e.target.value; redraw(); };
  main.querySelectorAll('[data-issue-filter]').forEach(b => {
    b.onclick = () => {
      st.filter = b.dataset.issueFilter;
      main.querySelectorAll('[data-issue-filter]').forEach(x => x.setAttribute('aria-pressed', x === b));
      redraw();
    };
  });
}

/** AddIssueDialog: a new issue (`issue` null) or an edit, with the same fields and checks; Save writes it and an audit log entry. */
function editIssue(c, issue) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const isNew = !issue;
  issue ||= { date: today(), description: '', actionTaken: '', actionBy: '', targetDate: '', isCritical: 0, status: 'Pending' };
  const status = L.issueStatus(issue), statuses = L.ISSUE_STATUSES;
  const opt = (v, cur, label = v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  d.innerHTML = `<form novalidate>
    <h2>${isNew ? 'Log issue' : 'Edit issue'}</h2>
    <label class="field">Date<input type="date" name="date" value="${esc(issue.date)}" required></label>
    <label class="field">Issue / Concern<textarea name="description" rows="3" required>${esc(issue.description)}</textarea></label>
    <label class="field">Action taken<textarea name="actionTaken" rows="3" required>${esc(issue.actionTaken)}</textarea></label>
    <label class="field">Action taken by<select name="actionBy">${opt('', issue.actionBy || '', 'Not set')}${L.ISSUE_ACTION_BY.map(v => opt(v, issue.actionBy || '')).join('')}</select></label>
    <label class="field">Target date (optional)<input type="date" name="targetDate" value="${esc(issue.targetDate || '')}"></label>
    <label class="check"><input type="checkbox" name="isCritical"${L.isCriticalIssue(issue) ? ' checked' : ''}>Critical issue</label>
    <label class="field">Status<select name="status">${statuses.map(v => opt(v, status, L.shownWord(v))).join('')}</select></label>
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${!isNew && L.canDeleteIssue(s.claims) ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete issue</button>` : ''}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  const values = () => {
    const f = Object.fromEntries(new FormData(form));
    return { date: f.date, description: f.description.trim(), actionTaken: f.actionTaken.trim(), actionBy: f.actionBy, targetDate: f.targetDate, isCritical: form.isCritical.checked ? 1 : 0, status: f.status }; // 1/0, as Room's rows sync
  };
  const initial = JSON.stringify(values());
  // rememberDiscardGuard: closing with unsaved changes asks first.
  const done = () => { d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask(isNew ? 'Discard this new issue?' : 'Discard your changes to this issue?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), errors = L.issueErrors(f);
    if (errors.length) { showErrors(err, errors); return; }
    if (!isNew && JSON.stringify(f) === initial) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      await (isNew ? addIssue(c, f) : saveEdit(c, issue, f, 'issue', {
        // ProjectViewModel.updateProjectIssue's entry, word for word.
        actionType: 'Issue Creation', details: `Updated issue from ${f.date}`, oldValue: 'Previous issue state',
        newValue: `Status: ${f.status}, Remarks: ${issue.remarks || ''}`,
      }));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  // deleteProjectIssue, with the phone's question.
  if (!isNew) bindDelete(d, 'Delete this issue entry? This cannot be undone.', () => saveEdits(c, [[issue, null, L.deletedIssueAudit(issue)]], 'issue'));
  document.body.append(named(d));
  d.showModal();
}

/**
 * OrderFieldInputs: the details of the order a new request asks for, one group for each request type (bindOrderFields
 * shows the chosen type's). A Partial suspension picks the bar chart items it pauses.
 */
function orderFields(c, heading = '<h3>Order requested</h3>') {
  const text = (name, label, attrs = '') => `<label class="field">${label}<input name="${name}" autocomplete="off" ${attrs}></label>`;
  const date = (name, label) => `<label class="field">${label}<input type="date" name="${name}"></label>`;
  const pick = (name, label, options) => `<label class="field">${label}<select name="${name}">${options.map(o => `<option>${o}</option>`).join('')}</select></label>`;
  // The End date has no name: it only follows the days, and is not saved on its own.
  const span = p => `${text(`${p}Days`, 'No. of days', 'inputmode="numeric"')}${date(`${p}Effectivity`, 'Effectivity date')}<label class="field">End date<input type="date" data-end="${p}"></label>`;
  const group = (type, body) => `<div class="order-fields" data-order="${type}">${body}</div>`;
  const items = L.chartItemNames(c.project), suspensions = L.suspensionsByNo(c.documents);
  const [ws, co, wr, vo, te] = L.REQUEST_TYPES;
  return `${heading}<p class="muted" data-order-note></p>
    ${group(ws, text('wsNo', 'Suspension No.') + pick('wsType', 'Type of suspension', ['Full', 'Partial']) + span('ws') + text('wsReason', 'Reason')
      + (items.length ? `<fieldset data-items><legend>Work items suspended (their target pauses; the rest go on)</legend>
        ${items.map(i => `<label class="check"><input type="checkbox" name="wsItems" value="${esc(i)}">${esc(i)}</label>`).join('')}</fieldset>` : ''))}
    ${group(co, suspensions.length ? `<label class="field">Suspension continued<select name="coOf">
        ${suspensions.map((x, i) => `<option value="${esc(x.uuid)}"${i === suspensions.length - 1 ? ' selected' : ''}>${esc(L.orderLabel(x.documentName))}</option>`).join('')}</select></label>
      <b data-co-name></b>${pick('coType', 'Type of suspension', ['Full', 'Partial'])}${span('co')}`
      : '<p class="n-behind">No work suspension order is logged yet, so there is nothing to continue. Log the suspension first.</p>')}
    ${group(wr, text('wrNo', 'Resumption No.') + pick('wrType', 'Type of resumption', ['Full', 'Partial']) + date('wrEffectivity', 'Effectivity date') + text('wrRemarks', 'Remarks'))}
    ${group(vo, `${text('voNo', 'VO No.')}${pick('voType', 'Type of variation', ['Additive', 'Deductive'])}
      <label class="field">Amount (₱)<input name="voAmount" inputmode="decimal" autocomplete="off"><small class="muted" data-vo-hint></small></label>
      ${text('voReason', 'Reason')}<label class="field">Date approved<input type="date" name="voDateApproved"><small class="muted">Leave blank if not yet approved</small></label>`)}
    ${group(te, text('teNo', 'Extension No.', 'inputmode="numeric"') + text('teDays', 'No. of days', 'inputmode="numeric"') + text('teReason', 'Reason'))}`;
}

/** Wires orderFields: the group shown, the End date and the days following each other, and what the phone's form fills in. */
function bindOrderFields(c, form) {
  const show = () => {
    const type = form.requestType.value;
    form.querySelectorAll('[data-order]').forEach(g => { g.style.display = g.dataset.order === type ? '' : 'none'; });
    form.querySelector('[data-order-note]').textContent = `Saved to Documents › ${type} as Pending.`;
    const items = form.querySelector('[data-items]');
    if (items) items.style.display = form.wsType.value === 'Partial' ? '' : 'none';
    form.querySelector('[data-vo-hint]').textContent = form.voType.value === 'Deductive' ? 'Will be subtracted from the contract cost' : 'Will be added to the contract cost';
  };
  form.requestType.onchange = form.wsType.onchange = form.voType.onchange = show;
  show();
  for (const p of ['ws', 'co']) {
    const days = form[`${p}Days`], eff = form[`${p}Effectivity`], end = form.querySelector(`[data-end="${p}"]`);
    if (!days) continue; // no suspension to continue
    // The effectivity date is day 1 (ProjectSchedule.endText, daysText).
    days.oninput = eff.onchange = () => { const n = /^\d+$/.test(days.value.trim()) ? +days.value : 0; end.value = (n > 0 && eff.value && L.lastDay(eff.value, n)) || ''; };
    end.onchange = () => { const n = Math.round((Date.parse(end.value) - Date.parse(eff.value)) / 86400000) + 1; if (n >= 1) days.value = n; };
  }
  if (form.coOf) {
    // Named and started where the suspension picked and its continuances so far end; Partial when the suspension is.
    const suspension = () => c.documents.find(x => x.uuid === form.coOf.value);
    const next = () => L.nextContinuance(suspension(), c.documents, form.coType.value);
    const name = () => { form.querySelector('[data-co-name]').textContent = next()[0]; };
    form.coType.onchange = name;
    form.coOf.onchange = () => {
      form.coType.value = /^Partial/.test(L.orderLabel(suspension().documentName)) ? 'Partial' : 'Full';
      name(); form.coEffectivity.value = next()[1]; form.coEffectivity.onchange();
    };
    form.coOf.onchange();
  }
  // A time extension for a suspension starts with the days its approved suspensions stopped work; still editable.
  form.teReason.oninput = () => {
    const n = L.suspensionExtensionDays(c.documents);
    if (!form.teDays.value.trim() && n > 0 && /suspen/i.test(form.teReason.value)) form.teDays.value = n;
  };
}

/** orderFields' values, by name, with the work items ticked. */
const orderValues = form => ({ ...textFields(form), wsItems: new FormData(form).getAll('wsItems') });

/**
 * AddCustomDocumentDialog for one kind of order (the card's Add): its details, filed in Documents as Pending.
 * `continued` is the suspension a continuance starts on (OrderDialogs' "Add Continuance").
 */
function addOrder(c, type, continued = '') {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>New ${esc(type.toLowerCase())}</h2>
    <input type="hidden" name="requestType" value="${esc(type)}">
    ${orderFields(c, '')}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  bindOrderFields(c, form);
  if (continued && form.coOf) { form.coOf.value = continued; form.coOf.onchange(); }
  const snapshot = () => JSON.stringify(orderValues(form));
  const initial = snapshot();
  const done = () => { d.close(); d.remove(); };
  const close = async () => (snapshot() === initial || await ask('Discard this new order?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const o = orderValues(form), suspension = c.documents.find(x => x.uuid === o.coOf);
    const errors = L.orderErrors(type, o, suspension);
    if (errors.length) { showErrors(err, errors); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const filed = L.orderDocument(type, o, suspension, c.documents);
      await addRecord(c, ids => L.newDocumentRecord(ids, filed), L.addedDocumentAudit(filed.documentName));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * OrderStatusDialog: an order's status and remarks; a suspension's End date moves its Duration. Only approvers set or
 * undo Approved and delete; others update an order still in progress. A suspension also offers its next continuance.
 */
function editOrder(c, o) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const canApprove = L.canApprove(s.claims), locked = !canApprove && o.status === 'Approved', off = locked ? ' disabled' : '';
  const statuses = L.ORDER_STATUSES.includes(o.status) ? L.ORDER_STATUSES : [o.status || '', ...L.ORDER_STATUSES];
  const hasEnd = !locked && /work suspension/i.test(o.documentName || '') && L.suspensionEnd(o.remarks);
  d.innerHTML = `<form novalidate>
    <h2>Update status or attach the approved copy</h2>
    <b>${esc(L.orderLabel(o.documentName))}</b>
    <label class="field">Status<select name="status"${off}>${statuses.map(v => `<option${v === (o.status || '') ? ' selected' : ''}${v === 'Approved' && !canApprove ? ' disabled' : ''}>${esc(v)}</option>`).join('')}</select></label>
    ${canApprove ? '' : '<p class="muted">Only an Engineer Admin can approve.</p>'}
    ${hasEnd ? '<label class="field">End date<input type="date" data-end></label>' : ''}
    <label class="field">Remarks<input name="remarks" value="${esc(L.withEnd(o.remarks))}" autocomplete="off"${off}></label>
    ${fileField('fileUrl', o.status === 'Approved' ? 'Approved copy' : 'Copy of the order (attach the approved one once signed)', o.fileUrl)}
    ${L.isSuspension(o) ? `<button type="button" class="text-btn" data-continue>${icon('add_circle', 'sm')}Add continuance of work suspension</button>` : ''}
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions">${canApprove ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete order</button>` : ''}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn'), end = d.querySelector('[data-end]');
  if (end) {
    // The End follows the remarks typed; picking another End changes the Duration to match.
    (form.remarks.oninput = () => { end.value = L.suspensionEnd(form.remarks.value); })();
    end.onchange = () => { form.remarks.value = L.withEndDate(form.remarks.value, end.value); form.remarks.oninput(); };
  }
  const snapshot = () => JSON.stringify([form.status.value, form.remarks.value]);
  const initial = snapshot();
  const done = () => { d.close(); d.remove(); };
  const close = async () => ((snapshot() === initial && !hasPicked(form)) || await ask('Discard your changes to this order?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  const more = d.querySelector('[data-continue]');
  if (more) more.onclick = () => { done(); addOrder(c, L.REQUEST_TYPES[1], o.uuid); };
  // The phone logs nothing for a deleted order.
  bindDelete(d, `Delete ${L.orderLabel(o.documentName)}? This cannot be undone.`, () => saveEdits(c, [[o, null, null]], 'order'));
  form.onsubmit = async e => {
    e.preventDefault();
    // A locked (approved) order still takes its approved copy.
    const status = locked ? o.status : form.status.value, remarks = locked ? o.remarks : L.keepOrderFields(o.remarks, form.remarks.value);
    const picked = hasPicked(form), moved = status !== (o.status || '') || remarks !== (o.remarks || '');
    if (!moved && !picked) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const files = picked ? await uploadPicked(c, form) : {};
      await saveEdit(c, o, { status, remarks, ...files }, 'order', moved ? L.orderStatusAudit(o, status) : L.fileAttachedAudit(o, files.fileUrl ?? ''));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * AddRelatedDocumentDialog (`file` null): a related file's type or title, reference, status, remarks and scanned copy.
 * For one already listed it is ViewScannedCopyDialog, with the list's delete: attach or replace its scanned copy, or
 * delete the entry. The phone does not edit a related file's status or remarks, so neither does this.
 */
function relatedFile(c, file) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const isNew = !file;
  d.innerHTML = `<form novalidate>
    <h2>${isNew ? 'Add related project document' : esc(file.documentName)}</h2>
    ${isNew ? `<label class="field">Document type<select name="docType">${L.RELATED_TYPES.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>
    <label class="field" data-title>Specific document title<input name="title" placeholder="e.g. Environmental Compliance Certificate" autocomplete="off"></label>
    <label class="field">Reference / serial no. / date (optional)<input name="reference" placeholder="e.g. Ref: NHA-2026-001 | Date: 2026-01-15" autocomplete="off"></label>
    <label class="field">Document status<select name="status">${L.RELATED_STATUSES.map(o => `<option${o === 'Pending' ? ' selected' : ''}>${o}</option>`).join('')}</select></label>
    <label class="field">Remarks / description (optional)<input name="remarks" autocomplete="off"></label>`
    : `<p class="muted">Status: ${esc(file.status || 'Pending')} | ${esc(file.remarks || 'No remarks')}</p>`}
    ${fileField('fileUrl', 'Scanned copy', file?.fileUrl)}
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions">${isNew ? '' : `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete file</button>`}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  if (isNew) (form.docType.onchange = () => { form.querySelector('[data-title]').style.display = form.docType.value === L.RELATED_TYPES.at(-1) ? '' : 'none'; })();
  const snapshot = () => JSON.stringify(textFields(form));
  const initial = snapshot();
  const done = () => { d.close(); d.remove(); };
  const close = async () => ((snapshot() === initial && !hasPicked(form)) || await ask(isNew ? 'Discard this new document?' : 'Discard your changes to this file?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  // The phone logs nothing for a deleted document.
  bindDelete(d, `Delete "${file?.documentName || ''}"? This cannot be undone.`, () => saveEdits(c, [[file, null, null]], 'file'));
  form.onsubmit = async e => {
    e.preventDefault();
    const filed = isNew && L.relatedDocument(textFields(form));
    if (isNew && !filed.documentName) { err.textContent = 'Type the document title.'; return; }
    // Saved, it would leave this list and count as an order (an approved one, if so marked).
    if (isNew && L.isOrderName(filed.documentName)) { err.textContent = L.ORDER_TITLE_REFUSED; return; }
    if (!isNew && !hasPicked(form)) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const { fileUrl = '' } = await uploadPicked(c, form);
      await (isNew ? addRecord(c, ids => L.newDocumentRecord(ids, { ...filed, fileUrl }), L.relatedAddedAudit(filed.documentName, fileUrl))
        : saveEdit(c, file, { fileUrl }, 'file', L.fileAttachedAudit(file, fileUrl)));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * DeveloperRequestDialog: a new request (`r` null) or an edit: type, details and dates, including the date packaged.
 * A new request also takes the details of the order it asks for, which is filed in Documents as Pending.
 */
function editRequest(c, r) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const isNew = !r;
  r ||= { dateReceived: today() };
  const type = r.requestType || L.REQUEST_TYPES[0];
  const types = L.REQUEST_TYPES.includes(type) ? L.REQUEST_TYPES : [type, ...L.REQUEST_TYPES];
  // A housing project bills its four types by lots or units; any other project its advance or a progress billing.
  const forProject = L.requestBillingTypes(/housing/i.test(c.project.projectType || ''));
  const billedFor = !r.billingType || forProject.includes(r.billingType) ? forProject : [r.billingType, ...forProject];
  const pickedFor = r.billingType || (forProject.includes(L.PROGRESS_BILLING) && c.advances.length ? L.PROGRESS_BILLING : forProject[0]);
  d.innerHTML = `<form novalidate>
    <h2>${isNew ? 'New developer request' : 'Developer request'}</h2>
    <label class="field">Request for<select name="requestType">${types.map(v => `<option${v === type ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <label class="field">Details (letter no., reason; optional)<input name="details" value="${esc(r.details || '')}"></label>
    <label class="field">Date of developer's request (optional)<input type="date" name="dateRequested" value="${esc(r.dateRequested || '')}"></label>
    <label class="field">Date received by NHA<input type="date" name="dateReceived" value="${esc(r.dateReceived || '')}" required></label>
    <label class="field">Date packaged (blank: not yet)<input type="date" name="datePackaged" value="${esc(r.datePackaged || '')}"></label>
    ${r.datePackaged ? '' : '<button type="button" class="text-btn" data-today>Packaged today</button>'}
    <div data-billing-fields>
      <label class="field">Billed for<select name="billingType">${billedFor.map(v => `<option${v === pickedFor ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="field">Number of lots<input name="units" value="${Number(r.units) > 0 ? esc(String(r.units)) : ''}" inputmode="numeric" autocomplete="off"></label>
    </div>
    ${fileField('requestFileUrl', "Developer's request letter", r.requestFileUrl)}
    ${isNew ? `<div data-orders>${orderFields(c)}</div>` : ''}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${isNew ? '' : `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete request</button>`}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  if (isNew) bindOrderFields(c, form);
  // A request for billing asks what is billed and how many, and files no order.
  const showOrder = form.requestType.onchange, billingFields = d.querySelector('[data-billing-fields]'), orders = d.querySelector('[data-orders]');
  (form.billingType.onchange = form.requestType.onchange = () => {
    showOrder?.();
    const billing = form.requestType.value === L.BILLING_REQUEST;
    billingFields.style.display = billing ? '' : 'none';
    if (orders) orders.style.display = billing ? 'none' : '';
    form.units.previousSibling.textContent = `Number of ${L.billingUnitName(form.billingType.value)}s`;
    form.units.parentElement.style.display = L.HOUSING_BILLING_TYPES.includes(form.billingType.value) ? '' : 'none';
    form.dateRequested.previousSibling.textContent = `Date of developer's request${billing ? '' : ' (optional)'}`;
  })();
  const values = () => {
    const f = Object.fromEntries(new FormData(form)), billing = f.requestType === L.BILLING_REQUEST;
    return { requestType: f.requestType, details: f.details.trim(), dateRequested: f.dateRequested, dateReceived: f.dateReceived, datePackaged: f.datePackaged,
      billingType: billing ? f.billingType : '', units: billing && L.HOUSING_BILLING_TYPES.includes(f.billingType) ? Number(f.units.trim()) || 0 : 0 };
  };
  const order = () => orderValues(form); // a new request only
  const snapshot = () => JSON.stringify(isNew ? order() : values());
  const initial = snapshot();
  const done = () => { d.close(); d.remove(); };
  const close = async () => ((snapshot() === initial && !hasPicked(form)) || await ask(isNew ? 'Discard this new request?' : 'Discard your changes to this request?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  bindDelete(d, `Delete this ${r.requestType || ''} request? This cannot be undone.`, () => saveEdits(c, [[r, null, L.deletedRequestAudit(r)]], 'request'));
  const packedToday = d.querySelector('[data-today]');
  if (packedToday) packedToday.onclick = () => { form.datePackaged.value = today(); };
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), o = order(), suspension = c.documents.find(x => x.uuid === o.coOf);
    const errors = [...L.requestErrors(f), ...(isNew ? L.orderErrors(f.requestType, o, suspension) : [])];
    if (errors.length) { showErrors(err, errors); return; }
    if (!isNew && snapshot() === initial && !hasPicked(form)) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const saved = { ...f, ...await uploadPicked(c, form) };
      if (isNew) {
        // The request, then the order it asks for, each with its audit entry, as the phone saves them.
        const filed = f.requestType === L.BILLING_REQUEST ? null : L.orderDocument(f.requestType, o, suspension, c.documents);
        await addRecords(c, [[ids => L.newRequestRecord(ids, saved), L.requestAudit(f)], ...(filed ? [[ids => L.newDocumentRecord(ids, filed), L.addedDocumentAudit(filed.documentName)]] : [])]);
      } else await saveEdit(c, r, saved, 'request', L.requestAudit(f));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/** A memo signatory's name, position and office, as last saved (`names`) or the role's usual ones. */
function memoSigner(c, names, [key, legend, position, office]) {
  const v = names[key] || (key === 'prepared' ? { name: s.profile.name } : {});
  return `<fieldset class="memo-sig" data-role="${key}"><legend>${esc(legend)}</legend>
    <label class="field"><span>Name</span><input name="name" value="${esc(v.name || '')}" autocomplete="off"></label>
    <label class="field"><span>Position</span><input name="position" value="${esc(v.position || position || '')}" autocomplete="off"></label>
    ${key === 'gm' ? '' : `<label class="field"><span>Office</span><input name="office" value="${esc(v.office || office || c.project.implementingOffice || '')}" autocomplete="off"></label>`}</fieldset>`; // the GM prints with no office (GLENN)
}

/** Saves `bytes` as a Word file named `name`.docx, or, with an Excel `type`, as `name` as given. */
function saveDocx(bytes, name, type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
  const blob = new Blob([bytes], { type });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: /\.xlsx$/.test(name) ? name : `${name}.docx` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/**
 * The memo recommending `payment` (a saved billing) for payment, as a Word file on the district's letterhead
 * (memo.js billingMemo): CBIA housing on its notarized MOA, or a bid contract with its share of the cost. The
 * format, the notarized date and the law are kept per project, the signatories per person, beside the order memos'.
 */
async function billingMemoForm(c, payment, payments) {
  const saved = doc(db, 'users', s.user.uid, 'memo', 'signatories'), savedProject = doc(db, 'users', s.user.uid, 'memo', `contractor-${c.project.projectUuid}`);
  const [names, kept] = await Promise.all([saved, savedProject].map(x => getDoc(x).then(d => d.data() || {}).catch(() => ({}))));
  const advance = L.isAdvance(payment);
  // The project's contract mode: CBIA bills on its MOA, a bid contract under its law. An advance is never CBIA's.
  const picked = kept.contractMode || kept.billingCbia != null, mode = !picked && advance ? 'R.A. 9184' : M.contractModeOf(kept, c.project);
  const lawOf = mode => (mode === 'CBIA' ? 'R.A. 9184' : mode);
  // The date on the MOA or contract filed under Related Files, else the one typed last time.
  const notarized = on => M.notarizedOf(c.documents, on) || kept.notarized || '';
  const start = { cbia: mode === 'CBIA', notarized: notarized(mode === 'CBIA'), law: lawOf(mode) };
  const draft = f => M.billingMemo({ project: c.project, docs: c.documents, payment, payments, ...f });
  let m = draft(start);
  const roles = m.roles.map((r, i) => {
    const [, label, position, office] = M.MEMO_ROLES.find(x => x[0] === r);
    return [r, `${i === 0 ? 'Signed by' : i === m.roles.length - 1 ? 'Approved by' : 'Recommending approval'} (${label})`, position, office];
  });
  const d = document.createElement('dialog');
  d.className = 'help edit-form memo-form';
  d.innerHTML = `<form novalidate>
    <h2>Billing memo: ${esc(payment.name || payment.billingType || 'Billing')}</h2>
    <p class="muted">${esc(P.peso(m.amount))} of a ${esc(P.peso(m.cost))} contract: ${m.roles.length > 2 ? 'over PHP 50M, FOR the General Manager THRU the Regional Manager' : 'PHP 50M and below, FOR the Regional Manager'}.</p>
    <div class="memo-pair">
      <label class="field">Date of the memo<input type="date" name="date" value="${today()}" required></label>
      <label class="field">Contract mode (kept for this project)<select name="mode">${Object.entries(M.CONTRACT_MODES).map(([k, v]) => `<option value="${esc(k)}"${k === mode ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label class="field" data-notarized>Date notarized<input type="date" name="notarized" value="${esc(start.notarized)}"></label>
    </div>
    <label class="field">Subject<textarea name="subject" rows="3">${esc(m.subject)}</textarea></label>
    <label class="field">Body · a blank line starts a new paragraph; text between ** prints in bold<textarea name="body" rows="12">${esc(m.body)}</textarea></label>
    <h3>Signatories</h3>
    ${roles.map(r => memoSigner(c, names, r)).join('')}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Download memo</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), done = () => { d.close(); d.remove(); };
  const settings = () => ({ cbia: form.mode.value === 'CBIA', notarized: form.notarized.value, law: lawOf(form.mode.value) });
  // A new format, date or law redrafts the subject and body, unless they were edited.
  const redraft = () => {
    d.querySelector('[data-notarized]').firstChild.textContent = form.mode.value === 'CBIA' ? 'Date of the notarized MOA' : 'Date the contract was notarized';
    const next = draft(settings());
    if (form.subject.value === m.subject) form.subject.value = next.subject;
    if (form.body.value === m.body) form.body.value = next.body;
    m = next;
  };
  // Another format takes its own document's date, unless the date was typed over.
  let cbia = start.cbia;
  form.mode.onchange = () => {
    const now = form.mode.value === 'CBIA';
    if (now !== cbia && form.notarized.value === notarized(cbia)) form.notarized.value = notarized(now);
    cbia = now;
    redraft();
  };
  form.notarized.onchange = redraft;
  redraft();
  d.querySelector('[data-cancel]').onclick = done;
  form.onsubmit = async e => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date.value)) { err.textContent = 'Pick the date of the memo.'; return; }
    const fields = f => Object.fromEntries([...f.elements].filter(x => x.name).map(x => [x.name, x.value.trim()]));
    const sig = Object.fromEntries([...form.querySelectorAll('[data-role]')].map(f => [f.dataset.role, fields(f)]));
    const button = d.querySelector('.actions .btn');
    button.disabled = true; err.textContent = '';
    try {
      const template = await fetch('shared/memo-template.docx').then(r => { if (!r.ok) throw new Error(r.statusText); return r.arrayBuffer(); });
      saveDocx(await M.memoDocx(template, { ...m, subject: form.subject.value.trim(), body: form.body.value }, form.date.value, sig), m.fileName);
      // Kept for the next memo; the file is made either way.
      const f = settings();
      setDoc(saved, sig, { merge: true }).catch(() => {});
      // billingCbia and billingLaw too, for phones on an app before the contract mode.
      setDoc(savedProject, { contractMode: form.mode.value, billingCbia: f.cbia, notarized: f.notarized, billingLaw: f.law }, { merge: true }).catch(() => {});
      done();
    } catch (x) {
      console.error(x);
      err.textContent = 'The Word file could not be made. Check your connection and try again.';
      button.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * The memo recommending `order` (a WSO, CWSO or WRO) for approval, as a Word file on the district's letterhead
 * (memo.js). Everything is filled in from the records; the engineer checks the justification and the signatories,
 * which MC 2020-053 picks by the contract cost and the days suspended. The names are kept for the next memo in the
 * signed-in user's own users/{uid}/memo/signatories, not in the code (the repository is public).
 */
async function memoForm(c, order, asked = null) {
  const kind = M.memoKind(order.documentName), long = L.orderLabel(order.documentName);
  // The contractor's request this memo answers: the one it was opened from, else the latest of the order's kind.
  const requestType = L.REQUEST_TYPES[kind === 'CTE' ? 4 : kind === 'VO' ? 3 : /work resumption/i.test(long) ? 2 : /continuance/i.test(long) ? 1 : 0];
  const request = asked || c.of('developer_requests').filter(r => r.requestType === requestType)
    .sort((a, b) => (b.dateReceived || '').localeCompare(a.dateReceived || ''))[0];
  const letter = request?.dateRequested || '', letterRef = L.storagePathOf(request?.requestFileUrl) ? request.requestFileUrl : '';
  // Kept per person: the signatories for every memo, and each project's contractor addressee for the letters.
  const saved = doc(db, 'users', s.user.uid, 'memo', 'signatories'), savedTo = doc(db, 'users', s.user.uid, 'memo', `contractor-${c.project.projectUuid}`);
  const [names, to] = await Promise.all([saved, savedTo].map(x => getDoc(x).then(d => d.data() || {}).catch(() => ({}))));
  // How the project was contracted picks the law a CTE or VO cites and whether a notice ends with the MOA line.
  let mode = M.contractModeOf(to, c.project);
  const draft = letterDate => M.orderMemo({ project: c.project, docs: c.documents, order, letterDate, mode });
  let m = draft(letter);
  const roles = [['prepared', 'Prepared by', s.profile.title, s.profile.office], ...m.roles.map((r, i) => {
    const [, label, position, office] = M.MEMO_ROLES.find(x => x[0] === r);
    return [r, `${['Checked and reviewed by', 'Recommending approval', 'Approved by'][i]} (${label})`, position, office];
  }), ...(m.budget || []).map(r => {
    const [, label, position, office] = M.MEMO_ROLES.find(x => x[0] === r);
    return [r, `Certified budget allocation (${label})`, position, office];
  })];
  const approver = M.MEMO_ROLES.find(x => x[0] === m.roles[2])[1];
  const why = kind === 'WSO' ? `${m.totalDays} days suspended with this order` : kind === 'CTE' ? `${m.totalDays} days asked` : `${P.peso(Math.abs(m.amount))}, ${m.percent.toFixed(2)}% of the original cost`;
  const cap = kind === 'VO' ? ` Additive VOs with this one: ${m.additivePercent.toFixed(2)}% of the original cost${m.additivePercent > 10 ? ', past the 10% limit: check before you send it.' : ' (limit 10%).'}` : '';
  const person = role => memoSigner(c, names, role);
  const d = document.createElement('dialog');
  d.className = 'help edit-form memo-form';
  d.innerHTML = `<form novalidate>
    <h2>Memo: ${esc(m.long)}</h2>
    <p class="muted">Contract cost ${esc(P.peso(m.cost))}, ${esc(why)}: MC 2020-053 has it approved by the ${esc(approver)}.${esc(cap)}</p>
    <div class="memo-pair">
      <label class="field">Date of the memo<input type="date" name="date" value="${today()}" required></label>
      <label class="field">Date of the contractor's letter<input type="date" name="letter" value="${esc(letter)}"></label>
    </div>
    <label class="field">Contract mode (kept for this project)<select name="mode">${Object.entries(M.CONTRACT_MODES).map(([k, v]) => `<option value="${esc(k)}"${k === mode ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <div class="memo-ai">
      <label class="field">Project Engineer's Insight (optional): what the letter does not say, e.g. findings of the site inspection, the evaluation or the real cause<textarea name="notes" rows="3" maxlength="4000" placeholder="Example: Site inspection on Nov 20 found the access road still flooded; the slab cannot be poured until it is repaired."></textarea></label>
      <div class="memo-ai-row">
        <button type="button" class="btn" data-ai>${icon('edit', 'sm')}Draft with AI</button>
        <label class="field">Model<select name="model"><option value="claude-sonnet-5-5">Sonnet 5.5 · faster, cheaper</option><option value="claude-opus-5-5">Opus 5.5 · stronger, costs more</option></select></label>
        <label class="field">Effort<select name="effort"><option value="medium">Medium</option><option value="high">High · slower, costs more</option></select></label>
      </div>
      <small class="muted" data-ai-note>${letterRef ? "Reads the contractor's letter attached to the latest request, and the records." : "No scanned letter on the latest request (Documents → Developer Requests): the AI works from the records only."}</small>
    </div>
    <label class="field">Justification · drafted from the records: check and complete it; a blank line starts a new paragraph<textarea name="justification" rows="9">${esc(m.justification)}</textarea></label>
    ${m.affected ? `<label class="field">Number of affected housing units<textarea name="affected" rows="2">${esc(m.affected)}</textarea></label>` : ''}
    <label class="field">Recommendation<textarea name="recommendation" rows="5">${esc(m.recommendation)}</textarea></label>
    <h3>Signatories</h3>
    ${roles.map(person).join('')}
    ${m.letter || m.notice ? `<h3>${m.letter ? 'Letter' : 'Notice'} to the contractor</h3>
      <fieldset class="memo-sig" data-to><legend>${m.letter ? 'Addressee (the letter is signed by the approver)' : "Addressee (the notice carries the memo's signatories)"}</legend>
      <label class="field">Addressed to<input name="name" value="${esc(to.name || '')}" autocomplete="off"></label>
      <label class="field">Position<input name="position" value="${esc(to.position || '')}" autocomplete="off"></label>
      ${m.letter ? `<label class="field">Salutation<input name="salutation" value="${esc(to.salutation || 'Dear Sir/Madam:')}" autocomplete="off"></label>` : ''}
      <label class="field wide">Address of ${esc(c.project.contractor || 'the contractor')}<textarea name="address" rows="2">${esc(to.address || '')}</textarea></label></fieldset>` : ''}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button>${m.letter ? '<button type="button" class="btn secondary" data-letter>Download letter</button>' : ''}${m.notice ? '<button type="button" class="btn secondary" data-notice>Download notice (Excel)</button>' : ''}<button class="btn">Download memo</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error');
  // A new letter date redrafts the justification, unless it was already edited.
  const redraft = () => { const next = draft(form.letter.value); if (form.justification.value === m.justification) form.justification.value = next.justification; m = next; };
  form.letter.onchange = redraft;
  form.mode.onchange = () => { mode = form.mode.value; redraft(); };
  const done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  // The AI draft runs in the project's Cloud Functions (draftMemoJustification), which hold the key and check the role.
  const ai = d.querySelector('[data-ai]'), note = d.querySelector('[data-ai-note]');
  // The model and effort last picked on this browser; Sonnet at medium until then.
  for (const [name, start] of [['model', 'claude-sonnet-5-5'], ['effort', 'medium']]) {
    form[name].value = localStorage.getItem(`memo-${name}`) || start;
    form[name].onchange = () => localStorage.setItem(`memo-${name}`, form[name].value);
  }
  ai.onclick = async () => {
    if (!navigator.onLine) { note.textContent = 'You are offline. Connect to the internet, then try again.'; return; }
    ai.disabled = true; note.textContent = 'Drafting… this takes up to a minute.';
    try {
      const F = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js');
      const fns = F.getFunctions(app, 'asia-southeast1');
      if (emulator) F.connectFunctionsEmulator(fns, '127.0.0.1', 5001);
      const { data } = await F.httpsCallable(fns, 'draftMemoJustification', { timeout: 130_000 })({
        kind: m.kind, facts: M.factsText(draft(form.letter.value), order), letterRef: letterRef || null, model: form.model.value, effort: form.effort.value, notes: form.notes.value.trim(),
      });
      form.justification.value = data.justification;
      note.textContent = data.unconfirmed.length ? `Check these before you sign: ${data.unconfirmed.join('; ')}` : 'Drafted by AI from the letter and the records. Check it before you sign.';
    } catch (x) {
      console.error(x);
      note.textContent = x?.message && /^functions\//.test(x.code || '') && x.code !== 'functions/internal' ? x.message : 'The AI draft could not be made. The draft from the records is still there.';
    } finally {
      ai.disabled = false;
    }
  };
  // The memo (the form's submit), the letter to the contractor (Word) or the notice to the contractor (Excel), dated as the memo.
  const download = async (what = 'memo') => {
    const asLetter = what === 'letter';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date.value)) { err.textContent = 'Pick the date of the memo.'; return; }
    const fields = f => Object.fromEntries([...f.elements].filter(x => x.name).map(x => [x.name, x.value.trim()]));
    const sig = Object.fromEntries([...form.querySelectorAll('[data-role]')].map(f => [f.dataset.role, fields(f)]));
    const addressee = m.letter || m.notice ? fields(form.querySelector('[data-to]')) : null;
    if (what !== 'memo' && !addressee.name) { err.textContent = `Type who the ${what} is addressed to.`; return; }
    const buttons = d.querySelectorAll('.actions .btn');
    buttons.forEach(b => { b.disabled = true; }); err.textContent = '';
    try {
      const memo = { ...m, justification: form.justification.value, affected: form.affected?.value ?? '', recommendation: form.recommendation.value };
      const template = await fetch(`shared/${what === 'notice' ? 'notice-template.xlsx' : 'memo-template.docx'}`).then(r => { if (!r.ok) throw new Error(r.statusText); return r.arrayBuffer(); });
      if (what === 'notice') saveDocx(await M.noticeXlsx(template, memo, form.date.value, addressee, sig, c.project.contractor, c.project), `Notice - ${m.fileName}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      else saveDocx(asLetter ? await M.letterDocx(template, memo, form.date.value, addressee, M.signatoryOf(sig, m.roles[2]), c.project.contractor)
        : await M.memoDocx(template, memo, form.date.value, sig), `${asLetter ? 'Letter - ' : ''}${m.fileName}`);
      // Kept for the next memo; the file is made either way.
      setDoc(saved, sig, { merge: true }).catch(() => {});
      setDoc(savedTo, { ...addressee, contractMode: mode }, { merge: true }).catch(() => {});
      if (what === 'memo' && !m.letter && !m.notice) done();
    } catch (x) {
      console.error(x);
      err.textContent = 'The Word file could not be made. Check your connection and try again.';
    } finally {
      buttons.forEach(b => { b.disabled = false; });
    }
  };
  d.querySelector('[data-letter]')?.addEventListener('click', () => download('letter'));
  d.querySelector('[data-notice]')?.addEventListener('click', () => download('notice'));
  form.onsubmit = e => { e.preventDefault(); download(); };
  document.body.append(named(d));
  d.showModal();
}

/**
 * ContractorLetterDialog: a new letter (`l` null) or an edit, with its date and subject, when the contractor received
 * it and NHA's receiving copy, what the contractor did, and when the contractor replied and the reply letter.
 */
function editLetter(c, l) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const isNew = !l;
  l ||= { dateSent: today() };
  d.innerHTML = `<form novalidate>
    <h2>${isNew ? 'New letter to contractor' : 'Letter to contractor'}</h2>
    <label class="field">Date of letter<input type="date" name="dateSent" value="${esc(l.dateSent || '')}" required></label>
    <label class="field">Subject<input name="subject" value="${esc(l.subject || '')}" required autocomplete="off"></label>
    <label class="field">Date received by the contractor (blank: not yet)<input type="date" name="dateReceived" value="${esc(l.dateReceived || '')}"></label>
    ${fileField('receivedFileUrl', 'Receiving copy', l.receivedFileUrl)}
    <label class="field">Action taken by contractor (optional)<textarea name="actionTaken" rows="3">${esc(l.actionTaken || '')}</textarea></label>
    <label class="field">Date of reply (blank: no reply yet)<input type="date" name="dateReplied" value="${esc(l.dateReplied || '')}"></label>
    ${fileField('replyFileUrl', "Contractor's reply letter", l.replyFileUrl)}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${isNew ? '' : `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete letter</button>`}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  const values = () => {
    const f = Object.fromEntries(new FormData(form));
    return { dateSent: f.dateSent, subject: f.subject.trim(), actionTaken: f.actionTaken.trim(), dateReplied: f.dateReplied, dateReceived: f.dateReceived };
  };
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => ((JSON.stringify(values()) === initial && !hasPicked(form)) || await ask(isNew ? 'Discard this new letter?' : 'Discard your changes to this letter?', DISCARD)) && done();
  bindDelete(d, `Delete the letter "${l.subject || ''}"? This cannot be undone.`, () => saveEdits(c, [[l, null, L.deletedLetterAudit(l)]], 'letter'));
  // A signed receiving copy means the contractor has it; a reply letter in hand means the contractor replied.
  for (const [file, date] of [['receivedFileUrl', 'dateReceived'], ['replyFileUrl', 'dateReplied']]) {
    form[file].onchange = () => { if (form[file].files[0] && !form[date].value) form[date].value = today(); };
  }
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), errors = L.letterErrors(f);
    if (errors.length) { showErrors(err, errors); return; }
    if (!isNew && JSON.stringify(f) === initial && !hasPicked(form)) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const saved = { ...f, ...await uploadPicked(c, form) };
      await (isNew ? addRecord(c, ids => L.newLetterRecord(ids, saved), L.letterAudit(f)) : saveEdit(c, l, saved, 'letter', L.letterAudit(f)));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * Wires a form's Delete button: asks `question` first, then runs `remove` with the form's buttons off and closes the
 * form. The record is marked deleted, as a phone's delete is uploaded; its files stay in the bucket.
 */
function bindDelete(d, question, remove) {
  const del = d.querySelector('[data-delete]'), save = d.querySelector('.btn'), err = d.querySelector('.error');
  if (!del) return;
  del.onclick = async () => {
    if (!await askDanger(question)) return;
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then delete again.'; return; }
    del.disabled = save.disabled = true; err.textContent = '';
    try {
      await remove();
      d.close(); d.remove();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not delete. Try again.');
      del.disabled = save.disabled = false;
    }
  };
}

/* ---------- Attaching files (Attachments.store and upload) ---------- */

/**
 * A form's file input for an attachment column; `attached` is the reference the record holds now, if any, and then a
 * box to remove it follows (no name, so it stays out of the form's fields).
 */
const fileField = (name, label, attached) => `<label class="field">${esc(label)} (photo or PDF)<input type="file" name="${name}" accept="image/*,application/pdf">
  ${attached ? '<small class="muted">A file is attached. Choosing one here replaces it.</small>' : ''}</label>
  ${attached ? `<label class="check"><input type="checkbox" data-remove="${name}">Remove the attached file</label>` : ''}`;

/** A form's text fields, without the files picked in it. */
const textFields = form => Object.fromEntries([...new FormData(form)].filter(([, v]) => typeof v === 'string'));
/** True when a file was picked in the form or an attached one is ticked for removal. */
const hasPicked = form => [...form.querySelectorAll('input[type=file]')].some(i => i.files[0]) || Boolean(form.querySelector('input[data-remove]:checked'));

/** What the phone keeps of a picked file: a PDF as it is, anything else as a JPEG no larger than `maxEdge`. [blob, extension, content type]. */
async function attachmentBlob(file, maxEdge = L.SCAN_MAX_EDGE) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (String.fromCharCode(...head) === '%PDF') {
    if (file.size >= L.MAX_FILE_BYTES) throw new Error('The file must be smaller than 20 MB.');
    return [file, 'pdf', 'application/pdf'];
  }
  if (file.size > L.MAX_FILE_BYTES * 3) throw new Error('The file must be smaller than 20 MB.');
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('Only photos and PDF files can be attached.'); }
  const [width, height] = L.scaledSize(bitmap.width, bitmap.height, maxEdge);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // a see-through PNG would turn black as a JPEG
  g.fillRect(0, 0, width, height);
  g.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Only photos and PDF files can be attached.');
  return [blob, 'jpg', 'image/jpeg'];
}

/**
 * Uploads the files picked in a form to attachments/<projectUuid>/<id>.jpg|.pdf, where the phones look for them, and
 * returns { input name: its `nhafile:` reference } to save on the record ('' for a column whose Remove box is ticked).
 * shortcut: a file whose record then fails to save stays in the bucket, unused.
 */
async function uploadPicked(c, form) {
  // A ticked Remove box clears its column; a file picked for the same column wins.
  const refs = Object.fromEntries([...form.querySelectorAll('input[data-remove]:checked')].map(i => [i.dataset.remove, '']));
  for (const input of form.querySelectorAll('input[type=file]')) {
    if (input.files[0]) refs[input.name] = await uploadFile(c, await attachmentBlob(input.files[0]));
  }
  return refs;
}

/** Uploads one prepared file (attachmentBlob's result) to this project's attachments and returns its reference. */
async function uploadFile(c, [blob, ext, contentType]) {
  const refText = L.newFileRef(c.page.id, crypto.randomUUID(), ext);
  try {
    await uploadBytes(ref(storage, L.storagePathOf(refText)), blob, { contentType });
  } catch (x) {
    throw x.code === 'storage/unauthorized' ? Object.assign(new Error('denied'), { code: 'permission-denied' }) : new Error('The file could not be uploaded. Check the connection, then save again.');
  }
  return refText;
}

/** Add photos in a form; photoPicker gives each photo picked a title box under it. */
const PHOTO_FIELD = '<label class="field">Add photos<input type="file" name="photos" accept="image/*" multiple></label><div class="photo-new"></div>';

/** PHOTO_FIELD at work in `form`: `titles()` are the titles typed, `upload()` stores the photos and gives [[reference, title, when and where taken]]. */
function photoPicker(c, form) {
  const fresh = form.querySelector('.photo-new');
  form.photos.onchange = () => {
    fresh.innerHTML = [...form.photos.files].map((file, i) => `<label class="field">Title for ${esc(file.name)}<input data-new-title="${i}" autocomplete="off"></label>`).join('');
  };
  const titles = () => [...form.photos.files].map((_, i) => fresh.querySelector(`[data-new-title="${i}"]`)?.value.trim() || '');
  return { titles, upload: async () => {
    // Every photo is prepared before the first upload, so a file that is not a photo stops the save with nothing sent.
    const blobs = [], taken = [], captions = titles(), added = [];
    for (const file of form.photos.files) {
      const blob = await attachmentBlob(file, L.PHOTO_MAX_EDGE);
      if (blob[1] === 'pdf') throw new Error('Only photos can be added here.');
      blobs.push(blob);
      taken.push(L.exifDetail(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()))); // the EXIF is in the file's first segments
    }
    for (const [i, blob] of blobs.entries()) added.push([await uploadFile(c, blob), captions[i], taken[i]]);
    return added;
  } };
}

/**
 * A weekly report's site photos, as AddWeeklyReportDialog's photo strip: a title for each, take one off, add more.
 * Save rewrites only the report's two photo columns, with the app's "Edited Weekly Report" entry, and points the
 * project's card photo at the newest report photo left (ProjectViewModel.refreshSitePhoto).
 * shortcut: no geo-tag stamp.
 */
function editPhotos(c, report) {
  const refs = L.attachmentList(report.attachedPhotoUrlsJson), details = L.photoDetails(report.photoDetailsJson);
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Site photos</h2>
    <p class="muted small">${esc(report.reportingWeek || '')}</p>
    ${refs.length ? `<ul class="photo-edit">${refs.map((refText, i) => `<li>
      ${L.isPdf(refText) ? fileLink(refText, 'Attached PDF') : L.storagePathOf(refText)
        ? `<a class="thumb" data-file="${esc(refText)}" data-alt="${esc(details[refText]?.title || 'Site photo')}" target="_blank" rel="noopener">${icon('photo_camera')}</a>`
        : `<span class="thumb gone">${icon('photo_camera')}<small>Not uploaded yet</small></span>`}
      <div><label class="field">Title<input data-title="${i}" value="${esc(details[refText]?.title || '')}" autocomplete="off"></label>
        <label class="check"><input type="checkbox" data-drop="${i}">Remove this photo</label></div>
    </li>`).join('')}</ul>` : emptyLine('No photos on this report yet.')}
    ${PHOTO_FIELD}
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn'), picker = photoPicker(c, form);
  const values = () => ({
    titles: Object.fromEntries(refs.map((refText, i) => [refText, form.querySelector(`[data-title="${i}"]`).value.trim()])),
    removed: refs.filter((_, i) => form.querySelector(`[data-drop="${i}"]`).checked),
    newTitles: picker.titles(),
  });
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask('Discard your changes to these photos?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values();
    if (JSON.stringify(f) === initial) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const changes = L.editedPhotos(report, { titles: f.titles, removed: f.removed, added: await picker.upload() });
      const cover = L.latestSitePhoto(c.weekly.map(r => (r.uuid === report.uuid ? { ...r, ...changes } : r)));
      await saveEdits(c, [[report, changes, { actionType: 'Edited Weekly Report', details: `Modified report for ${report.reportingWeek}` }]], 'weekly report', { latestUpdatePhotoUrl: cover });
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  loadFiles(d);
  d.showModal();
}

/**
 * AddWeeklyReportDialog's Week, Crew and Work steps as one form, for a new report or a saved one (`report`), with its
 * photo strip's Add photos and its 24-hour weather (weatherPad): a new report saves all 7 days, an edit the days
 * painted. A saved report's photos are retitled or taken off on the report itself (Edit photos). With an approved bar chart the targets are its plan for the week's last
 * day; they follow the week picked.
 */
function weeklyForm(c, report = null) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form wk-form';
  // A community facility's lines are its bar chart's items, not the three housing lines.
  const facility = L.isCommunityFacility(c.project.projectType);
  const start = report ? L.weeklyStart(report, facility) : { first: L.weekSaturday(today()), lines: L.carriedActuals(c.weekly, facility), ...L.carriedCrew(c.weekly), activities: [{}], issues: [] };
  const opt = (v, label = v, cur = '') => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  // A saved value outside the list stays a choice, so opening and saving does not change it.
  const pick = (choices, cur = '') => (cur && !choices.includes(cur) ? [cur, ...choices] : choices).map(v => opt(v, v, cur)).join('');
  const text = (r, key) => esc(r[key] || ''), had = report ? L.attachmentList(report.attachedPhotoUrlsJson).length : 0;
  const count = r => `<label class="field n">No.<input data-f="count" type="number" min="0" step="1" value="${esc(r.count ?? 1)}"></label>`;
  // Remarks the form has no box for ride along, so an edit keeps them.
  const kept = r => `<input type="hidden" data-f="remarks" value="${text(r, 'remarks')}">`;
  const rowOf = {
    manpower: r => `<label class="field">Designation<input data-f="designation" list="wk-designations" value="${text(r, 'designation')}"></label>${count(r)}${kept(r)}`,
    equipment: r => `<label class="field">Name of equipment<input data-f="description" list="wk-equipment" value="${text(r, 'description')}"></label>${count(r)}
      <label class="field">Status<select data-f="status">${pick(L.EQUIPMENT_STATUSES, r.status)}</select></label>${kept(r)}`,
    activities: r => `<label class="field">From<select data-f="from">${pick(L.ACTIVITY_DAYS, r.from)}</select></label>
      <label class="field">To (optional)<select data-f="to">${opt('', 'Same day')}${pick(L.ACTIVITY_DAYS, r.to)}</select></label>
      <label class="field full">Activity<textarea data-f="description" rows="2">${text(r, 'description')}</textarea></label>
      <label class="field full">Remarks (optional)<input data-f="remarks" value="${text(r, 'remarks')}"></label>`,
    issues: r => `<label class="field full">Issue encountered<textarea data-f="description" rows="2">${text(r, 'description')}</textarea></label>
      <label class="field full">Action taken<textarea data-f="actionTaken" rows="2">${text(r, 'actionTaken')}</textarea></label>
      <label class="field">Action taken by<select data-f="actionBy">${opt('', 'Not set')}${pick(L.ISSUE_ACTION_BY, r.actionBy)}</select></label>${kept(r)}`,
  };
  const row = (kind, r = {}) => `<div class="wk-row">${rowOf[kind](r)}<button type="button" class="icon-btn" data-drop-row aria-label="Remove this row">${icon('close', 'sm')}</button></div>`;
  const list = (kind, title, label) => `<h3>${title}</h3><div class="wk-rows" data-rows="${kind}">${start[kind].map(r => row(kind, r)).join('')}</div>
    <button type="button" class="text-btn wk-add" data-add-row="${kind}">${icon('add_circle', 'sm')}${label}</button>`;
  d.innerHTML = `<form novalidate>
    <h2>${report ? 'Edit weekly report' : 'New weekly report'}</h2>
    <label class="field">First day of the week<input type="date" name="first" value="${esc(start.first)}" required></label>
    <p class="muted small" id="wk-week"></p>
    <h3>Weekly accomplishment</h3>
    <p class="muted small" id="wk-note"></p>
    <p class="muted small" id="wk-abstract" aria-live="polite"></p>
    <div class="wk-rows" id="wk-lines"></div>
    <p class="wk-total" id="wk-total" aria-live="polite"></p>
    ${list('manpower', 'Manpower', 'Add designation')}
    ${list('equipment', 'Equipment', 'Add equipment')}
    ${list('activities', 'Activities of the week', 'Add activity')}
    ${list('issues', 'Issues encountered / action taken', 'Add issue')}
    <h3>Weather</h3>
    <p class="muted small">Pick a condition, then tap or drag over the hours.${report ? '' : ' Every hour is Fair until you change it.'}</p>
    <div class="wx-pad" id="wk-wx"></div>
    <h3>Site photos</h3>
    ${had ? `<p class="muted small">This report has ${plural(had, 'photo')}. Edit photos in its Details retitles or removes them.</p>` : ''}
    ${PHOTO_FIELD}
    <datalist id="wk-designations">${L.MANPOWER_DESIGNATIONS.map(v => opt(v)).join('')}</datalist>
    <datalist id="wk-equipment">${L.EQUIPMENT_NAMES.map(v => opt(v)).join('')}</datalist>
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${report && L.canDeleteReport(s.claims) ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete report</button>` : ''}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.actions .btn'), picker = photoPicker(c, form);
  const box = d.querySelector('#wk-lines'), pad = weatherPad(d.querySelector('#wk-wx'), report);
  let lines = [];
  const rowsOf = kind => [...form.querySelectorAll(`[data-rows="${kind}"] .wk-row`)].map(r => Object.fromEntries([...r.querySelectorAll('[data-f]')].map(i => [i.dataset.f, i.value])));
  const typed = () => [...box.querySelectorAll('[data-line]')].map((el, k) => ({ name: lines[k].name, target: el.querySelector('[data-target]').value, actual: el.querySelector('[data-actual]').value }));
  const values = () => {
    const now = typed();
    return { first: form.first.value, lines: lines.map((l, k) => ({ name: l.name, weightPct: l.weightPct, ...now[k] })),
      manpower: rowsOf('manpower'), equipment: rowsOf('equipment'), activities: rowsOf('activities'), issues: rowsOf('issues'), photos: picker.titles(), weather: pad.days(!report) };
  };
  const total = () => {
    const t = L.weeklyTotals(values().lines);
    d.querySelector('#wk-total').textContent = `Overall: target ${pct(t.target)}, actual ${pct(t.actual)}, variance ${signedPct(t.actual - t.target)}`;
  };
  const abstracts = c.of('project_abstracts');
  let own = null; // the Actual % typed before a week with an abstract took the boxes over: they come back in a week without one
  // The lines follow the week: with a chart their targets are its plan for the week's last day. What was typed stays.
  // The latest abstract on or before the week's last day (Actual Accomplishment tab) is its actual. A figure that is
  // automatic has no box: it rides in a hidden input, so the rest of the form reads it as it reads a typed one.
  const drawLines = () => {
    if (!form.first.value) return;
    const label = L.weekLabel(form.first.value), prev = !box.children.length ? start.lines : typed().map((t, k) => (own ? { ...t, actual: own[k] } : t));
    const abstract = L.abstractForWeek(abstracts, label);
    pad.draw(label);
    lines = L.weeklyLines(c.project, c.documents, L.weekDays(label)[6], abstract);
    // By name: a facility's lines are its abstract's works (the chart's items before the first abstract), which can change with the week.
    const was = lines.map(l => prev.find(p => p.name === l.name) ?? {});
    const charted = lines[0]?.targetPct != null;
    // A facility's works carry their own actual; an abstract with no works to read leaves the actuals typed.
    const filed = !abstract ? null : !facility ? L.abstractLineActuals(abstract) : lines[0]?.actual != null ? lines.map(l => l.actual) : null;
    own = filed ? lines.map((_, k) => was[k].actual ?? '') : null;
    d.querySelector('#wk-abstract').textContent = filed ? L.abstractWeekNote(abstract) : '';
    d.querySelector('#wk-week').textContent = label;
    d.querySelector('#wk-note').textContent = charted ? 'Targets are the approved bar chart\'s plan for the last day of this week.'
      : lines.some(l => l.weightPct > 0) ? 'No bar chart yet: type each target.' : 'This project has no scope of works yet, so the overall figures stay at 0%.';
    const automatic = (name, value) => `<input type="hidden" data-${name} value="${esc(value)}">`;
    box.innerHTML = lines.map((l, k) => `<fieldset class="wk-row" data-line${charted && filed ? ' hidden' : ''}><legend>${esc(l.name)} (${pct(l.weightPct)})</legend>
      ${charted ? automatic('target', l.targetPct.toFixed(2)) : `<label class="field">Target %<input data-target inputmode="decimal" placeholder="0.00" value="${esc(was[k]?.target ?? '')}"></label>`}
      ${filed ? automatic('actual', filed[k]) : `<label class="field">Actual %<input data-actual inputmode="decimal" placeholder="0.00" value="${esc(was[k]?.actual ?? '')}"></label>`}</fieldset>`).join('');
    total();
  };
  form.first.onchange = drawLines;
  box.oninput = total;
  form.onclick = e => {
    const kind = e.target.closest('[data-add-row]')?.dataset.addRow;
    if (kind) {
      const rows = form.querySelector(`[data-rows="${kind}"]`);
      rows.insertAdjacentHTML('beforeend', row(kind));
      rows.lastElementChild.querySelector('[data-f]').focus();
    }
    e.target.closest('[data-drop-row]')?.closest('.wk-row').remove();
  };
  drawLines();
  // The abstract a saved report's week takes changed its actuals on opening: Save stores them though nothing was typed.
  const refiled = Boolean(report) && typed().some(t => t.actual !== (start.lines.find(s => s.name === t.name)?.actual ?? ''));
  const initial = JSON.stringify(values());
  const done = () => { pad.off(); d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask(report ? 'Discard your changes to this weekly report?' : 'Discard this new weekly report?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), errors = L.weeklyErrors(f);
    if (errors.length) { showErrors(err, errors); return; }
    if (report && !refiled && JSON.stringify(f) === initial) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const photos = await picker.upload();
      if (report) {
        const edit = L.editedWeeklyReport(report, f, c.project, c.weekly, abstracts, photos);
        await saveEdits(c, [[report, edit.changes, edit.audit]], 'weekly report', edit.projectFields);
      } else {
        const added = L.newWeeklyReport(f, c.project, s.profile.name || s.user.email, c.weekly, abstracts, photos);
        await addRecords(c, [[added.build, added.audit]], added.projectFields);
      }
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  // deleteWeeklyReport: the project's site photo becomes the newest left on the other reports.
  if (report) bindDelete(d, `Delete the weekly report for ${report.reportingWeek}? This cannot be undone.`, () => saveEdits(c, [[report, null, L.deletedWeeklyAudit(report)]], 'weekly report',
    { latestUpdatePhotoUrl: L.latestSitePhoto(c.weekly.filter(r => r.uuid !== report.uuid)) }));
  document.body.append(named(d));
  d.showModal();
}

/** A new record (`build` gets its ids and stamps) and its audit entry in one write, with the project's assignedUids. */
const addRecord = (c, build, entry) => addRecords(c, [[build, entry]]);

/**
 * addRecord for several records that must be added together (`items`: [build, audit entry or entries] each), all or
 * none; `projectFields` are saved on the project with them (saveProject).
 */
async function addRecords(c, items, projectFields = null) {
  const uid = s.user.uid;
  await runTransaction(db, async t => {
    const project = await t.get(doc(db, 'projects', c.page.id)), now = Date.now();
    const ids = () => ({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids: project.get('assignedUids') ?? [], uid, now });
    for (const [build, entry] of items) {
      const audits = [entry].flat().map(e => L.auditRecord({ ...ids(), user: s.profile.name || s.user.email, ...e }));
      for (const record of [build(ids()), ...audits]) t.set(doc(db, 'records', record.uuid), record);
    }
    saveProject(t, project, projectFields, uid, now);
  });
}

/** In a transaction: `fields` that differ from the project's are saved on it, one revision up, the way a phone uploads a project change. */
function saveProject(t, project, fields, uid, now) {
  if (fields && Object.entries(fields).some(([key, value]) => (project.get(key) ?? '') !== value)) {
    t.update(project.ref, { ...fields, revision: (Number(project.get('revision')) || 1) + 1, updatedAt: now, updatedByUid: uid });
  }
}

/**
 * Writes a record edit (`changes` merged into its data) and its audit log entry in one transaction, the way RecordSync
 * uploads: revision + 1, this edit's time and editor, the project's assignedUids. It refuses when the record changed
 * since the form opened. `noun` names the record in those messages.
 */
const saveEdit = (c, rec, changes, noun, entry) => saveEdits(c, [[rec, changes, entry]], noun);

/**
 * saveEdit for several records that must change together (`edits`: [record, changes, audit entry] each; null changes
 * delete it; the entry may be several, or null to log nothing, where the phone logs nothing), all or none. `projectFields`, when they differ from the project's, are saved on it in the same
 * transaction, one revision up, the way a phone uploads a project change.
 */
async function saveEdits(c, edits, noun, projectFields = null) {
  const uid = s.user.uid;
  await runTransaction(db, async t => {
    const [project, ...stored] = await Promise.all([t.get(doc(db, 'projects', c.page.id)), ...edits.map(([rec]) => t.get(doc(db, 'records', rec.uuid)))]);
    const now = Date.now();
    edits.forEach(([rec, changes, entry], i) => {
      const was = stored[i];
      if (!was.exists() || was.get('isDeleted') === true) throw new Error(`This ${noun} was deleted on another device.`);
      if (was.get('revision') !== rec.revision || was.get('updatedAt') !== rec.updatedAt) {
        throw new Error(`This ${noun} was just changed on another device. Close this form and edit it again.`);
      }
      const assignedUids = project.get('assignedUids') ?? was.get('assignedUids') ?? [];
      t.update(was.ref, changes ? L.editedRecord(was.data(), changes, { uid, now, assignedUids }) : L.deletedRecord(was.data(), { uid, now, assignedUids }));
      for (const e of [entry].flat().filter(Boolean)) {
        const audit = L.auditRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now, user: s.profile.name || s.user.email, ...e });
        t.set(doc(db, 'records', audit.uuid), audit);
      }
    });
    saveProject(t, project, projectFields, uid, now);
  });
}

/**
 * AddWeeklyReportDialog's 24-hour weather inside the weekly report form, drawn into `host`: pick a condition, then tap
 * or drag over hours, or take "Whole day" or a preset. `report` is the saved report being edited, if any. `draw(week)`
 * shows the 7 days of that week's label; `days(all)` are the days to save as { date, hours }, the ones painted or,
 * with `all`, every day shown; `off()` lets go of the window's listener.
 */
function weatherPad(host, report) {
  const stored = Array.isArray(report?._weather) ? report._weather : [], painted = new Map(); // date -> its hours, once painted
  let days = [], brush = 'RAINY';
  const label = Object.fromEntries(P.WEATHER.map(([k, l]) => [k, L.shownWord(l)]));
  const colour = Object.fromEntries(P.WEATHER.map(([k, , hex]) => [k, hex]));
  const hourName = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const cell = (di, h) => `<button type="button" class="wx-h" data-d="${di}" data-h="${h}" style="background:${colour[days[di].hours[h]]}"
    aria-label="${esc(hourName(h))}: ${esc(label[days[di].hours[h]])}">${h % 12 || 12}</button>`;
  const draw = week => {
    days = L.weatherForm({ reportingWeek: week, _weather: stored }).map(d => (painted.has(d.date) ? { ...d, hours: painted.get(d.date) } : d));
    host.innerHTML = `<div class="seg wx-brush" role="group" aria-label="Condition">${L.WEATHER_KEYS.map(k =>
      `<button type="button" data-brush="${k}" aria-pressed="${k === brush}"><i style="background:${colour[k]}"></i>${esc(label[k])}</button>`).join('')}</div>
    ${days.map((day, di) => {
      const t = new Date(`${day.date}T00:00:00Z`), fmt = o => t.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
      return `<fieldset class="wx-row"><legend>${fmt({ weekday: 'short' })}, ${fmt({ month: 'short', day: '2-digit' })}${!report || day.logged || painted.has(day.date) ? '' : ' <span class="muted">(no log yet)</span>'}
        <button type="button" class="text-btn" data-all="${di}">Whole day</button>
        <select data-preset="${di}" aria-label="Preset for this day"><option value="">Preset…</option>${L.WEATHER_PRESETS.map(([name], i) => `<option value="${i}">${esc(name)}</option>`).join('')}</select></legend>
        <div class="wx-hours"><span class="muted">AM</span>${Array.from({ length: 12 }, (_, h) => cell(di, h)).join('')}
        <span class="muted">PM</span>${Array.from({ length: 12 }, (_, h) => cell(di, h + 12)).join('')}</div></fieldset>`;
    }).join('')}`;
  };
  const paint = (di, hours, as = () => brush) => {
    const day = days[di];
    // A day with no log shows as Fair here but stays blank on the chart until it is saved, so painting it Fair is a change too.
    if (!day.logged) painted.set(day.date, day.hours);
    for (const h of hours) {
      const k = as(h);
      if (day.hours[h] === k) continue;
      day.hours[h] = k; painted.set(day.date, day.hours);
      const b = host.querySelector(`[data-d="${di}"][data-h="${h}"]`);
      b.style.background = colour[k]; b.setAttribute('aria-label', `${hourName(h)}: ${label[k]}`);
    }
  };
  host.addEventListener('change', e => {
    const sel = e.target.closest('[data-preset]');
    if (!sel || sel.value === '') return;
    const [, hours] = L.WEATHER_PRESETS[Number(sel.value)];
    paint(Number(sel.dataset.preset), [...Array(24).keys()], h => hours[h]);
    sel.value = '';
  });
  // A mouse or pen paints from pointer down and drags; a finger paints on tap, so it can still scroll the form.
  let dragging = null, pressed = false; // dragging: the last hour painted, {di, h}
  host.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b?.dataset.brush) { brush = b.dataset.brush; host.querySelectorAll('[data-brush]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    else if (b?.dataset.all !== undefined) paint(Number(b.dataset.all), [...Array(24).keys()]);
    else if (b?.dataset.h !== undefined && !pressed) paint(Number(b.dataset.d), [Number(b.dataset.h)]); // a tap or the keyboard
    pressed = false;
  });
  const under = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.wx-h');
  host.addEventListener('pointerdown', e => {
    const b = under(e);
    if (!b || e.pointerType === 'touch') return;
    pressed = true; e.preventDefault();
    dragging = { di: Number(b.dataset.d), h: Number(b.dataset.h) };
    paint(dragging.di, [dragging.h]);
  });
  // Pointer events skip cells when the pointer moves fast, so fill every hour between the last one and this one.
  host.addEventListener('pointermove', e => {
    const b = dragging && under(e);
    if (!b) return;
    const di = Number(b.dataset.d), h = Number(b.dataset.h);
    const from = di === dragging.di ? Math.min(h, dragging.h) : h, to = di === dragging.di ? Math.max(h, dragging.h) : h;
    paint(di, Array.from({ length: to - from + 1 }, (_, i) => from + i));
    dragging = { di, h };
  });
  const up = () => { dragging = null; };
  addEventListener('pointerup', up);
  return { draw, days: all => days.filter(d => all || painted.has(d.date)).map(d => ({ date: d.date, hours: d.hours })), off: () => removeEventListener('pointerup', up) };
}

/** MainActivity's addProjectIssue: a new issue logged by this account, and ProjectViewModel's audit entry, in one batch. */
async function addIssue(c, f) {
  const uid = s.user.uid, now = Date.now();
  const project = await getDoc(doc(db, 'projects', c.page.id));
  const assignedUids = project.get('assignedUids') ?? [];
  const user = s.profile.name || s.user.email;
  const issue = L.newIssueRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now, loggedBy: user }, f);
  const audit = L.auditRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now, user, ...L.newIssueAudit(f) });
  const batch = writeBatch(db);
  batch.set(doc(db, 'records', issue.uuid), issue);
  batch.set(doc(db, 'records', audit.uuid), audit);
  await batch.commit();
}

/**
 * AddPaymentDialog for a new billing or, with `old`, an edit of that one: the same fields, choices and checks, a live
 * gross / retention / net. Save writes a new billing with its share and balance, or the edit with the later balances
 * it moves, each with the app's audit entry.
 */
function billingForm(c, old = null, request = null) {
  // An edited billing keeps its type and retention as choices, whatever the project type is now.
  const housing = /housing/i.test(c.project.projectType || '') || Boolean(old?.billingType && !L.isAdvance(old)) || L.HOUSING_BILLING_TYPES.includes(request?.billingType);
  const types = !old?.billingType || L.HOUSING_BILLING_TYPES.includes(old.billingType) ? L.HOUSING_BILLING_TYPES : [old.billingType, ...L.HOUSING_BILLING_TYPES];
  // A community facility deducts recoupment, VAT and withholding too, worked out from the gross; a new one holds 10%.
  const facility = !housing && L.isCommunityFacility(c.project.projectType);
  // Its first billing is the 15% advance payment; the choice stays until one is saved. What is left of it caps the recoupment.
  const canAdvance = facility && !old && !c.advances.length, left = L.advanceLeft(c.advances, c.payments, old);
  const oldRetention = old ? Number(old.retentionPct) || 0 : facility ? 10 : 0, retentions = L.RETENTIONS.includes(oldRetention) ? L.RETENTIONS : [...L.RETENTIONS, oldRetention];
  const money = v => (Number(v) > 0 ? Number(v).toFixed(2) : '');
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  const opt = (v, label = v, cur = '') => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
  d.innerHTML = `<form novalidate>
    <h2>${old ? 'Edit billing' : request ? 'Mark the billing request billed' : 'Add billing / disbursement voucher'}</h2>
    ${request ? `<p class="muted small">Requested ${esc(L.displayDate(request.dateRequested))}: ${esc(L.billingRequestText(request))}. It counts in the Status of billing once saved with its DV No. and scanned DV form.</p>` : ''}
    <label class="field">Billing name (optional)<input name="name" value="${esc(old?.name || '')}" placeholder="e.g. 3rd Progress Billing" autocomplete="off"></label>
    <label class="field">DV No. (Disbursement Voucher${request ? '' : '; optional'})<input name="dvNo" value="${esc(old?.dvNo || '')}" placeholder="e.g. DV-2026-08-0199" autocomplete="off"></label>
    <label class="field">Date<input type="date" name="date" value="${esc(old ? old.date || '' : today())}" required></label>
    <label class="field">Period covered (optional)<input name="periodCovered" value="${esc(old ? old.periodCovered || '' : L.monthPeriod(today()))}" autocomplete="off"></label>
    ${housing ? `<label class="field">Billed for<select name="billingType">${opt('', 'Other')}${types.map(t => opt(t, t, old?.billingType)).join('')}</select></label>` : ''}
    <label class="field" data-by-unit style="display:none">Number of lots<input name="units" value="${esc(Number(old?.units) > 0 ? String(old.units) : '')}" inputmode="numeric" autocomplete="off"></label>
    <label class="field" data-by-unit style="display:none">Amount per lot (₱)<input name="unitPrice" value="${money(old?.unitPrice)}" inputmode="decimal" autocomplete="off"></label>
    <label class="field" data-gross>Gross amount (₱)<input name="grossAmount" value="${money(old?.grossAmount)}" inputmode="decimal" placeholder="e.g. 15000000" autocomplete="off"></label>
    ${canAdvance ? `<label class="field">Billed for<select name="billingType">${opt(L.ADVANCE_PAYMENT, 'Advance payment (15%)', c.payments.length ? '' : L.ADVANCE_PAYMENT)}${opt('', 'Progress billing', c.payments.length ? '' : L.ADVANCE_PAYMENT)}</select></label>`
      : old && L.isAdvance(old) ? `<input type="hidden" name="billingType" value="${L.ADVANCE_PAYMENT}">` : ''}
    <label class="field" data-progress>Retention<select name="retentionPct">${retentions.map(r => opt(String(r), r ? `${r}%` : 'None', String(oldRetention))).join('')}</select></label>
    ${facility ? L.FACILITY_DEDUCTIONS.map(([k, label]) => `<label class="field" data-progress>${label} (₱)<input name="${k}" value="${money(old?.[k])}" inputmode="decimal" autocomplete="off"></label>`).join('') : ''}
    <div class="billing-preview" aria-live="polite"></div>
    ${fileField('fileUrl', 'Scanned DV', old?.fileUrl)}
    <div class="form-foot"><div class="error" role="alert"></div>
    <div class="actions">${old ? `<button type="button" class="text-btn danger" data-delete>${icon('delete', 'sm')}Delete billing</button>` : ''}<button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">${old ? 'Save changes' : 'Save billing'}</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  const values = () => ({ billingType: '', ...textFields(form) });
  // Picking a housing type starts its amount from the latest billing of that type.
  const lastPrice = type => [...c.payments].reverse().find(p => p.billingType === type && Number(p.unitPrice) > 0)?.unitPrice;
  const showType = () => {
    // The advance payment is billed by its amount, like a billing with no type.
    const type = L.isAdvance(values()) ? '' : values().billingType, unit = L.billingUnitName(type), byAmount = L.billedByAmount(type);
    // .field sets its own display, so the hidden attribute would not hide it.
    const [units, price] = d.querySelectorAll('[data-by-unit]');
    units.style.display = type && !byAmount ? '' : 'none';
    price.style.display = type ? '' : 'none';
    d.querySelector('[data-gross]').style.display = type && !byAmount ? 'none' : '';
    units.firstChild.textContent = `Number of ${unit}s`;
    price.firstChild.textContent = `Amount per ${unit} (₱)`;
  };
  const onType = () => {
    showType();
    const type = values().billingType;
    // Land development starts from its contract amount per lot, so its lots come out as on the abstract.
    const last = lastPrice(type) ?? (L.billedByAmount(type) && L.partAmounts(c.project, c.documents, form.date.value)[1] / L.abstractUnits(c.project, L.lotSummary(c.records).saleable));
    form.unitPrice.value = last ? Number(last).toFixed(2) : '';
  };
  const preview = () => {
    const f = values(), gross = L.billingGross(f), r = Number(f.retentionPct) || 0, lots = L.billedByAmount(f.billingType) ? L.billedUnits({ grossAmount: gross, unitPrice: L.parseAmount(f.unitPrice) }) : 0;
    const cut = Object.fromEntries(L.FACILITY_DEDUCTIONS.map(([k]) => [k, L.parseAmount(f[k]) ?? 0]));
    // Recoupment stops once the advance is paid back.
    const after = left == null ? null : Math.round((left - cut.recoupmentAmount) * 100) / 100;
    const note = L.isAdvance(f) ? 'Paid in full and not counted as work billed: the billings after it recoup it.'
      : after == null ? '' : left === 0 ? 'The advance payment is fully recouped: nothing left to recoup.'
        : after <= 0 ? 'This billing finishes recouping the advance payment.' : `Advance left to recoup after this: ${L.formatPhp(after)}`;
    d.querySelector('.billing-preview').innerHTML = gross > 0
      ? `${lots ? kv('Lots', String(lots)) : ''}${L.isAdvance(f) ? kv('Net amount', L.formatPhp(gross))
        : `${kv('Gross amount', L.formatPhp(gross))}${r ? kv(`Retention (${r}%)`, L.formatPhp(L.pctOf(gross, r))) : ''}${L.FACILITY_DEDUCTIONS.map(([k, label]) => (cut[k] ? kv(label, L.formatPhp(cut[k])) : '')).join('')}${kv('Net amount', L.formatPhp(L.paidAmount({ grossAmount: gross, retentionPct: r, ...cut })))}`}${note ? `<p class="muted small">${esc(note)}</p>` : ''}` : '';
  };
  // The advance has no retention or deductions; it starts at 15% of the original contract.
  const showKind = () => d.querySelectorAll('[data-progress]').forEach(el => { el.style.display = L.isAdvance(values()) ? 'none' : ''; });
  if (canAdvance) form.billingType.onchange = () => {
    showKind();
    form.grossAmount.value = L.isAdvance(values()) ? L.advanceAmount(c.project).toFixed(2) : '';
    form.grossAmount.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // Typing the gross fills the deductions; each can then be changed to match the official billing.
  if (facility) form.grossAmount.addEventListener('input', () => {
    const gross = L.billingGross(values()), cut = L.facilityDeductions(gross, left);
    for (const [k] of L.FACILITY_DEDUCTIONS) form[k].value = gross > 0 ? cut[k].toFixed(2) : '';
  });
  if (housing) form.billingType.onchange = () => { onType(); preview(); };
  form.oninput = preview;
  if (old) { showType(); preview(); }
  if (canAdvance && L.isAdvance(values())) form.billingType.onchange();
  if (old && L.isAdvance(old)) showKind();
  // An advance or progress billing request picks that kind, while the advance is still to be saved.
  if (request && !housing && canAdvance) {
    form.billingType.value = L.isAdvance(request) ? L.ADVANCE_PAYMENT : '';
    form.billingType.onchange();
  } else if (request && housing) {
    form.billingType.value = request.billingType;
    onType();
    form.units.value = String(Number(request.units) || '');
    // Land development is billed by the amount: the lots requested at the amount per lot.
    const price = L.parseAmount(form.unitPrice.value);
    if (L.billedByAmount(request.billingType) && price) form.grossAmount.value = (Math.round((Number(request.units) || 0) * price * 100) / 100).toFixed(2);
    preview();
  }
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => ((JSON.stringify(values()) === initial && !hasPicked(form)) || await ask(old ? 'Discard your changes to this billing?' : 'Discard this new billing?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  const failed = x => { err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.'); };
  const del = d.querySelector('[data-delete]');
  if (del) del.onclick = async () => {
    const edits = L.deletedBillingEdits(c.payments, old, c.cost), later = edits.length - 1;
    if (!await askDanger(`Delete "${old.name || 'this billing'}"? This cannot be undone.${later ? ` The balance of ${plural(later, 'later billing')} will be recalculated.` : ''}`, 'Delete billing')) return;
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then delete again.'; return; }
    del.disabled = save.disabled = true; err.textContent = '';
    try {
      await saveEdits(c, edits.map(([p, changes]) => [p, changes, changes ? L.editedPaymentAudit({ ...p, ...changes }) : L.deletedPaymentAudit(p)]), 'billing');
      done();
    } catch (x) { failed(x); del.disabled = save.disabled = false; }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const f = values(), errors = [...L.billingErrors(f), ...(request ? L.billedRequestErrors(f, Boolean(form.fileUrl.files[0])) : [])];
    if (errors.length) { showErrors(err, errors); return; }
    if (old && JSON.stringify(f) === initial && !hasPicked(form)) { done(); return; }
    const abstracts = c.of('project_abstracts'), ahead = L.billingAheadErrors(c.project, c.documents, c.payments, c.weekly, f, old, abstracts);
    if (ahead.length) { showErrors(err, [...ahead, `${abstracts.length ? 'Upload the newer abstract first' : 'Save the newer weekly report first'}, or lower this billing.`]); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      const refs = await uploadPicked(c, form);
      // Each billing saved gets its own entry, as MoneySection sends each one to updateProjectPayment; the scan goes on the edited one.
      await (old ? saveEdits(c, L.editedBillings(c.payments, old, f, c.cost).map(([p, changes]) => [p, p === old ? { ...changes, ...refs } : changes, L.editedPaymentAudit({ ...p, ...changes })]), 'billing')
        : addBilling(c, { ...f, ...refs }, request));
      done(); savedNote();
    } catch (x) { failed(x); save.disabled = false; }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * ProjectViewModel.addProjectPayment: the billing and its audit entry, against the billings shown now. The project's
 * billingStamp names the last billing added here; when another one was added since this page read the project, the
 * check above it and the saved balance would leave that one out, so the save is refused. A billing from a `request`
 * (a request for billing) also saves the request with this billing's uuid, as the phone's MoneySection does.
 */
async function addBilling(c, f, request = null) {
  const uid = s.user.uid;
  await runTransaction(db, async t => {
    const [project, asked] = await Promise.all([t.get(doc(db, 'projects', c.page.id)), request && t.get(doc(db, 'records', request.uuid))]), now = Date.now();
    if ((project.get('billingStamp') ?? '') !== (c.project.billingStamp ?? '')) throw new Error('Another billing was just added. Close this form and add this one again.');
    if (asked && (!asked.exists() || asked.get('isDeleted') === true || asked.get('revision') !== request.revision || asked.get('updatedAt') !== request.updatedAt)) {
      throw new Error('This billing request was just changed on another device. Close this form and try again.');
    }
    const assignedUids = project.get('assignedUids') ?? [];
    const payment = L.newPaymentRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now }, f, c.payments, c.cost);
    const audit = L.auditRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now, user: s.profile.name || s.user.email, ...L.newPaymentAudit(payment) });
    t.set(doc(db, 'records', payment.uuid), payment);
    t.set(doc(db, 'records', audit.uuid), audit);
    if (asked) {
      t.update(asked.ref, L.editedRecord(asked.data(), { paymentUuid: payment.uuid }, { uid, now, assignedUids }));
      const logged = L.auditRecord({ uuid: crypto.randomUUID(), projectUuid: c.page.id, assignedUids, uid, now, user: s.profile.name || s.user.email, ...L.requestAudit(request) });
      t.set(doc(db, 'records', logged.uuid), logged);
    }
    // updatedByUid too: the rules refuse a project write still carrying the duplicate guard's.
    t.update(project.ref, { billingStamp: payment.uuid, updatedByUid: uid });
  });
}

/** PhotoGalleryTab: one album per reporting week, in report order. */
function photosView({ weekly, project }) {
  const editable = L.canEdit(project, s.user.uid, s.claims);
  const albums = weekly.map(r => [r, L.attachmentList(r.attachedPhotoUrlsJson)]).filter(([, p]) => p.length);
  const total = albums.reduce((t, [, p]) => t + p.length, 0);
  if (!total) return `<div class="card empty">${icon('photo_library')}<p>No site update photos uploaded yet</p><small>Update photos attached to weekly reports will appear here.</small></div>`;
  return `<h2 class="list-title">Project update photo gallery (${plural(total, 'photo')})</h2><div id="missing-photos"></div>${albums.map(([r, refs]) => `
    <section class="card section album"><div class="section-head">${icon('photo_library')}<h2>${esc(r.reportingWeek)} · ${plural(refs.length, 'photo')}</h2>${editable ? photosButton(r, refs.length) : ''}</div>
      <p class="muted">By ${esc(r.submittedByStaff || '-')}</p>${photoGrid(refs, L.photoDetails(r.photoDetailsJson))}</section>`).join('')}`;
}

/**
 * Photos: names the weekly reports that list a photo Storage cannot give, once every photo's address is known
 * (the gallery asks for each anyway). An editor opens the report's photos from here to take it off and add it again.
 */
async function loadMissingPhotos(c) {
  const box = document.getElementById('missing-photos');
  if (!box) return;
  const refs = [...new Set(c.weekly.flatMap(r => L.attachmentList(r.attachedPhotoUrlsJson)))].filter(L.storagePathOf);
  const urls = await Promise.all(refs.map(photoUrl));
  const rows = L.missingPhotos(c.weekly, new Set(refs.filter((_, i) => !urls[i])));
  if (!rows.length || !box.isConnected) return;
  const total = rows.reduce((t, x) => t + x.count, 0), editable = L.canEdit(c.project, s.user.uid, s.claims);
  box.innerHTML = `<div class="alert warning missing-photos" role="status">${icon('warning', 'sm')}<div>
    <b>${plural(total, 'photo')} on ${plural(rows.length, 'weekly report')} ${total === 1 ? 'is' : 'are'} not in the cloud, or this account cannot open ${total === 1 ? 'it' : 'them'}.</b>
    <ul>${rows.map(({ report, count }) => `<li>${esc(report.reportingWeek)} · ${plural(count, 'photo')}${editable ? photosButton(report, count) : ''}</li>`).join('')}</ul>
    ${editable ? '<p>To put a photo back, open Edit photos, tick Remove on the one marked Not available, and add it again. One a phone has not sent yet comes back by itself when that phone syncs.</p>' : ''}
  </div></div>`;
  box.querySelectorAll('[data-edit-photos]').forEach(b => { b.onclick = () => editPhotos(c, c.weekly.find(x => x.uuid === b.dataset.editPhotos)); });
}

/* ---------- Actual Accomplishment (ActualSection): the uploaded abstracts of the actual work, every pay item as in Excel ---------- */

/** The project's abstracts newest first, one per "As of" date (the last saved when two devices filed the same date), and the one the page shows. */
function abstractsOf(c) {
  const list = c.of('project_abstracts').sort((a, b) => (a.asOf < b.asOf ? 1 : a.asOf > b.asOf ? -1 : b.updatedAt - a.updatedAt))
    .filter((a, i, all) => all.findIndex(x => x.asOf === a.asOf) === i);
  return { list, shown: list.find(a => a.asOf === c.page.sub) || list[0] };
}

/**
 * What this browser keeps for the open project and account, as text: "abstract-draft", the New abstract form left
 * unfinished (L.nextAbstractDraft), and "abstract-undo", what the last saved abstract replaced (L.abstractUndo).
 * null with none, and where the browser keeps nothing (a private window): then there is no draft and no Undo.
 */
const keptName = (c, what) => `nha.${what}.${s.user.uid}.${c.page.id}`;
const kept = (c, what) => { try { return localStorage.getItem(keptName(c, what)); } catch { return null; } };
const keep = (c, what, value) => { try { if (value == null) localStorage.removeItem(keptName(c, what)); else localStorage.setItem(keptName(c, what), JSON.stringify(value)); } catch { /* nothing is kept */ } };

/** The tab's Weekly | Monthly switch, shown once the project has an abstract; each side is an address. The full sidebar has the two as links instead (drawSide). */
const abstractSwitch = monthly => `<div class="chips views in-side" role="group" aria-label="Show">${['Weekly', 'Monthly'].map(x => `<button data-abstracts="${x}" aria-pressed="${(x === 'Monthly') === monthly}">${x}</button>`).join('')}</div>`;

/** An abstract's Target / Actual / +/- table (L.abstractStanding). With a bar chart the target is headed as the plan of the abstract's day, so it is not read as the header's plan for today. */
function standingTable(c, abstract, caption = '') {
  const figure = v => (v == null ? '-' : pct(v)), planned = L.plannedTarget(c.project, c.documents, abstract.asOf) != null;
  return `<div class="scroll"><table class="grid-table apa-standing">${caption ? `<caption>${caption}</caption>` : ''}<thead><tr><td></td><th class="num">${planned ? `Plan on ${esc(L.displayDate(abstract.asOf)).replace(' ', '&nbsp;')}` : 'Target'}</th><th class="num">Actual</th><th class="num">+/-</th></tr></thead>
    <tbody>${L.abstractStanding(c.project, c.documents, abstract).map(r => `<tr><th scope="row">${esc(r.name)}</th><td class="num">${figure(r.target)}</td><td class="num">${figure(r.actual)}</td><td class="num">${L.standingDiffText(r.diff)}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">${planned ? '' : 'Target: the project\'s target; it has no approved bar chart. '}${figuresHelp()}</p>`;
}

/** The abstract's to date in the billing abstract's lots and units (L.unitsStanding): on screen only, so no-print. */
function unitsTable(c, abstract, list) {
  const rows = L.unitsStanding(abstract, list, c.payments, L.abstractUnits(c.project, L.lotSummary(c.records).saleable));
  if (!rows.length) return '';
  const q = v => `<td class="num">${L.quantityText(v)}</td>`, latest = abstract.asOf === L.latestAbstract(list)?.asOf;
  return `<div class="no-print"><div class="scroll"><table class="grid-table apa-standing"><caption>In lots and units</caption><thead><tr><td></td><th class="num">Contract</th><th class="num">Done to date</th><th class="num">Billed</th><th class="num">Can still bill</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th scope="row">${esc(r.name)}</th><td class="num">${L.quantityText(r.contract)} ${r.unit}</td>${q(r.done)}${q(r.billed)}${q(r.canBill)}</tr>`).join('')}</tbody></table></div>
    <p class="muted small">At the billing abstract's unit costs (each line's amount ÷ ${L.quantityText(rows[0].contract)}). Billed: ${latest ? 'every saved billing' : `the billings dated up to ${esc(L.displayDate(abstract.asOf))}`}. Not printed.</p></div>`;
}

/**
 * `#/p/<id>/actual/monthly[/<date>]`: the abstract of a month as of that date (today without one), computed from the
 * filed ones and never saved (L.monthlyAbstract). It has no Upload, New abstract, Print billing abstract or Delete.
 */
function monthlyAbstractBody(c) {
  const date = c.page.sub === 'monthly' ? today() : c.page.sub.slice('monthly/'.length), [card, items] = monthlySheet(c, date);
  return `${abstractSwitch(true)}<div class="stack">
    <section class="card section">${apaHead('monthly-as-of', `<input type="date" id="monthly-as-of" value="${esc(date)}">`)}<div id="monthly-sheet">${card}</div></section>
    <div class="stack" id="monthly-items">${items}</div></div>`;
}

/** The heading row of the tab's card: "As of" and the control that picks the date, then the view's buttons at the right, so nothing sits loose above the card. */
const apaHead = (id, control, actions = '') => `<div class="section-head apa-head">${icon('assignment')}<h2><label for="${id}">As of</label></h2>${control}${actions}</div>`;

/**
 * What is under the Monthly view's date, as [inside its card, under the card]: why that date has no abstract, or its
 * standing with the two it was made from and Print abstract in one closing row, then every pay item.
 */
function monthlySheet(c, date) {
  const { abstract, to, from, error } = L.monthlyAbstract(c.of('project_abstracts'), date);
  return error ? [`<p class="error">${esc(error)}</p>`, ''] : [`<div class="apa-pair"><div>${standingTable(c, abstract)}</div></div>
      <div class="apa-foot"><p class="muted small">${esc(L.monthlyAbstractNote(to, from))}</p>
        <a class="text-btn" href="#/p/${esc(c.page.id)}/print/monthly-${esc(date)}">${icon('print', 'sm')}Print abstract</a></div>`,
    P.abstractItemsHtml(L.abstractRows(abstract.rowsJson))];
}

/**
 * `#/p/<id>/actual[/<as-of date>]`: the abstract of that date, the latest without one: its target, actual and
 * advance/slippage by line (L.abstractStanding), then every pay item (P.abstractItemsHtml). Two sheets print from
 * it, for anyone who can open the tab: Print abstract, the detailed one of the actual work (drawActualAbstractPrint),
 * and Print billing abstract, the billing format made from it (drawAbstractPrint).
 */
function actualBody(c) {
  const { list, shown } = abstractsOf(c), editable = L.canEdit(c.project, s.user.uid, s.claims);
  const upload = editable ? `<button class="${list.length ? 'text-btn' : 'btn'}" id="abstract-upload">${icon('upload_file', 'sm')}Upload abstract (Excel)</button><input type="file" accept=".xlsx" id="abstract-file" hidden>` : '';
  const undo = editable && L.abstractUndoEdit(kept(c, 'abstract-undo'), c.of('project_abstracts')) ? `<button class="text-btn" id="abstract-undo">${icon('history', 'sm')}Undo last save</button>` : '';
  const note = `<p class="muted small" id="abstract-note" role="status">${esc(c.page.note || '')}</p>`;
  if (c.page.sub === 'new' && editable && list.length) return nextAbstractBody(c);
  if (/^monthly(\/|$)/.test(c.page.sub || '') && list.length) return monthlyAbstractBody(c);
  // Beside the standing table, which is then headed too, so the two are level. A Community Facility has no lots or units to bill by.
  const units = shown && !L.isCommunityFacility(c.project.projectType) ? unitsTable(c, shown, list) : '';
  if (!shown) return `<div class="toolbar apa-tools">${upload}${undo}</div>${note}<div class="card empty">${icon('upload_file')}<p>No abstract uploaded yet. Upload the Abstract of Physical Accomplishment of the actual work (the "As of" one), saved as an Excel workbook (.xlsx).</p></div>`;
  // The date and the buttons are the card's heading row: a toolbar above it left most of its row empty and said the date twice.
  return `${abstractSwitch(false)}<div class="stack">
    <section class="card section">${apaHead('abstract-as-of', `<select id="abstract-as-of">${list.map(a => `<option value="${esc(a.asOf)}"${a === shown ? ' selected' : ''}>${esc(L.displayDate(a.asOf))}</option>`).join('')}</select>`,
      editable ? `<div class="apa-actions">${upload}${undo}<button class="btn" id="abstract-new">${L.keptNextAbstract(kept(c, 'abstract-draft')) ? `${icon('edit', 'sm')}Continue abstract` : `${icon('add_circle', 'sm')}New abstract`}</button></div>` : '')}
      ${note}
      <div class="apa-pair"><div>${standingTable(c, shown, units && 'In percent')}</div>${units}</div>
      <div class="apa-foot"><p class="muted small">File: <b>${esc(shown.fileName || 'Made in the app')}</b> · ${shown.fileName ? 'Uploaded by' : 'Made by'}: <b>${esc(shown.uploadedBy || '-')}</b></p>
        <a class="text-btn" href="#/p/${esc(c.page.id)}/print/abstract-${esc(shown.asOf)}">${icon('print', 'sm')}Print abstract</a>
        <a class="text-btn" href="#/p/${esc(c.page.id)}/print/apa-${esc(shown.asOf)}">${icon('print', 'sm')}Print billing abstract</a>
        ${editable ? `<button class="text-btn danger" id="abstract-delete">${icon('delete', 'sm')}Delete this abstract</button>` : ''}</div></section>
    ${P.abstractItemsHtml(L.abstractRows(shown.rowsJson))}</div>`;
}

/** The quantities typed in the New abstract form (text by row index) as numbers; an empty box is no work this period. */
const typedQuantities = text => Object.fromEntries(Object.entries(text).filter(([, t]) => String(t).trim() !== '')
  // A plain decimal with commas allowed, as on the phone; anything else is NaN, which L.nextAbstractErrors names.
  .map(([i, t]) => { const n = String(t).replace(/,/g, '').trim(); return [i, /^-?(\d+(\.\d*)?|\.\d+)$/.test(n) ? Number(n) : NaN]; }));
/** The project's housing units, the N each housing construction item's QTY is split by: the billing abstract's. */
const houseUnits = c => L.abstractUnits(c.project, L.lotSummary(c.records).saleable);
/**
 * The form's quantities: what is typed, with the houses of the housing construction items as their quantities
 * (L.abstractHouses) in `units`, and a box still showing the houses it opened with as its saved quantity.
 */
const nextQuantities = (next, rows, units) => ({ ...L.abstractHouses(rows, typedQuantities(next.text), units), ...L.untouchedQuantities(next.text, next.opened) });
/** Under a housing item's box: the houses typed as the item's own quantity, "houses × 28.4 = 3,408 sq.m". */
const houseText = (r, units, q) => `houses × ${L.quantityText(r.qty / units)} = ${Number.isFinite(q ?? 0) ? L.quantityText(q ?? 0) : '–'} ${r.unit}`;
/** Numbers by row index as the boxes' text. */
const boxText = typed => Object.fromEntries(Object.entries(typed).map(([i, q]) => [i, String(q)]));

/**
 * `#/p/<id>/actual/new`: the next abstract, made here from the one before it (L.nextAbstractSource). The engineer
 * picks the "As of" date and types each pay item's quantity for this period; previous, to date, the amounts and the
 * percentages are computed (L.nextAbstractRows). What is typed is kept on the page
 * (page.next) so a redraw for an arriving record keeps it, and in this browser as a draft (L.nextAbstractDraft) until
 * it is saved or discarded: Close leaves the form, and New abstract, then named Continue abstract, opens it as it was left.
 */
function nextAbstractBody(c) {
  c.page.next ??= L.keptNextAbstract(kept(c, 'abstract-draft')) ?? { asOf: today(), from: '', text: {} };
  const { error, html } = nextAbstractSheet(c);
  return `<p class="muted small" id="abstract-note" role="status">${esc(c.page.note || '')}</p>
    ${section('New abstract', 'edit', `
      <p class="muted small">Type only this period's quantity of each item. Previous is the to date of the abstract before it; to date, the amounts and the percentages are computed.
        What you type is kept in this browser until you save or discard it, so you can close this and continue later.</p>
      <div class="toolbar apa-tools"><label class="field">As of<input type="date" id="next-as-of" value="${esc(c.page.next.asOf)}"></label>
        <button class="btn" id="next-save"${error ? ' disabled' : ''}>${icon('check_circle', 'sm')}Save</button><a class="text-btn" href="#/p/${esc(c.page.id)}/actual">Close</a>
        <button class="text-btn danger" id="next-discard">${icon('delete', 'sm')}Discard</button></div>
      <div id="next-sheet">${html}</div>`)}`;
}

/** The form under its date, as { error, html }: why that date cannot be used, or the overall line and the pay items with what is typed (page.next). */
function nextAbstractSheet(c) {
  const next = c.page.next, { source, same, error } = L.nextAbstractSource(c.of('project_abstracts'), next.asOf);
  const rows = source && !error ? L.abstractRows(source.rowsJson) : [], units = houseUnits(c), houses = new Set(L.abstractHouseLines(rows, units));
  // The boxes' text with each house box's [text, quantity] as it opens, so a box left alone keeps its quantity exactly.
  const opening = quantities => {
    const shown = boxText(L.abstractHouses(rows, quantities, units, true));
    return { text: shown, opened: Object.fromEntries([...houses].filter(i => Number.isFinite(quantities[i])).map(i => [i, [shown[i], quantities[i]]])) };
  };
  // `from` is what the boxes were typed against, the housing units last.
  const before = `${source?.uuid}|${same?.uuid}`, from = `${before}|${units}`;
  // A draft kept before housing items took houses (no units: quantities), or in other housing units: its quantities are shown in these.
  if (rows.length && next.from !== from && (next.from === before || next.from.startsWith(`${before}|`))) {
    const was = Number(next.from.slice(before.length + 1)) || 1, lines = new Set([...L.abstractHouseLines(rows, was), ...houses]);
    const kept = Object.fromEntries(Object.entries(nextQuantities(next, rows, was)).filter(([i, v]) => lines.has(Number(i)) && Number.isFinite(v))), shown = opening(kept);
    Object.assign(next, { from, text: { ...next.text, ...shown.text }, opened: shown.opened });
  }
  // Another abstract to continue, or a date that already has one, starts from what that date has.
  if (rows.length && next.from !== from) Object.assign(next, { from, kept: false, ...opening(L.nextAbstractTyped(rows, same)) });
  const computed = L.nextAbstractRows(rows, nextQuantities(next, rows, units), Number(source?.equivUnits) || 0);
  const q = v => `<td class="num">${L.quantityText(v)}</td>`;
  const line = (r, i) => (L.isPayLine(r) ? `<tr><td>${esc(r.no)}</td><td>${esc(r.name)}</td>${q(r.qty)}<td>${esc(r.unit)}</td>${houses.has(i)
      ? `<td class="num">${L.quantityText(computed[i].prev[0])}<div class="muted small houses" id="next-prev-units-${i}">${esc(L.houseUnitsText(r, computed[i].prev[0], units))}</div></td>` : q(computed[i].prev[0])}
      <td><input inputmode="decimal" data-next="${i}" value="${esc(next.text[i] ?? '')}" aria-label="${houses.has(i) ? 'Houses this period' : 'This period'}: ${esc(`${r.no} ${r.name}`)}">${houses.has(i)
        ? `<div class="muted small houses" id="next-qty-${i}">${esc(houseText(r, units, computed[i].period[0]))}</div>` : ''}</td><td class="num" id="next-done-${i}">${L.quantityText(computed[i].toDate[0])}</td></tr>`
    : r.kind === 'part' || r.kind === 'group' ? `<tr class="apa-group"><td>${esc(r.no)}</td><td colspan="6">${esc(r.name)}</td></tr>` : '');
  return { error, html: error ? `<p class="error">${esc(error)}</p>` : `${houses.size ? `<p class="muted small" id="next-houses-note">Housing construction items take the number of houses this period instead: each house is the item's QTY ÷ ${esc(L.quantityText(units))}, the project's housing units.</p>` : ''}
      <p id="next-overall">${esc(L.nextAbstractNote(source, same, computed))}</p>
      <div class="scroll"><table class="grid-table apa-next"><thead><tr><th>ITEM NO.</th><th>ITEM DESCRIPTION</th><th>QTY</th><th>UNIT</th><th>PREVIOUS</th><th>THIS PERIOD</th><th>TO DATE</th></tr></thead>
        <tbody>${rows.map(line).join('')}</tbody></table></div>` };
}

/** The New abstract form's controls: a typed quantity redraws only its to date and the overall line; Save files the abstract as an upload does. */
function bindNextAbstract(c, { say, show, failed, actualAfter, all }) {
  const page = c.page, next = page.next, asOf = document.getElementById('next-as-of'), save = document.getElementById('next-save');
  const state = () => { const found = L.nextAbstractSource(all, next.asOf); return { ...found, rows: found.source && !found.error ? L.abstractRows(found.source.rowsJson) : [] }; };
  const made = ({ source, rows }) => L.nextAbstractRows(rows, nextQuantities(next, rows, houseUnits(c)), Number(source.equivUnits) || 0);
  // A browser fires change at each key typed in a date box, so only the sheet under it is redrawn and the box keeps the keyboard's place.
  // The draft follows the form: kept from the first quantity typed here, dropped when the boxes are empty again.
  const draft = () => keep(c, 'abstract-draft', L.nextAbstractDraft(next));
  draft();
  asOf.onchange = () => { next.asOf = asOf.value; say(''); const sheet = nextAbstractSheet(c); document.getElementById('next-sheet').innerHTML = sheet.html; save.disabled = Boolean(sheet.error); draft(); boxes(); };
  document.getElementById('next-discard').onclick = async () => {
    if (L.nextAbstractDraft(next) && !await ask('Discard what you typed for this abstract?', DISCARD)) return;
    next.kept = false; draft();
    location.hash = `#/p/${page.id}/actual`;
  };
  const boxes = () => main.querySelectorAll('[data-next]').forEach(box => { box.oninput = () => {
    // A number past what is left of the item's QTY becomes what is left, so the to date never passes it.
    const now = state(), capped = L.cappedBox(box.value, L.nextAbstractMost(now.rows, houseUnits(c))[box.dataset.next]);
    if (capped !== box.value) box.value = capped;
    next.text[box.dataset.next] = box.value; next.kept = true; draft();
    const rows = made(now);
    document.getElementById(`next-done-${box.dataset.next}`).textContent = L.quantityText(rows[box.dataset.next].toDate[0]);
    const houses = document.getElementById(`next-qty-${box.dataset.next}`);
    if (houses) houses.textContent = houseText(rows[box.dataset.next], houseUnits(c), rows[box.dataset.next].period[0]);
    document.getElementById('next-overall').textContent = L.nextAbstractNote(now.source, now.same, rows);
  }; });
  boxes();
  save.onclick = async () => {
    const now = state(), errors = now.error ? [now.error] : L.nextAbstractErrors(now.rows, nextQuantities(next, now.rows, houseUnits(c)));
    if (errors.length) { say(errors.slice(0, 3).join(' ') + (errors.length > 3 ? ` And ${errors.length - 3} more.` : '')); return; }
    const fields = L.nextAbstractFields(now.source, made(now), next.asOf, s.profile.name || s.user.email), old = now.same;
    if (old && !await ask(`Replace the abstract as of ${L.displayDate(fields.asOf)}?`, { action: 'Replace', danger: true, detail: 'An abstract of that date is already filed; this one takes its place.' })) return;
    if (!navigator.onLine) { say('You are offline. Connect to the internet, then save again.'); return; }
    save.disabled = true;
    const actual = actualAfter([...all.filter(a => a.asOf !== fields.asOf), { ...fields, updatedAt: Infinity }]);
    try {
      await (old ? saveEdits(c, [[old, fields, L.abstractAudit(fields, old)]], 'abstract', actual)
        : addRecords(c, [[ids => L.newAbstractRecord(ids, fields), L.abstractAudit(fields)]], actual));
      page.next = null;
      keep(c, 'abstract-draft', null); keep(c, 'abstract-undo', L.abstractUndo(fields, old));
      show(fields.asOf, L.abstractSavedNote(fields, Boolean(old)));
    } catch (x) { failed(x); save.disabled = false; }
  };
}

/**
 * The tab's controls. Upload files the workbook under its "As of" date (a date already filed is replaced, after
 * asking); Delete removes the one shown. Either way the project's actual becomes the latest abstract's
 * (L.projectActualAfter) in the same write, with the phone's audit entry. Undo last save takes back the last abstract
 * saved from this browser (an upload or New abstract): the one it replaced comes back, or it is removed when its
 * date had none (L.abstractUndoEdit), after asking.
 */
function bindActual(c) {
  const page = c.page, { list, shown } = abstractsOf(c), all = c.of('project_abstracts');
  // The tab is redrawn whenever a record arrives, so the line is kept on the page and written to the note of the moment.
  const say = text => { page.note = text; const note = document.getElementById('abstract-note'); if (note) note.textContent = text; };
  // The abstract of `asOf` (the latest when null) with `text` under the buttons; the address follows without a second draw.
  const show = (asOf, text) => {
    Object.assign(page, { sub: asOf, note: text });
    history.replaceState(null, '', `#/p/${page.id}/actual${asOf ? `/${asOf}` : ''}`);
    drawProject(page);
    if (document.activeElement !== document.body) { announce(text); return; }
    const note = document.getElementById('abstract-note');
    if (note && text) { note.tabIndex = -1; note.focus({ preventScroll: true }); note.scrollIntoView({ block: 'nearest' }); } else currentTab()?.focus({ preventScroll: true });
  };
  const failed = x => say(L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.'));
  const actualAfter = abstracts => ({ actualAccomplishment: L.projectActualAfter(abstracts, c.weekly, c.project.actualAccomplishment) });
  const pick = document.getElementById('abstract-as-of'), file = document.getElementById('abstract-file'), del = document.getElementById('abstract-delete');
  if (pick) pick.onchange = () => { location.hash = `#/p/${page.id}/actual/${pick.value}`; };
  const make = document.getElementById('abstract-new');
  if (make) make.onclick = () => { page.note = ''; location.hash = `#/p/${page.id}/actual/new`; };
  if (document.getElementById('next-as-of')) bindNextAbstract(c, { say, show, failed, actualAfter, all });
  if (file) {
    document.getElementById('abstract-upload').onclick = () => file.click();
    file.onchange = async () => {
      const picked = file.files[0];
      if (!picked) return;
      let found; // undefined: not a workbook; null: no abstract in it
      try { if (picked.size <= L.MAX_FILE_BYTES) found = await readAbstractWorkbook(await picked.arrayBuffer()); } catch { /* abstractProblem says so */ }
      file.value = ''; // so the same file, saved again, can be picked again
      const problem = L.abstractProblem(found);
      if (problem) { say(problem); return; }
      const fields = L.abstractFields(found, picked.name, s.profile.name || s.user.email), old = list.find(a => a.asOf === fields.asOf);
      if (old && !await ask(`Replace the abstract as of ${L.displayDate(fields.asOf)}?`, { action: 'Replace', danger: true, detail: 'An abstract of that date is already uploaded; this file takes its place.' })) return;
      if (!navigator.onLine) { say('You are offline. Connect to the internet, then upload again.'); return; }
      // Infinity: this upload is the last saved of its date.
      const actual = actualAfter([...all.filter(a => a !== old), { ...fields, updatedAt: Infinity }]);
      try {
        await (old ? saveEdits(c, [[old, fields, L.abstractAudit(fields, old)]], 'abstract', actual)
          : addRecords(c, [[ids => L.newAbstractRecord(ids, fields), L.abstractAudit(fields)]], actual));
        keep(c, 'abstract-undo', L.abstractUndo(fields, old));
        show(fields.asOf, L.abstractSavedNote(fields, Boolean(old)));
      } catch (x) { failed(x); }
    };
  }
  const undo = document.getElementById('abstract-undo');
  if (undo) undo.onclick = async () => {
    const edit = L.abstractUndoEdit(kept(c, 'abstract-undo'), all);
    if (!edit || !await askDanger(L.abstractUndoAsk(edit), 'Undo last save')) return;
    if (!navigator.onLine) { say('You are offline. Connect to the internet, then undo again.'); return; }
    undo.disabled = true;
    const rest = all.filter(a => a !== edit.rec);
    try {
      await saveEdits(c, [[edit.rec, edit.changes, edit.audit]], 'abstract', actualAfter(edit.changes ? [...rest, { ...edit.changes, updatedAt: Infinity }] : rest));
      keep(c, 'abstract-undo', null);
      show(edit.changes ? edit.rec.asOf : null, L.abstractUndoneNote(edit));
    } catch (x) { failed(x); undo.disabled = false; }
  };
  if (del) del.onclick = async () => {
    if (!await askDanger(`Delete the abstract as of ${L.displayDate(shown.asOf)}? This cannot be undone.`, 'Delete abstract')) return;
    if (!navigator.onLine) { say('You are offline. Connect to the internet, then delete again.'); return; }
    del.disabled = true;
    try {
      await saveEdits(c, [[shown, null, L.deletedAbstractAudit(shown)]], 'abstract', actualAfter(all.filter(a => a !== shown)));
      show(null, `The abstract as of ${L.displayDate(shown.asOf)} was deleted.`);
    } catch (x) { failed(x); del.disabled = false; }
  };
}

/* ---------- Payments (MoneySection, PaymentCard) ---------- */

/** Which cost the billing % are on, once a variation order moved it; nothing otherwise. */
const baseNote = (project, cost) => { const t = L.costBaseNote(L.originalCost(project), cost); return t ? `<p class="none-note">${icon('info', 'sm')}${esc(t)}</p>` : ''; };

function paymentsBody({ project, payments, advances, cost, billed, of }) {
  const editable = L.canEdit(project, s.user.uid, s.claims), asked = L.pendingBillingRequests(of('developer_requests'), [...payments, ...advances]);
  // Requests for billing logged under Developer requests wait here until a billing is saved from one.
  const requests = asked.length ? section(`Billing requests (${asked.length})`, 'move_to_inbox', asked.map(r => entry(L.billingRequestText(r), [
    `Requested: ${L.displayDate(r.dateRequested)}  ·  Received: ${L.displayDate(r.dateReceived)}`,
    r.datePackaged ? `Packaged: ${L.displayDate(r.datePackaged)}` : 'Not yet packaged',
  ], (r.requestFileUrl ? fileLink(r.requestFileUrl, 'Request letter') : '')
    + (editable ? `<button class="text-btn entry-edit" data-bill-request="${esc(r.uuid)}">${icon('check_circle', 'sm')}Mark billed</button>` : ''), 'waiting')).join('')
    + '<p class="muted small">Not yet billed. One counts in the Status of billing once marked billed with its DV No. and scanned DV form.</p>') : '';
  const figures = [['Current contract cost', L.formatPhp(cost)], ['Total billed', payments.length ? L.formatPhp(billed) : 'No billings yet', payments.length ? '' : 'word'],
    ...(billed > 0 && cost > 0 ? [['Billed share', L.billedLabel(billed, cost)]] : []), ['Balance', L.formatPhp(cost - billed)]];
  // A community facility's advance payment: what is left to recoup, or that it is all paid back.
  const left = L.advanceLeft(advances, payments);
  if (left != null) figures.push(['Advance to recoup', left > 0 ? L.formatPhp(left) : 'Fully recouped', left > 0 ? '' : 'word']);
  const given = advances.reduce((t, p) => t + (Number(p.grossAmount) || 0), 0);
  // A one-row table from 900px; under it the same figures as label-and-amount rows, which fit a phone (style.css shows one of the two).
  const summary = section('Billing summary', 'payments', `<div class="bill-sum">${figures.map(f => kv(...f)).join('')}</div>
    <div class="bill-table">${table(figures.map(([text]) => ({ text, num: 1 })), `<tr>${figures.map(([, v, cls]) => `<td class="num${cls ? ` ${cls}` : ''}">${esc(v)}</td>`).join('')}</tr>`)}</div>
    ${baseNote(project, cost)}`, '',
    editable ? `<button class="btn billing-add" id="billing-add">${icon('add_circle', 'sm')}Add billing</button>` : '');
  // One table, a row per billing like the office ledger (user, 2026-11-28): cards of uneven height left holes.
  const rows = L.netBillings(payments, cost), money = v => L.formatPhp(v);
  // Only the recoupment: VAT and withholding tax are hidden here (user, 2026-11-28); the DV and the edit form still have them.
  const cuts = L.FACILITY_DEDUCTIONS.filter(([k]) => k === 'recoupmentAmount' && rows.some(p => Number(p[k])));
  const cell = (main, sub = '') => `${esc(main)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  const acts = p => `<td class="act">${p.fileUrl ? fileLink(p.fileUrl, 'Scanned DV') : ''}${editable ? `<button class="text-btn" data-edit-billing="${esc(p.uuid)}">${icon('edit', 'sm')}Edit</button>` : ''}<button class="text-btn" data-checklist="${esc(p.uuid)}">${icon('check_circle', 'sm')}Checklist</button>${s.claims.role === 'SUPER_ADMIN' ? `<button class="text-btn" data-bill-memo="${esc(p.uuid)}">${icon('description', 'sm')}Memo</button>` : ''}</td>`;
  const blanks = n => '<td></td>'.repeat(n);
  const advanceRows = advances.map(p => `<tr><td class="name">${cell(p.name || L.ADVANCE_PAYMENT, p.dvNo ? `DV ${p.dvNo}` : 'No DV number')}</td>
    <td>${cell(L.displayDate(p.date || '-'), '15% of the original contract')}</td>
    <td class="num">${cell(money(Number(p.grossAmount) || 0), `Recouped ${money(Math.round((given - left) * 100) / 100)}`)}</td>${blanks(4 + cuts.length)}${acts(p)}</tr>`).join('');
  const billRows = rows.map(p => {
    const gross = Number(p.grossAmount) || 0, retention = Number(p.retentionPct) || 0, units = L.billedUnits(p);
    return `<tr><td class="name">${cell(p.name || '-', [p.dvNo ? `DV ${p.dvNo}` : 'No DV number', p.billingType ? `${p.billingType} · ${units} ${L.billingUnitName(p.billingType)}${units === 1 ? '' : 's'} × ${money(Number(p.unitPrice) || 0)}` : ''].filter(Boolean).join(' · '))}</td>
      <td>${cell(L.displayDate(p.date || '-'), p.periodCovered || '')}</td>
      <td class="num">${esc(money(L.paidAmount(p)))}</td><td class="num">${esc(money(gross))}</td>
      <td class="num">${retention > 0 ? cell(money(gross - L.netAmount(p)), `${Math.trunc(retention)}%`) : ''}</td>
      ${cuts.map(([k]) => `<td class="num">${Number(p[k]) ? esc(money(Number(p[k]))) : ''}</td>`).join('')}
      <td class="num">${esc(pct(p.percentage))}</td>
      <td class="num">${cell(money(Number(p.balanceAmount) || 0), pct(p.balancePercentage))}</td>${acts(p)}</tr>`;
  }).join('');
  if (!advanceRows && !billRows) return `<div class="stack">${summary}${requests}<div class="empty-ledger">${icon('receipt_long')}<p>No billings yet</p></div></div>`;
  const head = ['Billing', 'Date', ...['Net amount', 'Gross amount', 'Retention', ...cuts.map(([, label]) => label), 'Share', 'Balance after'].map(text => ({ text, num: 1 })), ''];
  return `<div class="stack">${summary}${requests}<div class="card pay-table">${table(head, advanceRows + billRows)}</div></div>`;
}

/* ---------- Documents (DocumentsSection, ContractorLettersCard, DeveloperRequestsCard) ---------- */

/** LogEntry: a title and its lines (blank ones skipped), with any attached file under them. */
const entry = (title, lines, extra = '', cls = '', tag = '') => `<div class="entry ${cls}"><b>${esc(title)}${tag}</b>${lines.filter(x => x && x.trim()).map(x => `<span>${esc(x)}</span>`).join('')}${extra}</div>`;
/** An order's attached copy and, when `editable`, the button that opens its status. */
const orderExtra = (d, editable) => {
  const buttons = editable ? `<button class="text-btn entry-edit" data-edit-order="${esc(d.uuid)}">${icon('edit', 'sm')}Update status</button>` : '';
  return (d.fileUrl ? fileLink(d.fileUrl, 'Attached copy') : '') + (buttons ? `<div class="entry-actions">${buttons}</div>` : '');
};
/** An order's status as a badge: green once Approved, amber while it waits. */
const orderBadge = d => `<span class="badge ${/^approved$/i.test((d.status || '').trim()) ? 'lv-ok' : 'lv-watch'}">${esc(d.status || 'No status')}</span>`;
/** `docs`, the project's orders, lets a suspension its resumption order cut short show the days it ran (L.inEffect). */
const orderEntry = (d, editable, cls = '', docs = []) => entry(L.orderLabel(d.documentName), [L.remarksText(L.inEffect(d, docs))], orderExtra(d, editable), cls, orderBadge(d));
/** `addType`, when set, is the kind of order the card's Add button files. */
const ordersCard = (title, ic, items, emptyText, addType = '') => section(title, ic, items || emptyLine(emptyText), '',
  addType ? `<button class="text-btn" data-add-order="${esc(addType)}">${icon('add_circle', 'sm')}Add</button>` : '');

function documentsBody(c, chip) {
  const { of, documents, now } = c;
  if (chip === 'Audit log') return auditView(c);
  const named = text => documents.filter(d => (d.documentName || '').toLowerCase().includes(text));
  const editable = L.canEdit(c.project, s.user.uid, s.claims), [ws, , wr, vo, te] = L.REQUEST_TYPES, add = type => (editable ? type : '');
  if (chip === 'Time Extensions') return ordersCard('Time extensions', 'more_time', L.byOrderNumber(named('time extension')).map(d => orderEntry(d, editable)).join(''), 'No time extensions.', add(te));
  if (chip === 'Variation Orders') {
    const vos = L.byOrderNumber(named('variation order'));
    return ordersCard(`Variation orders (${vos.length})`, 'receipt_long', vos.map(d => entry(L.variationTitle(d.documentName), L.variationLines(d), orderExtra(d, editable), '', orderBadge(d))).join(''), 'No variation orders recorded.', add(vo));
  }
  if (chip === 'Letters to Contractor') return lettersCard(L.mergedLetters(of('contractor_letters'), documents), editable);
  if (chip === 'Developer Requests') return requestsCard(of('developer_requests'), now, editable, [...c.payments, ...c.advances], documents);
  if (chip === 'Related Files') return relatedCard(L.relatedFiles(documents), editable);
  const suspensions = L.byEffectivity(documents.filter(L.isSuspension)); // the cloud gives them in no order
  const chains = suspensions.map(ws => [ws, L.continuances(ws, documents)]);
  // A continuance whose suspension was deleted still shows, at the end.
  const listed = new Set(chains.flatMap(([ws, list]) => [ws, ...list]));
  const orphans = L.byEffectivity(named('work suspension').filter(d => !listed.has(d)));
  return `<div class="stack">
    ${ordersCard('Work suspension orders', 'pause_circle', chains.map(([s0, list]) => orderEntry(s0, editable, '', documents) + list.map(d => orderEntry(d, editable, 'nested', documents)).join('')).join('') + orphans.map(d => orderEntry(d, editable, '', documents)).join(''), 'No work suspension orders.', add(ws))}
    ${ordersCard('Work resumption orders', 'play_circle', L.byEffectivity(named('work resumption')).map(d => orderEntry(d, editable)).join(''), 'No work resumption orders.', add(wr))}
  </div>`;
}

/**
 * ContractorLettersCard as a table: date and receipt, subject, the contractor's action, and the reply letter; `editable`
 * adds New letter, and Edit on the letter records.
 * shortcut: an old "Letter to Contractor No. N" document has no Edit (the phone turns it into a letter record on its first edit).
 */
function lettersCard(letters, editable = false) {
  const add = editable ? `<button class="text-btn" id="letter-add">${icon('add_circle', 'sm')}New letter</button>` : '';
  if (!letters.length) return section('Letters to contractor', 'mail', emptyLine('No letters to the contractor yet.'), '', add);
  return section('Letters to contractor', 'mail', table(['Date', 'Subject', 'Action taken by contractor', 'Reply', ...(editable ? [''] : [])], letters.map(l => {
    const received = l.dateReceived ? `Received ${L.displayDate(l.dateReceived)}` : null;
    const receipt = l.receivedFileUrl ? fileLink(l.receivedFileUrl, received || 'Receiving copy') : `<small class="${received ? 'muted' : 'n-watch'}">${esc(received || 'Not received')}</small>`;
    const reply = l.replyFileUrl ? fileLink(l.replyFileUrl, 'Reply') : l.dateReplied ? '<small class="muted">Replied</small>' : '<span class="muted">-</span>';
    return `<tr><td class="nw">${esc(L.displayDate(l.dateSent || '-'))}<br>${receipt}</td><td>${esc(l.subject || '-')}</td>
      <td>${l.actionTaken ? esc(l.actionTaken) : '<span class="n-watch">None yet</span>'}</td><td>${reply}</td>
      ${editable ? `<td>${l.type === 'contractor_letters' ? `<button class="text-btn entry-edit" data-edit-letter="${esc(l.uuid)}">${icon('edit', 'sm')}Edit</button>` : ''}</td>` : ''}</tr>`;
  }).join('')), '', add);
}

/**
 * A request's Edit button and, for the Super Admin, Memo (user, 2026-12-09: the memo answers the request): on the
 * order it asks for, or on the billing saved from a billing request.
 */
function requestActions(r, editable, billed, documents) {
  const edit = editable ? `<button class="text-btn entry-edit" data-edit-request="${esc(r.uuid)}">${icon('edit', 'sm')}${r.datePackaged ? 'Edit' : 'Edit or mark packaged'}</button>` : '';
  const order = s.claims.role === 'SUPER_ADMIN' && !billed && M.orderOfRequest(r, documents);
  const memo = s.claims.role !== 'SUPER_ADMIN' ? '' : order ? `<button class="text-btn entry-edit" data-memo="${esc(order.uuid)}" data-memo-request="${esc(r.uuid)}">${icon('description', 'sm')}Memo</button>`
    : billed ? `<button class="text-btn entry-edit" data-bill-memo="${esc(billed.uuid)}">${icon('description', 'sm')}Memo</button>` : '';
  const list = K.checklistsFor(r).lists.length ? `<button class="text-btn entry-edit" data-checklist="${esc(r.uuid)}">${icon('check_circle', 'sm')}Checklist</button>` : '';
  const all = [list, edit, memo].filter(Boolean);
  return all.length > 1 ? `<div class="entry-actions">${all.join('')}</div>` : all.join('');
}

/**
 * The MC 2022-083 / MC 2021-027 requirements checklist for developer request `r`, a guide for packaging it (GLENN,
 * 2026-12-09: never listed in the memo). The ticks are the user's own, kept in users/{uid}/checklists/{request uuid}.
 */
/**
 * A developer request, or a billing as one (K.billingAsRequest), by its uuid: with its title and the checklists that
 * fit it (K.checklistsFor), a billing's family by the format its billing memo was last set to (CBIA or contract).
 */
async function checklistSubject(c, uuid) {
  const billings = [...c.payments, ...c.advances], p = billings.find(x => x.uuid === uuid);
  const r = p ? K.billingAsRequest(p) : c.of('developer_requests').find(x => x.uuid === uuid);
  if (!r) return null;
  const memo = await getDoc(doc(db, 'users', s.user.uid, 'memo', `contractor-${c.project.projectUuid}`)).then(x => x.data() || {}).catch(() => ({}));
  return { r, title: p ? p.name || p.billingType || 'Billing' : L.requestTitle(r), ...K.checklistsFor(r, { project: c.project, cbia: M.contractModeOf(memo, c.project) === 'CBIA', payments: billings }) };
}

async function checklistForm(c, uuid) {
  const found = await checklistSubject(c, uuid);
  if (!found?.lists.length) return;
  const { r, title, lists, first } = found, kept = doc(db, 'users', s.user.uid, 'checklists', r.uuid);
  // The names typed for the printed form's signers, kept per person for each set of signers (K.signersOf).
  const namesDoc = doc(db, 'users', s.user.uid, 'memo', 'checklist-names');
  const [saved, typed] = await Promise.all([kept, namesDoc].map(x => getDoc(x).then(y => y.data() || {}).catch(() => ({}))));
  const ticks = new Set(saved.ticks || []);
  let id = lists.some(x => x.id === saved.list) ? saved.list : first;
  const d = document.createElement('dialog');
  d.className = 'help edit-form checklist-form';
  const signers = () => K.signersOf(lists.find(x => x.id === id), c.cost);
  const nameFields = () => {
    const { kind, list } = signers();
    return list.map(([label], i) => `<label class="field">${esc(label.replace(/:$/, '').replace(/ as to completeness.*$/, ''))}<input data-name="${i}" value="${esc(typed[kind]?.[i] || '')}"${i === 0 ? ` placeholder="${esc(s.profile.name || '')}"` : ''} autocomplete="off"></label>`).join('');
  };
  // What is typed now, kept under its set of signers.
  const keepNames = () => { typed[signers().kind] = [...d.querySelectorAll('[data-name]')].map(x => x.value.trim()); };
  const all = () => K.itemsOf(lists.find(x => x.id === id));
  const count = () => `${all().filter(([k]) => ticks.has(k)).length} of ${all().length} ticked. A guide for packaging it; it is not listed in the memo. Print gives the checklist's own form.`;
  const body = () => {
    let group = '';
    return all().map(([k, g, t]) => (g !== group ? `<h3>${esc(group = g)}</h3>` : '')
        + `<label class="check"><input type="checkbox" data-k="${esc(k)}"${ticks.has(k) ? ' checked' : ''}> ${esc(t)}</label>`).join('');
  };
  d.innerHTML = `<form novalidate>
    <h2>Checklist: ${esc(title)}</h2>
    ${lists.length > 1 ? `<label class="field">Checklist<select name="list">${lists.map(x => `<option value="${x.id}"${x.id === id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>` : `<p><strong>${esc(lists[0].title)}</strong></p>`}
    <p class="muted" data-count>${count()}</p>
    <div data-items>${body()}</div>
    <h3>Names on the printed form</h3>
    <div class="memo-pair" data-names>${nameFields()}</div>
    <div class="form-foot"><div class="error" role="alert"></div><div class="actions"><button type="button" class="text-btn" data-cancel>Close</button><button type="button" class="text-btn" data-print>${icon('print', 'sm')}Print</button><button class="btn">Save ticks</button></div></div>
  </form>`;
  const form = d.querySelector('form'), items = d.querySelector('[data-items]'), shown = d.querySelector('[data-count]'), err = d.querySelector('.error');
  const names = d.querySelector('[data-names]');
  if (form.list) form.list.onchange = () => { keepNames(); id = form.list.value; items.innerHTML = body(); shown.textContent = count(); names.innerHTML = nameFields(); };
  items.onchange = e => { const k = e.target.dataset.k; if (k) { e.target.checked ? ticks.add(k) : ticks.delete(k); shown.textContent = count(); } };
  const done = () => { d.close(); d.remove(); };
  d.querySelector('[data-cancel]').onclick = done;
  d.addEventListener('cancel', e => { e.preventDefault(); done(); });
  const save = async () => {
    keepNames();
    try {
      await Promise.all([setDoc(kept, { list: id, ticks: [...ticks] }), setDoc(namesDoc, typed, { merge: true })]);
      done();
      return true;
    } catch {
      err.textContent = 'Could not save. Try again.';
      return false;
    }
  };
  form.onsubmit = async e => { e.preventDefault(); if (await save()) savedNote(); };
  // Print keeps the ticks first: the print page draws the saved list (GLENN: the checklist prints on its circular's form).
  d.querySelector('[data-print]').onclick = async () => { if (await save()) location.hash = `#/p/${c.page.id}/print/checklist-${r.uuid}`; };
  document.body.append(named(d));
  d.showModal();
}

/** DeveloperRequestsCard: requests not yet packaged stand out, with the days since NHA received them; `editable` adds Add request and Edit. */
function requestsCard(requests, now, editable = false, payments = [], documents = []) {
  const add = editable ? `<button class="text-btn" id="request-add">${icon('add_circle', 'sm')}Add request</button>` : '';
  // Newest received first, like ProjectDao's ORDER BY dateReceived DESC.
  const newest = [...requests].sort((a, b) => (b.dateReceived || '').localeCompare(a.dateReceived || ''));
  return section('Developer requests', 'move_to_inbox', newest.length ? newest.map(r => {
    const waiting = ISO.test(r.dateReceived || '') ? Math.round((Date.parse(now) - Date.parse(r.dateReceived)) / 86400000) : null;
    const title = L.requestTitle(r), billed = r.requestType === L.BILLING_REQUEST && payments.find(p => p.uuid && p.uuid === r.paymentUuid);
    return entry(title, [
      r.requestType === L.BILLING_REQUEST && `${L.billingRequestText(r)} · ${billed ? `Billed, DV ${billed.dvNo}` : 'Not yet billed (under Payments)'}`,
      `Requested: ${L.displayDate(r.dateRequested)}  ·  Received: ${L.displayDate(r.dateReceived)}`,
      r.datePackaged ? `Packaged: ${L.displayDate(r.datePackaged)}` : `Not yet packaged${waiting == null ? '' : ` · ${waiting} days since received`}`,
      title === (r.requestType || '-') && r.details?.trim() && `Details: ${r.details}`, // an order number is in the title instead
    ], (r.requestFileUrl ? fileLink(r.requestFileUrl, 'Request letter') : '') + requestActions(r, editable, billed, documents),
    r.datePackaged ? '' : 'waiting');
  }).join('') : emptyLine('No requests from the developer.'), '', add);
}

/** RelatedFilesList: other project files with their status and attached copy; `editable` adds Add file, and the button that attaches a copy or deletes. */
function relatedCard(files, editable = false) {
  const level = st => (st === 'Approved' ? 'ok' : st === 'Notarized' || st === 'Signed' ? 'primary' : st === 'Submitted' ? 'watch' : 'neutral');
  // One compact row each (user, 2026-12-09): the status beside the title, the copy and Edit at the right.
  return section(`Related files (${files.length})`, 'folder_open', files.length ? files.map(d => entry(d.documentName, [d.remarks || ''],
    (d.fileUrl ? fileLink(d.fileUrl, 'Attached copy') : '<small class="muted">No copy attached</small>')
    + (editable ? `<button class="text-btn entry-edit" data-edit-related="${esc(d.uuid)}">${icon(d.fileUrl ? 'edit' : 'upload_file', 'sm')}${d.fileUrl ? 'Edit' : 'Attach copy'}</button>` : ''),
    'related', `<span class="badge lv-${level(d.status)}">${esc(d.status || 'Pending')}</span>`)).join('')
    : emptyLine('No related project files or scanned documents uploaded yet.'), '',
  editable ? `<button class="text-btn" id="related-add">${icon('add_circle', 'sm')}Add file</button>` : '');
}

/**
 * SignatoriesDialog: who signs the weekly or monthly report, or the billing abstract (`mode` 'weekly', 'monthly',
 * 'billing'). Save remembers them on the project for every printout, as the phone does when it prints
 * (saveSignatories), with the "Project Edit" audit entry.
 */
function signatoriesForm(c, mode) {
  const weekly = mode === 'weekly';
  const start = { weekly: P.weeklySignatories, monthly: P.monthlySignatories, billing: P.billingSignatories }[mode](c.project, s.profile);
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  // The usual choices as buttons under the box: a suggestion list only offers what matches the text already in it.
  const pick = (name, label, values) => `<label class="field">${label}<input name="${name}" value="${esc(start[name])}"></label>
    ${values.length ? `<div class="chips" role="group" aria-label="${label} choices">${values.map(v => `<button type="button" data-fill="${name}">${esc(v)}</button>`).join('')}</div>` : ''}`;
  const signer = (title, key, positions, offices = L.SIGNATORY_OFFICES) => `<h3>${title}</h3>
    <label class="field">Name<input name="${key}Name" value="${esc(start[`${key}Name`])}"></label>
    ${pick(`${key}Position`, 'Position', positions)}
    ${pick(`${key}Office`, 'Office', offices)}`;
  const at = L.SIGNATORY_POSITIONS;
  // The billing abstract's Prepared by is the contractor's: no suggestions.
  d.innerHTML = `<form novalidate>
    ${mode === 'billing' ? `<h2>Billing abstract signatories</h2>
    ${signer('Prepared by', 'prepared', [], [])}
    ${signer('Checked by', 'checked', at.prepared)}
    ${signer('Reviewed by', 'reviewed', at.checked)}
    ${signer('Recommending Approval', 'recommended', at.noted)}` : `<h2>${weekly ? 'Weekly' : 'Monthly'} report signatories</h2>
    ${signer('Prepared by', 'prepared', at.prepared)}
    ${signer(weekly ? 'Checked and reviewed by' : 'Checked by', 'checked', weekly ? at.weeklyChecked : at.checked)}
    ${signer('Noted by', 'noted', weekly ? at.weeklyNoted : at.noted)}`}
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn');
  const values = () => Object.fromEntries(new FormData(form));
  const initial = JSON.stringify(values());
  const done = () => { d.close(); d.remove(); };
  const close = async () => (JSON.stringify(values()) === initial || await ask('Discard your changes to the signatories?', DISCARD)) && done();
  const mark = () => d.querySelectorAll('[data-fill]').forEach(b => b.setAttribute('aria-pressed', form.elements[b.dataset.fill].value.trim() === b.textContent));
  form.addEventListener('click', e => { const b = e.target.closest('[data-fill]'); if (b) { form.elements[b.dataset.fill].value = b.textContent; mark(); } });
  form.addEventListener('input', mark);
  mark();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const fields = L.signatoryFields(c.project, values(), mode);
    if (!Object.keys(fields).length) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    try {
      await addRecords(c, [[ids => L.auditRecord({ ...ids, user: s.profile.name || s.user.email, ...L.projectEditAudit(c.project, fields) }), []]], fields);
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * Section VIII of the monthly form: the month's recommendations, kept in its monthly report (BlueBookForms prints
 * `saved.recommendations`). A month with no monthly report yet gets one, as submitMonthlyReport saves it.
 */
function recommendationsForm(c, month, saved) {
  const d = document.createElement('dialog');
  d.className = 'help edit-form';
  d.innerHTML = `<form novalidate>
    <h2>Recommendations – ${esc(month)}</h2>
    <label class="field">Recommendations (if any)<textarea name="recommendations" rows="6">${esc(saved?.recommendations ?? '')}</textarea></label>
    <p class="muted">Printed under VIII. Recommendations on this month's report, here and on the phones.</p>
    <div class="form-foot"><p class="error" role="alert"></p>
    <div class="actions"><button type="button" class="text-btn" data-cancel>Cancel</button><button class="btn">Save</button></div></div>
  </form>`;
  const form = d.querySelector('form'), err = d.querySelector('.error'), save = d.querySelector('.btn'), box = form.elements.recommendations;
  const initial = box.value;
  const done = () => { d.close(); d.remove(); };
  const close = async () => (box.value === initial || await ask('Discard your changes to the recommendations?', DISCARD)) && done();
  d.querySelector('[data-cancel]').onclick = close;
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const text = box.value.trim();
    if (text === (saved?.recommendations ?? '').trim()) { done(); return; }
    if (!navigator.onLine) { err.textContent = 'You are offline. Connect to the internet, then save again.'; return; }
    save.disabled = true; err.textContent = '';
    const weeks = L.monthReports(c.weekly, month);
    try {
      await (saved ? saveEdit(c, saved, { recommendations: text }, 'monthly report', L.monthlyAudit(month, weeks, true))
        : addRecord(c, ids => L.newMonthlyRecord({ ...ids, preparedBy: s.profile.name || s.user.email }, month, weeks, text), L.monthlyAudit(month, weeks, false)));
      done(); savedNote();
    } catch (x) {
      err.textContent = L.errorText(x, 'This account cannot edit this project.', 'Could not save. Try again.');
      save.disabled = false;
    }
  };
  document.body.append(named(d));
  d.showModal();
}

/**
 * The print bar's right side: Recommendations (monthly) and Signatories, for those who can edit the project; the
 * downloads, `kind` ('xlsx' Excel for the abstracts and the bar chart, 'doc' Word for the reports) and PDF; and Print.
 */
const printActions = (c, label, kind, monthly = false) => `<span class="print-actions">${L.canEdit(c.project, s.user.uid, s.claims) ? `${monthly ? `<button class="text-btn" id="recommendations">${icon('edit', 'sm')}Recommendations</button>` : ''}<button class="text-btn" id="signatories">${icon('edit', 'sm')}Signatories</button>` : ''}
  ${downloadButtons(kind)}<button class="btn" id="do-print" disabled>${icon('print', 'sm')}${label}</button></span>`;
const downloadButtons = kind => `<button class="text-btn" data-export="${kind}">${icon(kind === 'xlsx' ? 'table_view' : 'description', 'sm')}${kind === 'xlsx' ? 'Excel' : 'Word'}</button>
  <button class="text-btn" data-export="pdf">${icon('picture_as_pdf', 'sm')}PDF</button>`;
/** Binds the print bar: Signatories (none on the profile, `mode` null) and the downloads. */
const bindSignatories = (c, mode) => {
  const b = document.getElementById('signatories');
  if (b && mode) b.onclick = () => signatoriesForm(c, mode);
  main.querySelectorAll('[data-export]').forEach(x => { x.onclick = () => download(c, x); });
};

/**
 * A print page's download: Excel or Word made here from the sheet as drawn (shared/export.js), or the bar chart's Excel
 * from the chart (page.sheetModel), named as the PDF would be. PDF is Print, as the browser's "Save as PDF" printer
 * writes it (a page cannot write a PDF itself), with the billing abstract's warning. Waits, like Print, for the photos.
 */
async function download(c, button) {
  const print = document.getElementById('do-print'), kind = button.dataset.export, X = globalThis.SheetExport;
  if (print.disabled) { announce('The sheet is still being prepared. Try again in a moment.'); return; }
  if (kind === 'pdf') { print.click(); return; }
  const sheet = document.getElementById('sheet'), title = document.title, name = title.replace(/[^A-Za-z0-9 .,()_-]/g, '_').trim().slice(0, 120) || 'NHA Report';
  button.disabled = true;
  // Laid out full size, as before fitWidth: Excel fits the sheet to its page itself.
  const wrap = sheet.querySelector('table.pages'), zoom = wrap?.style.zoom;
  if (wrap) wrap.style.zoom = '';
  try {
    const blob = kind === 'xlsx'
      ? new Blob([await X.xlsx(/^chart-/.test(c.page.sub) ? c.page.sheetModel() : sheet, title.split(' - ')[0])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      : new Blob([await X.doc(sheet, title)], { type: 'application/msword' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${name}.${kind}` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } catch (x) {
    console.error(x);
    tell(`The ${kind === 'xlsx' ? 'Excel' : 'Word'} file could not be made.`, 'Try again, or download the PDF.');
  } finally {
    if (wrap) wrap.style.zoom = zoom;
    button.disabled = false;
  }
}

/* ---------- Weekly report print (BlueBookForms.weeklyReport on an A4 sheet) ---------- */

async function drawPrint(c) {
  if (/^\d{4}-\d{2}$/.test(c.page.sub || '')) return drawMonthlyPrint(c);
  if (/^mir-\d{4}-\d{2}$/.test(c.page.sub || '')) return drawInspectionPrint(c);
  if (c.page.sub === 'sdp') return drawSdpPrint(c);
  if (c.page.sub === 'profile') return drawProfilePrint(c);
  if (/^checklist-/.test(c.page.sub || '')) return drawChecklistPrint(c);
  if (/^chart-\d+$/.test(c.page.sub || '')) return drawChartPrint(c);
  if (/^apa-/.test(c.page.sub || '')) return drawAbstractPrint(c);
  if (/^(abstract|monthly)-/.test(c.page.sub || '')) return drawActualAbstractPrint(c);
  const { page, project, of, documents, weekly } = c;
  const report = weekly.find(r => r.uuid === page.sub);
  const back = `<a class="text-btn back" href="#/p/${esc(page.id)}/progress">${icon('arrow_back', 'sm')}Weekly reports</a>`;
  if (!report) { drawOnce(main, `${back}<p class="muted" role="alert">This weekly report was deleted or does not exist.</p>`); return; }
  // The file name "Save as PDF" offers, as the phone names it (BlueBookPrint.pdfName).
  document.title = `Weekly Report - ${(report.reportingWeek || '').replace(/^Week \d+: /, '')}`;
  const token = page.printToken = {};
  main.innerHTML = `<div class="print-bar no-print">${back}${printActions(c, 'Preparing photos…', 'doc')}</div>
    <p class="muted no-print print-note">A4, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb" id="sheet"></div></div>`;
  bindSignatories(c, 'weekly');
  // Photos are the report's uploaded images (PDFs and files not uploaded yet are left out, as on the phone).
  const titles = L.photoDetails(report.photoDetailsJson);
  const refs = L.attachmentList(report.attachedPhotoUrlsJson).filter(x => !L.isPdf(x));
  const photos = (await Promise.all(refs.map(async x => [await photoUrl(x), titles[x]?.title || '']))).filter(([src]) => src);
  if (page.printToken !== token || page !== s.page) return;
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = P.weeklyReportHtml({
    project, report, docs: documents, photos, banner: 'blue-book-header.png',
    letters: L.mergedLetters(of('contractor_letters'), documents), requests: of('developer_requests'),
    signatories: P.weeklySignatories(project, s.profile),
  });
  await Promise.all([...sheet.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
  if (page.printToken !== token) return;
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.innerHTML = `${icon('print', 'sm')}Print`;
  btn.onclick = () => window.print();
}

/**
 * A developer request's packaging checklist on its circular's form (K.checklistHtml), its saved ticks marked, for
 * `#/p/<id>/print/checklist-<request>` (Print on the Checklist dialog).
 */
async function drawChecklistPrint(c) {
  const { page, project, documents, cost } = c, token = page.printToken = {};
  const back = `<a class="text-btn back" href="#/p/${esc(page.id)}">${icon('arrow_back', 'sm')}Summary</a>`;
  const found = await checklistSubject(c, page.sub.slice('checklist-'.length));
  if (page.printToken !== token || page !== s.page) return;
  if (!found?.lists.length) { drawOnce(main, `${back}<p class="muted" role="alert">This request or billing was deleted or has no checklist.</p>`); return; }
  const { r, title, lists, first } = found;
  const read = name => getDoc(doc(db, 'users', s.user.uid, ...name)).then(x => x.data() || {}).catch(() => ({}));
  const [saved, names, typed] = await Promise.all([read(['checklists', r.uuid]), read(['memo', 'signatories']), read(['memo', 'checklist-names'])]);
  if (page.printToken !== token || page !== s.page) return;
  const list = lists.find(x => x.id === saved.list) || lists.find(x => x.id === first), order = M.orderOfRequest(r, documents);
  document.title = `Checklist - ${title}`; // the file name "Save as PDF" offers
  main.innerHTML = `<style>@page { margin: 12mm; }</style><div class="print-bar no-print">${back}<span class="print-actions"><button class="btn" id="do-print">${icon('print', 'sm')}Print</button></span></div>
    <p class="muted no-print print-note">A4. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb" id="sheet">${K.checklistHtml({ c: list, project, ticks: saved.ticks || [], ref: order ? M.shortLabel(order.documentName) : '', cost, preparer: names.prepared?.name || s.profile.name || '', names: typed[K.signersOf(list, cost).kind] || [] })}</div></div>`;
  document.getElementById('do-print').onclick = () => window.print();
}

/** The Project Profile sheet (BlueBookForms.projectProfile, Print on the Summary's profile card) for `#/p/<id>/print/profile`. */
function drawProfilePrint(c) {
  const { page, project, documents } = c;
  document.title = `Project Profile - ${project.name}`; // the file name "Save as PDF" offers, as on the phone
  // 12 mm page margins, as the phone prints this sheet (not the 6 mm of its full-page prints).
  main.innerHTML = `<style>@page { margin: 12mm; }</style><div class="print-bar no-print"><a class="text-btn back" href="#/p/${esc(page.id)}">${icon('arrow_back', 'sm')}Summary</a>
      <span class="print-actions">${downloadButtons('doc')}<button class="btn" id="do-print">${icon('print', 'sm')}Print</button></span></div>
    <p class="muted no-print print-note">A4, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb" id="sheet">${P.projectProfileHtml({
      project, docs: documents, asOf: today(), banner: 'blue-book-header.png',
      // The phone's Prepared By is the person printing; an account without an office reads as the district office.
      preparer: { name: s.profile.name || '', title: s.profile.title || '', office: s.profile.office || 'Bulacan District Office' },
    })}</div></div>`;
  bindSignatories(c, null);
  document.getElementById('do-print').onclick = () => window.print();
}

/**
 * The bar chart / S-curve with cash flow of one chart (Print on the Bar chart page and the Summary's card) for
 * `#/p/<id>/print/chart-<n>`, 0 the original: the office's sheet less its PERT/CPM network, which the app has no data
 * for. It is one long sheet cut into as many landscape pages as picked here (a page for every eight months unless
 * picked), to tape side by side, on the paper picked here (A3, the A4 sheet enlarged to the page, unless picked); both
 * are kept in this browser. A sheet taller than the page (many items) is drawn wider and shrunk onto it, so the
 * signers stay on the same pages. On the screen the whole sheet is shrunk to fit across, the cuts as dashed lines,
 * until Full size is pressed.
 * Website only. Its signers are the billing abstract's four, and Approved by is a line to sign.
 */
function drawChartPrint(c) {
  const { page, project, documents } = c, versions = L.chartVersions(project.barChartJson), index = Number(page.sub.slice(6)), version = versions[index];
  const back = `<a class="text-btn back" href="#/p/${esc(page.id)}/chart">${icon('arrow_back', 'sm')}Bar chart</a>`;
  if (!version) { drawOnce(main, `${back}<p class="muted" role="alert">This bar chart was removed or does not exist.</p>`); return; }
  const name = i => versions[i].label || `Chart ${i + 1}`, choices = [0, 1, 2, 3, 4, 5, 6], asked = Number(kept(c, 'chart-pages') ?? 0), pages = choices.includes(asked) ? asked : 0, paper = /A4/.test(kept(c, 'chart-paper')) ? 'A4' : 'A3';
  const build = wide => P.barChartPages({ project, docs: documents, version, index, pages, wide, signatories: P.billingSignatories(project, s.profile), banner: 'blue-book-header.png' }), sheets = build(285);
  document.title = `Bar Chart - ${name(index)}`; // the file name "Save as PDF" offers
  main.innerHTML = `<style>@page { size: ${paper} landscape; }</style><div class="print-bar no-print">${back}${printActions(c, 'Print', 'xlsx')}</div>
    <div class="print-opts no-print">${versions.length > 1 ? `<div class="chips" role="group" aria-label="Chart">${versions.map((_, i) => `<button type="button" data-chart="${i}" aria-pressed="${i === index}">${esc(name(i))}</button>`).join('')}</div>` : ''}
      <label class="field row">Pages to join<select id="chart-pages">${choices.map(n => `<option value="${n}"${n === pages ? ' selected' : ''}>${n || `Auto (${sheets.length})`}</option>`).join('')}</select></label>
      <label class="field row">Paper<select id="chart-paper">${['A3', 'A4'].map(p => `<option${p === paper ? ' selected' : ''}>${p}</option>`).join('')}</select></label>
      <div class="chips"><button type="button" id="chart-big" aria-pressed="false">Full size</button></div>
      <p class="muted print-note">${paper} landscape, ${sheets.length === 1 ? 'one page' : `one long sheet on ${sheets.length} pages: tape them side by side, cut where the dashed lines are`}. Pick ${paper} as the paper in the print window. The PERT/CPM network is not drawn.</p></div>
    <div class="bb-scroll"><div class="bb full land tiles" id="sheet">${sheets.join('')}</div></div>`;
  // A landscape A4 holds 198 mm down (196 here, for the rounding): a taller sheet is drawn that much wider and shrunk onto the page, which it then still fills across.
  // A3 is the A4 page enlarged ((420 - 12) / (297 - 12)). A millimetre is 96/25.4 px.
  const sheet = document.getElementById('sheet'), PX = 96 / 25.4, shrink = Math.min(1, 196 * PX / sheet.firstElementChild.offsetHeight);
  if (shrink < 1) sheet.innerHTML = build(285 / shrink).join('');
  sheet.style.setProperty('--z', shrink * (paper === 'A3' ? 1.43 : 1));
  document.getElementById('chart-big').onclick = e => e.target.setAttribute('aria-pressed', sheet.classList.toggle('big')); // to read it: full size, scrolled sideways
  // The whole sheet across the screen, however many pages long, with its 6 mm around it.
  new ResizeObserver(() => sheet.style.setProperty('--fit', Math.min(1, (sheet.parentElement.clientWidth - 2) / ((sheets.length * 285 / shrink + 12) * PX)))).observe(sheet.parentElement);
  main.querySelectorAll('[data-chart]').forEach(b => { b.onclick = () => { location.hash = `#/p/${page.id}/print/chart-${b.dataset.chart}`; }; });
  for (const [id, value] of [['chart-pages', Number], ['chart-paper', String]]) document.getElementById(id).onchange = e => { keep(c, id, value(e.target.value)); drawChartPrint(c); document.getElementById(id).focus(); };
  // Excel: the chart as an item a row and its bars in 5-day cells, with the print's heading and signers.
  page.sheetModel = () => {
    const sig = P.billingSignatories(project, s.profile), cost = (version.items || []).reduce((t, i) => t + (Number(i.amount) || 0), 0);
    const end = index > 0 ? L.revisedCompletion(project, documents) ?? L.effectiveCompletion(project) : project.completionDateOriginal;
    const signer = (title, k) => [title, sig[`${k}Name`], [sig[`${k}Position`], sig[`${k}Office`]].filter(x => (x || '').trim()).join('\n')];
    return globalThis.SheetExport.chartModel(version, {
      name: `${name(index)}${index > 0 ? ` · from ${P.longDate(version.effective)}` : ''}`, durationDays: index > 0 ? 0 : project.contractDurationDays,
      rows: [['PROJECT TITLE', project.name, 'CONTRACT COST', P.peso(cost)], ['LOCATION', project.location, 'CONTRACT DURATION', `${project.contractDurationDays ?? 0} calendar days`],
        ['CONTRACTOR', project.contractor, 'CONTRACT PERIOD', `${P.longDate(project.dateStarted)} - ${P.longDate(end)}`]],
      banner: 'blue-book-header.png',
      signers: [signer('Prepared by:', 'prepared'), signer('Checked by:', 'checked'), signer('Reviewed by:', 'reviewed'), signer('Recommending Approval:', 'recommended'), ['Approved by:', '', '']],
    });
  };
  bindSignatories(c, 'billing');
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.onclick = () => window.print();
}

/**
 * The abstract of the actual work, the detailed one (BlueBookForms.actualAbstract, Print abstract on the Actual
 * Accomplishment tab) for `#/p/<id>/print/abstract-<as-of date>`: every row of the abstract of that date. The
 * Monthly view's is `#/p/<id>/print/monthly-<date>`: the same sheet from the month's computed abstract (L.monthlyAbstract).
 */
function drawActualAbstractPrint(c) {
  const { page, project, documents } = c, monthly = page.sub.startsWith('monthly-'), asOf = page.sub.slice(page.sub.indexOf('-') + 1);
  const made = monthly ? L.monthlyAbstract(c.of('project_abstracts'), asOf) : null;
  const abstract = made ? made.abstract : abstractsOf(c).list.find(a => a.asOf === asOf);
  const back = `<a class="text-btn back" href="#/p/${esc(page.id)}/actual/${monthly ? 'monthly/' : ''}${esc(asOf)}">${icon('arrow_back', 'sm')}Actual Accomplishment</a>`;
  if (!abstract) { drawOnce(main, `${back}<p class="muted" role="alert">${esc(made?.error || 'This abstract was deleted or does not exist.')}</p>`); return; }
  document.title = `Abstract of Physical Accomplishment - As of ${L.displayDate(asOf)}`; // the file name "Save as PDF" offers
  main.innerHTML = `<style>@page { size: A4 landscape; }</style><div class="print-bar no-print">${back}${printActions(c, 'Print', 'xlsx')}</div>
    <p class="muted no-print print-note">A4 landscape, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb full land" id="sheet">${P.actualAbstractHtml({
      project, docs: documents, abstract, signatories: P.monthlySignatories(project, s.profile), banner: 'blue-book-header.png',
    })}</div></div>`;
  P.fitWidth(document.getElementById('sheet'));
  bindSignatories(c, 'monthly');
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.onclick = () => window.print();
}

/**
 * The billing abstract the contractor attaches before a billing (BlueBookForms.billingAbstract, Print billing abstract
 * on the Actual Accomplishment tab) for `#/p/<id>/print/apa-<as-of date>`: the uploaded abstract of that date in the
 * district's billing format. This billing's figures are typed above the sheet and never saved; they are kept on the
 * page (page.billing) so a redraw for an arriving record keeps them, and only the sheet redraws as they are typed.
 */
function drawAbstractPrint(c) {
  const { page, project, records, documents, payments } = c, asOf = page.sub.slice(4);
  const abstract = abstractsOf(c).list.find(a => a.asOf === asOf);
  const back = `<a class="text-btn back" href="#/p/${esc(page.id)}/actual/${esc(asOf)}">${icon('arrow_back', 'sm')}Actual Accomplishment</a>`;
  if (!abstract) { drawOnce(main, `${back}<p class="muted" role="alert">This abstract was deleted or does not exist.</p>`); return; }
  document.title = `Billing Abstract - As of ${L.displayDate(asOf)}`; // not the detailed abstract's name, so the two PDFs do not replace each other
  // A community facility's sheet is the abstract's own rows: only the period is typed.
  const facility = L.isCommunityFacility(project.projectType);
  const [acquisition, development, housing] = facility ? [0, 0, 0] : L.abstractLineAmounts(abstract);
  const typed = page.billing ??= { covered: '', lots: '', development: '', m1: '', m2: '' };
  const box = (name, label, attrs = ' inputmode="decimal" placeholder="0"') => `<label class="field">${label}<input name="${name}" autocomplete="off" value="${esc(typed[name])}"${attrs}></label>`;
  // The box being typed in, when a record arrives mid-typing: it keeps the cursor after the redraw.
  const active = document.activeElement?.closest?.('#apa-typed') ? document.activeElement : null;
  main.innerHTML = `<style>@page { size: A4 landscape; }</style><div class="print-bar no-print">${back}${printActions(c, 'Print', 'xlsx')}</div>
    <p class="muted no-print print-note">A4 landscape, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    ${section('This billing', 'receipt_long', `<div class="apa-typed" id="apa-typed">${box('covered', 'Period covered', '')}
        ${acquisition > 0 ? box('lots', 'Land acquisition (lots)') : ''}${development > 0 ? box('development', 'Land development (lots)') : ''}
        ${housing > 0 ? box('m1', 'Milestone 1 (units)') + box('m2', 'Milestone 2 (units)') : ''}</div>
      <p class="muted small">${facility ? `The sheet is the abstract as of ${esc(L.displayDate(asOf))}.` : `Previous is what the billings saved up to ${esc(L.displayDate(asOf))} came to.`} Nothing typed here is saved.</p>
      <div class="n-watch" id="apa-warn" role="status"></div>`, 'no-print')}
    <div class="bb-scroll"><div class="bb full land" id="sheet"></div></div>`;
  // A blank or unreadable number is 0 (parseAmount takes no minus sign, so a negative is 0 too).
  const number = text => L.parseAmount(text) ?? 0;
  let warnings = [];
  const drawSheet = () => {
    const units = L.abstractUnits(project, L.lotSummary(records).saleable);
    const period = { covered: typed.covered, lots: number(typed.lots), development: number(typed.development), m1: number(typed.m1), m2: number(typed.m2) };
    document.getElementById('sheet').innerHTML = P.billingAbstractHtml({
      project, docs: documents, payments, abstract, units, period,
      signatories: P.billingSignatories(project, s.profile), banner: 'blue-book-header.png',
    });
    P.fitWidth(document.getElementById('sheet'));
    // Billed above the work done is only warned of: the sheet still prints.
    warnings = facility ? [] : L.billingAbstractWarnings(abstract, L.billingAbstract(project, documents, payments, abstract, period, units));
    document.getElementById('apa-warn').innerHTML = warnings.map(w => `<p>${icon('warning', 'sm')}${esc(w)}</p>`).join('');
  };
  drawSheet();
  const boxes = document.getElementById('apa-typed');
  boxes.oninput = e => { typed[e.target.name] = e.target.value; drawSheet(); };
  if (active) { const again = boxes.querySelector(`[name="${active.name}"]`); again?.focus(); again?.setSelectionRange(active.selectionStart, active.selectionEnd); }
  bindSignatories(c, 'billing');
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.onclick = async () => {
    if (warnings.length && !await ask('The billing is above the actual accomplishment. Print anyway?', { action: 'Print anyway', detail: warnings.join(' ') })) return;
    window.print();
  };
}

/** The monthly form (BlueBookForms.monthlyReport) for `#/p/<id>/print/2026-09`. */
async function drawMonthlyPrint(c) {
  const { page, project, of, documents, payments, weekly } = c;
  const month = P.monthName(page.sub);
  page.month = month; page.chips.progress = 'Monthly'; // the back link returns to this month
  document.title = `Monthly Report - ${month}`;
  const token = page.printToken = {};
  main.innerHTML = `<div class="print-bar no-print"><a class="text-btn back" href="#/p/${esc(page.id)}/progress">${icon('arrow_back', 'sm')}Monthly reports</a>
      ${printActions(c, 'Preparing…', 'doc', true)}</div>
    <p class="muted no-print print-note">A4, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb" id="sheet"></div></div>`;
  bindSignatories(c, 'monthly');
  const saved = of('monthly_reports').find(r => (r.reportingMonth || '').trim().toLowerCase() === month.toLowerCase());
  const recommend = document.getElementById('recommendations');
  if (recommend) recommend.onclick = () => recommendationsForm(c, month, saved);
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = P.monthlyReportHtml({
    project, month: page.sub, weeks: L.monthReports(weekly, month), payments, issues: of('project_issues'), docs: documents,
    saved, declarations: of('unworkable_declarations'),
    signatories: P.monthlySignatories(project, s.profile), banner: 'blue-book-header.png',
  });
  await Promise.all([...sheet.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
  if (page.printToken !== token) return;
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.innerHTML = `${icon('print', 'sm')}Print`;
  btn.onclick = () => window.print();
}

/** The Monthly Inspection Report (BlueBookForms.monthlyInspection) for `#/p/<id>/print/mir-2026-09`; its photos are the ones chosen on the Monthly tab. */
async function drawInspectionPrint(c) {
  const { page, project, of, documents, weekly } = c;
  const key = page.sub.slice(4), month = P.monthName(key);
  page.month = month; page.chips.progress = 'Monthly'; // the back link returns to this month
  document.title = `Monthly Inspection Report - ${month}`;
  const token = page.printToken = {};
  main.innerHTML = `<div class="print-bar no-print"><a class="text-btn back" href="#/p/${esc(page.id)}/progress">${icon('arrow_back', 'sm')}Monthly reports</a>
      ${printActions(c, 'Preparing photos…', 'doc')}</div>
    <p class="muted no-print print-note">A4, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <div class="bb-scroll"><div class="bb" id="sheet"></div></div>`;
  bindSignatories(c, 'monthly');
  const { weeks, previous } = P.inspectionWeeks(weekly, key);
  const saved = of('monthly_reports').find(r => (r.reportingMonth || '').trim().toLowerCase() === month.toLowerCase());
  const inspection = L.inspectionOf(saved?.inspectionJson);
  // The photos chosen on the Monthly tab, with their titles from the weekly reports; one that will not open is left out, as on the phone.
  const details = Object.assign({}, ...weeks.map(w => L.photoDetails(w.photoDetailsJson)));
  const photos = [];
  for (const ref of inspection.photos) {
    const src = await photoUrl(ref);
    if (src) photos.push({ src, title: details[ref]?.title || '', takenAt: details[ref]?.takenAt || '' });
  }
  if (page.printToken !== token || page !== s.page) return;
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = P.monthlyInspectionHtml({
    project, month: key, weeks, previous, docs: documents, issues: of('project_issues'),
    letters: L.mergedLetters(of('contractor_letters'), documents), inspection, photos,
    // shortcut: weather comes only from the logs synced with weekly reports, as on the monthly form.
    weather: weekly.flatMap(r => (Array.isArray(r._weather) ? r._weather : [])),
    signatories: P.monthlySignatories(project, s.profile), banner: 'blue-book-header.png', declarations: of('unworkable_declarations'),
  });
  await Promise.all([...sheet.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
  if (page.printToken !== token) return;
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.innerHTML = `${icon('print', 'sm')}Print`;
  btn.onclick = () => window.print();
}

/** The Status of Construction print (PrintPlanDialog + BlueBookForms.sdpPlan) for `#/p/<id>/print/sdp`. */
async function drawSdpPrint({ page, project, records }) {
  const sites = L.sdpSites(records);
  // PrintPlanDialog: several sites start as all sites on a landscape page; the choice stays once made.
  const st = (page.sdp ||= {});
  const all = st.all ?? sites.length > 1, landscape = st.landscape ?? sites.length > 1;
  const current = sites.find(x => x.site === page.lots?.site) || sites[0];
  const chosen = all && sites.length > 1 ? sites : current ? [current] : [];
  const many = chosen.length > 1;
  page.chips.progress = 'Lots'; // the back link returns to the Lots view
  document.title = `SDP Progress - ${project.name}`;
  const token = page.printToken = {};
  const opt = (value, label, on) => `<option value="${value}"${on ? ' selected' : ''}>${esc(label)}</option>`;
  main.innerHTML = `${landscape ? '<style>@page { size: A4 landscape; }</style>' : ''}
    <div class="print-bar no-print"><a class="text-btn back" href="#/p/${esc(page.id)}/progress">${icon('arrow_back', 'sm')}Lots</a>
      <div class="print-opts">
        ${sites.length > 1 ? `<label class="field">Sites<select id="sdp-sites">${opt('all', `All ${sites.length} sites on one page`, all)}${opt('one', `${current.site || 'Main site'} only`, !all)}</select></label>` : ''}
        <label class="field">Page<select id="sdp-page">${opt('l', many ? 'Landscape: sites side by side' : 'Landscape', landscape)}${opt('p', many ? 'Portrait: sites one above the other' : 'Portrait', !landscape)}</select></label>
        <button class="btn" id="do-print" disabled>${icon('print', 'sm')}Drawing the plan…</button></div></div>
    <p class="muted no-print print-note">A4, as the phone prints it. Choose "Save as PDF" in the print window to keep a copy.</p>
    <p class="error no-print" id="sdp-note" hidden></p>
    <div class="bb-scroll"><div class="bb full${landscape ? ' land' : ''}" id="sheet"></div></div>`;
  const sitesSel = document.getElementById('sdp-sites');
  if (sitesSel) sitesSel.onchange = () => { st.all = sitesSel.value === 'all'; if (st.all) st.landscape = true; drawProject(page); };
  document.getElementById('sdp-page').onchange = e => { st.landscape = e.target.value === 'l'; drawProject(page); };
  const sheet = document.getElementById('sheet');
  if (!chosen.length) { sheet.innerHTML = '<p>No subdivision plan uploaded yet.</p>'; return; }
  let plans;
  try { plans = await Promise.all(chosen.map(x => planDrawing(x))); } catch (e) {
    console.error('SDP print', e);
    if (page.printToken === token) sheet.innerHTML = `<p>The plan could not be drawn (${esc(e.message || e)}).</p>`;
    return;
  }
  if (page.printToken !== token || page !== s.page) return;
  // The form still prints when a plan PDF cannot be loaded: its lots are drawn on blank paper (the phone prints nothing then).
  const missing = chosen.filter((x, i) => plans[i].problem);
  if (missing.length) {
    const note = document.getElementById('sdp-note');
    note.hidden = false;
    note.textContent = `The plan PDF of ${missing.map(x => x.site || 'Main site').join(' and ')} could not be loaded in this browser (${plans.find(x => x.problem).problem}), so ${missing.length > 1 ? 'their' : 'its'} lots are drawn without the plan. Try again, or another browser.`;
  }
  sheet.innerHTML = P.sdpPlanHtml({
    project, landscape, asOf: today(), banner: 'blue-book-header.png',
    sheets: chosen.map((x, i) => ({ site: x.site, image: plans[i].image, summary: L.sdpSummary(x.lots) })),
  });
  // Wait for load, not decode(): decode() of a big data-URI plan can stay pending in a tab that is not painting.
  await Promise.all([...sheet.querySelectorAll('img')].map(img => (img.complete ? null : new Promise(done => { img.onload = img.onerror = done; }))));
  if (page.printToken !== token) return;
  const btn = document.getElementById('do-print');
  btn.disabled = false;
  btn.innerHTML = `${icon('print', 'sm')}Print`;
  btn.onclick = () => window.print();
}

/** A stored file's bytes (the plan PDF to print, a file to copy to Drive): a plain download first, then the Storage SDK's own request if the browser refuses that one. */
async function planBytes(refText) {
  const path = L.storagePathOf(refText);
  if (!path) throw new Error('the PDF is not uploaded yet');
  try {
    const url = await photoUrl(refText);
    if (!url) throw new Error('the PDF is not uploaded yet');
    // no-store: a copy cached when the PDF was opened from its link may lack the CORS header the browser needs here.
    // Range: download managers such as IDM take over a plain PDF download (the page then gets "Failed to fetch"),
    // but leave a partial (206) answer alone; bytes=0- is still the whole file.
    const res = await fetch(url, { cache: 'no-store', headers: { Range: 'bytes=0-' } });
    if (!res.ok) throw new Error(`download failed, ${res.status}`);
    return await res.arrayBuffer();
  } catch (e) {
    console.error('SDP print: the plan PDF download failed; trying the Storage SDK', e);
    // The SDK retries a refused download for up to two minutes; give up sooner and print without the plan.
    return Promise.race([getBytes(ref(storage, path)), new Promise((_, fail) => setTimeout(() => fail(new Error(`download refused: ${e.message}`)), 15000))]);
  }
}

const PLAN_CACHE = 'plan-pdfs';
/**
 * The plan PDF's bytes, downloaded once and kept in the browser (Attachments.ensureLocal on the phone): an uploaded
 * file is never replaced under its name, so a kept copy stays right. Without Cache Storage (not https) it downloads each time.
 * shortcut: every plan opened is kept until Sign out; prune old ones if browsers start to complain about space.
 */
async function planPdfBytes(refText) {
  const key = `/plan-pdf/${L.storagePathOf(refText)}`;
  const box = await globalThis.caches?.open(PLAN_CACHE).catch(() => null);
  const kept = await box?.match(key);
  if (kept) return kept.arrayBuffer();
  const data = await planBytes(refText);
  // A copy: pdf.js hands `data` to its worker, which empties it.
  box?.put(key, new Response(data.slice(0))).catch(() => {});
  return data;
}

let pdfjs;
/** The plan PDF opened with pdf.js; the caller destroys it. */
async function openPlan(refText) {
  const data = await planPdfBytes(refText);
  pdfjs ||= await import('./vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.mjs';
  // shortcut: no CJK cmaps are bundled; a plan with CJK text in non-embedded fonts would draw that text wrong.
  return pdfjs.getDocument({ data, isEvalSupported: false, standardFontDataUrl: 'vendor/pdfjs/standard_fonts/' }).promise;
}

let planScanned = null; // [plan and file, its scan]: kept for the last plan, so clicks on it are quick
/**
 * ProjectViewModel.planMask and PlanLabels.read: the plan PDF's first page as line pixels (`dark`, `width` x `height`,
 * about 3200 on the long side, where a typical lot is tens of pixels wide) and its words (`page`, in points), for
 * L.findLots, L.traceLot and L.lotNames.
 */
function planScan(plan) {
  const key = `${plan.uuid}|${plan.pdfFileUrl}`;
  if (planScanned?.[0] !== key) {
    const scan = (async () => {
      const doc = await openPlan(plan.pdfFileUrl);
      try {
        const page = await doc.getPage(1), base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 3200 / Math.max(base.width, base.height) });
        const width = Math.trunc(viewport.width), height = Math.trunc(viewport.height);
        const ctx = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        await page.render({ canvasContext: ctx, viewport, intent: 'print' }).promise;
        const rgba = ctx.getImageData(0, 0, width, height).data, dark = new Uint8Array(width * height);
        for (let p = 0, i = 0; p < dark.length; p++, i += 4) dark[p] = 299 * rgba[i] + 587 * rgba[i + 1] + 114 * rgba[i + 2] < 225000 ? 1 : 0;
        // Each word with its middle and letter height, as shown on the page (y down). A run of text is cut at its
        // spaces, each word placed along the run by its letters. A plan whose text cannot be read names no lot.
        const words = [];
        for (const item of (await page.getTextContent().catch(() => ({ items: [] }))).items) {
          const text = item.str || '', [a, b, up, v, e, f] = item.transform, run = Math.hypot(a, b) || 1, rise = Math.hypot(up, v) || 1;
          for (const m of text.matchAll(/\S+/g)) {
            const along = item.width * (m.index + m[0].length / 2) / text.length, above = item.height * 0.35;
            const [x, y] = base.convertToViewportPoint(e + a / run * along + up / rise * above, f + b / run * along + v / rise * above);
            words.push({ text: m[0], x, y, size: Math.max(item.height, item.width / text.length / 0.6) });
          }
        }
        return { dark, width, height, page: { words, width: base.width, height: base.height } };
      } finally {
        doc.destroy();
      }
    })();
    planScanned = [key, scan];
    scan.catch(() => { if (planScanned?.[1] === scan) planScanned = null; });
  }
  return planScanned[1];
}

/**
 * ProjectViewModel.sdpPlanImage: the plan's first page inside its frame (saved, or around all lots) at about 300 dpi
 * across A4, each lot filled with its colour and outlined (unless `withLots` is false), turned the way the plan is turned
 * on screen; `whole` draws the whole page instead of the frame. Returns {image: PNG data URI, width, height, place(x, y) →
 * that plan point in image pixels, at(px, py) → the plan point under an image pixel, page: the PDF page's size in
 * points, problem}; when the PDF cannot be loaded, `problem` says why and the lots are drawn alone.
 */
async function planDrawing({ plan, lots }, withLots = true, whole = false) {
  let doc = null, problem = '';
  try {
    doc = await openPlan(plan.pdfFileUrl);
  } catch (e) {
    console.error('SDP print: the plan PDF could not be loaded', e);
    problem = e.code || e.message || String(e);
  }
  try {
    const pdfPage = doc && await doc.getPage(1);
    // shortcut: without the PDF its page size is unknown, so the lots go on an A4 landscape page; shapes may stretch.
    const base = pdfPage ? pdfPage.getViewport({ scale: 1 }) : { width: 842, height: 595 };
    const polys = lots.map(l => [l, L.lotPolygon(l)]);
    const f = (!whole && (L.parseFrame(plan.frame) || L.frameAround(polys.map(p => p[1])))) || [0, 0, 1, 1];
    const fw = (f[2] - f[0]) * base.width, fh = (f[3] - f[1]) * base.height;
    const sc = 2800 / Math.max(fw, fh);
    const w = Math.max(1, Math.trunc(fw * sc)), h = Math.max(1, Math.trunc(fh * sc));
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    if (pdfPage) {
      const viewport = pdfPage.getViewport({ scale: sc, offsetX: -f[0] * base.width * sc, offsetY: -f[1] * base.height * sc });
      await pdfPage.render({ canvasContext: ctx, viewport, intent: 'print' }).promise;
    }
    const px = (x, y) => [(x - f[0]) / (f[2] - f[0]) * w, (y - f[1]) / (f[3] - f[1]) * h];
    const unpx = (a, b) => [f[0] + a / w * (f[2] - f[0]), f[1] + b / h * (f[3] - f[1])], page = [base.width, base.height];
    ctx.lineWidth = 2;
    for (const [l, pts] of withLots ? polys : []) {
      if (pts.length < 3) continue;
      ctx.beginPath();
      pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](...px(x, y)));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = L.lotPrintHex(l);
      ctx.globalAlpha = 115 / 255;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
    const deg = ((Number(plan.rotation) || 0) % 360 + 360) % 360;
    if (!deg) return { image: canvas.toDataURL('image/png'), width: w, height: h, place: px, at: unpx, page, problem };
    const rad = deg * Math.PI / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
    const out = Object.assign(document.createElement('canvas'), { width: Math.round(w * cos + h * sin), height: Math.round(w * sin + h * cos) });
    // The same clockwise turn about the centre, for points.
    const c = Math.cos(rad), sn = Math.sin(rad);
    const place = (x, y) => { const [a, b] = px(x, y), dx = a - w / 2, dy = b - h / 2; return [dx * c - dy * sn + out.width / 2, dx * sn + dy * c + out.height / 2]; };
    const o = out.getContext('2d');
    o.fillStyle = '#fff';
    o.fillRect(0, 0, out.width, out.height);
    o.translate(out.width / 2, out.height / 2);
    o.rotate(rad); // clockwise, as Matrix.postRotate on the phone
    o.drawImage(canvas, -w / 2, -h / 2);
    const at = (a, b) => { const dx = a - out.width / 2, dy = b - out.height / 2; return unpx(dx * c + dy * sn + w / 2, dy * c - dx * sn + h / 2); };
    return { image: out.toDataURL('image/png'), width: out.width, height: out.height, place, at, page, problem };
  } finally {
    doc?.destroy();
  }
}

/* ---------- Files and site photos from Storage ---------- */

const photoUrls = new Map();
/** Resolves an `nhafile:` ref to a download URL once; a missing file or no read access gives null. */
function photoUrl(refText) {
  const path = L.storagePathOf(refText);
  if (!path) return Promise.resolve(null);
  if (!photoUrls.has(path)) photoUrls.set(path, getDownloadURL(ref(storage, path)).catch(x => {
    // Phones send a record before its photo, so a missing file is asked for again a minute later.
    if (x?.code === 'storage/object-not-found') setTimeout(() => photoUrls.delete(path), 60_000);
    else if (x?.code !== 'storage/unauthorized') photoUrls.delete(path);
    return null;
  }));
  return photoUrls.get(path);
}

async function showPhoto(refText, box) {
  const url = await photoUrl(refText);
  if (url && box?.isConnected) { box.classList.add('has'); box.innerHTML = `<img src="${esc(url)}" alt="Latest site photo">`; }
}

function loadPhotos(root) {
  root.querySelectorAll('.photo[data-ref]').forEach(async box => {
    const url = await photoUrl(box.dataset.ref);
    if (url && box.isConnected) box.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
  });
}

/** Fills in each attached-file link and thumbnail; one Storage cannot give says so. */
function loadFiles(root) {
  root.querySelectorAll('[data-file]').forEach(async a => {
    if (a.dataset.alt) a.setAttribute('aria-label', a.dataset.alt); // a thumbnail is only an icon until its photo loads
    const url = await photoUrl(a.dataset.file);
    if (!a.isConnected) return;
    if (!url) {
      a.classList.add('gone');
      a.title = 'This file is not in the cloud, or this account cannot open it.';
      if (a.classList.contains('thumb')) a.insertAdjacentHTML('beforeend', '<small>Not available</small>');
      return;
    }
    a.href = url;
    if (a.classList.contains('thumb')) a.innerHTML = `<img src="${esc(url)}" alt="${esc(a.dataset.alt || '')}" loading="lazy">`;
  });
}
