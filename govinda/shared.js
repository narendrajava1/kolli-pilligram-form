import { fillPage, showToast } from './filler.js';
import { t, LANGS } from './i18n.js';

export const SITE_URL = 'https://ttdevasthanams.ap.gov.in/';
export const PRIVACY_URL = 'https://adi95-dev.github.io/ttd-govinda-autofill/privacy-policy.html';
// Optional permission for the on-page Fill button (asked only when the user turns it on).
export const SITE_ORIGINS = ['https://ttdevasthanams.ap.gov.in/*', 'https://*.ttdevasthanams.ap.gov.in/*', 'https://tirupatibalaji.ap.gov.in/*', 'https://*.tirupatibalaji.ap.gov.in/*'];
// the booking site's booking portal, plus the older portal some services still use.
const SITE_HOSTS = ['ttdevasthanams.ap.gov.in', 'tirupatibalaji.ap.gov.in'];
export const isTtdUrl = (url) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && SITE_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h));
  } catch {
    return false;
  }
};

// Most-used first: this is the order of the popup's Booking type list.
export const MODES = {
  darshan: { max: 6 },
  spat: { max: 6 },
  // Arjitha / Virtual Seva: the booking site shows (persons per ticket) x (01 or 02 tickets) rows, so up to 2 x 2 = 4;
  // Seva Electronic DIP offers 01 or 02 persons, which the page's own row count (fewRows) reports.
  arjitha: { max: 4 },
  // Accommodation (/accommodation/pilgrim-details): the booking site's form always has 2 rows, whatever the room's pilgrim count.
  accommodation: { max: 2 },
  // Senior Citizen / differently-abled (/pld/): 1 or 2 persons, and only a spouse may accompany (the booking site's own text).
  pld: { max: 2 },
  // Angapradakshinam (/agp/, /apd/): the booking site's Number of Persons offers 1 or 2.
  agp: { max: 2 },
  srivani: { max: 4 },
  seva: { max: 1 },
  group: { max: 15 },
};
// Ticket bookings (not Srivari Seva volunteering): one booking contact, and children under 12 need no ticket.
export const TICKET_MODES = ['darshan', 'spat', 'srivani', 'arjitha', 'accommodation'];
// Bookings whose General Details take one booking contact (every type except Srivari Seva volunteering).
export const CONTACT_MODES = [...TICKET_MODES, 'pld', 'agp'];
export const GENDERS = ['Male', 'Female', 'Transgender'];
// Every the booking site pilgrim form accepts only these two (some sevas accept Aadhaar only).
export const ID_TYPES = ['Aadhaar', 'Passport'];
export const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const VISA_TYPES = ['', 'OCI', 'Tourist', 'Business', 'Employment', 'Student', 'Medical', 'Other'];
export const EMPLOYMENT = ['', 'Employed', 'Self-employed', 'Business', 'Retired', 'Student', 'Homemaker', 'Unemployed'];
export const CONTACT_FIELDS = ['email', 'city', 'state', 'country', 'pincode', 'gothram', 'mobile'];
export const ADDRESS_FIELDS = ['doorNo', 'street', 'city', 'district', 'state', 'country', 'pincode'];
const PHONE_FIELDS = ['mobile', 'ref1Phone', 'ref2Phone'];
const REMINDER_OPTIONS = [1440, 60, 15, 0];
// Group Seva progress is forgotten after this long without a fill.
const GROUP_TTL_MS = 45 * 60000;
// Continuing after a pause this long may really be a new start (e.g. a practice run), so the result says so.
const GROUP_PAUSE_MS = 5 * 60000;

// ---------- settings & releases (not sensitive, stored in the clear) ----------

export const DEFAULT_SETTINGS = {
  lang: 'en', mode: 'darshan', focusCaptcha: true, anySite: false, pwOfferDismissed: false,
  reminders: [1440, 15], groupDone: [], groupLast: '', groupAt: 0,
  agreedAt: 0, // when the user agreed to the data-use notice (0 = not yet: nothing can be saved or filled)
  planApplied: '', // '<release id>|<opening time>' whose plan was applied, so it is applied only once
  pinTipSeen: false, // the 'pin me to the toolbar' tip was dismissed
  bigText: false, // larger popup for easier reading
  onPageOfferSeen: false, // the 'Fill straight from the booking site's page' offer was answered (turned on, or Not now)
  onPageButton: true, // the big "Fill pilgrims" button is shown on the booking site's pilgrim pages (Settings turns it off)
};

// Typical monthly quota release pattern (IST). the booking site shifts these; users edit them in the Releases tab.
export const DEFAULT_RELEASES = [
  { id: 'arjitha', key: 'relArjitha', day: 18, time: '10:00', enabled: false },
  { id: 'anga', key: 'relAnga', day: 23, time: '10:00', enabled: false },
  { id: 'srivani', key: 'relSrivani', day: 23, time: '11:00', enabled: true },
  { id: 'senior', key: 'relSenior', day: 23, time: '15:00', enabled: false },
  { id: 'sed', key: 'relSed', day: 24, time: '10:00', enabled: true },
  { id: 'rooms', key: 'relRooms', day: 24, time: '15:00', enabled: true },
];

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

// One writer at a time across the popup, full tabs and the background worker: a Web Lock, shared by every page of
// the extension, around each read-change-write. Where Web Locks are missing (test stubs), a promise chain at least
// serialises callers within the page.
const chains = {};
const withLock = (name, fn) => {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(name, fn);
  const run = (chains[name] || Promise.resolve()).then(fn);
  chains[name] = run.catch(() => {});
  return run;
};

function sanitizeSettings(s) {
  const d = DEFAULT_SETTINGS;
  s = isObj(s) ? s : {};
  const int = (v, dv) => (Number.isInteger(v) && v >= 0 ? v : dv);
  return {
    lang: Object.hasOwn(LANGS, s.lang) ? s.lang : d.lang,
    mode: Object.hasOwn(MODES, s.mode) ? s.mode : d.mode,
    focusCaptcha: typeof s.focusCaptcha === 'boolean' ? s.focusCaptcha : d.focusCaptcha,
    anySite: typeof s.anySite === 'boolean' ? s.anySite : d.anySite,
    pwOfferDismissed: typeof s.pwOfferDismissed === 'boolean' ? s.pwOfferDismissed : d.pwOfferDismissed,
    reminders: Array.isArray(s.reminders) ? [...new Set(s.reminders.filter((m) => REMINDER_OPTIONS.includes(m)))] : d.reminders,
    // Group Seva progress is kept by member id, so unticking, reordering or deleting someone can't skip or repeat a member.
    groupDone: Array.isArray(s.groupDone) ? s.groupDone.filter((x) => typeof x === 'string').slice(0, 500) : [],
    groupLast: typeof s.groupLast === 'string' ? s.groupLast : '',
    groupAt: int(s.groupAt, 0),
    agreedAt: int(s.agreedAt, 0),
    planApplied: typeof s.planApplied === 'string' ? s.planApplied.slice(0, 200) : '',
    pinTipSeen: typeof s.pinTipSeen === 'boolean' ? s.pinTipSeen : d.pinTipSeen,
    bigText: typeof s.bigText === 'boolean' ? s.bigText : d.bigText,
    onPageOfferSeen: typeof s.onPageOfferSeen === 'boolean' ? s.onPageOfferSeen : d.onPageOfferSeen,
    onPageButton: typeof s.onPageButton === 'boolean' ? s.onPageButton : d.onPageButton,
  };
}

