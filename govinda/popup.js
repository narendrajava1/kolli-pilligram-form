import { t, LANGS, LOCALES } from './i18n.js';
import {
  MODES, GENDERS, ID_TYPES, BLOOD_GROUPS, VISA_TYPES, EMPLOYMENT, CONTACT_FIELDS, ADDRESS_FIELDS, DEFAULT_RELEASES,
  getSettings, saveSettings, getReleases, saveReleases, nextOccurrence, groupPlan, duplicateIds, sameIdOthers,
  openVault, updateData, savesSettled, unlock, lock, setPassword, removePassword, resetAll, PRIVACY_URL, SITE_URL, SITE_ORIGINS,
  exportBackup, importBackup, normalizePerson, normalizeContact, validatePerson, validateContact, contactAdvice, personAge, isUnder12, maskId,
  activeFamily, familyMembers, fillList, pickFamily, removePerson, TICKET_MODES, liveRelease, releaseMode, applyReleasePlan, readiness,
  pageMode, isTtdUrl, LockedError, VaultError,
} from './shared.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const FULL = params.has('full'); // opened as a normal tab (needed for file pickers, which close popups)
// One codebase for Chrome, Firefox and Firefox for Android: the differences are a few APIs and the popup's size.
const IS_FIREFOX = navigator.userAgent.includes('Firefox');
const SHORTCUTS_URL = IS_FIREFOX ? 'https://support.mozilla.org/kb/manage-extension-shortcuts-firefox' : 'chrome://extensions/shortcuts';

let S; // settings
let D; // { people, contact }
let R; // releases
let ENC = false;
let tab = params.get('tab') || 'people';
let draft = null; // person being added / edited
let famDraft = null; // family being added / edited
let resumable = null; // unsaved form from an earlier popup: offered on the list, not forced open
let shownView = '';
let pwOffer = false; // the padlock button asked for the optional password card
let herePage = null; // booking type of the booking page this popup was opened over, if it says
let onToolbar = true; // the extension is pinned (no need for the pin tip)
let onPageOn = false; // Chrome has allowed the on-page Fill button on the booking site's site
let formError = '';
let result = null; // last fill result { kind, lines }
let ticking = false;
const settingsMsg = {};
const openSections = {};

const T = (k, v) => t(S.lang, k, v);

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  put(n, ...kids);
  return n;
}

function put(parent, ...kids) {
  parent.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false && k !== ''));
  return parent;
}

async function guard(fn) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof LockedError) showLock();
    else throw e;
  }
}

// Unsaved pilgrim form survives the popup closing (it closes whenever you click the page).
// The form is copied when the save is scheduled: the caller may clear `draft` straight after (padlock, tab switch).
let draftTimer;
const keepDraft = () => {
  clearTimeout(draftTimer);
  const snap = draft && { ...draft, _at: Date.now() };
  draftTimer = setTimeout(() => chrome.storage.session.set({ draft: snap }), 150);
};
const dropDraft = () => {
  clearTimeout(draftTimer);
  return chrome.storage.session.remove('draft');
};
// The family form survives the popup closing the same way.
let famTimer;
const keepFamDraft = () => {
  clearTimeout(famTimer);
  const snap = famDraft && { ...famDraft, members: [...famDraft.members], contact: { ...famDraft.contact }, _at: Date.now() };
  famTimer = setTimeout(() => chrome.storage.session.set({ famDraft: snap }), 150);
};
const dropFamDraft = () => {
  clearTimeout(famTimer);
  return chrome.storage.session.remove('famDraft');
};

// ---------- boot / lock ----------

async function init() {
  [S, R] = await Promise.all([getSettings(), getReleases()]);
  document.documentElement.lang = S.lang;
  document.body.classList.toggle('full', FULL);
  document.body.classList.toggle('big', S.bigText);
  // On a phone (Firefox for Android) the popup opens as a full-screen overlay: fluid layout, bigger touch targets.
  // (Guarded: a page opened in an unusual context may get only part of the API; the popup must still draw.)
  const platform = chrome.runtime.getPlatformInfo ? await chrome.runtime.getPlatformInfo().catch(() => ({})) : {};
  document.body.classList.toggle('android', platform.os === 'android' || params.has('android')); // ?android=1 previews that layout
  if (!S.agreedAt) return showAgree();
  try {
    ({ data: D, enc: ENC } = await openVault());
  } catch (e) {
    if (e instanceof LockedError) return showLock();
    // The saved details can't be opened with the key this browser holds: drop it and ask for the password again
    // (the lock screen also offers Reset, for data that really is damaged).
    if (e instanceof VaultError) { await lock(); return showLock(T('vaultDamaged')); }
    throw e;
  }
  await openApp();
}

async function openApp() {
  const { draft: saved, famDraft: savedFam } = await chrome.storage.session.get(['draft', 'famDraft']);
  if (saved) {
    const fresh = Date.now() - (saved._at || 0) < 10 * 60000;
    delete saved._at;
    // Reopen a form that was just being edited (the popup closes on any page click) or sent to a full tab for an
    // upload. An older leftover waits behind a link on the list, so Fill stays one click away; ?tab= always wins.
    if (!params.has('tab') && (FULL || fresh)) { draft = saved; tab = 'people'; } else resumable = saved;
  }
  // A family form being filled in a moment ago comes back too; an old one is dropped (nothing in it is lost data).
  if (savedFam && Array.isArray(savedFam.members)) {
    const fresh = Date.now() - (savedFam._at || 0) < 10 * 60000;
    const addingFromIt = saved?._toFamDraft; // a pilgrim was being added from this family form
    // While a new pilgrim is being added from it, the family form stays however long that takes.
    if (draft?._toFamDraft || (!draft && !addingFromIt && !params.has('tab') && fresh)) {
      delete savedFam._at;
      famDraft = savedFam;
      tab = 'people';
    } else if (!fresh && !addingFromIt) dropFamDraft(); // a fresh one opened with ?tab= waits for the next popup
  }
  onToolbar = chrome.action?.getUserSettings ? await chrome.action.getUserSettings().then((u) => u.isOnToolbar !== false).catch(() => true) : true;
  onPageOn = (await chrome.permissions.contains({ origins: SITE_ORIGINS }).catch(() => false)) && (!S || S.onPageButton !== false);
  // Opened over a the booking site booking page: that page's booking type decides which release plan may apply, and it is
  // shown now (Fill would switch to it anyway), so the count and warnings match before filling.
  let here = null;
  if (!FULL) {
    [here] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    herePage = (here && pageMode(here.url || '', S.mode)) || null;
    // The on-page button is on and this is a the booking site tab: make sure the tab has it (a tab opened before the permission
    // was given, or before an update, has none until then; onpage.js keeps a single button per page).
    if (onPageOn && here?.id && isTtdUrl(here.url || '')) chrome.scripting.executeScript({ target: { tabId: here.id }, files: ['govinda/onpage.js'] }).catch(() => {});
  }
  // Release day: pick the planned family and booking type (once per opening).
  if (await applyReleasePlan(Date.now(), herePage)) {
    [S, R] = await Promise.all([getSettings(), getReleases()]);
    ({ data: D, enc: ENC } = await openVault());
    herePage = (here && pageMode(here.url || '', S.mode)) || null; // a Srivari page keeps the plan's individual/group
  }
  if (herePage && herePage !== S.mode) S = await saveSettings({ mode: herePage, groupDone: [], groupLast: '', groupAt: 0 });
  $('#lockScreen').hidden = true;
  $('#app').hidden = false;
  render();
  if (!ticking) { ticking = true; setInterval(tick, 1000); }
  await finishPendingFill();
}

// Another page (a full tab, the popup, the background fill) changed storage: pick it up.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !D) return;
  guard(async () => {
    if (changes.settings) S = await getSettings();
    if (changes.releases) R = await getReleases();
    if (changes.vault) ({ data: D, enc: ENC } = await openVault());
    // Don't redraw under a half-typed form or contact box.
    if (!draft && !famDraft && tab !== 'contact' && !(tab === 'releases' && changes.releases)) render();
  });
});

