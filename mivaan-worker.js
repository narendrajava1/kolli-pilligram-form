/* Single Mivaan service worker: one profile storage key, two internal field matchers, one guarded flow. */
import { fillPage } from './govinda/filler.js';
import { pageMode } from './govinda/shared.js';
import { fillBookingForm } from './mivaan-legacy-engine.js';
import { clickMivaanStep } from './mivaan-flow-step.js';
import { acquire, release } from './fill-lock.js';

const allowed=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h));}catch{return false;}};
const cap=mode=>({darshan:6,srivani:4,arjitha:4,accommodation:2,pld:2,agp:2,seva:1,group:15}[mode]||6);
const stateKey=tabId=>'mivaan-flow-'+tabId;
const groupKey=tabId=>'mivaan-group-'+tabId;
const runLocks=new Set();
const timestamp=()=>Date.now();
const toPeople=p=>(p.pilgrims||[]).filter(x=>x&&[x.name,x.age,x.idNumber].some(y=>String(y??'').trim())).slice(0,cap(p.serviceType)).map((x,i)=>({
 ...x, id:String(i+1),age:x.age===''?null:Number.parseInt(x.age,10)||null,
 idType:/passport/i.test(x.idType||'')?'Passport':/aadhaar/i.test(x.idType||'')?'Aadhaar':x.idType,
 idNumber:String(x.idNumber??'').trim(),languages:typeof x.languages==='string'?x.languages.split(/[;,]/).map(a=>a.trim()).filter(Boolean):x.languages,
 selected:true
}));
const contact=p=>({email:p.email||'',mobile:p.mobile||'',city:p.city||'',state:p.state||'',country:p.country||'',pincode:p.pin||p.pincode||'',gothram:p.gothram||'',doorNo:p.doorNo||'',street:p.street||'',district:p.district||''});
async function fillMivaan(tabId,profile){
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
 if(filled) return {filled,engine,message:`Filled with Mivaan service-aware autofill.${issues}`};
 engine='fallback';
 try{
   let results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:fillBookingForm,args:[profile,false]});
   filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);
   if(!filled){results=await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:fillBookingForm,args:[profile,false]});filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);}
  if(!filled){
     // Mivaan's fill routine is optimized for forms that mount after route changes.
     // A short retry handles a late React mount without clicking any page controls.
     await new Promise(resolve=>setTimeout(resolve,450));
     results=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:fillBookingForm,args:[profile,false]});
     filled=results.reduce((n,r)=>n+(r.result?.filled||0),0);
   }
 }catch(e){return {filled:0,engine,message:'booking form not detected or page blocked automation. '+String(e.message||'')};}
 return {filled,engine,message:filled?`Filled using Mivaan's Mivaan-compatible fast matcher.`:'No matching pilgrim form was detected. Check the booking type and wait for the form to load.'};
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
 const hasNext=[...document.querySelectorAll('button,input[type="button"],input[type="submit"],a[href],[role="button"]')].some(el=>vis(el)&&!el.disabled&&/^(?:continue|proceed|next|submit|submit details|pay now|pay now & continue|review details|proceed to payment|continue to payment|proceed to review|continue booking)$/i.test(String(el.innerText||el.value||'').replace(/\s+/g,' ').trim()));
 return {review:looksReview&&hasNext&&editable.length===0,editable:editable.length};
}
async function flowGet(tabId){return (await chrome.storage.session.get(stateKey(tabId)))[stateKey(tabId)];}
async function flowSet(tabId,entry){await chrome.storage.session.set({[stateKey(tabId)]:entry});}
async function flowStop(tabId){await chrome.storage.session.remove(stateKey(tabId));}
async function flowStep(tabId){
 if(runLocks.has(tabId))return {action:'hold',reason:'Mivaan is processing this page.'};
 runLocks.add(tabId);
 try{
  const flow=await flowGet(tabId);
  if(!flow)return {action:'stop',reason:'No active Mivaan flow.'};
  if(timestamp()-(flow.begun||flow.started)>900000||timestamp()-flow.started>180000||(flow.steps||0)>=8||(flow.checks||0)>=120){await flowStop(tabId);return {action:'stop',reason:'Mivaan flow reached its time or step limit.'};}
  const tab=await chrome.tabs.get(tabId).catch(()=>null);
  if(!tab||!allowed(tab.url||'')){await flowStop(tabId);return {action:'stop',reason:'Outside the supported booking page.'};}
  // After Submit / Pay Now the flow only waits (max 45 s) for the payment page or a Retry popup.
  if(flow.submitted&&timestamp()-flow.submitted>45000){await flowStop(tabId);chrome.tabs.sendMessage(tabId,{type:'Mivaan_DISARM'}).catch(()=>{});return {action:'stop',reason:'Submitted; waiting period over.'};}
  flow.checks=(flow.checks||0)+1;
  await flowSet(tabId,flow);
  // React can change the entire booking form without changing the page URL.
  // Keep the on-page watcher armed until a payment action or an explicit stop.
  chrome.tabs.sendMessage(tabId,{type:'Mivaan_ARM'}).catch(()=>{});
  const response=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'MAIN',func:clickMivaanStep,args:[{flowId:flow.id,afterSubmit:!!flow.submitted,waitMs:flow.steps===0?1500:750}]}).catch(()=>null);
  if(!response)return {action:'hold',reason:'booking page navigated while continuing; checking after the next page loads.'};
  const r=response[0]?.result||{action:'hold',reason:'No response from booking page.'};
  if(r.action==='manual'){
    // User is choosing date / slot by hand: keep the flow alive (max 15 min) without using up its time or check budget.
    flow.started=timestamp();flow.checks=Math.max(0,(flow.checks||1)-1);
    await flowSet(tabId,flow);
  }else if(r.action==='continue'){
    flow.steps=(flow.steps||0)+1;
    await flowSet(tabId,flow);
  }else if(r.action==='submit'){
    // Submit / Pay Now opens the payment page. Stay armed briefly, only to answer a the booking site Retry popup (max 2).
    flow.submitted=timestamp();
    await flowSet(tabId,flow);
  }else if(r.action==='retry'&&r.signature==='validation'){
    // the booking site rejected the form ("validation failures"): the Retry click only dismisses the alert, so re-fill the
    // selected profile before the next Submit. Empty required fields are caught by the audit, not submitted.
    try{
      const prof=await bestProfile(tab.url);
      if(prof&&acquire(tabId)){try{await new Promise(res=>setTimeout(res,600));await fillMivaan(tabId,prof);}finally{release(tabId);}}
    }catch{}
    flow.submitted=timestamp();flow.steps=Math.max(0,(flow.steps||0)-1);
    await flowSet(tabId,flow);
  }else if(r.action==='stop'){
    await flowStop(tabId);
    chrome.tabs.sendMessage(tabId,{type:'Mivaan_DISARM'}).catch(()=>{});
  }
  // No on-page popups: nothing is shown on the booking page.
  return r;
 }finally{runLocks.delete(tabId);}
}