function sanitizeReleases(list) {
  if (!Array.isArray(list)) return null;
  return list.filter((r) => isObj(r) && typeof r.id === 'string' && Number.isInteger(r.day) && r.day >= 1 && r.day <= 31
    && typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time))
    .map((r) => ({
      id: r.id,
      day: r.day,
      time: r.time,
      enabled: r.enabled !== false,
      ...(typeof r.key === 'string' ? { key: r.key } : {}),
      ...(typeof r.name === 'string' ? { name: r.name } : {}),
      // Plan: who this release is for ('' none, '*' all ticked pilgrims, or a family id) and its booking type.
      ...(typeof r.family === 'string' ? { family: r.family.slice(0, 100) } : {}),
      ...(typeof r.mode === 'string' ? { mode: r.mode } : {}),
    }));
}

// First run: start in Chrome's own language when it is one of the six.
function chromeLang() {
  try {
    const l = (chrome.i18n.getUILanguage() || '').slice(0, 2).toLowerCase();
    return Object.hasOwn(LANGS, l) ? l : 'en';
  } catch {
    return 'en';
  }
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return sanitizeSettings(settings ?? { lang: chromeLang() });
}

// A settings patch is a read-merge-write too: under its own lock, so a toggle in the popup and the worker's Group
// Seva progress can't erase each other.
export const saveSettings = (patch) => withLock('govinda-settings', async () => {
  const next = sanitizeSettings({ ...(await getSettings()), ...patch });
  await chrome.storage.local.set({ settings: next });
  return next;
});

export async function getReleases() {
  const { releases } = await chrome.storage.local.get('releases');
  return sanitizeReleases(releases) || DEFAULT_RELEASES.map((r) => ({ ...r }));
}

export const saveReleases = (releases) => chrome.storage.local.set({ releases });