// The on-page button was turned on or off (here, in Settings, or in Chrome's own extension controls): redraw the offer.
chrome.permissions?.onAdded?.addListener(() => { onPageOn = true; if (D && !draft && !famDraft) render(); });
chrome.permissions?.onRemoved?.addListener(() => { onPageOn = false; if (D && !draft && !famDraft) render(); });

// Alt+A while locked opened this popup: once unlocked, finish that fill straight away.
async function finishPendingFill() {
  const { pendingFill } = await chrome.storage.session.get('pendingFill');
  if (!pendingFill) return;
  await chrome.storage.session.remove('pendingFill');
  if (Date.now() - pendingFill.at > 90000) return;
  try {
    const target = await chrome.tabs.get(pendingFill.tabId);
    // Only the page the shortcut was pressed on: a tab that moved to another site meanwhile gets nothing.
    if (!pendingFill.url || new URL(target.url || '').origin !== new URL(pendingFill.url).origin) return;
    await doFill(null, target);
  } catch {
    // tab gone
  }
}

// Data-use notice: shown once, before anything can be saved or filled (the Chrome Web Store asks for this
// disclosure and consent inside the extension itself, not only on the store page).
function showAgree() {
  $('#app').hidden = true;
  $('#lockScreen').hidden = true;
  const box = $('#agree');
  box.hidden = false;
  const onPage = h('input', { type: 'checkbox', checked: true });
  const btn = h('button', {
    className: 'primary',
    onclick: async () => {
      // Chrome granted the booking site's site at install, so there the request resolves at once without a prompt. Firefox grants
      // the site only on request, and only straight from a click, so the request goes out before anything is awaited.
      const asked = onPage.checked ? chrome.permissions.request({ origins: SITE_ORIGINS }).catch(() => false) : null;
      btn.disabled = true;
      S = await saveSettings({ agreedAt: Date.now(), onPageButton: onPage.checked });
      await asked;
      box.hidden = true;
      await init();
    },
  }, T('agreeBtn'));
  box.replaceChildren();
  put(box,
    h('h1', {}, T('appName')),
    h('label', { className: 'field' }, h('span', {}, T('language')),
      h('select', {
        onchange: async (e) => { S = await saveSettings({ lang: e.target.value }); document.documentElement.lang = S.lang; showAgree(); },
      }, Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: S.lang === k }, v)))),
    h('h2', {}, T('agreeTitle')),
    h('p', {}, T('agreeBody')),
    h('p', {}, T(chrome.commands ? 'agreeWhere' : 'agreeWhereNoKey')), // phones have no keyboard shortcut
    h('p', { className: 'muted small' }, T('agreeControl')),
    h('label', { className: 'check' }, onPage, ' ' + T('agreeOnPage')),
    h('div', { className: 'actions start' }, btn,
      h('button', { className: 'link', onclick: () => chrome.tabs.create({ url: PRIVACY_URL }) }, T('privacyPolicy'))));
  btn.focus();
}

function showLock(err = '') {
  $('#app').hidden = true;
  const box = $('#lockScreen');
  box.hidden = false;
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true, placeholder: T('password'), 'aria-label': T('password') });
  const btn = h('button', { className: 'primary', type: 'submit' }, T('unlock'));
  box.replaceChildren();
  put(box,
    h('h1', {}, T('appName')),
    h('p', {}, T('locked')),
    h('form', {
      className: 'inline',
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        // A damaged vault must never leave this form stuck: any failure reads as a wrong password.
        const data = await unlock(pw.value).catch(() => null);
        if (!data) return showLock(T('wrongPw'));
        D = data;
        ENC = true;
        await openApp();
      },
    }, pw, btn),
    err && h('p', { className: 'error' }, err),
    h('button', {
      className: 'link',
      onclick: async () => { if (confirm(T('resetConfirm'))) { await resetAll(); location.reload(); } },
    }, T('forgotReset')));
  pw.focus();
}

// ---------- layout ----------

function render() {
  // Re-rendering the same view (tick, move, delete, messages) keeps the scroll position; a new view starts at the top.
  const view = tab === 'people' && draft ? 'form' : tab === 'people' && famDraft ? 'family' : tab;
  const keep = view === shownView ? $('#app main')?.scrollTop ?? 0 : 0;
  const nav = h('nav', { className: 'tabs' }, ['people', 'contact', 'releases', 'settings'].map((k) =>
    h('button', {
      className: k === tab ? 'active' : '',
      onclick: () => { if (tab === 'people' && draft) keepDraft(); tab = k; render(); },
    }, T('tab_' + k))));
  const main = h('main', {});
  ({ people: renderPeople, contact: renderContact, releases: renderReleases, settings: renderSettings })[tab](main);
  // Padlock: closed = protected by a password (click to lock now); open = no password yet (click to offer one).
  const padlock = h('button', {
    className: 'icon padlock' + (ENC ? ' on' : ''),
    title: ENC ? T('lockNow') : T('pwNotSet'),
    'aria-label': ENC ? T('lockNow') : T('pwNotSet'),
    onclick: async () => {
      if (ENC) { clearTimeout(draftTimer); clearTimeout(famTimer); draft = null; famDraft = null; await lock(); showLock(); return; }
      if (draft) keepDraft();
      if (famDraft) keepFamDraft();
      tab = 'people';
      draft = null;
      famDraft = null;
      pwOffer = true;
      render();
    },
  });
  padlock.replaceChildren(lockIcon(ENC));
  $('#app').replaceChildren(h('header', {}, h('div', { className: 'titlebar' }, h('h1', {}, T('appName')), padlock), nav), main);
  shownView = view;
  main.scrollTop = keep;
  tick();
  main.querySelector('.error.scroll')?.scrollIntoView({ block: 'center' });
}

// Padlock icon as DOM nodes (no innerHTML: Mozilla's add-on linter flags it, and reviewers read the warnings).
function lockIcon(closed) {
  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const svg = node('svg', { viewBox: '0 0 24 24', width: '20', height: '20', 'aria-hidden': 'true' });
  svg.append(
    node('rect', { x: '4.5', y: '10.5', width: '15', height: '10.5', rx: '2.5', fill: 'currentColor' }),
    node('path', { d: closed ? 'M8 10.5V7.5a4 4 0 0 1 8 0v3' : 'M8 10.5V7.5a4 4 0 0 1 7.6-1.8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4', 'stroke-linecap': 'round' }),
    node('circle', { cx: '12', cy: '15.4', r: '1.6', fill: 'var(--bg)' }),
  );
  return svg;
}

// Optional password: offered once pilgrims are saved, never forced. "Not now" hides it until the padlock is clicked.
function passwordOffer() {
  if (ENC || !(pwOffer || (!S.pwOfferDismissed && D.people.length > 0))) return null;
  const a = h('input', { type: 'password', placeholder: T('password'), 'aria-label': T('password'), autocomplete: 'new-password' });
  const b = h('input', { type: 'password', placeholder: T('confirmPw'), 'aria-label': T('confirmPw'), autocomplete: 'new-password' });
  const err = h('p', { className: 'error small', role: 'alert', hidden: true });
  const card = h('div', { className: 'offer' },
    h('div', { className: 'offer-h' }, h('span', { className: 'offer-i' }), T('pwOfferTitle')),
    h('p', { className: 'small' }, T('pwOfferBody')),
    h('div', { className: 'stack' }, a, b, err),
    h('div', { className: 'actions start' },
      h('button', {
        className: 'primary',
        onclick: () => guard(async () => {
          const problem = pwProblem(a.value, b.value);
          if (problem) { err.textContent = T(problem); err.hidden = false; return; }
          await setPassword(a.value);
          ENC = true;
          pwOffer = false;
          result = { kind: 'ok', lines: [T('pwSet')] };
          render();
        }),
      }, T('setPw')),
      h('button', {
        className: 'link',
        onclick: async () => { pwOffer = false; S = await saveSettings({ pwOfferDismissed: true }); render(); },
      }, T('notNow'))));
  card.querySelector('.offer-i').replaceChildren(lockIcon(true));
  return card;
}

