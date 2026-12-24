import {parseImportFile,mergeImported,serviceMode} from './importer.js';
const capacity=mode=>({darshan:6,spat:6,srivani:4,arjitha:4,accommodation:2,pld:2,agp:2,seva:1,group:15}[mode]||6);
const SVC={darshan:'Darshan / Special Entry',spat:'Special Entry Darshan (Sri PAT)',srivani:'Srivani',arjitha:'Arjitha / Virtual Seva',accommodation:'Accommodation',pld:'Senior Citizen',agp:'Angapradakshinam',seva:'Srivari Seva',group:'Group Srivari Seva'};
const blank=()=>({name:'',age:'',gender:'',idType:'Aadhaar Card',idNumber:''});
let data={profiles:[],selected:0};
const $=id=>document.getElementById(id);
const extraText=(g,i,key,label)=>`<label>${label}<input data-i="${i}" data-k="${key}" value="${esc(g[key]||'')}"></label>`;
const extraSelect=(g,i,key,label,choices)=>`<label>${label}<select data-i="${i}" data-k="${key}">${choices.map(o=>`<option value="${esc(o)}" ${g[key]===o?'selected':''}>${esc(o||'—')}</option>`).join('')}</select></label>`;
function serviceExtras(g,i,type){
 if(type==='pld')return `<details class="mivaan-extras" open><summary>Senior Citizen document (uploaded automatically on Fill)</summary><div class="mivaan-attachments"><label>Age proof document (Aadhaar / ID) <small>PDF, JPG or PNG, below 1 MB</small> <input type="file" data-file="document" data-i="${i}" accept=".pdf,image/jpeg,image/png" /></label><small>${g.document?.name?esc(g.document.name)+' saved':'Not selected'}</small>${g.document?.name?`<button type="button" data-delete-file="document" data-i="${i}">Remove</button>`:''}</div></details>`;
 if(!['seva','group','srivani','arjitha','accommodation'].includes(type))return '';
 const seva=['seva','group'].includes(type);
 const fields=seva?[
  extraSelect(g,i,'bloodGroup','Blood group',['','A+','A-','B+','B-','AB+','AB-','O+','O-']),
  extraText(g,i,'languages','Languages (comma-separated)'),extraText(g,i,'qualification','Qualification'),
  extraSelect(g,i,'employment','Employment',['','Employed','Self-employed','Business','Retired','Student','Homemaker','Unemployed']),
  extraText(g,i,'designation','Designation'),extraText(g,i,'specialization','Specialization'),
  extraText(g,i,'doorNo','Door / house number'),extraText(g,i,'street','Street / locality'),extraText(g,i,'district','District'),
  extraText(g,i,'ref1Name','Reference 1 name'),extraText(g,i,'ref1Phone','Reference 1 phone'),
  extraText(g,i,'ref2Name','Reference 2 name'),extraText(g,i,'ref2Phone','Reference 2 phone')
 ]:[extraText(g,i,'dob','Date of birth (YYYY-MM-DD)'),extraText(g,i,'passportExpiry','Passport expiry (YYYY-MM-DD)'),extraText(g,i,'visaNumber','Visa number')];
 const files=seva?`<div class="mivaan-attachments"><label>Sevak photo <input type="file" data-file="photo" data-i="${i}" accept="image/jpeg,image/png" /></label><small>${g.photo?.name?esc(g.photo.name)+' saved':'Not selected'}</small>${g.photo?.name?`<button type="button" data-delete-file="photo" data-i="${i}">Remove</button>`:''}<label>Supporting document <input type="file" data-file="document" data-i="${i}" accept=".pdf,image/jpeg,image/png" /></label><small>${g.document?.name?esc(g.document.name)+' saved':'Not selected'}</small>${g.document?.name?`<button type="button" data-delete-file="document" data-i="${i}">Remove</button>`:''}</div>`:'';
 return `<details class="mivaan-extras"><summary>${seva?'Srivari Seva fields & attachments':'Additional booking details'}</summary><div class="pilgrim-grid">${fields.join('')}</div>${files}</details>`;
}

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function init(){
  data=await chrome.storage.local.get({
    profiles:[{name:'Kolli',serviceType:'darshan',email:'',mobile:'',city:'',state:'',country:'India',pin:'',gothram:'',pilgrims:[blank()]}],
    selected:0
  });
  if(!Array.isArray(data.profiles)) data.profiles=[];
  if(!Number.isInteger(data.selected)) data.selected=0;
  render();
}