// ---------- page type ----------
// The booking type a booking page is for, from its address (the booking site's own routes), or null when the address doesn't say.
// Srivari Seva pages decide individual vs group inside the booking, so an individual/group choice is kept.
export function pageMode(url, current) {
  if (!isTtdUrl(url)) return null;
  const u = new URL(url);
  const p = u.pathname;
  if (p === '/pilgrim-details') {
    const from = u.searchParams.get('from');
    if (from === 'sed' || from === 'spat') return current === 'spat' ? 'spat' : 'darshan';
    return null;
  }
  if (p === '/slot-booking' || p === '/slot-booking/') return current === 'spat' ? 'spat' : 'darshan'; // Special Entry Darshan slot page
  if (p.startsWith('/spat/')) return current === 'darshan' || current === 'spat' ? current : 'spat'; // Sri PAT Special Entry Darshan
  if (p.startsWith('/ssdpat/')) return current === 'spat' ? 'spat' : 'darshan';
  if (/^\/(arjitha-seva|virtual-seva|seva-dip)\//.test(p)) return 'arjitha';
  if (p.startsWith('/accommodation/')) return 'accommodation';
  if (p.startsWith('/pld/')) return 'pld';
  if (p.startsWith('/agp/') || p.startsWith('/apd/')) return 'agp';
  if (p.startsWith('/srivari-seva/')) return current === 'seva' || current === 'group' ? current : 'seva';
  return null;
}

// ---------- release plan ----------
// Each quota release can say who it is for. From 30 minutes before it opens until 2 hours after, that family and
// booking type are picked for the user: once per opening, so a change made by hand afterwards stays.
export const PLAN_BEFORE_MS = 30 * 60000;
export const PLAN_AFTER_MS = 120 * 60000;
const RELEASE_MODES = { sed: 'darshan', arjitha: 'arjitha', srivani: 'srivani', rooms: 'accommodation', senior: 'pld', anga: 'agp' };
// A release's booking type: the one chosen for it, else the usual one for that release ('' = the family's usual type).
export function releaseMode(r) {
  const m = typeof r.mode === 'string' ? r.mode : RELEASE_MODES[r.id];
  return Object.hasOwn(MODES, m || '') ? m : '';
}

// The planned release whose booking window is open now, if any: { r, at }. When two windows overlap (10:00 and
// 11:00 on the same day), a release that has already opened keeps priority over the next one until its window ends.
// On a booking page of a known type (onPage), only a release of that type (or with no fixed type) counts, so a slow
// queue can't carry the 11:00 plan's family into the 10:00 booking's form.
const SRIVARI_MODES = ['seva', 'group']; // one kind of booking page: individual or group is chosen inside the booking
const samePage = (a, b) => a === b || (SRIVARI_MODES.includes(a) && SRIVARI_MODES.includes(b));
export function liveRelease(releases, now = Date.now(), onPage = null, families = null) {
  let best = null;
  const rank = (at) => (at <= now ? [0, now - at] : [1, at - now]);
  for (const r of releases) {
    if (!r.enabled || !r.family) continue;
    // The plan's real type: its own, else its family's usual one ('*' plans with no type fit any page). A plan
    // whose family is gone is skipped, so it can't hide another plan in the same window.
    const fam = families && r.family !== '*' ? families.find((f) => f.id === r.family) : null;
    if (families && r.family !== '*' && !fam) continue;
    const type = releaseMode(r) || fam?.mode || '';
    if (onPage && type && !samePage(type, onPage)) continue;
    const at = nextOccurrence(r.day, r.time, now - PLAN_AFTER_MS);
    if (!at || now < at - PLAN_BEFORE_MS || now > at + PLAN_AFTER_MS) continue;
    const [a, b] = rank(at);
    if (!best || a < best.rank[0] || (a === best.rank[0] && b < best.rank[1])) best = { r, at, rank: [a, b] };
  }
  return best && { r: best.r, at: best.at };
}

// Is a planned release ready? Checks the people it will fill and the booking contact it will use, the way the booking site's
// form will. Returns { who, count, problems: [text] } (problems already in the user's language).
export function readiness(data, r, currentMode, lang) {
  const T = (k, v) => t(lang, k, v);
  const fam = r.family === '*' ? null : data.families.find((f) => f.id === r.family);
  if (r.family !== '*' && !fam) return null;
  const people = fam ? familyMembers(data, fam) : data.people.filter((p) => p.selected !== false);
  const mode = releaseMode(r) || fam?.mode || currentMode;
  const problems = [];
  const c = fam ? fillContact({ ...data, activeFamily: fam.id }) : data.contact; // the contact the fill will use
  if (!people.length) problems.push(T('readyEmpty'));
  for (const p of people) {
    const err = p.gender ? validatePerson(p) : 'errGender';
    if (err) problems.push(`${p.name || '—'}: ${T(err)}`);
    // Angapradakshinam: the booking site's age check is 12 to 120 for every row, and the weekly locals' booking takes Aadhaar only.
    else if (mode === 'agp' && isUnder12(p)) problems.push(T('readyAgpAge', { name: p.name }));
    else if (TICKET_MODES.includes(mode) && isUnder12(p)) problems.push(T('readyUnder12', { name: p.name }));
    if (mode === 'agp' && p.idType === 'Passport') problems.push(T('readyAgpPassport', { name: p.name }));
    // Srivari Seva (individual or group): the booking site takes sevaks aged 18 to 70, passports starting with a letter, and an
    // Indian mobile number.
    if (mode === 'seva' || mode === 'group') {
      const a = personAge(p);
      if (Number.isInteger(a) && (a < 18 || a > 70)) problems.push(T('readySevaAge', { name: p.name }));
      if (p.idType === 'Passport' && !/^[A-Z][A-Z0-9]{6,9}$/.test(p.idNumber || '')) problems.push(T('readySevaPassport', { name: p.name }));
      const mob = normalizeMobile(p.mobile || c.mobile || '');
      if (mob && !/^[6-9]\d{9}$/.test(mob)) problems.push(T('readySevaMobile', { name: p.name }));
      const adv = contactAdvice(p); // the booking site's seva form looks the pincode up and overwrites the state it doesn't match
      if (adv?.key === 'pinStateMismatch') problems.push(`${p.name}: ${T(adv.key, adv.vars)}`);
    }
  }
  const dupes = duplicateIds(people);
  if (dupes.length) problems.push(T('duplicateId', { list: dupes.map((p) => p.name).join(', ') }));
  if (mode !== 'group' && people.length > MODES[mode].max) problems.push(T('famTooMany', { n: people.length, max: MODES[mode].max }));
  // Senior Citizen darshan: the booking site's row 1 is the senior (65+, age locked to the slot page) and row 2 the spouse, whom
  // it accepts only at 50 to 120. Check against the older person, whichever order the list is in.
  if (mode === 'pld' && people.length === 2) {
    const [x, y] = [...people].sort((a, b) => (personAge(b) ?? 0) - (personAge(a) ?? 0));
    if ((personAge(x) ?? 0) >= 65) {
      const a = personAge(y);
      if (Number.isInteger(a) && (a < 50 || a > 120)) problems.push(T('readySpouse', { name: y.name }));
      if (people[0] !== x) problems.push(T('readySeniorFirst', { name: x.name }));
    }
  }
  if (CONTACT_MODES.includes(mode)) {
    const need = mode === 'agp' ? ['email', 'pincode'] : ['email', 'city', 'state', 'country', 'pincode']; // agp: the booking site sets the city
    const missing = need.filter((k) => !(typeof c[k] === 'string' && c[k].trim()));
    if (missing.length) problems.push(T('readyMissingContact', { list: missing.map((k) => T(k)).join(', ') }));
    const bad = validateContact(c);
    if (bad) problems.push(T(bad));
    const adv = !bad && contactAdvice(c);
    if (adv?.key === 'pinStateMismatch') problems.push(T(adv.key, adv.vars));
  }
  return { who: fam ? fam.name : T('planAll'), count: people.length, problems };
}

// Applies the live release's plan if it hasn't been applied for this opening. Returns true if anything changed.
export async function applyReleasePlan(now = Date.now(), onPage = null) {
  const live = liveRelease(await getReleases(), now, onPage, (await loadData()).families);
  if (!live) return false;
  const s = await getSettings();
  // The plan's content is part of the tag, so a plan edited during its window is applied (once) too.
  const tag = `${live.r.id}|${live.at}|${live.r.family}|${live.r.mode ?? ''}`;
  if (s.planApplied === tag) return false;
  const who = live.r.family;
  if (who !== '*' && !(await loadData()).families.some((f) => f.id === who)) return false; // family since deleted
  let before = '';
  const d = await updateData((x) => {
    before = x.activeFamily;
    if (who === '*') x.activeFamily = '';
    else pickFamily(x, who);
  });
  const fam = who === '*' ? null : d.families.find((f) => f.id === who);
  const mode = releaseMode(live.r) || fam?.mode || '';
  const modeChanged = !!mode && mode !== s.mode;
  // A different set of people or type starts a Group Seva run over, as when switching by hand.
  const reset = modeChanged || before !== d.activeFamily;
  await saveSettings({ planApplied: tag, ...(modeChanged ? { mode } : {}), ...(reset ? { groupDone: [], groupLast: '', groupAt: 0 } : {}) });
  return true;
}

const IST_OFFSET_MS = 330 * 60000;

// Next time (epoch ms) that day-of-month `day` at `time` IST comes round. Short months clamp to their last day.
export function nextOccurrence(day, time, now = Date.now()) {
  const [hh, mm] = String(time ?? '').split(':').map(Number); // a malformed release yields null, never a throw
  const ist = new Date(now + IST_OFFSET_MS); // UTC fields of this Date are IST wall-clock
  for (let i = 0; i < 14; i++) {
    const y = ist.getUTCFullYear();
    const m = ist.getUTCMonth() + i;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const at = Date.UTC(y, m, Math.min(day, last), hh, mm) - IST_OFFSET_MS;
    if (at > now) return at;
  }
  return null;
}

// ---------- people ----------

// Age on the computer's own date, the way the booking site's pages work it out (its date pickers and age checks run in the
// browser, on local time). The date is read as plain numbers, so no time zone can shift it.
export function ageFrom(dob, now = new Date()) {
  const [y, m, d] = String(dob ?? '').split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age;
}

// A date of birth counts only as YYYY-MM-DD text; anything else falls back to the typed age (or nothing).
const isDob = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
export const personAge = (p) => {
  if (isDob(p.dob)) { const a = ageFrom(p.dob); return Number.isFinite(a) ? a : null; }
  return Number.isInteger(p.age) ? p.age : null;
};
export const isUnder12 = (p) => { const a = personAge(p); return Number.isInteger(a) && a < 12; };

export const maskId = (n = '') => (n.length > 4 ? '•••• ' + n.slice(-4) : n);

// the booking site refuses two pilgrims with the same ID number ("Duplicate ID card numbers cannot be submitted").
const idKey = (p) => String(p.idNumber ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
export function duplicateIds(people) {
  const by = new Map();
  for (const p of people) {
    const id = idKey(p);
    if (id) by.set(id, [...(by.get(id) || []), p]);
  }
  return [...by.values()].filter((g) => g.length > 1).flat();
}
// The other pilgrims in a list who carry this person's ID number. Saving is refused only for a clash with the
// person being saved, never for a clash already in the list between two others (an imported or merged backup).
export const sameIdOthers = (p, people) => {
  const id = idKey(p);
  return id ? people.filter((x) => x.id !== p.id && idKey(x) === id) : [];
};

const splitList = (s) => (Array.isArray(s) ? s : (s || '').split(',').map((x) => x.trim()).filter(Boolean));

// the booking site name boxes take English letters and spaces only (2–80): turn initials/separators into spaces, drop accents.
// Indic script is kept so validation can point it out instead of silently losing it.
export const cleanName = (s) => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// "+91 98480 22338" / "098480-22338" -> "9848022338"; foreign numbers keep their "+".
export const normalizeMobile = (s) => {
  const x = String(s ?? '').replace(/[\s\-().]/g, '');
  const m = x.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return m ? m[1] : x;
};

// Aadhaar numbers carry a Verhoeff check digit, which catches most typos.
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
// Standard Verhoeff permutation table (identical to the booking site's own validator, module 88705).
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
export const verhoeffOk = (num) => [...String(num ?? '')].reverse().reduce((c, ch, i) => VD[c][VP[i % 8][+ch]], 0) === 0;

// Text boxes hold strings; a backup written by hand or by another tool may carry numbers ("idNumber": 123456789012)
// or booleans in them. They are read as their text, so nothing downstream meets a non-string where it expects one.
const TEXT_KEYS = ['name', 'gender', 'idType', 'idNumber', 'dob', 'nationality', 'visaType', 'visaNumber', 'visaValidity',
  'mobile', 'email', 'bloodGroup', 'gothram', 'doorNo', 'street', 'city', 'district', 'state', 'country', 'pincode',
  'qualification', 'employment', 'designation', 'specialization', 'ref1Name', 'ref1Phone', 'ref2Name', 'ref2Phone'];
const textFields = (o) => {
  for (const k of TEXT_KEYS) {
    if (typeof o[k] === 'number' || typeof o[k] === 'boolean') o[k] = String(o[k]);
    else if (o[k] != null && typeof o[k] !== 'string') delete o[k]; // an object or array in a text box is garbage
  }
  return o;
};

export function normalizePerson(p) {
  const out = textFields({});
  for (const [k, v] of Object.entries(p)) out[k] = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v;
  textFields(out);
  for (const k of ['name', 'ref1Name', 'ref2Name']) if (typeof out[k] === 'string') out[k] = cleanName(out[k]);
  out.age = out.age === '' || out.age == null ? null : parseInt(out.age, 10);
  out.idNumber = out.idType === 'Aadhaar'
    ? String(out.idNumber ?? '').replace(/\D/g, '')
    : String(out.idNumber ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  for (const k of PHONE_FIELDS) if (out[k]) out[k] = normalizeMobile(out[k]);
  if (out.visaNumber) out.visaNumber = String(out.visaNumber).replace(/\s/g, '').toUpperCase();
  if (out.pincode) out.pincode = String(out.pincode).replace(/\s/g, '');
  return cleanSevaFields(out);
}

// Srivari Seva's profile boxes accept only these characters (the booking site's own rules), so others become spaces:
// "B.Tech" -> "B Tech", "12/3, MG Road" -> "12-3, MG Road", "Y.S.R. Kadapa (YSR)" -> "Y S R Kadapa YSR".
// Run on save and again at fill time (pilgrims saved before 2.4, or imported).
function cleanSevaFields(out) {
  const keep = (v, bad) => v.replace(bad, ' ').replace(/\s+/g, ' ').trim();
  for (const k of ['qualification', 'designation', 'specialization']) if (typeof out[k] === 'string') out[k] = keep(out[k], /[^A-Za-z0-9 -]/g);
  if (typeof out.street === 'string') out.street = keep(out.street.replace(/\//g, '-'), /[^A-Za-z0-9\- .,]/g);
  if (typeof out.district === 'string') out.district = keep(out.district, /[^A-Za-z ]/g);
  return out;
}

export function normalizeContact(c) {
  const out = {};
  for (const [k, v] of Object.entries(c || {})) out[k] = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v;
  textFields(out);
  if (out.mobile) out.mobile = normalizeMobile(out.mobile);
  if (out.pincode) out.pincode = String(out.pincode).replace(/\s/g, '');
  return out;
}

const NAME_RE = /^[A-Za-z][A-Za-z ]{1,79}$/;
const LETTERS = /^[A-Za-z ]+$/;

// Mirrors the rules on the booking site's own pilgrim form, so problems show up while saving, not on booking day.
export function validateContact(c) {
  const v = (k) => (typeof c[k] === 'string' ? c[k].trim() : '');
  // the booking site's email rule: no '+', at least 2 characters before '@', ending of 2–4 letters.
  if (v('email') && !/^[A-Za-z0-9][A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+\.[A-Za-z]{2,4}$/.test(v('email'))) return 'errEmail';
  for (const k of PHONE_FIELDS) {
    const m = normalizeMobile(v(k));
    if (m && !/^[6-9]\d{9}$/.test(m) && !/^\+\d{10,15}$/.test(m)) return 'errMobile';
  }
  if (v('pincode') && !/^[1-9]\d{5}$/.test(v('pincode'))) return 'errPincode'; // an Indian pincode, even for NRIs
  if (v('city') && !(LETTERS.test(v('city')) && v('city').length <= 50)) return 'errCity';
  // the booking site's Gothram box (Virtual Seva, Arjitha homam) takes a single word of English letters: no spaces.
  if (v('gothram') && !/^[A-Za-z]{1,50}$/.test(v('gothram'))) return 'errGothram';
  for (const k of ['state', 'country']) {
    if (v(k) && !(LETTERS.test(v(k)) && v(k).length >= 3 && v(k).length <= 50)) return 'errStateCountry';
  }
  return null;
}

// ---------- pincode advice (shown beside the boxes and in release checks; never blocks saving) ----------
// the booking site's pincode box takes digits only, up to six, whatever the country: only Indian pincodes are accepted (the
// Pincode box says so). For an Indian address, the first two digits of a pincode belong to particular states
// (India Post's circles), so a pincode that can't be the typed state's is flagged.
// Neighbouring states that share a series are listed generously: a false warning is worse than a missed one.
const INDIA_NAMES = new Set(['india', 'bharat', 'bharath', 'republicofindia', 'hindustan']);
const PIN_SERIES = [
  [['delhi', 'newdelhi', 'nctofdelhi', 'nctdelhi'], [11]],
  [['haryana'], [12, 13]],
  [['punjab'], [14, 15, 16]],
  [['chandigarh'], [16]],
  [['himachalpradesh', 'himachal'], [17]],
  [['jammuandkashmir', 'jammukashmir', 'jammu', 'kashmir'], [18, 19]],
  [['ladakh'], [19]],
  [['uttarpradesh'], [20, 21, 22, 23, 24, 25, 26, 27, 28]],
  [['uttarakhand', 'uttaranchal'], [24, 26]],
  [['rajasthan'], [30, 31, 32, 33, 34]],
  [['gujarat'], [36, 37, 38, 39]],
  [['dadraandnagarhavelianddamananddiu', 'dadraandnagarhaveli', 'dadranagarhaveli', 'damananddiu', 'daman', 'diu'], [36, 39]],
  [['maharashtra'], [40, 41, 42, 43, 44]],
  [['goa'], [40]],
  [['madhyapradesh'], [45, 46, 47, 48]],
  [['chhattisgarh', 'chattisgarh'], [49]],
  [['telangana', 'telengana'], [50]],
  [['andhrapradesh', 'andhra'], [50, 51, 52, 53]], // 50: villages that moved from Khammam to Andhra Pradesh in 2014
  [['karnataka'], [56, 57, 58, 59]],
  [['tamilnadu'], [60, 61, 62, 63, 64]],
  [['puducherry', 'pondicherry'], [53, 60, 67]], // Puducherry and Karaikal, Yanam, Mahe
  [['kerala', 'keralam'], [67, 68, 69]],
  [['lakshadweep'], [68]],
  [['westbengal'], [70, 71, 72, 73, 74]],
  [['sikkim'], [73]],
  [['andamanandnicobarislands', 'andamanandnicobar', 'andaman'], [74]],
  [['odisha', 'orissa'], [75, 76, 77]],
  [['assam'], [78]],
  [['arunachalpradesh', 'meghalaya', 'manipur', 'mizoram', 'nagaland', 'tripura'], [79]],
  [['bihar'], [80, 81, 82, 83, 84, 85]],
  [['jharkhand'], [81, 82, 83]],
];
const letterKey = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const pinSeriesOf = (state) => { const k = letterKey(state); return k ? PIN_SERIES.find(([names]) => names.includes(k))?.[1] ?? null : null; };
// 50, 51, 52, 53 -> "50–53"; 53, 60, 67 -> "53, 60, 67"
const fmtSeries = (list) => list.reduce((runs, n) => {
  const last = runs[runs.length - 1];
  if (last && n === last[1] + 1) last[1] = n; else runs.push([n, n]);
  return runs;
}, []).map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');

// Advice for a set of address fields (booking contact, a family's contact, a sevak's address): null, or
// { key: 'pinStateMismatch', vars } (probably a typing mistake).
export function contactAdvice(c) {
  const v = (k) => (typeof c?.[k] === 'string' ? c[k].trim() : '');
  const pin = v('pincode');
  if (!/^[1-9]\d{5}$/.test(pin)) return null; // no pincode yet, or one that validateContact already reports
  const country = letterKey(v('country'));
  if (country && !INDIA_NAMES.has(country)) return null; // an address abroad: its state isn't an Indian state
  if (pin[0] === '9') return null; // Army Postal Service pincodes don't follow the states
  const series = pinSeriesOf(v('state'));
  if (!series || series.includes(Number(pin.slice(0, 2)))) return null; // an unknown state name, or a match
  return { key: 'pinStateMismatch', vars: { pin, state: v('state'), series: fmtSeries(series) } };
}

export function validatePerson(p) {
  if (!p.name) return 'errName';
  if (!NAME_RE.test(p.name)) return 'errNameLetters';
  const age = personAge(p);
  if (!Number.isInteger(age) || age < 0 || age > 120 || (!p.dob && age < 1)) return 'errAgeDob';
  if (!ID_TYPES.includes(p.idType)) return 'errIdType';
  const id = p.idNumber;
  if (!id) return 'errId';
  if (p.idType === 'Aadhaar') {
    if (!/^[2-9]\d{11}$/.test(id)) return 'errAadhaarFormat';
    if (!verhoeffOk(id)) return 'errAadhaarChecksum';
  }
  if (p.idType === 'Passport') {
    if (!/^[A-Z0-9]{7,10}$/.test(id)) return 'errPassport';
    // the booking site won't continue without these for a passport pilgrim.
    const n = new Date(); // the user's own date, as the picker and the booking site's date box use; a visa ending today is valid
    const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
    if (!/^[A-Za-z ]{3,60}$/.test(p.nationality || '') || !/^[A-Z0-9]{3,30}$/.test(p.visaNumber || '')
      || !/^[A-Za-z0-9-]{3,30}$/.test(p.visaType || '') || !p.visaValidity || p.visaValidity < today) return 'errPassportExtras';
  }
  for (const k of ['ref1Name', 'ref2Name']) if (p[k] && !NAME_RE.test(p[k])) return 'errNameLetters';
  return validateContact(p);
}

// ---------- vault: people + contact, optionally AES-GCM encrypted ----------
// Stored as { enc: false, data } or { enc: true, salt, iv, ct }. When encrypted, the derived key lives
// only in chrome.storage.session (memory), so it is gone once Chrome closes.

export class LockedError extends Error {
  constructor() { super('locked'); }
}
// The saved details can't be opened with the key this browser holds (damaged, or a key left from another vault).
export class VaultError extends Error {
  constructor() { super('vault'); }
}

const EMPTY = { people: [], contact: {}, families: [], activeFamily: '' };
const te = new TextEncoder();
const td = new TextDecoder();

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'],
  );
}

async function sessionKey() {
  const { vaultKey } = await chrome.storage.session.get('vaultKey');
  return vaultKey ? crypto.subtle.importKey('raw', fromB64(vaultKey), 'AES-GCM', true, ['encrypt', 'decrypt']) : null;
}

async function rememberKey(key) {
  await chrome.storage.session.set({ vaultKey: toB64(await crypto.subtle.exportKey('raw', key)) });
}

// Families: named sets of saved pilgrims (one person can be in several), each with optional contact details of
// its own. Members are kept by person id, in the family's own booking order.
const cleanFamilies = (list) => (Array.isArray(list) ? list : [])
  .filter((f) => isObj(f) && typeof f.id === 'string' && f.id && typeof f.name === 'string')
  .map(uniqueIds())
  .map((f) => ({
    id: f.id,
    name: f.name.slice(0, 40),
    members: Array.isArray(f.members) ? [...new Set(f.members.filter((x) => typeof x === 'string'))] : [],
    contact: isObj(f.contact) ? f.contact : {},
    mode: Object.hasOwn(MODES, f.mode) ? f.mode : '', // usual booking type: picking the family switches to it
  }));

// Ids must be unique (a hand-edited or merged backup can repeat one): a repeat gets its position appended, the
// same on every read, so picks, families and Group Seva progress never mix two records up.
function uniqueIds() {
  const seen = new Set();
  return (x, i) => {
    let id = x.id;
    for (let n = 1; seen.has(id); n++) id = `${x.id}-${i}-${n}`;
    seen.add(id);
    return id === x.id ? x : { ...x, id };
  };
}

// Every person needs a unique id (v1 records had none); stable across reads until a save stores it. Text fields
// that a backup stored as numbers are read as text (see textFields), so the popup and the filler never meet one.
const withIds = (data) => {
  const families = cleanFamilies(data.families).map((f) => ({ ...f, contact: textFields({ ...f.contact }) }));
  return {
    people: (Array.isArray(data.people) ? data.people : []).filter(isObj).map((p, i) => textFields(p.id ? { ...p } : { ...p, id: 'v1-' + i })).map(uniqueIds()),
    contact: textFields(isObj(data.contact) ? { ...data.contact } : {}),
    families,
    activeFamily: families.some((f) => f.id === data.activeFamily) ? data.activeFamily : '',
  };
};

export const activeFamily = (data) => data.families.find((f) => f.id === data.activeFamily) || null;
export const familyMembers = (data, fam) => fam.members.map((id) => data.people.find((p) => p.id === id)).filter(Boolean);

// Who a fill uses: the ticked members of the picked family in that family's order, or else every ticked pilgrim.
export function fillList(data) {
  const fam = activeFamily(data);
  return (fam ? familyMembers(data, fam) : data.people).filter((p) => p.selected !== false);
}

// The booking contact for a fill: the picked family's own details, box by box, over the shared Contact tab.
export function fillContact(data) {
  const fam = activeFamily(data);
  if (!fam) return data.contact;
  const own = Object.entries(fam.contact).filter(([, v]) => typeof v === 'string' && v.trim());
  return { ...data.contact, ...Object.fromEntries(own) };
}

// Picking a family ticks exactly its members; "All pilgrims" ('') leaves the ticks as they are.
export function pickFamily(data, id) {
  const fam = data.families.find((f) => f.id === id);
  data.activeFamily = fam ? fam.id : '';
  if (fam) for (const p of data.people) p.selected = fam.members.includes(p.id);
}

// Deleting a pilgrim also takes them out of every family.
export function removePerson(data, id) {
  data.people = data.people.filter((p) => p.id !== id);
  for (const f of data.families) f.members = f.members.filter((x) => x !== id);
}

async function rawVault() {
  const { vault, pilgrims } = await chrome.storage.local.get(['vault', 'pilgrims']);
  // v1 stored a bare `pilgrims` array.
  return vault || { enc: false, data: { ...EMPTY, people: Array.isArray(pilgrims) ? pilgrims : [] } };
}

async function encryptWith(key, salt, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(data)));
  return { enc: true, salt, iv: toB64(iv), ct: toB64(ct) };
}

// One read: returns { data, enc } or throws LockedError.
export async function openVault() {
  for (let tries = 0; ; tries++) {
    const v = await rawVault();
    if (!v.enc) return { data: withIds({ ...EMPTY, ...v.data }), enc: false };
    const key = await sessionKey();
    if (!key) throw new LockedError();
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(v.iv) }, key, fromB64(v.ct));
      return { data: withIds({ ...EMPTY, ...JSON.parse(td.decode(pt)) }), enc: true };
    } catch (e) {
      // A password change in another page stores the new key a moment before the new vault: read both again.
      if (tries >= 2) throw new VaultError();
      await new Promise((r) => setTimeout(r, 40));
    }
  }
}