// Day / Month / Year picker bound to obj[key] as YYYY-MM-DD. India writes the day first, but Chrome's own date box
// follows the computer's region (often mm/dd/yyyy), so the three parts are chosen separately. The filler writes
// the date in the page's own format (DD/MM/YYYY on the booking site).
function dateField(key, obj, o = {}) {
  const now = new Date();
  // A half-picked date is kept beside the value (it survives redraws and the popup closing) and blocks saving.
  const partsKey = `_${key}Parts`;
  const stored = typeof obj[key] === 'string' ? obj[key] : ''; // anything else (a bad backup) reads as unset
  const [y0, m0, d0] = stored.split('-').map((x) => parseInt(x, 10));
  const st = stored ? { y: y0 || 0, m: m0 || 0, d: d0 || 0 } : { y: 0, m: 0, d: 0, ...(obj[partsKey] && typeof obj[partsKey] === 'object' ? obj[partsKey] : {}) };
  // Birth years back to age 121 (the booking site accepts up to 120), visa years 30 ahead; a saved year outside that stays listed.
  const years = Array.from({ length: o.future ? 31 : 122 }, (_, i) => (o.future ? now.getFullYear() + i : now.getFullYear() - i));
  if (st.y && !years.includes(st.y)) { years.push(st.y); years.sort((a, b) => (o.future ? a - b : b - a)); }
  const monthName = (m) => new Intl.DateTimeFormat(LOCALES[S.lang], { month: 'short' }).format(new Date(2000, m - 1, 1));
  const daysIn = () => (st.m ? new Date(st.y || 2000, st.m, 0).getDate() : 31);
  const select = (label, value, options, onchange) => h('select', { 'aria-label': `${T(key)}: ${label}`, onchange },
    h('option', { value: '', selected: !value }, label),
    options.map(([v, text]) => h('option', { value: v, selected: value === v }, text)));
  const commit = () => {
    const done = st.y && st.m && st.d;
    obj[key] = done ? `${st.y}-${String(st.m).padStart(2, '0')}-${String(st.d).padStart(2, '0')}` : '';
    if (done || (!st.y && !st.m && !st.d)) delete obj[partsKey]; else obj[partsKey] = { y: st.y, m: st.m, d: st.d };
    o.onInput?.();
  };
  let day;
  const makeDay = () => select(T('day'), st.d, Array.from({ length: daysIn() }, (_, i) => [i + 1, String(i + 1)]),
    (e) => { st.d = +e.target.value || 0; commit(); });
  // A shorter month (or February in a non-leap year) trims the day list, and a day past its end moves back.
  const refreshDays = () => { if (st.d > daysIn()) st.d = daysIn(); const n = makeDay(); day.replaceWith(n); day = n; };
  day = makeDay();
  const month = select(T('month'), st.m, Array.from({ length: 12 }, (_, i) => [i + 1, monthName(i + 1)]),
    (e) => { st.m = +e.target.value || 0; refreshDays(); commit(); });
  const year = select(T('year'), st.y, years.map((y) => [y, String(y)]),
    (e) => { st.y = +e.target.value || 0; refreshDays(); commit(); });
  return h('div', { className: 'field' + (o.wide ? ' wide' : '') },
    h('span', {}, T(key)), h('div', { className: 'dmy' }, day, month, year), o.hint && h('small', { className: 'muted' }, o.hint));
}

// Generic labelled control bound to obj[key].
function field(key, obj, o = {}) {
  let control;
  if (o.options) {
    const opts = o.options.includes(obj[key] ?? '') || !obj[key] ? o.options : [...o.options, obj[key]];
    control = h('select', {
      onchange: (e) => { obj[key] = e.target.value; o.onInput?.(); o.onChange?.(); },
    }, opts.map((v) => h('option', { value: v, selected: (obj[key] ?? '') === v }, v ? (o.labelFn ? o.labelFn(v) : v) : (o.emptyLabel || T('choose')))));
  } else {
    control = h('input', {
      type: o.type || 'text',
      value: o.value ?? obj[key] ?? '',
      disabled: o.disabled,
      max: o.max,
      min: o.min,
      maxLength: o.maxLength,
      inputMode: o.inputMode,
      placeholder: o.placeholder,
      autocomplete: 'off',
      oninput: (e) => { obj[key] = e.target.value; o.onInput?.(e.target); },
      onchange: () => o.onChange?.(),
    });
  }
  if (o.ref) o.ref(control);
  return h('label', { className: 'field' + (o.wide ? ' wide' : '') },
    h('span', {}, T(key)), control, o.hint && h('small', { className: 'muted' }, o.hint));
}

// ---------- pilgrims tab ----------