function render(){
  if(!data.profiles.length){
    data.profiles=[{name:'Profile 1',serviceType:'darshan',email:'',mobile:'',city:'',state:'',country:'India',pin:'',gothram:'',pilgrims:[blank()]}];
    data.selected=0;
  }
  data.selected=Math.max(0,Math.min(data.selected,data.profiles.length-1));
  const p=data.profiles[data.selected]||data.profiles[0];

  const profileSelect=$('profileName');
  profileSelect.innerHTML=data.profiles.map((x,i)=>{
    const name=String(x.name||`Profile ${i+1}`);
    return `<option value="${i}">${esc(name)} · ${esc(SVC[serviceMode(x.serviceType)]||'')}</option>`;
  }).join('');
  profileSelect.value=String(data.selected);
  $('profileNameEdit').value=p.name||`Profile ${data.selected+1}`;

  $('serviceType').value=serviceMode(p.serviceType);
  $('gothram').value=p.gothram||'';
  $('email').value=p.email||'';
  $('mobile').value=p.mobile||'';
  $('city').value=p.city||'';
  $('state').value=p.state||'';
  $('country').value=p.country||'';
  $('pin').value=p.pin||'';
  const ab=p.autoBook||{};
  $('autoDate').value=ab.date||'';
  $('autoTemple').value=ab.temple||'';
  $('autoSeva').value=ab.seva||'';
  $('autoState').value=ab.sevaState||'';
  $('autoSevaLocation').value=ab.sevaLocation||'';
  $('autoSevaName').value=ab.sevaName||'';
  $('autoSevaType').value=ab.sevaType||'';
  const autoType=serviceMode(p.serviceType);
  if(window.KolliAutoOptions){
    window.KolliAutoOptions.fillTimes($('autoTime'),autoType,ab.time||'');
    window.KolliAutoOptions.fillLocations($('autoLocation'),ab.location||'',autoType==='agp'?'agp':'accommodation');
    window.KolliAutoOptions.fillCheckIns($('autoLocation'),$('autoCheckIn'),ab.checkIn||'');
    window.KolliAutoOptions.fillRooms($('autoLocation'),$('autoRoom'),ab.room||'');
  }else{
    const timeSel=$('autoTime');
    if(timeSel){
      timeSel.replaceChildren();
      const addTime=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;timeSel.append(o);};
      addTime('','First available');
      if(ab.time)addTime(ab.time,ab.time);
      timeSel.value=ab.time||'';
    }
    $('autoLocation').value=ab.location||'';
    $('autoCheckIn').value=ab.checkIn||'';
    $('autoRoom').value=ab.room||'';
  }
  $('autoPickFirst').checked=ab.pickFirst!==false;
  $('autoAcceptTerms').checked=!!ab.acceptTerms;
  const accType=autoType==='accommodation';
  $('autoTimeWrap').hidden=autoType==='accommodation'||autoType==='seva'||autoType==='group';
  $('autoLocationWrap').hidden=!(accType||autoType==='agp');
  $('autoCheckInWrap').hidden=!accType;
  $('autoRoomWrap').hidden=!accType;
  $('autoTempleWrap').hidden=autoType!=='arjitha';
  $('autoSevaWrap').hidden=autoType!=='arjitha';
  $('autoStateWrap').hidden=!(autoType==='seva'||autoType==='group');
  $('autoSevaLocationWrap').hidden=!(autoType==='seva'||autoType==='group');
  $('autoSevaNameWrap').hidden=!(autoType==='seva'||autoType==='group');
  $('autoSevaTypeWrap').hidden=!(autoType==='seva'||autoType==='group');
  renderTiles();
  $('count').textContent=p.pilgrims?.length||0;
  $('maxCount').textContent=capacity(p.serviceType);
  $('pilgrims').innerHTML=(p.pilgrims||[]).map((g,i)=>`<div class="pilgrim"><div class="pilgrim-title"><span>Pilgrim ${i+1}</span><button type="button" class="remove-pilgrim" data-remove="${i}" ${((p.pilgrims||[]).length<=1)?'disabled':''}>Remove</button></div><div class="pilgrim-grid"><label>Full name<input data-i="${i}" data-k="name" value="${esc(g.name)}"></label><label>Age<input data-i="${i}" data-k="age" value="${esc(g.age)}"></label><label>Gender<select data-i="${i}" data-k="gender"><option value="">—</option><option ${g.gender==='Male'?'selected':''}>Male</option><option ${g.gender==='Female'?'selected':''}>Female</option><option ${g.gender==='Transgender'?'selected':''}>Transgender</option></select></label><label>Photo ID proof<select data-i="${i}" data-k="idType"><option ${g.idType==='Aadhaar Card'?'selected':''}>Aadhaar Card</option><option ${g.idType==='Passport'?'selected':''}>Passport</option><option ${g.idType==='Driving Licence'?'selected':''}>Driving Licence</option><option ${g.idType==='Voter ID'?'selected':''}>Voter ID</option></select></label><label class="full">Photo ID number<input data-i="${i}" data-k="idNumber" value="${esc(g.idNumber)}"></label></div>${serviceExtras(g,i,p.serviceType)}<button type="button" class="add-pilgrim-after" data-add-after="${i}">+ Add pilgrim</button></div>`).join('');
  try{showLive();}catch{}
}