export const loadData = async () => (await openVault()).data;
export const isEncrypted = async () => (await rawVault()).enc;
export const isLocked = async () => (await rawVault()).enc && !(await sessionKey());

// Seal data the way the stored vault is: encrypted with the unlocked key, or plain.
async function sealVault(data) {
  const v = await rawVault();
  if (!v.enc) return { enc: false, data };
  const key = await sessionKey();
  if (!key) throw new LockedError();
  return encryptWith(key, v.salt, data);
}

// Without the lock, two windows saving at once could each read the vault, then overwrite the other's save in the
// moment between the check below and the write.
const withVaultLock = (fn) => withLock('govinda-vault', fn);

const writeVault = (data) => withVaultLock(async () => {
  await chrome.storage.local.set({ vault: await sealVault(data) });
  await chrome.storage.local.remove('pilgrims');
});

// chrome.storage has no transactions, and each page keeps its own save queue. Inside the lock, a read-change-write
// still checks just before writing that the stored vault is the one it read (a second line of defence); if another
// writer got in between (only possible without Web Locks), it backs off and starts again from the new data.
const vaultSnapshot = async () => JSON.stringify((await chrome.storage.local.get('vault')).vault ?? null);
const writeUnlessChanged = (build) => withVaultLock(async () => {
  for (let tries = 0; ; tries++) {
    const before = await vaultSnapshot();
    const out = await build();
    if (tries < 20 && (await vaultSnapshot()) !== before) { await new Promise((r) => setTimeout(r, 5 + tries * 5)); continue; }
    if (out.beforeWrite) await out.beforeWrite();
    await chrome.storage.local.set({ vault: out.vault });
    await chrome.storage.local.remove('pilgrims');
    return out.result;
  }
});