function renderPeople(main) {
  if (draft) return renderPersonForm(main);
  if (famDraft) return renderFamilyForm(main);
  const group = S.mode === 'group';
  const fam = activeFamily(D);
  const shown = fam ? familyMembers(D, fam) : D.people;
  // The count and warning follow the booking type chosen above. A fill still uses as many rows as the page has
  // (fillCap in shared.js), so a booking type left from an earlier booking can't leave rows empty.
  const cap = group ? Infinity : MODES[S.mode].max;
  const ticked = fillList(D);
  // Every change is applied by id to the latest saved list, so an older full tab can't undo newer edits.
  const mutate = (fn) => guard(async () => { D = await updateData(fn); render(); });
  const byId = (d, id) => d.people.find((q) => q.id === id);
  const kids = TICKET_MODES.includes(S.mode) || S.mode === 'agp' ? ticked.filter(isUnder12) : [];
  // Srivari Seva takes sevaks aged 18 to 70 (the booking site's own limit).
  const outOfAge = S.mode === 'seva' || S.mode === 'group'
    ? ticked.filter((p) => { const a = personAge(p); return Number.isInteger(a) && (a < 18 || a > 70); }) : [];
  const broken = ticked.filter((p) => validatePerson(p));
  const dupes = duplicateIds(ticked);

  put(main,
    pinTip(),
    onPageOffer(),
    passwordOffer(),
    planBanner(),
    resumable && h('div', { className: 'banner' },
      h('div', { className: 'n' }, `${T(D.people.some((p) => p.id === resumable.id) ? 'editPerson' : 'newPerson')}: ${resumable.name || '—'}`),
      h('button', {
        className: 'link',
        onclick: async () => {
          draft = resumable;
          resumable = null;
          formError = '';
          // It was being added from a family form: bring that form back too, so the pilgrim joins it on save.
          if (draft._toFamDraft && !famDraft) {
            const { famDraft: fd } = await chrome.storage.session.get('famDraft');
            if (fd && Array.isArray(fd.members)) { delete fd._at; famDraft = fd; }
          }
          render();
        },
      }, T('edit')), ' · ',
      h('button', { className: 'link', onclick: async () => { resumable = null; await dropDraft(); render(); } }, T('cancel'))),
    h('label', { className: 'field' }, h('span', {}, T('bookingType')),
      h('select', {
        onchange: async (e) => { S = await saveSettings({ mode: e.target.value, groupDone: [], groupLast: '', groupAt: 0 }); result = null; render(); },
      }, Object.keys(MODES).map((m) => h('option', { value: m, selected: S.mode === m }, T('mode_' + m))))),
    familyBar(fam),
    h('div', { className: 'bar' },
      h('span', { className: ticked.length > cap ? 'error' : 'muted' }, group ? T('tickedGroup', { n: ticked.length }) : T('tickedCount', { n: ticked.length, max: cap })),
      h('button', {
        onclick: () => {
          // Added while a family is picked: the new pilgrim joins that family too.
          draft = { id: crypto.randomUUID(), selected: true, gender: '', idType: 'Aadhaar', ...(fam ? { _family: fam.id } : {}) };
          resumable = null;
          formError = '';
          render();
        },
      }, T('add'))),
    ticked.length > cap && h('p', { className: 'error small' }, T('overCap', { max: cap })),
    !D.people.length && h('p', { className: 'muted' }, T('empty')),
    fam && D.people.length > 0 && !shown.length && h('p', { className: 'muted' }, T('famNoMembers')),
    h('ul', { className: 'people' }, shown.map((p, i) => {
      const problem = validatePerson(p);
      const age = personAge(p);
      return h('li', { className: problem ? 'bad' : '' },
        h('input', { type: 'checkbox', checked: p.selected !== false, 'aria-label': p.name, onchange: (e) => { const on = e.target.checked; mutate((d) => { const x = byId(d, p.id); if (x) x.selected = on; }); } }),
        h('div', { className: 'info' },
          h('div', { className: 'n' }, p.name || '—'),
          h('div', { className: 'd' }, `${age ?? '—'}${isUnder12(p) ? ' (<12)' : ''} · ${p.gender ? T(p.gender) : '—'} · ${p.idType || '—'} ${maskId(p.idNumber)}`),
          problem && h('div', { className: 'd error' }, T(problem))),
        h('button', {
          className: 'icon', title: T('moveUp'), 'aria-label': T('moveUp'), disabled: i === 0,
          // In a family, ↑ changes that family's booking order; otherwise the order of the whole list.
          onclick: () => mutate((d) => {
            const list = fam ? d.families.find((f) => f.id === fam.id)?.members : d.people;
            if (!list) return;
            const pos = fam ? list.filter((id) => d.people.some((q) => q.id === id)) : list;
            const j = pos.findIndex((x) => (fam ? x : x.id) === p.id);
            if (j < 1) return;
            if (fam) {
              const a = list.indexOf(pos[j - 1]);
              const b = list.indexOf(pos[j]);
              [list[a], list[b]] = [list[b], list[a]];
            } else [list[j - 1], list[j]] = [list[j], list[j - 1]];
          }),
        }, '↑'),
        h('button', { className: 'icon', title: T('edit'), 'aria-label': T('edit'), onclick: () => { draft = structuredClone(p); resumable = null; formError = ''; render(); } }, '✎'),
        // In a family's list, ✕ only takes the person out of that family; deleting a pilgrim is done under All pilgrims.
        h('button', {
          className: 'icon', title: T(fam ? 'famRemove' : 'delete'), 'aria-label': T(fam ? 'famRemove' : 'delete'),
          onclick: () => {
            if (!fam) { if (confirm(T('deleteConfirm', { name: p.name }))) mutate((d) => removePerson(d, p.id)); return; }
            if (!confirm(T('famRemoveConfirm', { name: p.name, family: fam.name }))) return;
            mutate((d) => {
              const f = d.families.find((x) => x.id === fam.id);
              if (f) f.members = f.members.filter((x) => x !== p.id);
              const q = byId(d, p.id);
              if (q) q.selected = false;
            });
          },
        }, '✕'));
    })),
    S.mode === 'group' && ticked.length > 1 && h('button', {
      className: 'link',
      onclick: () => {
        const [src, ...rest] = ticked;
        if (!confirm(T('copyAddressConfirm', { name: src.name }))) return;
        const ids = new Set(rest.map((p) => p.id));
        result = { kind: 'ok', lines: [T('addressCopied')] };
        mutate((d) => { for (const p of d.people) if (ids.has(p.id)) for (const k of ADDRESS_FIELDS) p[k] = src[k] || ''; });
      },
    }, T('copyAddress')));

  const plan = group ? groupPlan(S, ticked, D.people) : null;
  const footer = h('div', { className: 'footer' });
  const notes = h('div', { className: 'notes' });
  put(notes,
    broken.length > 0 && h('p', { className: 'error small' }, T('invalidSaved', { n: broken.length, list: broken.map((p) => p.name).join(', ') })),
    dupes.length > 0 && h('p', { className: 'error small' }, T('duplicateId', { list: dupes.map((p) => p.name).join(', ') })),
    outOfAge.length > 0 && h('p', { className: 'error small' }, T('sevaAgeWarn', { list: outOfAge.map((p) => p.name).join(', ') })),
    kids.length > 0 && h('p', { className: 'error small' }, T(S.mode === 'agp' ? 'agpUnder12Warn' : 'under12Warn', { list: kids.map((p) => p.name).join(', ') }), ' ',
      h('button', { className: 'link', onclick: () => { const ids = new Set(kids.map((p) => p.id)); mutate((d) => { for (const p of d.people) if (ids.has(p.id)) p.selected = false; }); } }, T('untickUnder12'))));
  put(main, notes);
  if (FULL) {
    put(footer, h('p', { className: 'muted small' }, T('fullTabHint')));
  } else {
    const next = plan && plan.todo[0];
    const btn = h('button', { className: 'primary', disabled: !ticked.length, onclick: () => doFill(btn) },
      group && next ? `${T('fillFrom', { i: plan.allDone ? 1 : plan.doneCount + 1, n: ticked.length })} · ${next.name}` : T('fill'));
    put(notes, h('p', { className: 'muted small' }, T(group ? 'fillHintGroup' : 'fillHint')));
    put(footer,
      btn,
      h('button', { className: 'link small ttd-link', onclick: () => chrome.tabs.create({ url: SITE_URL }) }, T('openTtd')),
      group && plan.doneCount > 0 && h('button', { className: 'link', onclick: async () => { S = await saveSettings({ groupDone: [], groupLast: '', groupAt: 0 }); render(); } }, T('startOver')),
      result && h('div', { className: 'result ' + result.kind, role: 'status' }, result.lines.map((l) => h('p', {}, l))));
  }
  put(main, footer);
}

// "Pin me": many people can't find the extension again after installing it.
function pinTip() {
  if (S.pinTipSeen || onToolbar || FULL || IS_FIREFOX) return null; // the puzzle-icon instructions are Chrome's
  return h('div', { className: 'offer pin' },
    h('div', { className: 'offer-h' }, '📌 ', T('pinTitle')),
    h('p', { className: 'small' }, T('pinBody')),
    h('div', { className: 'actions start' },
      h('button', { onclick: async () => { S = await saveSettings({ pinTipSeen: true }); render(); } }, T('gotIt'))));
}

// The on-page Fill button, offered once on the list itself: people who agreed to the data notice before 2.4 never saw
// the first-run checkbox, and the Settings tab is where nobody looks on booking day.
function onPageOffer() {
  // One card at a time: the pin tip goes first, where it exists (Chrome only; Firefox never shows it).
  if (onPageOn || S.onPageOfferSeen || (!IS_FIREFOX && !S.pinTipSeen && !onToolbar && !FULL)) return null;
  const err = h('p', { className: 'error small', role: 'alert', hidden: true });
  return h('div', { className: 'offer pin' },
    h('div', { className: 'offer-h' }, '🙏 ', T('onPageOfferTitle')),
    h('p', { className: 'small' }, T('agreeOnPage')),
    err,
    h('div', { className: 'actions start' },
      h('button', {
        className: 'primary',
        onclick: async () => {
          // Chrome grants a permission only straight from a click: the request goes out before anything is awaited.
          const ok = await chrome.permissions.request({ origins: SITE_ORIGINS }).catch(() => false);
          if (!ok) { err.textContent = T(chrome.commands ? 'onPageDenied' : 'onPageDeniedNoKey'); err.hidden = false; return; }
          onPageOn = true; // the page script shows the button on open booking pages
          S = await saveSettings({ onPageOfferSeen: true, onPageButton: true });
          render();
        },
      }, T('turnOn')),
      h('button', { className: 'link', onclick: async () => { S = await saveSettings({ onPageOfferSeen: true }); render(); } }, T('notNow'))));
}

// ---------- release plan ----------

// "Booking now: ₹300 Special Entry Darshan · Ravi's family" while a planned release's window is open.
function planBanner() {
  const live = liveRelease(R, Date.now(), herePage, D.families);
  if (!live) return null;
  const fam = live.r.family === '*' ? null : D.families.find((f) => f.id === live.r.family);
  const who = live.r.family === '*' ? T('planAll') : fam?.name;
  if (!who) return null;
  const mode = releaseMode(live.r) || fam?.mode || '';
  const rd = readiness(D, live.r, S.mode, S.lang);
  return h('div', { className: 'banner plan' },
    h('div', { className: 'small' }, T('planNow')),
    h('div', { className: 'n' }, `${relName(live.r)} · ${who}`),
    h('div', { className: 'small' }, mode ? T('mode_' + mode) + ' · ' : '', h('span', { className: 'countdown', 'data-at': live.at })),
    rd && rd.problems.length > 0 && h('div', { className: 'small error' }, rd.problems.join(' · ')));
}