async function start({tabId,profile,proceed}){
 const tab=await chrome.tabs.get(tabId);
 if(!allowed(tab?.url||''))return {ok:false,message:'Open an official the booking site booking page first.'};
 const routeMode=pageMode(tab.url,profile?.serviceType);
 if(routeMode && routeMode!==profile?.serviceType)return {ok:false,message:`This booking page is ${routeMode}, but your selected Mivaan profile is ${profile?.serviceType||'unspecified'}. Choose a matching booking profile.`};
 if(!profile||!Array.isArray(profile.pilgrims))return {ok:false,message:'Invalid Mivaan profile.'};
 const badId=profile.pilgrims.findIndex(g=>/aadhaar/i.test(g?.idType||'') && String(g?.idNumber||'').trim() && !/^\d{12}$/.test(String(g.idNumber).trim()));
 if(badId>=0)return {ok:false,message:`Pilgrim ${badId+1}: Aadhaar number must contain exactly 12 digits.`};
 if(profile.mobile && !/^\d{10}$/.test(String(profile.mobile).trim()))return {ok:false,message:'Mobile number must contain exactly 10 digits.'};
 if(profile.email && !/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$/.test(String(profile.email).trim()))return {ok:false,message:'Email ID format is wrong. Fix it in Profiles & services.'};
 const badAge=profile.pilgrims.findIndex(g=>{const a=String(g?.age??'').trim();return a!==''&&(!/^\d{1,3}$/.test(a)||Number(a)<12||Number(a)>120);});
 if(badAge>=0)return {ok:false,message:`Pilgrim ${badAge+1}: valid age allowed to book is 12 to 120.`};
 const ids=profile.pilgrims.map(g=>String(g?.idNumber||'').replace(/[\s-]/g,'').toUpperCase()).filter(Boolean);
 if(new Set(ids).size!==ids.length)return {ok:false,message:'Two pilgrims have the same ID number. Fix it in Profiles & services.'};
 if(!acquire(tabId))return {ok:false,message:'Mivaan is already filling this tab.'};
 try{
  await flowStop(tabId); // Old flow is never inherited by a fresh user action.
  chrome.tabs.sendMessage(tabId,{type:'Mivaan_DISARM'}).catch(()=>{});
  const r=await fillMivaan(tabId,profile);
  // Arm only after filling: otherwise a page update during autofill could trigger Continue early.
  if(proceed){
   let reviewOnly=false;
   if(r.filled<=0){
    try{const pr=await chrome.scripting.executeScript({target:{tabId,frameIds:[0]},func:reviewPageProbe});reviewOnly=!!pr?.[0]?.result?.review;}catch{}
    if(!reviewOnly)return {ok:false,filled:0,message:'The pilgrim form was not filled, so Auto Continue was not started. '+r.message};
    r.message='Review page detected: nothing left to fill, submitting / paying to go to the payment page.';
   }
   await flowSet(tabId,{id:crypto.randomUUID(),begun:timestamp(),started:timestamp(),steps:0,checks:0});
   chrome.tabs.sendMessage(tabId,{type:'Mivaan_ARM'}).catch(()=>{});
  }
  if(!proceed)return {ok:true,filled:r.filled,message:r.message};
  const next=await flowStep(tabId);
  return {ok:true,filled:r.filled,message:r.message+' '+(next.reason||'Continue enabled.')};
 }finally{release(tabId);}
}

chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(!message||!['Mivaan_FILL','Mivaan_FILL_ACTIVE','Mivaan_RESUME','Mivaan_PAGE_READY'].includes(message.type))return;
 (async()=>{
  if(message.type==='Mivaan_RESUME'||message.type==='Mivaan_PAGE_READY'){
    if(!Number.isInteger(sender.tab?.id))return {ok:false,message:'Missing the booking site tab.'};
    const flow=await flowGet(sender.tab.id);
    if(!flow)return {ok:true,action:'idle',message:'Mivaan Auto Continue is not active.'};
    const r=await flowStep(sender.tab.id);return {ok:true,message:r.reason,action:r.action};
  }
  const tabId=message.type==='Mivaan_FILL_ACTIVE'?sender.tab?.id:message.tabId;
  if(!Number.isInteger(tabId))return {ok:false,message:'No active the booking site tab.'};
  if(message.type==='Mivaan_FILL'&&sender.id!==chrome.runtime.id)return {ok:false,message:'Unauthorized sender.'};
  let profile=message.profile;
  if(message.type==='Mivaan_FILL_ACTIVE'){
    profile=await bestProfile(sender.tab?.url||'');
  }
  return await start({tabId,profile,proceed:message.type==='Mivaan_FILL'?!!message.proceed:false});
 })().then(reply,e=>reply({ok:false,message:String(e.message||e)}));return true;
});
// When the official portal navigates to another document, resume the short-lived explicit flow.
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
 if(change.status==='complete'&&allowed(tab.url||'')){
   (async()=>{const flow=await flowGet(tabId);if(!flow)return;await flowStep(tabId);})().catch(()=>{});
 }else if(change.url&&!allowed(change.url))flowStop(tabId).catch(()=>{});
});
chrome.tabs.onRemoved.addListener(tabId=>{flowStop(tabId).catch(()=>{});chrome.storage.session.remove(groupKey(tabId)).catch(()=>{});});
chrome.commands.onCommand.addListener(async(command,tab)=>{
 if(command!=='fill-page'||!tab?.id)return;
 try{const p=await bestProfile(tab.url||'');if(p)await start({tabId:tab.id,profile:p,proceed:false});}catch(e){console.error('Mivaan keyboard fill:',e);}
});
