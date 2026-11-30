import { acquire, release } from './fill-lock.js';
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "FILL_FORM") return;

  const badAadhaar = (message.profile?.pilgrims || []).findIndex(g =>
    String(g?.idType || '').trim().toLowerCase() === 'aadhaar card' &&
    String(g?.idNumber || '').trim() !== '' &&
    !/^\d{12}$/.test(String(g.idNumber).trim())
  );
  if (badAadhaar >= 0) {
    sendResponse({
      ok: false,
      message: `Pilgrim ${badAadhaar + 1}: Aadhaar number must be exactly 12 digits.`
    });
    return;
  }

  const mobile = String(message.profile?.mobile || '').trim();
  if (mobile !== '' && !/^\d{10}$/.test(mobile)) {
    sendResponse({ ok:false, message:'Mobile number must be exactly 10 digits.' });
    return;
  }

  if (sender.id !== chrome.runtime.id || !Number.isInteger(message.tabId)) return;
  if (!acquire(message.tabId)) { sendResponse({ok:false,message:'Another Mivaan fill is running on this tab. Wait for it to finish.'}); return; }
  (async () => {
    try {
      // Fast path: the booking site booking forms are normally rendered in the top frame.
      // Only fall back to all frames when the top frame did not fill anything.
      // This avoids repeatedly scanning unrelated frames on Special Entry pages.
      let results = await chrome.scripting.executeScript({
        target: { tabId: message.tabId, frameIds: [0] },
        func: fillBookingForm,
        args: [message.profile, message.continueMode]
      });
      let filled = results.reduce((n, r) => n + (r.result?.filled || 0), 0);
      if (filled === 0) {
        results = await chrome.scripting.executeScript({
          target: { tabId: message.tabId, allFrames: true },
          func: fillBookingForm,
          args: [message.profile, message.continueMode]
        });
        filled = results.reduce((n, r) => n + (r.result?.filled || 0), 0);
      }

      if (message.continueMode && filled > 0) {
        // Navigation is deliberately limited to non-final Continue/Next controls.
        // Never press Pay, Book, Confirm, Submit, CAPTCHA, OTP or payment controls.
        const best = results.filter(x => x.result?.filled > 0).sort((a,b)=>b.result.filled-a.result.filled)[0];
        const frameId = best?.frameId ?? 0;
        let navigation = { continued: false, stopReason:'Please review the details and continue manually.' };
        try {
          const replies = await chrome.scripting.executeScript({
            target: { tabId: message.tabId, frameIds: [frameId] },
            world: 'MAIN',
            func: async () => {
              const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
              const text=el=>String(el.innerText||el.textContent||el.value||el.getAttribute('aria-label')||'').toLowerCase().trim().replace(/\s+/g,' ');
              const visible=el=>{if(!el||el.disabled||el.getAttribute('aria-disabled')==='true')return false;
                const rect=el.getBoundingClientRect(),s=getComputedStyle(el);
                return rect.width>5&&rect.height>5&&s.display!=='none'&&s.visibility!=='hidden';};
              const buttons=()=>[...document.querySelectorAll('button,input[type="button"],input[type="submit"],[role="button"]')].filter(visible);
              const progress=/^(?:continue|continue booking|continue to booking|continue to review|continue and proceed|proceed|proceed to review|next|next step|review details|go to next)$/i;
              const final=/\b(?:pay|payment|checkout|book now|confirm booking|final submit|submit|otp|captcha|complete booking|place order)\b/i;
              const barrier=()=>{
                const needed=[...document.querySelectorAll('input')].filter(visible).filter(el=>{
                   const t=[el.id,el.name,el.placeholder,el.getAttribute('aria-label')].join(' ').toLowerCase();
                   return /captcha|otp|one.?time.?password|verification.?code/.test(t)&&!el.value;
                });
                return needed.length>0;
              };
              let continued=false, count=0, stopReason='No safe Continue/Next control found.';
              for(let step=0;step<3;step++){
                if(barrier()){stopReason='CAPTCHA or OTP requires manual input.';break;}
                let action=null;
                const deadline=Date.now()+1200;
                while(Date.now()<deadline){
                  if(barrier())break;
                  action=buttons().find(el=>progress.test(text(el))&&!final.test(text(el)));
                  if(action)break;
                  await sleep(75);
                }
                if(!action){stopReason='Review, final confirmation or payment needs manual action.';break;}
                const oldUrl=location.href, oldHtml=(document.querySelector('main')?.innerText||document.body?.innerText||'').slice(0,3000);
                try{action.scrollIntoView({block:'center'});action.click();}catch{stopReason='Continue button could not be pressed.';break;}
                continued=true;count++;
                let changed=false;
                const transitionDeadline=Date.now()+2200;
                while(Date.now()<transitionDeadline){
                  if(location.href!==oldUrl||!document.contains(action)||
                     (document.querySelector('main')?.innerText||document.body?.innerText||'').slice(0,3000)!==oldHtml){changed=true;break;}
                  await sleep(90);
                }
                if(!changed){stopReason='No page change detected; stopped to avoid repeated clicks.';break;}
                stopReason='Please review the next step before final submission.';
              }
              return {continued,steps:count,stopReason};
            }
          });
          navigation = replies.find(x=>x.result)?.result || navigation;
        } catch (navigationError) {
          // A navigation can unload its own frame and cancel the injected promise.
          // Keep the successful fill result instead of reporting it as failed.
          navigation={continued:false,stopReason:'Page may have navigated. Check the booking form before continuing.'};
        }
        sendResponse({ok:true,filled,continued:!!navigation.continued,steps:navigation.steps||0,message:navigation.stopReason});
      } else {
        sendResponse({ok:true,filled,continued:false});
      }
    } catch (e) {
      console.error("Mivaan fill error:", e);
      sendResponse({ok:false, message:"Chrome could not access this page. Reload the booking page and try again."});
    } finally { release(message.tabId); }
  })();
  return true;
});

