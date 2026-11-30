import { acquire, release } from '../fill-lock.js';
import { runFill, LockedError, VaultError, getSettings, getReleases, nextOccurrence, isLocked, isEncrypted, loadData, readiness, SITE_URL, SITE_ORIGINS, isTtdUrl } from './shared.js';
import { showToast } from './filler.js';
import { t } from './i18n.js';
// Build 2.6.3. Chrome keeps a service worker's imported modules cached until this file itself changes, so bump
// this line whenever shared.js or filler.js change, or an unpacked reload keeps running the old copies.

const ICON = 'govinda/icons/icon128.png';
const BADGE = { ok: '#2f7d32', warn: '#b26a00', err: '#b3261e' };

// System notification, where the browser has them (every browser this runs in does, but a missing API must never throw).
function notify(id, title, message) {
  if (!chrome.notifications) return Promise.resolve();
  try { return Promise.resolve(chrome.notifications.create(id, { type: 'basic', iconUrl: ICON, title, message, priority: 2 })).catch(() => {}); }
  catch { return Promise.resolve(); }
}

// Opens the popup where the browser allows it (Chrome 127+, desktop Firefox); elsewhere the caller shows a card on the page.
const openPopup = async () => { await chrome.storage.session.set({mivaanOpenAdvanced: true}); return chrome.action.openPopup ? chrome.action.openPopup().then(() => true, () => false) : false; };

async function flashBadge(tabId, text, color) {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
    await chrome.action.setBadgeText({ tabId, text });
    setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 8000);
  } catch {
    // tab closed meanwhile
  }
}

// ---------- keyboard shortcut ----------

// A problem is shown on the page itself (the result card), since the computer's notifications may be switched
// off; a system notification is the fallback where the extension can't draw (chrome:// pages, the Web Store).
async function tell(tab, lang, summary) {
  const shown = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: showToast,
    args: [{ ...summary, title: t(lang, 'appName') }],
  }).then(() => true, () => false);
  if (!shown) notify('fill', t(lang, 'appName'), summary.lines.join(' '));
}

// One fill per tab at a time. A request that arrives while a fill is running on that tab (Alt+A pressed twice, the
// popup's Fill and then the on-page button, a double tap on a phone) gets the running fill's outcome instead of
// starting a second fill, which would interleave with the first on the page. Two installed copies of the extension
// have separate workers, so the page keeps a guard of its own as well (fillPage's marker; its reply is busy:true).
const inFlight = new Map(); // tab id -> the running fill's promise
function fillOnce(tab) {
  let p = inFlight.get(tab.id);
  if (p) return p;
  if (!acquire(tab.id)) return Promise.reject(new Error('Another Mivaan fill is running on this tab. Wait for it to finish.'));
  p = runFill(tab).finally(() => { release(tab.id); if (inFlight.get(tab.id) === p) inFlight.delete(tab.id); });
  inFlight.set(tab.id, p);
  return p;
}

// Alt+A and the on-page Fill button: fill this tab straight away (the popup may never be opened).
async function fillTab(tab) {
  const { lang, agreedAt } = await getSettings();
  if (!agreedAt) {
    // First use: the data-use notice has to be agreed in the popup before anything is filled.
    if (!(await openPopup())) await tell(tab, lang, { kind: 'warn', lines: [t(lang, 'agreeFirst')] });
    return null;
  }
  try {
    const r = await fillOnce(tab);
    const { kind } = r.summary;
    await flashBadge(tab.id, kind === 'err' ? '!' : String(r.filled || '!'), BADGE[kind]);
    if (r.error) await tell(tab, lang, r.summary); // a successful fill already shows its card
    return r.summary;
  } catch (e) {
    if (e instanceof LockedError) {
      // Remember the request: after unlocking, the popup finishes the fill on this tab.
      await chrome.storage.session.set({ pendingFill: { tabId: tab.id, url: tab.url || '', at: Date.now() } });
      if (!(await openPopup())) await tell(tab, lang, { kind: 'warn', lines: [t(lang, 'notifLocked')] });
      return null;
    }
    await flashBadge(tab.id, '!', BADGE.err);
    const summary = { kind: 'err', lines: [e instanceof VaultError ? t(lang, 'vaultDamaged') : t(lang, 'cantFill', { msg: e.message })] };
    await tell(tab, lang, summary);
    return summary;
  }
}

// Keyboard shortcut (no commands API on phones: Firefox for Android has none).
chrome.commands?.onCommand.addListener((command, tab) => {
  if (command === 'fill-page' && tab?.id) { ensureOnPage(tab); fillTab(tab); }
});

