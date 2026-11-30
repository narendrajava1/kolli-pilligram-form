import { getSettings, updateData, LockedError } from './shared.js';
import { convertProfiles, mergeProfiles } from './mivaan-profiles.js';
const button=document.getElementById('mivaanImport');
const status=document.getElementById('mivaanImportStatus');
button.addEventListener('click',async()=>{
  button.disabled=true;
  try {
    if(!(await getSettings()).agreedAt) throw Error('Please accept the Advanced data-use notice below first.');
    const {profiles,selected=0}=await chrome.storage.local.get(['profiles','selected']);
    const snapshots=await convertProfiles(profiles);
    let added=0;
    await updateData(data=>{added=mergeProfiles(data,snapshots,selected);});
    status.textContent=`${added} families added. Selected Classic profile is now active in Advanced. Review details before filling. Existing identical imports were kept.`;
  } catch(e) {
    status.textContent=e instanceof LockedError?'Unlock Advanced below, then import again.':e.message;
  } finally {button.disabled=false;}
});
