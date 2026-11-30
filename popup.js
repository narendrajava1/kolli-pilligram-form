// Mivaan unified popup: one source of profiles. The old Classic/Advanced toggle has been retired.
const $=id=>document.getElementById(id);
const validTtd=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['ttdevasthanams.ap.gov.in','tirupatibalaji.ap.gov.in'].some(h=>u.hostname===h||u.hostname.endsWith('.'+h));}catch{return false;}};
const names={darshan:'Darshan / Special Entry',srivani:'Srivani',arjitha:'Arjitha / Virtual Seva',accommodation:'Accommodation',pld:'Senior Citizen',agp:'Angapradakshinam',seva:'Srivari Seva',group:'Group Srivari Seva'};
const blank=()=>({name:'',age:'',gender:'',idType:'Aadhaar Card',idNumber:''});
const fallback={name:'Mivaan',serviceType:'darshan',pilgrims:[blank()]};
let profiles=[];let tabUrl='';let busy=false;let lastNote='';
// Same the booking site route rules as the worker (govinda/shared.js pageMode): which booking type does this page belong to?
function pageType(url,current){
 if(!validTtd(url))return null;const u=new URL(url),p=u.pathname;
 if(p==='/pilgrim-details')return u.searchParams.get('from')==='sed'?'darshan':null;
 if(p.startsWith('/spat/'))return 'darshan';
 if(/^\/(arjitha-seva|virtual-seva|seva-dip)\//.test(p))return 'arjitha';
 if(p.startsWith('/accommodation/'))return 'accommodation';
 if(p.startsWith('/pld/'))return 'pld';
 if(p.startsWith('/agp/')||p.startsWith('/apd/'))return 'agp';
 if(p.startsWith('/srivari-seva/'))return current==='seva'||current==='group'?current:'seva';
 return null;
}
const pageKind=()=>pageType(tabUrl,'');
const fits=p=>{const m=pageType(tabUrl,p?.serviceType);return !m||m===p?.serviceType;};
const count=p=>(p?.pilgrims||[]).filter(g=>g.name||g.idNumber).length;
const typeName=p=>names[p?.serviceType]||'Darshan / Special Entry';
const sel=()=>Math.max(0,Number($('profile').value)||0);

function status(message,error=false){$('result').textContent=message;$('result').classList.toggle('error',error);}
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
 $('fillContinue').disabled=busy||block;$('fillOnly').disabled=busy||block;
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
 buildOptions(idx);refresh();
}
$('profile').addEventListener('change',async()=>{lastNote='';refresh();await remember(sel());});
async function fill(proceed){const i=sel();const profile=profiles[i];if(!profile)return status('Select an Mivaan profile.',true);
 if(!fits(profile))return status(`This page is ${names[pageKind()]}, but “${profile.name||'this profile'}” is for ${typeName(profile)}. Choose a profile for ${names[pageKind()]}.`,true);
 const missing=(profile.pilgrims||[]).findIndex(p=>(p.name||p.idNumber)&&(!p.name||!p.age||!p.gender));if(missing>=0)return status(`Pilgrim ${missing+1}: enter name, age and gender in Profiles first.`,true);
 const aadhaar=(profile.pilgrims||[]).findIndex(p=>/aadhaar/i.test(p.idType||'')&&p.idNumber&&!/^\d{12}$/.test(String(p.idNumber).trim()));if(aadhaar>=0)return status(`Pilgrim ${aadhaar+1}: Aadhaar needs exactly 12 digits.`,true);
 const mobile=String(profile.mobile||'').trim();if(mobile&&!/^\d{10}$/.test(mobile))return status('Mobile number must contain exactly 10 digits.',true);
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!validTtd(tab.url))return status('Open a supported booking page before filling.',true);
 await remember(i);status('Filling selected profile. Checking booking form…');busy=true;refresh();
 try{const r=await chrome.runtime.sendMessage({type:'Mivaan_FILL',tabId:tab.id,profile,proceed});status(r?.ok?`${r.message||'Mivaan completed.'}${r.filled?` Filled ${r.filled} pilgrim/field entries.`:''}`:r?.message||'Unable to fill this page.',!r?.ok);
  // Success: get out of the way so the booking page is visible. Errors stay open so the message can be read.
  if(r?.ok){setTimeout(()=>window.close(),300);return;}}catch(e){status(e.message||'Mivaan failed to contact the page.',true);}finally{busy=false;refresh();}
}
$('fillOnly').onclick=()=>fill(false);$('fillContinue').onclick=()=>fill(true);
$('profiles').onclick=()=>chrome.runtime.openOptionsPage();
$('quickImport').onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL('options.html#importPanel')});
init().catch(e=>status(`Could not load profiles: ${e.message}`,true));