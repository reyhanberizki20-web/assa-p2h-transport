'use strict';
/* FleetCheck R4.3. PDF file sharing, JSON transport with HTML form fallback, verified cloud save. */
const $ = (id) => document.getElementById(id);
const ITEMS = window.MASTER_P2H.items;
const P2H_SCHEMA = 'P2H-27-V1';
let MASTER;
const OTHER = '__other__';
const APAR_ROW = 20; // Item 09 in the original Master P2H.
/* Keep dropdown master values separate from optional, manually typed values. */
function selectedMasterValue(id) {
 const result = value(id) === OTHER ? value(id+'-other') : value(id);
 return id.endsWith('-plate') ? result.toUpperCase().replace(/\s+/g,' ').trim() : result;
}
function syncOtherInput(id) {
 const isOther = value(id)===OTHER;
 const wrapper = $(id+'-other-wrap');
 const input = $(id+'-other');
 wrapper.hidden = !isOther;
 input.disabled = !isOther;
 input.required = isOther;
 if(!isOther)input.value='';
 $(id).setAttribute('aria-expanded',String(isOther));
}
function initReferenceDropdowns() {
 MASTER=readMasterCache();
 for(const id of ['p-person','c-driver','p-role','c-plate','p-plate']){
  replaceMasterOptions(id,masterFields()[id],false);$(id).addEventListener('change',()=>syncOtherInput(id));
 }
 replaceMasterOptions('c-type',MASTER.cleaningTypes,false);
 $('p-person').addEventListener('change',()=>{const chosen=MASTER.personRoles.find(p=>p.name===selectedMasterValue('p-person'));$('p-role').value=chosen?.role||'';syncOtherInput('p-role');});
 for(const id of ['c-plate-other','p-plate-other'])$(id).addEventListener('blur',()=>{$(id).value=$(id).value.toUpperCase().replace(/\s+/g,' ').trim();});
}

const state = {
  view: 'p2h', step: 1, cleanStep: 1, reviewed: {}, pPhotos: {}, cPhotos: {}, camera: null, passMode:'UNLOADING', passDrafts:{UNLOADING:{photos:{},conditions:{},notes:{},id:null,saved:false,step:1},LOADING:{photos:{},conditions:{},notes:{},id:null,saved:false,step:1}},
  stream: null, signatureSigned: false, signing: false, active: false,
  pId: null, cId: null, pSaved: false, cSaved: false, lastPdf: null, historyRecords: [], historyPage: 1, historyPages: 1, historyTotal: 0, historySelected: new Set(), historyReady: false, historyKey: '', bulkCancelled: false, deletionTarget: null
};
const safe = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const value = (id) => ($(id).value || '').trim();
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3500);}
function alertError(message){const el=$('global-alert');el.textContent=message;el.hidden=false;el.scrollIntoView({behavior:'smooth',block:'center'});}
function clearError(){$('global-alert').hidden=true;}
function dateStr(d = new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function timeStr(d = new Date()){return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;}
function uid(prefix){const d=new Date(),bytes=new Uint8Array(8);globalThis.crypto.getRandomValues(bytes);const token=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();return `${prefix}-${dateStr(d).replace(/-/g,'')}-${token}`;}
function setBusy(busy,label){state.active=busy;for(const id of ['submit-p2h','submit-clean','history-refresh','pass-loading-submit','pass-unloading-submit','pass-tab-LOADING','pass-tab-UNLOADING'])$(id).disabled=busy;$('pass-forms').inert=busy;validateDeleteDialog();updateHistoryControls();if(busy)toast(label||'Memproses...');updateDraftLocks();updateDraftStatus();if(!busy&&masterDeferred){updateMasterDropdowns();masterDeferred=false;}if(!busy&&masterNeedsReload){masterNeedsReload=false;void refreshMasters();} }
async function setView(which){
 if(state.active||masterUIBusy)return;
 const key=which==='pass'?state.passMode:which;
 if(DRAFT_KEYS.includes(key)&&draftIsSaved(key)&&!(await restartSavedForm(key)))return;
 if(state.view==='master'&&which!=='master')lockMaster();if(state.view==='dashboard'&&which!=='dashboard')FleetDashboard.leave();closeCamera();state.view=which;clearError();
 if(which!=='history'){clearTimeout(state.searchTimer);clearHistoryDownload();clearHistorySelection();}
 clearSavedResultLinks();$('save-result').hidden=true;$('p2h-view').hidden=which!=='p2h';
 $('clean-view').hidden=which!=='clean';$('history-view').hidden=which!=='history';$('pass-view').hidden=which!=='pass';$('master-view').hidden=which!=='master';$('dashboard-view').hidden=which!=='dashboard';$('master-sync-bar').hidden=['history','master','dashboard'].includes(which);$('content-camera-tag').hidden=['master','dashboard'].includes(which);
 for(const b of document.querySelectorAll('.nav'))b.classList.toggle('active',b.dataset.view===which);
 const cfg={dashboard:['Dashboard','FLEET INSPECTION & OPERATIONAL MONITORING','Monitoring pemeriksaan, kondisi kendaraan, dan aktivitas pengisian form.'],p2h:['Pemeriksaan P2H','FORM INSPEKSI','Pemeriksaan kelayakan & perlengkapan container dan truck vendor.'],clean:['Kebersihan Truck','FORM KEBERSIHAN','Empat evidence kamera langsung termasuk Sterico Trap sebelum dan sesudah.'],pass:['Unloading/Loading Pass','FORM PEMERIKSAAN','Dokumentasi kondisi kendaraan sebelum dan sesudah aktivitas loading atau unloading.'],history:['Riwayat Form','ARSIP DIGITAL','Cari, lihat, unduh atau bagikan PDF; hapus dengan double verification.'],master:['Master Data','ADMINISTRATOR','Kelola pilihan dropdown tanpa mengubah coding.']}[which];
 $('page-title').textContent=cfg[0];$('page-eyebrow').textContent=cfg[1];$('page-subtitle').textContent=cfg[2];
 if(which==='history')loadHistory(1,true);else if(which==='dashboard')FleetDashboard.enter();else if(which!=='master'&&!draftBooting)void refreshMasters();rememberDraftView();updateDraftLocks();updateDraftStatus();window.scrollTo({top:0,behavior:'smooth'});
}
function setStep(n){state.step=n;for(let i=1;i<=3;i++){$(`p2h-step-${i}`).hidden=i!==n;}for(const s of $('p2h-view').querySelectorAll('.stepper [data-step]')){const sn=Number(s.dataset.step);s.classList.toggle('current',sn===n);s.classList.toggle('done',sn<n);}if(n===3)$('sign-name').textContent=selectedMasterValue('p-person')+' • '+selectedMasterValue('p-role');clearError();updateDraftLocks();updateDraftStatus();if(!draftRestoring)window.scrollTo({top:0,behavior:'smooth'});}
function renderChecklist(){const frag=[];let prev='';for(let idx=0;idx<ITEMS.length;idx++){const item=ITEMS[idx];if(item.section!==prev){prev=item.section;frag.push(`<div class="check-section">${safe(item.section)}</div>`);}const req=item.point?`<span class="check-tag">Titik ${item.point} • Foto Wajib</span>`:'';frag.push(`<div class="check-row" data-row="${item.row}"><div class="check-row-top"><span class="check-num">${String(idx+1).padStart(2,'0')}</span><div class="check-name">${safe(item.row===APAR_ROW?'Alat Pemadam Api (APAR)':item.label)}</div>${req}</div>${item.row===APAR_ROW?`<div class="apar-date-field fields-grid"><label for="p-apar-expiry">Expired Date (APAR)<input id="p-apar-expiry" type="date" aria-describedby="apar-date-help"><small id="apar-date-help">Wajib jika OK. Jika NOK dan tanggal tidak diketahui, isi keterangan.</small></label></div>`:''}<div class="check-controls" role="group" aria-label="Status ${safe(item.label)}"><label class="radio-label"><input type="radio" name="st-${item.row}" value="ok">OK</label><label class="radio-label nok"><input type="radio" name="st-${item.row}" value="nok">NOK</label></div><input class="check-note" data-note="${item.row}" maxlength="72" placeholder="Keterangan NOK wajib diisi" hidden><div class="photo-row"><button type="button" class="btn-photo" data-photo="${item.row}">📷 Ambil Foto</button><span class="photo-status" data-photo-status="${item.row}">${item.point?'Foto wajib': 'Wajib jika NOK / opsional jika OK'}</span><img class="photo-thumb" data-thumb="${item.row}" hidden alt="Pratinjau foto evidence"></div></div>`);} $('p2h-checklist').innerHTML=frag.join('');
  for(const el of $('p2h-checklist').querySelectorAll('.check-row')) {const row=Number(el.dataset.row);el.querySelectorAll('input[type=radio]').forEach(inp=>inp.addEventListener('change',()=>{const nok=el.querySelector('input[value=nok]').checked;el.classList.toggle('is-nok',nok);el.querySelector('.check-note').hidden=!nok;if(row===APAR_ROW)$('p-apar-expiry').required=!nok;updatePhotoRow(row);}));}
  for(const btn of document.querySelectorAll('[data-photo]'))btn.addEventListener('click',()=>{const item=ITEMS.find(i=>i.row===Number(btn.dataset.photo));openCamera('p2h',item.row,item.label);});
}
function updatePhotoRow(row){const image=state.pPhotos[row],item=ITEMS.find(i=>i.row===row),nok=document.querySelector(`input[name="st-${row}"][value="nok"]`).checked;const txt=document.querySelector(`[data-photo-status="${row}"]`),thumb=document.querySelector(`[data-thumb="${row}"]`),button=document.querySelector(`[data-photo="${row}"]`);if(image){thumb.src=image.dataUrl;thumb.hidden=false;txt.textContent=`✓ Foto ${image.capturedAt}`;txt.style.color='#047857';button.textContent='↻ Ulangi Foto';} else{thumb.hidden=true;txt.textContent=item.point?'Foto wajib':(nok?'Foto wajib karena NOK':'Foto opsional');txt.style.color='';button.textContent='📷 Ambil Foto';}}
function renderClean(){
 const arr=window.FleetPdf.cleanAreas;
 $('clean-photogrid').innerHTML=arr.map((x,i)=>{
 const p=state.cPhotos[x.key];
 return `<div class="photo-card"><b>${String(i+1).padStart(2,'0')}. ${safe(x.label)} *</b>${p?`<img class="photo-big" src="${p.dataUrl}" alt="Foto bukti pembersihan"><small>${safe(p.capturedAt)}</small>`:'<span style="font-size:34px">📷</span><small>Belum ada foto - wajib</small>'}<button class="btn-photo" type="button" data-clean-photo="${x.key}">${p?'↻ Ulangi Foto':'📷 Buka Kamera Langsung'}</button></div>`;
 }).join('');
 for(const btn of document.querySelectorAll('[data-clean-photo]'))btn.onclick=()=>openCamera('clean',btn.dataset.cleanPhoto,btn.closest('.photo-card').querySelector('b').textContent);
}
function gatherP2H(){const d={checklist_version:P2H_SCHEMA,person_name:selectedMasterValue('p-person'),role:selectedMasterValue('p-role'),truck:value('p-truck'),container:value('p-container'),plate:selectedMasterValue('p-plate'),apar_expiry_date:value('p-apar-expiry'),kilometer:value('p-km'),inspection_date:value('p-date'),inspection_time:value('p-time'),additional_notes:value('p-notes'),checks:{}};for(const item of ITEMS){const status=document.querySelector(`input[name="st-${item.row}"]:checked`)?.value||'';d.checks[item.row]={number:item.number,label:item.label,status,note:document.querySelector(`[data-note="${item.row}"]`).value.trim()};}d.checks[APAR_ROW].expiry_date=d.apar_expiry_date;d.master_selection=formMasterSelection({person_name:'p-person',role:'p-role',plate:'p-plate'});return d;}
function validCalendarDate(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;}
function validTime(s){return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);}
function validationError(message,target){const e=new Error(message);e.target=target;throw e;}
function requiredField(v,label,id,max){if(!v||!v.replace(/[\u0000-\u001f]/g,' ').trim()||v==='__other__')validationError(label+' wajib diisi.',()=>$(id));if(v.length>max)validationError(label+' maksimal '+max+' karakter.',()=>$(id));}
function requiredMaster(id,v,label,max){requiredField(v,label,value(id)===OTHER?id+'-other':id,max);}
function checkDate(v,label,id){if(!validCalendarDate(v)||Number(v.slice(0,4))<100)validationError(label+' wajib diisi dengan tanggal yang valid.',()=>$(id));}
function checkTime(v,label,id){if(!validTime(v))validationError(label+' wajib diisi dengan jam yang valid.',()=>$(id));}
function checkPhoto(photo,label,target){if(!photo||!validDraftImage(photo.dataUrl,'image/jpeg',450000)||!String(photo.capturedAt||'').trim()||String(photo.capturedAt).length>80)validationError('Foto evidence wajib / tidak valid: '+label+'. Ambil foto melalui kamera langsung.',target);}
function validateP2H(d){
 requiredMaster('p-person',d.person_name,'Nama pembuat',80);ensureMasterChoice('p-person',d.person_name,'p2h');ensureMasterChoice('p-role',d.role,'p2h');ensureMasterChoice('p-plate',d.plate,'p2h');requiredMaster('p-role',d.role,'Peran pembuat',30);
 requiredField(d.truck,'Truck','p-truck',50);requiredField(d.container,'Container','p-container',50);requiredMaster('p-plate',d.plate,'Nomor polisi',24);requiredField(d.kilometer,'Kilometer','p-km',24);
 checkDate(d.inspection_date,'Tanggal pemeriksaan','p-date');checkTime(d.inspection_time,'Jam pemeriksaan','p-time');
 if(d.additional_notes.length>300)validationError('Catatan tambahan maksimal 300 karakter.',()=> $('p-notes'));
 for(const item of ITEMS){const row=item.row,check=d.checks[row],label='Item '+item.number+' - '+item.label,group=()=>document.querySelector(`[data-row="${row}"]`);
  if(!['ok','nok'].includes(check.status))validationError('Checklist belum diisi: '+label,group);
  if(row===APAR_ROW&& (check.status==='ok'||d.apar_expiry_date))checkDate(d.apar_expiry_date,'Expired Date APAR','p-apar-expiry');
  if(check.status==='nok'&&!check.note)validationError('Keterangan NOK wajib: '+label,()=>document.querySelector(`[data-note="${row}"]`));
  if(check.note.length>72)validationError('Keterangan maksimal 72 karakter: '+label,()=>document.querySelector(`[data-note="${row}"]`));
  if(item.point||check.status==='nok'||state.pPhotos[row])checkPhoto(state.pPhotos[row],label,()=>document.querySelector(`[data-photo="${row}"]`));
 }return true;
}
function gatherClean(){return {driver:selectedMasterValue('c-driver'),plate:selectedMasterValue('c-plate'),type:value('c-type'),date:value('c-date'),master_selection:formMasterSelection({driver:'c-driver',plate:'c-plate',type:'c-type'})};}
function validateClean(d=gatherClean()){
 requiredMaster('c-driver',d.driver,'Nama driver',80);requiredMaster('c-plate',d.plate,'Nomor polisi',24);
 requiredField(d.type,'Jenis pembersihan','c-type',100);ensureMasterChoice('c-driver',d.driver,'clean');ensureMasterChoice('c-plate',d.plate,'clean');ensureMasterChoice('c-type',d.type,'clean');
 checkDate(d.date,'Tanggal kegiatan','c-date');
 for(const a of window.FleetPdf.cleanAreas)checkPhoto(state.cPhotos[a.key],a.label,()=>document.querySelector(`[data-clean-photo="${a.key}"]`));return true;
}
// A review is bound to the exact form data and evidence, not just a visible step.
// Fingerprints are runtime-only; restored review pages are rebuilt and validated.
const reviewStep=key=>key==='p2h'?state.step:key==='clean'?state.cleanStep:state.passDrafts[key].step;
function reviewContent(key){const data=key==='p2h'?gatherP2H():key==='clean'?gatherClean():gatherPass(key);const photos=key==='p2h'?state.pPhotos:key==='clean'?state.cPhotos:state.passDrafts[key].photos;return {data,photos};}
function reviewFingerprint(key){const {data,photos}=reviewContent(key);return JSON.stringify([data,Object.keys(photos).sort().map(k=>[k,photos[k].dataUrl,photos[k].capturedAt,photos[k].label])]);}
function approveReview(key){state.reviewed[key]=reviewFingerprint(key);}
function requireReview(key){if(reviewStep(key)!==(key==='p2h'?3:2)||!state.reviewed[key]||state.reviewed[key]!==reviewFingerprint(key))validationError('Periksa kembali data pada tahap Review sebelum Generate PDF & Simpan.');}
function canAdvance(key){return !state.active&&!draftBooting&&!draftSlots[key].conflict&&!draftIsSaved(key);}
function clearValidation(){document.querySelectorAll('.validation-invalid').forEach(el=>el.classList.remove('validation-invalid'));document.querySelectorAll('[data-fc-invalid]').forEach(el=>{el.removeAttribute('aria-invalid');el.removeAttribute('data-fc-invalid');});document.querySelectorAll('.validation-inline').forEach(el=>el.remove());}
function setFormStep(key,n){
 if(key==='p2h'){setStep(n);return;}
 const prefix=key==='clean'?'clean':passPrefix(key),root=key==='clean'?$('clean-view'):$('pass-panel-'+key);
 if(key==='clean')state.cleanStep=n;else state.passDrafts[key].step=n;
 $(prefix+'-step-1').hidden=n!==1;$(prefix+'-step-2').hidden=n!==2;
 for(const el of root.querySelectorAll('.stepper [data-step]')){const i=Number(el.dataset.step);el.classList.toggle('current',i===n);el.classList.toggle('done',i<n);}
 clearError();updateDraftLocks();updateDraftStatus();if(!draftRestoring)window.scrollTo({top:0,behavior:'smooth'});
}
function editReviewedForm(key){if(!canAdvance(key)||draftSlots[key].pending)return;delete state.reviewed[key];if(key==='p2h')clearSignature();clearValidation();setFormStep(key,1);markDraft(key);}
function handleFormError(key,e,signature=false){
 clearValidation();
 if(!signature){delete state.reviewed[key];if(key==='p2h'&&!draftSlots[key].pending)clearSignature();setFormStep(key,1);if(!draftSlots[key].pending)markDraft(key);}
 alertError(e.message);const target=typeof e.target==='function'?e.target():null;
 if(target){const box=target.closest('.check-row,.photo-card,.signature-frame,.select-other-field')||target;box.classList.add('validation-invalid');target.setAttribute('aria-invalid','true');target.setAttribute('data-fc-invalid','');const msg=document.createElement('small');msg.className='validation-inline';msg.textContent=e.message;box.insertAdjacentElement('afterend',msg);requestAnimationFrame(()=>{const focus=target.matches('input,select,textarea,button,canvas')?target:target.querySelector('input,select,textarea,button');focus?.focus({preventScroll:true});box.scrollIntoView({behavior:'smooth',block:'center'});});}
}
function reviewMeta(fields){return `<div class="review-meta">${fields.map(([a,b])=>`<div class="review-field"><small>${safe(a)}</small><b>${safe(b)}</b></div>`).join('')}</div>`;}
function reviewGallery(areas,photos){return `<div class="section-title"><div><span>📷</span><b>Review Foto Evidence (${areas.length})</b></div></div><div class="review-gallery">${areas.map(a=>{const p=photos[a.key];return `<div class="review-photo"><img src="${safe(p.dataUrl)}" alt="${safe(a.label)}"><div><b>${safe((a.number?String(a.number).padStart(2,'0')+'. ':'')+a.label)}</b><small>${safe(p.capturedAt)}</small></div></div>`;}).join('')}</div>`;}
function reviewOther(key){
 const {data,photos}=reviewContent(key);let fields,checks='',areas;
 if(key==='clean'){validateClean(data);fields=[['Nama Driver',data.driver],['Nomor Polisi',data.plate],['Jenis Pembersihan',data.type],['Tanggal Kegiatan',data.date]];areas=window.FleetPdf.cleanAreas.map((a,i)=>({...a,number:i+1}));}
 else{validatePass(key,data);fields=[['Nama Checker',data.checker],['Nomor Polisi Kendaraan yang dicheck',data.plate],['Tanggal / Jam',data.date+' • '+data.time],['Jenis Kegiatan',key==='LOADING'?'Loading Pass':'Unloading Pass']];areas=window.FleetPdf.passEvidenceAreas(data,photos);
  checks=`<div class="section-title"><div><span>✓</span><b>Hasil Pemeriksaan Kondisi Truck</b></div></div><div class="review-table-wrap"><table class="review-table"><thead><tr><th>Pemeriksaan</th><th>Jawaban</th><th>Keterangan</th><th>Foto</th></tr></thead><tbody>${window.FleetPdf.passChecks.map(c=>`<tr><td>${safe(c.letter+'. '+c.label)}</td><td><span class="pill ${data.conditions[c.key]==='ya'?'nok':'ok'}">${data.conditions[c.key]==='ya'?'Iya':'Tidak'}</span></td><td>${safe(data[c.key+'_note']||'—')}</td><td>${photos['detail_'+c.key]?'📷 Ya':'—'}</td></tr>`).join('')}</tbody></table></div>`;
 }
 $(key==='clean'?'review-clean':passPrefix(key)+'-review').innerHTML=reviewMeta(fields)+checks+reviewGallery(areas,photos);approveReview(key);setFormStep(key,2);
}
function startReview(key){if(!canAdvance(key))return;clearValidation();try{if(key==='p2h')reviewP2H();else reviewOther(key);markDraft(key);}catch(e){handleFormError(key,e);}}
function goToSign(){if(!canAdvance('p2h')||state.step!==2)return;try{validateP2H(gatherP2H());if(!state.reviewed.p2h||state.reviewed.p2h!==reviewFingerprint('p2h'))validationError('Data berubah. Lakukan Review kembali.');setStep(3);markDraft('p2h');}catch(e){handleFormError('p2h',e);}}