// Saves run one at a time, in order, so quick clicks can't overwrite each other.
let saveChain = Promise.resolve();
const queued = (job) => {
  const run = saveChain.then(job);
  saveChain = run.catch(() => {});
  return run;
};
export const saveData = (data) => queued(() => writeVault(data));
// Applies `change` to the latest saved data (not a page's own copy) and returns the result, so a tab left
// open for a while can't wipe pilgrims added or edited elsewhere since it loaded.
export const updateData = (change) => queued(() => writeUnlessChanged(async () => {
  const { data } = await openVault();
  change(data);
  return { vault: await sealVault(data), result: data };
}));
// Resolves once every save started so far has reached storage.
export const savesSettled = () => saveChain;

// Password changes and imports wait for this page's other saves (queued), and password changes also re-check
// for a save from another page just before writing (writeUnlessChanged), so neither overwrites the other.
export const setPassword = (password) => queued(async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt); // the slow step, done before the data is read
  await writeUnlessChanged(async () => ({
    vault: await encryptWith(key, toB64(salt), await loadData()),
    // Key first: open pages re-read the vault as soon as it changes and must find the key that opens it.
    beforeWrite: () => rememberKey(key),
  }));
});

// Returns the decrypted data on success (so the caller doesn't decrypt twice), or null for a wrong password.
export async function unlock(password) {
  const v = await rawVault();
  if (!v.enc) return withIds({ ...EMPTY, ...v.data });
  const key = await deriveKey(password, fromB64(v.salt));
  let pt;
  try {
    pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(v.iv) }, key, fromB64(v.ct));
  } catch {
    return null;
  }
  await rememberKey(key);
  return withIds({ ...EMPTY, ...JSON.parse(td.decode(pt)) });
}