function current(){
  const p=data.profiles[data.selected];
  if(!p) return null;
  p.serviceType=$('serviceType').value;
  p.gothram=$('gothram').value.trim();
  p.email=$('email').value.trim();
  p.mobile=$('mobile').value.trim();
  p.city=$('city').value.trim();
  p.state=$('state').value.trim();
  p.country=$('country').value.trim();
  p.pin=$('pin').value.trim();
  p.autoBook={date:$('autoDate').value,time:$('autoTime').value.trim(),location:$('autoLocation').value.trim(),checkIn:$('autoCheckIn').value.trim(),room:$('autoRoom').value.trim(),temple:$('autoTemple').value.trim(),seva:$('autoSeva').value.trim(),sevaState:$('autoState').value.trim(),sevaLocation:$('autoSevaLocation').value.trim(),sevaName:$('autoSevaName').value.trim(),sevaType:$('autoSevaType').value.trim(),pickFirst:$('autoPickFirst').checked,acceptTerms:$('autoAcceptTerms').checked};
  if(!Array.isArray(p.pilgrims)) p.pilgrims=[blank()];
  document.querySelectorAll('#pilgrims [data-i][data-k]').forEach(e=>{
    const i=Number(e.dataset.i);
    if(!p.pilgrims[i]) p.pilgrims[i]=blank();
    p.pilgrims[i][e.dataset.k]=e.value;
  });
  return p;
}