function reviewP2H(){const d=gatherP2H();validateP2H(d);const fields=[['Pembuat',d.person_name],['Peran',d.role],['No. Polisi',d.plate],['Truck',d.truck],['Container',d.container],['Kilometer',d.kilometer],['Tanggal / Jam',`${d.inspection_date} • ${d.inspection_time}`],['Foto Evidence',`${Object.keys(state.pPhotos).length} foto`]];const rows=ITEMS.map((item,i)=>{const s=d.checks[item.row],has=!!state.pPhotos[item.row];return `<tr><td>${i+1}</td><td>${safe(item.row===APAR_ROW?'Alat Pemadam Api (APAR)':item.label)}${item.row===APAR_ROW?`<small style="display:block;color:#334155">Expired Date: ${safe(d.apar_expiry_date?d.apar_expiry_date.split('-').reverse().join('/'):'Tidak diketahui')}</small>`:''}${s.note?`<small style="display:block;color:#64748b">${safe(s.note)}</small>`:''}</td><td><span class="pill ${s.status}">${s.status.toUpperCase()}</span></td><td>${has?'📷 Ya':'—'}</td></tr>`;}).join('');const photosPreview=ITEMS.filter(item=>state.pPhotos[item.row]).map(item=>{const p=state.pPhotos[item.row];return `<div class="review-photo"><img src="${p.dataUrl}" alt="Foto ${safe(item.label)}"><div><b>${safe(item.point?'Item '+item.number+' / Titik '+item.point:'Item '+item.number+' - '+item.label)}</b><small>${safe(p.capturedAt)} • ${safe(d.checks[item.row].status.toUpperCase())}</small></div></div>`;}).join('');$('review-p2h').innerHTML=`<div class="review-meta">${fields.map(([a,b])=>`<div class="review-field"><small>${a}</small><b>${safe(b)}</b></div>`).join('')}</div><div style="overflow-x:auto"><table class="review-table"><thead><tr><th>No.</th><th>Pemeriksaan</th><th>Status</th><th>Foto</th></tr></thead><tbody>${rows}</tbody></table></div><div class="section-title"><div><span>📷</span><b>Review Foto Evidence (${Object.keys(state.pPhotos).length})</b></div></div><div class="review-gallery">${photosPreview}</div>${d.additional_notes?`<div class="notice"><span>📝</span><div><b>Catatan</b><p>${safe(d.additional_notes)}</p></div></div>`:''}`;approveReview('p2h');setStep(2);}
function resetP2H(){
 if(state.active)return;
 delete state.reviewed.p2h;$('review-p2h').replaceChildren();clearValidation();state.pPhotos={};state.pId=null;state.pSaved=false;state.lastPdf=null;
 for(const id of ['p-person','p-role','p-plate']){$(id).value='';syncOtherInput(id);}
 for(const id of ['p-truck','p-container','p-km','p-notes'])$(id).value='';
 $('p-date').value=dateStr();$('p-time').value=timeStr();
 renderChecklist();clearSignature();setStep(1);clearSavedResultLinks();$('save-result').hidden=true;$('p2h-view').hidden=false;
}
function resetClean(){
 if(state.active)return;
 delete state.reviewed.clean;$('review-clean').replaceChildren();clearValidation();state.cPhotos={};state.cId=null;state.cSaved=false;
 for(const id of ['c-driver','c-plate']){$(id).value='';syncOtherInput(id);}
 $('c-type').selectedIndex=0;$('c-date').value=dateStr();renderClean();setFormStep('clean',1);
 clearSavedResultLinks();$('save-result').hidden=true;$('clean-view').hidden=false;clearError();
}

