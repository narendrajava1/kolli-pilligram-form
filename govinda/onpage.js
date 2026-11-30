// "Fill" button on the booking site's pilgrim pages. Declared in the manifest, so it is on every booking page from the moment the
// extension is installed (Chrome grants the booking site's site at install; Firefox after the first-run card's prompt). Settings
// can switch it off, which the background passes on by message. It reads nothing from the page: pressing it asks
// the extension to fill this tab, exactly like the toolbar button or Alt+A.
(() => {
  // One live copy per page: a new injection (turned off and on again, or the extension updated) disposes of the
  // one before it; a copy from before an update can't be reached, so its button is removed from the page instead.
  if (typeof window.__govindaFillButton === 'function') window.__govindaFillButton();
  document.querySelectorAll('#govinda-autofill-fill').forEach((n) => n.remove());

  const LABEL = {
    en: 'Fill pilgrims', te: 'యాత్రికులను నింపు', hi: 'तीर्थयात्री भरें', ta: 'யாத்ரீகர்களை நிரப்பு', kn: 'ಯಾತ್ರಿಕರನ್ನು ತುಂಬಿ', ml: 'തീർത്ഥാടകരെ പൂരിപ്പിക്കുക',
  };
  const BUSY = { en: 'Filling…', te: 'నింపుతోంది…', hi: 'भर रहा है…', ta: 'நிரப்புகிறது…', kn: 'ತುಂಬುತ್ತಿದೆ…', ml: 'പൂരിപ്പിക്കുന്നു…' };
  const FILL_WAIT_MS = 30000; // longer than any fill: shared.js FILL_BUDGET_MS (15 s) plus runFill's backstop (10 s)
  const HIDE = { en: 'Hide', te: 'దాచు', hi: 'छिपाएँ', ta: 'மறை', kn: 'ಮರೆಮಾಡಿ', ml: 'മറയ്ക്കുക' };

  // the booking site's steps where pilgrims are typed in (its own routes); the older portal's first pilgrim box is fName0.
  const STEP = /\/(pilgrim-details|seva-dip-form|profile-page|supervisor-profile-page|trainer-profile-page|unified-profile)\/?$/;
  const isPilgrimStep = () => STEP.test(location.pathname) || !!document.querySelector('input[name="fName0"]');

  let lang = 'en';
  let hiddenOn = ''; // "Hide" hides the button until the next page
  let enabled = true; // Settings > on-page button (read once from storage, then followed by message)
  let host = null;
  let button = null;
  let timer = 0;
  let disposed = false;
  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  // Messages from the extension: take the button down (turned off), or relabel it (language changed in the popup).
  const onMessage = (m) => {
    if (m?.type === 'hideFill') { enabled = false; update(); }
    else if (m?.type === 'showFill') { enabled = true; update(); }
    else if (m?.type === 'lang' && typeof m.lang === 'string') { lang = m.lang; host?.relabel(); }
  };
  const teardown = () => {
    disposed = true;
    clearInterval(timer);
    host?.remove();
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* context gone */ }
    if (window.__govindaFillButton === teardown) window.__govindaFillButton = null;
  };
  window.__govindaFillButton = teardown;

  const text = (dict) => dict[lang] || dict.en;

  function build() {
    host = document.createElement('div');
    host.id = 'govinda-autofill-fill';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    // Big and hard to miss: on booking day people are hurrying, and this button replaces the toolbar icon.
    style.textContent = `
      .wrap { position: fixed; right: 22px; bottom: calc(22px + env(safe-area-inset-bottom, 0px)); z-index: 2147483000; display: flex; align-items: center; gap: 8px;
        font: 700 21px/1.2 system-ui, -apple-system, "Segoe UI", "Noto Sans Telugu", "Noto Sans Devanagari", "Noto Sans Tamil",
        "Noto Sans Kannada", "Noto Sans Malayalam", sans-serif; }
      .go { border: 0; border-radius: 999px; padding: 18px 30px; background: #b5460f; color: #fff; font: inherit; cursor: pointer;
        box-shadow: 0 0 0 3px rgba(255, 255, 255, .9), 0 12px 30px rgba(90, 30, 0, .45); display: flex; align-items: center; gap: 12px; }
      .go .i { font-size: 30px; line-height: 1; }
      .go:hover { background: #9a3a0c; }
      .go:disabled { opacity: .75; cursor: default; }
      .x { border: 0; border-radius: 999px; padding: 9px 13px; background: rgba(255, 255, 255, .95); color: #6b5b4b; font: 600 14px system-ui;
        cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, .15); }`;
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    button = document.createElement('button');
    button.type = 'button'; // never a submit button, even inside a form
    button.className = 'go';
    const icon = document.createElement('span');
    icon.className = 'i';
    icon.textContent = '🙏';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    button.append(icon, label);
    button.addEventListener('click', async () => {
      button.disabled = true;
      label.textContent = text(BUSY);
      // The reply means the fill is over (its result card is on the page). A fill is bounded (shared.js FILL_BUDGET_MS
      // and runFill's backstop), so a reply still missing after FILL_WAIT_MS, or refused because the worker died
      // mid-fill, just gives the button back; only an extension that is really gone takes it down.
      const reply = (async () => { try { await chrome.runtime.sendMessage({ type: 'fillHere' }); return true; } catch { return false; } })();
      const replied = await Promise.race([reply, new Promise((r) => setTimeout(() => r(null), FILL_WAIT_MS))]);
      if (replied === false && !alive()) {
        teardown(); // the extension was updated or reloaded: the new copy's button (if any) takes over
        return;
      }
      button.disabled = false;
      label.textContent = text(LABEL);
    });
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'x';
    hide.addEventListener('click', () => { hiddenOn = location.pathname; update(); });
    wrap.append(button, hide);
    root.append(style, wrap);
    host.relabel = () => { label.textContent = text(LABEL); hide.textContent = text(HIDE); button.title = text(LABEL); };
    host.relabel();
  }

  function update() {
    if (disposed) return;
    if (!alive()) { teardown(); return; }
    const show = enabled && isPilgrimStep() && hiddenOn !== location.pathname;
    if (show && !host) build();
    if (show && !host.isConnected) document.documentElement.append(host);
    if (!show && host && host.isConnected) host.remove();
    if (hiddenOn && hiddenOn !== location.pathname) hiddenOn = '';
  }

  // Only the settings record is read here (never the saved pilgrims): the button's language and whether it is on.
  chrome.storage.local.get('settings').then(({ settings }) => {
    if (settings && typeof settings.lang === 'string') lang = settings.lang;
    if (settings && settings.onPageButton === false) enabled = false;
    host?.relabel();
    update();
  }).catch(update);
  // Turned off in Settings, or the language changed: the extension tells open pages.
  chrome.runtime.onMessage.addListener(onMessage);
  // the booking site is a single-page app: steps change without a page load, so check the address now and then.
  timer = setInterval(update, 800);
})();