const EMAIL_RE=/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$/;
const normId=g=>String(g?.idNumber||'').replace(/[\s-]/g,'').toUpperCase();
// Every rule returns {msg,i,k}: i/k point at the pilgrim input to highlight (k 'email'/'mobile' = top-level field).
function profileErrors(p, others=[]){
  const out=[];
  if(!p) return out;
  const email=String(p.email||'').trim();
  if(email!=='' && !EMAIL_RE.test(email)) out.push({msg:'Email ID format is wrong. Use a format like name@example.com.',k:'email'});
  const mobile=String(p.mobile||'').trim();
  if(mobile!=='' && !/^\d{10}$/.test(mobile)) out.push({msg:'Mobile number must be exactly 10 digits.',k:'mobile'});
  const ps=p.pilgrims||[];
  ps.forEach((g,i)=>{
    const n=i+1, age=String(g?.age??'').trim();
    if(age!=='' && (!/^\d{1,3}$/.test(age) || Number(age)<12 || Number(age)>120))
      out.push({msg:`Pilgrim ${n}: valid age allowed to book is 12 to 120.`,i,k:'age'});
    const id=String(g?.idNumber||'').trim();
    if(String(g?.idType||'').trim().toLowerCase()==='aadhaar card' && id!==''){
      const digits=id.replace(/[\s-]/g,'');
      if(!/^\d+$/.test(digits)) out.push({msg:`Pilgrim ${n}: Aadhaar number must contain digits only.`,i,k:'idNumber'});
      else if(digits.length>12) out.push({msg:`Pilgrim ${n}: Aadhaar number has more than 12 digits. It must be exactly 12 digits.`,i,k:'idNumber'});
      else if(digits.length<12) out.push({msg:`Pilgrim ${n}: Aadhaar number must be exactly 12 digits.`,i,k:'idNumber'});
    }
  });
  const seenId=new Map(), seenPerson=new Map();
  ps.forEach((g,i)=>{
    const n=i+1, id=normId(g);
    if(id!==''){
      if(seenId.has(id)) out.push({msg:`Pilgrim ${n} has the same ID number as Pilgrim ${seenId.get(id)}. Each pilgrim needs a different ID number.`,i,k:'idNumber'});
      else seenId.set(id,n);
    }
    const key=[String(g?.name||'').trim().toLowerCase().replace(/\s+/g,' '),String(g?.age||'').trim(),String(g?.gender||'')].join('|');
    if(String(g?.name||'').trim()!==''){
      if(seenPerson.has(key)) out.push({msg:`Pilgrim ${n} has the same details as Pilgrim ${seenPerson.get(key)}. The same pilgrim cannot be added twice.`,i,k:'name'});
      else seenPerson.set(key,n);
    }
  });
  // Same person / same ID already saved in ANOTHER profile of the same booking type.
  others.forEach(o=>{
    ps.forEach((g,i)=>{
      const id=normId(g), nm=String(g?.name||'').trim().toLowerCase().replace(/\s+/g,' ');
      (o.pilgrims||[]).forEach(og=>{
        const oid=normId(og), onm=String(og?.name||'').trim().toLowerCase().replace(/\s+/g,' ');
        if(id!=='' && id===oid) out.push({msg:`Pilgrim ${i+1}: this ID number is already saved in profile "${o.name||'another profile'}".`,i,k:'idNumber'});
        else if(nm!=='' && nm===onm && String(g?.age||'').trim()===String(og?.age||'').trim() && String(g?.gender||'')===String(og?.gender||''))
          out.push({msg:`Pilgrim ${i+1}: the same pilgrim is already saved in profile "${o.name||'another profile'}".`,i,k:'name'});
      });
    });
  });
  return out;
}
const otherProfiles=p=>(data?.profiles||[]).filter(x=>x!==p && String(x.serviceType||'')===String(p?.serviceType||''));
const errorList=p=>profileErrors(p,otherProfiles(p));
function aadhaarError(p){return errorList(p).map(x=>x.msg)[0]||'';}
function mobileError(){return '';}
function showLive(){
  const box=$('liveErrors');if(!box)return;
  let p=data?.profiles?.[data.selected];
  try{ p=current()||p; }catch{}
  document.querySelectorAll('.bad').forEach(e=>e.classList.remove('bad'));
  document.querySelectorAll('.field-err').forEach(e=>e.remove());
  if(!p){box.hidden=true;return;}
  const errs=errorList(p);
  box.replaceChildren();
  box.hidden=true;
  errs.forEach(x=>{
    const el=x.i===undefined?$(x.k):document.querySelector(`#pilgrims [data-i="${x.i}"][data-k="${x.k}"]`);
    if(el){
      el.classList.add('bad');
      let s=el.parentElement.querySelector(':scope > .field-err');
      if(!s){s=document.createElement('small');s.className='field-err';el.after(s);}
      {const m=x.msg.replace(/^Pilgrim \d+:\s*/,'');s.textContent=(s.textContent?s.textContent+' ':'')+m.charAt(0).toUpperCase()+m.slice(1);}
    }
  });
}
function showAadhaarValidation(){
  const p=current();
  const errs=errorList(p).map(x=>x.msg);
  if(errs.length){ showLive(); alert(errs.slice(0,4).join('\n')); return false; }
  return true;
}

function hasDetails(p){
  if(!p) return false;
  const general=[p.email,p.mobile,p.city,p.state,p.pin].some(v=>String(v||'').trim()!=='');
  const pilgrim=(p.pilgrims||[]).some(g=>[g.name,g.age,g.gender,g.idNumber].some(v=>String(v||'').trim()!==''));
  return general||pilgrim;
}

$('profileName').onchange=()=>{
  const next=Number($('profileName').value);
  if(!Number.isInteger(next) || next<0 || next>=data.profiles.length) return;
  current();
  data.selected=next;
  render();
};