// Separate tab drafts: switching activities must not mix photos or identities.
const passModes=['UNLOADING','LOADING'];
const passPrefix=mode=>'pass-'+mode.toLowerCase();
const passField=(mode,key)=>passPrefix(mode)+'-'+key;
function renderPassForms(){
 $('pass-forms').innerHTML=passModes.map(mode=>{
  const id=passPrefix(mode),title=mode==='LOADING'?'Loading':'Unloading';
  return `<section id="pass-panel-${mode}" role="tabpanel" aria-labelledby="pass-tab-${mode}" ${mode!==state.passMode?'hidden':''}>
   <div class="stepper" aria-label="Tahapan ${title} Pass"><span class="current" data-step="1"><i>1</i> Form &amp; Foto</span><span data-step="2"><i>2</i> Review</span></div><div id="${id}-step-1">
   <div class="section-title"><div><span>01</span><b>Identitas Pemeriksaan ${title}</b></div><small>* Wajib diisi</small></div>
   <div class="fields-grid"><label>Nama Checker *<input id="${id}-checker" maxlength="80" placeholder="Ketik nama checker" autocomplete="off" required></label>
    <div class="select-other-field"><label for="${id}-plate">Nomor Polisi Kendaraan yang dicheck *</label><select id="${id}-plate" aria-controls="${id}-plate-other" required><option value="">-- Pilih nomor polisi --</option></select><label class="other-field" id="${id}-plate-other-wrap" for="${id}-plate-other" hidden>Nomor polisi lainnya *<input id="${id}-plate-other" maxlength="24" placeholder="Ketik nomor polisi" disabled></label></div>
    <label>Tanggal Kegiatan *<input id="${id}-date" type="date" required></label><label>Jam Kegiatan *<input id="${id}-time" type="time" required></label>
   </div><div class="section-title"><div><span>02</span><b>Foto Evidence ${title}</b></div><small>5 foto utama wajib</small></div>
   <div class="notice"><span>📷</span><div><b>Urutan dokumentasi ${title}</b><p>Ambil lima foto utama sesuai urutan kegiatan. Pada Kondisi Dalam Truck, jawab A-D. Jika Iya, isi keterangan dan ambil foto detail.</p></div></div>
   <div id="${id}-photos" class="pass-photo-list"></div>
   <div class="actions"><button type="button" class="btn btn-ghost" id="${id}-new">Reset Form</button><button type="button" class="btn btn-primary" id="${id}-go-review">Next: Review →</button></div></div>
   <div id="${id}-step-2" hidden><div class="section-title"><div><span>✓</span><b>Review Hasil Pemeriksaan ${title}</b></div></div><div class="notice"><span>✓</span><div><b>Seluruh pengisian wajib telah lengkap.</b><p>Periksa identitas, hasil pemeriksaan, keterangan dan foto sebelum menyimpan.</p></div></div><div id="${id}-review"></div><div class="actions"><button type="button" class="btn btn-ghost" id="${id}-edit">← Edit Form</button><button type="button" class="btn btn-primary" id="${id}-submit">Generate PDF &amp; Simpan</button></div></div></section>`;
 }).join('');
 for(const mode of passModes){
  const id=passPrefix(mode),select=$(id+'-plate');for(const plate of MASTER.plates)select.add(new Option(plate,plate));select.add(new Option('Others - Isi manual',OTHER));
  select.onchange=()=>syncOtherInput(id+'-plate');syncOtherInput(id+'-plate');
  $(id+'-plate-other').onblur=e=>e.target.value=e.target.value.toUpperCase().replace(/\s+/g,' ').trim();
  $(id+'-date').value=dateStr();$(id+'-time').value=timeStr();
  $(id+'-new').onclick=()=>resetDraftConfirmed(mode);
  $(id+'-go-review').onclick=()=>startReview(mode);$(id+'-edit').onclick=()=>editReviewedForm(mode);$(id+'-submit').onclick=()=>submitPass(mode);
  $('pass-tab-'+mode).onclick=()=>switchPassMode(mode);
  renderPassPhotos(mode);
 }
}
async function switchPassMode(mode){
 if(state.active||!passModes.includes(mode))return;
 if(state.passDrafts[mode].saved&&!(await restartSavedForm(mode)))return;
 closeCamera();state.passMode=mode;clearError();
 for(const m of passModes){const tab=$('pass-tab-'+m);tab.setAttribute('aria-selected',String(m===mode));tab.classList.toggle('btn-primary',m===mode);tab.classList.toggle('btn-ghost',m!==mode);$('pass-panel-'+m).hidden=m!==mode;}
 rememberDraftView();updateDraftLocks();updateDraftStatus();
}
function renderPassPhotos(mode){
 const id=passPrefix(mode),draft=state.passDrafts[mode],areas=window.FleetPdf.passAreas[mode],checks=window.FleetPdf.passChecks;
 // Preserve six numbered activity steps; inside is a checklist only, not a photo.
 const photoButton=(key,p,detail=false)=>`<button type="button" class="btn-photo${detail?'':' pass-main-photo'}" data-pass-photo="${key}" data-pass-mode="${mode}">${p?'↻ Ulangi Foto':detail?'📷 Ambil Foto':'📷 Buka Kamera Langsung'}</button>`;
 const conditionCards=checks.map(c=>{
  const answer=draft.conditions[c.key],key='detail_'+c.key,p=draft.photos[key],yes=answer==='ya';
  const status=p?'✓ Foto '+p.capturedAt:yes?'Foto wajib karena Iya':answer==='tidak'?'Foto opsional':'Wajib jika Iya / opsional jika Tidak';
  return `<div class="check-row pass-check-row${yes?' is-nok':''}" data-pass-check="${c.key}"><div class="check-row-top"><span class="check-num">${c.letter}</span><div class="check-name">${safe(c.label)} *</div></div>
  <div class="check-controls" role="group" aria-label="${safe(c.letter+'. '+c.label)}">${['ya','tidak'].map(v=>`<label class="radio-label${v==='ya'?' nok':''}"><input type="radio" name="${id}-${c.key}" data-pass-condition="${c.key}" value="${v}" ${answer===v?'checked':''}>${v==='ya'?'Iya':'Tidak'}</label>`).join('')}</div>
  ${yes?`<div class="pass-note-field"><label for="${id}-${c.key}-note">Keterangan *</label><input class="check-note" id="${id}-${c.key}-note" data-pass-note="${c.key}" maxlength="150" required placeholder="Jelaskan kondisi yang ditemukan" value="${safe(draft.notes[c.key]||'')}"></div>`:''}
  <div class="photo-row">${photoButton(key,p,true)}<span class="photo-status" ${p?'style="color:#047857"':''}>${safe(status)}</span>${p?`<img class="photo-thumb" src="${p.dataUrl}" alt="${safe(c.detail)}">`:''}</div></div>`;
 }).join('');
 $(id+'-photos').innerHTML=areas.map((a,i)=>{
  const p=draft.photos[a.key],number=String(i+1).padStart(2,'0');
  const heading=`<div class="pass-evidence-heading"><span class="check-num">${number}</span><b>${safe(a.label)} *</b></div>`;
  if(a.key==='inside')return `<section class="pass-evidence-item pass-inside-card" data-pass-area="inside" aria-labelledby="${id}-inside-title"><div class="pass-evidence-heading"><span class="check-num">${number}</span><b id="${id}-inside-title">${safe(a.label)} *</b></div>
  <div id="${id}-check-section" class="pass-inside-checks" aria-label="Pemeriksaan Kondisi Truck"><div id="${id}-conditions" class="pass-conditions-list">${conditionCards}</div></div></section>`;
  return `<div class="photo-card pass-photo-card" data-pass-area="${a.key}"><b>${number}. ${safe(a.label)} *</b>${p?`<img class="photo-big" src="${p.dataUrl}" alt="${safe(a.label)}"><small>${safe(p.capturedAt)}</small>`:'<span style="font-size:34px" aria-hidden="true">📷</span><small>Belum ada foto - wajib</small>'}${photoButton(a.key,p)}</div>`;
 }).join('');
 for(const el of $(id+'-conditions').querySelectorAll('[data-pass-condition]'))el.onchange=()=>{draft.conditions[el.dataset.passCondition]=el.value;if(el.value==='tidak')delete draft.notes[el.dataset.passCondition];const condition=el.dataset.passCondition,v=el.value;renderPassPhotos(mode);$(id+'-conditions').querySelector(`[data-pass-condition="${condition}"][value="${v}"]`)?.focus({preventScroll:true});};
 for(const note of $(id+'-conditions').querySelectorAll('[data-pass-note]'))note.oninput=()=>{draft.notes[note.dataset.passNote]=note.value;};
 for(const btn of $('pass-panel-'+mode).querySelectorAll('[data-pass-photo]'))btn.onclick=()=>{const a=areas.find(x=>x.key===btn.dataset.passPhoto),c=checks.find(x=>'detail_'+x.key===btn.dataset.passPhoto);const label=a?String(areas.indexOf(a)+1).padStart(2,'0')+'. '+a.label:c.detail;openCamera('pass',btn.dataset.passPhoto,label,mode);};
}
function resetPass(mode){
 if(state.active)return;
 delete state.reviewed[mode];$(passPrefix(mode)+'-review').replaceChildren();clearValidation();state.passDrafts[mode]={photos:{},conditions:{},notes:{},id:null,saved:false,step:1};
 const id=passPrefix(mode);$(id+'-checker').value='';$(id+'-plate').value='';syncOtherInput(id+'-plate');$(id+'-date').value=dateStr();$(id+'-time').value=timeStr();renderPassPhotos(mode);setFormStep(mode,1);clearError();clearSavedResultLinks();$('save-result').hidden=true;$('pass-view').hidden=false;
}
function gatherPass(mode){
 const id=passPrefix(mode),draft=state.passDrafts[mode];
 return {pass_schema:window.FleetPdf.passSchema,type:mode,checker:value(id+'-checker'),plate:selectedMasterValue(id+'-plate'),master_selection:formMasterSelection({plate:id+'-plate'}),date:value(id+'-date'),time:value(id+'-time'),conditions:{...draft.conditions},...Object.fromEntries(window.FleetPdf.passChecks.map(c=>[c.key+'_note',draft.conditions[c.key]==='ya'?(draft.notes[c.key]||'').trim():'']))};
}
function validatePass(mode,data){
 const id=passPrefix(mode),draft=state.passDrafts[mode],root=$('pass-panel-'+mode);
 requiredField(data.checker,'Nama checker',id+'-checker',80);ensureMasterChoice(id+'-plate',data.plate,mode);requiredMaster(id+'-plate',data.plate,'Nomor polisi kendaraan',24);checkDate(data.date,'Tanggal kegiatan',id+'-date');checkTime(data.time,'Jam kegiatan',id+'-time');
 // Walk the form in visual order, including conditional checks at the inside step.
 for(const a of window.FleetPdf.passAreas[mode]){
  if(a.key!=='inside'){checkPhoto(draft.photos[a.key],a.label,()=>root.querySelector(`[data-pass-photo="${a.key}"]`));continue;}
  for(const c of window.FleetPdf.passChecks){const answer=data.conditions[c.key],label=c.letter+'. '+c.label,card=()=>root.querySelector(`[data-pass-check="${c.key}"]`);if(!['ya','tidak'].includes(answer))validationError('Jawab pemeriksaan: '+label,card);if(answer==='ya')requiredField(data[c.key+'_note'],'Keterangan '+label,id+'-'+c.key+'-note',150);const key='detail_'+c.key;if(answer==='ya'||draft.photos[key])checkPhoto(draft.photos[key],label,()=>root.querySelector(`[data-pass-photo="${key}"]`));}
 }return true;
}

async function submitPass(mode){
 if(!canAdvance(mode)||state.view!=='pass'||state.passMode!==mode)return;const draft=state.passDrafts[mode],data=gatherPass(mode);
 try{validatePass(mode,data);requireReview(mode);}catch(e){return handleFormError(mode,e);}
 setBusy(true,'Membuat PDF '+mode+' PASS...');
 try{
  const health=await checkCloudReady();if(health.passSchemaVersion!==window.FleetPdf.passSchema)throw new Error('Backend belum mendukung Unloading/Loading Pass. Update Code.gs Build R3.11 dan Deploy New version.');
  draft.id=submissionId(mode);
  const photos=Object.fromEntries(window.FleetPdf.passEvidenceAreas(data,draft.photos).map(a=>[a.key,{...draft.photos[a.key],label:a.label}]));
  const bytes=await window.FleetPdf.passReport(data,photos,draft.id);
  await prepareDraftSubmit(mode);
  const result=await postGAS({action:'savePass',recordId:draft.id,data,photos,pdfDataUrl:await bytesToDataURL(bytes,'application/pdf')});
  await showVerifiedSave(result,draft.id,bytes,mode+' PASS Tersimpan');draft.saved=true;await completeDraft(mode);
 }catch(e){await recoverMasterRejected(mode,e);alertError('Gagal menyimpan: '+e.message+' — Jawaban dan foto belum di-reset.');}finally{setBusy(false);}
}

async function openCamera(kind,key,label,mode){
 if(state.active||draftBooting||reviewStep(kind==='pass'?mode:kind)!==1||draftSlots[kind==='pass'?mode:kind]?.pending||draftSlots[kind==='pass'?mode:kind]?.conflict)return;clearValidation();clearError();
 let clearFollowing=[];
 if(kind==='clean'){
  const areas=window.FleetPdf.cleanAreas,index=areas.findIndex(a=>a.key===key);
  if(index<0){alertError('Jenis foto tidak dikenal.');return;}
  const missing=areas.slice(0,index).find(a=>!state.cPhotos[a.key]);
  if(missing){alertError('Ambil foto '+missing.label+' terlebih dahulu.');return;}
  clearFollowing=areas.slice(index+1).map(a=>a.key).filter(k=>state.cPhotos[k]);
  if(clearFollowing.length&&!confirm('Mengulang foto ini akan mengosongkan foto setelahnya agar urutan dokumentasi tetap benar. Lanjutkan?'))return;
 }
 if(kind==='pass'){
  if(mode!==state.passMode||state.view!=='pass')return;
  const draft=state.passDrafts[mode],areas=window.FleetPdf.passAreas[mode],index=areas.findIndex(a=>a.key===key),insideIndex=areas.findIndex(a=>a.key==='inside');
  if(key==='inside'){alertError('Kondisi Dalam Truck menggunakan pemeriksaan A-D tanpa foto utama.');return;}
  if(index<0){const c=window.FleetPdf.passChecks.find(c=>'detail_'+c.key===key);if(!c){alertError('Jenis foto tidak dikenal.');return;}const missing=areas.slice(0,insideIndex).find(a=>!draft.photos[a.key]);if(missing){alertError('Ambil foto '+missing.label+' terlebih dahulu.');return;}if(!['ya','tidak'].includes(draft.conditions[c.key])){alertError('Jawab '+c.letter+'. '+c.label+' terlebih dahulu.');return;}}
  else{const missing=areas.slice(0,index).find(a=>a.key!=='inside'&&!draft.photos[a.key]);if(missing){alertError('Ambil foto '+missing.label+' terlebih dahulu.');return;}clearFollowing=areas.slice(index+1).filter(a=>a.key!=='inside').map(a=>a.key).filter(k=>draft.photos[k]);if(index<insideIndex)clearFollowing.push(...Object.keys(draft.photos).filter(k=>k.startsWith('detail_')));if(clearFollowing.length&&!confirm('Mengulang foto ini akan mengosongkan foto setelahnya dan detail yang terkait. Lanjutkan?'))return;}
 }
 closeCamera();const cameraRequest={kind,key,label,clearFollowing,mode};state.camera=cameraRequest;$('camera-label').textContent=label;$('camera-meta').textContent='';$('camera-modal').hidden=false;try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('Browser tidak mendukung kamera langsung. Buka melalui HTTPS (GitHub Pages) atau localhost.');const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}}});if(state.camera!==cameraRequest){for(const t of stream.getTracks())t.stop();return;}state.stream=stream;$('camera-video').srcObject=state.stream;await $('camera-video').play();}catch(err){if(state.camera!==cameraRequest)return;closeCamera();alertError('Kamera tidak bisa dibuka: '+(err.message||err.name)+'. Izinkan akses kamera dan gunakan HTTPS.');}}
function closeCamera(){if(state.stream){for(const t of state.stream.getTracks())t.stop();state.stream=null;}$('camera-video').srcObject=null;$('camera-modal').hidden=true;state.camera=null;}
function captureCamera(){const c=state.camera,v=$('camera-video');if(!c||!v.videoWidth)throw new Error('Kamera belum siap.');const ratio=Math.min(1,1280/v.videoWidth,960/v.videoHeight);const w=Math.round(v.videoWidth*ratio),h=Math.round(v.videoHeight*ratio);const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.drawImage(v,0,0,w,h);
  const d=new Date();const ts=d.toLocaleString('id-ID',{hour12:false});const plate=(c.kind==='p2h'?selectedMasterValue('p-plate'):c.kind==='pass'?selectedMasterValue(passField(c.mode,'plate')):selectedMasterValue('c-plate')).toUpperCase().slice(0,28);ctx.fillStyle='rgba(10,17,34,0.80)';ctx.fillRect(0,h-39,w,39);ctx.fillStyle='#fff';ctx.font=`bold ${Math.max(12,Math.round(w/90))}px Arial`;ctx.fillText(`FleetCheck • ${plate||'KENDARAAN'} • ${c.kind==='p2h'?'P2H '+(ITEMS.find(i=>i.row===Number(c.key))?.number||c.key):String(c.label).slice(0,45)}`,12,h-23);ctx.font=`${Math.max(10,Math.round(w/110))}px Arial`;ctx.fillText(`Waktu perangkat: ${ts}`,12,h-8);
  let dataUrl=canvas.toDataURL('image/jpeg',.68);for(const quality of [.60,.52,.45,.38,.32]){if(dataUrl.length<420000)break;dataUrl=canvas.toDataURL('image/jpeg',quality);}if(dataUrl.length>450000)throw new Error('Foto terlalu besar untuk dikirim. Coba arahkan ulang kamera.');const item={dataUrl,capturedAt:ts,label:c.label};if(c.kind==='p2h'){state.pPhotos[c.key]=item;updatePhotoRow(Number(c.key));}else if(c.kind==='pass'){const draft=state.passDrafts[c.mode];for(const key of c.clearFollowing||[])delete draft.photos[key];draft.photos[c.key]=item;renderPassPhotos(c.mode);}else{for(const key of c.clearFollowing||[])delete state.cPhotos[key];state.cPhotos[c.key]=item;renderClean();}closeCamera();markDraft(c.kind==='pass'?c.mode:c.kind);toast('Foto diambil langsung dari kamera.');}
