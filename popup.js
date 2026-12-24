// Kolli unified popup: one source of profiles. The old Classic/Advanced toggle has been retired.
const $=id=>document.getElementById(id);
const validTtd=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h));}catch{return false;}};
const names={darshan:'Darshan / Special Entry',spat:'Special Entry Darshan (Sri PAT)',srivani:'Srivani',arjitha:'Arjitha / Virtual Seva',accommodation:'Accommodation',pld:'Senior Citizen',agp:'Angapradakshinam',seva:'Srivari Seva',group:'Group Srivari Seva'};
const blank=()=>({name:'',age:'',gender:'',idType:'Aadhaar Card',idNumber:''});
const fallback={name:'Kolli',serviceType:'darshan',pilgrims:[blank()]};
let profiles=[];let tabUrl='';let busy=false;let lastNote='';
// Same the booking site route rules as the worker (govinda/shared.js pageMode): which booking type does this page belong to?
function pageType(url,current){
 if(!validTtd(url))return null;const u=new URL(url),p=u.pathname;
 if(p==='/pilgrim-details'){const from=u.searchParams.get('from');if(from==='sed'||from==='spat')return current==='spat'?'spat':'darshan';return null;}
 if(p==='/slot-booking'||p==='/slot-booking/')return current==='spat'?'spat':'darshan';
 if(p.startsWith('/spat/'))return current==='darshan'||current==='spat'?current:'spat';
 if(p.startsWith('/ssdpat/'))return current==='spat'?'spat':'darshan';
 if(/^\/(arjitha-seva|virtual-seva|seva-dip)\//.test(p))return 'arjitha';
 if(p.startsWith('/accommodation/'))return 'accommodation';
 if(p.startsWith('/pld/'))return 'pld';
 if(p.startsWith('/agp/')||p.startsWith('/apd/'))return 'agp';
 if(p.startsWith('/srivari-seva/'))return current==='seva'||current==='group'?current:'seva';
 return null;
}
const pageKind=()=>pageType(tabUrl,'');
const tabPath=()=>{try{return new URL(tabUrl).pathname;}catch{return '';}};
const fits=p=>{const m=pageType(tabUrl,p?.serviceType);if(!m||m===p?.serviceType)return true;if((p?.serviceType==='spat'&&m==='darshan')||(p?.serviceType==='darshan'&&m==='spat'))return true;return p?.serviceType==='srivani'&&m==='darshan'&&tabPath()==='/slot-booking';};
const count=p=>(p?.pilgrims||[]).filter(g=>String(g?.name||'').trim()&&String(g?.age||'').trim()&&String(g?.gender||'').trim()).length;
const typeName=p=>names[p?.serviceType]||'Darshan / Special Entry';
const sel=()=>Math.max(0,Number($('profile').value)||0);
const isAccommodationTab=()=>{try{const p=new URL(tabUrl).pathname;return /accommodation/i.test(p)||/slot-booking-acc/i.test(p);}catch{return false;}};
const autoMode=p=>{
 if(p?.serviceType==='accommodation'||isAccommodationTab())return 'accommodation';
 const path=tabPath();
 if(/^\/virtual-seva\/darshan-slot-booking\/?$/i.test(path))return 'vdarshan';
 if(/^\/spat\//i.test(path)||p?.serviceType==='spat')return 'spat';
 if(/^\/(?:agp|apd)\//i.test(path)||p?.serviceType==='agp')return 'agp';
 if(/^\/(?:arjitha-seva|virtual-seva|seva-dip)\//i.test(path)||p?.serviceType==='arjitha')return 'arjitha';
 if(/^\/srivari-seva\//i.test(path))return p?.serviceType==='group'?'group':'seva';
 if(p?.serviceType==='seva'||p?.serviceType==='group')return p.serviceType;
 if(p?.serviceType==='pld'||/^\/pld\//i.test(path))return 'pld';
 return 'darshan';
};

function status(message,error=false){$('result').textContent=message;$('result').classList.toggle('error',error);}
function profileProblem(profile){
 if(!profile)return 'Select an Kolli profile.';
 if(!fits(profile))return `This page is ${names[pageKind()]}, but “${profile.name||'this profile'}” is for ${typeName(profile)}. Choose a profile for ${names[pageKind()]}.`;
 const missing=(profile.pilgrims||[]).findIndex(p=>(p.name||p.idNumber)&&(!p.name||!p.age||!p.gender));if(missing>=0)return `Pilgrim ${missing+1}: enter name, age and gender in Profiles first.`;
 const aadhaar=(profile.pilgrims||[]).findIndex(p=>/aadhaar/i.test(p.idType||'')&&p.idNumber&&!/^\d{12}$/.test(String(p.idNumber).trim()));if(aadhaar>=0)return `Pilgrim ${aadhaar+1}: Aadhaar needs exactly 12 digits.`;
 const mobile=String(profile.mobile||'').trim();if(mobile&&!/^\d{10}$/.test(mobile))return 'Mobile number must contain exactly 10 digits.';
 return '';
}
function readAutoFields(){
 return {date:$('autoDate').value,time:$('autoTime').value.trim(),location:$('autoLocation').value.trim(),checkIn:$('autoCheckIn').value.trim(),room:$('autoRoom').value.trim(),temple:$('autoTemple').value.trim(),seva:$('autoSeva').value.trim(),sevaState:$('autoState').value.trim(),sevaLocation:$('autoSevaLocation').value.trim(),sevaName:$('autoSevaName').value.trim(),sevaType:$('autoSevaType').value.trim(),pickFirst:$('autoPickFirst').checked,acceptTerms:$('autoAcceptTerms').checked};
}
function renderAutoFields(profile){
 const a=profile?.autoBook||{};
 const mode=autoMode(profile);
 $('autoDate').value=a.date||'';
 if(window.KolliAutoOptions){
  window.KolliAutoOptions.fillTimes($('autoTime'),mode,a.time||'');
 }else{
  const timeSel=$('autoTime')||document.getElementById('autoTime');
  if(timeSel){
   timeSel.replaceChildren();
   const addTime=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;timeSel.append(o);};
   addTime('','First available');
   if(a.time)addTime(a.time,a.time);
   timeSel.value=a.time||'';
  }
 }
 $('autoTemple').value=a.temple||'';
 $('autoSeva').value=a.seva||'';
 $('autoState').value=a.sevaState||'';
 $('autoSevaLocation').value=a.sevaLocation||'';
 $('autoSevaName').value=a.sevaName||'';
 $('autoSevaType').value=a.sevaType||'';
 if(window.KolliAutoOptions){
  window.KolliAutoOptions.fillLocations($('autoLocation'),a.location||'',mode==='agp'?'agp':'accommodation');
  window.KolliAutoOptions.fillCheckIns($('autoLocation'),$('autoCheckIn'),a.checkIn||'');
  window.KolliAutoOptions.fillRooms($('autoLocation'),$('autoRoom'),a.room||'');
 }else{
  $('autoLocation').value=a.location||'';
  $('autoCheckIn').value=a.checkIn||'';
  $('autoRoom').value=a.room||'';
 }
 $('autoPickFirst').checked=a.pickFirst!==false;
 $('autoAcceptTerms').checked=!!a.acceptTerms;
 $('autoTimeWrap').hidden=mode==='accommodation'||mode==='seva'||mode==='group';
 $('autoLocationWrap').hidden=!(mode==='accommodation'||mode==='agp');
 $('autoCheckInWrap').hidden=mode!=='accommodation';
 $('autoRoomWrap').hidden=mode!=='accommodation';
 $('autoTempleWrap').hidden=mode!=='arjitha';
 $('autoSevaWrap').hidden=mode!=='arjitha';
 $('autoStateWrap').hidden=!(mode==='seva'||mode==='group');
 $('autoSevaLocationWrap').hidden=!(mode==='seva'||mode==='group');
 $('autoSevaNameWrap').hidden=!(mode==='seva'||mode==='group');
 $('autoSevaTypeWrap').hidden=!(mode==='seva'||mode==='group');
 $('autoTermsWrap').hidden=false;
 const locLabel=$('autoLocation').closest('label')?.querySelector('span');
 if(locLabel)locLabel.textContent=mode==='agp'?'AGP city':'Location';
 const dateLabel=$('autoDate').closest('label')?.querySelector('span');
 if(dateLabel)dateLabel.textContent=mode==='accommodation'?'Check-in date':'Booking date';
 const timeLabel=$('autoTime').closest('label')?.querySelector('span');
 if(timeLabel)timeLabel.textContent=mode==='pld'?'Preferred time slot (Senior Citizen)':mode==='agp'?'Preferred time slot (AGP)':mode==='arjitha'?'Preferred seva time slot':mode==='vdarshan'?'Preferred Virtual Darshan time slot':mode==='spat'?'Preferred Sri PAT darshan time slot':'Preferred darshan time slot';
 const checkInLabel=$('autoCheckIn').closest('label')?.querySelector('span');
 if(checkInLabel)checkInLabel.textContent='Check-in time slot';
}
async function saveAuto(){
 const i=sel(),p=profiles[i];if(!p)return;
 const ab=readAutoFields();p.autoBook=ab;
 try{
  const d=await chrome.storage.local.get({profiles:[]});
  if(Array.isArray(d.profiles)&&d.profiles[i]){d.profiles[i].autoBook=ab;await chrome.storage.local.set({profiles:d.profiles});}
 }catch{}
}
function buildOptions(selectedIdx){
 const sel_=$('profile');sel_.replaceChildren();
 const add=(parent,p,i,withType,disabled)=>{const op=document.createElement('option');op.value=i;op.disabled=!!disabled;
  op.textContent=`${p.name||`Profile ${i+1}`} · ${withType?typeName(p)+' · ':''}${count(p)} pilgrim${count(p)===1?'':'s'}`;parent.append(op);};
 if(pageKind()){
  const good=document.createElement('optgroup');good.label='✔ Matches this page';
  const other=document.createElement('optgroup');other.label='✖ Other booking types (not for this page)';
  profiles.forEach((p,i)=>fits(p)?add(good,p,i,false,false):add(other,p,i,true,true));
  if(good.children.length)sel_.append(good);if(other.children.length)sel_.append(other);
 }else profiles.forEach((p,i)=>add(sel_,p,i,true,false));
 sel_.value=String(selectedIdx);
}
function refresh(){
 const p=profiles[sel()]||profiles[0];const kind=pageKind();const ok=!!p&&fits(p);
 const b=$('pageBanner');b.className='page-banner';b.hidden=false;
 if(!validTtd(tabUrl))b.innerHTML='Open a supported booking page to use Auto Fill.<small>You can still manage profiles below.</small>',b.classList.add('warn');
 else if(!kind)b.innerHTML='Booking page type not detected.<small>Pick the profile that matches the booking you are making.</small>';
 else if(!profiles.some(fits))b.innerHTML=`This page is <b>${names[kind]}</b>, but you have no profile for it.<small>Open “Profiles &amp; Services”, create a profile and set its booking type to ${names[kind]}.</small>`,b.classList.add('warn');
 else{b.innerHTML=`This page: <b>${names[kind]}</b>${lastNote?`<small>${lastNote}</small>`:''}`;b.classList.add('ok');b.hidden=!lastNote;}
 $('bookingLabel').textContent=p?`Selected: ${p.name||'Profile'} • ${typeName(p)} • ${count(p)} pilgrims`:'';
 const block=!ok||!validTtd(tabUrl);
 $('fillContinue').disabled=busy||block;$('fillOnly').disabled=busy||block;$('autoBook').disabled=busy||block;
}
async function remember(i){const d=await chrome.storage.local.get({lastByType:{}});const p=profiles[i];if(p)d.lastByType[p.serviceType]=i;await chrome.storage.local.set({selected:i,lastByType:d.lastByType});}
async function init(){
 const d=await chrome.storage.local.get({profiles:[fallback],selected:0,lastByType:{}});
 profiles=d.profiles?.length?d.profiles:[fallback];
 try{const [tab]=await chrome.tabs.query({active:true,currentWindow:true});tabUrl=tab?.url||'';}catch{tabUrl='';}
 let idx=Math.min(Math.max(0,d.selected||0),profiles.length-1);
 // If the remembered profile is for another booking type, switch to the last-used (or first) profile that matches this page.
 if(pageKind()&&!fits(profiles[idx])){
  const ok=profiles.map((_,i)=>i).filter(i=>fits(profiles[i]));
  if(ok.length){idx=ok.find(i=>d.lastByType?.[profiles[i].serviceType]===i)??ok[0];
   lastNote=`Switched to “${profiles[idx].name||'Profile'}” to match this page.`;await chrome.storage.local.set({selected:idx});}
 }
 buildOptions(idx);renderAutoFields(profiles[idx]);refresh();
}
$('profile').addEventListener('change',async()=>{lastNote='';renderAutoFields(profiles[sel()]);refresh();await remember(sel());});
async function fill(proceed){const i=sel();const profile=profiles[i];if(!profile)return status('Select an Kolli profile.',true);
 if(!fits(profile))return status(`This page is ${names[pageKind()]}, but “${profile.name||'this profile'}” is for ${typeName(profile)}. Choose a profile for ${names[pageKind()]}.`,true);
 const missing=(profile.pilgrims||[]).findIndex(p=>(p.name||p.idNumber)&&(!p.name||!p.age||!p.gender));if(missing>=0)return status(`Pilgrim ${missing+1}: enter name, age and gender in Profiles first.`,true);
 const aadhaar=(profile.pilgrims||[]).findIndex(p=>/aadhaar/i.test(p.idType||'')&&p.idNumber&&!/^\d{12}$/.test(String(p.idNumber).trim()));if(aadhaar>=0)return status(`Pilgrim ${aadhaar+1}: Aadhaar needs exactly 12 digits.`,true);
 const mobile=String(profile.mobile||'').trim();if(mobile&&!/^\d{10}$/.test(mobile))return status('Mobile number must contain exactly 10 digits.',true);
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!validTtd(tab.url))return status('Open a supported booking page before filling.',true);
 await remember(i);status('Filling selected profile. Checking booking form…');busy=true;refresh();
 try{const r=await chrome.runtime.sendMessage({type:'Kolli_FILL',tabId:tab.id,profile,proceed});status(r?.ok?`${r.message||'Kolli completed.'}${r.filled?` Filled ${r.filled} pilgrim/field entries.`:''}`:r?.message||'Unable to fill this page.',!r?.ok);
  // Success: get out of the way so the booking page is visible. Errors stay open so the message can be read.
  if(r?.ok){setTimeout(()=>window.close(),300);return;}}catch(e){status(e.message||'Kolli failed to contact the page.',true);}finally{busy=false;refresh();}
}
async function runAutoBook(){
 const i=sel(),profile=profiles[i];if(!profile)return status('Select an Kolli profile.',true);
 const problem=profileProblem(profile);if(problem)return status(problem,true);
 const autoBook=readAutoFields();
 const mode=autoMode(profile);
 if(mode==='accommodation'||mode==='seva'||mode==='group')autoBook.time='';
 const entered=(profile.pilgrims||[]).filter(p=>String(p?.name||'').trim()&&String(p?.age||'').trim()&&String(p?.gender||'').trim());
 if(!entered.length)return status('Add at least one pilgrim with name, age and gender in Profiles first.',true);
 if(!autoBook.date)return status('Choose the booking date in Auto Book first.',true);
 if(mode==='pld'){
  const ages=entered.map(p=>Number.parseInt(p.age,10)).filter(Number.isFinite);
  if(!ages.some(a=>a>=65))return status('Senior Citizen Auto Book needs a pilgrim aged 65 or older.',true);
 }
 busy=true;refresh();status('Starting Auto Book…');
 try{
  await saveAuto();
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!validTtd(tab.url))return status('Open a supported booking page before Auto Book.',true);
  await remember(i);
  status('Auto Book is choosing date, slot and room, then moving to the payment page…');
  const r=await chrome.runtime.sendMessage({type:'Kolli_AUTOBOOK',tabId:tab.id,profile:{...profile,autoBook},autoBook});
  status(r?.ok?`${r.message||'Auto Book started.'}${r.filled?` Filled ${r.filled} pilgrim/field entries.`:''}`:r?.message||'Auto Book could not start.',!r?.ok);
  if(r?.ok){setTimeout(()=>window.close(),500);return;}
 }catch(e){status(e.message||'Kolli failed to contact the page.',true);}finally{busy=false;refresh();}
}
$('fillOnly').onclick=()=>fill(false);$('fillContinue').onclick=()=>fill(true);$('autoBook').onclick=runAutoBook;
$('autoLocation').addEventListener('change',()=>{
 const mode=autoMode(profiles[sel()]);
 if(window.KolliAutoOptions&&mode==='accommodation'){
  const a=window.KolliAutoOptions,cur=$('autoCheckIn').value,ok=a.checkInsFor($('autoLocation').value).some(v=>v.trim().toLowerCase()===cur.trim().toLowerCase());
  a.fillCheckIns($('autoLocation'),$('autoCheckIn'),ok?cur:'');
  a.fillRooms($('autoLocation'),$('autoRoom'),$('autoRoom').value,false);
 }
 saveAuto();
});
$('autoRoom').addEventListener('change',()=>{
 if(window.KolliAutoOptions&&autoMode(profiles[sel()])==='accommodation'&&!$('autoLocation').value&&$('autoRoom').value){
  const a=window.KolliAutoOptions,target=a.locationForRoom($('autoRoom').value);
  if(target){
   a.fillLocations($('autoLocation'),target,'accommodation');
   a.fillRooms($('autoLocation'),$('autoRoom'),$('autoRoom').value,false);
   const cur=$('autoCheckIn').value,ok=a.checkInsFor($('autoLocation').value).some(v=>v.trim().toLowerCase()===cur.trim().toLowerCase());
   a.fillCheckIns($('autoLocation'),$('autoCheckIn'),ok?cur:'');
  }
 }
 saveAuto();
});
['autoDate','autoTime','autoTemple','autoSeva','autoState','autoSevaLocation','autoSevaName','autoSevaType','autoCheckIn','autoPickFirst','autoAcceptTerms'].forEach(id=>$(id).addEventListener('change',saveAuto));
$('profiles').onclick=()=>chrome.runtime.openOptionsPage();
$('quickImport').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('options.html#importPanel')});
init().catch(e=>status(`Could not load profiles: ${e.message}`,true));