$('profileNameEdit').oninput=()=>{
  const p=data.profiles[data.selected];
  if(!p) return;
  p.name=$('profileNameEdit').value;
  const opt=$('profileName').options[data.selected];
  if(opt) opt.textContent=(p.name || `Profile ${data.selected+1}`)+' · '+(SVC[serviceMode(p.serviceType)]||'');
  renderTiles();
};

async function saveProfile(){
  const p=current();
  if(!p || !hasDetails(p)){
    alert('Please enter at least one profile detail before saving.');
    return;
  }
  const errs=errorList(p).map(x=>x.msg);
  if(errs.length){ showLive(); alert('Please fix before saving:\n'+errs.slice(0,4).join('\n')); return; }
  await chrome.storage.local.set(data);
  render();
  alert('Profile saved.');
};

$('saveTop').onclick=saveProfile;
$('saveBottom').onclick=saveProfile;

$('new').onclick=()=>{
  current();
  const n=data.profiles.length+1;
  data.profiles.push({name:`New Profile ${n}`,serviceType:'darshan',email:'',mobile:'',city:'',state:'',country:'India',pin:'',gothram:'',pilgrims:[blank()]});
  data.selected=data.profiles.length-1;
  render();
};

$('duplicate').onclick=()=>{
  const dialog=$('duplicateDialog');
  $('duplicateServiceType').value=data.profiles[data.selected]?.serviceType||'darshan';
  if(typeof dialog.showModal==='function')dialog.showModal();
};
$('confirmDuplicate').onclick=async()=>{
  current();
  const copy=JSON.parse(JSON.stringify(data.profiles[data.selected]));
  const target=$('duplicateServiceType').value;
  copy.name=(copy.name||`Profile ${data.selected+1}`)+` - ${SVC[serviceMode(target)]||target}`;
  copy.serviceType=target;
  data.profiles.push(copy);
  data.selected=data.profiles.length-1;
  await chrome.storage.local.set(data);
  render();
};

$('delete').onclick=async()=>{
  if(data.profiles.length===1)return alert('Keep at least one profile.');
  if(!confirm('Delete this profile permanently?'))return;
  data.profiles.splice(data.selected,1);
  data.selected=Math.max(0,data.selected-1);
  await chrome.storage.local.set(data);
  render();
};

$('addPilgrim').onclick=()=>{
  current();
  const p=data.profiles[data.selected];
  if(p.pilgrims.length>=capacity(p.serviceType))return alert('Maximum '+capacity(p.serviceType)+' pilgrims for this booking type.');
  p.pilgrims.push(blank());
  render();
};

$('pilgrims').addEventListener('change',async e=>{
 const input=e.target.closest('input[data-file]'); if(!input||!input.files?.length)return;
 current();const i=Number(input.dataset.i),kind=input.dataset.file,file=input.files[0];
 if(!data.profiles[data.selected]?.pilgrims?.[i]||!['photo','document'].includes(kind))return;
 if(file.size>=1024*1024){alert('Please select a file smaller than 1 MB.');input.value='';return;}
 const read=new FileReader();read.onload=()=>{
  const p=data.profiles[data.selected].pilgrims[i];p[kind]={name:file.name,type:file.type,dataUrl:String(read.result)};
  const note=input.closest('label')?.nextElementSibling;if(note)note.textContent=file.name+' saved; click Save changes';
  input.value='';
 };read.onerror=()=>alert('The attachment could not be read.');read.readAsDataURL(file);
});
$('pilgrims').addEventListener('click',e=>{
 const delFile=e.target.closest('[data-delete-file]');if(delFile){current();const i=Number(delFile.dataset.i),k=delFile.dataset.deleteFile;if(['photo','document'].includes(k)&&data.profiles[data.selected]?.pilgrims?.[i]){delete data.profiles[data.selected].pilgrims[i][k];render();}return;}

  const removeBtn=e.target.closest('.remove-pilgrim');
  if(removeBtn && !removeBtn.disabled){
    current();
    const i=Number(removeBtn.dataset.remove);
    const p=data.profiles[data.selected];
    if(!p || !Array.isArray(p.pilgrims) || p.pilgrims.length<=1) return;
    if(!Number.isInteger(i) || i<0 || i>=p.pilgrims.length) return;
    p.pilgrims.splice(i,1);
    render();
    return;
  }

  const addBtn=e.target.closest('.add-pilgrim-after');
  if(addBtn){
    current();
    const p=data.profiles[data.selected];
    if(!p || !Array.isArray(p.pilgrims)) return;
    if(p.pilgrims.length>=capacity(p.serviceType)){ alert('Maximum '+capacity(p.serviceType)+' pilgrims for this booking type.'); return; }
    p.pilgrims.splice(Number(addBtn.dataset.addAfter)+1,0,blank());
    render();
  }
});

