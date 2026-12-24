/* Single Kolli service worker: one profile storage key, two internal field matchers, one guarded flow. */
import { fillPage } from './govinda/filler.js';
import { pageMode } from './govinda/shared.js';
import { fillBookingForm } from './mivaan-legacy-engine.js';
import { clickKolliStep, autoBookStep } from './mivaan-flow-step.js';
import { acquire, release } from './fill-lock.js';

const allowed=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h));}catch{return false;}};
const cap=mode=>({darshan:6,spat:6,srivani:4,arjitha:4,accommodation:2,pld:2,agp:2,seva:1,group:15}[mode]||6);
const stateKey=tabId=>'mivaan-flow-'+tabId;
const groupKey=tabId=>'mivaan-group-'+tabId;
const runLocks=new Set();
const timestamp=()=>Date.now();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const AUTO_FLOW_MS=30*60*1000;
const slotPageUrl=url=>{try{return /slot-booking(?:-acc)?\/?$/i.test(new URL(url).pathname);}catch{return false;}};
const autoBookOf=a=>({
 date:String(a?.date||'').trim().slice(0,10),
 time:String(a?.time||'').trim().slice(0,60),
 location:String(a?.location||'').trim().slice(0,80),
 checkIn:String(a?.checkIn||'').trim().slice(0,80),
 room:String(a?.room||'').trim().slice(0,140),
 temple:String(a?.temple||'').trim().slice(0,100),
 seva:String(a?.seva||'').trim().slice(0,100),
 sevaState:String(a?.sevaState||'').trim().slice(0,80),
 sevaLocation:String(a?.sevaLocation||'').trim().slice(0,100),
 sevaName:String(a?.sevaName||'').trim().slice(0,120),
 sevaType:String(a?.sevaType||'').trim().slice(0,120),
 pickFirst:!!a?.pickFirst,
 acceptTerms:!!a?.acceptTerms
});
const profileSummary=p=>{
 const people=(p?.pilgrims||[]).filter(g=>g&&String(g.name??'').trim()&&String(g.age??'').trim()&&String(g.gender??'').trim());
 const ages=people.map(g=>Number.parseInt(g.age,10)).filter(Number.isFinite);
 return {mode:String(p?.serviceType||''),pilgrims:people.length||1,seniorAge:ages.length?Math.max(...ages):null,names:people.map(g=>String(g.name||'').trim()).filter(Boolean)};
};
function formPageProbe(){
 const vis=el=>{if(!el||el.disabled||el.readOnly)return false;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const editable=[...document.querySelectorAll('input,select,textarea')].filter(el=>{
  if(!vis(el))return false;
  const type=String(el.type||'').toLowerCase();
  return !['hidden','button','submit','reset','image','checkbox','radio','file'].includes(type);
 });
 const path=location.pathname||'';
 const looksForm=editable.length>=2 || (editable.length>=1 && /pilgrim|passenger/i.test(path));
 return {form:looksForm,key:path+(location.search||''),count:editable.length};
}
function autoBookEntryProbe(){
 const text=document.body?.innerText||'';
 const path=location.pathname||'';
 const consent=/i have read and agree to (?:the )?(?:instructions|terms and conditions|the above terms and conditions)|i hereby declare/i.test(text);
 const instructions=/\/instructions\/?$/i.test(path)||/seva-instructions/i.test(path)||consent;
 return {entry:/slot-booking(?:-acc)?\/?$/i.test(path)||instructions};
}
function dropdownLocate({mode,field,label,option,fallbackFirst,isTime}){
 const norm=v=>String(v??'').replace(/\s+/g,' ').trim().toLowerCase();
 const clean=v=>norm(v).replace(/\*/g,'').trim();
 const compact=v=>clean(v).replace(/[^a-z0-9]/g,'');
 const vis=el=>{if(!el||el.disabled||el.getAttribute?.('aria-disabled')==='true')return false;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const wanted=clean(label);
 const baseTitle=v=>clean(v).replace(/\s*\([^)]*\)\s*/g,' ').trim();
 const isExclusiveOption=el=>/exclusively\s+for\s+ticket\s+holders/i.test(String(el.textContent||''));
 const fieldName={ticketCount:'noOfTickets',sevaState:'state',sevaLocation:'sevaLocation',sevaName:'sevaName',sevaType:'sevaType'}[field];
 let input=[...document.querySelectorAll('input')].filter(vis).find(el=>{
  const lab=clean(el.parentElement?.querySelector('label')?.textContent||el.getAttribute('label')||el.getAttribute('aria-label')||'');
  return lab===wanted || (lab.length>2 && lab.startsWith(wanted)) || (fieldName && el.getAttribute('name')===fieldName);
 });
 if(!input && fieldName){
  input=[...document.querySelectorAll('input')].find(el=>{
   if(el.disabled||el.readOnly||el.getAttribute?.('aria-disabled')==='true')return false;
   if(el.getAttribute('name')!==fieldName)return false;
   const r=el.getBoundingClientRect(),s=getComputedStyle(el);
   return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';
  })||null;
 }
 if(!input && field==='ticketCount'){
  const isVis=el=>{
   if(!el||el.disabled||el.getAttribute?.('aria-disabled')==='true')return false;
   const type=String(el.type||'text').toLowerCase();
   if(!['text','number','tel',''].includes(type))return false;
   const r=el.getBoundingClientRect(),s=getComputedStyle(el);
   return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';
  };
  const labEl=[...document.querySelectorAll('span,div,label,p')].find(el=>{
   if(el.disabled||el.getAttribute?.('aria-disabled')==='true')return false;
   const r=el.getBoundingClientRect(),s=getComputedStyle(el);
   if(!(r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0'))return false;
   const raw=String(el.innerText||el.textContent||'').trim();
   return raw.length<140&&el.children.length<=2&&/^(?:number of (?:tickets|persons)|no of sevaks)/i.test(raw);
  });
  if(labEl){
   let box=labEl.parentElement;
   for(let i=0;i<3&&box&&!input;i++,box=box.parentElement){
    input=[...box.querySelectorAll('input')].find(isVis)||null;
   }
  }
 }
 if(!input) return null;
 if(mode==='checkOpen'){
  const open=[...input.parentElement.querySelectorAll('li')].some(vis);
  return {found:true,open};
 }
 if(mode==='value') return {found:true,value:String(input.value||'')};
 if(mode==='open'){
  try{input.scrollIntoView({block:'center',inline:'center'});}catch{}
  const r=input.getBoundingClientRect();
  return {x:r.left+r.width/2,y:r.top+r.height/2,found:true};
 }
 const pick=el=>{
  try{el.scrollIntoView({block:'center',inline:'nearest'});}catch{}
  let r=el.getBoundingClientRect();
  try{
   if(r.top<4||r.bottom>innerHeight-4)window.scrollBy(0,r.top-innerHeight/2);
   if(r.left<4||r.right>innerWidth-4)window.scrollBy(r.left-innerWidth/2,0);
   r=el.getBoundingClientRect();
  }catch{}
  const center={x:r.left+r.width/2,y:r.top+r.height/2};
  try{
   const xs=[r.left+Math.min(60,Math.max(10,r.width/2)),r.left+r.width/2,r.left+Math.max(10,r.width-20)];
   const ys=[r.top+r.height/2,r.top+Math.max(6,Math.min(12,r.height/2))];
   for(const x of xs) for(const y of ys){
    const hit=document.elementFromPoint?.(x,y);
    if(hit&&(hit===el||el.contains?.(hit))) return {x,y,found:true};
   }
  }catch{}
  return {...center,found:true};
 };
 const lis=[...input.parentElement.querySelectorAll('li')].filter(vis);
 if(!lis.length) return {x:0,y:0,found:false,hadOptions:false};
 const timesTo24=value=>{
  const s=String(value||'').toLowerCase().replace(/\./g,'');
  const out=[];const re=/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi;let m;
  while((m=re.exec(s))){
   let h=Number(m[1]),min=Number(m[2]||0);const ap=m[3];
   if(!Number.isFinite(h)||!Number.isFinite(min)||min>59)continue;
   if(ap){if(h<1||h>12)continue;if(ap==='am'&&h===12)h=0;if(ap==='pm'&&h!==12)h+=12;}
   else if(h>23)continue;
   out.push(h*60+min);
  }
  return out;
 };
 const want=clean(option);
 let chosen=null;
 if(want){
  chosen=lis.find(li=>clean(li.textContent)===want);
  if(!chosen){
   const baseWanted=baseTitle(want);
   const baseMatches=lis.filter(li=>baseTitle(li.textContent)===baseWanted);
   chosen=baseMatches.find(li=>!isExclusiveOption(li))||baseMatches[0]||null;
  }
  if(!chosen && isTime){
   const wt=timesTo24(option);
   if(wt.length) chosen=lis.find(li=>{const t=timesTo24(li.textContent);return t.length&&wt.every(x=>t.includes(x));});
  }
  if(!chosen && /^\d+$/.test(want)) {
   chosen=lis.find(li=>{const t=clean(li.textContent);return /^\d+$/.test(t)&&Number(t)===Number(want);});
   if(!chosen){
    const nums=lis.map(li=>({li,n:Number(clean(li.textContent))})).filter(x=>Number.isFinite(x.n));
    if(nums.length) chosen=nums.reduce((a,b)=>Math.abs(b.n-Number(want))<Math.abs(a.n-Number(want))?b:a).li;
   }
  }
  if(!chosen) chosen=lis.find(li=>{const t=clean(li.textContent),bt=baseTitle(li.textContent);return t.includes(want)||want.includes(t)||bt.includes(baseTitle(want))||(compact(t)&&compact(want)&&(compact(t).includes(compact(want))||compact(want).includes(compact(t))));});
 }
 if(!chosen && (fallbackFirst||!want)) chosen=lis.find(li=>!isExclusiveOption(li))||lis[0];
 if(!chosen) return {x:0,y:0,found:false,hadOptions:true};
 return {...pick(chosen),optionText:clean(chosen.textContent)};
}
const debuggerTabs=new Set();
async function cdpAttach(tabId){
 if(debuggerTabs.has(tabId))return;
 if(!chrome.debugger)throw new Error('Chrome debugger permission is required for trusted clicks on booking dropdowns.');
 await chrome.debugger.attach({tabId},'1.3');
 debuggerTabs.add(tabId);
}
async function cdpDetach(tabId){
 if(!debuggerTabs.has(tabId))return;
 debuggerTabs.delete(tabId);
 try{await chrome.debugger.detach({tabId});}catch{}
}
async function cdpClick(tabId,x,y){
 await cdpAttach(tabId);
 const base={x:Math.round(x),y:Math.round(y)};
 await chrome.debugger.sendCommand({tabId},'Input.dispatchMouseEvent',{type:'mouseMoved',x:base.x,y:base.y});
 await chrome.debugger.sendCommand({tabId},'Input.dispatchMouseEvent',{type:'mousePressed',x:base.x,y:base.y,button:'left',clickCount:1,buttons:1});
 await chrome.debugger.sendCommand({tabId},'Input.dispatchMouseEvent',{type:'mouseReleased',x:base.x,y:base.y,button:'left',clickCount:1,buttons:0});
}
async function locateDropdown(tabId,args){
 const ret=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:dropdownLocate,args:[args]});
 return ret?.[0]?.result||null;
}
async function applyTrustedDropdown(tabId,{field,label,option,fallbackFirst,isTime}){
 const args={field,label,option,fallbackFirst,isTime};
 const verifyFields=new Set(['location','checkIn','pilgrims','ticketCount','count','spouse','category']);
 const normSel=v=>String(v??'').replace(/\s+/g,' ').trim().toLowerCase().replace(/\*/g,'').trim();
 const baseSel=v=>normSel(v).replace(/\s*\([^)]*\)\s*/g,' ').trim();
 const compactSel=v=>normSel(v).replace(/[^a-z0-9]/g,'');
 const matchesPicked=(have,want)=>{
  const h=normSel(have),w=normSel(want);
  if(!w)return true;
  if(!h)return false;
  if(/^\d+$/.test(w))return Number(h)===Number(w);
  const hb=baseSel(h),wb=baseSel(w);
  if(hb===wb)return true;
  const hc=compactSel(h),wc=compactSel(w);
  return !!hc&&(hc===wc||hc.includes(wc)||wc.includes(hc));
 };
 let first=await locateDropdown(tabId,{...args,mode:'open'});
 if(!first)throw new Error(`Could not find the “${label||field}” dropdown on the page.`);
 await sleep(90);
 let open=await locateDropdown(tabId,{...args,mode:'open'})||first;
 await cdpClick(tabId,open.x,open.y);
 await sleep(280);
 for(let i=0;i<8;i++){
  const pick=await locateDropdown(tabId,{...args,mode:'select'});
  if(pick?.found){
   await sleep(70);
   const again=await locateDropdown(tabId,{...args,mode:'select'});
   if(again?.found){
    await cdpClick(tabId,again.x,again.y);
    await sleep(240);
    const state=await locateDropdown(tabId,{...args,mode:'checkOpen'});
    if(!state?.open){
     if(verifyFields.has(field)&&again.optionText){
      const val=await locateDropdown(tabId,{...args,mode:'value'});
      if(val?.found&&!matchesPicked(val.value,again.optionText)){
       // A different option was selected (e.g. click shifted to a neighbouring row).
       // Let the next flow step close any notice popup and re-read the page before retrying.
       return 'notready';
      }
     }
     return 'picked';
    }
    // Click did not register (option covered/offscreen): retry from a fresh open state.
    const reopen=await locateDropdown(tabId,{...args,mode:'open'});
    if(reopen?.found){await cdpClick(tabId,reopen.x,reopen.y);await sleep(240);}
    continue;
   }
  }
  if(pick?.hadOptions&&!fallbackFirst)return 'nomatch';
  await sleep(220);
 }
 return 'notready';
}
function notify(title,message){
 try{chrome.notifications.create('kolli-'+Date.now(),{type:'basic',iconUrl:chrome.runtime.getURL('icon128.png'),title,message:String(message||'').slice(0,240)});}catch{}
}
const toPeople=p=>(p.pilgrims||[]).filter(x=>x&&[x.name,x.age,x.idNumber].some(y=>String(y??'').trim())).slice(0,cap(p.serviceType)).map((x,i)=>({
 ...x, id:String(i+1),age:x.age===''?null:Number.parseInt(x.age,10)||null,
 idType:/passport/i.test(x.idType||'')?'Passport':/aadhaar/i.test(x.idType||'')?'Aadhaar':x.idType,
 idNumber:String(x.idNumber??'').trim(),languages:typeof x.languages==='string'?x.languages.split(/[;,]/).map(a=>a.trim()).filter(Boolean):x.languages,
 selected:true
}));
const contact=p=>({email:p.email||'',mobile:p.mobile||'',city:p.city||'',state:p.state||'',country:p.country||'',pincode:p.pin||p.pincode||'',gothram:p.gothram||'',doorNo:p.doorNo||'',street:p.street||'',district:p.district||''});
async function fillKolli(tabId,profile){
 let filled=0,engine='advanced',issues='';
 const all=toPeople(profile);
 let groupState=null;
 if(profile.serviceType==='group'&&all.length){
  const key=groupKey(tabId),data=(await chrome.storage.session.get(key))[key];
  const signature=JSON.stringify(all.map(p=>[p.name,p.idNumber]));
  groupState=data?.signature===signature && timestamp()-data.updated<45*60*1000 ? data : {signature,index:0,last:null,updated:timestamp()};
 }
 
 try {
   const people=groupState?[all[groupState.index]||all[0]]:all;
   const args={people,contact:contact(profile),previous:groupState?.last||null,contactFirst:!['seva','group'].includes(profile.serviceType),groupCard:profile.serviceType==='group',ageProofBox:profile.serviceType==='pld',focusCaptcha:true,budgetMs:11000};
   const ret=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'MAIN',func:fillPage,args:[args]});
   const out=ret?.[0]?.result;
   if(out?.busy) return {filled:0,engine,message:'Another autofill is currently running on the page.'};
   filled=out?.filled||0;
   if(groupState&&filled>0&&out?.nameWritten&&!out?.repeated && (out?.complete === undefined || out.complete > 0)){
     groupState.last=people[0];groupState.index=(groupState.index+1)%all.length;groupState.updated=timestamp();
     await chrome.storage.session.set({[groupKey(tabId)]:groupState});
   }
   if(out?.failed?.length || out?.undone?.length || out?.manual?.length || out?.pageErrors?.length){
     const first=(out.failed||[])[0]||(out.undone||[])[0]||(out.manual||[])[0];
     const place=first?.row?`Pilgrim ${first.row} `:'General ';
     issues=` Please review ${place}${first?.type||'details'}${first?' field':''}`+
       (out.pageErrors?.length?`: ${String(out.pageErrors[0]).slice(0,90)}`:'.');
   }
   if(profile.serviceType==='pld'){
     if((out?.noValue||[]).some(x=>x.type==='document'))issues+=' Senior Citizen: add the age-proof document in Profile & Settings, then fill again.';
     else if((out?.failed||[]).some(x=>x.type==='document'))issues+=' Senior Citizen: the page did not accept the document file; attach it manually.';
   }
 }catch(e){issues='';}
 if(filled) return {filled,engine,message:`Filled with Kolli service-aware autofill.${issues}`};
 engine='fallback';
 try{
   let results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:fillBookingForm,args:[profile,false]});
   filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);
   if(!filled){results=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:fillBookingForm,args:[profile,false]});filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);}
  if(!filled){
     // Kolli's fill routine is optimized for forms that mount after route changes.
     // A short retry handles a late React mount without clicking any page controls.
     await new Promise(resolve=>setTimeout(resolve,450));
     results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:fillBookingForm,args:[profile,false]});
     filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);
   }
 }catch(e){return {filled:0,engine,message:'booking form not detected or page blocked automation. '+String(e.message||'')};}
 return {filled,engine,message:filled?`Filled using Kolli's Kolli-compatible fast matcher.`:'No matching pilgrim form was detected. Check the booking type and wait for the form to load.'};
}
// The saved profile for this page's booking type: keep the selected one if it fits, else the last-used (or first) that does.
async function bestProfile(url){
 const {profiles=[],selected=0,lastByType={}}=await chrome.storage.local.get(['profiles','selected','lastByType']);
 const fits=p=>{const m=pageMode(url||'',p?.serviceType);return !m||m===p?.serviceType;};
 const cur=profiles[selected]||profiles[0];
 if(!cur||fits(cur))return cur;
 const ok=profiles.map((_,i)=>i).filter(i=>fits(profiles[i]));
 if(!ok.length)return cur;
 const pick=ok.find(i=>lastByType?.[profiles[i].serviceType]===i)??ok[0];
 await chrome.storage.local.set({selected:pick});
 return profiles[pick];
}
// A Review Details / summary page has no fields left to fill, only a Continue button. Auto Continue may still run there.
function reviewPageProbe(){
 const vis=el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden';};
 const editable=[...document.querySelectorAll('input,select,textarea')].filter(el=>!['hidden','button','submit','reset','image','checkbox','radio'].includes(el.type)&&vis(el)&&!el.disabled&&!el.readOnly);
 const text=document.body?.innerText||'';
 const looksReview=/pilgrim details|review details|booking summary|general details|seva details|room details|payment summary/i.test(text);
 const hasNext=[...document.querySelectorAll('button,input[type="button"],input[type="submit"],a[href],[role="button"]')].some(el=>vis(el)&&!el.disabled&&/^(?:continue|proceed|next|submit|submit details|pay now|book now|pay now & continue|review details|proceed to payment|continue to payment|proceed to review|continue booking)$/i.test(String(el.innerText||el.value||'').replace(/\s+/g,' ').trim()));
 return {review:looksReview&&hasNext&&editable.length===0,editable:editable.length};
}
async function flowGet(tabId){return (await chrome.storage.session.get(stateKey(tabId)))[stateKey(tabId)];}
async function flowSet(tabId,entry){await chrome.storage.session.set({[stateKey(tabId)]:entry});}
async function flowStop(tabId){await chrome.storage.session.remove(stateKey(tabId));await cdpDetach(tabId);}
async function endFlow(tabId,reason){
 const flow=await flowGet(tabId);
 await flowStop(tabId);
 chrome.tabs.sendMessage(tabId,{type:'Kolli_DISARM'}).catch(()=>{});
 if(flow?.auto&&reason)notify('Kolli Auto Book stopped',reason);
}
async function flowStep(tabId){
 if(runLocks.has(tabId))return {action:'hold',reason:'Kolli is processing this page.'};
 runLocks.add(tabId);
 try{
  const flow=await flowGet(tabId);
  if(!flow)return {action:'stop',reason:'No active Kolli flow.'};
  const startedLimit=flow.auto?AUTO_FLOW_MS:180000;
  const stepLimit=flow.auto?120:8;
  const checkLimit=flow.auto?2400:120;
  if(timestamp()-(flow.begun||flow.started)>(flow.auto?AUTO_FLOW_MS:900000)||timestamp()-flow.started>startedLimit||(flow.steps||0)>=stepLimit||(flow.checks||0)>=checkLimit){await endFlow(tabId,'Kolli flow reached its time or step limit.');return {action:'stop',reason:'Kolli flow reached its time or step limit.'};}
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  if(!tab||!allowed(tab.url||'')){await endFlow(tabId,'Outside the supported booking page.');return {action:'stop',reason:'Outside the supported booking page.'};}
  // After Submit / Pay Now the flow only waits (max 45 s) for the payment page or a Retry popup.
  if(flow.submitted&&timestamp()-flow.submitted>45000){await endFlow(tabId,'Submitted; waiting period over.');return {action:'stop',reason:'Submitted; waiting period over.'};}
  flow.checks=(flow.checks||0)+1;
  await flowSet(tabId,flow);
  // React can change the entire booking form without changing the page URL.
  // Keep the on-page watcher armed until a payment action or an explicit stop.
  chrome.tabs.sendMessage(tabId,{type:'Kolli_ARM'}).catch(()=>{});

  if(flow.auto){
   let autoRes=null;
   try{
    autoRes=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'MAIN',func:autoBookStep,args:[{flowId:flow.id,prefs:flow.autoBook||{},profile:profileSummary(flow.profile||{}),waitMs:flow.steps===0?1000:500}]});
   }catch{}
   if(!autoRes)return {action:'hold',reason:'booking page navigated while Auto Book was working; checking after the next page loads.'};
   const ar=autoRes[0]?.result;
   if(ar?.action&&ar.action!=='none'){
    if(ar.action==='dropdown'){
     let picked='notready';
     try{picked=await applyTrustedDropdown(tabId,ar);}
     catch(e){
      const reason=`Auto Book could not use trusted clicks for the ${ar.label||ar.field} dropdown: ${String(e?.message||e)} Close DevTools on this tab and allow the debugger permission, then try again.`;
      await endFlow(tabId,reason);return {action:'stop',reason};
     }
     if(picked==='nomatch'){
      const reason=`Preferred ${ar.label||ar.field} “${ar.option}” was not found in the dropdown. Update Auto Book or enable “Pick first available”, then try again.`;
      await endFlow(tabId,reason);return {action:'stop',reason};
     }
     if(picked!=='picked')return {action:'hold',reason:ar.reason?`${ar.reason} Waiting for dropdown options to load...`:'Waiting for dropdown options to load...'};
     flow.steps=(flow.steps||0)+1;flow.manualNotified=false;
     await flowSet(tabId,flow);
     return {action:'continue',reason:ar.reason||'Selected dropdown option.'};
    }
    if(ar.action==='stop'){await endFlow(tabId,ar.reason);return {action:'stop',reason:ar.reason||'Auto Book stopped.'};}
    if(ar.action==='manual'){
     flow.started=timestamp();flow.checks=Math.max(0,(flow.checks||1)-1);
     if(!flow.manualNotified){notify('Kolli Auto Book needs you',ar.reason||'Please complete this step manually.');flow.manualNotified=true;}
     await flowSet(tabId,flow);
     return {action:'manual',reason:ar.reason||'Auto Book needs manual action.'};
    }
    if(ar.action==='hold')return {action:'hold',reason:ar.reason||'Auto Book is waiting for the page.'};
    if(ar.action==='submit'){
     flow.submitted=timestamp();flow.steps=(flow.steps||0)+1;flow.manualNotified=false;
     await flowSet(tabId,flow);
     return {action:'submit',reason:ar.reason||'Submitted; waiting for the payment page.'};
    }
    if(ar.action==='clicked'||ar.action==='continue'){
     flow.steps=(flow.steps||0)+1;flow.manualNotified=false;
     await flowSet(tabId,flow);
     return {action:'continue',reason:ar.reason||'Auto Book is continuing.'};
    }
   }

   // A fresh form page (normally pilgrim-details) is filled automatically before Continue/Submit is pressed.
   try{
    const pr=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:formPageProbe});
    const probe=pr?.[0]?.result;
    if(probe?.form){
     const key=probe.key||(()=>{const u=new URL(tab.url);return u.pathname+(u.search||'');})();
     const filled=Array.isArray(flow.filled)?flow.filled:[];
     if(!filled.includes(key)){
      if(!acquire(tabId))return {action:'hold',reason:'Kolli is already filling this tab.'};
      let fr=null;
      try{
       await sleep(350);
       fr=await fillKolli(tabId,flow.profile||await bestProfile(tab.url||''));
      }finally{release(tabId);}
      if(fr?.filled>0){
       flow.filled=[...filled,key];flow.fillTries={};await flowSet(tabId,flow);
       await sleep(250);
       return {action:'continue',reason:'Filled the pilgrim form; continuing.'};
      }
      const tries=((flow.fillTries||{})[key]||0)+1;
      flow.fillTries={...(flow.fillTries||{}),[key]:tries};await flowSet(tabId,flow);
      if(tries>=4){const reason=`Could not fill the pilgrim form: ${fr?.message||'no matching fields found.'}`;await endFlow(tabId,reason);return {action:'stop',reason};}
      return {action:'hold',reason:`Waiting for the pilgrim form to be ready to fill (attempt ${tries} of 4).`};
     }
    }
   }catch{}
  }

  const response=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'MAIN',func:clickKolliStep,args:[{flowId:flow.id,afterSubmit:!!flow.submitted,waitMs:flow.steps===0?1500:750}]}).catch(()=>null);
  if(!response)return {action:'hold',reason:'booking page navigated while continuing; checking after the next page loads.'};
  const r=response[0]?.result||{action:'hold',reason:'No response from booking page.'};
  if(r.action==='manual'){
    // User is choosing date / slot by hand: keep the flow alive (max 15 min) without using up its time or check budget.
    flow.started=timestamp();flow.checks=Math.max(0,(flow.checks||1)-1);
    if(flow.auto&&!flow.manualNotified){notify('Kolli Auto Book needs you',r.reason||'Please complete this step manually.');flow.manualNotified=true;}
    await flowSet(tabId,flow);
  }else if(r.action==='continue'){
    flow.steps=(flow.steps||0)+1;flow.manualNotified=false;
    await flowSet(tabId,flow);
  }else if(r.action==='submit'){
    // Submit / Pay Now opens the payment page. Stay armed briefly, only to answer a the booking site Retry popup (max 2).
    flow.submitted=timestamp();flow.manualNotified=false;
    await flowSet(tabId,flow);
  }else if(r.action==='retry'&&r.signature==='validation'){
    // the booking site rejected the form ("validation failures"): the Retry click only dismisses the alert, so re-fill the
    // selected profile before the next Submit. Empty required fields are caught by the audit, not submitted.
    try{
      const prof=flow.profile||await bestProfile(tab.url);
      if(prof&&acquire(tabId)){try{await sleep(600);await fillKolli(tabId,prof);}finally{release(tabId);}}
    }catch{}
    flow.submitted=timestamp();flow.steps=Math.max(0,(flow.steps||0)-1);
    await flowSet(tabId,flow);
  }else if(r.action==='stop'){
    await endFlow(tabId,r.reason);
  }
  // No on-page popups: nothing is shown on the booking page.
  return r;
 }finally{runLocks.delete(tabId);}
}