// ---------- families ----------

function editFamily(f) {
  // A pilgrim form left open (e.g. from the Contact tab's link) is kept and offered again on the list.
  if (draft) {
    clearTimeout(draftTimer);
    chrome.storage.session.set({ draft: { ...draft, _at: Date.now() } });
    resumable = draft;
    draft = null;
  }
  // `orig` is the member list the form started from, so saving applies only the user's changes to the latest list.
  famDraft = f
    ? { id: f.id, famName: f.name, famMode: f.mode, members: [...f.members], orig: [...f.members], contact: { ...f.contact } }
    : { id: crypto.randomUUID(), famName: '', famMode: '', members: [], orig: [], contact: {} };
  formError = '';
  keepFamDraft();
  render();
}

// Group Seva progress belongs to one set of people: start over when the set changes.
async function resetGroupRun() {
  if (S.mode === 'group') S = await saveSettings({ groupDone: [], groupLast: '', groupAt: 0 });
}

// Switch to a family's usual booking type (a Group Seva run starts over, as when the type is changed by hand).
async function applyFamilyMode(f) {
  if (f?.mode && f.mode !== S.mode) S = await saveSettings({ mode: f.mode, groupDone: [], groupLast: '', groupAt: 0 });
}

// "All pilgrims · Family A · Family B · + Family": picking one ticks exactly its members and switches to its usual
// booking type. Tapping the picked family again puts both back after a one-off change.
function familyBar(fam) {
  const chip = (id, label) => h('button', {
    className: 'chip' + ((fam?.id || '') === id ? ' on' : ''),
    'aria-pressed': String((fam?.id || '') === id),
    title: label,
    onclick: () => guard(async () => {
      result = null;
      if ((fam?.id || '') !== id) await resetGroupRun();
      D = await updateData((d) => pickFamily(d, id));
      await applyFamilyMode(activeFamily(D));
      render();
    }),
  }, label);
  return h('div', { className: 'families' },
    h('div', { className: 'chips', role: 'group', 'aria-label': T('families') },
      (D.families.length > 0 || fam) && chip('', T('famAll')),
      D.families.map((f) => chip(f.id, f.name)),
      h('button', { className: 'chip add', onclick: () => editFamily(null) }, T('famAdd'))),
    fam && h('button', { className: 'link small', onclick: () => editFamily(fam) }, T('famEdit')));
}

function renderFamilyForm(main) {
  const f = famDraft;
  const isNew = !D.families.some((x) => x.id === f.id);
  // Members first, in the family's order, then everyone else in list order.
  const order = [...f.members.map((id) => D.people.find((p) => p.id === id)).filter(Boolean), ...D.people.filter((p) => !f.members.includes(p.id))];
  const types = { email: 'email', mobile: 'tel' };
  // A family bigger than its usual booking type allows: say so while choosing (Group Seva has no page limit).
  const sizeHint = h('p', { className: 'error small', role: 'status' });
  const checkSize = () => {
    const max = f.famMode && f.famMode !== 'group' ? MODES[f.famMode].max : Infinity;
    sizeHint.hidden = f.members.length <= max;
    sizeHint.textContent = sizeHint.hidden ? '' : T('famTooMany', { n: f.members.length, max });
  };
  checkSize();
  const famAdvice = adviceLine();
  const famAdviceNow = () => {
    const own = Object.fromEntries(Object.entries(f.contact).filter(([, v]) => typeof v === 'string' && v.trim()));
    famAdvice.update({ ...D.contact, ...own });
  };
  famAdviceNow();
  put(main,
    h('h2', {}, T(isNew ? 'famNew' : 'famEditTitle')),
    h('div', { className: 'grid' },
      field('famName', f, { wide: true, maxLength: 40, hint: T('famNameHint'), onInput: keepFamDraft }),
      field('famMode', f, { wide: true, options: ['', ...Object.keys(MODES)], labelFn: (m) => T('mode_' + m), emptyLabel: T('famModeNone'), hint: T('famModeHint'), onInput: keepFamDraft, onChange: checkSize })),
    h('h3', {}, T('famMembers')),
    !D.people.length && h('p', { className: 'muted small' }, T('famNoPeople')),
    D.people.length > 0 && h('div', { className: 'picklist' }, order.map((p) => h('label', { className: 'check' },
      h('input', {
        type: 'checkbox',
        checked: f.members.includes(p.id),
        onchange: (e) => { f.members = e.target.checked ? [...f.members.filter((x) => x !== p.id), p.id] : f.members.filter((x) => x !== p.id); checkSize(); keepFamDraft(); },
      }),
      h('span', {}, p.name || '—', h('small', { className: 'muted' }, ` · ${personAge(p) ?? '—'} · ${maskId(p.idNumber) || '—'}`))))),
    // Someone not saved yet: add them here; after saving they come back ticked in this family.
    h('button', {
      className: 'link',
      onclick: () => {
        keepFamDraft();
        draft = { id: crypto.randomUUID(), selected: true, gender: '', idType: 'Aadhaar', _toFamDraft: true };
        resumable = null;
        formError = '';
        render();
      },
    }, T('famAddNew')),
    sizeHint,
    h('h3', {}, T('famContact')),
    h('p', { className: 'muted small' }, T('famContactHint')),
    h('div', { className: 'grid' }, CONTACT_FIELDS.map((k) => field(k, f.contact, {
      type: types[k], maxLength: k === 'pincode' ? 6 : 50, placeholder: D.contact[k] || '', hint: k === 'pincode' ? T('pinIndiaOnly') : undefined, onInput: () => { keepFamDraft(); famAdviceNow(); },
    }))),
    famAdvice,
    formError && h('p', { className: 'error scroll', role: 'alert' }, formError),
    h('div', { className: 'actions' },
      !isNew && h('button', { className: 'link danger', onclick: deleteFamily }, T('famDelete')),
      h('span', { className: 'spacer' }),
      h('button', { onclick: async () => { famDraft = null; formError = ''; await dropFamDraft(); render(); } }, T('cancel')),
      h('button', { className: 'primary', onclick: saveFamily }, T('save'))));
}

async function saveFamily() {
  const f = famDraft;
  const name = (f.famName || '').trim().replace(/\s+/g, ' ');
  const fail = (k) => { formError = T(k); render(); };
  if (!name) return fail('famErrName');
  if (D.families.some((x) => x.id !== f.id && x.name.toLowerCase() === name.toLowerCase())) return fail('famErrDupName');
  if (!f.members.length) return fail('famErrMembers');
  const contact = normalizeContact(Object.fromEntries(Object.entries(f.contact).filter(([, v]) => typeof v === 'string' && v.trim())));
  const err = validateContact(contact);
  if (err) return fail(err);
  await guard(async () => {
    let isNew = false;
    D = await updateData((d) => {
      const i = d.families.findIndex((x) => x.id === f.id);
      isNew = i < 0;
      // Apply only what the user changed to the latest saved list: another window may have added someone
      // (or reordered) since this form opened.
      const orig = f.orig || [];
      const cur = i >= 0 ? d.families[i].members : orig;
      const added = f.members.filter((id) => !orig.includes(id));
      const removed = new Set(orig.filter((id) => !f.members.includes(id)));
      const members = [...cur.filter((id) => !removed.has(id)), ...added.filter((id) => !cur.includes(id))]
        .filter((id) => d.people.some((p) => p.id === id));
      const fam = { id: f.id, name, members, contact, mode: f.famMode || '' };
      if (i >= 0) d.families[i] = fam; else d.families.push(fam);
      if (isNew) pickFamily(d, f.id);
      // Editing the family in use changes ticks only for people added or taken out, so a member unticked on
      // purpose (not travelling, under 12) stays unticked.
      else if (d.activeFamily === f.id) for (const p of d.people) { if (removed.has(p.id)) p.selected = false; else if (added.includes(p.id)) p.selected = true; }
    });
    if (isNew) await resetGroupRun();
    if (D.activeFamily === f.id) await applyFamilyMode(activeFamily(D));
    famDraft = null;
    formError = '';
    result = null;
    await dropFamDraft();
    render();
  });
}