export const removePassword = () => queued(async () => {
  // Another page's save sealed with the key just before this write can land after it: then read that save back
  // (the key still opens it) and write it plain again, before the key is dropped.
  for (let tries = 0; tries < 5; tries++) {
    await writeUnlessChanged(async () => ({ vault: { enc: false, data: await loadData() } }));
    await new Promise((r) => setTimeout(r, 20));
    if (!(await rawVault()).enc) break;
  }
  await chrome.storage.session.remove('vaultKey');
});

// Locking drops the unsaved forms too: they hold a pilgrim's ID number unencrypted.
export const lock = () => chrome.storage.session.remove(['vaultKey', 'draft', 'famDraft', 'pendingFill']);

export const resetAll = () => withVaultLock(async () => {
  await chrome.storage.local.remove(['vault', 'pilgrims']);
  // The unsaved form (draft) holds a whole pilgrim, ID number included; it must not outlive the reset.
  await chrome.storage.session.remove(['vaultKey', 'draft', 'famDraft', 'pendingFill']);
});

export async function exportBackup() {
  return {
    app: 'pilgrim-autofill',
    version: 2,
    vault: await rawVault(),
    settings: await getSettings(),
    releases: await getReleases(),
  };
}

export const importBackup = (b) => queued(async () => {
  if (!isObj(b) || b.app !== 'pilgrim-autofill' || !isObj(b.vault)) throw new Error('bad backup');
  const v = b.vault;
  let vault;
  if (v.enc === true) {
    if (!['salt', 'iv', 'ct'].every((k) => typeof v[k] === 'string' && v[k].length)) throw new Error('bad backup');
    // A cut or edited file would replace the real data and then never unlock: check it decodes to the right sizes.
    let sound = false;
    try { sound = fromB64(v.salt).length >= 16 && fromB64(v.iv).length === 12 && fromB64(v.ct).length > 16; } catch { /* not base64 */ }
    if (!sound) throw new Error('bad backup');
    vault = { enc: true, salt: v.salt, iv: v.iv, ct: v.ct };
  } else if (v.enc === false && isObj(v.data) && Array.isArray(v.data.people)) {
    vault = { enc: false, data: withIds(v.data) };
  } else {
    throw new Error('bad backup');
  }
  const rel = sanitizeReleases(b.releases);
  await withLock('govinda-settings', () => withVaultLock(async () => {
    await chrome.storage.local.set({
      vault,
      // The agreement belongs to this browser's user, not to whoever made the backup.
      settings: sanitizeSettings({ ...b.settings, groupDone: [], groupLast: '', groupAt: 0, planApplied: '', agreedAt: (await getSettings()).agreedAt }),
      // An empty list is a real choice; a list whose entries were all unusable is not.
      releases: rel && (rel.length || !b.releases.length) ? rel : DEFAULT_RELEASES,
    });
    await chrome.storage.local.remove('pilgrims');
    // Unsaved forms belong to the replaced data (resetAll clears them the same way).
    await chrome.storage.session.remove(['vaultKey', 'draft', 'famDraft', 'pendingFill']);
  }));
});

// ---------- filling (used by the popup button and the keyboard shortcut) ----------

// How many ticked pilgrims one fill may use. The page's own rows decide the rest (the booking site renders exactly the
// number of tickets booked), so a booking type left over from an earlier booking can't leave rows empty.
export const fillCap = (mode) => Math.max(MODES[mode].max, MODES.darshan.max);