/* Signature canvas: transparent PNG and no upload. */
const sigCanvas=$('signature'),sigCtx=sigCanvas.getContext('2d');sigCtx.lineCap='round';sigCtx.lineJoin='round';sigCtx.strokeStyle='#0f172a';sigCtx.lineWidth=3;
function clearSignature(){sigCtx.clearRect(0,0,sigCanvas.width,sigCanvas.height);state.signatureSigned=false;}
function pointFromEvent(e){const r=sigCanvas.getBoundingClientRect();return {x:(e.clientX-r.left)*sigCanvas.width/Math.max(r.width,1),y:(e.clientY-r.top)*sigCanvas.height/Math.max(r.height,1)};}
sigCanvas.addEventListener('pointerdown',(e)=>{if(state.active||draftBooting||draftSlots.p2h.pending||draftSlots.p2h.conflict)return;state.signing=true;sigCanvas.setPointerCapture(e.pointerId);const p=pointFromEvent(e);sigCtx.beginPath();sigCtx.moveTo(p.x,p.y);e.preventDefault();});
sigCanvas.addEventListener('pointermove',(e)=>{if(!state.signing)return;const p=pointFromEvent(e);sigCtx.lineTo(p.x,p.y);sigCtx.stroke();state.signatureSigned=true;e.preventDefault();});
for(const name of ['pointerup','pointercancel','lostpointercapture'])sigCanvas.addEventListener(name,()=>{const wasSigning=state.signing;state.signing=false;if(wasSigning&&state.signatureSigned){clearValidation();clearError();markDraft('p2h');}});
function signaturePNG(){if(!state.signatureSigned)throw new Error('Tanda tangan pembuat belum digambar.');const dat=sigCtx.getImageData(0,0,sigCanvas.width,sigCanvas.height).data;let minX=sigCanvas.width,minY=sigCanvas.height,maxX=0,maxY=0,ink=0;for(let y=0;y<sigCanvas.height;y++)for(let x=0;x<sigCanvas.width;x++){const a=dat[(y*sigCanvas.width+x)*4+3];if(a>85){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);ink++;}}if(ink<80)throw new Error('Tanda tangan terlalu kecil, mohon gambar ulang.');const pad=10;const crop=document.createElement('canvas');crop.width=maxX-minX+1+2*pad;crop.height=maxY-minY+1+2*pad;crop.getContext('2d').drawImage(sigCanvas,minX-pad,minY-pad,crop.width,crop.height,0,0,crop.width,crop.height);return crop.toDataURL('image/png');}
function pdfSafe(s){return String(s??'').normalize('NFKD').replace(/[^\x20-\x7e\xA0-\xFF]/g,'?');}
function widthFit(text,font,maxWidth,size=7,minSize=3.9){let n=size;while(n>minSize&&font.widthOfTextAtSize(text,n)>maxWidth)n-=.2;return n;}
function wrappedLines(text,font,size,maxWidth,maxLines){const out=[];let line='';for(const word of pdfSafe(text).split(/\s+/)){const candidate=line?line+' '+word:word;if(font.widthOfTextAtSize(candidate,size)>maxWidth&&line){out.push(line);line=word;}else line=candidate;}if(line)out.push(line);return out.slice(0,maxLines);}
function dataBytes(dataUrl){const part=dataUrl.split(',')[1];const bin=atob(part);const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}
function fitImage(image,maxW,maxH){const scale=Math.min(maxW/image.width,maxH/image.height);return {width:image.width*scale,height:image.height*scale};}
async function makeP2HPdf(data,signUrl,recordId){
 return window.FleetPdf.p2h(data,signUrl,recordId,state.pPhotos);
}
async function makeCleanPdf(data,recordId){
 return window.FleetPdf.cleaning(data,state.cPhotos,recordId);
}
function bytesToDataURL(bytes,type){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(new Blob([bytes],{type}));});}
// Only accept HTTPS Apps Script Web App endpoints on Google's actual host.
// The copied URL can be scoped to a Workspace domain or account. Whitespace
// and a trailing slash are harmless configuration typos, not a new endpoint.
function getBackendUrl(){
 const raw=window.FLEETCHECK_CONFIG?.backendUrl;
 if(typeof raw!=='string'||!raw.trim()||raw.includes('PASTE_GOOGLE_APPS_SCRIPT_EXEC_URL_HERE'))return '';
 try{
  const url=new URL(raw.trim());
  if(url.origin!=='https://script.google.com'||url.username||url.password||url.hash)return '';
  const path=url.pathname.replace(/\/+$/,'');
  const valid=/^\/(?:macros(?:\/u\/\d+)?|u\/\d+\/macros|a\/[a-z0-9.-]+\/macros|a\/macros\/[a-z0-9.-]+)\/s\/[A-Za-z0-9_-]+\/exec$/i.test(path);
  if(!valid)return '';
  url.pathname=path;
  return url.href;
 }catch(_){return '';}
}
function backendReady(){return !!getBackendUrl();}
const API_VERSION='R3.3.3';
function checkReply(data,txId){
 if(data?.type!=='FLEETCHECK_RESULT'||data.txId!==txId)throw new Error('Respons backend tidak sesuai request.');
 if(data.apiVersion!==API_VERSION){
  const actual=typeof data.apiVersion==='string'&&/^[A-Za-z0-9._-]{1,40}$/.test(data.apiVersion)?data.apiVersion:'tidak dilaporkan';
  throw new Error(`Versi API backend: ${actual}; diperlukan ${API_VERSION}. Admin: buka URL /exec yang sama dengan config.js, cek versi, lalu update Code.gs dan Deploy > Manage deployments > Edit > New version. Jangan reset form.`);
 }
 if(!data.ok){const err=new Error(data.error||'Permintaan gagal.');err.code=data.errorCode;throw err;}
 return data;
}
let gasQueue=Promise.resolve();
function postGAS(payload){const request=gasQueue.then(()=>postGASUnqueued(payload));gasQueue=request.catch(()=>{});return request;}
async function postGASUnqueued(payload){
 const backendUrl=getBackendUrl();
 if(!backendUrl)throw new Error('URL Google Apps Script /exec belum benar di config.js. Admin: salin Web app URL dari Deploy > Manage deployments, lalu perbarui docs/config.js di GitHub.');
 const txId=uid('TX'),request={...payload,txId,origin:location.origin,clientApiVersion:API_VERSION},body=JSON.stringify(request);
 if(body.length>28000000)throw new Error('Ukuran data melebihi 28 MB. Kurangi ukuran evidence tanpa menghapus foto wajib.');
 // A simple text/plain request avoids a preflight. Apps Script ContentService
 // redirects to googleusercontent.com; browser follows it. Some browsers or
 // policies reject the cross-origin response; fallback retains the same record ID.
 const controller=new AbortController();let timer=setTimeout(()=>controller.abort(),160000),response;
 try{
  const res=await fetch(backendUrl,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body,redirect:'follow',credentials:'omit',signal:controller.signal});
  if(res.ok){try{response=await res.json();}catch(_){} }
 }catch(e){if(controller.signal.aborted)throw new Error('Server belum memberi konfirmasi. Cek Riwayat atau Executions, lalu coba ulang tanpa reset form (ID sama).');}
 finally{clearTimeout(timer);}
 if(response?.type==='FLEETCHECK_RESULT'&&response.txId===txId)return checkReply(response,txId);
 return postGASFrame(request,body,txId,backendUrl);
}
function postGASFrame(request,body,txId,backendUrl){return new Promise((resolve,reject)=>{
 const frame=$('backend-frame');const originRegex=/^https:\/\/(?:[a-z0-9-]+\.)*googleusercontent\.com$|^https:\/\/script\.google\.com$/i;let timer;
 const finish=(err,data)=>{clearTimeout(timer);window.removeEventListener('message',onMessage);try{frame.src='about:blank';}catch(_){}if(err)reject(err);else resolve(data);};
 const onMessage=(e)=>{if(!originRegex.test(e.origin)||e.data?.type!=='FLEETCHECK_RESULT'||e.data.txId!==txId)return;try{finish(null,checkReply(e.data,txId));}catch(err){finish(err);}};
 window.addEventListener('message',onMessage);timer=setTimeout(()=>finish(new Error('Tidak menerima konfirmasi server. Periksa URL /exec, izin Web App, SITE_ORIGIN, dan Apps Script Executions. Cek Riwayat sebelum mencoba ulang.')),160000);
 const form=document.createElement('form');form.method='POST';form.action=backendUrl;form.target=frame.name;form.enctype='application/x-www-form-urlencoded';form.style.display='none';const input=document.createElement('input');input.name='payload';input.value=body;form.appendChild(input);document.body.appendChild(form);try{form.submit();}catch(err){finish(err);}finally{form.remove();}
 });}