async function deleteFamily() {
  const f = famDraft;
  const saved = D.families.find((x) => x.id === f.id);
  if (!confirm(T('famDeleteConfirm', { name: saved?.name || f.famName || '' }))) return;
  await guard(async () => {
    if (D.activeFamily === f.id) await resetGroupRun();
    D = await updateData((d) => {
      d.families = d.families.filter((x) => x.id !== f.id);
      if (d.activeFamily === f.id) d.activeFamily = '';
    });
    R = (await getReleases()).map((r) => (r.family === f.id ? { ...r, family: '' } : r));
    await saveReleases(R);
    famDraft = null;
    formError = '';
    await dropFamDraft();
    render();
  });
}

async function doFill(btn, target) {
  if (btn) {
    btn.disabled = true;
    btn.textContent = T('filling');
  }
  try {
    // Firefox for Android may return only some tabs for a window query: fall back to the active tab of any window.
    const active = target || (await chrome.tabs.query({ active: true, currentWindow: true }))[0] || (await chrome.tabs.query({ active: true }))[0];
    if (!active) throw new Error('no active tab');
    await savesSettled(); // a tick still being written must reach storage before the worker reads it
    // The background worker runs the fill, so it completes even if this popup closes (it does on any page click).
    const r = await chrome.runtime.sendMessage({ type: 'fill', tab: { id: active.id, url: active.url } });
    if (r?.locked) return showLock();
    result = r?.summary || { kind: 'err', lines: [T('cantFill', { msg: r?.error || 'no reply' })] };
  } catch (e) {
    result = { kind: 'err', lines: [T('cantFill', { msg: e.message })] };
  }
  S = await getSettings();
  tab = 'people';
  if (!draft) render();
}

// Pincode advice under a set of address boxes: an amber warning when an Indian pincode can't be the typed state's.
// Never blocks saving. (Every Pincode box also says that only Indian pincodes are accepted.)
function adviceLine(extraClass = '') {
  const el = h('p', { className: `small advice warn ${extraClass}`.trim(), 'aria-live': 'polite', hidden: true });
  el.update = (c) => {
    const a = contactAdvice(c);
    el.hidden = !a;
    el.textContent = a ? T(a.key, a.vars) : '';
  };
  return el;
}

function section(id, title, defaultOpen, ...kids) {
  return h('details', {
    open: openSections[id] ?? defaultOpen,
    ontoggle: (e) => { openSections[id] = e.target.open; },
  }, h('summary', {}, title), h('div', { className: 'grid' }, kids));
}

function fileField(key, obj, accept) {
  const cur = obj[key];
  let control;
  if (cur) {
    control = h('div', { className: 'file' }, h('span', {}, cur.name),
      h('button', { type: 'button', className: 'icon', title: T('delete'), 'aria-label': T('delete'), onclick: (e) => { e.preventDefault(); obj[key] = null; keepDraft(); render(); } }, '✕'));
  } else if (FULL) {
    control = h('input', { type: 'file', accept, onchange: (e) => readFile(e.target.files[0], obj, key) });
  } else {
    // A file picker closes the extension popup, so uploads happen in a full tab.
    control = h('button', {
      type: 'button',
      onclick: async (e) => {
        e.preventDefault();
        await chrome.storage.session.set({ draft });
        await chrome.tabs.create({ url: 'govinda/popup.html?full=1' });
        window.close();
      },
    }, T('uploadInTab'));
  }
  return h('div', { className: 'field wide' }, h('span', {}, T(key)), control, h('small', { className: 'muted' }, T('fileHint')));
}

function readFile(file, obj, key) {
  if (!file) return;
  if (file.size > 1024 * 1024) { formError = T('errFileSize'); render(); return; }
  const reader = new FileReader();
  reader.onload = () => { obj[key] = { name: file.name, type: file.type, dataUrl: reader.result }; formError = ''; keepDraft(); render(); };
  reader.readAsDataURL(file);
}

function renderPersonForm(main) {
  const f = draft;
  const isNew = !D.people.some((p) => p.id === f.id);
  const passportOpen = f.idType === 'Passport' || ['nationality', 'visaType', 'visaNumber', 'visaValidity'].some((k) => f[k]);
  const sevaOpen = S.mode === 'seva' || S.mode === 'group';
  let ageInput;
  // Typing a date fires 'input' per segment: update the age box in place instead of re-rendering the form.
  const syncAge = () => {
    keepDraft();
    if (!ageInput) return;
    const a = f.dob ? personAge({ dob: f.dob }) : null;
    ageInput.disabled = !!f.dob;
    ageInput.value = a ?? f.age ?? '';
  };
  // Srivari Seva address: the booking site's seva form looks an Indian pincode up and fills the state from it, so a mismatch is flagged.
  const sevaAdvice = adviceLine('wide');
  const sevaAddress = () => { keepDraft(); sevaAdvice.update(f); };
  sevaAdvice.update(f);

  put(main,
    h('h2', {}, T(isNew ? 'newPerson' : 'editPerson')),
    h('div', { className: 'grid' },
      field('name', f, { wide: true, maxLength: 80, hint: T('nameHint'), onInput: keepDraft }),
      field('gender', f, { options: ['', ...GENDERS], labelFn: T, onInput: keepDraft }),
      dateField('dob', f, { wide: true, onInput: syncAge }),
      field('age', f, { type: 'number', min: 0, max: 120, disabled: !!f.dob, value: f.dob ? personAge({ dob: f.dob }) : f.age, hint: T('ageHint'), onInput: keepDraft, ref: (el) => { ageInput = el; } }),
      field('idType', f, { options: ID_TYPES, onInput: keepDraft, onChange: render }),
      field('idNumber', f, { wide: true, inputMode: f.idType === 'Aadhaar' ? 'numeric' : undefined, maxLength: f.idType === 'Aadhaar' ? 14 : 10, onInput: keepDraft })),
    section('passport', T('passportSection'), passportOpen,
      field('nationality', f, { onInput: keepDraft }), field('visaType', f, { options: VISA_TYPES, onInput: keepDraft }),
      field('visaNumber', f, { maxLength: 30, onInput: keepDraft }), dateField('visaValidity', f, { wide: true, future: true, onInput: keepDraft })),
    section('seva', T('sevaSection'), sevaOpen,
      h('small', { className: 'muted wide' }, T('sevaCleanHint')),
      field('mobile', f, { type: 'tel', onInput: keepDraft }), field('email', f, { type: 'email', onInput: keepDraft }),
      field('bloodGroup', f, { options: BLOOD_GROUPS, onInput: keepDraft }), field('gothram', f, { onInput: keepDraft }),
      field('doorNo', f, { onInput: keepDraft }), field('street', f, { onInput: keepDraft }),
      field('city', f, { onInput: keepDraft }), field('district', f, { onInput: keepDraft }),
      field('state', f, { onInput: sevaAddress }), field('country', f, { onInput: sevaAddress }),
      field('pincode', f, { inputMode: 'numeric', maxLength: 6, hint: T('pinIndiaOnly'), onInput: sevaAddress }), sevaAdvice, field('qualification', f, { onInput: keepDraft }),
      field('employment', f, { options: EMPLOYMENT, onInput: keepDraft }), field('designation', f, { onInput: keepDraft }),
      field('specialization', f, { wide: true, onInput: keepDraft }),
      field('languages', f, { wide: true, hint: T('languagesHint'), onInput: keepDraft }),
      field('ref1Name', f, { onInput: keepDraft }), field('ref1Phone', f, { type: 'tel', onInput: keepDraft }),
      field('ref2Name', f, { onInput: keepDraft }), field('ref2Phone', f, { type: 'tel', onInput: keepDraft }),
      fileField('photo', f, 'image/jpeg,image/png'),
      fileField('document', f, 'image/jpeg,image/png')),
    formError && h('p', { className: 'error scroll', role: 'alert' }, formError),
    h('div', { className: 'actions' },
      h('button', { onclick: async () => { draft = null; formError = ''; await dropDraft(); render(); } }, T('cancel')),
      h('button', { className: 'primary', onclick: savePerson }, T('save'))));
}