// A the booking site tab filled from the popup or Alt+A gets the on-page button too, if it is turned on and the tab lacks it (a tab
// opened before the permission was given, or before an update); onpage.js keeps one button per page.
async function ensureOnPage(tab) {
  if (!tab?.id || !isTtdUrl(tab.url || '')) return;
  if (!(await chrome.permissions.contains({ origins: SITE_ORIGINS }).catch(() => false))) return;
  chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['govinda/onpage.js'] }).catch(() => {});
}

// ---------- on-page Fill button ----------
// onpage.js is a manifest content script since 2.6.0: it runs on every booking page load once the site is granted
// (Chrome: at install; Firefox: after the first-run card's prompt). What is left to do here is to put the button on
// booking pages that are already open when the extension is installed, updated, reloaded or granted the site, and to
// remove the dynamic registration that versions up to 2.5.x kept across sessions.
const ONPAGE = 'govinda-onpage';
async function syncOnPage(reason) {
  await chrome.scripting.unregisterContentScripts({ ids: [ONPAGE] }).catch(() => {}); // pre-2.6.0 registration
  const allowed = await chrome.permissions.contains({ origins: SITE_ORIGINS });
  if (allowed) {
    if (reason === 'added' || reason === 'update' || reason === 'install') {
      for (const tab of await chrome.tabs.query({ url: SITE_ORIGINS })) {
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['govinda/onpage.js'] }).catch(() => {});
      }
    }
  } else if (reason === 'removed') {
    // Site access withdrawn (Firefox): take the button off pages already open. Without the permission their
    // addresses can't be read, so every tab is told; only a booking page with the button listens.
    for (const tab of await chrome.tabs.query({})) chrome.tabs.sendMessage(tab.id, { type: 'hideFill' }).catch(() => {});
  }
}
// One at a time: install/update and startup can fire together, and two registrations of one id would fail.
let syncing = Promise.resolve();
const syncOnPageButton = (reason) => (syncing = syncing.then(() => syncOnPage(reason)).catch(() => {}));
chrome.permissions.onAdded.addListener(() => syncOnPageButton('added'));
chrome.permissions.onRemoved.addListener(() => syncOnPageButton('removed'));
chrome.runtime.onInstalled.addListener((d) => syncOnPageButton(d.reason === 'update' ? 'update' : 'install'));
chrome.runtime.onStartup.addListener(() => syncOnPageButton('startup'));
// Every start of the worker makes sure the button's script is registered while the permission is held: a registration
// lost around a reload would otherwise stay lost until the browser restarts (no onInstalled, no onStartup). A fresh
// copy of the extension (update or reload, which doesn't always send onInstalled) also puts the button back on open
// booking pages once; session storage starts empty for each copy, so a worker that merely woke up only checks.
chrome.storage.session.get('onpageBoot').then(({ onpageBoot }) => {
  chrome.storage.session.set({ onpageBoot: 1 });
  syncOnPageButton(onpageBoot ? 'boot' : 'update');
}).catch(() => syncOnPageButton('boot'));

// ---------- popup Fill button ----------
// The popup is destroyed the moment it loses focus (the user clicks the page), which would drop Group Seva
// progress and the on-page result card. So the fill runs here, and the popup only shows the reply.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // The on-page button: fill the tab it sits in (only a the booking site tab; it asks for nothing else).
  if (sender.id === chrome.runtime.id && msg?.type === 'fillHere' && sender.tab?.id && isTtdUrl(sender.tab.url || '')) {
    fillTab(sender.tab).then((summary) => sendResponse({ summary }), () => sendResponse({}));
    return true;
  }
  if (sender.id !== chrome.runtime.id || msg?.type !== 'fill' || !Number.isInteger(msg.tab?.id)) return false;
  ensureOnPage(msg.tab);
  fillOnce(msg.tab).then(
    (r) => {
      sendResponse({ summary: r.summary });
      flashBadge(msg.tab.id, r.summary.kind === 'err' ? '!' : String(r.filled || '!'), BADGE[r.summary.kind]);
    },
    (e) => {
      if (e instanceof LockedError) return sendResponse({ locked: true });
      if (e instanceof VaultError) return getSettings().then(({ lang }) => sendResponse({ summary: { kind: 'err', lines: [t(lang, 'vaultDamaged')] } }));
      sendResponse({ error: e.message });
    },
  );
  return true; // the reply comes later
});

// ---------- release reminders ----------