function renderTiles(){
 $('profileTiles').innerHTML=data.profiles.map((p,i)=>`<button type="button" data-profile="${i}" class="profile-tile ${i===data.selected?'active':''}"><b>${esc(p.name||`Profile ${i+1}`)}</b><span>${esc(SVC[serviceMode(p.serviceType)]||'')} · ${(p.pilgrims||[]).filter(x=>String(x?.name||'').trim()&&String(x?.age||'').trim()&&String(x?.gender||'').trim()).length} pilgrims</span></button>`).join('');
}
$('profileTiles').addEventListener('click',e=>{
 const tile=e.target.closest('[data-profile]');if(!tile)return;
 const i=Number(tile.dataset.profile);if(!Number.isInteger(i)||!data.profiles[i])return;
 current();data.selected=i;render();
});
$('serviceType').onchange=()=>{current();render();};


const safeFileName=value=>String(value||'profile').trim().replace(/[^a-z0-9]+/gi,'-').replace(/^-+|-+$/g,'').toLowerCase()||'profile';
const downloadBlob=(blob,name)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);};

$('export').onclick=()=>{
 current();
 const blob=new Blob([JSON.stringify({format:'Kolli Backup',version:2,exportedAt:new Date().toISOString(),profiles:data.profiles,selected:data.selected},null,2)],{type:'application/json'});
 downloadBlob(blob,'Kolli-profiles.json');
};
$('exportCurrent').onclick=()=>{
 const p=current();if(!p)return;
 const blob=new Blob([JSON.stringify({format:'Kolli Profile',version:2,exportedAt:new Date().toISOString(),profile:p},null,2)],{type:'application/json'});
 downloadBlob(blob,`${safeFileName(p.name)}-${safeFileName(p.serviceType)}.json`);
};
$('exportProfilesZip').onclick=async()=>{
 current();
 if(!window.JSZip)return alert('ZIP export library could not be loaded.');
 const zip=new JSZip();
 const used={};
 data.profiles.forEach((p,i)=>{
  let base=safeFileName(p.name||`profile-${i+1}`);
  if(used[base])base=`${base}-${i+1}`;used[base]=true;
  zip.file(`${base}.json`,JSON.stringify({format:'Kolli Profile',version:2,exportedAt:new Date().toISOString(),profile:p},null,2));
 });
 const blob=await zip.generateAsync({type:'blob'});
 downloadBlob(blob,'Kolli-individual-profiles.zip');
};
let preview=null;
function importStatus(message,bad=false){$('importStatus').textContent=message;$('importStatus').classList.toggle('error',bad);}
async function pickFile(file){
 preview=null;$('applyImport').disabled=true;$('cancelImport').disabled=true;
 $('importPreview').replaceChildren();$('chosenFile').textContent=file?.name||'No file selected';
 if(!file)return;
 importStatus('Reading '+file.name+'…');
 try{
  const result=await parseImportFile(file);
  preview=result;
  const num=result.profiles.reduce((n,p)=>n+p.pilgrims.filter(x=>x.name||x.idNumber).length,0);
  importStatus(`${result.format}: ${result.profiles.length} profiles and ${num} pilgrims found. Review before import.`);
  const table=document.createElement('table');
  table.innerHTML='<thead><tr><th>Profile</th><th>Booking type</th><th>Pilgrims</th><th>Names (first 3)</th></tr></thead>';
  const body=document.createElement('tbody');
  for(const p of result.profiles.slice(0,80)){
   const tr=document.createElement('tr');
   for(const value of [p.name,serviceMode(p.serviceType),String(p.pilgrims.length),p.pilgrims.map(x=>x.name||'(ID only)').slice(0,3).join(', ')]){
    const td=document.createElement('td');td.textContent=value;tr.append(td);
   }
   body.append(tr);
  }
  table.append(body);$('importPreview').append(table);
  if(result.profiles.length>80){const p=document.createElement('p');p.textContent=`... and ${result.profiles.length-80} other profiles`; $('importPreview').append(p);}
  if(result.warnings.length){const details=document.createElement('details');details.innerHTML=`<summary>${result.warnings.length} validation reminders</summary>`;
   const ul=document.createElement('ul');for(const w of result.warnings.slice(0,30)){const li=document.createElement('li');li.textContent=w;ul.append(li);}details.append(ul);$('importPreview').append(details);
  }
  $('applyImport').disabled=false;$('cancelImport').disabled=false;
 }catch(error){importStatus(error.message||'Could not read file.',true);}
}
$('chooseImport').onclick=()=>$('importFile').click();
$('csvTemplate').onclick=()=>{
 const csv='Profile Name,Booking Type,Full Name,Age,Gender,ID Type,ID Number,Email,Mobile,City,State,Country,PIN\r\nFamily 1,Darshan,Sample Name,35,Male,Aadhaar Card,,sample@example.com,,Tirupati,Andhra Pradesh,India,\r\n';
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='Kolli-import-template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
};
$('import').onclick=()=>$('importFile').click();
$('importFile').onchange=e=>{pickFile(e.target.files[0]);e.target.value='';};
$('dropZone').addEventListener('dragover',e=>{e.preventDefault();$('dropZone').classList.add('drag-over');});
$('dropZone').addEventListener('dragleave',()=>$('dropZone').classList.remove('drag-over'));
$('dropZone').addEventListener('drop',e=>{e.preventDefault();$('dropZone').classList.remove('drag-over');pickFile(e.dataTransfer.files[0]);});
$('cancelImport').onclick=()=>{preview=null;$('applyImport').disabled=true;$('cancelImport').disabled=true;$('importPreview').replaceChildren();importStatus('Import preview cancelled.');};
$('applyImport').onclick=async()=>{
 if(!preview)return;
 const method=$('importPolicy').value;
 if(method==='replace'&&!confirm('Replace ALL saved Kolli profiles with imported profiles? This cannot be undone without a backup.'))return;
 current();
 const previousCount=data.profiles.length;
 const updated=mergeImported(data.profiles,preview.profiles,method);
 const added=method==='append'?updated.length-previousCount:updated.length;
 data={profiles:updated,selected:method==='append'?(added?previousCount:data.selected):0};
 await chrome.storage.local.set(data);
 const count=preview.profiles.length;
 preview=null;$('applyImport').disabled=true;$('cancelImport').disabled=true;$('importPreview').replaceChildren();
 render();importStatus(`${count} profiles imported successfully. All imported profiles are now available from the same Kolli popup.`);
};
init();

