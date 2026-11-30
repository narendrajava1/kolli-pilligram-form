import { normalizePerson, normalizeContact, pickFamily } from './shared.js';
import { serviceMode } from '../importer.js';

// Deterministic snapshot IDs make repeated imports idempotent without overwriting
// a family the user has subsequently edited in Advanced.
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export async function convertProfiles(profiles) {
  if (!Array.isArray(profiles) || !profiles.length) throw Error('No saved Classic profiles. Save or import them in Profiles & Settings first.');
  const snapshots = [];
  for (const [index, p] of profiles.entries()) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.pilgrims)) throw Error(`Profile ${index + 1}: invalid pilgrim list.`);
    const contact = normalizeContact(Object.fromEntries(['email','mobile','city','state','country','gothram'].map(k => [k, String(p[k] ?? '')])));
    contact.pincode = String(p.pin ?? p.pincode ?? '').trim();
    const people = p.pilgrims.filter(g => g && [g.name,g.age,g.gender,g.idNumber].some(v => String(v ?? '').trim())).map((g, i) => {
      const type = String(g.idType || 'Aadhaar Card').trim();
      if (!['aadhaar','aadhaar card','passport'].includes(type.toLowerCase())) throw Error(`Profile ${index+1}, pilgrim ${i+1}: Advanced supports Aadhaar or Passport. ${type} remains available in Classic.`);
      return normalizePerson({...contact,...g,idType:type.toLowerCase()==='passport'?'Passport':'Aadhaar',selected:true});
    });
    if (!people.length) continue;
    const name = String(p.name || `Profile ${index+1}`);
    const id = 'mivaan-classic-' + await digest({name,contact,people,mode:p.serviceType?serviceMode(p.serviceType):''});
    people.forEach((person,i) => {person.id=`${id}-${i}`;});
    snapshots.push({people, family:{id,name:name.slice(0,40),contact,members:people.map(x=>x.id),mode:p.serviceType?serviceMode(p.serviceType):''},sourceIndex:index});
  }
  if (!snapshots.length) throw Error('No pilgrim details to import. Save a Classic profile first.');
  return snapshots;
}
export function mergeProfiles(data, snapshots, selected) {
  let added=0;
  for (const {people,family} of snapshots) {
    if(data.families.some(f=>f.id===family.id)) continue;
    data.people.push(...people);data.families.push(family);added++;
  }
  const chosen=snapshots.find(s=>s.sourceIndex===selected)||snapshots[0];
  pickFamily(data,chosen.family.id);
  return added;
}