async function fillBookingForm(profile, continueMode) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const norm = v => String(v ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

  const visible = el => {
    if (!el) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return !el.disabled && !el.readOnly && s.display !== "none" &&
      s.visibility !== "hidden" && r.width > 0 && r.height > 0;
  };

  const controls = () => [...document.querySelectorAll(
    'input, textarea, select, [role="combobox"], mat-select, [contenteditable="true"]'
  )].filter(visible);

  function fieldText(el) {
    const a = [
      el.getAttribute("aria-label"),
      el.getAttribute("placeholder"),
      el.getAttribute("name"),
      el.getAttribute("id"),
      el.getAttribute("autocomplete"),
      el.getAttribute("formcontrolname"),
      el.getAttribute("data-testid"),
      el.getAttribute("data-field")
    ];
    if (el.labels) [...el.labels].forEach(l => a.push(l.innerText));
    // Angular Material / common field wrappers
    const wrapper = el.closest(
      "mat-form-field,.mat-mdc-form-field,.form-group,.field,.form-field,.input-group,.MuiFormControl-root"
    );
    if (wrapper) a.push(wrapper.innerText);
    const p = el.parentElement;
    if (p) a.push(p.innerText?.slice(0,120));
    return norm(a.join(" "));
  }

  function scoreField(el, keys) {
    const t = fieldText(el);
    let score = 0;
    for (const key of keys) {
      const k = norm(key);
      if (!k) continue;
      if (t === k) score += 200;
      else if (t.includes(k)) score += k.length >= 6 ? 50 : 25;
    }
    return score;
  }

  function candidates(keys) {
    return controls().map(el => ({
      el, score: scoreField(el, keys),
      rect: el.getBoundingClientRect()
    })).filter(x => x.score > 0)
      .sort((a,b) => b.score-a.score || a.rect.top-b.rect.top || a.rect.left-b.rect.left);
  }

  function nativeSetFast(el, value) {
    const v = String(value ?? "");
    if (!v.trim()) return false;
    if (el.tagName === "SELECT") return nativeSet(el, value);

    const proto = el.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(el, v);
    else el.value = v;

    el.dispatchEvent(new Event("input",{bubbles:true}));
    el.dispatchEvent(new Event("change",{bubbles:true}));
    return true;
  }

  function nativeSet(el, value) {
    const v = String(value ?? "");
    if (!v.trim()) return false;
    if (el.tagName === "SELECT") {
      const target = norm(v);
      const opt = [...el.options].find(o =>
        norm(o.textContent) === target ||
        norm(o.value) === target ||
        norm(o.textContent).includes(target) ||
        target.includes(norm(o.textContent))
      );
      if (!opt) return false;
      el.value = opt.value;
    } else {
      const proto = el.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, v);
      else el.value = v;
    }
    ["input","change","blur"].forEach(type => el.dispatchEvent(new Event(type,{bubbles:true})));
    return true;
  }

  async function setCustomSelect(el, value) {
    const wanted = norm(value);
    if (!wanted) return false;

    if (el.tagName === "SELECT") return nativeSet(el, value);

    el.scrollIntoView({block:"center", inline:"nearest"});
    el.click();

    // Detect the popup as soon as the booking site renders it instead of waiting a fixed
    // 120ms. Fast pages now continue almost immediately; slower pages still
    // get a short safety window.
    for(let i=0;i<40;i++){
      const options=[...document.querySelectorAll(
        '[role="option"], mat-option, .mat-mdc-option, .mdc-list-item, .ng-option, .ng-dropdown-panel .ng-option, .p-dropdown-item, .p-dropdown-items li, .ant-select-item-option, .select2-results__option, .dropdown-item, [data-value], [data-option]'
      )].filter(visible);
      const opt=options.find(o=>{
        const t=norm(o.innerText||o.textContent);
        return t===wanted || t.includes(wanted) || wanted.includes(t);
      });
      if(opt){
        opt.click();
        await sleep(1);
        return true;
      }
      await sleep(1);
    }

    try {
      el.focus();
      el.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}));
      el.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));
      await sleep(1);
      const now = norm(el.innerText || el.getAttribute("aria-label") || el.getAttribute("value"));
      return now.includes(wanted);
    } catch (_) {}
    return false;
  }

  async function setAny(el, value) {
    if (!el || value === undefined || value === null || String(value).trim() === "") return false;
    const isSelect = el.tagName === "SELECT" || el.getAttribute("role") === "combobox" ||
      el.getAttribute("aria-haspopup") === "listbox" || el.tagName.toLowerCase() === "mat-select" ||
      el.classList?.contains("mat-select") || el.classList?.contains("mat-mdc-select");
    return isSelect ? setCustomSelect(el, value) : nativeSet(el, value);
  }


  // the booking site-specific controls confirmed from the actual DOM:
  // Gender      = input[name="gender"][readonly]
  // Photo ID    = input[name="idType"][readonly]
  // Their values are controlled by a custom popup, so setting .value is not enough.
  function controlMeta(el) {
    const parts = [
      el.getAttribute?.("name"),
      el.getAttribute?.("id"),
      el.getAttribute?.("placeholder"),
      el.getAttribute?.("aria-label"),
      el.getAttribute?.("formcontrolname"),
      el.getAttribute?.("data-testid"),
      el.getAttribute?.("data-field"),
      el.getAttribute?.("data-name"),
      el.getAttribute?.("autocomplete")
    ];
    const wrap = el.closest?.(
      "label,mat-form-field,.mat-mdc-form-field,.form-group,.field,.form-field,.input-group,[class*='form'],[class*='field']"
    );
    if (wrap) parts.push((wrap.innerText || wrap.textContent || "").slice(0,180));
    if (el.parentElement) parts.push((el.parentElement.innerText || el.parentElement.textContent || "").slice(0,180));
    return norm(parts.join(" "));
  }

  function isVisibleAny(el) {
    if (!el) return false;
    const r=el.getBoundingClientRect(), s=getComputedStyle(el);
    return r.width>2 && r.height>2 && s.display!=="none" &&
      s.visibility!=="hidden" && s.opacity!=="0";
  }

  function semanticDropdowns(kind) {
    const keys = kind === "gender"
      ? ["gender","sex"]
      : ["photoidproof","photoidtype","idtype","idproof","proof","identityproof","photoproof"];
    const all=[...document.querySelectorAll(
      'input,select,button,[role="combobox"],[aria-haspopup="listbox"],mat-select,mat-mdc-select,.mat-select,.mat-mdc-select,[contenteditable="true"]'
    )].filter(isVisibleAny);

    return all.map(el=>{
      const meta=controlMeta(el);
      let score=0;
      for(const k of keys){
        const nk=norm(k);
        if(meta===nk) score+=250;
        else if(meta.includes(nk)) score+=70;
      }
      // the booking site custom dropdowns are commonly readonly inputs with a small arrow.
      if(el.tagName==="INPUT" && el.readOnly) score+=20;
      const r=el.getBoundingClientRect();
      return {el,score,top:r.top,left:r.left};
    }).filter(x=>x.score>0)
      .sort((a,b)=>b.score-a.score || a.top-b.top || a.left-b.left);
  }

  function dispatchRealPointer(el) {
    try {
      const r=el.getBoundingClientRect();
      const x=r.left+r.width/2, y=r.top+r.height/2;
      for(const type of ["pointerdown","mousedown","pointerup","mouseup"]){
        try {
          el.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,view:window,clientX:x,clientY:y,button:0}));
        } catch(_){}
      }
    } catch(_){}
  }

  async function chooseVisibleOption(wanted) {
    const deadline=performance.now()+120;
    while(performance.now()<deadline){
      const nodes=[...document.querySelectorAll(
        '[role="option"],li,button,[data-value],[data-option],.mdc-list-item,.mat-option,' +
        '.mat-mdc-option,.ng-option,.p-dropdown-item,.p-dropdown-items li,' +
        '.ant-select-item-option,.select2-results__option,.dropdown-item,[data-value],[data-option],[role="listbox"] *'
      )].filter(isVisibleAny);

      // Prefer an exact short text match. Do not click a large parent that
      // merely contains the option text plus other labels.
      const exact=nodes.filter(x=>{
        const t=norm(x.innerText||x.textContent);
        return t===wanted && t.length<=80;
      }).sort((a,b)=>{
        const ar=a.getBoundingClientRect(), br=b.getBoundingClientRect();
        return (ar.width*ar.height)-(br.width*br.height);
      })[0];

      if(exact){
        exact.scrollIntoView({block:"nearest"});
        dispatchRealPointer(exact);
        exact.click();
        return true;
      }
      await new Promise(r=>requestAnimationFrame(r));
    }
    return false;
  }

  function triggerAccepted(el, wanted) {
    const vals=[
      el.value,
      el.getAttribute?.("value"),
      el.getAttribute?.("aria-label"),
      el.getAttribute?.("data-value"),
      el.innerText,
      el.textContent
    ].map(norm).filter(Boolean);
    if(vals.some(v=>v===wanted || (v.length<80 && v.includes(wanted)))) return true;

    const wrap=el.closest?.("label,mat-form-field,.mat-mdc-form-field,.form-group,.field,.form-field");
    if(wrap){
      const t=norm(wrap.innerText||wrap.textContent);
      if(t.includes(wanted)) return true;
    }
    return false;
  }

  function selectCanAccept(el, value) {
    if (!el || el.tagName !== "SELECT") return false;
    const wanted = norm(value);
    if (!wanted) return false;
    return [...el.options].some(o => {
      const text = norm(o.textContent);
      const val = norm(o.value);
      if (!text && !val) return false;
      return text === wanted || val === wanted ||
        text.includes(wanted) || wanted.includes(text) ||
        val.includes(wanted) || wanted.includes(val);
    });
  }

  async function pickByName(name, value, occurrence=0) {
    const wanted=norm(value);
    if(!wanted) return false;

    const kind=name==="gender" ? "gender" : "idtype";

    // Gather both explicitly named controls and semantic controls.  For
    // native Srivani selects, prefer the SELECT whose actual option list
    // contains the requested value.  This is important because the page can
    // expose other selects/comboboxes before the pilgrim row, so simple
    // occurrence-based selection can target the wrong control.
    const named=[...document.querySelectorAll(`input[name="${name}"], select[name="${name}"], [name="${name}"]`)]
      .filter(isVisibleAny);
    const semantic=semanticDropdowns(kind).map(x=>x.el);
    const all=[...new Set([...named, ...semantic])].filter(isVisibleAny);

    const nativeMatches=all.filter(el=>el.tagName === "SELECT" && selectCanAccept(el,value));
    let el = nativeMatches[occurrence] || nativeMatches[0] || null;

    // If no native SELECT matches, preserve the existing the booking site custom-dropdown
    // behavior and use the requested pilgrim occurrence.
    if(!el){
      el=named[occurrence] || semantic[occurrence] || named[0] || semantic[0] || null;
    }
    if(!el) return false;

    const before=norm(
      el.value || el.getAttribute("value") || el.getAttribute("aria-label") ||
      el.innerText || ""
    );

    // Some booking pages (including Srivani) use real native <select>
    // controls for Gender / ID Proof Type, while other Seva pages use
    // readonly inputs backed by a custom popup.  Native selects must be
    // changed through the select element itself; clicking them does not
    // create [role="option"] nodes in the DOM for our popup picker.
    if (el.tagName === "SELECT") {
      const ok = nativeSet(el, value);
      if (ok) return true;
      return false;
    }

    el.scrollIntoView({block:"center",inline:"nearest"});
    // Use one opening click only. Double-clicking these the booking site controls can
    // immediately close the overlay on some Seva pages.
    el.click();

    // the booking site/Next pages can render the overlay a frame later.
    const selected=await chooseVisibleOption(wanted);
    if(selected){
      await new Promise(r=>requestAnimationFrame(r));
      await new Promise(r=>setTimeout(r,2));
      if(triggerAccepted(el,wanted)) return true;
    }

    // Keyboard is a final fallback for native/custom accessible comboboxes.
    try{
      el.focus?.();
      for(const key of ["ArrowDown","Enter"]){
        el.dispatchEvent(new KeyboardEvent("keydown",{key,code:key,bubbles:true,cancelable:true}));
        el.dispatchEvent(new KeyboardEvent("keyup",{key,code:key,bubbles:true,cancelable:true}));
      }
      await new Promise(r=>setTimeout(r,4));
    }catch(_){}

    if(triggerAccepted(el,wanted)) return true;

    // One more semantic search after keyboard interaction; this handles
    // overlays whose option nodes are created only after focus.
    if(before!==wanted && await chooseVisibleOption(wanted)){
      await new Promise(r=>setTimeout(r,2));
      return triggerAccepted(el,wanted);
    }
    return false;
  }

  function idNumberCandidates() {
    return [...document.querySelectorAll("input")].filter(el=>{
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      if(r.width<=2||r.height<=2||s.display==="none"||s.visibility==="hidden")return false;
      const t=norm([
        el.getAttribute("name"),el.getAttribute("id"),
        el.getAttribute("placeholder"),el.getAttribute("aria-label"),
        el.getAttribute("formcontrolname"),el.getAttribute("label"),
        el.parentElement?.innerText
      ].join(" "));
      return t.includes("photoidnumber") || t.includes("idnumber") ||
             t.includes("idcardnumber") || t.includes("aadhaar") ||
             t.includes("aadhar") || t.includes("documentnumber");
    });
  }

  const used = new Set();
  let filled = 0;

  // General contact/address fields.
  // Email is filled through a direct native setter first. This avoids a
  // blur/validation cycle that can make React-controlled email fields look
  // noticeably slower.
  if (profile.email) {
    const emailDirect = [...document.querySelectorAll(
      'input[type="email"], input[name="email"], input[name="emailId"], input[id*="email" i]'
    )].find(visible);
    if (emailDirect && nativeSetFast(emailDirect, profile.email)) {
      used.add(emailDirect);
      filled++;
    }
  }

  const general = [
    [["email","emailaddress","emailid"], profile.email],
    [["mobile","mobilenumber","phone","phonenumber","contactnumber"], profile.mobile],
    [["city"], profile.city],
    [["state"], profile.state],
    [["country"], profile.country],
    [["pincode","pincodevalue","postalcode","zipcode"], profile.pin],
    [["gothram","gotram"], profile.gothram]
  ];
  // Native fields (including Email) are written synchronously so there is
  // no artificial pause between Email/Mobile/City/State/Country/Pincode.
  for (const [keys,value] of general) {
    const c = candidates(keys).find(x => !used.has(x.el));
    if (c && nativeSetFast(c.el,value)) { used.add(c.el); filled++; }
  }

  const pilgrims = Array.isArray(profile.pilgrims) ? profile.pilgrims : [];

  // PHASE 1 — fill all ordinary text fields first. These are native inputs,
  // so there is no intentional pause between them.
  const pending = [];
  for (let i=0; i<pilgrims.length; i++) {
    const person=pilgrims[i]||{};

    const nameList=candidates(["name","fullname","full name","pilgrimname","devoteename","applicantname"])
      .filter(x=>!used.has(x.el));
    const ageList=candidates(["age","years","ageinyears"])
      .filter(x=>!used.has(x.el));

    // Both lists already exclude fields used by prior pilgrims. Taking [i]
    // here incorrectly skips the second pilgrim's field on multi-row forms.
    const nameC=nameList[0];
    const ageC=ageList[0];

    if(nameC && nativeSetFast(nameC.el,person.name)){used.add(nameC.el);filled++;}
    if(ageC && nativeSetFast(ageC.el,person.age)){used.add(ageC.el);filled++;}

    pending.push({
      index:i,
      gender:person.gender,
      idType:person.idType,
      idNumber:person.idNumber
    });
  }

  // PHASE 2 — the booking site custom dropdowns. These have to be sequential because
  // the booking site opens one popup at a time.
  for(const item of pending){
    if(item.gender && await pickByName("gender",item.gender,item.index)) filled++;
    if(item.idType && await pickByName("idType",item.idType,item.index)) filled++;
  }

  // PHASE 3 — the booking site renders ID-number controls asynchronously after the
  // proof selection. Poll briefly so fast pages are filled immediately while
  // slower pages still get a chance to render the control.
  let idControls=[];
  // First check immediately: on fast the booking site renders the Aadhaar field is
  // already present as soon as the proof picker closes.
  idControls=idNumberCandidates();

  // Only poll when the booking site has not rendered it yet. Short 15ms checks keep
  // slower renders responsive without adding a visible delay on fast pages.
  for(let attempt=0; !idControls.length && attempt<10; attempt++){
    await sleep(1);
    idControls=idNumberCandidates();
  }
  for(const item of pending){
    if(!item.idNumber) continue;

    let idc=idControls.find(el=>!used.has(el));
    const genderEl=[...document.querySelectorAll('input[name="gender"]')][item.index];

    if(genderEl){
      const gr=genderEl.getBoundingClientRect();
      const near=idNumberCandidates()
        .map(e=>({e,r:e.getBoundingClientRect()}))
        .filter(x=>Math.abs(x.r.top-gr.top)<170)
        .sort((a,b)=>Math.abs(a.r.top-gr.top)-Math.abs(b.r.top-gr.top));
      if(near[0] && !used.has(near[0].e)) idc=near[0].e;
    }

    if(idc && nativeSetFast(idc,item.idNumber)){
      used.add(idc);
      filled++;
      idControls = idControls.filter(x => x !== idc);
    }
  }

  // Filling and navigation are separate phases. Do not click in the form-filler.
  return {filled, continued:false};
}