async function savePerson() {
  if (draft._dobParts || draft._visaValidityParts) { formError = T('errDatePartial'); render(); return; }
  const joinFamily = draft._family;
  const toFamilyForm = draft._toFamDraft && famDraft;
  const p = normalizePerson(draft);
  delete p._family;
  delete p._toFamDraft;
  if (!p.gender) { formError = T('errGender'); render(); return; }
  const err = validatePerson(p);
  if (err) { formError = T(err); render(); return; }
  const same = sameIdOthers(p, D.people);
  if (same.length) { formError = T('duplicateId', { list: [p.name, ...same.map((x) => x.name)].join(', ') }); render(); return; }
  await guard(async () => {
    // Merge into the latest saved list, so a full tab left open can't undo edits made in the popup meanwhile.
    D = await updateData((d) => {
      const i = d.people.findIndex((x) => x.id === p.id);
      if (i >= 0) d.people[i] = { ...p, selected: d.people[i].selected }; else d.people.push(p);
      const f = joinFamily && d.families.find((x) => x.id === joinFamily);
      if (f && !f.members.includes(p.id)) f.members.push(p.id);
    });
    draft = null;
    formError = '';
    await dropDraft();
    // Added from a family form: back to that form with the new pilgrim ticked.
    if (toFamilyForm && famDraft) {
      famDraft.members = [...famDraft.members.filter((x) => x !== p.id), p.id];
      keepFamDraft();
    }
    render();
  });
}

// ---------- contact tab ----------

function renderContact(main) {
  const c = D.contact;
  const status = h('p', { className: 'small', role: 'status' });
  const advice = adviceLine();
  let timer;
  const flush = () => guard(async () => {
    clearTimeout(timer);
    D = await updateData((d) => { d.contact = normalizeContact(c); });
    D.contact = c; // keep editing the object the boxes are bound to
    const err = validateContact(c);
    status.className = 'small ' + (err ? 'error' : 'ok');
    status.textContent = err ? T(err) : T('saved');
    advice.update(err ? {} : c);
  });
  const saveSoon = () => { clearTimeout(timer); timer = setTimeout(flush, 250); };
  const types = { email: 'email', mobile: 'tel' };
  const fam = activeFamily(D);
  const own = fam && Object.values(fam.contact).some((v) => typeof v === 'string' && v.trim());
  put(main,
    own && h('div', { className: 'banner' }, T('famContactOwn', { name: fam.name }), ' ',
      h('button', { className: 'link', onclick: () => { tab = 'people'; editFamily(fam); } }, T('famEdit'))),
    h('p', { className: 'muted small' }, T('contactIntro')),
    h('div', { className: 'grid' }, CONTACT_FIELDS.map((k) => field(k, c, {
      type: types[k], onInput: saveSoon, onChange: flush, maxLength: k === 'pincode' ? 6 : 50, hint: k === 'pincode' ? T('pinIndiaOnly') : undefined,
    }))),
    advice,
    status);
  const err = validateContact(c);
  if (err) { status.className = 'small error'; status.textContent = T(err); }
  advice.update(err ? {} : c);
}

// ---------- releases tab ----------

const relName = (r) => r.name || (r.key ? T(r.key) : T('newRelease'));

function fmtCountdown(ms) {
  if (ms <= 0) return T('when0');
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hms = [Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return d ? `${d}d ${hms}` : hms;
}

const fmtIst = (at) => new Intl.DateTimeFormat(LOCALES[S.lang], {
  timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
}).format(at);

function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-at]').forEach((el) => { el.textContent = fmtCountdown(Number(el.dataset.at) - now); });
}

function releaseBanner() {
  const next = R.filter((r) => r.enabled)
    .map((r) => ({ r, at: nextOccurrence(r.day, r.time) }))
    .sort((a, b) => a.at - b.at)[0];
  return next
    ? h('div', { className: 'banner' },
      h('div', { className: 'small' }, T('nextRelease')),
      h('div', { className: 'n' }, relName(next.r)),
      h('div', { className: 'countdown big', 'data-at': next.at }),
      h('div', { className: 'small' }, T('opensAt', { when: fmtIst(next.at) })))
    : h('p', { className: 'muted' }, T('noReleases'));
}

function renderReleases(main) {
  let banner = releaseBanner();
  // Editing day/time must not rebuild the list (Chrome fires 'change' per time segment), so refresh only the countdowns.
  const refresh = (r, countdown) => {
    if (countdown) countdown.dataset.at = nextOccurrence(r.day, r.time);
    const nb = releaseBanner();
    banner.replaceWith(nb);
    banner = nb;
    tick();
  };
  // The storage listener swaps R for a fresh copy without redrawing this tab, so put an edited row back by id.
  const save = (r) => {
    const i = r ? R.findIndex((x) => x.id === r.id) : -1;
    if (i >= 0) R[i] = r;
    return saveReleases(R);
  };
  const missingDefaults = DEFAULT_RELEASES.filter((d) => !R.some((r) => r.id === d.id));

  put(main,
    banner,
    h('p', { className: 'muted small' }, T('releasesIntro')),
    h('p', { className: 'muted small' }, T('planIntro')),
    h('ul', { className: 'releases' }, R.map((r) => {
      const countdown = h('span', { className: 'countdown', 'data-at': nextOccurrence(r.day, r.time), hidden: !r.enabled });
      return h('li', {},
        h('input', {
          type: 'checkbox', checked: r.enabled, 'aria-label': relName(r),
          onchange: (e) => { r.enabled = e.target.checked; countdown.hidden = !r.enabled; save(r); refresh(r, countdown); },
        }),
        h('div', { className: 'rel' },
          h('input', {
            className: 'relname', value: relName(r), 'aria-label': T('releaseName'),
            onchange: (e) => { const v = e.target.value.trim(); if (v) r.name = v; else { delete r.name; e.target.value = relName(r); } save(r); refresh(r, countdown); },
          }),
          h('div', { className: 'relmeta' },
            h('label', {}, T('day') + ' ', h('input', {
              type: 'number', min: 1, max: 31, value: r.day, className: 'day',
              onchange: (e) => { r.day = Math.min(31, Math.max(1, parseInt(e.target.value, 10) || 1)); e.target.value = r.day; save(r); refresh(r, countdown); },
            })),
            h('label', {}, T('timeIst') + ' ', h('input', {
              type: 'time', value: r.time,
              onchange: (e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) { r.time = e.target.value; save(r); refresh(r, countdown); } },
            })),
            countdown),
          planRow(r, save)),
        h('button', {
          className: 'icon', title: T('delete'), 'aria-label': T('delete'),
          onclick: async () => { if (confirm(T('deleteConfirm', { name: relName(r) }))) { R = R.filter((x) => x.id !== r.id); await save(); render(); } },
        }, '✕'));
    })),
    h('div', { className: 'actions start' },
      h('button', {
        onclick: async () => { R.push({ id: crypto.randomUUID(), name: T('newRelease'), day: 1, time: '10:00', enabled: true }); await save(); render(); },
      }, T('addRelease')),
      missingDefaults.length > 0 && h('button', {
        onclick: async () => { R.push(...missingDefaults.map((d) => ({ ...d }))); await save(); render(); },
      }, T('restoreReleases'))),
    h('h3', {}, T('remindMe')),
    h('div', { className: 'checks' }, [1440, 60, 15, 0].map((off) => h('label', { className: 'check' },
      h('input', {
        type: 'checkbox',
        checked: S.reminders.includes(off),
        onchange: async (e) => {
          const set = new Set(S.reminders);
          if (e.target.checked) set.add(off); else set.delete(off);
          S = await saveSettings({ reminders: [...set] });
        },
      }), ' ' + T('rem' + off)))));
}

