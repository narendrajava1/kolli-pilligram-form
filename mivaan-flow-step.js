/* Kolli: quick Continue + Review Details Submit (straight to payment page), with guarded navigation.
 * Self-contained: Chrome injects the exported function into the page's MAIN world.
 */
export async function clickKolliStep({flowId, waitMs = 1200, afterSubmit = false}) {
  const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const text = el => norm(el.innerText || el.textContent || el.value || el.getAttribute?.('aria-label') || el.title || '');
  const shown = el => {
    if (!el || el.closest?.('[inert]')) return false;
    const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
    return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  };
  const visible = el => shown(el) && !el.disabled && el.getAttribute?.('aria-disabled') !== 'true';
  const result = (action, reason, signature = '') => ({action, reason, signature});
  const host = location.hostname.toLowerCase();
  if (location.protocol !== 'https:' || !['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h => host === h || host.endsWith('.' + h))) {
    return result('stop','Outside the supported booking website.');
  }
  if (window !== window.top) return result('stop','Embedded payment/booking frame requires manual action.');

  const controls = () => [...document.querySelectorAll('button,input[type="button"],input[type="submit"],a[href],[role="button"]')].filter(visible);
  // These labels correspond to Kolli's working Continue/review/payment-navigation cases.
  const next = /^(?:continue|continue booking|continue to booking|continue to review|continue to review details|continue to details|continue and proceed|confirm|confirm details|confirm and continue|save|save & continue|save and continue|proceed|proceed further|proceed to next|proceed to next step|proceed to review|proceed and continue|next|next step|go to next|review|review details|continue to next step|continue to checkout|checkout|continue with booking|go to review|proceed to checkout|continue to payment|continue to payment page|go to payment|proceed to payment|proceed payment|payment options|proceed for payment)$/i;
  // the booking site has no Pay Now button: the Review Details page ends with Submit, which opens the payment page.
  const submit = /^(?:submit|submit details|submit booking|submit booking details|submit and continue|submit & continue|submit and proceed|submit & proceed|book now(?:\s*(?:\([^)]*\)|₹\s*[\d,.]+))?|pay now(?:\s*(?:\([^)]*\)|₹\s*[\d,.]+))?|pay now (?:and|&) (?:continue|proceed)|pay (?:and|&) (?:continue|proceed)|pay amount|pay online|proceed to pay(?: now)?|make payment)$/i;
  // Review Details button (CSS-module hash varies between builds, so match the stable prefix).
  const reviewSelector = 'button[class*="PaynowButton"], button[class*="PayNowButton"], button[class*="ReviewDetails_desktopPaynowButton__"], button[class*="ReviewDetails_"][class*="ubmit"]';
  const forbidden = /cancel|delete|logout|go back|complete payment|confirm payment|place order|submit payment|debit|bank|authenticate|transfer|verify otp|confirm booking|donate|make donation|submit application|final submit/i;
  const challenges = /captcha|otp|one.?time.?password|verification.?code|security.?code|2fa|mfa/i;
  // Kolli0 compatibility: the older field matcher intentionally did NOT use
  // :invalid on the booking site React name inputs. Some pages publish a slash-wrapped
  // JavaScript regex as an HTML pattern (e.g. pattern="/^[a-zA-Z ]*$/").
  // That pattern rejects ordinary names according to checkValidity(), even
  // though the React field accepts the name. Only recognize this *specific*
  // broken pattern, and only when the name really consists of letters/spaces.
  const knownReactPatternBug = el => {
    const raw = String(el.getAttribute?.('pattern') || el.pattern || '').trim();
    return (raw === '/^[a-zA-Z ]*$/' || raw === '/^[a-zA-Z ]+$/') && /^[A-Za-z ]+$/.test(String(el.value || '').trim());
  };
  const fields = () => [...document.querySelectorAll('input,textarea,select,[contenteditable="true"]')]
    .filter(visible).filter(el => el.type !== 'hidden' && el.type !== 'button' && el.type !== 'submit');
  // Never click through a payment gateway. Auto Continue ends as soon as the gateway appears.
  const paymentPath = /payment|payu|billdesk|razorpay|ccavenue|sbiepay|gateway/i.test(location.pathname || '');
  const paymentField = [...document.querySelectorAll('input')].some(el => visible(el) &&
    /card.?number|cvv|cvc|expiry|valid.?thru|netbanking|upi/i.test([el.name,el.id,el.placeholder,el.getAttribute?.('aria-label')].join(' ')));
  const pageText = (document.body?.innerText || '').slice(0,5000);
  const paymentFrame = [...document.querySelectorAll('iframe')].some(f => /payu|billdesk|razorpay|ccavenue|sbiepay|payment|gateway/i.test(f.src || ''));
  const hasBookingAction = [...document.querySelectorAll('button')].some(el => visible(el) && /^(?:pay now|book now|submit|continue|continue to payment(?: page)?|proceed to payment|proceed for payment|make payment|pay online|pay amount|proceed to pay(?: now)?)$/i.test(text(el)));
  const paymentText = !hasBookingAction && /net banking|credit card|debit card|payment gateway|pay securely|select bank|upi/i.test(pageText) &&
    !/pilgrim details|review details|accommodation details|darshan slots|slot booking/i.test(pageText);
  if (paymentPath || paymentField || paymentFrame || paymentText) return result('stop','Payment page reached. Complete payment manually.');
  const fieldName = el => {
    const parts = [];
    try { for(const lab of [...(el.labels || [])]) parts.push(lab.textContent); } catch {}
    for(const key of ['aria-label','placeholder','data-label','name','id']) {
      const v = key === 'name' || key === 'id' ? el[key] : el.getAttribute?.(key);
      if(v) parts.push(v);
    }
    const friendly = parts.map(t=>String(t||'').replace(/[\s*]+/g,' ').trim()).find(Boolean);
    return (friendly || 'Required field').slice(0,65);
  };
  // the booking site marks mandatory fields only with a red "*" in the label, NOT with a required attribute.
  // Treat a visible field with a "*" label as required so Submit is never pressed on an empty form.
  const starRequired = el => {
    try {
      if (/\*\s*$/.test(el.getAttribute?.('placeholder') || '')) return true;
      for (const lab of [...(el.labels || [])]) if (/\*/.test(lab.textContent || '')) return true;
      let node = el.parentElement;
      for (let i = 0; i < 3 && node; i++, node = node.parentElement) {
        if (node.querySelectorAll('input:not([type="hidden"]),select,textarea').length !== 1) break;
        const lab = [...node.querySelectorAll('label,span,sup,p,div')].find(x => x !== el && !x.contains(el) && x.children.length <= 2 && (x.textContent || '').length < 40 && /\*/.test(x.textContent || ''));
        if (lab) return true;
      }
    } catch {}
    return false;
  };
  const audit = () => {
    const f = fields();
    // Human verification and legal consent must not be bypassed by scripting.
    if (f.some(el => challenges.test([el.name,el.id,el.placeholder,el.getAttribute?.('aria-label')].join(' '))))
      return 'A CAPTCHA, OTP or verification field is present; complete and submit that step manually.';
    const errors = [];
    const seenRadio = new Set();
    for (const el of f) {
      if (el.disabled || el.closest?.('[inert]')) continue;
      const kind = String(el.type || '').toLowerCase();
      const required = !!(el.required || el.getAttribute?.('aria-required') === 'true' || starRequired(el));
      if (kind === 'checkbox') {
        if (required && !el.checked) errors.push('Required terms or consent must be accepted manually.');
        continue;
      }
      if (kind === 'radio') {
        const key = String(el.name || el.id || 'radio');
        if (seenRadio.has(key)) continue;
        seenRadio.add(key);
        const group = f.filter(r => r.type === 'radio' && (r.name || r.id || 'radio') === key);
        if (group.some(r => r.required || r.getAttribute?.('aria-required') === 'true') && !group.some(r => r.checked))
          errors.push(`${fieldName(el)}: select an option.`);
        continue;
      }
      const value = String(el.value ?? el.textContent ?? '').trim();
      if (required && (!value || (el.tagName === 'SELECT' && /^(?:--|select|choose)/i.test(value)))) {
        errors.push(`${fieldName(el)}: this required field is empty.`);
        continue;
      }
      // Angular can reject a value without changing browser-native validity.
      if (value && (el.getAttribute?.('aria-invalid') === 'true' || el.classList?.contains('ng-invalid'))) {
        errors.push(`${fieldName(el)}: the booking page rejected this value.`);
        continue;
      }
      if (el.willValidate === false) continue;
      const v = el.validity;
      if (v) {
        if (v.valid) continue;
        // Skip only the known malformed React name regex. Do NOT bypass any
        // other validity problems such as missing values or malformed IDs.
        const flags = ['valueMissing','typeMismatch','badInput','tooLong','tooShort',
          'rangeUnderflow','rangeOverflow','stepMismatch','customError'];
        if (v.patternMismatch && knownReactPatternBug(el) && !flags.some(k=>v[k])) continue;
        const why = v.valueMissing ? 'required field is empty' :
          v.typeMismatch ? 'invalid email or input format' :
          v.patternMismatch ? 'does not match the required format' :
          v.rangeUnderflow || v.rangeOverflow ? 'outside the permitted range' :
          v.tooShort || v.tooLong ? 'incorrect value length' :
          v.customError ? (el.validationMessage || 'the page rejected this value') :
          (el.validationMessage || 'invalid value');
        errors.push(`${fieldName(el)}: ${why}.`);
        continue;
      }
      // Older widgets with checkValidity but without the ValidityState API.
      if (el.willValidate && typeof el.checkValidity === 'function' && !el.checkValidity() && !knownReactPatternBug(el))
        errors.push(`${fieldName(el)}: invalid value.`);
    }
    // Required consent may be outside the normal list because a site renders
    // it in a separate footer, but never check consent on the user's behalf.
    for (const el of document.querySelectorAll('input[type="checkbox"]')) {
      if (!visible(el)) continue;
      if ((el.required || el.getAttribute?.('aria-required') === 'true') && !el.checked && !errors.includes('Required terms or consent must be accepted manually.'))
        errors.push('Required terms or consent must be accepted manually.');
    }
    if (!errors.length) return '';
    return errors.slice(0,3).join(' ') + (errors.length > 3 ? ` (+${errors.length-3} more fields)` : '');
  };

  // Darshan DATE / SLOT TIMING selection is always manual: Kolli never clicks on that page.
  // It waits silently and carries on automatically from the next page once you press Continue yourself.
  const slotPageText = /select\s+(?:a\s+|the\s+|your\s+|preferred\s+)?(?:darshan\s+)?(?:date|slot|time)|slot\s*timings?|time\s*slots?|available\s+slots?|choose\s+(?:a\s+|the\s+)?(?:date|slot|time)|date\s*(?:&|and)\s*(?:slot|time)/i;
  const slotPath = /slot|calendar|select-?date|darshan-?date/i;
  const timeText = /\b\d{1,2}\s*[:.]\s*\d{2}\s*(?:am|pm)?\b/i;
  const pilgrimField = /pilgrim|name|aadhaar|passport|\bage\b|mobile|email|gothram/i;
  const manualSlotPage = () => {
    const f = fields();
    // A page with pilgrim detail inputs is a form page, not the slot picker.
    if (f.some(el => ['text','tel','email','number',''].includes(String(el.type||'').toLowerCase()) &&
        pilgrimField.test([el.name,el.id,el.placeholder,el.getAttribute?.('aria-label')].join(' ')))) return false;
    const body = document.body?.innerText || '';
    // Details / review pages may show a "Darshan Slot" summary and a Continue or Pay Now button: never treat them as the slot picker.
    if (/pilgrim details|review details|booking summary|darshan date|darshan slot|no\.?\s*of\s*tickets|general details/i.test(body)) return false;
    const heading = slotPageText.test(body);
    const pathHit = slotPath.test(location.pathname);
    if (!heading && !pathHit) return false;
    const picks = [...document.querySelectorAll('button,label,[role="button"],[role="radio"],input[type="radio"],li,td,a')]
      .filter(visible).filter(el => {
        const c = String(el.className?.toString?.() || el.className || '');
        return timeText.test(text(el)) || /slot|calendar|date/i.test(c);
      });
    return picks.length > 0;
  };

  // the booking site sometimes shows a "Retry" popup (e.g. when Submit / Pay Now fails). Click it, but only twice per flow.
  const MAX_RETRIES = 2;
  const retryLabel = /^(?:retry|try again|retry now|retry payment|retry booking|retry submit)$/i;
  const retryKey = 'mivaan-retry:' + flowId;
  const dialogSel = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],.modal,[class*="modal" i],[class*="dialog" i],[class*="popup" i],[class*="alert" i],[class*="swal" i],[class*="toast" i]';
  const findRetry = () => controls().find(el => retryLabel.test(text(el)) && !!el.closest?.(dialogSel));
  const tryRetry = () => {
    const btn = findRetry();
    if (!btn) return null;
    let dlgText = '';
    try { dlgText = norm(btn.closest?.(dialogSel)?.textContent || ''); } catch {}
    const validation = /validation|invalid|mandatory|required/.test(dlgText);
    let used = 0;
    try { used = Number(sessionStorage.getItem(retryKey) || 0); } catch {}
    if (used >= MAX_RETRIES) return result('stop', `The the booking site Retry popup appeared again after ${MAX_RETRIES} automatic retries. Please retry manually.`);
    const stamp = window.__mivaanLastRetry;
    if (stamp && stamp.flowId === flowId && Date.now() - stamp.when < 1600) return result('hold','Waiting after Retry click; duplicate click prevented.');
    window.__mivaanLastRetry = {flowId, when: Date.now()};
    try { sessionStorage.setItem(retryKey, String(used + 1)); } catch {}
    // A retried page may need Submit / Pay Now pressed again.
    try { const lk = sessionStorage.getItem('mivaan-lastkey:' + flowId); if (lk) sessionStorage.removeItem(lk); } catch {}
    try { btn.click(); } catch (err) { return result('hold', `Unable to click Retry: ${String(err?.message||err)}`); }
    return result('retry', `Clicked Retry on the site popup (${used + 1} of ${MAX_RETRIES}).`, validation ? 'validation' : 'retry');
  };

  // A React booking site often moves from the details form to the Review page WITHOUT changing the URL.
  // A page "signature" (path + headings + number of visible inputs) tells the two apart, so a Submit on the
  // form page never blocks the Submit on the following Review page.
  const pageSig = () => {
    let heads = '';
    try { heads = [...document.querySelectorAll('h1,h2,h3,[role="heading"]')].slice(0,3).map(el => text(el).slice(0,40)).join('|'); } catch {}
    let n = 0; try { n = fields().length; } catch {}
    return String(location.pathname || '') + '#' + heads + '#' + n;
  };
  const sigKey = 'mivaan-subsig:' + flowId;
  if (afterSubmit) {
    try { const prev = sessionStorage.getItem(sigKey); if (prev && prev !== pageSig()) afterSubmit = false; } catch {}
  }
  // For a form still mounting after a fast fill, poll the actual buttons rather than sleeping a fixed delay.
  const end = performance.now() + Math.max(0, Math.min(2000, Number(waitMs) || 0));
  let action, isSubmit = false;
  while (true) {
    const rr = tryRetry();
    if (rr) return rr;
    if (!afterSubmit && manualSlotPage()) return result('manual','Waiting: choose the Darshan date and slot manually, then press Continue yourself.');
    const hold = audit();
    if (hold) return result('hold',hold);
    const buttons = controls();
    // Review Details: skip reading it and press Submit, which goes straight to payment.
    // Submit wins over any other Continue-style control on the page.
    const reviewBtn = [...document.querySelectorAll(reviewSelector)].find(el => visible(el) && submit.test(text(el)) && !forbidden.test(text(el)));
    action = reviewBtn || buttons.find(el => submit.test(text(el)) && !forbidden.test(text(el)));
    isSubmit = !!action;
    if (!action && !afterSubmit) action = buttons.find(el => next.test(text(el)) && !forbidden.test(text(el)));
    if (action || performance.now() >= end) break;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  if (!action) return result('hold', afterSubmit ? 'Waiting for the payment page or a Retry popup.' : 'Waiting for Continue, Submit or Pay Now.');
  const label = text(action);
  // One real click. Dispatching synthetic click AND calling .click() can submit twice.
  const marker = '__mivaanFlowLastAction';
  const last = window[marker];
  if (last && last.label === label && last.flowId === flowId && last.sig === pageSig() && Date.now() - last.when < 1600)
    return result('hold','Waiting for page transition; duplicate click prevented.');
  // Submit is clicked at most once per flow per page, so a rejected submit is never hammered.
  const submitKey = 'mivaan-submit:' + flowId + ':' + location.pathname + ':' + pageSig();
  const countKey = 'mivaan-submitcount:' + flowId;
  if (isSubmit) {
    try { if (sessionStorage.getItem(submitKey)) return result('hold','Submit / Pay Now was already clicked on this page; waiting for the payment page.'); } catch {}
  }
  if (!afterSubmit && manualSlotPage()) return result('manual','Waiting: choose the Darshan date and slot manually, then press Continue yourself.');
  // Validate again immediately before the click; reactive controls may change while polling.
  if (!visible(action)) return result('hold','The booking control is no longer available.');
  const hold = audit();
  if (hold) return result('hold',hold);
  window[marker] = {flowId,label,isSubmit,url:location.href,sig:pageSig(),when:Date.now()};
  if (isSubmit) {
    let n = 0; try { n = Number(sessionStorage.getItem(countKey) || 0); } catch {}
    if (n >= 4) return result('hold','Submit was already clicked several times; waiting for the payment page.');
    try { sessionStorage.setItem(submitKey, '1'); sessionStorage.setItem(countKey, String(n + 1)); sessionStorage.setItem(sigKey, pageSig()); sessionStorage.setItem('mivaan-lastkey:' + flowId, submitKey); } catch {}
  }
  try { action.scrollIntoView?.({block:'center',inline:'center'}); } catch {}
  try { action.click(); } catch(err) { if (isSubmit) { try { sessionStorage.removeItem(submitKey); } catch {} } return result('hold',`Unable to click ${label}: ${String(err?.message||err)}`); }
  return result(isSubmit ? 'submit' : 'continue', isSubmit ? `Clicked ${label}; continuing to the payment page.` : `Clicked ${label}.`, label);
}