$('autoLocation').addEventListener('change',()=>{
 if(!window.KolliAutoOptions)return;
 if($('serviceType').value==='agp')return;
 const a=window.KolliAutoOptions,cur=$('autoCheckIn').value,ok=a.checkInsFor($('autoLocation').value).some(v=>v.trim().toLowerCase()===cur.trim().toLowerCase());
 a.fillCheckIns($('autoLocation'),$('autoCheckIn'),ok?cur:'');
 a.fillRooms($('autoLocation'),$('autoRoom'),$('autoRoom').value,false);
});
$('autoRoom').addEventListener('change',()=>{
 if(!window.KolliAutoOptions||$('serviceType').value==='agp'||$('autoLocation').value||!$('autoRoom').value)return;
 const a=window.KolliAutoOptions,target=a.locationForRoom($('autoRoom').value);
 if(!target)return;
 a.fillLocations($('autoLocation'),target,'accommodation');
 a.fillRooms($('autoLocation'),$('autoRoom'),$('autoRoom').value,false);
 const cur=$('autoCheckIn').value,ok=a.checkInsFor($('autoLocation').value).some(v=>v.trim().toLowerCase()===cur.trim().toLowerCase());
 a.fillCheckIns($('autoLocation'),$('autoCheckIn'),ok?cur:'');
});
document.addEventListener('input',e=>{if(e.target&&e.target.matches('input:not([type=file]),select'))showLive();});
document.addEventListener('change',e=>{if(e.target&&e.target.matches('input:not([type=file]),select'))showLive();});

try{const v=document.getElementById('verBadge');if(v)v.textContent=chrome.runtime.getManifest().version;}catch{}