// Group Seva: which ticked members are still to fill, and the member filled last (to recognise a retry on
// that member's own form). Kept by id for GROUP_TTL_MS after the last fill.
export function groupPlan(s, ticked, people) {
  const live = s.mode === 'group' && Date.now() - s.groupAt < GROUP_TTL_MS;
  const done = new Set(live ? s.groupDone : []);
  const pending = ticked.filter((p) => !done.has(p.id));
  const allDone = !pending.length;
  return {
    done,
    todo: allDone ? ticked : pending, // after the last member, a new form starts over from member 1
    allDone,
    doneCount: ticked.length - pending.length,
    // The member filled last, if still ticked (an unticked member is never filled again).
    last: live && s.groupLast ? ticked.find((p) => p.id === s.groupLast) || null : null,
  };
}

// What goes into the page: cleaned values, computed age, and attachments only where a form can take them.
const forPage = (p, withFiles) => {
  const out = {
    ...p,
    name: cleanName(p.name),
    age: personAge(p),
    idNumber: String(p.idNumber ?? '').replace(/\s/g, ''),
    languages: splitList(p.languages),
  };
  for (const k of ['ref1Name', 'ref2Name']) if (p[k]) out[k] = cleanName(p[k]);
  for (const k of PHONE_FIELDS) if (p[k]) out[k] = normalizeMobile(p[k]);
  if (!withFiles) { delete out.photo; delete out.document; }
  delete out.selected;
  return cleanSevaFields(out);
};

// How long one fill may run: fillPage's own budget, checked before every box and in every wait (its default matches
// this), and how much longer runFill waits before giving a page up as hung. onpage.js waits a little longer still.
export const FILL_BUDGET_MS = 15000;
const FILL_HUNG_MS = FILL_BUDGET_MS + 10000;

export async function runFill(tab, { data } = {}) {
  let settings = await getSettings();
  const { lang } = settings;
  if (!settings.agreedAt) return withSummary({ error: 'agreeFirst' }, lang);
  if (!settings.anySite && !isTtdUrl(tab.url || '')) return withSummary({ error: 'notTtd' }, lang);
  // On release day the planned family and booking type apply even if the popup was never opened (Alt+A), but
  // only a plan for the kind of page being filled.
  if (!data && (await applyReleasePlan(Date.now(), pageMode(tab.url || '', settings.mode)))) settings = await getSettings();
  // The page itself says what is being booked: its limits and contact rules win over a type left selected.
  const onPage = pageMode(tab.url || '', settings.mode);
  const switched = onPage && onPage !== settings.mode ? onPage : '';
  if (switched) settings = await saveSettings({ mode: switched, groupDone: [], groupLast: '', groupAt: 0 });
  data = data || (await loadData());
  const { max } = MODES[settings.mode];
  const ticked = fillList(data);
  const fam = activeFamily(data);
  if (!ticked.length) return withSummary({ error: 'tickOne' }, lang);

  const group = settings.mode === 'group';
  const withFiles = group || settings.mode === 'seva';
  let batch;
  let previous = null;
  let plan = null;
  let lockPool = [];
  if (group) {
    // the booking site's Group Seva page shows one sevak card at a time, so only the first member's attachments go in
    // (each is up to ~1.4 MB; the rest would be copied into the page and thrown away).
    plan = groupPlan(settings, ticked, data.people);
    batch = plan.todo.slice(0, max).map((p, i) => forPage(p, i === 0));
    previous = plan.last ? forPage(plan.last, true) : null;
    // Members already filled in this run, for a locked card of one of them (no files: they were attached then).
    lockPool = ticked.filter((p) => plan.done.has(p.id)).map((p) => forPage(p, false));
  } else {
    batch = ticked.slice(0, fillCap(settings.mode)).map((p, i) => forPage(p, withFiles && i < max));
  }

  const injected = chrome.scripting.executeScript({
    target: { tabId: tab.id },
    // The page's own world: the booking site takes text only from trusted events and list choices only through its React
    // component, neither reachable from the isolated world (filler.js explains). fillPage is self-contained.
    world: 'MAIN',
    func: fillPage,
    args: [{
      people: batch,
      contact: normalizeContact(fillContact(data)),
      previous,
      focusCaptcha: settings.focusCaptcha,
      // Darshan pages: the booking contact goes in General Details even when that box sits in a one-ticket row.
      contactFirst: CONTACT_MODES.includes(settings.mode),
      groupCard: group,
      lockPool,
      budgetMs: FILL_BUDGET_MS,
    }],
  });
  // Backstop for a page whose timers never fire, where fillPage's own budget cannot end the fill: it is given up and
  // said so, instead of the popup and the on-page button waiting for a reply that never comes.
  let hungTimer = 0;
  const hung = new Promise((resolve) => { hungTimer = setTimeout(() => resolve(null), FILL_HUNG_MS); });
  const frames = await Promise.race([injected.finally(() => clearTimeout(hungTimer)), hung]);
  if (!frames) { injected.catch(() => {}); return withSummary({ error: 'fillHung' }, lang); }
  const [{ result } = {}] = frames;
  if (!result) throw new Error('the page did not respond');
  // The outcome is also shown on the booking page itself (the popup may be closed, e.g. after Alt+A).
  const cardOnPage = (summary) => chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: showToast,
    args: [{ ...summary, title: t(lang, 'appName') }],
  }).catch(() => {});
  // Another fill is still running on this page (a second installed copy of the extension, or a press that reached the
  // page before this worker's own one-at-a-time check): its card will say what happened, and nothing is counted here.
  if (result.busy) {
    const out = withSummary({ busy: true, mode: settings.mode }, lang);
    cardOnPage(out.summary);
    return out;
  }

  const r = {
    ...result,
    mode: settings.mode,
    family: fam ? fam.name : '',
    switched,
    // Accommodation shows an 'NRIs only' notice for a passport, whose overlay covers Continue until Okay is pressed.
    nriNotice: settings.mode === 'accommodation' && batch.slice(0, result.filled).some((p) => p.idType === 'Passport'),
    total: ticked.length,
    // Ticked pilgrims the page had no row for (a one-member Group Seva card fills one at a time; describeResult
    // leaves that case out).
    leftOut: (group ? plan.todo : ticked).slice(result.filled).map((p) => cleanName(p.name)),
    requested: group ? batch.length : Math.min(batch.length, max),
    under12: TICKET_MODES.includes(settings.mode) || settings.mode === 'agp'
      ? batch.slice(0, result.filled).filter((p) => Number.isInteger(p.age) && p.age < 12).map((p) => p.name) : [],
    dupIds: group ? [] : duplicateIds(batch.slice(0, result.filled)).map((p) => p.name),
  };
  if (group) {
    // The card may have been the booking site-locked to another ticked member: progress goes to whoever was really filled.
    const filledPerson = (result.filledId && ticked.find((p) => p.id === result.filledId)) || (result.repeated ? plan.last : batch[0] && plan.todo[0]);
    // Progress moves only on a one-member form (a page with several rows is refilled the same way on every press),
    // and only when this member's name really went in (not a locked card of someone else).
    const wrote = result.repeated || result.nameWritten || !result.hasName;
    if (result.rowsFound === 1 && result.filled && filledPerson && wrote) {
      const done = plan.allDone && !result.repeated ? [filledPerson.id] : [...plan.done, filledPerson.id];
      if (!result.repeated && plan.doneCount > 0 && !plan.allDone && Date.now() - settings.groupAt > GROUP_PAUSE_MS) {
        r.resumed = { i: plan.doneCount + 1, name: cleanName(filledPerson.name), min: Math.round((Date.now() - settings.groupAt) / 60000) };
      }
      await saveSettings({ groupDone: [...new Set(done)], groupLast: filledPerson.id, groupAt: Date.now() });
      r.groupDoneCount = ticked.filter((p) => done.includes(p.id)).length;
    } else {
      r.groupDoneCount = plan.doneCount;
    }
  }
  const out = withSummary(r, lang);
  // The card on the page names nobody the page wasn't given: no family label, and unfilled pilgrims as a count only.
  cardOnPage(describeResult({ ...r, family: '', onPage: true }, lang));
  return out;
}