async function scheduleReminders() {
  const alarms = await chrome.alarms.getAll();
  await Promise.all(alarms.filter((a) => a.name.startsWith('rel|')).map((a) => chrome.alarms.clear(a.name)));
  const [settings, releases] = await Promise.all([getSettings(), getReleases()]);
  const now = Date.now();
  const wanted = [];
  for (const r of releases) {
    if (!r.enabled) continue;
    const at = nextOccurrence(r.day, r.time, now);
    if (!at) continue;
    for (const off of settings.reminders) {
      const when = at - off * 60000;
      if (when > now + 5000) wanted.push({ name: `rel|${r.id}|${off}`, when });
    }
  }
  // Chrome allows 500 alarms per extension: the soonest reminders win (the 12-hourly refresh picks up the rest).
  wanted.sort((a, b) => a.when - b.when);
  for (const a of wanted.slice(0, 480)) await Promise.resolve(chrome.alarms.create(a.name, { when: a.when })).catch(() => {});
  // Roll reminders over to next month even if Chrome stays open for weeks.
  if (!(await chrome.alarms.get('rel-refresh'))) chrome.alarms.create('rel-refresh', { periodInMinutes: 720 });
}

chrome.runtime.onInstalled.addListener(scheduleReminders);
chrome.runtime.onStartup.addListener(scheduleReminders);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const s = changes.settings;
  const remindersChanged = s && JSON.stringify(s.oldValue?.reminders) !== JSON.stringify(s.newValue?.reminders);
  if (changes.releases || remindersChanged) scheduleReminders();
  // The on-page button follows the popup's language. It is told by message: the page script keeps no storage
  // listener, so vault writes are never delivered into the site's process.
  if (s && s.newValue?.lang && s.newValue.lang !== s.oldValue?.lang) {
    chrome.permissions.contains({ origins: SITE_ORIGINS }).then(async (allowed) => {
      if (!allowed) return;
      for (const tab of await chrome.tabs.query({ url: SITE_ORIGINS })) chrome.tabs.sendMessage(tab.id, { type: 'lang', lang: s.newValue.lang }).catch(() => {});
    }).catch(() => {});
  }
  // Settings > on-page button: open booking pages show or hide it at once.
  if (s && typeof s.newValue?.onPageButton === 'boolean' && s.newValue.onPageButton !== s.oldValue?.onPageButton) {
    const type = s.newValue.onPageButton ? 'showFill' : 'hideFill';
    chrome.tabs.query({ url: SITE_ORIGINS }).then((tabs) => {
      for (const tab of tabs) chrome.tabs.sendMessage(tab.id, { type }).catch(() => {});
    }).catch(() => {});
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'rel-refresh') return scheduleReminders();
  if (!alarm.name.startsWith('rel|')) return;
  const [, id, off] = alarm.name.split('|');
  if (off === '0') scheduleReminders();
  // A reminder that fires late (computer was asleep) would say the wrong thing, so drop it.
  if (Date.now() - alarm.scheduledTime > 10 * 60000) return;
  const [{ lang, mode }, releases] = await Promise.all([getSettings(), getReleases()]);
  const r = releases.find((x) => x.id === id);
  if (!r || !r.enabled) return;
  const name = r.name || t(lang, r.key || 'newRelease');
  // A day ahead: check the data. Close to the time: log in (and unlock, which takes a few seconds).
  const body = off === '1440'
    ? t(lang, (await isEncrypted()) ? 'notifBodyEarly' : 'notifBodyEarlyNoPw')
    : t(lang, 'notifBody') + ((await isLocked()) ? ' ' + t(lang, 'notifUnlockToo') : '');
  // The day before, a planned release is checked so problems get fixed that evening. The notification says only
  // how many things need fixing, never a name or an ID: the computer keeps notifications in its own history, outside
  // the extension's (maybe password-protected) storage. The details are in the popup.
  let extra = '';
  if (r.family && off === '1440') {
    try {
      const rd = readiness(await loadData(), r, mode, lang);
      if (rd) extra = rd.problems.length ? t(lang, 'notifReadyFix', { n: rd.problems.length }) : t(lang, 'notifReadyOk', { n: rd.count });
    } catch { /* locked: the plain reminder goes out */ }
  }
  notify(`rel|${id}|${off}`, t(lang, 'notifTitle', { name, when: t(lang, 'when' + off) }), extra ? extra + ' ' + body : body);
});

chrome.notifications?.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  if (id.startsWith('rel|')) chrome.tabs.create({ url: SITE_URL });
});