async function checkCloudReady(requireP2H=false){
 const health=await postGAS({action:'health'});
 if(requireP2H && (health.p2hChecklistVersion!==P2H_SCHEMA || window.MASTER_P2H.schemaVersion!==P2H_SCHEMA || ITEMS.length!==27))throw new Error('Checklist P2H 27 item belum sinkron. Admin: update Code.gs ke Build R3.6 atau R3.5 dan deploy New version, lalu pastikan GitHub memuat master-map.js terbaru.');
 if(health.masterSchemaVersion!==MASTER_SCHEMA)throw new Error('Backend belum R4.0. Jalankan setupStorage() dan deploy Code.gs versi R4.0.');
 if(!health.storageReady)throw new Error('Storage belum siap. Admin: jalankan setupStorage dan verifyStorage di Apps Script.');
 if(!health.publicSubmit)throw new Error('Admin belum mengaktifkan PUBLIC_SUBMIT=true di Script Properties.');
 if(!health.publicHistory)throw new Error('Admin belum mengaktifkan PUBLIC_HISTORY=true; PDF tidak dapat diunduh kembali.');
 return health;
}
async function sha256Bytes(bytes){
 if(!globalThis.crypto?.subtle)return null;
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function archiveBytes(data){
 if(!data.pdfBase64)throw new Error('PDF arsip kosong.');
 const bytes=dataBytes('data:application/pdf;base64,'+data.pdfBase64);
 if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw new Error('Berkas arsip bukan PDF yang valid.');
 return bytes;
}
async function archivedPdf(data){
 const bytes=archiveBytes(data),actual=await sha256Bytes(bytes);
 if(actual&&data.pdfSha256&&actual!==data.pdfSha256)throw new Error('Checksum unduhan PDF tidak cocok.');
 return bytes;
}
async function showVerifiedSave(result,recordId,bytes,title){
 if(!result.storageVerified||result.recordId!==recordId||!result.fileName||!result.pdfSha256)throw new Error('Server belum memverifikasi baris database dan PDF Drive.');
 const links=[];
 let downloadError='';
 try{
  const hash=await sha256Bytes(bytes);
  const file=hash&&hash===result.pdfSha256?{id:recordId,name:result.fileName,bytes}:await fetchHistoryPdf(recordId);
  links.push(downloadable(file.bytes,file.name));
  const share=document.createElement('button');share.type='button';share.id='result-share-wa';share.className='btn btn-wa';share.textContent='Share to WhatsApp';
  // Verified bytes are already available: no network await inside the share gesture.
  share.onclick=()=>{if(!state.active)openShareDialog(file,true);};links.unshift(share);
 }catch(e){downloadError=' PDF tersimpan, tetapi unduhan langsung belum berhasil; buka Riwayat Form untuk mencoba lagi.';}
 const history=document.createElement('button');history.type='button';history.className='btn btn-ghost';history.textContent='Buka Riwayat Form';history.onclick=()=>setView('history');links.push(history);
 showResult(title,`Dokumen ${recordId} telah diverifikasi di Google Sheets & Drive. PDF asli tersimpan dalam Riwayat Form.${result.alreadySaved?' Laporan ini sudah tersimpan pada percobaan sebelumnya; tidak dibuat duplikat.':''}${downloadError} Pilih Buat Form Baru untuk pemeriksaan berikutnya; nama dan kendaraan boleh sama.`,links);
}
function localPdfFileName(person,date){
 const clean=(String(person).normalize('NFKC').replace(/[\\/:*?"<>|]/g,' ').replace(/\s+/g,' ').trim().replace(/^[=+\-@']+/g,'').slice(0,65)||'Pembuat');
 return `${clean}_${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}.pdf`;
}
function downloadable(bytes,filename){
 const blob=new Blob([bytes],{type:'application/pdf'}),url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download=filename;a.className='btn btn-ghost';a.textContent='⬇ Unduh PDF';
 // Revoke when the link is replaced; do not expire an on-screen link before the user taps it.
 return a;
}
function clearSavedResultLinks(){const target=$('result-links');for(const a of target.querySelectorAll('a[href^="blob:"]'))URL.revokeObjectURL(a.href);target.replaceChildren();}
function showResult(title,message,links=[]){
 $('p2h-view').hidden=true;$('clean-view').hidden=true;$('history-view').hidden=true;$('pass-view').hidden=true;
 $('save-result').hidden=false;$('result-title').textContent=title;$('result-message').textContent=message;
 clearSavedResultLinks();const target=$('result-links');
 for(const link of links){if(link.nodeType)target.appendChild(link);else{const a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=link.label;target.appendChild(a);}}
 clearError();updateDraftStatus();window.scrollTo({top:0,behavior:'smooth'});
}
async function submitP2H(){
 if(!canAdvance('p2h')||state.view!=='p2h')return;let data,sign;
 try{data=gatherP2H();validateP2H(data);requireReview('p2h');}catch(e){return handleFormError('p2h',e);}
 try{sign=signaturePNG();}catch(e){e.target=()=>sigCanvas;return handleFormError('p2h',e,true);}
 setBusy(true,'Membuat PDF P2H dengan 4 evidence per halaman...');
 try{
  await checkCloudReady(true);
  state.pId=submissionId('p2h');
  const bytes=await makeP2HPdf(data,sign,state.pId);
  toast('Menyimpan P2H, foto dan PDF ke Google...');
  const payload={action:'saveP2H',recordId:state.pId,data,
   photos:Object.fromEntries(Object.entries(state.pPhotos).map(([k,p])=>[k,{dataUrl:p.dataUrl,capturedAt:p.capturedAt,label:p.label}])),
   signature:sign,pdfDataUrl:await bytesToDataURL(bytes,'application/pdf')};
  await prepareDraftSubmit('p2h');
  const result=await postGAS(payload);
  await showVerifiedSave(result,state.pId,bytes,'P2H Berhasil Disimpan');state.pSaved=true;await completeDraft('p2h');
 }catch(e){await recoverMasterRejected('p2h',e);alertError('Gagal menyimpan: '+e.message+' — Jawaban dan foto belum di-reset.');}
 finally{setBusy(false);}
}
async function submitClean(){
 if(!canAdvance('clean')||state.view!=='clean')return;
 const data=gatherClean();try{validateClean(data);requireReview('clean');}catch(e){return handleFormError('clean',e);}
 setBusy(true,'Membuat PDF Kebersihan Truck 4 foto...');
 try{
  await checkCloudReady();
  state.cId=submissionId('clean');
  const bytes=await makeCleanPdf(data,state.cId);
  toast('Mengirim 4 foto dan PDF Kebersihan Truck...');
  const payload={action:'saveClean',recordId:state.cId,data,
   photos:Object.fromEntries(Object.entries(state.cPhotos).map(([k,p])=>[k,{dataUrl:p.dataUrl,capturedAt:p.capturedAt,label:p.label}])),
   pdfDataUrl:await bytesToDataURL(bytes,'application/pdf')};
  await prepareDraftSubmit('clean');
  const result=await postGAS(payload);
  await showVerifiedSave(result,state.cId,bytes,'Kebersihan Truck Tersimpan');state.cSaved=true;await completeDraft('clean');
 }catch(e){await recoverMasterRejected('clean',e);alertError('Gagal menyimpan: '+e.message+' — Jawaban dan foto belum di-reset.');}
 finally{setBusy(false);}
}
function historyFilters(){return {search:value('history-search'),dateFrom:value('history-date-from'),dateTo:value('history-date-to'),formType:value('history-form-type')};}
function historyFilterKey(){return JSON.stringify(historyFilters());}
function validateHistoryFilters(f){if((f.dateFrom&&!validCalendarDate(f.dateFrom))||(f.dateTo&&!validCalendarDate(f.dateTo)))throw new Error('Filter tanggal tidak valid.');if(f.dateFrom&&f.dateTo&&f.dateFrom>f.dateTo)throw new Error('Tanggal mulai tidak boleh melebihi tanggal akhir.');}
function clearHistoryDownload(){
 const area=$('history-download-link');for(const a of area.querySelectorAll('a[href^="blob:"]'))URL.revokeObjectURL(a.href);area.replaceChildren();$('history-download-ready').hidden=true;
}
function clearHistorySelection(){state.historySelected.clear();clearHistoryDownload();updateHistoryControls();}
function updateHistoryControls(){
 const selected=state.historySelected,ready=state.historyReady&&state.historyKey===historyFilterKey(),usable=ready&&!state.active;
 for(const id of ['history-search','history-date-from','history-date-to','history-form-type','history-reset'])$(id).disabled=state.active;
 const all=$('history-select-all');all.disabled=!usable||state.historyTotal===0;all.checked=!!state.historySelectingAll||(ready&&state.historyTotal>0&&selected.size===state.historyTotal&&state.historyRecords.every(r=>selected.has(r.recordId)));all.indeterminate=ready&&selected.size>0&&!all.checked;
 $('history-selected-count').textContent=`${selected.size} dari ${state.historyTotal} laporan dipilih`;
 $('history-bulk-download').textContent=`⬇ Download Terpilih (${selected.size})`;$('history-bulk-download').disabled=!usable||!selected.size;
 $('history-clear-selection').disabled=state.active||!selected.size;
 $('history-prev').disabled=!usable||state.historyPage<=1;$('history-next').disabled=!usable||state.historyPage>=state.historyPages;
 for(const c of $('history-table-body').querySelectorAll('[data-select-id]')){c.checked=selected.has(c.dataset.selectId);c.disabled=!usable;c.closest('tr').classList.toggle('is-selected',c.checked);}
 for(const b of $('history-table-body').querySelectorAll('[data-download-id],[data-view-id],[data-share-id],[data-delete-id]'))b.disabled=!usable||b.dataset.hasPdf==='false';
}
function renderHistory(){
 const records=state.historyRecords;
 $('history-table-body').innerHTML=records.length?records.map(r=>`<tr><td class="history-check-cell"><input type="checkbox" data-select-id="${safe(r.recordId)}" aria-label="Pilih ${safe(r.fileName)} (${safe(r.recordId)})"></td><td>${safe(r.date.split('-').reverse().join('/'))}<small>${safe(r.recordId)}</small></td><td>${safe(r.type)}</td><td>${safe(r.person)}</td><td>${safe(r.plate)}</td><td>${safe(r.fileName)}</td><td class="history-action-cell"><button type="button" class="row-action view" data-view-id="${safe(r.recordId)}" data-has-pdf="${!!r.hasPdf}">View</button><button type="button" class="row-action" data-download-id="${safe(r.recordId)}" data-has-pdf="${!!r.hasPdf}">⬇ Download</button><button type="button" class="row-action share-wa" data-share-id="${safe(r.recordId)}" data-has-pdf="${!!r.hasPdf}" aria-label="Share WA ${safe(r.fileName)}">Share WA</button><button type="button" class="row-action delete" data-delete-id="${safe(r.recordId)}">🗑 Hapus</button></td></tr>`).join(''):'<tr><td colspan="7">Tidak ada riwayat yang cocok.</td></tr>';
 for(const c of $('history-table-body').querySelectorAll('[data-select-id]'))c.onchange=()=>{if(state.active||!state.historyReady)return;if(c.checked)state.historySelected.add(c.dataset.selectId);else state.historySelected.delete(c.dataset.selectId);clearHistoryDownload();updateHistoryControls();};
 for(const b of document.querySelectorAll('[data-view-id]'))b.onclick=()=>viewHistoryPdf(b.dataset.viewId);
 for(const b of document.querySelectorAll('[data-download-id]'))b.onclick=()=>downloadFromHistory(b.dataset.downloadId);
 for(const b of document.querySelectorAll('[data-share-id]'))b.onclick=()=>shareFromHistory(b.dataset.shareId);
 for(const b of document.querySelectorAll('[data-delete-id]'))b.onclick=()=>openDeleteDialog(b.dataset.deleteId);
 updateHistoryControls();
}
function resetHistoryRows(){state.historyReady=false;state.historyKey='';state.historyRecords=[];state.historyPage=1;state.historyPages=1;state.historyTotal=0;state.historySelected.clear();renderHistory();$('history-page-info').textContent='Halaman 1 / 1';}
function applyHistoryResult(data,key){
 if(data.historyFilterVersion!==1)throw new Error('Filter riwayat memerlukan backend R3.6. Update Code.gs dan Deploy New version.');
 state.historyRecords=data.records||[];state.historyPage=data.page||1;state.historyPages=data.pages||1;state.historyTotal=data.total||0;state.historyReady=true;state.historyKey=key;
 $('history-page-info').textContent=`Halaman ${state.historyPage} / ${state.historyPages}`;
 $('history-status').textContent=`${state.historyTotal} laporan aktif ditemukan. Ditampilkan maksimal 75 laporan per halaman.`;renderHistory();
}
async function loadHistory(page=1,reset=false){
 if(state.active||state.view!=='history')return;clearTimeout(state.searchTimer);clearHistoryDownload();clearError();
 const filters=historyFilters(),key=JSON.stringify(filters);if(reset||key!==state.historyKey){resetHistoryRows();page=1;}
 if(!backendReady()){resetHistoryRows();$('history-status').textContent='Riwayat cloud tersedia setelah URL Apps Script dikonfigurasi.';return;}
 try{validateHistoryFilters(filters);}catch(e){resetHistoryRows();alertError(e.message);$('history-status').textContent='Periksa rentang tanggal.';return;}
 setBusy(true,'Mengambil Riwayat Form...');
 try{const data=await postGAS({action:'listRecords',page,...filters});applyHistoryResult(data,key);}
 catch(e){resetHistoryRows();alertError('Riwayat gagal dimuat: '+e.message);$('history-status').textContent='Gagal mengambil arsip. Periksa koneksi atau konfigurasi backend.';}
 finally{setBusy(false);}
}
function historyFilterChanged(debounce=false){
 if(state.active)return;clearTimeout(state.searchTimer);clearHistoryDownload();resetHistoryRows();clearError();$('history-status').textContent='Memuat hasil filter baru...';
 if(debounce)state.searchTimer=setTimeout(()=>loadHistory(1,true),350);else loadHistory(1,true);
}
async function selectAllHistory(){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey())return;
 clearHistoryDownload();if(!$('history-select-all').checked){clearHistorySelection();return;}
 const filters=historyFilters(),key=JSON.stringify(filters);state.historySelectingAll=true;setBusy(true,'Memilih semua hasil filter...');clearError();
 try{
  const data=await postGAS({action:'listRecords',page:state.historyPage,...filters,selectAll:true});
  if(data.historyFilterVersion!==1||!Array.isArray(data.selectionIds)||new Set(data.selectionIds).size!==data.total)throw new Error('Daftar pilihan dari backend tidak lengkap. Muat riwayat kembali.');
  state.historySelected=new Set(data.selectionIds);applyHistoryResult(data,key);
 }catch(e){state.historySelected.clear();alertError('Tidak berhasil memilih semua: '+e.message);}
 finally{state.historySelectingAll=false;setBusy(false);}
}
async function fetchHistoryPdf(id,fromDashboard=false){
 const data=await postGAS({action:fromDashboard?'dashboardPdf':'downloadPdf',recordId:id});
 if(data.recordId!==id)throw new Error('ID PDF tidak sesuai dengan dokumen yang dipilih.');
 if(!/^[a-f0-9]{64}$/i.test(String(data.pdfSha256||'')))throw new Error('Checksum PDF arsip tidak tersedia.');
 const bytes=await archivedPdf(data);
 const name=window.FleetHistoryZip?.safePdfName(data.fileName||id+'.pdf')||data.fileName||id+'.pdf';
 return {id,name,bytes};
}
// R3.12: file-based sharing. Never send a Drive URL or a public link to WhatsApp.
// A completed navigator.share() does not confirm delivery to a particular recipient.
let preparedShare=null;
function clearShareDialog(){
 const p=preparedShare;preparedShare=null;if(p)URL.revokeObjectURL(p.url);
 $('share-download').removeAttribute('href');$('share-download').removeAttribute('download');
 $('share-send').disabled=true;$('share-close').disabled=false;
 $('share-file-name').textContent='';$('share-file-size').textContent='';$('share-status').textContent='';
}
function canSharePdf(p){
 try{return !!(window.isSecureContext&&p.file&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[p.file]}));}catch(_){return false;}
}
function openShareDialog(file,shareNow=false){
 const dialog=$('share-modal');if(dialog.open||preparedShare?.pending)return;
 clearShareDialog();
 const blob=new Blob([file.bytes],{type:'application/pdf'});
 const name=window.FleetHistoryZip?.safePdfName(file.name)||file.name;
 let pdfFile=null;try{pdfFile=new File([blob],name,{type:'application/pdf'});}catch(_){}
 const p={id:file.id,name,file:pdfFile,url:URL.createObjectURL(blob),pending:false};preparedShare=p;
 $('share-file-name').textContent=name;$('share-file-size').textContent=(blob.size/1048576).toFixed(2)+' MB · PDF';
 const download=$('share-download');download.href=p.url;download.download=name;
 const supported=canSharePdf(p);$('share-send').disabled=!supported;
 $('share-status').textContent=supported?'PDF siap dibagikan. Pilih WhatsApp pada menu berbagi perangkat, lalu pilih kontak atau grup.':'Browser/perangkat ini tidak mendukung berbagi file PDF langsung. Unduh PDF, lalu lampirkan sebagai dokumen di WhatsApp.';
 dialog.showModal();
 if(shareNow&&supported)sharePreparedPdf();
}
function sharePreparedPdf(){
 const p=preparedShare;if(!p||p.pending||!$('share-modal').open)return;
 if(!canSharePdf(p)){$('share-send').disabled=true;$('share-status').textContent='Berbagi file tidak didukung. Unduh PDF dan kirim melalui WhatsApp.';return;}
 p.pending=true;$('share-send').disabled=true;$('share-close').disabled=true;
 $('share-status').textContent='Membuka menu berbagi perangkat...';
 // Do not await fetch/Blob conversion before share: transient activation expires.
 let operation;
 try{operation=navigator.share({files:[p.file]});}catch(e){operation=Promise.reject(e);}
 Promise.resolve(operation).then(()=>{
  if(preparedShare===p)$('share-status').textContent='Menu berbagi selesai. Pastikan file dikirim ke kontak atau grup yang benar di WhatsApp.';
 },e=>{
  if(preparedShare===p)$('share-status').textContent=e?.name==='AbortError'?'Berbagi dibatalkan atau tidak ada aplikasi tujuan. PDF tetap siap; coba lagi atau unduh file.':'Menu berbagi tidak dapat dibuka. Coba lagi, atau unduh PDF lalu kirim secara manual melalui WhatsApp.';
 }).finally(()=>{p.pending=false;if(preparedShare===p){$('share-send').disabled=!canSharePdf(p);$('share-close').disabled=false;}});
}
async function shareFromHistory(id){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey()||$('share-modal').open)return;
 const row=state.historyRecords.find(r=>r.recordId===id);if(!row?.hasPdf)return;
 clearError();setBusy(true,'Menyiapkan PDF asli untuk Share WA...');let file;
 try{file=await fetchHistoryPdf(id);}catch(e){alertError('Tidak berhasil menyiapkan PDF untuk Share WA: '+e.message);}
 finally{setBusy(false);}
 // The network request may take longer than a user gesture. Show a real button
 // rather than attempting to open the OS share sheet after an await.
 if(file)openShareDialog(file);
}
function showHistoryDownload(blob,name,count){
 clearHistoryDownload();const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.className='btn btn-ghost';a.textContent=count===1?'⬇ Unduh PDF':'⬇ Unduh ZIP ('+count+' PDF)';
 $('history-download-title').textContent=count===1?'PDF dari Google Drive siap diunduh.':`ZIP berisi ${count} PDF dari Google Drive siap diunduh.`;
 $('history-download-text').textContent='Tekan tombol di bawah untuk menyimpan file ke perangkat.';
 $('history-download-link').replaceChildren(a);$('history-download-ready').hidden=false;$('history-download-ready').scrollIntoView({behavior:'smooth',block:'nearest'});toast('Arsip siap. Tekan tombol unduh.');
}
async function downloadFromHistory(id){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey())return;clearHistoryDownload();clearError();setBusy(true,'Mengunduh PDF dari Google Drive...');
 try{const file=await fetchHistoryPdf(id);showHistoryDownload(new Blob([file.bytes],{type:'application/pdf'}),file.name,1);}
 catch(e){alertError('Tidak berhasil mengunduh PDF: '+e.message);}
 finally{setBusy(false);}
}
function historyZipName(filters){const kind={P2H:'P2H',CLEAN:'Kebersihan_Truck',LOADING:'Loading_Pass',UNLOADING:'Unloading_Pass'}[filters.formType]||'All_Form';const period=(filters.dateFrom||filters.dateTo)?`${filters.dateFrom?filters.dateFrom.split('-').reverse().join('-'):'Awal'}_sd_${filters.dateTo?filters.dateTo.split('-').reverse().join('-'):'Akhir'}`:'All_Date';return `Riwayat_${kind}_${period}.zip`;}
async function bulkDownloadHistory(){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey()||!state.historySelected.size)return;
 const ids=[...state.historySelected],filters=historyFilters();clearHistoryDownload();clearError();
 if(ids.length===1){await downloadFromHistory(ids[0]);return;}
 const zip=window.FleetHistoryZip;if(!zip){alertError('Komponen ZIP belum dimuat. Admin: update history-zip.js dan refresh website.');return;}
 if(ids.length>zip.MAX_FILES){alertError(`Pilihan ${ids.length} laporan melebihi batas ${zip.MAX_FILES} PDF per ZIP. Persempit filter dan unduh per kelompok.`);return;}
 const entries=[];let total=0,current='';state.bulkCancelled=false;
 $('history-bulk-progress').hidden=false;$('history-bulk-cancel').disabled=false;$('history-bulk-meter').max=ids.length;$('history-bulk-meter').value=0;
 $('history-bulk-status').textContent=`Menyiapkan 0 / ${ids.length} PDF...`;setBusy(true,'Menyiapkan ZIP...');
 try{
  for(let i=0;i<ids.length;i++){
   if(state.bulkCancelled)throw new Error('Proses dibatalkan.');current=ids[i];$('history-bulk-status').textContent=`Mengambil PDF ${i+1} / ${ids.length}...`;
   const file=await fetchHistoryPdf(current);if(state.bulkCancelled)throw new Error('Proses dibatalkan.');
   total+=file.bytes.length;if(total>zip.MAX_BYTES)throw new Error('Total PDF melebihi batas aman 100 MiB. Persempit filter tanggal dan unduh per kelompok.');
   entries.push(file);$('history-bulk-meter').value=i+1;
  }
  if(state.bulkCancelled)throw new Error('Proses dibatalkan.');current='';$('history-bulk-status').textContent=`Mengemas ${entries.length} PDF ke ZIP...`;
  const archive=zip.pack(entries);showHistoryDownload(archive,historyZipName(filters),ids.length);
 }catch(e){if(state.bulkCancelled)toast('Unduhan dibatalkan; tidak ada ZIP dibuat.');else alertError(`ZIP belum dibuat${current?' (dokumen '+current+')':''}: ${e.message} Tidak ada file yang diabaikan. Coba ulang atau sesuaikan pilihan.`);}
 finally{$('history-bulk-progress').hidden=true;entries.length=0;state.bulkCancelled=false;setBusy(false);}
}
// Preview uses the exact stored PDF, never re-generates a report. PDF.js is
// lazy-loaded solely for rendering; a local Blob/native viewer is the fallback.
const PDFJS_ROOT='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.5.207/';
let pdfjsPromise=null,historyPreview=null;
function loadPdfJs(){if(!pdfjsPromise)pdfjsPromise=import(PDFJS_ROOT+'legacy/build/pdf.min.mjs').then(lib=>{lib.GlobalWorkerOptions.workerSrc=PDFJS_ROOT+'legacy/build/pdf.worker.min.mjs';return lib;}).catch(e=>{pdfjsPromise=null;throw e;});return pdfjsPromise;}
function cleanupHistoryPreview(){
 const p=historyPreview;historyPreview=null;if(p){clearTimeout(p.loadTimer);try{p.task?.cancel();}catch(_){}try{Promise.resolve(p.loading?.destroy()).catch(()=>{});}catch(_){}URL.revokeObjectURL(p.url);}
 const frame=$('history-preview-frame');frame.removeAttribute('src');frame.hidden=true;const canvas=$('history-preview-canvas');canvas.width=1;canvas.height=1;canvas.hidden=true;
 $('history-preview-open').removeAttribute('href');$('history-preview-download').removeAttribute('href');$('history-preview-nav').hidden=true;$('history-preview-zoom').hidden=true;
}
function previewFallback(p){if(historyPreview!==p)return;$('history-preview-nav').hidden=true;$('history-preview-zoom').hidden=true;$('history-preview-canvas').hidden=true;const frame=$('history-preview-frame');frame.src=p.url;frame.hidden=false;$('history-preview-status').textContent='Penampil PDF bawaan browser. Jika halaman tidak tampil lengkap, tekan Buka PDF untuk melihat arsip asli di tab baru.';}
function syncPreviewControls(p){if(historyPreview!==p)return;const busy=p.rendering; $('history-preview-page').textContent=`Halaman ${p.page} / ${p.doc.numPages}`;$('history-preview-prev').disabled=busy||p.page<=1;$('history-preview-next').disabled=busy||p.page>=p.doc.numPages;$('history-preview-minus').disabled=busy||p.zoom<=.5;$('history-preview-plus').disabled=busy||p.zoom>=3;$('history-preview-fit').disabled=busy;}
async function renderPreviewPage(p){
 if(historyPreview!==p||!p.doc||p.rendering)return;p.rendering=true;syncPreviewControls(p);$('history-preview-status').textContent='Merender halaman PDF...';
 try{
  const page=await p.doc.getPage(p.page);if(historyPreview!==p)return;
  const base=page.getViewport({scale:1}),body=$('history-preview-body'),canvas=$('history-preview-canvas');
  const fit=Math.max(.15,Math.min(2,(body.clientWidth-28)/base.width)),viewport=page.getViewport({scale:fit*p.zoom});
  const pixelScale=Math.min(window.devicePixelRatio||1,2,Math.sqrt(8000000/(viewport.width*viewport.height)));
  canvas.width=Math.max(1,Math.floor(viewport.width*pixelScale));canvas.height=Math.max(1,Math.floor(viewport.height*pixelScale));canvas.style.width=Math.round(viewport.width)+'px';canvas.style.height=Math.round(viewport.height)+'px';canvas.hidden=false;
  p.task=page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,transform:pixelScale!==1?[pixelScale,0,0,pixelScale,0,0]:null});await p.task.promise;
  if(historyPreview===p){$('history-preview-status').textContent=`PDF asli • ${p.doc.numPages} halaman • Zoom ${Math.round(p.zoom*100)}%`;body.scrollTop=0;body.scrollLeft=0;}
 }catch(e){if(historyPreview===p)previewFallback(p);}
 finally{p.rendering=false;if(historyPreview===p)syncPreviewControls(p);}
}
async function viewHistoryPdf(id){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey())return;clearError();setBusy(true,'Memuat PDF asli dari Google Drive...');let file;
 try{file=await fetchHistoryPdf(id);}catch(e){alertError('Tidak berhasil membuka PDF: '+e.message);return;}finally{setBusy(false);}
 return openArchivedPdf(file);
}
async function openArchivedPdf(file){
 cleanupHistoryPreview();const url=URL.createObjectURL(new Blob([file.bytes],{type:'application/pdf'})),p={url,page:1,zoom:1,doc:null,loading:null,task:null,rendering:false};historyPreview=p;
 const dialog=$('history-preview-modal');$('history-preview-title').textContent=file.name;$('history-preview-status').textContent='Memuat penampil PDF...';const open=$('history-preview-open'),download=$('history-preview-download');open.href=url;download.href=url;download.download=file.name;dialog.showModal();
 try{
  const lib=await Promise.race([loadPdfJs(),new Promise((_,reject)=>{p.loadTimer=setTimeout(()=>reject(new Error('Penampil PDF belum tersedia.')),20000);})]);clearTimeout(p.loadTimer);if(historyPreview!==p)return;
  p.loading=lib.getDocument({data:file.bytes,isEvalSupported:false,useWasm:false,cMapUrl:PDFJS_ROOT+'cmaps/',cMapPacked:true,standardFontDataUrl:PDFJS_ROOT+'standard_fonts/'});p.doc=await Promise.race([p.loading.promise,new Promise((_,reject)=>{p.loadTimer=setTimeout(()=>reject(new Error('PDF belum selesai dimuat.')),25000);})]);clearTimeout(p.loadTimer);if(historyPreview!==p)return;
  $('history-preview-nav').hidden=false;$('history-preview-zoom').hidden=false;await renderPreviewPage(p);
 }catch(e){clearTimeout(p.loadTimer);try{Promise.resolve(p.loading?.destroy()).catch(()=>{});}catch(_){}previewFallback(p);}
}
function changePreview(pageDelta,zoom){const p=historyPreview;if(!p?.doc||p.rendering)return;if(pageDelta)p.page=Math.max(1,Math.min(p.doc.numPages,p.page+pageDelta));if(zoom!==undefined)p.zoom=Math.max(.5,Math.min(3,zoom));renderPreviewPage(p);}
function openDeleteDialog(id){
 if(state.active||!state.historyReady||state.historyKey!==historyFilterKey())return;const row=state.historyRecords.find(r=>r.recordId===id);if(!row)return;
 if(!window.confirm(`Tahap 1/2 — Anda yakin ingin menghapus dari riwayat?\n\n${row.type}\n${row.person} | ${row.date}\n${row.fileName}\n\nBaris laporan dan evidence akan dihapus dari Google Sheets. PDF dan foto masuk Trash Google Drive. Jejak audit tetap tersimpan.`))return;
 state.deletionTarget=row;
 $('delete-desc').textContent=`Dokumen: ${row.fileName} | ${row.plate} | ID ${row.recordId}`;
 $('delete-actor').value='';$('delete-phrase').value='';$('delete-access-code').value='';$('delete-error').hidden=true;$('delete-confirm').disabled=true;$('delete-modal').hidden=false;$('delete-actor').focus();
}
function closeDeleteDialog(){if(state.active)return;state.deletionTarget=null;$('delete-access-code').value='';$('delete-error').hidden=true;$('delete-modal').hidden=true;}
function validateDeleteDialog(){
 $('delete-confirm').disabled=state.active || !$('delete-actor').value.trim() || !$('delete-access-code').value.trim() || $('delete-phrase').value.trim()!=='HAPUS';
}
async function confirmDeleteFromHistory(){
 const row=state.deletionTarget;if(!row||state.active||!value('delete-actor')||!value('delete-access-code')||value('delete-phrase')!=='HAPUS')return;
 const actor=value('delete-actor'),code=value('delete-access-code');let deleted=false;$('delete-error').hidden=true;
 setBusy(true,'Menghapus laporan dan evidence dari database...');
 try{
  await postGAS({action:'health'}); // Reject mismatched API before destructive request.
  const result=await postGAS({action:'deleteRecord',recordId:row.recordId,confirmRecordId:row.recordId,confirmText:'HAPUS',actorName:actor,accessCode:code});
  if(result.recordId!==row.recordId||!result.deleted||!result.deletionVerified)throw new Error('Server belum mengonfirmasi penghapusan database. Coba lagi dengan dokumen yang sama.');
  clearHistoryDownload();state.historyRecords=state.historyRecords.filter(x=>x.recordId!==row.recordId);state.historySelected.delete(row.recordId);state.deletionTarget=null;$('delete-modal').hidden=true;
  state.historyTotal=Math.max(0,state.historyTotal-1);state.historyPages=Math.max(1,Math.ceil(state.historyTotal/75));deleted=true;renderHistory();
  $('history-status').textContent=`${state.historyTotal} laporan aktif. Dokumen ${row.recordId} dihapus dari database.`;
  toast('Laporan dan evidence terhapus dari Sheets. Folder masuk Trash Drive. Audit tetap ada.');
 }catch(e){$('delete-error').textContent='Gagal menghapus: '+e.message;$('delete-error').hidden=false;}
 finally{$('delete-access-code').value='';setBusy(false);}
 if(deleted)await loadHistory(Math.min(state.historyPage,state.historyPages));
}
function init(){
 initReferenceDropdowns();renderChecklist();renderClean();renderPassForms();$('p-date').value=dateStr();$('p-time').value=timeStr();$('c-date').value=dateStr();
 for(const n of document.querySelectorAll('.nav'))n.onclick=()=>setView(n.dataset.view);
 $('go-review').onclick=()=>startReview('p2h');
 $('back-form').onclick=()=>editReviewedForm('p2h');$('go-sign').onclick=goToSign;$('back-review').onclick=()=>{if(!canAdvance('p2h'))return;try{reviewP2H();markDraft('p2h');}catch(e){handleFormError('p2h',e);}};
 $('go-review-clean').onclick=()=>startReview('clean');$('edit-clean').onclick=()=>editReviewedForm('clean');
 $('clear-sign').onclick=()=>{clearSignature();markDraft('p2h');};
 $('new-p2h').onclick=()=>resetDraftConfirmed('p2h');
 $('new-clean').onclick=()=>resetDraftConfirmed('clean');
 $('submit-p2h').onclick=submitP2H;$('submit-clean').onclick=submitClean;
 $('result-new').onclick=()=>{if(state.active)return;const key=currentDraftKey();if(key&&draftIsSaved(key))void restartSavedForm(key);};
 $('history-search').oninput=()=>historyFilterChanged(true);
 for(const id of ['history-date-from','history-date-to','history-form-type'])$(id).onchange=()=>historyFilterChanged();
 $('history-reset').onclick=()=>{if(state.active)return;for(const id of ['history-search','history-date-from','history-date-to','history-form-type'])$(id).value='';historyFilterChanged();};
 $('history-refresh').onclick=()=>loadHistory(1,true);$('history-prev').onclick=()=>loadHistory(state.historyPage-1);$('history-next').onclick=()=>loadHistory(state.historyPage+1);
 $('history-select-all').onchange=selectAllHistory;$('history-clear-selection').onclick=clearHistorySelection;$('history-bulk-download').onclick=bulkDownloadHistory;
 $('history-bulk-cancel').onclick=()=>{state.bulkCancelled=true;$('history-bulk-cancel').disabled=true;$('history-bulk-status').textContent='Membatalkan setelah permintaan berjalan selesai...';};
 $('history-preview-close').onclick=()=>$('history-preview-modal').close();$('history-preview-modal').addEventListener('close',cleanupHistoryPreview);
 $('history-preview-prev').onclick=()=>changePreview(-1);$('history-preview-next').onclick=()=>changePreview(1);
 $('history-preview-minus').onclick=()=>changePreview(0,(historyPreview?.zoom||1)-.25);$('history-preview-plus').onclick=()=>changePreview(0,(historyPreview?.zoom||1)+.25);$('history-preview-fit').onclick=()=>changePreview(0,1);
 updateHistoryControls();
 $('share-send').onclick=sharePreparedPdf;
 $('share-close').onclick=()=>{if(!preparedShare?.pending)$('share-modal').close();};
 $('share-modal').addEventListener('cancel',e=>{if(preparedShare?.pending)e.preventDefault();});
 $('share-modal').addEventListener('close',()=>{if(!$('share-modal').open)clearShareDialog();});
 $('delete-cancel').onclick=closeDeleteDialog;
 $('delete-actor').oninput=validateDeleteDialog;$('delete-access-code').oninput=validateDeleteDialog;$('delete-phrase').oninput=validateDeleteDialog;
 $('delete-confirm').onclick=confirmDeleteFromHistory;
 $('camera-close').onclick=closeCamera;
 $('camera-capture').onclick=()=>{try{captureCamera();}catch(e){alertError(e.message);}};
 window.addEventListener('pagehide',closeCamera);
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.camera)closeCamera();});
 wireMasterUI();FleetDashboard.init({post:postGAS,fetchPdf:fetchHistoryPdf,openPdf:openArchivedPdf,closePdf:()=>{if($('history-preview-modal').open)$('history-preview-modal').close();cleanupHistoryPreview();$('history-preview-title').textContent='Preview PDF';$('history-preview-status').textContent='';},visible:()=>state.view==='dashboard'});wireDraftEvents();
 if(!backendReady())toast('Penyimpanan belum terhubung: periksa URL Apps Script pada config.js.');
}