const withSummary = (r, lang) => ({ ...r, summary: describeResult(r, lang) });

export function describeResult(r, lang) {
  const T = (k, v) => t(lang, k, v);
  if (r.error) return { kind: 'err', lines: [T(r.error)] };
  if (r.busy) return { kind: 'warn', lines: [T('fillBusy')] };
  if (!r.rowsFound) return { kind: 'err', lines: [T('noFields')] };
  if (r.lockedOther) return { kind: 'warn', lines: [T('groupLockedOther')] };
  const where = (f) => (f.row ? T('fieldRow', { field: T(f.type), n: f.row }) : T(f.type));
  const listOf = (arr) => {
    const names = [...new Set(arr.map(where))];
    return names.slice(0, 8).join(', ') + (names.length > 8 ? ' …' : '');
  };
  const group = r.mode === 'group';
  // Group Seva's sevak form holds one member. A page with several pilgrim rows (the booking type left on
  // Group Seva from an earlier booking) is reported like any other multi-row fill.
  const oneForm = group && r.rowsFound === 1;
  // A value the filler held back as longer than the page's box takes (why: 'tooLong', with the value's length and
  // the box's limit) gets its own line, naming the limit, instead of a bare "fill by hand".
  const failed = (r.failed || []).filter((f) => f.why !== 'tooLong');
  const tooLong = (r.failed || []).filter((f) => f.why === 'tooLong');
  const undone = r.undone || []; // boxes the page took and then emptied, rewrote or replaced
  const noValue = r.noValue || [];
  const manual = r.manual || []; // calendar boxes the extension never sets (read-only date pickers)
  // Rows the page has beyond the ticked pilgrims stay unfilled, and the booking site's Continue rejects empty rows.
  const extra = oneForm ? 0 : Math.max(0, r.rowsFound - r.filled);
  // One that still holds someone from an earlier, larger fill is named instead (the filler empties it when it wrote it itself).
  const stale = extra ? r.staleRows || [] : [];
  const cleared = extra ? r.clearedRows || [] : [];
  const extraEmpty = Math.max(0, extra - stale.length - cleared.length);
  const lines = [];
  if (r.family) lines.push(T('famFilling', { name: r.family }));
  if (r.switched) lines.push(T('pageSwitched', { type: T('mode_' + r.switched) }) + (r.switched === 'seva' ? ' ' + T('pageSrivariHint') : ''));
  lines.push(!failed.length && !undone.length && !tooLong.length && !r.timedOut && r.complete === r.filled && !extra
    ? T(oneForm ? 'filledOkGroup' : 'filledOk', { n: r.filled })
    : T('filledSummary', { n: r.complete, m: r.filled + extra }));
  if (r.repeated) lines.push(T('groupRefill'));
  if (r.resumed) lines.push(T('groupResumed', r.resumed));
  if (oneForm) {
    lines.push(r.groupDoneCount >= r.total ? T('groupDone') : T('groupProgress', { done: r.groupDoneCount, n: r.total }));
  } else if (r.rowsFound < r.requested) {
    lines.push(T('fewRows', { rows: r.rowsFound }));
  } else if (extraEmpty) {
    lines.push(T('extraRows', { rows: extraEmpty }));
  }
  for (const s of stale) lines.push(s.name ? T('staleRow', { n: s.row, name: s.name }) : T('staleRowNoName', { n: s.row }));
  for (const c of cleared) lines.push(T('staleRowCleared', { n: c.row, name: c.name }));
  const leftOut = !oneForm && r.filled >= r.rowsFound && r.rowsFound >= r.requested ? r.leftOut || [] : [];
  if (leftOut.length) lines.push(r.onPage ? T('leftOutCount', { n: leftOut.length, rows: r.rowsFound }) : T('leftOut', { n: leftOut.length, rows: r.rowsFound, list: leftOut.join(', ') }));
  if (r.timedOut) lines.push(T('fillStopped', { s: Math.max(1, Math.round((r.ms || 0) / 1000)) }));
  if (r.rejected) lines.push(T('pageRejected'));
  if (failed.length) lines.push(T('failedFields', { list: listOf(failed) }));
  if (tooLong.length) lines.push(T('tooLongFields', { list: tooLong.slice(0, 8).map((f) => T('tooLongItem', { field: where(f), len: f.len, max: f.max })).join(', ') }));
  // Boxes that showed another value before the fill wrote the saved one: the user's own correction after an earlier
  // fill, or another person's row. Where a row's name changed, the whole row changed with it, so only the name is shown.
  const clip = (s) => (String(s).length > 24 ? String(s).slice(0, 23) + '…' : String(s));
  const swaps = r.replaced || [];
  const renamed = new Set(swaps.filter((e) => e.type === 'name').map((e) => e.row));
  const replaced = swaps.filter((e) => e.type === 'name' || !renamed.has(e.row)).map((e) => `${where(e)}: ${clip(e.was)} → ${clip(e.now)}`);
  if (replaced.length) lines.push(T('replacedFields', { list: replaced.slice(0, 6).join(', ') + (replaced.length > 6 ? ' …' : '') }));
  if (undone.length) lines.push(T('undoneFields', { list: listOf(undone) }));
  const pageErrors = r.pageErrors || [];
  if (pageErrors.length) lines.push(T('pageSays', { list: pageErrors.join(' · ') }));
  if (noValue.length) lines.push(T('noValueFields', { list: listOf(noValue) }));
  if (manual.length) lines.push(T('manualFields', { list: listOf(manual) }));
  if (r.passportPopup) lines.push(T('passportPopup'));
  if (r.focusPulled) lines.push(T('focusMoved', { n: r.focusPulled }));
  if (r.nriNotice) lines.push(T('accNriNotice'));
  if (r.mode === 'pld' && r.filled) lines.push(T('pldUpload'));
  if (r.under12 && r.under12.length) lines.push(T('under12Filled', { list: r.under12.join(', ') }));
  if (r.dupIds && r.dupIds.length) lines.push(T('duplicateId', { list: r.dupIds.join(', ') }));
  if (r.focused === 'captcha') lines.push(T('captchaFocused'));
  const warn = failed.length || tooLong.length || undone.length || noValue.length || manual.length || pageErrors.length || replaced.length || extra || r.resumed || r.timedOut || (!oneForm && r.rowsFound < r.requested)
    || (r.under12 && r.under12.length) || (r.dupIds && r.dupIds.length) || r.nriNotice || leftOut.length || r.focusPulled;
  return { kind: warn ? 'warn' : 'ok', lines };
}
