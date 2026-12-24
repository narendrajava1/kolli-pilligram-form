/* Kolli Profile Import: locally parses TXT, CSV, TSV, XLSX and Classic JSON.
   Excel support uses bundled JSZip (MIT/GPLv3 licensed), never a network CDN. */
const FIELDS = {
  profile: ['profile','profilename','family','familyname','groupname','batch','batchname'],
  serviceType: ['servicetype','bookingtype','darshantype','ttdtype','seva','service'],
  name: ['name','fullname','pilgrim','pilgrimname','devotee','devoteename','member','membername','person','personname'],
  age: ['age','years','ageinyears'],
  gender: ['gender','sex'],
  idType: ['idtype','photoidproof','prooftype','idproof','documenttype','proof'],
  idNumber: ['idnumber','photoidnumber','aadhaar','aadhaarnumber','aadhar','aadharnumber','idno','documentnumber','passportnumber','voterid'],
  email: ['email','emailid','emailaddress','mail'],
  mobile: ['mobile','mobileno','mobilenumber','phone','phonenumber','contactnumber','contactno'],
  city: ['city','town'], state: ['state','province'], country: ['country'],
  pin: ['pin','pincode','postalcode','zipcode','zip'],
  gothram: ['gothram','gotram']
};
const maxPeople=mode=>({darshan:6,spat:6,srivani:4,arjitha:4,accommodation:2,pld:2,agp:2,seva:1,group:15}[mode]||6);
const norm = s => String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const txt = (v,n=250) => String(v??'').trim().slice(0,n);
function fieldFor(label){const n=norm(label);return Object.keys(FIELDS).find(k=>FIELDS[k].includes(n))||null;}
function blank(){return {name:'',age:'',gender:'',idType:'Aadhaar Card',idNumber:''};}
const SERVICE = {
 darshan:'darshan', general:'darshan', specialentry:'darshan', specialentrydarshan:'darshan', free:'darshan', sed:'darshan',
 spat:'spat', sripat:'spat', sripatdarshan:'spat', specialentrydarshansripat:'spat', tiruchanoor:'spat',
 srivani:'srivani', srivanidarshan:'srivani',
 arjitha:'arjitha', arjithaseva:'arjitha', virtualseva:'arjitha', sevaelectronicdip:'arjitha',
 accommodation:'accommodation', rooms:'accommodation',
 senior:'pld', seniorcitizen:'pld', differentlyabled:'pld', pld:'pld',
 angapradakshinam:'agp', agp:'agp',
 srivariseva:'seva', volunteers:'seva', individualseva:'seva', seva:'seva',
 groupseva:'group', group:'group'
};
export function serviceMode(value){return SERVICE[norm(value)] || (Object.values(SERVICE).includes(value) ? value : 'darshan');}
export function cleanProfile(p,idx=0){
 const name=txt(p?.name || `Imported ${idx+1}`,70),serviceType=serviceMode(p?.serviceType);
 const extra=['bloodGroup','languages','qualification','employment','designation','specialization','doorNo','street','district','ref1Name','ref1Phone','ref2Name','ref2Phone','dob','passportExpiry','visaNumber','visaType'];
 const pilgrims=(Array.isArray(p?.pilgrims)?p.pilgrims:[]).slice(0,maxPeople(serviceType)).map(g=>{
  const record={name:txt(g?.name,120),age:txt(g?.age,3),gender:txt(g?.gender,24),idType:txt(g?.idType||'Aadhaar Card',40),idNumber:txt(g?.idNumber,40)};
  for(const k of extra)if(g?.[k])record[k]=txt(g[k],180);
  for(const k of ['photo','document'])if(g?.[k]?.dataUrl?.startsWith('data:') && g[k].dataUrl.length<1450000)record[k]={name:txt(g[k].name,120),type:txt(g[k].type,80),dataUrl:g[k].dataUrl};
  return record;
 });
 const out={name,serviceType,email:txt(p?.email,180),mobile:txt(p?.mobile,25),city:txt(p?.city,90),state:txt(p?.state,90),country:txt(p?.country||'India',90),pin:txt(p?.pin??p?.pincode,20),gothram:txt(p?.gothram,90),pilgrims:pilgrims.length?pilgrims:[{name:'',age:'',gender:'',idType:'Aadhaar Card',idNumber:''}]};
 if(p?.autoBook&&typeof p.autoBook==='object'){
  out.autoBook={date:/^\d{4}-\d{2}-\d{2}$/.test(String(p.autoBook.date||''))?String(p.autoBook.date):'',time:txt(p.autoBook.time,60),location:txt(p.autoBook.location,80),checkIn:txt(p.autoBook.checkIn,80),room:txt(p.autoBook.room,140),temple:txt(p.autoBook.temple,100),seva:txt(p.autoBook.seva,100),sevaState:txt(p.autoBook.sevaState,80),sevaLocation:txt(p.autoBook.sevaLocation,100),sevaName:txt(p.autoBook.sevaName,120),sevaType:txt(p.autoBook.sevaType,120),pickFirst:p.autoBook.pickFirst!==false,acceptTerms:!!p.autoBook.acceptTerms};
 }
 return out;
}
function isBlankRow(row){return row.every(v=>!txt(v));}
function parseCSV(str,separator){
 const out=[];let row=[],value='',q=false;
 for(let i=0;i<str.length;i++){
  const c=str[i];
  if(c==='"'){if(q&&str[i+1]==='"'){value+='"';i++;}else q=!q;}
  else if(c===separator&&!q){row.push(value);value='';}
  else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&str[i+1]==='\n')i++;row.push(value);if(!isBlankRow(row))out.push(row);row=[];value='';}
  else value+=c;
 }
 row.push(value);if(!isBlankRow(row))out.push(row);
 return out;
}
function detectSeparator(text){
 const lines=text.split(/\r?\n/).slice(0,8).filter(Boolean);
 const scores=['\t','|',',',';'].map(d=>({d,score:lines.reduce((n,line)=>n+(line.match(new RegExp(d==='|'?'\\|':d,'g'))||[]).length,0)}));
 scores.sort((a,b)=>b.score-a.score);
 return scores[0].score>0?scores[0].d:null;
}
function keyedText(text){
 const blocks=text.trim().split(/\n\s*\n+/),rows=[];
 for(const block of blocks){
  const lines=block.split(/\r?\n/);let obj={};
  for(const line of lines){const m=line.match(/^\s*([\w ./-]+)\s*:\s*(.*?)\s*$/);if(!m)return null;
   const f=fieldFor(m[1]);if(f==='name' && obj.name){rows.push(obj);obj={};}
   if(f)obj[f]=m[2];
  }
  if(obj.name||obj.idNumber)rows.push(obj);
 }
 return rows.length?rows:null;
}
function rowsToObjects(rows){
 if(!rows.length)return [];
 const first=rows[0].map(x=>fieldFor(x));
 const header=first.filter(Boolean).length>=2 && (first.includes('name')||first.includes('idNumber')||first.includes('profile'));
 if(header){
  return rows.slice(1).map(row=>Object.fromEntries(first.map((f,i)=>[f,txt(row[i])]).filter(([f])=>f))).filter(x=>Object.values(x).some(Boolean));
 }
 return rows.map(row=>{
  if(row.length===1)return {name:txt(row[0])};
  const obj={name:txt(row[0]),age:txt(row[1]),gender:txt(row[2])};
  const fourth=txt(row[3]);
  if(/^(aadhaar|aadhar|passport|voter|driving)/i.test(fourth)){
   obj.idType=fourth;obj.idNumber=txt(row[4]);obj.mobile=txt(row[5]);obj.email=txt(row[6]);
  }else{obj.idNumber=fourth;obj.mobile=txt(row[4]);obj.email=txt(row[5]);}
  return obj;
 });
}
function groupObjects(objects){
 const groups=new Map(),warnings=[];
 objects.slice(0,1500).forEach((v,index)=>{
  if(!v||typeof v!=='object')return;
  const name=txt(v.name??v.fullname),id=txt(v.idNumber??v.aadhaar);
  if(!name&&!id)return;
  const profile=txt(v.profile || 'Imported',70)||'Imported';
  const serviceType=serviceMode(v.serviceType);
  const key=profile+'\0'+serviceType;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(v);
  if(id && !/^\d{12}$/.test(id) && (!v.idType || /aadhaar|aadhar/i.test(v.idType)))warnings.push(`Row ${index+1}: check the photo ID number (Excel can remove leading zeros).`);
 });
 if(objects.length>1500)warnings.push('Only the first 1,500 rows were imported.');
 let output=[];
 for(const [key,rows] of groups){
  const [pname,serviceType]=key.split('\0');
  const size=maxPeople(serviceType);
  for(let start=0;start<rows.length;start+=size){
   const slice=rows.slice(start,start+size),r=slice[0];
   const g={name:pname+(rows.length>size?' '+(Math.floor(start/size)+1):''),serviceType,
    email:txt(r.email),mobile:txt(r.mobile),city:txt(r.city),state:txt(r.state),country:txt(r.country||'India'),pin:txt(r.pin),gothram:txt(r.gothram),
    pilgrims:slice.map(person=>({name:txt(person.name),age:txt(person.age),gender:txt(person.gender),idType:txt(person.idType||'Aadhaar Card'),idNumber:txt(person.idNumber)}))};
   output.push(cleanProfile(g,output.length));
  }
 }
 if(!output.length)throw Error('No pilgrim names or photo ID numbers were found. Use columns: Name, Age, Gender, ID Type, ID Number.');
 return {profiles:output,warnings};
}
function elements(parent,name){return [...parent.getElementsByTagName('*')].filter(n=>n.localName===name);}
function one(parent,name){return elements(parent,name)[0]||null;}
function parseXML(text){const xml=new DOMParser().parseFromString(text,'application/xml');if(xml.querySelector('parsererror'))throw Error('Invalid Excel XML.');return xml;}
function stringValue(cell, shared){
 const type=cell.getAttribute('t'),val=one(cell,'v')?.textContent||'';
 if(type==='s')return shared[Number(val)]??'';
 if(type==='inlineStr')return elements(cell,'t').map(el=>el.textContent).join('');
 if(type==='b')return val==='1'?'TRUE':'FALSE';
 return val;
}
export async function xlsxRows(arrayBuffer){
 if(!globalThis.JSZip)throw Error('Excel reader failed to load.');
 const zip=await globalThis.JSZip.loadAsync(arrayBuffer);
 // ZIP-bomb guard: the compressed upload limit alone does not protect memory.
 const uncompressed=Object.values(zip.files).reduce((sum,item)=>sum+(item._data?.uncompressedSize||0),0);
 if(uncompressed>24*1024*1024)throw Error('Excel workbook is too large after decompression (24 MB limit).');
 const file=path=>zip.file(path);
 const workbook=file('xl/workbook.xml');if(!workbook)throw Error('Not a valid .xlsx workbook.');
 const book=parseXML(await workbook.async('string'));
 const rels=file('xl/_rels/workbook.xml.rels');
 const relation=new Map();
 if(rels){for(const n of elements(parseXML(await rels.async('string')),'Relationship'))relation.set(n.getAttribute('Id'),n.getAttribute('Target'));}
 const firstSheet=one(book,'sheet');
 let sheetPath='xl/worksheets/sheet1.xml';
 if(firstSheet){const attr=[...firstSheet.attributes].find(a=>a.localName==='id');const target=relation.get(attr?.value);
  if(target){if(target.startsWith('/'))sheetPath=target.replace(/^\//,'');else sheetPath='xl/'+target.replace(/^\.\.\//,'');}}
 const sheet=file(sheetPath);if(!sheet)throw Error('First Excel worksheet is missing.');
 const shared=[];
 if(file('xl/sharedStrings.xml')){
  const strings=parseXML(await file('xl/sharedStrings.xml').async('string'));
  for(const item of elements(strings,'si'))shared.push(elements(item,'t').map(n=>n.textContent).join(''));
 }
 const xml=parseXML(await sheet.async('string'));
 const rows=[];
 for(const r of elements(xml,'row').slice(0,1501)){
  const cells=[];let next=0;
  for(const c of [...r.children].filter(n=>n.localName==='c')){
   const ref=c.getAttribute('r')||'',letters=ref.match(/^[A-Z]+/i)?.[0];
   let index=next;
   if(letters){index=0;for(const letter of letters.toUpperCase())index=index*26+letter.charCodeAt(0)-64;index--;}
   if(index>=100)continue;
   cells[index]=stringValue(c,shared);next=index+1;
  }
  if(!isBlankRow(cells))rows.push(cells);
 }
 return rows;
}
export async function parseImportFile(file){
 if(!file)throw Error('Choose a file to import.');
 if(file.size>8*1024*1024)throw Error('File exceeds the 8 MB import limit.');
 const ext=(file.name.split('.').pop()||'').toLowerCase();
 if(ext==='json'){
  const source=JSON.parse(await file.text());
  if(source?.app==='pilgrim-autofill' && source.vault){
   if(source.vault.enc)throw Error('This Advanced backup is encrypted. Unlock it in the original extension and export an unencrypted profile JSON before importing.');
   const vault=source.vault.data||{},people=Array.isArray(vault.people)?vault.people:[];
   const profiles=(vault.families||[]).map((fam,i)=>{
     const members=(fam.members||[]).map(id=>people.find(p=>p.id===id)).filter(Boolean);
     const c=fam.contact||vault.contact||{};
     return cleanProfile({name:fam.name||`Family ${i+1}`,serviceType:fam.mode||source.settings?.mode||'darshan',...c,pin:c.pincode,pilgrims:members},i);
   });
   if(!profiles.length)throw Error('The Advanced backup contains no families to import.');
   return {profiles,warnings:[],format:'Advanced JSON (converted to unified Kolli)'};
  }
  let importedProfiles=null;
  if(Array.isArray(source?.profiles)&&source.profiles.length) importedProfiles=source.profiles;
  else if(source?.profile&&typeof source.profile==='object') importedProfiles=[source.profile];
  else if(Array.isArray(source)&&source.length) importedProfiles=source;
  else if(Array.isArray(source?.data?.profiles)&&source.data.profiles.length) importedProfiles=source.data.profiles;
  else throw Error('This is not a supported Kolli/Classic JSON backup with profiles.');
  const profiles=importedProfiles.slice(0,250).map(cleanProfile);
  return {profiles,warnings:importedProfiles.length>250?['Only 250 profiles were imported.']:[],format:source?.format==='Kolli Profile'?'Individual Kolli Profile':'Kolli JSON'};
 }
 if(ext==='xlsx')return {...groupObjects(rowsToObjects(await xlsxRows(await file.arrayBuffer()))),format:'Excel XLSX'};
 if(!['txt','csv','tsv'].includes(ext))throw Error('Supported files: .txt, .csv, .tsv, .xlsx and Kolli .json.');
 const content=(await file.text()).replace(/^\uFEFF/,'');
 if(!content.trim())throw Error('The file is empty.');
 const blocks=keyedText(content);
 const objects=blocks||rowsToObjects(parseCSV(content,ext==='tsv'?'\t':(detectSeparator(content)||'\t')));
 return {...groupObjects(objects),format:ext.toUpperCase()};
}
export function mergeImported(existing, incoming, policy='append'){
 if(policy==='replace')return incoming.map(cleanProfile);
 const used=new Set(existing.map(p=>String(p.name||'').toLowerCase()));
 const output=[...existing];
 const core=p=>{const cleaned=cleanProfile(p);delete cleaned.name;return JSON.stringify(cleaned);};
 for(const p of incoming){
  const copy=cleanProfile(p,output.length);const base=copy.name;
  // Repeated import of the same data does not create duplicate profiles.
  const already=output.some(old=>{
    const oldName=String(old.name||'');
    const sameName=oldName===base || (oldName.startsWith(base+' (') && /^\(\d+\)$/.test(oldName.slice(base.length+1)));
    return sameName && core(old)===core(copy);
  });
  if(already)continue;
  let name=base,n=2;
  while(used.has(name.toLowerCase()))name=base+' ('+n+++')';
  copy.name=name;used.add(name.toLowerCase());output.push(copy);
 }
 return output;
}