/* R3.14 - per-form durable draft. No credentials, archive PDFs or history are stored.
   IndexedDB transactions use a revision check and tombstones to prevent stale tabs
   overwriting a newer draft or resurrecting one after reset/verified submission. */
const DRAFT_KEYS=['p2h','clean','LOADING','UNLOADING'];
const draftSlots=Object.fromEntries(DRAFT_KEYS.map(key=>[key,{rev:0,latest:undefined,worker:null,status:'empty',at:null,pending:false,conflict:false,loaded:false,dirty:false}]));
let draftDb=null,draftBooting=true,draftStoreError='',draftRestoring=false;
const draftLabels={p2h:'P2H',clean:'Kebersihan Truck',LOADING:'Loading Pass',UNLOADING:'Unloading Pass'};
const draftFieldIds=key=>key==='p2h'?['p-person','p-person-other','p-role','p-role-other','p-truck','p-container','p-plate','p-plate-other','p-km','p-date','p-time','p-apar-expiry','p-notes']:key==='clean'?['c-driver','c-driver-other','c-plate','c-plate-other','c-type','c-date']:['checker','plate','plate-other','date','time'].map(x=>passField(key,x));
const currentDraftKey=()=>state.view==='pass'?state.passMode:['history','master','dashboard'].includes(state.view)?null:state.view;
const draftId=key=>key==='p2h'?state.pId:key==='clean'?state.cId:state.passDrafts[key].id;
const draftIsSaved=key=>key==='p2h'?state.pSaved:key==='clean'?state.cSaved:state.passDrafts[key].saved;
function clearRecordId(key){if(key==='p2h')state.pId=null;else if(key==='clean')state.cId=null;else state.passDrafts[key].id=null;}
function submissionId(key){
 // Only a pending, unconfirmed request can reuse its ID. Every new report,
 // including exactly matching person/date/vehicle data, gets a fresh ID.
 if(draftSlots[key].pending){const previous=draftId(key);if(!previous)throw new Error('ID retry tidak tersedia. Periksa Riwayat sebelum reset.');return previous;}
 return uid(key==='p2h'?'P2H':key==='clean'?'CLEAN':key);
}
async function restartSavedForm(key){
 if(state.active||!draftIsSaved(key))return false;
 const slot=draftSlots[key];
 if(slot.conflict){alertError('Draft sudah berubah di tab lain. Muat ulang halaman sebelum membuat form baru.');return false;}
 // A failed tombstone must not silently resurrect a committed report after reload.
 if(draftDb&&slot.dirty){setBusy(true,'Menyelesaikan draft laporan sebelumnya...');let ok=false;try{ok=await queueDraft(key,null);}finally{setBusy(false);}if(!ok){alertError('Laporan sebelumnya tersimpan, tetapi draft lokal belum dapat dibersihkan. Coba kembali atau muat ulang dan periksa Riwayat.');return false;}}
 slot.pending=false;slot.dirty=false;clearRecordId(key);
 if(key==='p2h')resetP2H();else if(key==='clean')resetClean();else resetPass(key);
 updateDraftLocks();updateDraftStatus();return true;
}
function openDraftDB(){return new Promise((resolve,reject)=>{
 let req;try{req=indexedDB.open('fleetcheck-local-drafts:'+(location.pathname.replace(/[^/]*$/,'')||'/'),1);}catch(e){reject(e);return;}
 req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('forms'))req.result.createObjectStore('forms',{keyPath:'key'});};
 req.onerror=()=>reject(req.error||new Error('IndexedDB tidak tersedia.'));req.onblocked=()=>reject(new Error('Penyimpanan draft sedang diblokir tab lain.'));
 req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();if(draftDb===db){draftDb=null;draftStoreError='Penyimpanan berubah. Muat ulang halaman.';updateDraftStatus();}};resolve(db);};
});}
function readDrafts(db){return new Promise((resolve,reject)=>{const tx=db.transaction('forms','readonly'),req=tx.objectStore('forms').getAll();tx.oncomplete=()=>resolve(req.result);tx.onabort=tx.onerror=()=>reject(tx.error||req.error||new Error('Draft tidak dapat dibaca.'));});}
function writeDraft(key,expected,data){return new Promise((resolve,reject)=>{
 const db=draftDb;if(!db){reject(new Error('Penyimpanan browser tidak tersedia.'));return;}
 let tx;try{tx=db.transaction('forms','readwrite',{durability:'strict'});}catch(_){try{tx=db.transaction('forms','readwrite');}catch(e){reject(e);return;}}
 const store=tx.objectStore('forms'),req=store.get(key),rev=expected+1,at=Date.now();let conflict=false;
 req.onsuccess=()=>{if((req.result?.rev||0)!==expected){conflict=true;tx.abort();return;}store.put({key,rev,at,data});};
 tx.oncomplete=()=>resolve({rev,at});tx.onabort=()=>{const error=conflict?new Error('Draft berubah di tab lain. Muat ulang halaman untuk melanjutkan.'):tx.error||new Error('Draft gagal disimpan.');if(conflict)error.draftConflict=true;reject(error);};
 tx.onerror=()=>{}; // onabort is the final outcome, not request success.
});}
function snapshotDraft(key){
 const fields=Object.fromEntries(draftFieldIds(key).map(id=>[id,$(id).value]));
 const base={schema:1,form:key,fields,id:draftId(key),pending:draftSlots[key].pending};
 if(key==='p2h')return {...base,step:state.step,checks:Object.fromEntries(ITEMS.map(i=>[i.row,{status:document.querySelector(`input[name="st-${i.row}"]:checked`)?.value||'',note:document.querySelector(`[data-note="${i.row}"]`).value}])),photos:{...state.pPhotos},signature:state.signatureSigned?sigCanvas.toDataURL('image/png'):null};
 if(key==='clean')return {...base,step:state.cleanStep,photos:{...state.cPhotos}};
 const d=state.passDrafts[key];return {...base,step:d.step,photos:{...d.photos},conditions:{...d.conditions},notes:{...d.notes}};
}
function queueDraft(key,data){
 const slot=draftSlots[key];if(!slot||draftBooting||draftRestoring)return Promise.resolve(false);
 slot.dirty=true;
 if(slot.conflict||!draftDb){slot.status=slot.conflict?'conflict':'error';updateDraftStatus();return Promise.resolve(false);}
 slot.latest=data;slot.status='saving';updateDraftStatus();
 if(slot.worker)return slot.worker;
 slot.worker=(async()=>{
  try{while(slot.latest!==undefined){const next=slot.latest;slot.latest=undefined;const result=await writeDraft(key,slot.rev,next);slot.rev=result.rev;slot.at=result.at;slot.status=next===null?'empty':'saved';if(slot.latest!==undefined)slot.status='saving';else slot.dirty=false;updateDraftStatus();}return true;}
  catch(e){slot.latest=undefined;slot.conflict=!!e.draftConflict;slot.status=slot.conflict?'conflict':'error';slot.error=e.name==='QuotaExceededError'?'Kapasitas penyimpanan browser tidak cukup.':e.message;updateDraftLocks();updateDraftStatus();return false;}
  finally{slot.worker=null;}
 })();return slot.worker;
}
function markDraft(key){if(draftBooting||draftRestoring||!draftSlots[key]||draftIsSaved(key)||draftSlots[key].pending||draftSlots[key].conflict)return;try{void queueDraft(key,snapshotDraft(key));}catch(e){draftSlots[key].status='error';draftSlots[key].error=e.message;updateDraftStatus();}}
function updateDraftStatus(){
 const el=$('draft-status');if(!el)return;const key=currentDraftKey();el.hidden=!key||!$('save-result').hidden;if(el.hidden)return;
 const slot=draftSlots[key];const status=draftBooting?'loading':slot.conflict?'conflict':!draftDb?'error':slot.status;
 el.dataset.status=status;
 const messages={loading:['Memulihkan draft...','Mohon tunggu sampai penyimpanan lokal siap.'],empty:['Auto-Save aktif','Draft tersimpan di browser ini saat kamu mulai mengisi.'],saving:['Menyimpan draft...','Jangan refresh sebelum penyimpanan selesai.'],saved:['Draft tersimpan','Perubahan disimpan di perangkat ini.'],restored:['Draft pengisian berhasil dipulihkan','Lanjutkan pengisian dari data sebelumnya.'],error:['Draft belum tersimpan',slot.error||draftStoreError||'Penyimpanan browser tidak tersedia. Jangan tutup atau refresh halaman.'],conflict:['Draft berubah di tab lain','Muat ulang halaman ini sebelum melanjutkan. Data di tab lain tidak ditimpa.']};
 const [title,detail]=messages[status]||messages.empty;$('draft-title').textContent=title;$('draft-detail').textContent=detail+(slot.at&&['saved','restored'].includes(status)?' Terakhir tersimpan: '+new Date(slot.at).toLocaleString('id-ID')+'.':'');
 $('draft-pending').hidden=!slot.pending;$('draft-pending').textContent=state.active?'Submit sedang diproses. Draft dan Record ID dipertahankan sampai server mengonfirmasi.':'Submit sebelumnya belum terkonfirmasi. Form dikunci untuk menjaga ID dan isi laporan; coba Simpan lagi dengan data yang sama. Jika ingin reset, cek Riwayat terlebih dahulu.';
 $('draft-reset').hidden=reviewStep(key)===1;$('draft-reset').disabled=state.active||draftBooting||slot.conflict;
 $('draft-retry').hidden=status!=='error'||!draftDb||slot.pending;$('draft-retry').disabled=state.active||slot.conflict;
}
function updateDraftLocks(){
 for(const key of DRAFT_KEYS){const slot=draftSlots[key],locked=draftBooting||slot.pending||slot.conflict;
  const selectors=key==='p2h'?['#p2h-step-1 .fields-grid','#p2h-checklist','#p-notes','.signature-frame','.signature-tools']:key==='clean'?['#clean-view .fields-grid','#clean-photogrid']:[`#pass-panel-${key} .fields-grid`,`#${passPrefix(key)}-photos`];
  for(const sel of selectors)for(const el of document.querySelectorAll(sel))el.inert=locked;
  const submit=$(key==='p2h'?'submit-p2h':key==='clean'?'submit-clean':passPrefix(key)+'-submit');if(submit)submit.disabled=state.active||draftBooting||slot.conflict;
  const reset=$(key==='p2h'?'new-p2h':key==='clean'?'new-clean':passPrefix(key)+'-new');if(reset)reset.disabled=state.active||draftBooting||slot.conflict;
  const next=$(key==='p2h'?'go-review':key==='clean'?'go-review-clean':passPrefix(key)+'-go-review');if(next)next.disabled=state.active||draftBooting||slot.conflict;
  const edit=$(key==='p2h'?'back-form':key==='clean'?'edit-clean':passPrefix(key)+'-edit');if(edit)edit.disabled=state.active||draftBooting||slot.pending||slot.conflict;
 }
 for(const id of ['p2h-view','clean-view','pass-forms'])$(id).inert=state.active||draftBooting;
 for(const n of document.querySelectorAll('.nav'))n.disabled=draftBooting;
 for(const mode of passModes)$('pass-tab-'+mode).disabled=state.active||draftBooting;
}
function rememberDraftView(){try{if(['p2h','clean','pass'].includes(state.view))sessionStorage.setItem('fleetcheck-last-form',JSON.stringify({view:state.view,mode:state.passMode}));}catch(_){} }
function validDraftImage(s,mime,max){return typeof s==='string'&&s.length<=max&&s.startsWith('data:'+mime+';base64,')&&/^[A-Za-z0-9+/=]+$/.test(s.slice(s.indexOf(',')+1));}
function restoredPhotos(raw,keys){const out={};for(const key of keys){const p=raw?.[key];if(p&&validDraftImage(p.dataUrl,'image/jpeg',450000)&&typeof p.capturedAt==='string'&&p.capturedAt.length<=100)out[key]={dataUrl:p.dataUrl,capturedAt:p.capturedAt,label:String(p.label||'').slice(0,180)};}return out;}
async function restoreDraft(key,record){
 const slot=draftSlots[key];slot.rev=record.rev;slot.at=record.at;const d=record.data;if(d===null)return;
 if(!d||d.schema!==1||d.form!==key||!d.fields)throw new Error('Format draft tidak dikenali. Reset Form hanya jika kamu yakin ingin menghapus draft ini.');
 for(const id of draftFieldIds(key))if(typeof d.fields[id]==='string'){const el=$(id),v=d.fields[id];if(el.tagName==='SELECT'&&v&&!Array.from(el.options).some(o=>o.value===v)){const opt=new Option(v+' (pilihan lama - periksa ulang)',v);opt.dataset.stale='true';el.add(opt);}el.value=v;}
 for(const id of (key==='p2h'?['p-person','p-role','p-plate']:key==='clean'?['c-driver','c-plate']:[passField(key,'plate')]))syncOtherInput(id);
 const prefix=key==='p2h'?'P2H':key==='clean'?'CLEAN':key;const id=typeof d.id==='string'&&new RegExp('^'+prefix+'-[0-9]{8}-[A-Z0-9]{6,16}$').test(d.id)?d.id:null;
 slot.pending=!!(d.pending&&id);
 if(key==='p2h'){
  state.pId=id;state.pPhotos=restoredPhotos(d.photos,ITEMS.map(i=>String(i.row)));
  for(const item of ITEMS){const row=Number(item.row),check=d.checks?.[row],el=document.querySelector(`[data-row="${row}"]`);if(['ok','nok'].includes(check?.status)){el.querySelector(`input[value="${check.status}"]`).checked=true;const nok=check.status==='nok';el.classList.toggle('is-nok',nok);el.querySelector('.check-note').hidden=!nok;if(row===APAR_ROW)$('p-apar-expiry').required=!nok;}if(typeof check?.note==='string')el.querySelector('.check-note').value=check.note.slice(0,72);updatePhotoRow(row);}
  clearSignature();if(validDraftImage(d.signature,'image/png',3000000)){const img=new Image();img.src=d.signature;await img.decode();sigCtx.drawImage(img,0,0,sigCanvas.width,sigCanvas.height);state.signatureSigned=true;}
  if([2,3].includes(d.step)||slot.pending){try{reviewP2H();if(d.step===3||slot.pending)setStep(3);}catch(_){delete state.reviewed.p2h;if(!slot.pending)clearSignature();setStep(1);}}else setStep(1);
 }else if(key==='clean'){state.cId=id;state.cPhotos=restoredPhotos(d.photos,window.FleetPdf.cleanAreas.map(a=>a.key));renderClean();if(d.step===2||slot.pending){try{reviewOther(key);}catch(_){delete state.reviewed[key];setFormStep(key,1);}}}
 else{const draft=state.passDrafts[key];draft.id=id;draft.photos=restoredPhotos(d.photos,[...window.FleetPdf.passAreas[key].filter(a=>a.key!=='inside').map(a=>a.key),...window.FleetPdf.passChecks.map(c=>'detail_'+c.key)]);for(const c of window.FleetPdf.passChecks){if(['ya','tidak'].includes(d.conditions?.[c.key]))draft.conditions[c.key]=d.conditions[c.key];if(draft.conditions[c.key]==='ya'&&typeof d.notes?.[c.key]==='string')draft.notes[c.key]=d.notes[c.key].slice(0,150);}renderPassPhotos(key);if(d.step===2||slot.pending){try{reviewOther(key);}catch(_){delete state.reviewed[key];setFormStep(key,1);}}}
 slot.status='restored';
}
async function initializeDrafts(){
 draftRestoring=true;updateDraftLocks();updateDraftStatus();let timer;
 try{const db=await Promise.race([openDraftDB(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Penyimpanan draft tidak merespons.')),6000);})]);clearTimeout(timer);draftDb=db;
  const records=await readDrafts(db);for(const key of DRAFT_KEYS){const rec=records.find(r=>r.key===key);if(rec)try{await restoreDraft(key,rec);}catch(e){draftSlots[key].status='error';draftSlots[key].error=e.message;}draftSlots[key].loaded=true;}
 }catch(e){draftDb?.close();draftDb=null;draftStoreError=e.message+' Data hanya ada dalam sesi ini.';}finally{clearTimeout(timer);draftRestoring=false;draftBooting=false;updateDraftLocks();}
 try{const last=JSON.parse(sessionStorage.getItem('fleetcheck-last-form')||'null');if(last&&['p2h','clean','pass'].includes(last.view)){if(passModes.includes(last.mode))switchPassMode(last.mode);setView(last.view);}}catch(_){}
 updateDraftLocks();updateDraftStatus();if(masterDeferred){updateMasterDropdowns();masterDeferred=false;}void refreshMasters();
}
async function prepareDraftSubmit(key){
 const slot=draftSlots[key];if(draftBooting||slot.conflict)throw new Error('Draft belum siap atau telah berubah di tab lain.');
 const old=slot.pending;slot.pending=true;updateDraftLocks();updateDraftStatus();
 const ok=await queueDraft(key,snapshotDraft(key));
 // If the browser never provided durable storage, preserve existing submit capability,
 // but explicitly warn that a reload can lose the draft and retry ID.
 if(!ok&&draftDb){slot.pending=old;updateDraftLocks();updateDraftStatus();throw new Error('Draft belum tersimpan aman. Jangan refresh; coba lagi setelah penyimpanan lokal tersedia.');}
 if(!ok&&!draftDb)toast('Penyimpanan draft tidak tersedia. Jangan refresh saat submit.');
}
async function completeDraft(key){
 const slot=draftSlots[key];slot.pending=false;const ok=await queueDraft(key,null);if(!draftDb)slot.dirty=false;updateDraftLocks();updateDraftStatus();
 if(ok||!draftDb)clearRecordId(key);
 if(!ok&&draftDb)$('result-message').textContent+=' Peringatan: draft lokal belum berhasil dihapus. Jika muncul lagi setelah refresh, cek Riwayat terlebih dahulu; ID yang sama mencegah duplikasi.';
}
async function resetDraftConfirmed(key){
 if(state.active||draftBooting||draftSlots[key].conflict)return;
 const slot=draftSlots[key];const extra=slot.pending?' Submit sebelumnya mungkin sudah masuk ke Riwayat. Pastikan dahulu sebelum membuat laporan baru.':'';
 if(!confirm('Reset Form '+draftLabels[key]+'? Seluruh jawaban, foto, keterangan dan tanda tangan pada form ini akan dihapus. Draft lain tidak terpengaruh.'+extra))return;
 setBusy(true,'Menghapus draft lokal...');let ok=false;try{ok=await queueDraft(key,null);}finally{setBusy(false);}
 if(!ok&&draftDb){alertError('Draft tidak berhasil dihapus. Jangan lanjutkan sebelum masalah penyimpanan lokal selesai.');return;}
 slot.pending=false;slot.dirty=false;slot.status=ok?'empty':'error';if(key==='p2h')resetP2H();else if(key==='clean')resetClean();else resetPass(key);updateDraftLocks();updateDraftStatus();if(!ok)toast('Form sesi ini di-reset; penyimpanan browser tidak tersedia.');
}
function wireDraftEvents(){
 for(const key of DRAFT_KEYS){const root=$(key==='p2h'?'p2h-view':key==='clean'?'clean-view':'pass-panel-'+key);
  for(const event of ['input','change'])root.addEventListener(event,e=>{if(e.target.matches('input,select,textarea')){if(!draftBooting&&!draftRestoring&&!draftSlots[key].pending){delete state.reviewed[key];clearValidation();if(reviewStep(key)!==1){if(key==='p2h')clearSignature();setFormStep(key,1);}}markDraft(key);}});
  root.addEventListener('focusout',e=>{if(e.target.id?.endsWith('-plate-other'))markDraft(key);});
 }
 $('draft-reset').onclick=()=>{const key=currentDraftKey();if(key)void resetDraftConfirmed(key);};$('draft-retry').onclick=()=>{const key=currentDraftKey();if(key)markDraft(key);};
 window.addEventListener('beforeunload',e=>{if(DRAFT_KEYS.some(key=>draftSlots[key].dirty&&!draftSlots[key].conflict&&!draftIsSaved(key))||state.signing){e.preventDefault();e.returnValue='';}});
 window.addEventListener('pagehide',()=>{if(state.signing&&state.signatureSigned)markDraft('p2h');});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.signing&&state.signatureSigned)markDraft('p2h');});
 void initializeDrafts();
}