async function start({tabId,profile,proceed,auto=false,autoBook=null}){
 const tab=await chrome.tabs.get(tabId);
 if(!allowed(tab?.url||''))return {ok:false,message:'Open an official the booking site booking page first.'};
 const routeMode=pageMode(tab.url,profile?.serviceType);
 const routePath=(()=>{try{return new URL(tab.url).pathname;}catch{return '';}})();
 const srivaniSlot=profile?.serviceType==='srivani'&&routeMode==='darshan'&&routePath==='/slot-booking';
 const darshanCompat=(profile?.serviceType==='spat'&&routeMode==='darshan')||(profile?.serviceType==='darshan'&&routeMode==='spat');
 if(routeMode && routeMode!==profile?.serviceType && !srivaniSlot && !darshanCompat)return {ok:false,message:`This booking page is ${routeMode}, but your selected Kolli profile is ${profile?.serviceType||'unspecified'}. Choose a matching booking profile.`};
 if(!profile||!Array.isArray(profile.pilgrims))return {ok:false,message:'Invalid Kolli profile.'};
 const badId=profile.pilgrims.findIndex(g=>/aadhaar/i.test(g?.idType||'') && String(g?.idNumber||'').trim() && !/^\d{12}$/.test(String(g.idNumber).trim()));
 if(badId>=0)return {ok:false,message:`Pilgrim ${badId+1}: Aadhaar number must contain exactly 12 digits.`};
 if(profile.mobile && !/^\d{10}$/.test(String(profile.mobile).trim()))return {ok:false,message:'Mobile number must contain exactly 10 digits.'};
 if(profile.email && !/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$/.test(String(profile.email).trim()))return {ok:false,message:'Email ID format is wrong. Fix it in Profiles & services.'};
 const badAge=profile.pilgrims.findIndex(g=>{const a=String(g?.age??'').trim();return a!==''&&(!/^\d{1,3}$/.test(a)||Number(a)<12||Number(a)>120);});
 if(badAge>=0)return {ok:false,message:`Pilgrim ${badAge+1}: valid age allowed to book is 12 to 120.`};
 const ids=profile.pilgrims.map(g=>String(g?.idNumber||'').replace(/[\s-]/g,'').toUpperCase()).filter(Boolean);
 if(new Set(ids).size!==ids.length)return {ok:false,message:'Two pilgrims have the same ID number. Fix it in Profiles & services.'};
 if(auto){
  autoBook=autoBookOf(autoBook);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(autoBook.date))return {ok:false,message:'Choose a booking date in Auto Book before starting.'};
  const people=profile.pilgrims.filter(g=>String(g?.name||'').trim()&&String(g?.age||'').trim()&&String(g?.gender||'').trim());
  if(!people.length)return {ok:false,message:'Add at least one pilgrim with name, age and gender before Auto Book.'};
  if(profile.serviceType==='pld'&&!people.some(g=>Number.parseInt(g.age,10)>=65))return {ok:false,message:'Senior Citizen Auto Book needs a pilgrim aged 65 or older.'};
 }
 if(!acquire(tabId))return {ok:false,message:'Kolli is already filling this tab.'};
 let startFilled=0,startMessage='',started=false,slot=false;
 try{
  await flowStop(tabId); // Old flow is never inherited by a fresh user action.
  chrome.tabs.sendMessage(tabId,{type:'Kolli_DISARM'}).catch(()=>{});
  slot=slotPageUrl(tab.url||'');
  let autoEntry=false;
  if(auto&&!slot){
   try{const er=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:autoBookEntryProbe});autoEntry=!!er?.[0]?.result?.entry;}catch{}
  }
  let r;
  if(auto&&(slot||autoEntry)){
   r={filled:0,message:slot?'Slot page detected: Auto Book is choosing your saved date and slot.':'Accommodation entry page detected: Auto Book will accept the instructions and continue.'};
  }else{
   r=await fillKolli(tabId,profile);
   // Arm only after filling: otherwise a page update during autofill could trigger Continue early.
   if(proceed&&r.filled<=0){
    let reviewOnly=false;
    try{const pr=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:reviewPageProbe});reviewOnly=!!pr?.[0]?.result?.review;}catch{}
    if(!reviewOnly)return {ok:false,filled:0,message:(auto?'Auto Book could not fill the pilgrim form, so it was not started. ':'The pilgrim form was not filled, so Auto Continue was not started. ')+r.message};
    r.message=auto?'Review page detected: nothing left to fill, submitting to the payment page.':'Review page detected: nothing left to fill, submitting / paying to go to the payment page.';
   }
  }
  startFilled=r.filled;startMessage=r.message;
  if(proceed){
   const flow={id:crypto.randomUUID(),begun:timestamp(),started:timestamp(),steps:0,checks:0};
   if(auto){flow.auto=true;flow.autoBook=autoBook;flow.profile=profile;flow.filled=[];}
   if(auto&&!slot&&r.filled>0){try{const u=new URL(tab.url);flow.filled=[u.pathname+(u.search||'')];}catch{}}
   await flowSet(tabId,flow);
   chrome.tabs.sendMessage(tabId,{type:'Kolli_ARM'}).catch(()=>{});
   started=true;
  }
 }finally{release(tabId);}
 if(!proceed)return {ok:true,filled:startFilled,message:startMessage};
 if(!started)return {ok:false,filled:startFilled,message:startMessage||'Auto Continue could not start.'};
 const next=await flowStep(tabId);
 if(auto&&next.action==='stop')return {ok:false,filled:startFilled,message:next.reason||startMessage};
 return {ok:true,filled:startFilled,message:startMessage+' '+(next.reason||'Continue enabled.')};
}

chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(!message||!['Kolli_FILL','Kolli_FILL_ACTIVE','Kolli_AUTOBOOK','Kolli_RESUME','Kolli_PAGE_READY'].includes(message.type))return;
 (async()=>{
  if(message.type==='Kolli_RESUME'||message.type==='Kolli_PAGE_READY'){
    if(!Number.isInteger(sender.tab?.id))return {ok:false,message:'Missing the booking site tab.'};
    const flow=await flowGet(sender.tab.id);
    if(!flow)return {ok:true,action:'idle',message:'Kolli Auto Continue is not active.'};
    const r=await flowStep(sender.tab.id);return {ok:true,message:r.reason,action:r.action};
  }
  const tabId=message.type==='Kolli_FILL_ACTIVE'?sender.tab?.id:message.tabId;
  if(!Number.isInteger(tabId))return {ok:false,message:'No active the booking site tab.'};
  if((message.type==='Kolli_FILL'||message.type==='Kolli_AUTOBOOK')&&sender.id!==chrome.runtime.id)return {ok:false,message:'Unauthorized sender.'};
  if(message.type==='Kolli_AUTOBOOK')return await start({tabId,profile:message.profile,proceed:true,auto:true,autoBook:message.autoBook});
  let profile=message.profile;
  if(message.type==='Kolli_FILL_ACTIVE'){
    profile=await bestProfile(sender.tab?.url||'');
  }
  return await start({tabId,profile,proceed:message.type==='Kolli_FILL'?!!message.proceed:false});
 })().then(reply,e=>reply({ok:false,message:String(e.message||e)}));return true;
});
// When the official portal navigates to another document, resume the short-lived explicit flow.
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
 if(change.status==='complete'&&allowed(tab.url||'')){
   (async()=>{const flow=await flowGet(tabId);if(!flow)return;await flowStep(tabId);})().catch(()=>{});
 }else if(change.url&&!allowed(change.url))flowStop(tabId).catch(()=>{});
});
chrome.tabs.onRemoved.addListener(tabId=>{flowStop(tabId).catch(()=>{});chrome.storage.session.remove(groupKey(tabId)).catch(()=>{});});
if(chrome.debugger?.onDetach?.addListener){
 chrome.debugger.onDetach.addListener((source,reason)=>{
  if(!Number.isInteger(source?.tabId)||!debuggerTabs.has(source.tabId))return;
  debuggerTabs.delete(source.tabId);
  flowGet(source.tabId).then(flow=>{if(flow?.auto)return endFlow(source.tabId,`Browser debugger disconnected (${reason||'detached'}). Auto Book stopped.`);}).catch(()=>{});
 });
}
chrome.commands.onCommand.addListener(async(command,tab)=>{
 if(command!=='fill-page'||!tab?.id)return;
 try{const p=await bestProfile(tab.url||'');if(p)await start({tabId:tab.id,profile:p,proceed:false});}catch(e){console.error('Kolli keyboard fill:',e);}
});