// "Book for [family]  Type [booking type]" under each release.
function planRow(r, save) {
  const typeSel = h('select', {
    'aria-label': T('planType'),
    disabled: !r.family,
    onchange: async (e) => { r.mode = e.target.value; await save(r); render(); },
  }, [['', T('planTypeFamily')], ...Object.keys(MODES).map((m) => [m, T('mode_' + m)])]
    .map(([v, label]) => h('option', { value: v, selected: releaseMode(r) === v }, label)));
  const whoSel = h('select', {
    'aria-label': T('planFor'),
    onchange: async (e) => { r.family = e.target.value; await save(r); render(); },
  }, [['', T('planNone')], ['*', T('planAll')], ...D.families.map((f) => [f.id, f.name])]
    .map(([v, label]) => h('option', { value: v, selected: (r.family || '') === v }, label)));
  const rd = r.family ? readiness(D, r, S.mode, S.lang) : null;
  return h('div', { className: 'relplan' },
    h('label', {}, T('planFor') + ' ', whoSel),
    h('label', {}, T('planType') + ' ', typeSel),
    rd && h('p', { className: 'ready ' + (rd.problems.length ? 'error' : 'ok') },
      rd.problems.length ? T('readyProblems', { name: rd.who, n: rd.problems.length, list: rd.problems.join(' · ') }) : T('readyOk', { name: rd.who, n: rd.count })));
}

// ---------- settings tab ----------

function setMsg(section, kind, text) {
  settingsMsg[section] = { kind, text };
  render();
}

const msg = (section) => settingsMsg[section] && h('p', { className: 'small ' + settingsMsg[section].kind, role: 'status' }, settingsMsg[section].text);

function pwProblem(a, b) {
  if (a.length < 8) return 'pwShort';
  if (a !== b) return 'pwMismatch';
  return null;
}

function securityControls() {
  const pwInput = (ph) => h('input', { type: 'password', placeholder: T(ph), 'aria-label': T(ph), autocomplete: 'new-password' });
  if (!ENC) {
    const a = pwInput('password');
    const b = pwInput('confirmPw');
    return h('div', { className: 'stack' }, a, b, h('button', {
      className: 'primary',
      onclick: () => guard(async () => {
        const err = pwProblem(a.value, b.value);
        if (err) return setMsg('security', 'error', T(err));
        await setPassword(a.value);
        ENC = true;
        setMsg('security', 'ok', T('pwSet'));
      }),
    }, T('setPw')));
  }
  const cur = (ph = 'currentPw') => h('input', { type: 'password', placeholder: T(ph), 'aria-label': T(ph), autocomplete: 'current-password' });
  const c1 = cur();
  const n1 = pwInput('newPw');
  const n2 = pwInput('confirmPw');
  const c2 = cur();
  return h('div', { className: 'stack' },
    h('p', { className: 'small ok' }, T('securityOn')),
    h('button', { onclick: async () => { clearTimeout(draftTimer); clearTimeout(famTimer); draft = null; famDraft = null; await lock(); showLock(); } }, T('lockNow')),
    h('details', {}, h('summary', {}, T('changePw')), h('div', { className: 'stack' }, c1, n1, n2, h('button', {
      onclick: () => guard(async () => {
        if (!(await unlock(c1.value))) return setMsg('security', 'error', T('wrongPw'));
        const err = pwProblem(n1.value, n2.value);
        if (err) return setMsg('security', 'error', T(err));
        await setPassword(n1.value);
        setMsg('security', 'ok', T('pwSet'));
      }),
    }, T('changePw')))),
    h('details', {}, h('summary', {}, T('removePw')), h('div', { className: 'stack' }, c2, h('button', {
      onclick: () => guard(async () => {
        if (!(await unlock(c2.value))) return setMsg('security', 'error', T('wrongPw'));
        await removePassword();
        ENC = false;
        setMsg('security', 'ok', T('pwRemoved'));
      }),
    }, T('removePw')))));
}

async function doExport() {
  if (!ENC && !confirm(T('exportPlainWarn'))) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(await exportBackup())], { type: 'application/json' }));
  h('a', { href: url, download: `ttd-govinda-autofill-backup-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function renderSettings(main) {
  // On-page Fill button: a setting, which open booking pages follow at once (the background tells them). Chrome granted
  // the booking site's site at install; Firefox grants it only on request, straight from this click, so that goes out first.
  const onPageBox = h('input', {
    type: 'checkbox',
    onchange: async (e) => {
      const want = e.target.checked;
      const asked = want ? chrome.permissions.request({ origins: SITE_ORIGINS }).catch(() => false) : Promise.resolve(true);
      if (!(await asked)) {
        e.target.checked = false;
        setMsg('onpage', 'error', T(chrome.commands ? 'onPageDenied' : 'onPageDeniedNoKey'));
        return;
      }
      S = await saveSettings({ onPageButton: want, onPageOfferSeen: true });
      onPageOn = want;
      delete settingsMsg.onpage;
      render();
    },
  });
  chrome.permissions.contains({ origins: SITE_ORIGINS })
    .then((has) => { onPageBox.checked = has && S.onPageButton !== false; })
    .catch(() => { onPageBox.checked = S.onPageButton !== false; });
  const shortcutEl = h('b', {}, '…');
  chrome.commands?.getAll().then((cmds) => {
    shortcutEl.textContent = cmds.find((c) => c.name === 'fill-page')?.shortcut || T('shortcutNone');
  });
  const importInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
    onchange: async (e) => {
      const file = e.target.files[0];
      if (!file || !confirm(T('importConfirm'))) return;
      try {
        if (file.size > 60 * 1024 * 1024) throw new Error('too big');
        await importBackup(JSON.parse(await file.text()));
        await dropDraft();
        location.reload();
      } catch {
        setMsg('backup', 'error', T('importBad'));
      }
    },
  });

  put(main,
    h('label', { className: 'field' }, h('span', {}, T('language')),
      h('select', {
        onchange: async (e) => {
          S = await saveSettings({ lang: e.target.value });
          document.documentElement.lang = S.lang;
          for (const k of Object.keys(settingsMsg)) delete settingsMsg[k]; // status lines were in the old language
          render();
        },
      }, Object.entries(LANGS).map(([k, v]) => h('option', { value: k, selected: S.lang === k }, v)))),
    h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: S.focusCaptcha, onchange: async (e) => { S = await saveSettings({ focusCaptcha: e.target.checked }); } }),
      ' ' + T('focusCaptcha')),
    h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: S.anySite, onchange: async (e) => { S = await saveSettings({ anySite: e.target.checked }); } }),
      ' ' + T('anySite')),
    h('label', { className: 'check' }, onPageBox, ' ' + T('onPageToggle')),
    h('p', { className: 'muted small' }, T('onPageHint')),
    msg('onpage'),
    h('label', { className: 'check' },
      h('input', {
        type: 'checkbox', checked: S.bigText,
        onchange: async (e) => { S = await saveSettings({ bigText: e.target.checked }); document.body.classList.toggle('big', S.bigText); },
      }),
      ' ' + T('bigText')),

    // Keyboard shortcut: not on phones (Firefox for Android has no commands API).
    !!chrome.commands && h('h3', {}, T('shortcut')),
    !!chrome.commands && h('p', { className: 'small' }, T('shortcutCurrent') + ' ', shortcutEl, ' ',
      h('button', { className: 'link', onclick: () => chrome.tabs.create({ url: SHORTCUTS_URL }) }, T('changeShortcut'))),

    h('h3', {}, T('security')),
    h('p', { className: 'muted small' }, T('securityIntro')),
    securityControls(),
    msg('security'),

    h('h3', {}, T('backup')),
    h('p', { className: 'muted small' }, T('backupIntro')),
    h('div', { className: 'actions start' },
      h('button', { onclick: doExport }, T('export')),
      h('button', {
        // A file picker closes the extension popup, so import runs from a full tab.
        onclick: () => (FULL ? importInput.click() : chrome.tabs.create({ url: 'govinda/popup.html?full=1&tab=settings' })),
      }, T('import')),
      importInput),
    msg('backup'),

    h('p', { className: 'muted small disclaimer' }, T('disclaimer')));
}

init();