/* R4.0 master data: no secrets or editable master list in the deployed JS.
   Only the active list is cached locally. Admin credentials live in memory until
   leaving the workspace / idle timeout; every mutation is authorized server-side. */
const MASTER_SCHEMA=1;
const MASTER_CACHE_KEY='fleetcheck-active-master-v1:'+location.pathname.replace(/[^/]*$/,'');
const emptyMaster=()=>({personRoles:[],roles:[],plates:[],cleaningTypes:[]});
let masterLoaded=false,masterCached=false,masterRefreshPromise=null,masterDeferred=false,masterNeedsReload=false;
let masterAdmin=null,masterEntries=null,masterKind='personnel',masterEditing=null,masterTimer=null,masterUIBusy=false,masterEpoch=0;
const masterNames={personnel:'Personel',roles:'Peran',vehicles:'Kendaraan',cleaning:'Jenis Pembersihan'};
const masterFields=()=>({'p-person':MASTER.personRoles.map(x=>x.name),'c-driver':MASTER.personRoles.map(x=>x.name),'p-role':MASTER.roles,'p-plate':MASTER.plates,'c-plate':MASTER.plates,'pass-loading-plate':MASTER.plates,'pass-unloading-plate':MASTER.plates,'c-type':MASTER.cleaningTypes});
function checkedMaster(m){
 if(!m||!Array.isArray(m.personRoles)||!['roles','plates','cleaningTypes'].every(k=>Array.isArray(m[k])&&m[k].length<=2000&&m[k].every(v=>typeof v==='string'&&v&&v.length<=100))||m.personRoles.length>2000||!m.personRoles.every(p=>typeof p.name==='string'&&p.name&&p.name.length<=80&&m.roles.includes(p.role)))throw new Error('Format Master Data tidak valid.');
 return m;
}
function readMasterCache(){try{const v=JSON.parse(localStorage.getItem(MASTER_CACHE_KEY)||'null');if(v&&v.schema===MASTER_SCHEMA){const checked=checkedMaster(v.master);masterCached=true;return checked;}}catch(_){}return emptyMaster();}
function setMasterStatus(text,mode){const el=$('master-sync-status');el.textContent=text;el.dataset.status=mode;}
function replaceMasterOptions(id,entries,keep=true){
 const el=$(id);if(!el)return;const old=keep?el.value:'';
 const placeholder=id==='c-type'?'-- Pilih jenis pembersihan --':el.options[0]?.textContent||'-- Pilih --';
 el.replaceChildren(new Option(placeholder,''));for(const entry of entries)el.add(new Option(entry,entry));
 if(id!=='c-type')el.add(new Option('Others - Isi manual',OTHER));
 // Preserve exact historical draft selection, even if a master entry was edited
 // or deactivated. Never silently convert it into an Others/manual selection.
 if(old&&!Array.from(el.options).some(o=>o.value===old)){const opt=new Option(old+' (pilihan lama - periksa ulang)',old);opt.dataset.stale='true';el.add(opt);}
 el.value=old;if(id!=='c-type')syncOtherInput(id);
}
function updateMasterDropdowns(){for(const [id,entries] of Object.entries(masterFields()))replaceMasterOptions(id,entries);}
function applyMasterResponse(r){
 if(r.masterSchemaVersion!==MASTER_SCHEMA)throw new Error('Backend belum mendukung Master Data R4.0. Update Code.gs dan deploy New version.');
 MASTER=checkedMaster(r.master);masterLoaded=true;masterCached=true;
 try{localStorage.setItem(MASTER_CACHE_KEY,JSON.stringify({schema:MASTER_SCHEMA,master:MASTER}));}catch(_){}
 if(draftBooting||state.active){masterDeferred=true;}else{updateMasterDropdowns();masterDeferred=false;}
 setMasterStatus('Master Data terbaru dimuat dari Google Sheets.','ok');
}
async function refreshMasters(){
 if(masterRefreshPromise)return masterRefreshPromise;
 if(state.active){masterDeferred=true;return;}
 setMasterStatus('Memuat pilihan Master Data...','loading');
 masterRefreshPromise=(async()=>{try{applyMasterResponse(await postGAS({action:'getMaster'}));}catch(e){masterLoaded=false;setMasterStatus((masterCached?'Menggunakan cache master terakhir. ':'Master Data belum tersedia. ')+e.message+' • Coba Muat Ulang.','error');}finally{masterRefreshPromise=null;}})();return masterRefreshPromise;
}
function ensureMasterChoice(id,v,key){
 // A pending retry can confirm the prior committed record even when a master
 // changed. The backend checks existing IDs before validating a NEW record.
 if(draftSlots[key]?.pending||(!masterLoaded&&!masterCached))return;
 if(v&&value(id)!==OTHER&&!masterFields()[id]?.includes(v))validationError('Pilihan '+(id==='c-type'?'jenis pembersihan':'master')+' sudah berubah / tidak aktif. Pilih ulang.',()=>$(id));
}
function formMasterSelection(ids){return Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,value(id)!==OTHER]));}
async function recoverMasterRejected(key,e){
 if(e.code!=='MASTER_SELECTION_CHANGED')return false;
 // Server guarantees this rejection happened before any new report write.
 draftSlots[key].pending=false;delete state.reviewed[key];if(key==='p2h')clearSignature();setFormStep(key,1);await queueDraft(key,snapshotDraft(key));
 masterNeedsReload=true;return true;
}
function masterMessage(text,error=false){const el=$('master-message');el.textContent=text;el.classList.toggle('alert',error);el.hidden=!text;}
function lockMaster(){masterEpoch++;clearTimeout(masterTimer);masterAdmin=null;masterEntries=null;masterEditing=null;$('master-code').value='';$('master-actor').value='';$('master-login').hidden=false;$('master-admin-panel').hidden=true;$('master-editor').hidden=true;$('master-rows').replaceChildren();masterMessage('');}
function keepMasterSession(){clearTimeout(masterTimer);masterTimer=setTimeout(()=>{if(masterUIBusy){keepMasterSession();return;}lockMaster();masterMessage('Sesi admin berakhir. Masukkan kode kembali.');},300000);}
function masterBusy(flag){masterUIBusy=flag;for(const el of $('master-view').querySelectorAll('button,input,select'))el.disabled=flag;}
function showMasterAdmin(r){
 if(r.masterAdminAuthVersion!==2||typeof r.adminActor!=='string'||!r.adminActor)throw new Error('Backend admin belum R4.1. Update Code.gs dan Deploy New version.');
 if(!r.entries||!Object.keys(masterNames).every(k=>Array.isArray(r.entries[k])))throw new Error('Respons admin tidak valid.');
 applyMasterResponse(r);masterEntries=r.entries;$('master-login').hidden=true;$('master-admin-panel').hidden=false;$('master-code').value='';keepMasterSession();renderMasterTable();
}
async function masterAdminRequest(action,extra={}){if(!masterAdmin)throw new Error('Masuk Master Data terlebih dahulu.');return postGAS({action,actor:masterAdmin.actor,masterCode:masterAdmin.code,...extra});}
async function loginMaster(){
 if(masterUIBusy||state.active)return;const actor=value('master-actor'),code=$('master-code').value.trim();if(!actor||code.length<16){masterMessage('Isi nama admin dan kode minimal 16 karakter.',true);return;}
 const epoch=masterEpoch;masterBusy(true);masterMessage('Memeriksa akses administrator...');
 try{const r=await postGAS({action:'adminMaster',actor,masterCode:code});if(epoch!==masterEpoch||state.view!=='master')return;showMasterAdmin(r);masterAdmin={actor:r.adminActor,code};masterMessage('Akses pengelolaan aktif.');}catch(e){if(epoch===masterEpoch){$('master-code').value='';masterMessage(e.message,true);}}finally{masterBusy(false);}
}
function renderMasterTable(){
 if(!masterEntries)return;
 for(const b of document.querySelectorAll('[data-master-tab]')){b.classList.toggle('active',b.dataset.masterTab===masterKind);b.setAttribute('aria-selected',String(b.dataset.masterTab===masterKind));}
 $('master-table-title').textContent='Master '+masterNames[masterKind];$('master-role-th').hidden=masterKind!=='personnel';
 const query=value('master-search').toLowerCase(),status=value('master-status-filter'),all=masterEntries[masterKind],rows=all.filter(r=>(!status||r.status===status)&&(!query||r.label.toLowerCase().includes(query)));
 $('master-count').textContent=`${rows.length} dari ${all.length} data • ${all.filter(r=>r.status==='ACTIVE').length} aktif`;
 const tbody=$('master-rows');tbody.replaceChildren();
 if(!rows.length){const tr=tbody.insertRow();const td=tr.insertCell();td.colSpan=masterKind==='personnel'?5:4;td.textContent='Tidak ada data sesuai filter.';return;}
 rows.forEach((r,i)=>{const tr=tbody.insertRow();tr.insertCell().textContent=String(i+1);tr.insertCell().textContent=r.label;
  if(masterKind==='personnel')tr.insertCell().textContent=masterEntries.roles.find(x=>x.id===r.roleId)?.label||'—';
  const st=document.createElement('span');st.className='pill '+(r.status==='ACTIVE'?'ok':'nok');st.textContent=r.status==='ACTIVE'?'Active':'Inactive';tr.insertCell().append(st);
  const actions=tr.insertCell();actions.className='master-row-actions';const edit=document.createElement('button');edit.type='button';edit.className='btn btn-ghost btn-small';edit.textContent='Edit';edit.onclick=()=>openMasterEditor(r);const toggle=document.createElement('button');toggle.type='button';toggle.className='btn btn-ghost btn-small';toggle.textContent=r.status==='ACTIVE'?'Nonaktifkan':'Aktifkan';toggle.onclick=()=>toggleMaster(r);actions.append(edit,toggle);
 });
}
function openMasterEditor(row=null){
 if(masterUIBusy||!masterAdmin)return;keepMasterSession();masterEditing={kind:masterKind,row};$('master-editor-title').textContent=(row?'Edit ':'Tambah ')+masterNames[masterKind];$('master-label').maxLength={personnel:80,roles:30,vehicles:24,cleaning:60}[masterKind];$('master-label').value=row?.label||'';
 $('master-role-field').hidden=masterKind!=='personnel';const sel=$('master-role');sel.replaceChildren(new Option('-- Pilih peran aktif --',''));for(const r of masterEntries.roles.filter(r=>r.status==='ACTIVE'||r.id===row?.roleId))sel.add(new Option(r.label+(r.status==='INACTIVE'?' (Inactive)':''),r.id));sel.value=row?.roleId||'';$('master-editor').hidden=false;$('master-label').focus();
}
async function mutateMaster(extra){
 if(!masterAdmin||masterUIBusy||state.active)return;const epoch=masterEpoch;masterBusy(true);masterMessage('Menyimpan perubahan Master Data...');
 try{const r=await masterAdminRequest('mutateMaster',extra);if(epoch!==masterEpoch||state.view!=='master')return;showMasterAdmin(r);masterEditing=null;$('master-editor').hidden=true;masterMessage('Perubahan tersimpan dan daftar dropdown diperbarui.');}
 catch(e){if(epoch===masterEpoch){masterMessage(e.message+' Jika respons terputus, muat ulang data sebelum mencoba lagi.',true);}}
 finally{masterBusy(false);}
}
function saveMasterEditor(){if(!masterEditing)return;const {kind,row}=masterEditing,label=value('master-label'),roleId=kind==='personnel'?value('master-role'):'';if(!label||(kind==='personnel'&&!roleId)){masterMessage('Lengkapi nilai dan peran personel.',true);return;}void mutateMaster({kind,operation:row?'edit':'add',id:row?.id,revision:row?.revision,label,roleId});}
function toggleMaster(row){const status=row.status==='ACTIVE'?'INACTIVE':'ACTIVE';if(confirm(`${status==='INACTIVE'?'Nonaktifkan':'Aktifkan kembali'} ${row.label}? Laporan lama tidak diubah.`))void mutateMaster({kind:masterKind,operation:'status',id:row.id,revision:row.revision,status});}
async function reloadMasterAdmin(){if(!masterAdmin||masterUIBusy)return;const epoch=masterEpoch;masterBusy(true);try{const r=await masterAdminRequest('adminMaster');if(epoch===masterEpoch&&state.view==='master'){showMasterAdmin(r);$('master-editor').hidden=true;masterEditing=null;masterMessage('Master Data dimuat ulang.');}}catch(e){if(epoch===masterEpoch)masterMessage(e.message,true);}finally{masterBusy(false);}}
function wireMasterUI(){
 $('master-unlock').onclick=loginMaster;$('master-lock').onclick=lockMaster;$('master-reload').onclick=reloadMasterAdmin;$('master-add').onclick=()=>openMasterEditor();$('master-save').onclick=saveMasterEditor;$('master-cancel').onclick=()=>{$('master-editor').hidden=true;masterEditing=null;};$('master-sync').onclick=refreshMasters;
 $('master-search').oninput=renderMasterTable;$('master-status-filter').onchange=renderMasterTable;
 for(const b of document.querySelectorAll('[data-master-tab]'))b.onclick=()=>{masterKind=b.dataset.masterTab;$('master-editor').hidden=true;masterEditing=null;$('master-search').value='';renderMasterTable();};
 $('master-code').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void loginMaster();}};
 window.addEventListener('pagehide',lockMaster);
}

init();
