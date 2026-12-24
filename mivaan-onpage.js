/* A single Kolli helper and Kolli-style fast SPA transition watcher. */
(() => {
 if (window.top !== window || document.getElementById('mivaan-action-trigger')) return;
 const btn=document.createElement('button');
 btn.id='mivaan-action-trigger';btn.type='button';btn.textContent='Kolli Fill';
 btn.title='Fill the selected Kolli profile';
 btn.style.cssText='position:fixed!important;right:12px!important;bottom:16px!important;z-index:2147483646!important;padding:10px 16px!important;border:0!important;border-radius:25px!important;background:#08783c!important;color:white!important;font:bold 13px Arial!important;box-shadow:0 3px 12px #0005!important;cursor:pointer!important';
 btn.addEventListener('click',async()=>{btn.disabled=true;btn.textContent='Kolli Filling…';try{const r=await chrome.runtime.sendMessage({type:'Kolli_FILL_ACTIVE'});btn.textContent=r?.ok?'Kolli ✓':(r?.message||'Kolli error');}catch{btn.textContent='Kolli: reload page';}finally{setTimeout(()=>{btn.disabled=false;btn.textContent='Kolli Fill';},4500);}});
 document.documentElement.append(btn);
 // Track buttons by DOM identity, not only labels. Successive the booking site React forms can
 // contain *different* Continue buttons with identical text and the same URL.
 const nodeIds=new WeakMap();let serial=0;
 const identity=el=>{if(!nodeIds.has(el))nodeIds.set(el,++serial);return nodeIds.get(el);};
 const visible=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&!el.disabled;};
 const read=el=>String(el.innerText||el.textContent||el.value||el.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim().toLowerCase();
 const buttonPattern=/^(?:continue|continue booking|continue to booking|continue to review|continue and proceed|confirm and continue|proceed|proceed further|proceed to next|proceed to next step|proceed to review|next|next step|go to next|review|review details|continue to next step|continue to checkout|checkout|proceed to checkout|continue to payment|go to payment|proceed to payment|proceed payment|payment options|proceed for payment|submit|submit details|submit booking|submit booking details|submit and continue|submit & continue|submit and proceed|submit & proceed|pay now(?:\s*.*)?|book now(?:\s*.*)?|pay now (?:and|&) (?:continue|proceed)|pay (?:and|&) (?:continue|proceed)|pay amount|pay online|proceed to pay(?: now)?|make payment)$/;
 const signature=()=>{
  const buttons=[...document.querySelectorAll('button,input[type="button"],input[type="submit"],a[href],[role="button"]')]
    .filter(visible).filter(el=>buttonPattern.test(read(el)))
    .slice(0,10).map(el=>`${identity(el)}:${read(el)}`);
  const fields=[...document.querySelectorAll('input:not([type="hidden"]),select,textarea')]
    .filter(visible).slice(0,18).map(el=>[el.name||el.id,el.type,el.required?1:0].join(':'));
  const headings=[...document.querySelectorAll('h1,h2,h3,[role="heading"]')].slice(0,3).map(el=>read(el));
  return JSON.stringify([location.href,buttons,fields,headings]);
 };
 let observer=null,last='',busy=false,timer=0,expires=0,lastTry=0;
 const noticeId='mivaan-form-notice';
 const notice=()=>{document.getElementById(noticeId)?.remove();}; // never show a popup on the booking page
 const inputChange=()=>{if(!observer)return;clearTimeout(timer);timer=setTimeout(()=>resume(true),450);};
 const stop=()=>{observer?.disconnect();observer=null;clearTimeout(timer);window.removeEventListener('popstate',onRoute);window.removeEventListener('hashchange',onRoute);document.removeEventListener('input',inputChange,true);document.removeEventListener('change',inputChange,true);notice('stop');};
 const resume=async(force=false)=>{
  if(!observer||busy||Date.now()>expires){if(Date.now()>expires)stop();return;}
  const next=signature();if(!force&&next===last)return;
  if(Date.now()-lastTry<500){clearTimeout(timer);timer=setTimeout(()=>resume(force),520);return;}
  last=next;lastTry=Date.now();busy=true;
  try{const r=await chrome.runtime.sendMessage({type:'Kolli_RESUME'});notice(r?.action,r?.message||'');if(r?.action==='stop')stop();
   // A page that renders once and then sits still raises no further DOM events, so re-check shortly while an action is pending.
   else if(['hold','manual','submit','retry','continue','clicked','dropdown'].includes(r?.action)){clearTimeout(timer);timer=setTimeout(()=>resume(true),900);}}
  catch{stop();}finally{busy=false;}
 };
 const onRoute=()=>{clearTimeout(timer);timer=setTimeout(()=>resume(true),150);};
 chrome.runtime.onMessage.addListener(msg=>{
  if(msg?.type==='Kolli_DISARM'){stop();return;}
  if(msg?.type==='Kolli_FLOW_NOTICE'){notice(msg.action,msg.reason);return;}
  if(msg?.type!=='Kolli_ARM')return;
  if(observer){expires=Date.now()+180000;return;} // Already armed: do not reset the watched React controls.
  stop();expires=Date.now()+180000;last=signature();lastTry=Date.now();
  observer=new MutationObserver(()=>{
    clearTimeout(timer);timer=setTimeout(()=>resume(),200);
  });
  observer.observe(document.body||document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['disabled','aria-disabled','class','style','hidden']});
  window.addEventListener('popstate',onRoute);window.addEventListener('hashchange',onRoute);
  document.addEventListener('input',inputChange,true);document.addEventListener('change',inputChange,true);
  setTimeout(()=>{if(Date.now()>expires)stop();},181000);
  // Start the resume loop even if this page (or the autofill on it) causes no DOM mutation.
  clearTimeout(timer);timer=setTimeout(()=>resume(true),300);
 });
 // In addition to tabs.onUpdated, this notifies the worker when a newly loaded
 // page is actually ready for form progression (including React hydration).
 chrome.runtime.sendMessage({type:'Kolli_PAGE_READY'}).catch(()=>{});
})();
