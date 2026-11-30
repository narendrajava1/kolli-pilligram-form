/* Mivaan: quick Continue + Review Details Submit (straight to payment page), with guarded navigation.
 * Self-contained: Chrome injects the exported function into the page's MAIN world.
 */
export async function clickMivaanStep({flowId, waitMs = 1200, afterSubmit = false}) {
  const norm = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const text = el => norm(el.innerText || el.textContent || el.value || el.getAttribute?.('aria-label') || el.title || '');
  const visible = el => {
    if (!el || el.disabled || el.getAttribute?.('aria-disabled') === 'true' || el.closest?.('[inert]')) return false;
    const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
    return rect.width > 4 && rect.height > 4 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  };
  const result = (action, reason, signature = '') => ({action, reason, signature});
  const host = location.hostname.toLowerCase();
  if (location.protocol !== 'https:' || !['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h => host === h || host.endsWith('.' + h))) {
    return result('stop','Outside the supported booking website.');
  }
  if (window !== window.top) return result('stop','Embedded payment/booking frame requires manual action.');

  const controls = () => [...document.querySelectorAll('button,input[type="button"],input[type="submit"],a[href],[role="button"]')].filter(visible);
  // These labels correspond to Mivaan's working Continue/review/payment-navigation cases.
  const next = /^(?:continue|continue booking|continue to booking|continue to review|continue and proceed|confirm and continue|proceed|proceed further|proceed to next|proceed to next step|proceed to review|proceed and continue|next|next step|go to next|review|review details|continue to next step|continue to checkout|checkout|continue with booking|go to review|proceed to checkout|continue to payment|go to payment|proceed to payment|proceed payment|payment options|proceed for payment)$/i;
  // the booking site has no Pay Now button: the Review Details page ends with Submit, which opens the payment page.
  const submit = /^(?:submit|submit details|submit booking|submit booking details|submit and continue|submit & continue|submit and proceed|submit & proceed|pay now(?:\s*(?:\([^)]*\)|₹\s*[\d,.]+))?|pay now (?:and|&) (?:continue|proceed)|pay (?:and|&) (?:continue|proceed)|pay amount|pay online|proceed to pay(?: now)?|make payment)$/i;
  // Review Details button (CSS-module hash varies between builds, so match the stable prefix).
  const reviewSelector = 'button[class*="ReviewDetails_desktopPaynowButton__"], button[class*="ReviewDetails_"][class*="ubmit"]';
  const forbidden = /cancel|delete|logout|go back|complete payment|confirm payment|place order|submit payment|debit|bank|authenticate|transfer|verify otp|confirm booking|donate|make donation|submit application|final submit/i;
  const challenges = /captcha|otp|one.?time.?password|verification.?code|security.?code|2fa|mfa/i;
  // Mivaan0 compatibility: the older field matcher intentionally did NOT use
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

  // Darshan DATE / SLOT TIMING selection is always manual: Mivaan never clicks on that page.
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