/* Kolli Auto Book: date, slot, category and room selection for Special Entry, Senior Citizen and Accommodation.
 * Self-contained: Chrome injects this function into the page's MAIN world.
 * Returns one small action at a time so the service worker can make trusted clicks for the site's custom dropdowns.
 */
export async function autoBookStep({flowId, prefs = {}, profile = {}, waitMs = 500}) {
  const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const clean = value => norm(value).replace(/\*/g, '').trim();
  const text = el => norm(el?.innerText || el?.textContent || el?.value || el?.getAttribute?.('aria-label') || el?.title || '');
  const shown = el => {
    if (!el || el.closest?.('[inert]')) return false;
    const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
    return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  };
  const visible = el => shown(el) && !el.disabled && el.getAttribute?.('aria-disabled') !== 'true';
  const result = (action, reason = '', extra = {}) => ({action, reason, ...extra});
  const host = location.hostname.toLowerCase();
  if (location.protocol !== 'https:' || !['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h => host === h || host.endsWith('.' + h))) {
    return result('stop','Outside the supported booking website.');
  }
  if (window !== window.top) return result('stop','Embedded payment/booking frame requires manual action.');

  const bodyText = (document.body?.innerText || '').slice(0, 6000);
  const paymentPath = /payment|payu|billdesk|razorpay|ccavenue|sbiepay|gateway/i.test(location.pathname || '');
  const paymentField = [...document.querySelectorAll('input')].some(el => visible(el) &&
    /card.?number|cvv|cvc|expiry|valid.?thru|netbanking|upi/i.test([el.name,el.id,el.placeholder,el.getAttribute?.('aria-label')].join(' ')));
  const paymentFrame = [...document.querySelectorAll('iframe')].some(f => /payu|billdesk|razorpay|ccavenue|sbiepay|payment|gateway/i.test(f.src || ''));
  const hasBookingAction = [...document.querySelectorAll('button')].some(el => visible(el) && /^(?:pay now|book now|submit|continue|continue to payment(?: page)?|proceed to payment|proceed for payment|make payment|pay online|pay amount|proceed to pay(?: now)?)$/i.test(text(el)));
  const paymentText = !hasBookingAction && /net banking|credit card|debit card|payment gateway|pay securely|select bank|upi/i.test(bodyText) &&
    !/pilgrim details|review details|accommodation details|darshan slots|slot booking/i.test(bodyText);
  if (paymentPath || paymentField || paymentFrame || paymentText) return result('stop','Payment page reached. Complete payment manually.');

  const challenge = [...document.querySelectorAll('input')].some(el => visible(el) &&
    /captcha|otp|one.?time.?password|verification.?code|security.?code|2fa|mfa/i.test([el.name,el.id,el.placeholder,el.getAttribute?.('aria-label')].join(' ')));
  if (challenge) return result('manual','Complete the CAPTCHA / OTP step manually; Auto Book will continue afterwards.');

  // Close a non-error information popup (accommodation room note / location note) and continue.
  for (const dlg of [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],[aria-modal="true"]')].filter(visible)) {
    const dlgText = norm(dlg.innerText || '');
    if (/alert|error|invalid|session|expired|timeout|failed|failure|cancel|payment|otp|captcha/i.test(dlgText)) continue;
    const buttons = [...dlg.querySelectorAll('button')].filter(el => visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    if (buttons.length === 1 && /^(?:ok|okay)$/i.test(text(buttons[0]))) {
      try { buttons[0].click(); return result('clicked','Closed the booking site information popup.'); } catch {}
    }
  }

  const path = location.pathname || '';
  const slotPage = /slot-booking(?:-acc)?\/?$/i.test(path);

  // Srivari Seva instructions page: open the Individual / Group card, then accept instructions and Continue.
  if (/^\/srivari-seva\/instructions\/?$/i.test(path)) {
    const buttons = [...document.querySelectorAll('button')].filter(visible);
    const cont = buttons.find(el => clean(el.innerText || el.textContent) === 'continue');
    if (cont) {
      if (!prefs.acceptTerms) return result('manual','Tick the Auto Book terms checkbox in the popup so Auto Book can accept the Srivari Seva instructions and press Continue, or press it manually.');
      try { cont.scrollIntoView?.({block:'center', inline:'center'}); cont.click(); } catch { return result('hold','Could not press Continue on the Srivari Seva instructions; retrying.'); }
      return result('continue','Accepted the Srivari Seva instructions and clicked Continue.');
    }
    const wantMode = profile.mode === 'group' ? 'group' : 'individual';
    const cards = buttons.filter(el => {
      const t = clean(el.innerText || el.textContent);
      if (!t || /supervisor|trainer|professional/i.test(t)) return false;
      return wantMode === 'group' ? /\bgroup\b/i.test(t) : /\bindividual\b/i.test(t);
    });
    if (!cards.length) {
      const now = Date.now(), key = `${flowId}:srvCard`;
      window.__kolliSrvWaits = window.__kolliSrvWaits || {};
      if (!window.__kolliSrvWaits[key]) window.__kolliSrvWaits[key] = now;
      if (now - window.__kolliSrvWaits[key] < 15000) return result('hold','Waiting for the Srivari Seva booking-type cards to load...');
      delete window.__kolliSrvWaits[key];
      return result('stop', `Could not find the Srivari Seva ${wantMode === 'group' ? 'Group' : 'Individual'} registration card on the instructions page.`);
    }
    try { cards[0].scrollIntoView?.({block:'center', inline:'center'}); cards[0].click(); } catch { return result('hold','Could not open the Srivari Seva instructions; retrying.'); }
    return result('clicked', `Opened the Srivari Seva ${wantMode === 'group' ? 'Group' : 'Individual'} instructions.`);
  }

  const consentTextRe = /i have read and agree to (?:the )?(?:instructions|terms and conditions(?: of this service)?|the above terms and conditions)/i;
  // Instructions / terms page: accept the consent (if opted in) and press Continue.
  if (/\/instructions\/?$/i.test(path) || /seva-instructions/i.test(path) || (!slotPage && consentTextRe.test(bodyText))) {
    const consentLabel = [...document.querySelectorAll('label')].find(el => shown(el) && consentTextRe.test(el.innerText || ''));
    const looseBoxes = [...document.querySelectorAll('input[type="checkbox"]')].filter(el => shown(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    const box = consentLabel?.querySelector('input[type="checkbox"]') || (looseBoxes.length === 1 ? looseBoxes[0] : null);
    if (consentLabel || box) {
      if (box && !box.checked) {
        if (!prefs.acceptTerms) return result('manual','Tick the instructions/terms consent checkbox manually, or enable the Auto Book terms checkbox.');
        try { box.click(); } catch { return result('hold','Could not tick the instructions consent checkbox; retrying.'); }
        return result('clicked','Accepted the booking instructions/terms.');
      }
      const continueBtn = [...document.querySelectorAll('button')].filter(visible).find(el => clean(el.innerText || el.textContent) === 'continue');
      if (continueBtn && !continueBtn.disabled && continueBtn.getAttribute('aria-disabled') !== 'true') {
        try { continueBtn.scrollIntoView?.({block:'center', inline:'center'}); continueBtn.click(); } catch { return result('hold','Could not press Continue on the instructions page; retrying.'); }
        return result('continue','Clicked Continue after the instructions.');
      }
      return result('hold','Waiting for the instructions Continue button...');
    }
  }

  // Darshan-linked accommodation asks the user to tick two saved pilgrims before Continue.
  if (!slotPage && /choose any two pilgrims|only two pilgrims can avail accommodation|select 2 pilgrims|select any of two names/i.test(bodyText)) {
    const boxes = [...document.querySelectorAll('input[type="checkbox"]')].filter(el => !el.disabled);
    if (!boxes.length) return result('hold','Waiting for the saved pilgrim list to load...');
    if (boxes.filter(el => el.checked).length < 2) {
      const names = Array.isArray(profile.names) ? profile.names.map(n => norm(n)).filter(Boolean) : [];
      const rowTextFor = box => {
        const label = box.closest('label');
        const parent = label?.parentElement || box.parentElement;
        if (!parent) return '';
        if (parent.querySelectorAll('input[type="checkbox"]').length <= 1) return norm(parent.innerText || parent.textContent || '');
        const parts = [];
        let node = label;
        for (let i = 0; i < 10 && node; i++, node = node.nextElementSibling) {
          if (i > 0 && node.querySelector?.('input[type="checkbox"]')) break;
          parts.push(String(node.innerText || node.textContent || ''));
        }
        return norm(parts.join(' '));
      };
      let clicked = false;
      for (const box of boxes) {
        if (boxes.filter(el => el.checked).length >= 2) break;
        if (box.checked) continue;
        if (names.some(n => rowTextFor(box).includes(n))) { try { box.click(); clicked = true; } catch {} break; }
      }
      if (!clicked && boxes.filter(el => el.checked).length < 2) {
        const unchecked = boxes.filter(el => !el.checked);
        if (unchecked.length && boxes.length <= 2) { try { unchecked[0].click(); clicked = true; } catch {} }
      }
      if (clicked) return result('clicked','Selected a saved pilgrim for accommodation.');
      if (boxes.filter(el => el.checked).length < 2) return result('manual','Select the two pilgrims for this darshan-linked accommodation manually; Auto Book will continue after you tick them.');
    }
  }

  if (/^\/seva-dip\//i.test(path) && !slotPage) {
    return result('manual','Seva Electronic DIP date/selection pages are not automated yet. Complete this page manually; Auto Book will continue on the next booking page.');
  }

  if (/^\/acc\/transaction-history/i.test(path)) {
    return result('stop','Tirumala accommodation on the normal slot page is marked “Exclusively for ticket holders”. Open accommodation from your darshan booking, or choose Tirupati / Talakona / Vontimitta.');
  }

  if (!slotPage) return result('none');

  const isAcc = /slot-booking-acc/i.test(path) || /accommodation/i.test(path) ||
    (/accommodation details/i.test(bodyText) && /available rooms|select location/i.test(bodyText));
  const isPld = !isAcc && /^\/pld\//i.test(path);
  const isAgp = !isAcc && !isPld && /^\/(?:agp|apd)\//i.test(path);
  const isArjithaVirtual = !isAcc && !isPld && /^\/(?:arjitha-seva|virtual-seva)\//i.test(path);
  const isSrivariSeva = !isAcc && !isPld && /^\/srivari-seva\//i.test(path);
  const isVirtualDarshan = /\/darshan-slot-booking\/?$/i.test(path);

  const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const parsePrefDate = value => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    const year = Number(m[1]), month = Number(m[2]) - 1, day = Number(m[3]);
    if (month < 0 || month > 11 || day < 1 || day > 31) return null;
    return {year, month, day};
  };
  const fmtDate = d => `${String(d.day).padStart(2,'0')} ${MONTHS[d.month].charAt(0).toUpperCase()}${MONTHS[d.month].slice(1,3)} ${d.year}`;
  const targetDate = parsePrefDate(prefs.date);
  if (!targetDate) return result('stop','No booking date is set in Auto Book. Open the extension popup, choose a date and try again.');

  const timesTo24 = value => {
    const s = String(value || '').toLowerCase().replace(/\./g, '');
    const out = [];
    const re = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi;
    let m;
    while ((m = re.exec(s))) {
      let h = Number(m[1]), min = Number(m[2] || 0);
      const ap = m[3];
      if (!Number.isFinite(h) || !Number.isFinite(min) || min > 59) continue;
      if (ap) {
        if (h < 1 || h > 12) continue;
        if (ap === 'am' && h === 12) h = 0;
        if (ap === 'pm' && h !== 12) h += 12;
      } else if (h > 23) continue;
      out.push(h * 60 + min);
    }
    return out;
  };
  const timeMatches = (want, have) => {
    const w = timesTo24(want), h = timesTo24(have);
    if (w.length && h.length) return w.every(x => h.includes(x));
    const a = clean(want).replace(/[^a-z0-9]/g, ''), b = clean(have).replace(/[^a-z0-9]/g, '');
    return !!a && (b.includes(a) || a.includes(b));
  };
  const sameValue = (current, want, isTime = false) => {
    const cur = String(current ?? '').trim();
    if (!cur) return false;
    if (!String(want ?? '').trim()) return true;
    if (isTime) return timeMatches(want, cur);
    const a = clean(cur), b = clean(want);
    return a === b || a.includes(b) || b.includes(a);
  };
  const pilgrimCount = () => {
    const raw = profile?.pilgrims;
    if (Array.isArray(raw)) {
      const complete = raw.filter(g => g && String(g.name ?? '').trim() && String(g.age ?? '').trim() && String(g.gender ?? '').trim());
      return Math.max(1, complete.length || 1);
    }
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  };

  const findDropdownInput = (pattern, allowDisabled = false) => [...document.querySelectorAll('input')].filter(el => shown(el) && (allowDisabled || !el.disabled)).find(el => {
    const parent = el.parentElement;
    const labelText = clean(parent?.querySelector('label')?.textContent || el.getAttribute('label') || el.getAttribute('aria-label') || '');
    return pattern.test(labelText);
  });

  const setNativeValue = (el, value) => {
    try {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value); else el.value = value;
      el.dispatchEvent(new Event('input', {bubbles: true}));
      el.dispatchEvent(new Event('change', {bubbles: true}));
      el.dispatchEvent(new Event('blur', {bubbles: true}));
    } catch { el.value = value; }
  };

  const state = window.__kolliAutoState && window.__kolliAutoState.flowId === flowId
    ? window.__kolliAutoState
    : (window.__kolliAutoState = {flowId, slots: {}});
  const waitStarted = (key) => {
    const now = Date.now();
    if (!state[key] || state[`${key}Key`] !== `${targetDate.year}-${targetDate.month}-${targetDate.day}`) {
      state[key] = now;
      state[`${key}Key`] = `${targetDate.year}-${targetDate.month}-${targetDate.day}`;
      return 0;
    }
    return now - state[key];
  };

  // ---------- Senior Citizen fields (required before the date picker) ----------
  if (isPld) {
    const category = findDropdownInput(/^category$/i);
    if (!category) return result('hold','Waiting for the Senior Citizen category selector to load.');
    if (!sameValue(category.value, 'Senior Citizen')) {
      return result('dropdown','Selecting Category: Senior Citizen.',{field:'category',label:'Category',option:'Senior Citizen',fallbackFirst:false,isTime:false});
    }
    const ageInput = [...document.querySelectorAll('input')].filter(visible).find(el => {
      const parent = el.parentElement;
      const labelText = clean(parent?.querySelector('label')?.textContent || el.getAttribute('label') || el.getAttribute('aria-label') || '');
      return /^age$/i.test(labelText);
    });
    if (!ageInput) return result('hold','Waiting for the Senior Citizen age field to load.');
    const seniorAge = String(profile.seniorAge ?? '');
    if (!/^\d{2,3}$/.test(seniorAge) || Number(seniorAge) < 65) {
      return result('stop','Senior Citizen Auto Book needs a pilgrim aged 65 or older in this profile.');
    }
    if (String(ageInput.value || '').trim() !== seniorAge) {
      setNativeValue(ageInput, seniorAge);
      return result('clicked', `Entered senior citizen age ${seniorAge}.`);
    }
    const spouse = findDropdownInput(/^accompany with the spouse$/i);
    if (!spouse) return result('hold','Waiting for the spouse/attendant selector to load.');
    const wantSpouse = pilgrimCount() >= 2 ? 'YES' : 'NO';
    if (!sameValue(spouse.value, wantSpouse)) {
      return result('dropdown', `Selecting spouse/attendant: ${wantSpouse}.`, {field:'spouse', label:'Accompany with the Spouse', option:wantSpouse, fallbackFirst:false, isTime:false});
    }
  }

  // ---------- Accommodation location / check-in / pilgrims ----------
  if (isAcc) {
    const location = findDropdownInput(/^select location$/i);
    if (!location) return result('hold','Waiting for the accommodation location selector to load.');
    const wantLocation = String(prefs.location || '').trim();
    if (!sameValue(location.value, wantLocation)) {
      return result('dropdown', wantLocation ? `Selecting location: ${wantLocation}.` : 'Selecting the first available location.',
        {field:'location', label:'Select Location', option:wantLocation, fallbackFirst:!wantLocation || !!prefs.pickFirst, isTime:false});
    }
    if (/exclusively\s+for\s+ticket\s+holders/i.test(String(location.value || '')) &&
        !/[?&](darshan_type|darshanType|ticket_id|ticketId)=/i.test(location.search)) {
      return result('stop','Tirumala accommodation on this page is marked “Exclusively for ticket holders”. Open accommodation from your darshan booking, or choose Tirupati / Talakona / Vontimitta.');
    }
    const checkIn = findDropdownInput(/^check in time slot$/i);
    if (!checkIn) return result('hold','Waiting for the check-in time slot selector to load.');
    if (checkIn.disabled) return result('hold','Waiting for check-in time slots to load.');
    const wantCheckIn = String(prefs.checkIn || '').trim();
    if (!sameValue(checkIn.value, wantCheckIn, true)) {
      return result('dropdown', wantCheckIn ? `Selecting check-in slot: ${wantCheckIn}.` : 'Selecting the first available check-in slot.',
        {field:'checkIn', label:'Check In Time Slot', option:wantCheckIn, fallbackFirst:!wantCheckIn || !!prefs.pickFirst, isTime:true});
    }
  }

  // ---------- Arjitha / Virtual Seva temple and seva preferences ----------
  if (isArjithaVirtual && !isVirtualDarshan) {
    const wantTemple = String(prefs.temple || '').trim();
    if (wantTemple) {
      const temple = findDropdownInput(/^temple$/i);
      if (!temple) return result('hold','Waiting for the Temple selector to load...');
      if (!sameValue(temple.value, wantTemple)) {
        return result('dropdown', `Selecting temple: ${wantTemple}.`, {field:'temple', label:'Temple', option:wantTemple, fallbackFirst:false, isTime:false});
      }
    }
    const wantSeva = String(prefs.seva || '').trim();
    if (wantSeva) {
      const seva = findDropdownInput(/^select seva$/i);
      if (!seva) return result('hold','Waiting for the Select Seva selector to load...');
      if (!sameValue(seva.value, wantSeva)) {
        return result('dropdown', `Selecting seva: ${wantSeva}.`, {field:'seva', label:'Select Seva', option:wantSeva, fallbackFirst:false, isTime:false});
      }
    }
  }

  // ---------- Srivari Seva cascading selectors ----------
  if (isSrivariSeva) {
    const steps = [
      {field:'sevaState', label:'Seva State', pattern:/^seva state$/i, pref:prefs.sevaState},
      {field:'sevaLocation', label:'Seva Location', pattern:/^seva location$/i, pref:prefs.sevaLocation},
      {field:'sevaName', label:'Seva Name', pattern:/^seva name$/i, pref:prefs.sevaName},
      {field:'sevaType', label:'Seva Type', pattern:/^seva type$/i, pref:prefs.sevaType}
    ];
    for (const step of steps) {
      const input = findDropdownInput(step.pattern, true);
      if (!input) return result('hold', `Waiting for the ${step.label} selector to load...`);
      if (input.disabled) return result('hold', `Waiting for ${step.label} options to load...`);
      const want = String(step.pref || '').trim();
      if (!sameValue(input.value, want)) {
        return result('dropdown', want ? `Selecting ${step.label}: ${want}.` : `Selecting the first available ${step.label}.`,
          {field:step.field, label:step.label, option:want, fallbackFirst:!want || !!prefs.pickFirst, isTime:false});
      }
    }
  }

  // ---------- Angapradakshinam city ----------
  if (isAgp && /^\/agp\//i.test(path)) {
    const city = findDropdownInput(/^city$/i);
    if (!city) return result('hold','Waiting for the AGP city selector to load...');
    const wantCity = String(prefs.location || '').trim();
    if (!sameValue(city.value, wantCity)) {
      return result('dropdown', wantCity ? `Selecting city: ${wantCity}.` : 'Selecting the first available city.',
        {field:'agpCity', label:'City', option:wantCity, fallbackFirst:!wantCity || !!prefs.pickFirst, isTime:false});
    }
  }

  // ---------- Date ----------
  const monthYearOf = td => {
    let node = td.closest('table')?.parentElement || td.parentElement;
    for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
      const t = String(node.innerText || '').replace(/\s+/g, ' ');
      const m = t.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
      if (m) return {month: MONTHS.indexOf(m[1].toLowerCase()), year: Number(m[2])};
    }
    return null;
  };
  const findDateCell = target => {
    const tds = [...document.querySelectorAll('td')].filter(visible);
    for (const td of tds) {
      if (String(td.textContent || '').trim() !== String(target.day)) continue;
      const my = monthYearOf(td);
      if (!my || my.month !== target.month || my.year !== target.year) continue;
      const cs = getComputedStyle(td);
      const bg = cs.backgroundColor;
      if (bg === 'rgb(102, 51, 153)' || bg === 'rgb(99, 51, 153)') return {el:td, state:'selected'};
      const red = bg === 'rgb(163, 0, 14)' || bg === 'rgb(255, 30, 34)';
      const gray = bg === 'rgb(204, 204, 204)';
      if (red || gray) return {el:td, state:'unavailable'};
      if (cs.pointerEvents === 'none' || cs.cursor === 'not-allowed') return {el:td, state:'unknown'};
      return {el:td, state:'available'};
    }
    return null;
  };

  let cell = findDateCell(targetDate);
  if (cell?.state === 'available') {
    try { cell.el.scrollIntoView?.({block:'center', inline:'center'}); } catch {}
    try { cell.el.click(); } catch { return result('hold','Could not select the date; retrying.'); }
    return result('clicked', `Selected date ${fmtDate(targetDate)}.`);
  }
  if (cell?.state === 'unavailable') {
    return result('stop', `${fmtDate(targetDate)} is not available on the booking page (full, blocked or not released).`);
  }
  if (cell?.state === 'unknown') {
    const waited = waitStarted('dateWait');
    if (waited < 15000) return result('hold', `Waiting for ${fmtDate(targetDate)} availability to load...`);
    return result('stop', `${fmtDate(targetDate)} is not available on the booking page.`);
  }
  const hasCalendar = [...document.querySelectorAll('td')].filter(visible).some(td => monthYearOf(td));
  if (!hasCalendar) return result('hold','Waiting for the booking calendar to load...');
  const shownMonths = new Set([...document.querySelectorAll('td')].filter(visible).map(monthYearOf).filter(Boolean).map(m => `${m.year}-${m.month}`));
  if (!shownMonths.has(`${targetDate.year}-${targetDate.month}`)) {
    const waited = waitStarted('monthWait');
    if (waited < 15000) return result('hold', `Waiting for ${fmtDate(targetDate)} to appear in the calendar...`);
    return result('stop', `${fmtDate(targetDate)} is not shown in the booking calendar. Choose a date inside the open booking window.`);
  }
  if (!cell) {
    const waited = waitStarted('dateWait');
    if (waited < 15000) return result('hold', `Waiting for ${fmtDate(targetDate)} to appear...`);
    return result('stop', `${fmtDate(targetDate)} was not found in the booking calendar.`);
  }
  if (cell.state === 'selected') { /* date already chosen */ }

  // ---------- Ticket / person count ----------
  if (!isAcc && !isPld && !isVirtualDarshan) {
    const count = pilgrimCount();
    let desired = null;
    if (isArjithaVirtual) {
      let personsPerTicket = 1;
      try {
        const slotCards = [...document.querySelectorAll('div')].filter(el => {
          if (!visible(el) || !el.querySelector('button')) return false;
          const cursor = el.style?.cursor || '';
          if (cursor !== 'pointer' && cursor !== 'not-allowed') return false;
          const t = String(el.innerText || '');
          return /available/i.test(t) && /\b\d+\s*persons?\b/i.test(t);
        });
        const cardTimeText = card => {
          const t = String(card.innerText || '');
          const st = t.match(/Slot\s*Time\s*([^\n\r]+)/i);
          if (st) return st[1].trim();
          const p = t.match(/\(([^)\n]{1,40})\)/);
          return p ? p[1].trim() : '';
        };
        const selectedCard = slotCards.find(card => /Control/i.test(card.querySelector('button')?.style?.backgroundImage || ''));
        const usableCards = slotCards.filter(card => getComputedStyle(card).cursor !== 'not-allowed' && !card.querySelector('button')?.disabled);
        const prefT = String(prefs.time || '').trim();
        const matchCard = prefT ? usableCards.find(card => timeMatches(prefT, cardTimeText(card)) || clean(card.innerText || '').includes(clean(prefT))) : null;
        const targetCard = selectedCard || matchCard || usableCards[0];
        const pm = String(targetCard?.innerText || '').match(/\b(\d+)\s*Persons?\b/i);
        if (pm) personsPerTicket = Math.max(1, Number(pm[1]));
      } catch {}
      desired = Math.max(1, Math.min(2, Math.ceil(count / personsPerTicket)));
    }
    else if (isSrivariSeva) desired = profile.mode === 'group' ? Math.min(15, Math.max(10, count)) : null;
    else if (isAgp) desired = Math.min(2, count);
    else desired = Math.min(6, count);
    if (desired !== null) {
      const ticketTextMatch = el => {
        let box = el.parentElement;
        for (let i = 0; i < 4 && box; i++, box = box.parentElement) {
          const t = String(box.innerText || '');
          if (t.length < 350 && /number of (?:tickets|persons)|no of sevaks/i.test(t)) return true;
        }
        return false;
      };
      const findTicketSelect = (allowDisabled = false) => {
        const usable = el => shown(el) && (allowDisabled || !el.disabled);
        return findDropdownInput(/^number of (tickets|persons)$/i, allowDisabled) ||
          [...document.querySelectorAll('input[name="noOfTickets"]')].filter(usable)[0] ||
          [...document.querySelectorAll('input')].filter(el => usable(el) && el.readOnly && ticketTextMatch(el))[0] ||
          [...document.querySelectorAll('input')].filter(el => usable(el) && ticketTextMatch(el))[0];
      };
      const ticket = findTicketSelect(false);
      if (ticket) {
        const cur = String(ticket.value || '').trim().replace(/^0+(?=\d)/, '');
        if (cur !== String(desired)) {
          const label = clean(ticket.parentElement?.querySelector('label')?.textContent || ticket.getAttribute('label') || (isAgp ? 'Number of Persons' : (isSrivariSeva && profile.mode === 'group' ? 'No of Sevaks' : 'Number of Tickets')));
          const option = (isArjithaVirtual || isSrivariSeva) ? String(desired).padStart(2, '0') : String(desired);
          return result('dropdown', `Selecting number: ${option}.`,
            {field:'ticketCount', label, option, fallbackFirst:isArjithaVirtual || isSrivariSeva, isTime:false});
        }
      } else if (desired > 1) {
        const fixedTicket = findTicketSelect(true);
        if (!fixedTicket) {
          const waitedTicket = waitStarted('ticketWait');
          if (waitedTicket < 12000) return result('hold','Waiting for the ticket-count selector to load...');
        }
      }
    }
  }


  // ---------- Available slots (Darshan / Seva / Virtual Seva) ----------
  if (!isAcc) {
    const rawCards = [...document.querySelectorAll('div')].filter(el => {
      if (!visible(el)) return false;
      if (!el.querySelector('button')) return false;
      return /available/i.test(el.innerText || '');
    });
    let cards = rawCards.filter(el => {
      const cursor = el.style?.cursor || '';
      return cursor === 'pointer' || cursor === 'not-allowed';
    });
    if (!cards.length) {
      cards = rawCards.filter(el => {
        const t = String(el.innerText || '');
        return /\b\d{1,2}:\d{2}\s*Hrs\b/i.test(t) &&
          ![...el.children].some(ch => ch.querySelector?.('button') && /available/i.test(ch.innerText || ''));
      });
    }
    if (!cards.length) {
      const waitedSlots = waitStarted('slotWait');
      if (waitedSlots < 20000) return result('hold','Waiting for the available slots to load...');
      return result('stop', `No slots are available for ${fmtDate(targetDate)} on the booking page.`);
    }
    const cardTime = card => {
      const t = String(card.innerText || '');
      const slotTime = t.match(/Slot\s*Time\s*([^\n\r]+)/i);
      if (slotTime) return slotTime[1].trim();
      const hrs = t.match(/\b(\d{1,2}:\d{2})\s*Hrs\b/i);
      if (hrs) return hrs[1].trim();
      const paren = t.match(/\(([^)\n]{1,40})\)/);
      return paren ? paren[1].trim() : '';
    };
    const isSelected = card => {
      const btn = card.querySelector('button');
      const img = btn?.style?.backgroundImage || getComputedStyle(btn).backgroundImage || '';
      return /Control/i.test(img);
    };
    const usable = cards.filter(card => {
      const btn = card.querySelector('button');
      if (btn?.disabled) return false;
      if (getComputedStyle(card).cursor === 'not-allowed') return false;
      const first = card.firstElementChild;
      if (first) {
        const m = String(first.innerText || first.textContent || '').trim().match(/^(\d+)/);
        if (m && Number(m[1]) <= 0) return false;
        const bg = getComputedStyle(first).backgroundColor;
        if (bg === 'rgb(255, 30, 34)' || bg === 'rgb(163, 0, 14)') return false;
      }
      return true;
    });
    const clickCard = card => {
      const btn = card.querySelector('button');
      (btn && !btn.disabled ? btn : card).click();
    };
    const selected = cards.find(isSelected);
    const prefTime = String(prefs.time || '').trim();
    const matches = prefTime ? cards.filter(card => timeMatches(prefTime, cardTime(card)) || clean(card.innerText || '').includes(clean(prefTime))) : usable;
    const usableMatches = matches.filter(card => usable.includes(card));
    if (selected && (!prefTime || matches.includes(selected))) {
      // selected slot is acceptable; continue below
    } else if (usableMatches.length) {
      const target = usableMatches[0];
      if (!isSelected(target)) {
        try { target.scrollIntoView?.({block:'center', inline:'center'}); clickCard(target); } catch { return result('hold','Could not select the slot; retrying.'); }
        return result('clicked', `Selected slot ${cardTime(target) || prefTime}.`);
      }
    } else if (prefTime) {
      const existsButFull = matches.length > 0;
      if (!prefs.pickFirst) {
        return result('stop', existsButFull ? `Preferred slot ${prefTime} is full for ${fmtDate(targetDate)}.` : `Preferred slot ${prefTime} was not found for ${fmtDate(targetDate)}.`);
      }
      if (!usable.length) return result('stop', `No slots are available for ${fmtDate(targetDate)}.`);
      const first = usable[0];
      if (!isSelected(first)) {
        try { first.scrollIntoView?.({block:'center', inline:'center'}); clickCard(first); } catch { return result('hold','Could not select the slot; retrying.'); }
        return result('clicked', `Preferred slot unavailable; selected the first available slot ${cardTime(first)}.`);
      }
    } else if (selected) {
      // User already selected a slot manually; keep it.
    } else if (prefs.pickFirst || isSrivariSeva) {
      if (!usable.length) return result('stop', `No slots are available for ${fmtDate(targetDate)}.`);
      const first = usable[0];
      if (!isSelected(first)) {
        try { first.scrollIntoView?.({block:'center', inline:'center'}); clickCard(first); } catch { return result('hold','Could not select the slot; retrying.'); }
        return result('clicked', `Selected the first available slot ${cardTime(first)}.`);
      }
    } else {
      return result('stop','Enter a preferred time slot in Auto Book, or tick “Pick first available”.');
    }
  }

  // ---------- Available rooms (Accommodation) ----------
  if (isAcc) {
    const cards = [...document.querySelectorAll('div')].filter(el => {
      if (!visible(el)) return false;
      const cursor = el.style?.cursor || '';
      if (cursor !== 'pointer' && cursor !== 'not-allowed') return false;
      const t = String(el.innerText || '');
      return /available/i.test(t) && /₹/.test(t) && !!el.querySelector('button') && !/slot\s*time/i.test(t);
    });
    if (!cards.length) return result('hold','Waiting for the available rooms to load...');
    const isSelected = card => {
      const btn = card.querySelector('button');
      const img = btn?.style?.backgroundImage || getComputedStyle(btn).backgroundImage || '';
      return /Control/i.test(img);
    };
    const roomPrice = card => {
      const m = String(card.innerText || '').match(/₹\s*([\d,]+(?:\.\d+)?)/);
      return m ? Number(m[1].replace(/,/g, '')) : Infinity;
    };
    const byCheapest = list => list.slice().sort((a, b) => {
      const pa = roomPrice(a), pb = roomPrice(b);
      return pa === pb ? 0 : (pa < pb ? -1 : 1);
    });
    const roomMatches = (card, want) => {
      const t = clean(card.innerText || '');
      const wantText = String(want || '');
      const priceMatch = wantText.match(/₹\s*([\d,]+(?:\.\d+)?)/);
      if (priceMatch) {
        const wantPrice = Number(priceMatch[1].replace(/,/g, ''));
        const prices = [...t.matchAll(/₹\s*([\d,]+(?:\.\d+)?)/g)].map(m => Number(m[1].replace(/,/g, '')));
        if (!Number.isFinite(wantPrice) || !prices.some(p => Math.abs(p - wantPrice) < 0.01)) return false;
      }
      const desc = clean(wantText.replace(/\(?\s*₹\s*[\d,]+(?:\.\d+)?\s*\)?/g, ' '));
      const tokens = desc.match(/[a-z0-9]+/g) || [];
      return tokens.length ? tokens.every(tok => t.includes(tok)) : !!priceMatch;
    };
    const roomDesc = card => clean(card.innerText || '').slice(0, 100);
    const usable = cards.filter(card => getComputedStyle(card).cursor !== 'not-allowed');
    if (!usable.length) return result('stop', `No rooms are available for ${fmtDate(targetDate)}.`);
    const cheapest = byCheapest(usable)[0];
    const selected = cards.find(isSelected);
    const prefRoom = String(prefs.room || '').trim();
    const matches = byCheapest(prefRoom ? usable.filter(card => roomMatches(card, prefRoom)) : usable);
    const sameRoom = (a, b) => !!(a && b && (a === b || roomPrice(a) === roomPrice(b)));
    if (prefRoom && selected && roomMatches(selected, prefRoom)) {
      // The selected room already matches the saved preference.
    } else if (matches.length && (prefRoom || !sameRoom(selected, cheapest))) {
      const target = prefRoom ? matches[0] : cheapest;
      if (!isSelected(target)) {
        try { target.scrollIntoView?.({block:'center', inline:'center'}); target.click(); } catch { return result('hold','Could not select the room; retrying.'); }
        return result('clicked', `Selected the lowest-priced available room: ${roomDesc(target)}.`);
      }
    } else if (!prefRoom) {
      // Cheapest room is already selected.
    } else if (prefs.pickFirst) {
      if (!isSelected(cheapest)) {
        try { cheapest.scrollIntoView?.({block:'center', inline:'center'}); cheapest.click(); } catch { return result('hold','Could not select the room; retrying.'); }
        return result('clicked', `Preferred room unavailable; selected the lowest-priced room: ${roomDesc(cheapest)}.`);
      }
    } else if (selected) {
      // User manually picked another room: keep it and continue.
    } else {
      return result('stop', `Preferred room “${prefRoom}” is not available for ${fmtDate(targetDate)}.`);
    }

    // ---------- Number of pilgrims (after room so any earlier reset is corrected) ----------
    const persons = findDropdownInput(/^no of pilgrims$/i);
    if (persons) {
      const wantPersons = String(Math.min(4, Math.max(2, pilgrimCount())));
      if (String(persons.value || '').trim() !== wantPersons) {
        return result('dropdown', `Selecting number of pilgrims: ${wantPersons}.`,
          {field:'pilgrims', label:'No of Pilgrims', option:wantPersons, fallbackFirst:false, isTime:false});
      }
    }
  }

  // ---------- Declaration / instructions checkbox on the slot page ----------
  const consentBoxLabel = [...document.querySelectorAll('label')].filter(shown).find(el => {
    const t = el.innerText || '';
    return /i have read and agree to|i hereby declare that i will follow instructions/i.test(t) && !!el.querySelector('input[type="checkbox"]');
  });
  if (consentBoxLabel) {
    const box = consentBoxLabel.querySelector('input[type="checkbox"]');
    if (box && !box.checked) {
      if (!prefs.acceptTerms) return result('manual','Tick the declaration/terms checkbox on the booking page manually, or enable the Auto Book terms checkbox.');
      try { box.click(); } catch { return result('hold','Could not tick the terms/declaration checkbox; retrying.'); }
      return result('clicked','Accepted the booking terms/declaration checkbox for Auto Book.');
    }
  }

  // ---------- Senior Citizen slot terms consent ----------
  if (isPld) {
    let tnc = [...document.querySelectorAll('[class*="tncLabel"]')].find(visible);
    if (!tnc) tnc = [...document.querySelectorAll('div')].filter(visible).find(el => /agree to the selected time slot/i.test(el.innerText || '') && el.children.length <= 3);
    if (tnc) {
      const selectedImg = tnc.querySelector('img[src*="selected"]');
      const checkmark = tnc.querySelector('[class*="checkmark"]');
      if (!selectedImg && checkmark && visible(checkmark)) {
        if (!prefs.acceptTerms) return result('manual','Tick the Senior Citizen slot terms checkbox manually, or enable “Auto-accept slot terms” in Auto Book.');
        try { checkmark.click(); } catch { return result('hold','Could not tick the slot terms checkbox; retrying.'); }
        return result('clicked','Accepted the slot terms checkbox for Auto Book.');
      }
    }
  }

  // ---------- Continue ----------
  const buttons = [...document.querySelectorAll('button')].filter(visible);
  const cont = buttons.find(el => clean(el.innerText || el.textContent) === 'continue');
  if (!cont) return result('hold','Waiting for Continue to appear...');
  const contClass = String(cont.className || '');
  const contIsDisabled = cont.disabled ||
    cont.getAttribute('aria-disabled') === 'true' ||
    (/purple/i.test(contClass) && !/darkpurple/i.test(contClass)) ||
    /continue-btn-opacity/i.test(contClass);
  if (contIsDisabled) {
    const blocked = (state.continueBlocked || 0) + 1;
    state.continueBlocked = blocked;
    if (blocked < 8) return result('hold','Continue is not enabled yet; waiting for the booking page to accept the selections...');
    return result('stop','Continue did not enable. Check the booking page for a validation message.');
  }
  state.continueBlocked = 0;
  try { cont.scrollIntoView?.({block:'center', inline:'center'}); } catch {}
  try { cont.click(); } catch { return result('hold','Could not press Continue; retrying.'); }
  return result('continue', isAcc ? 'Clicked Continue on the accommodation selection.' : 'Clicked Continue on the slot selection.');
}
