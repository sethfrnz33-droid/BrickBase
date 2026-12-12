/* Website-only adapter: no native bridge, no ECU communication. */
const websiteValues=Object.create(null),websiteBaseValues=Object.create(null);let websiteSimActive=false,websitePreviewPages=new Map(),websiteSavedMaps=null,websiteFieldPreview=null;
const fetch=async()=>new Response(JSON.stringify({error:'Offline website preview — no device I/O'}),{status:503,headers:{'content-type':'application/json'}});
class XMLHttpRequest { constructor(){throw Error('Device upload unavailable in the website preview');} }
import {iniPresentationCatalog} from './core.mjs?v=ini-catalog-v3';
import {createTsReplayEvaluator,replayTsSnapshot,parseTsReplayFixture,auditTsExpressions,tsProjectProperties,selectTsProjectGroup,validateTsPcVariable,summarizeTsDefinition,inspectIniProtocol,iniCommandCatalog,tunerStructure,iniUrlForSignature,matchingIni,parseIni,hex,unhex,le16,pageId,readArgs,outputArgs,writeArgs,burnArgs,getValue,putValue,relative,readBLog,TYPES,makePatch,validatePatch,decodeLiveFrame,calibrationWritePlan,crc32} from './core.mjs?v=ini-catalog-v3';
import {readLocalIni,writeLocalIni,clearLocalIni} from './ini-fast-cache.mjs';
import {loadAxisReversed,mapRow,mapCellNeighbor,copyPreviewField} from './map-layout.mjs';

/* WORKSPACE_APPEARANCE_BEGIN — presentation only; no ECU state, calls or rerender. */
{
 const appearanceOptions=new Set(['brick','ts','haltech','link']);
 const appearanceKey='brickos-workspace-appearance-v1';
 const control=document.getElementById('workspace-style');
 if(control){
  const root=document.documentElement;
  const apply=value=>{
   const style=appearanceOptions.has(value)?value:'brick';
   root.dataset.workspaceStyle=style;
   control.value=style;
   return style;
  };
  let saved='brick';
  try{saved=localStorage.getItem(appearanceKey)||'brick';}catch{}
  apply(saved);
  control.addEventListener('change',()=>{
   const style=apply(control.value);
   try{localStorage.setItem(appearanceKey,style);}catch{}
  });
 }
}
/* WORKSPACE_APPEARANCE_END */

const $=x=>document.querySelector(x);
const escapeHTML=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cleanLabel=x=>String(x).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/_/g,' ');
// Presentation names only. All data comes from the original INI field addresses.
const channelTitle=n=>({RPMValue:'Engine RPM',MAPValue:'Manifold Pressure',TPSValue:'Throttle Position',coolant:'Coolant Temperature',intake:'Intake Temperature',VBatt:'Battery Voltage',lambdaValue:'Measured Lambda',AFRValue:'Measured AFR',vehicleSpeedKph:'Vehicle Speed'}[n]||cleanLabel(n));
const format=x=>x===null||!Number.isFinite(x)?'—':(Math.abs(x)<20 && x!==Math.round(x)?x.toFixed(2):x.toFixed(Math.abs(x)>999?0:1));
const S={route:'overview',status:null,ecuSignature:'',connected:false,definition:null,rawIni:'',
        latest:null,latestMs:0,liveBusy:false,liveHz:20,ecuHz:100,liveMode:'fast',selectedChannel:'rpm',liveSeq:0,liveRttMs:0,liveFallback:false,liveFailureCount:0,liveRxCount:0,liveWindowMs:0,liveDisplayHz:0,liveThroughput:0,liveDurationMs:0,scopeChannels:['rpm','map','tps'],
        search:'',tableSearch:'',tsSelected:'',tsOpen:{},tsStructure:null,settingsCategory:'All',tableCategory:'All',editor:null,field:null,selectStart:0,selection:[0],
        undo:[],redo:[],backups:new Set(),logs:[],viewer:null,viewChannel:'rpm',trace:[],
        signatureMismatch:false,iniRevision:'',iniResolveState:'Not connected',iniExpectedUrl:'',iniBusy:false,iniImportProgress:'Ready — select any plain-text INI file, regardless of its filename.',working:false,firmwareVersion:'',ecuErrorMessage:'',lastWriteError:'',lastWritePhase:'',statusTransportError:'',healthStatusAt:0,healthStatusRtt:null};

// Edits are device-local and transient until the user explicitly verifies/burns.
S.autoRam=true;S.edits=new Map();S.savedBackups=new Map();S.ramPages=new Map();S.ramUncertain=false;S.editorAxes=null;S.editorTable=null;S.axisSelection=null;
const entryKey=(f)=>`${f.page}:${f.name}:${f.offset}`;
// Original is the pre-edit snapshot; expectedRam includes only verified RAM writes.
function expectedRam(e){const b=e.original.slice(),p=S.ramPages.get(e.field.page);if(p)for(let i=0;i<b.length;i++){const v=p.get(e.start+i);if(v!==undefined)b[i]=v.ram;}return b;}
const pendingEntry=e=>e.current.some((v,i)=>v!==e.original[i])||expectedRam(e).some((v,i)=>v!==e.original[i]);
const staged=()=>[...S.edits.values()].filter(pendingEntry);
const ramPlan=()=>calibrationWritePlan(staged().map(e=>({...e,original:expectedRam(e)})));
const ramPending=()=>S.ramPages.size>0;
let autoRamTimer=null;
let browserWriterToken="",browserWriterContext=null;
async function waitForWriter(){
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  const status=await api("/api/status");S.status=status;
  if(!status.ecu_session_connected||status.ecu_signature!==S.ecuSignature||status.ini_sha256!==S.iniRevision)throw Error("ECU or INI changed while waiting");
  if(status.cal_arbiter!==2)throw Error("Update BrickOS firmware for shared calibration");
  if(!status.write_armed&&!status.ts_pc_writer_waiting)return status;
  await new Promise(resolve=>setTimeout(resolve,350));
 }
 throw Error("Calibration writer still busy; edit retained");
}
async function armBrowser(bench,baseline){
 const receipt=await api("/api/arm",{confirm:bench?"ISOLATED_BENCH_RAM_GPIO8":"BENCH_ONLY_ENGINE_STOPPED_BACKUP_SAVED",signature:S.ecuSignature,writer_source:"browser",revision:S.iniRevision,usb_epoch:baseline.usb_disconnects,cal_revision:baseline.cal_revision});
 if(!/^[0-9a-f]{64}$/.test(receipt.writer_token||""))throw Error("No browser transaction token");
 browserWriterToken=receipt.writer_token;browserWriterContext={writer_token:browserWriterToken,revision:S.iniRevision,usb_epoch:baseline.usb_disconnects};return receipt;
}
async function releaseBrowser(){const token=browserWriterToken;browserWriterToken="";browserWriterContext=null;if(token)await api("/api/disarm",{writer_token:token});}
function cancelAutoRam(){clearTimeout(autoRamTimer);autoRamTimer=null;}
function queueAutoRam(){
 cancelAutoRam();if(!S.autoRam)return;
 if(!canApplyRam()){try{if(ramPlan().length)S.autoRam=false;}catch{S.autoRam=false;}return;}
 autoRamTimer=setTimeout(async()=>{autoRamTimer=null;
  if(!S.autoRam)return;
  if(document.hidden||!canApplyRam()){S.autoRam=false;return;}
  // A fresh status read inside applyRam must confirm GPIO8 before any write.
  await applyRam(true);
 },300);
}
function recordRam(c,actual){let p=S.ramPages.get(c.page);if(!p){p=new Map();S.ramPages.set(c.page,p)}for(let i=0;i<actual.length;i++){const pos=c.offset+i,old=c.original[i],next=actual[i],first=p.get(pos)?.original??old;p.set(pos,{original:first,ram:next});for(const e of S.edits.values())if(e.field.page===c.page&&pos>=e.start&&pos<e.start+e.current.length){const j=pos-e.start;if(e.current[j]===old)e.current[j]=next;}}}
function canApplyRam(){try{return !S.working&&!S.ramUncertain&&safeSignature()&&connected()&&ramPlan().length>0}catch{return false}}
const modifiedBytes=()=>staged().reduce((n,e)=>n+e.current.reduce((m,v,i)=>m+(v!==e.original[i]),0),0);
// The editor stages changes locally; only a successful flash verification saves them on ECU.
const pendingOnPage=page=>staged().filter(e=>e.field.page===page);
S.burnState={active:false,visible:false,step:0,title:'',detail:'',started:0,result:'',success:false};
const BURN_STEPS=['Backup','Compare','Write','Flash','Verify'];
let burnClock=null;
function drawBurnStatus(){
 const box=$('#burn-flow'),b=S.burnState;if(!box)return;
 if(!b.visible){box.hidden=true;box.innerHTML='';return;}
 box.hidden=false;
 const elapsed=b.started?((Date.now()-b.started)/1000).toFixed(1)+'s':'—';
 box.innerHTML=`<section class="burn-dialog" role="dialog" aria-modal="true" aria-label="ECU burn status"><div class="burn-kicker">BRICKOS / ECU FLASH</div><h2>${escapeHTML(b.title)}</h2><p class="burn-detail">${escapeHTML(b.detail)}</p><div class="burn-steps">${BURN_STEPS.map((label,i)=>`<span class="${b.step>i+1?'done':b.step===i+1?(b.active?'now':'done'):''}">${label}</span>`).join('')}</div><div class="burn-track"><div style="width:${Math.min(100,Math.max(0,(b.step-1)/4*100))}%"></div></div><div class="burn-footer"><span>${b.active?'Processing · ':'Elapsed · '}<strong id="burn-elapsed">${elapsed}</strong></span>${b.active?'<span class="burn-pulse">ECU communication active</span>':button('burn-dismiss','Close','primary')}</div>${!b.active?`<p class="burn-result ${b.success?'good':'failed'}">${escapeHTML(b.result)}</p>`:''}</section>`;
}
function beginBurn(count,bytes){
 S.burnState={active:true,visible:true,step:1,title:'Preparing burn',detail:`${count} fields · ${bytes} changed bytes. Saving fresh ECU backups first.`,started:Date.now(),result:'',success:false};
 drawBurnStatus();clearInterval(burnClock);burnClock=setInterval(()=>{const e=$('#burn-elapsed');if(e&&S.burnState.active)e.textContent=((Date.now()-S.burnState.started)/1000).toFixed(1)+'s';},150);
}
function burnStep(step,title,detail){if(!S.burnState.active)return;Object.assign(S.burnState,{step,title,detail});drawBurnStatus()}
function endBurn(success,message){clearInterval(burnClock);Object.assign(S.burnState,{active:false,visible:true,success,step:success?5:S.burnState.step,title:success?'Burn complete':'Burn stopped',detail:success?'ECU RAM readback verified after the burn acknowledgment.':'An ECU operation did not complete; check the stage below.',result:message});drawBurnStatus();if(success)setTimeout(()=>{if(!S.burnState.active&&S.burnState.success){S.burnState.visible=false;drawBurnStatus()}},1800);}
function confirmLeaveEditor(nextKey=''){
 if(S.working){toast('ECU operation in progress; wait for the result before navigating',true);return false}
 if(!S.editor||nextKey===S.editor.key)return true;
 const count=pendingOnPage(S.editor.field.page).length;
 if(!count)return true;
 return confirm(`${count} field(s) on this ECU page have changes that are NOT saved.\n\nBurn changes to save them to ECU flash. If you leave now they stay staged in this browser session only, and can be lost on reload or disconnect.\n\nLeave without burning?`);
}
window.addEventListener('beforeunload',e=>{if(staged().length||S.working){e.preventDefault();e.returnValue='';}});

function clearCalibrationSession(){S.autoRam=true;cancelAutoRam();resetSettingPreviews();S.edits.clear();S.backups.clear();S.ramPages.clear();S.savedBackups.clear();S.ramUncertain=false;S.editor=null;S.editorAxes=null;S.editorTable=null;S.axisSelection=null;S.undo=[];S.redo=[]}
// Device-local workspaces: no external network and no reliance on internet access.
const PREF_KEY='brickos.workspace.v38';
function readPrefs(){try{const p=JSON.parse(localStorage.getItem(PREF_KEY)||'{}');return p&&typeof p==='object'?p:{}}catch{return {}}}
const PREF=readPrefs();
S.gaugeSlots=Array.isArray(PREF.gauges)?PREF.gauges.filter(g=>g&&typeof g.name==='string').slice(0,16):[];
S.dashboardLayout=['split','gauges','scope'].includes(PREF.layout)?PREF.layout:'split';
S.scopeNames=Array.isArray(PREF.scope)?PREF.scope.filter(x=>typeof x==='string').slice(0,3):[];
S.tuneFavorites=Array.isArray(PREF.favorites)?PREF.favorites.filter(x=>typeof x==='string').slice(0,24):[];
S.tuneRecent=Array.isArray(PREF.recent)?PREF.recent.filter(x=>typeof x==='string').slice(0,12):[];
S.previewCache=new Map();S.previewContext='';S.previewGeneration=0;S.rangeMode=false;S.tuneCategory='';S.tuneSearch='';S.tuneBrowserOpen=true;S.tuneAtRoot=true;S.tuneGroupOpen=new Map();S.gaugeEdit=null;S.commandOpen=false;S.commandSearch='';
function savePrefs(){try{localStorage.setItem(PREF_KEY,JSON.stringify({gauges:S.gaugeSlots,layout:S.dashboardLayout,scope:S.scopeNames,favorites:S.tuneFavorites,recent:S.tuneRecent}))}catch{if(!S.prefWarningShown){S.prefWarningShown=true;toast('Device preferences will last for this session only',true)}}}
function navHighlight(){document.querySelectorAll('#nav [data-route]').forEach(b=>b.classList.toggle('active',b.dataset.route===(['tables','settings','tuner'].includes(S.route)?'tuning':S.route)))}

const page=$('#page');
function toast(message,isError=false){const p=$('#toast');p.className=isError?'error':'';p.textContent=message;p.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>p.style.display='none',5500)}
function button(action,label,style='',extra=''){return `<button class="btn ${style}" data-action="${action}" ${extra}>${escapeHTML(label)}</button>`}
function pageHeader(index,title,subtitle,extra=''){return `<div class="page-top"><div><p class="eyebrow">BRICKOS / ${index}</p><h1>${escapeHTML(title)}</h1><p class="sub">${escapeHTML(subtitle)}</p></div><div class="btnrow">${extra}</div></div>`}
function notice(msg,style=''){return `<div class="notice ${style}">${msg}</div>`}
function stat(label,value,unit='',sub=''){return `<div class="panel stat"><h3>${escapeHTML(label)}</h3><div class="value">${escapeHTML(value)}<small> ${escapeHTML(unit)}</small></div><p class="tiny">${escapeHTML(sub)}</p></div>`}
function dataRow(a,b,style=''){return `<div class="data-row"><span>${escapeHTML(a)}</span><strong class="${style}">${escapeHTML(b)}</strong></div>`}
function hasDef(){return !!S.definition}
function safeSignature(){return S.ecuSignature && S.definition && S.definition.signature && S.ecuSignature===S.definition.signature}
function connected(){return S.connected && !!S.ecuSignature}
let previewFlight=null;
function resetSettingPreviews(){S.previewCache.clear();S.previewGeneration++;S.previewContext=''}
function settingPreviewable(f){return f&&f.width*f.height===1&&['scalar','bits'].includes(f.kind)&&Number.isFinite(f.scale)&&Number.isFinite(f.translate)&&Number.isInteger(f.byteLength)&&f.byteLength>=1&&f.byteLength<=8&&f.page>=1&&f.offset>=0&&f.offset+f.byteLength<=S.definition?.pageSizes?.[f.page-1]}
function previewLabel(f,v){if(!Number.isFinite(v))return 'Unavailable';if(f.kind==='bits')return (f.options?.[v]&&!/^\$|^INVALID|^reserved$/i.test(f.options[v])?f.options[v]:`Option ${v}`);return `${v.toLocaleString('en-US',{useGrouping:false,maximumSignificantDigits:6})}${f.units?' '+f.units:''}`}
function websiteFieldValues(f){
 if(!f||!Number.isFinite(f.scale)||!Number.isFinite(f.translate))return null;
 const data=websiteSavedMaps&&Object.hasOwn(websiteSavedMaps,f.name)?websiteSavedMaps[f.name]:null;
 if(data&&Array.isArray(data.values)&&data.values.length===f.width*f.height&&data.values.every(Number.isFinite))return data.values;
 const bytes=copyPreviewField(f,websitePreviewPages);
 if(!bytes)return null;
 const local={...relative(f,f.offset),translate:f.translate*f.scale};
 const values=Array.from({length:f.width*f.height},(_,i)=>getValue(bytes,local,i,S.definition.endianness));
 return values.every(Number.isFinite)?values:null;
}
function websiteFieldDetail(){
 if(!websiteFieldPreview)return '';
 const f=websiteFieldPreview,values=websiteFieldValues(f);
 const row=values?values.slice(0,128).map((v,i)=>`<div class="field-item"><span>${values.length===1?'Saved value':('Entry '+(i+1))}</span><strong>${escapeHTML(previewLabel(f,v))}</strong></div>`).join(''):'<p class="hint">No matching value is available in this sample or captured tune. The definition is present.</p>';
 return `<div class="modal gauge-modal" role="presentation"><section class="dialog gauge-dialog" role="dialog" aria-modal="true" aria-label="Offline setting preview"><div class="dialog-head"><div><span class="app-section">SAVED TUNE / OFFLINE ONLY</span><h2>${escapeHTML(cleanLabel(f.name))}</h2></div><button class="btn ghost" data-website-field-close>Close</button></div><p class="tiny">${escapeHTML(f.name)} · Page ${f.page} · ${escapeHTML(f.kind)} · ${escapeHTML(f.type)} · ${f.width} × ${f.height}</p><div class="field-list">${row}</div>${values&&values.length>128?`<p class="hint">Showing 128 of ${values.length} captured values.</p>`:''}<p class="hint">This preview does not communicate with an ECU or change calibration.</p></section></div>`;
}
function settingValue(f){if(S.iniRevision==='website-demo'){const v=websiteFieldValues(f);return `<span class="setting-value">${escapeHTML(v?.length===1?previewLabel(f,v[0]):'No sample value')}</span>`;}if(!settingPreviewable(f))return '<span class="setting-value">Unavailable</span>';const key=entryKey(f);const value=safeSignature()&&connected()?S.previewCache.get(key):null;return `<span class="setting-value" data-setting-preview="${escapeHTML(key)}">${escapeHTML(value?.label||(safeSignature()&&connected()?(staged().length?'Awaiting refresh':'Pending'):'Not connected'))}</span>`}
function updatePreviewNodes(){for(const el of document.querySelectorAll('[data-setting-preview]')){const v=safeSignature()&&connected()?S.previewCache.get(el.dataset.settingPreview):null;el.textContent=v?.label||(safeSignature()&&connected()?(staged().length?'Awaiting refresh':'Pending'):'Not connected');el.classList.toggle('read',v?.ok===true);}}
function previewViewContext(){return !S.editor&&((S.route==='tuning'&&!S.tuneBrowserOpen&&S.tsSelected)||S.route==='settings')&&safeSignature()&&connected()?`${S.ecuSignature}|${S.iniRevision}|${S.route}|${S.tsSelected}|${S.settingsCategory}|${S.search}`:''}
async function pollSettingPreview(){
 const context=previewViewContext();if(context!==S.previewContext){resetSettingPreviews();S.previewContext=context;updatePreviewNodes()}
 if(!context||document.hidden||S.working||S.iniBusy||iniLoadTask||S.liveBusy||S.burnState.active||staged().length||previewFlight||statusInFlight||peerViewBusy||statusPollDue)return;
 const el=[...document.querySelectorAll('[data-setting-preview]')].find(n=>{const r=n.getBoundingClientRect();return r.bottom>0&&r.top<window.innerHeight&&!S.previewCache.has(n.dataset.settingPreview)});
 if(!el)return;
 const key=el.dataset.settingPreview,f=S.definition.cal.find(x=>entryKey(x)===key);if(!settingPreviewable(f))return;
 const generation=S.previewGeneration,def=S.definition;S.previewCache.set(key,{label:'Reading…'});updatePreviewNodes();
 previewFlight=(async()=>{let out;try{const ctl=new AbortController(),deadline=setTimeout(()=>ctl.abort(),2400);let reply;try{const response=await fetch(`/api/background-read?args=${readArgs(def,f.page,f.offset,f.byteLength)}`,{cache:'no-store',signal:ctl.signal});if(!response.ok)throw Error('Read unavailable');reply=await response.json()}finally{clearTimeout(deadline)};const bytes=unhex(reply.hex||'');if(reply.status!==0||bytes.length!==f.byteLength)throw Error('Invalid read');const v=getValue(bytes,relative(f,f.offset),0,def.endianness);if(!Number.isFinite(v))throw Error('Invalid value');out={label:previewLabel(f,v),ok:true}}catch{out={label:'Read unavailable',ok:false}}if(generation===S.previewGeneration&&context===previewViewContext()&&S.definition===def){S.previewCache.set(key,out);updatePreviewNodes()}})();
 try{await previewFlight}finally{previewFlight=null}
}
setInterval(pollSettingPreview,300);
setInterval(()=>{if(S.route==='tuning'&&!S.tuneBrowserOpen&&(!connected()||Date.now()-S.latestMs>750))updateTuneLive();},500);
let peerViewBusy=false,peerRetryAfter=0;const peerSeen=new WeakMap();
function revisionKey(){const r=S.status?.cal_revision;return Number.isInteger(r)?`${S.status.boot_counter??0}:${r}`:null;}
async function pollPeerView(){
 if(Date.now()<peerRetryAfter||peerViewBusy||document.hidden||S.working||S.iniBusy||iniLoadTask||previewFlight||S.liveBusy||statusInFlight||statusPollDue||!S.editor||!safeSignature()||!connected()||S.ramUncertain||S.status?.write_armed||!['tuner','tuning','settings','tables'].includes(S.route))return;
 if(document.activeElement?.matches('input,select,textarea'))return;
 const entries=[S.editor,S.editorAxes?.x,S.editorAxes?.y].filter(Boolean);
 const revision=revisionKey();if(revision===null)return;
 const entry=entries.find(e=>peerSeen.get(e)!==revision);if(!entry)return;
 const def=S.definition,sig=S.ecuSignature,base=entry.original,desired=entry.current;
 const len=entry.field.byteLength;if(!Number.isInteger(len)||len<1||len>1024)return;
 peerViewBusy=true;peerRetryAfter=Date.now()+1000;
 try{
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),2400);let reply;
  try{const res=await fetch(`/api/background-read?args=${readArgs(def,entry.field.page,entry.start,len)}`,{cache:'no-store',signal:ctl.signal});if(!res.ok)return;reply=await res.json();}finally{clearTimeout(timer)}
  const bytes=unhex(reply.hex||'');
  if(reply.status!==0||bytes.length!==len||S.working||S.iniBusy||S.definition!==def||S.ecuSignature!==sig||!connected()||S.ramUncertain||S.status?.write_armed||entry.original!==base||entry.current!==desired||![S.editor,S.editorAxes?.x,S.editorAxes?.y].includes(entry)||document.activeElement?.matches('input,select,textarea'))return;
  if(revisionKey()!==revision)return;peerSeen.set(entry,revision);
  const expected=expectedRam(entry);
  if(hex(bytes)===hex(expected))return;
  // Never discard a verified-but-unburned local write or ambiguous outcome.
  if(S.ramPages.has(entry.field.page)){
    S.ramUncertain=true;S.autoRam=false;cancelAutoRam();
    toast('Another client changed this RAM page; reconcile verified local edits before burning',true);render();return;
  }
  const width=TYPES[entry.field.type];if(!width||len%width)return;
  const next=desired.slice();let conflicts=0;
  for(let at=0;at<len;at+=width){
    const end=at+width,old=base.slice(at,end),live=bytes.slice(at,end),wanted=desired.slice(at,end);
    if(hex(old)!==hex(live)){
      if(hex(old)!==hex(wanted)&&hex(live)!==hex(wanted))conflicts++;
      next.set(live,at); // ECU authority for changed cells; retain disjoint pending cells.
    }
  }
  entry.original=bytes.slice();entry.current=next;
  // Old pre-write recovery metadata cannot authorize a newly rebased edit.
  S.savedBackups.delete(S.ecuSignature+':'+entry.field.page);S.backups.delete(entry.field.page);
  S.undo=[];S.redo=[];resetSettingPreviews();render();
  toast(conflicts?'Peer calibration won overlapping pending edits; disjoint edits retained':'ECU RAM changed on another client; view refreshed',!!conflicts);
 }catch{}finally{peerViewBusy=false}
}
setInterval(pollPeerView,400);


function rebuildTs(){S.tsStructure=S.rawIni?tunerStructure(S.rawIni):null;drawTsTree()}
function menuItems(cat){return cat.entries.flatMap(e=>e.kind==='item'?[e.value]:e.value.items)}
function tuneCategoryDefault(){const cats=S.tsStructure?.categories||[];return cats.find(c=>/fuel/i.test(c.name))?.name||cats[0]?.name||''}
const dsMenuIcons=["data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAADdUlEQVR4nO2WzW8bRRiHf7O7aVSrRWAnqdrEDTTZGLtx6haRpkWiagsUAReEuHDgnD+CIz3yB3DjgjhwBYkzPVRCQi3lQ/VHGidZO96113Z2bc9+zQyHqmlSknTt2BKHfaSVdmdG7/vsOzszC0RERERE/K8howi6WamtEMGSiiyZQoiThBAqALg+T7xxfvrHfmIpw5Z7sr7xDbhvcs4THnvaJoSI1XR9VTdM5Nc276bmzn8VNt5QK7i2Xv5OgohxzuMAwDlP1OuN3F9//4MT4+PIZBYxOzubODP5WjNszKFVsLypfe3S3i2y55V3LCv5OJ/HvKpCVdXV5PTZb/uNOzRBHvi3GAuSe9tkWUY6nca1lasDz5R0fDXAtu2457nXGGMIgmD3UmQZU5MTWy+O73Q6Jy3LmgkTeygV9HyWoI4LCL6vnRCCIGCJZ8/tthXv9bqrW5p2NwgYzGZ7IRF/tThyQdf3Fjhn4Iz9p49ITqxYKj0QAqjX9Vi3211wXRfU9TAxOZUEcKTgsVdxVTdVY1srOA4Fe0FQCAHg6beoKAo8zwMAdHs9yMoJ3L5546X5j1VBrdZQDb1asG0LQRAcOs73/d17zjmMRhOL2VwhTI6BBTeq9RmjVi3YO63dyhwFIQSUOtjUKphPZRCfmMiFyTPQFD+p1OOVcsmkXfvQylm2jSBgkCQJhBA0W21Qz0fm4hI+eu/d0Hn7FsyXty819crDlmkcKCeEgGV3sK03EDv1CmRZgiwrmJw6g7Pnpu+vXE5f7ydfX4KPN2rxemXD3Gk24HnugWNsuwOjZSGVyWL29Qu3AUCW5a3FuXNHrtZjCz4qVVRjq1Sw281Dv7luj8K0KLK5t/DhjeWhnPOhFsmDgqbq2nqh3TDgeR4I2Z9bCAG700OrQ7F05erQ5EILmnq10DSqcB3nwH7quGh1HMynl/DxzcHP3YEE7z0sflnOPwKjPXC+/ygTQsD1fDQsB9kry/j0/etD/wF+qaDr+guUOiB7Nttn9KiDHRrgYm40cqEEZWXsvhcISAGDLD13cFwPzY6HuTez+OzOOyORA0Ku4h9+vifyf/4OhbuQJAImgICMI7V4GV98En7THZkgAHz/06+ivFaEQylOnT6NC2q68PkHy6lRygF9btS//Fa8xAI2o4yN/XHn7TltVFIREREREc/5F8z4rKhFEfoFAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAFBklEQVR4nO2WfVDTdRzH39+NbT/Z2IbDbSjb0BxhTJi5Q5A80JCYxpmc+dA80/4pKZPqsv7xobwLy+N8qhPqTs3Lp9AEU8QHok49DcOJQA0ZyJN4isAY7BF++/aHV2cXZ7Et84+9//++3q/7fL+/z/2AUEIJJZRQnuiQYMIu/VL7Y2HB5vSoqCgkp6Ri0uQ4jFMoF06Nm1jqL5MTRD+kGZIyUtNmwW7vh1wWCa7PixZL/fFTFefoEyEIAO+/u5bMSE1DcfGX4HA4iFYqIAgj+P7Uab8kAxZs67yjv3i5+i/lixcviVQolCgoKIDL5YJYLIYonMGV6ppRSwYseK3mqvnDde+h5Ogxere7hwGAA9/s77tmroFGowHLsgAAj9cLh2Ng1PyABVUxMfCxLNwuJypOl7tKy07QI4cOYnx0NBYtWgSRSARKKRiGgWzs2P7HLmiY/ixxOBzo6upC/NNxOHa0BGq1Gnl5eYiIiAAAEEIglUigT0qUjpYflDWzfsNG2nO/GyaTCR6PB4ODg1AoFCDkAd7e1w2XywWhWAadbupEuTyq9d+yg/IVL1+x4tNhlkV7ezuEQiGUSiUIIaCUYnhoCLHh/dA4LsI92IOfq6/cGg07aIu60Xor/+SJ0m3T9HpwOA+wHo8XTqcTIoYLg/Q2ejpuokuUgl6vAAmJ+lXaSZp9j03wj1y4XE15XK6Hggp6evtQVXkOyYbpmCALh5bfBmf3LTTxZ4DlSaGKnfSRLn7ypkfxgr6oKYgHnLDrqckG8mL2XLJs+cqvK86cg4sKYHFrEDE+Hk+5LiHMcx9tLdaNluaOlEfxwoIhdfJsFS3atQ2r1+Tj9ddehVQqmbH7qz10gkoDQ9IzBMBKDpdD52Y+D4dXgWQ1F9rOarRDj45W/mVzQ9M70xK020diBzTBstM/0NLySmptasLNRgvqzVcRHa2E0WiE1dKA7Vs/waGS4xQA8tauW2WurYPN7kCdXQ4mWge11wzYOzDQe2/b1VrLppE6AnqDGzZvoT9VnoHP54OPHUZ+fj54PB4kEgmcTif6+vogkcmRY8wiAFBd17S0eFfhoQU58yFmuFDz76HdIwMEYgwMOpAzf97ffPy+4us3O5nfGurwa50Z+W+v+XPnccL4tQ7HYJJAIIBKpcL58+ex+s236O4vPifJU7WHARzmcsNoarIBYXFanD1bjmZrM3Jzc0fs8fuKi3cVuop2bMWN62b4fD6wLIshym3jixUZjS2dOHDwIMaMGVOblZWFZaYVtQ+fXfnGWmOP3QmrtRmJiYkwzjOCiYgcscfvCSonqODzOvHKsiXg8/mN7iHKZDyXEgsAn+0oRlVVFXIXLkwCCGQx2k0Pn52ZpK0AQM5cqCkd6L27QDEupt84J00aVEHtFB2slno4nU4AsDEicREAlJRX0X1FO0EAMAwDoVDYeLul4ThGeO8vzJr+0j/1+H3FlRUnccNcA5vNBkKIrb2lae8H6z+mZUf2496dTmRmZkIskZR5KLdVrpli9LfH7wnOmpMNZVQkEhISwLKsNCpSjHGScNjDGZhMJuh0OlCfj/FRjm22YUqFvz0BrZmde76lRYWbsXTJy0hPT7/L4/EshBA3pZRxe7z6XhfAIUCuMUP6vwgCwLqNW2jGTAPq6hsQG6OEKFLeTwhxu91uRW5OdsD8oP0s7P2u0s0M2wSR6oSJ2SnxrcHihhJKKKH8x/kdBVvkF+N7728AAAAASUVORK5CYII=", "data:image/png;base64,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", "data:image/png;base64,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", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAADD0lEQVR4nO1WTUhUURg9973njI6oqDWWqGOK00ICAyPCqECCwKJVLUpIKkJo30K3FrgRWrRwVRQUtWiTi4hK0CgaN2VJNDUzjmKOpU7iNL/v3q+FMwPWvL9msKA5m2F455577ved+70HFFFEEUX832BWF1zyLFIwrhry2itsGNlbZ1n/VyhWyN7laM9RTwi3O7ZD0uEliHB5egWz4WhNc7VjdcsMyjJzSGA4XF9hWBn34wApst4xzMGSgiKZ7xgDs8TXgiWDssQspVbeeoNSmdktGQNkSXL8gadNsJRBRWYQAN6vJUivOHFOOOsJQZHzr6Blhb6pEH2OJEHp/wtxFeEUh9OuwGmTs7zO6lJc73Dm7zBfnJ9aJOWhlwbffSNjtjXEkr6Xec8BosxvYf1FYr6nd86dPpC3QZFuNhd5e9oEdfJm96hX45Jc9IToQyRpSujJ1xgA4P5iBF3P50yV8WCNHcMd+q/B2YAPgDu3wZn1JKbW4nCXl6BS0c+5q0yGq2zjcnDSLiMDEEoIzMdVOO3GjQsGvACO5TZI6bYNtFSht62mYDdx8M0SDfvXTOV1Z5MbgF9jUKfXswIHPyNsRraucRcAb26DmfWFDn4mAWYMqvt6x860pgf1hVcL9DaSAgMDQAjEVcQEwWWXUS7LadOENoeCe10Nplt+fGKOQgmR1gVWUxyhFEelLKHBrmR1D1XbMNJZ/5uu98vMIwUAXnxP4EpTBbbZtMO7pgoMza7jdTDctt9V/cnI3Lg/PNT/MYyhliroyGI5JTC68CPnM3d9+4mNYzCguVQa7G6tvaYlNOFf7ZEYGxMkYkbmAIALgRIGnNpdq1vxZ76VAQBXtZ5vnI0ALvSDwQUBRIa8DISgqBkmF6SbSSntD0KQbmU4WXtjcJMDQJD+vtl0qAYbc04xIoBziprZOMM3gspJdy5mB3Uwro7cnV7q1yIG4tytwnyLORFSRLg1HSIbY15tXeHWU2QA0Dc5T/4kN9x0h8zw4IjL9Jg5OR6ksIkD7SmVcaOr8e9/OxZRRBFF/IP4CZBxRG5P1zgeAAAAAElFTkSuQmCC", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAGH0lEQVR4nO2XbUyb5RrHf7yWwWHgBgMEYRtSGS8D4qbbyZpsdBqzyYlnpsYdTzb9MLJkWzLc0S/TJZIajSfqITmek1i/uCVmmW+L2MqxyAjTNLOjmwIHpQzaM9qxtg99gbbQrq0fHih0LQvyQT+c/pMm13Ndz3Xdv+e+n+e670JSSSWV1P+3UhYMpVIZ+T1B+vr6SMuQ8JW6M2WpP33BOHjw4IdOp/Ow2+3+7ekAk8mEddIW548C5uXlvf7+yPuH+0x9AFRkV3Bk8xFeGXwlJkFWIKN6bTWqMVXU96L0RXpsPVwvu05jeSPNQjPvlL8DHwMtcEQ4wk8jP3HZcTmmlrJOiWpMhdlnxuKwUJ/SuDwgkC3r/Zl+m47uSvAEPYQiIXSCLiahPLuc4qziGL8v5MM4Y0Rn1JETyGGHZAc6vQ4EwACKfAVmnzmuVigSYsA9wJBnCHzQIGmKA0xdYq9ZMLYUbOGZmmfISM1AUaYg61oWeGBPxR5k5TKKs4rZt24f6IDwkgpWYAzwAf2i63mep4IKGvIbUJQp2C3ZHY0ByIvkKMoU1OfV4/G46O65FHn73X9Ev4elgOs/eBi6K6GpoIkXpC98POOc4dD6Q6zpWQMCtGxsYc+GPeTO5vK05GlQ3wWYQG0NbRSlFlGfWs+h9Yd4PPg4aBfjdWvr2LF+B+XZ5Xi9Xn64ZuBU28loPGaJS6bhPj9YrVa0Wq1icHAQgEAgAMDw8DBp/jRMJhMej+feZPMavTGK7WcbgiAAMD4+HhPvMHaIS3wLWkpakMvlMfGlgL5/dUKeD97M7aX30964wVQfqOD7FXGtSm63m+Hh4WUBhT//BS6OzF/Fv6+wCfhT4uLtte2017YDYJwxrhhKtU3sBucs5xgaGoqLLwX0LxgHqg9w5tEzjIyItK2trbgec9H+XDvyQjkWiwW7zc6x48fghJjTYezgO8d3AAQjwWjR48eOExJChEIhMRZcjAGcHjyNcdrI9P+maaDhnoC+V3shYwqCFWFmLbMII+J7E7aHIQghTwjfrA9hVMApOMU2Mi8hIDDhn4gb4NYfb0HwLueSUW2zNjHv7nsSAAqG+2EsAsK167zxyRvYbGJn9/vFye3s7OSK6Qput5u5ubmYQvuK91GfVw+APdPO+ZLznDCfACl8XvQ5G/0bafI0MZE1gaZQQ+vNViSpksRUywD61dL5FjVhwmQzLUa2AWvBYDXAwk4oAXYS26h+pS5aLzIVmFoZYEFBgf+pC08BULqllJpdNcxMzwBwtf8qwewgtc21FEmK8Pv9zM3NYTAYoscNzaSG7tvdAOSk57DNug31lBoA+yU7phwTw8XDPJD5AKU/lqJGzeiNUcKlYchaHjD6/A6HI7qTNJc3o/2rNkUpVaKUKsn9LBcm4WjDUVQy1WmlVMmpwlNwFgjFFy1MK+TkupPsF/azX9hP4VeF8F/YKtnK0eyjUX/GRxlgX8zz+/1MTk4mnkFAumAIUwJdXV0RnU7cOxca9c2bN7lqvvq60WjE5XIt+9Qmk4lnX3o21lkDWq0W7RfaxEmAXq9Hr9cvC1i2YGg0GjSfauIKvPX3t1bWqEsA5TKxR5ZP2/vEk3R3fRlzHlz6ikcBqQHaIOelHC5cuED+y/liVC76G19r5L1z70EbkJZ4sPQ70PYurJ3fEXf3gvwb0c7xijFJbCMg0Yk5Snv27NnIgDDAbe/txUFS0tm+bjv9zn4C4UDUn5+Rz+Y/bMbgNACwNW8rVr8VR8CxWDgCVUYY3wTBDNhgF323N4jwm8fgxoMQmp+iwb5B7ksp4Zv/qGNmMHqxc+fOVR/5ZTIZu3bdwOu14vXCpk1w5Qrs3QuXL0NNDTgcEA5DcTF8+y10d8fWsFgsPFhdT8/X6sRH/gpp3Wr5yJSsobJyBEEYwOGA2lrQ62H7dhG0qgrS0uDOHXjoIbh0CXQ6OHDwMJmZmdHxq6pr6flaHVM7Cnj+Q1UKq1THP/+9qtk/9rczjfKHK3+41z3p9wquVC63G7M5gMsFTieMj4tLOjoKdjuYzWCxQCgE2dniPQDh8G/0R7Kqui6C+BH+ql/X98b440tSSSWVVFIx+gXpN3zYLBS4XQAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAADr0lEQVR4nO2XS08bVxiG32FmYPAlxh7bg2tCW+KYhkqggFEMCPW2yCJtlUqB0E3WUaOq3bfL9j90i7JqpFZtEppFEtKLipsAtnHqAMEG4vF4fOfmu8czXaVqcdJKQ4ij1s/6e48enfOdG9CkSZMm/28ItcGHj0R3aH3Fk+QFtFA0OHsXTr8xpnq8p9GiJhTm4+4frn7ruTkzg3x+G4RcwvfffI3vrt1QIqlM+7MUpNSE/IsLnuWVZei1WpwaPgWpWkS5WoP+iAZb6SQPwPysBFXN4F3PrxhxD2Hq/Dm4XMMEHxWREAUUcgUkogJ7z+tTGiooyxKYtjaIYgwAQLW2QqdvR7lSwNZ2FkuLfty8dUcR4skzBxVU1dSXr1xWynsFRHgRJEmiq8sMpo0BH03B6exBuVxFNBJHTZExNjKC8fFR1ZtHVTCdTl3w+73TdhuLZEoA0UJCozUhwicgxkUwbTS0Oj0iEQGBQBCdnAWTExNwHOt5x2QyzR66IAAkEskLO9uZ6exuBpVqBayRBWQZxVIVXt99ZLeyYFkDCBB4FIkht5dDzys9cLuHcdzZq+kw6IuHKvhX4pm0W5ZktljIX1wPrb6r1Wmw6AuCj0ah02lh4ywgSQqJVAbtNAOzxYzBoUG+7zVn93MR3E8guJyP8ZsaQUxg6X4QpXIJHGeG3caBAAmKJEFRFAiiBSbWDPYlCxiSwVp4DZNnz/7NSdU5+G/0v35CCwALXp/SrmEwP+9FMLiKuJhEd5cNHR0G0DQNmqYRi/EIh9aws7OLqlStG+tQBB/jGjxJbArJ4xRJP3z5qB0//jyHTCYLjrPCxlnRYTRAqlZRkyQYTEdAEvWn3qEs8ZNYCDxYze9mnNeuXkcoHIFUk8B1WmGzWdHa2gqz0QiTyYypyXOHv8RPwtXf1wsAd36ZUzY3wggGg1hY9CMuxvHh+Q+Qy1dQrtbqcs9N8DFvjY8SvtXQFxZzx2euoQGsb2yCYdrw2z0/Prr08eT+elVX3UE52ev43Gg/dr3X8SqmJt6/zfMCZKkG1szefiEEAWBsoO+9pcDvUBRZk06n0Nd3ApxRl91f1zBBALB1O6AoKFBUC6ydFnjuzte9ghoqePrtNwmapmc//eTStCgIyO3t1tU0VHAuEDqTiGe+lCql4tEuK7w+X11NQwVH+x0zQq6A7dweRt2ur8ZGhhqp83Ru3PpJicVCV4rF1IvVg3+isVxc3sgOrKys841W+UdmF1YO/EVo0qRJk/8afwC+x3PQ4mkVVgAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAACcUlEQVR4nO2WT4sTQRDFf9XZvZiDGMV/sKgoXgS9e/ID+LH8OH4AQQ+ePHkRZXEFVxTUqBBWFNZkput5qO5JAoKzMLCXeTBkZrqm6/WrV92BESNGjBgxYsRpwk4S/PjFgY6OG0wCM8wAwe7OhAe3z1/au3Lx+9AEd/oGHnz88ujp/g9SMoKfAJBg2Yq381/f3hx+flbjBdMY11RiKjSVM50kPty9tXevb95eCn76+v3Gk9fzw6PjhuyOu1D5XFKZSSCjjriDJFoX7qJ1Z5KMZMbDe1e5f+d6r9y9FHz58efhhbNnuHjOtlYlggQCF7jUkd9ciCSyx7tJMva//u6TFoD0v4DFYqFkkF202buraeNqs2jcad1p20xWxLkLF+TsZA/yQTx+F4uF+hDspeBOSvxpMyDMqn6lQwQORS3Ds4BQ0gmPOkIusKL4CXqzF8FJgjZ7TGsKasGtgwskR5WsICtis8dYmYBY0tAE3WNyBclANIkELt9+RshBxDMGckVcr+KegKCZsWwyZtapV29UKy1wPEgZ4F5UjbIKSKkucGCCyWDZOImSHABhWKcUFqWt3qzKrT0nssc2ZEN7MAGrpsURE0t4SaINOapK7tVfm3awujuuKzAkQYA/TQZbp1LpYKz6Ljq8enETVel/NdcgBJPBss1QVKtnsBmdz7rNuyhpJSjUWm9PRnwzGMHZbGbPX73Xsslb7wWk4i2HjnTHoqgbhFSN0BGfzWbDHXVmRusbCYr1cimbWZy9XTzRMBuhVDUdZ3foLj676/PV/N3l1WqJEX+z/rljaPu2Kzfrrdkw9m5e689wxIgRI0aMGHGq+AvrtK7a59hPFgAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAC/klEQVR4nO3USZLcNhBA0Z+JgUOVSlapJVk6hi/kO/gqvoyXPolXirCjJXfXyAEEkF7Ie3HRK5svgjsw8gMIEjabzWaz+U+TNYt++/1XO3/+m08Pb3n8/IUPb45cns8c+1ecTxce/I7pPvCmtHhVulQYDbwa0kaey8DhcODz01c+fnjHH3/+xYePD/z08y/fna9rArODsWSKg1QL1cN1mUlUMpXZClmMqWYShdEKLjouaSZh3JYFc8LzMJDFwAmL1TWjvx/49PRkVQFVqgBOccFRAZxg/z54gaBIcIgX5lqIjaeIfdtEzYToMSdMVr69s4Jfs6gqxF2gKrigVIVu31K9YF4Qr1hWBEWcos7hRAHDvH7biFc0OqpC0wZ4ycBrgDEqTRQunaNrhGsjhM4xLoGTCBmlFKGUhV2siFemlGm7yKCBUyvMh4ZLr9z3nrBzLxd4Pgrn64y+M56nQnhvPA4JO1ZutlBiJM/GtBScKLdbZrdvOF8zb3+MPH45oZ+UZ2e498ZjWigP9nKBubTMwTM2yrRXhhaWvWPuhKmFezCqE8oETgw1wVrjMldia1xD5VUPZ5/pOhii0e9e8IqZO/I9UJeWaTIWr+RemRuh9I4UlJyEIhAaD5aQXpgnYWwhdcLYQOqVoYPl4Bj7Fwy0r0filLCnA2EZqdcdlkYSgbrfMYpgXaQuypgL7bElq7B87DntleJ+4BQDY2y5WUsOB8ahWxW46j8ow2vq5RUMr6m3FtKOfFdK8ozXQjGHucDsKrlRplhZeuHOwuKE22mmEjCJWGlYBsVysypw3RWPO2yKSOooo0dKxBbFkqeOSg5QxkxoPIaxOAM1alCKCphHSiAPhpinLoLldV/xd0/weDwK4446ephbSC0MPboc0HmPpB0y79G0J189ZWhIs6fkhjJESB0kD0ukzh5SxJJHa1wVuO4Ehz0+H+F2wE9v4fIGO12Q9jV6A/UOqwnxGTNDokekh0nQtIN0hyXipYPicRqRlaM3m81ms9lsNv9v/wA9noUu4QIAMgAAAABJRU5ErkJggg==", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAADK0lEQVR4nO2VTW8bVRRAz7Mdj+uO7TKtYwenIcap2ggJEiCCCoGKxIeEVOiS7luW/QH8ALZ8LCHsgQViB0uEqEBFFVEalcaRqSvcxHHs6cSxxzPzZuaxQGrLhgyWoZs5uyfdd3Xevbr3QUxMTExMTMyjREQJ2tv+7VPPWr8chEnCUCB9jVAlCILU/ZhC6clLlScWPp+0YOrwEPCs9ctitMlRY4UwFDgjH+mYBMMe0rUwd9u47lurwMQFI1Xw7s0vVTabIVV6U+/sy/OBb1edwc6Vdme7vG2N2G3v4SRnMco1XlrIh8+eriQnJRipggCokF1r9G53KFYNXX/fz9Sm9zMVbiuHtubT6fvUrzkIcZCYlFwkQdM0Vb/1Pa6rCJLD1RM5AxUGHyRESM8akE+FLNSO0u57BEoxHB5Qr9dVLpdD07R/zG0YxqEdjFRBP0jhuTZeYp+QAhtNE1uGfHW1CcC5Zyp0+hIlppBSIqVEKRUl9aFEGxJfI/A6mE6LXnKae0OJVA8er5TCD0GbSpAUf53/V0GUQDpdBhRo+h6lvE56KsFry7MIYOa4TirtsXPHJZiQ2L8TBALZpy9t7gwkc8c1ckdSrJwqAjBwQwZSoJTLhP2iC6pA4noS0/YxrQHdxhZDq4dRnqMwe/pvLf3hx19Ip9O8c/4NhBAkEuMPduSbVrfHbqdH9yCg9UeLig4XXj/LyZzPbuMGw/bvVPzbqF6DV185S606x9fffItt22PLQcQK5qerOM4FnLrAGypk5gQ3+yY/f7fB28+VWEw4KBXywuNZyqXnufrTNY49VqA6X8G2bXRd/28Fj+QMZk6tYBxYtJqSY6mAM7qH70usfYuhPbofO5VO4nkPVo0QkT6r8QUfXqbXb7WUEAPMVpNp1aN6Zpa9vR6u55HR0vh+wN1Wm+Xlp+js9bi12WChVr1oGMYX4wqO9by1tbWd67/eKFtWn1LRYH7+JJqmkU6nG91ut7a+sYkfBJx7+UV0Xf9scXHxvXEFo//FD7G0tDSztbV1xbKsjz3PQ9M0dF3/KJvNfpLP56vFYvHD0Wj09KSWdUxMTExMTMyj408Cfn804CExIQAAAABJRU5ErkJggg=="];
function dsCategoryIcon(name){const n=String(name).toLowerCase().replace(/&/g,'');return /crank|prime|startup/.test(n)?3:/idle/.test(n)?4:/fuel|inject|afr|lambda/.test(n)?1:/ignition|spark|dwell|timing/.test(n)?2:/sensor|analog|temperature/.test(n)?6:/can[ -]|network/.test(n)?7:/controller|diagnos|console|test|sd card/.test(n)?8:/view|gauge|monitor|table|curve/.test(n)?9:/advanced|boost|vvt|fan|output/.test(n)?5:/setup|basic|engine|trigger/.test(n)?0:12;}
function dsIcon(i){return `<img class="ds-menu-icon" alt="" decoding="async" src="${dsMenuIcons[i]||dsMenuIcons[12]}">`;}
function tuneItemRow(item,section){return `<div class="tune-result ${S.tsSelected===item.id?'selected':''}"><button class="tune-result-main" data-ts-item="${escapeHTML(item.id)}"><span class="result-icon">${dsIcon((S.tsStructure?.tableMap?.has(item.id)||S.tsStructure?.curveMap?.has(item.id))?11:12)}</span><span class="result-text"><strong>${escapeHTML(item.label)}</strong><small>${escapeHTML(item.group||section)}</small></span><span class="result-arrow">›</span></button><button class="tune-star ${S.tuneFavorites.includes(item.id)?'on':''}" data-tune-star="${escapeHTML(item.id)}" aria-label="${S.tuneFavorites.includes(item.id)?'Remove favorite':'Add favorite'}">${S.tuneFavorites.includes(item.id)?'★':'☆'}</button></div>`}
function drawTsTree(){
 const root=$('#ts-tree'),catsEl=$('#tune-categories');if(!root)return;
 if(!S.tsStructure){root.innerHTML='<div class="tune-empty">ECU menu becomes available after the firmware-matched INI loads.</div>';return}
 const cats=S.tsStructure.categories;
 if(!S.tuneCategory||!cats.some(c=>c.name===S.tuneCategory))S.tuneCategory=tuneCategoryDefault();
 const query=S.tuneSearch.toLowerCase().trim();
 const browser=root.closest('.tune-browser');browser?.classList.toggle('phone-category',!S.tuneAtRoot&&!query);browser?.classList.toggle('phone-search',!!query);
 if(catsEl)catsEl.innerHTML=cats.map(c=>`<button data-tune-category="${escapeHTML(c.name)}" class="tune-category ${S.tuneCategory===c.name?'active':''}">${dsIcon(dsCategoryIcon(c.name))}<b>${escapeHTML(c.name)}</b><span>${menuItems(c).length}</span></button>`).join('');
 let entries=[];
 if(query){for(const cat of cats)for(const item of menuItems(cat))if((item.label+' '+item.id+' '+cat.name+' '+(item.group||'')).toLowerCase().includes(query))entries.push({item,section:cat.name});}
 else {const cat=cats.find(c=>c.name===S.tuneCategory);if(cat)entries=menuItems(cat).map(item=>({item,section:cat.name}));}
 const top=[];
 if(!query){const items=S.tsStructure.itemById;
   const fav=S.tuneFavorites.map(id=>items.get(id)).filter(Boolean).slice(0,6);
   if(fav.length)top.push(`<div class="tune-shortcuts"><div class="tune-list-label">${dsIcon(12)} Favorites</div>${fav.map(i=>tuneItemRow(i,i.section)).join('')}</div>`);
   const recent=S.tuneRecent.map(id=>items.get(id)).filter(i=>i&&!fav.some(f=>f.id===i.id)).slice(0,4);
   if(recent.length)top.push(`<div class="tune-shortcuts"><div class="tune-list-label">Recently opened</div>${recent.map(i=>tuneItemRow(i,i.section)).join('')}</div>`);
 }
 root.innerHTML=top.join('')+`<section class="tune-category-results"><div class="tune-list-label">${query?'SEARCH RESULTS':escapeHTML(S.tuneCategory)} <span>${entries.length}</span></div>`+
   (entries.length?(query?entries.map(({item,section})=>tuneItemRow(item,section)).join(''):(cats.find(c=>c.name===S.tuneCategory)?.entries||[]).map(e=>e.kind==='item'?tuneItemRow(e.value,S.tuneCategory):`<details class="ds-menu-group" data-group-key="${escapeHTML(S.tuneCategory+'|'+e.value.name)}" ${S.tuneGroupOpen.get(S.tuneCategory+'|'+e.value.name)===false?'':'open'}><summary>${dsIcon(dsCategoryIcon(e.value.name))}<strong>${escapeHTML(e.value.name)}</strong> <span>${e.value.items.length}</span></summary>${e.value.items.map(item=>tuneItemRow(item,S.tuneCategory)).join('')}</details>`).join('')):'<div class="tune-empty">No matching firmware menus. Try another system or search.</div>')+'</section>';
}
function chooseTsItem(id){if(!S.tsStructure?.itemById.has(id)||!confirmLeaveEditor())return;S.commandOpen=false;S.tsSelected=id;S.tuneCategory=S.tsStructure.itemById.get(id).section;S.tuneAtRoot=false;S.route='tuning';S.editor=null;S.field=null;S.tuneBrowserOpen=false;
 S.tuneRecent=[id,...S.tuneRecent.filter(x=>x!==id)].slice(0,12);savePrefs();render();window.scrollTo(0,0);return true;}
function commandResults(){const q=S.commandSearch.trim().toLowerCase();const routes=[['overview','Dashboard'],['tuning','Tuning library'],['gauges','Gauge studio'],['logs','Logging and files'],['system','Settings and diagnostics']];
 const routeMatches=routes.filter(([key,label])=>!q||label.toLowerCase().includes(q)).map(([key,label])=>`<button data-command-route="${key}" class="command-result"><span>⌗</span><strong>${escapeHTML(label)}</strong><small>APP</small></button>`);
 const ts=S.tsStructure?.categories.flatMap(cat=>menuItems(cat).map(item=>({cat:cat.name,item})))||[];
 const items=ts.filter(({cat,item})=>!q?S.tuneFavorites.includes(item.id):(`${cat} ${item.label} ${item.id}`).toLowerCase().includes(q)).slice(0,50);
 return `<div class="command-heading">${q?'MATCHING SECTIONS':'WORKSPACES'}</div>${routeMatches.join('')}<div class="command-heading">${q?'FIRMWARE TUNING SCREENS':'FAVORITE TUNING SCREENS'} <span>${items.length}</span></div>${items.map(({cat,item})=>`<button data-command-item="${escapeHTML(item.id)}" class="command-result"><span>▦</span><strong>${escapeHTML(item.label)}</strong><small>${escapeHTML(cat)}</small></button>`).join('')||'<div class="command-empty">Search the full firmware menu by name, category, or editor identifier.</div>'}`;
}
function commandPalette(){return `<div class="command-backdrop" id="command-backdrop"><section class="command-panel" role="dialog" aria-modal="true" aria-label="Find any BrickOS screen"><div class="command-top"><span>⌕</span><input type="search" id="command-search" class="search" autocomplete="off" placeholder="Find VE table, ignition, logging, gauges…" value="${escapeHTML(S.commandSearch)}"><button data-action="close-command">ESC</button></div><div class="command-results" id="command-results">${commandResults()}</div><div class="command-foot">Search every menu from the connected ECU's own INI. Shortcut: Ctrl / Cmd + K</div></section></div>`}
function showCommand(){S.commandOpen=true;S.commandSearch='';render();$('#command-search')?.focus()}
const tuneChannelsByDefinition=new WeakMap();
function tuneChannelIndex(){if(!S.definition)return new Map();let fields=tuneChannelsByDefinition.get(S.definition);if(!fields){fields=new Map(visibleChannels().map(f=>[f.name,f]));tuneChannelsByDefinition.set(S.definition,fields);}return fields;}
function tuneStripFields(){const fields=tuneChannelIndex();return [['RPM',['RPMValue','rpm']],['MAP',['MAPValue','map']],['TPS',['TPSValue','tps']],['Lambda',['lambdaValue']],['AFR',['AFRValue']]].map(([label,names])=>({label,field:names.map(n=>fields.get(n)).find(Boolean)})).filter(x=>x.field).slice(0,4);}
function liveTuneStrip(){return `<section class="tune-live-strip" aria-label="Live ECU readings">${tuneStripFields().map(({label,field})=>`<div><small>${escapeHTML(label)}</small><strong data-tune-live="${escapeHTML(field.name)}">—</strong><span>${escapeHTML(field.units||'')}</span></div>`).join('')}<small class="tune-live-state" id="tune-live-state">Waiting for fresh sample</small></section>`;}
function freshTuneValue(f){if(websiteSimActive&&f&&Date.now()-S.latestMs<=750){const n=getLatest(f);return Number.isFinite(n)?n:null;}if(!f||!connected()||!safeSignature()||!S.latest||Date.now()-S.latestMs>750||f.offset<0||f.offset+(TYPES[f.type]||Infinity)>S.latest.length)return null;try{const v=getLatest(f);return Number.isFinite(v)?v:null}catch{return null}}
function updateTuneLive(){const strip=$('.tune-live-strip');if(strip){const fields=tuneChannelIndex();for(const node of strip.querySelectorAll('[data-tune-live]'))node.textContent=format(freshTuneValue(fields.get(node.dataset.tuneLive)));const state=$('#tune-live-state');if(state)state.textContent=websiteSimActive&&Date.now()-S.latestMs<=750?'Simulated live · '+Math.round(S.liveDisplayHz)+' Hz':connected()&&safeSignature()&&S.latest&&Date.now()-S.latestMs<=750?'Live · '+Math.round(S.liveDisplayHz)+' Hz':'No fresh sample';}updateMapTrace();}
function traceWeights(values,value){if(!Number.isFinite(value)||!values.length||values.some(v=>!Number.isFinite(v)))return [];if(values.length===1)return [[0,1]];const increasing=values[1]>values[0];if(values.some((v,i)=>i&&(increasing?v<=values[i-1]:v>=values[i-1])))return [];if(increasing?value<=values[0]:value>=values[0])return [[0,1]];const last=values.length-1;if(increasing?value>=values[last]:value<=values[last])return [[last,1]];for(let i=0;i<last;i++){if(increasing?value<=values[i+1]:value>=values[i+1]){const t=(value-values[i])/(values[i+1]-values[i]);return [[i,1-t],[i+1,t]].filter(x=>x[1]>0);}}return [];}
function updateMapTrace(){const grid=$('.axis-grid');if(!grid)return;for(const td of grid.querySelectorAll('.live-trace-cell')){td.classList.remove('live-trace-cell');td.style.removeProperty('--trace-weight');td.removeAttribute('data-live-weight');}const status=$('#map-trace-status'),tb=S.editorTable,axes=S.editorAxes;if(!status)return;status.textContent='Trace unavailable · exact INI axis channels required';if(!tb||!axes?.x||!axes?.y||[axes.x,axes.y].some(a=>a.field.scale===null||a.field.translate===null))return;if([axes.x,axes.y].some(a=>a.current.some((v,i)=>v!==a.original[i]))){status.textContent='Trace paused · axis edits pending verification';return;}const fields=tuneChannelIndex();const x=freshTuneValue(fields.get(tb.xChannel)),y=freshTuneValue(fields.get(tb.yChannel));if(x===null||y===null)return;const w=S.editor.field.width,h=S.editor.field.height;const xs=traceWeights(Array.from({length:w},(_,i)=>entryValue(axes.x,i)),x),ys=traceWeights(Array.from({length:h},(_,i)=>entryValue(axes.y,i)),y);if(!xs.length||!ys.length)return;for(const [r,wy] of ys)for(const [col,wx] of xs){const td=grid.querySelector(`[data-cell="${r*w+col}"]`)?.closest('td');if(td){const weight=wx*wy;td.classList.add('live-trace-cell');td.style.setProperty('--trace-weight',String(weight));td.dataset.liveWeight=Math.round(weight*100)+'%';}}status.textContent='Live trace · '+format(x)+' / '+format(y);}
// The preview uses the ECU's own INI menu hierarchy, presented as a compact menu bar.
// Reuse the embedded handheld artwork. INI references, not translated display
// names, tell us whether an entry leads to a map or curve.
function compactTuneItemIcon(st,id,seen=new Set(),depth=0){
 if(st.tableMap?.has(id))return 11;
 if(st.curveMap?.has(id))return 9;
 if(seen.has(id)||seen.size>=128||depth>=8)return 12;
 seen.add(id);
 let icon=12;
 for(const row of st.dialogs?.get(id)?.layout||[]){
  if(!row.id)continue;
  const child=compactTuneItemIcon(st,row.id,seen,depth+1);
  if(child===11)return 11;
  if(child===9)icon=9;
 }
 return icon;
}
function compactTuneMenus(st){
 const cats=st?.categories||[];
 const names=['Setup','Fuel','Ignition','Cranking','Idle'];
 const primary=names.map(n=>cats.find(c=>c.name===n)).filter(Boolean);
 const rest=cats.filter(c=>!primary.includes(c));
 const entries=cat=>cat.entries.map(e=>e.kind==='item'?item(e.value):
  `<div class="compact-menu-group"><span>${escapeHTML(e.value.name)}</span>${e.value.items.map(item).join('')}</div>`).join('');
 const item=i=>`<button type="button" data-compact-item="${escapeHTML(i.id)}" ${S.tsSelected===i.id?'aria-current="true"':''}>${dsIcon(compactTuneItemIcon(st,i.id))}<span>${escapeHTML(i.label)}</span></button>`;
 return `<div class="compact-tune-menus" role="group" aria-label="ECU tuning menus">
 ${primary.map(c=>`<details data-compact-menu><summary>${dsIcon(dsCategoryIcon(c.name))}<span>${escapeHTML(c.name)}</span></summary><div class="compact-menu-list">${entries(c)}</div></details>`).join('')}
 ${rest.length?`<details data-compact-menu><summary>${dsIcon(12)}<span>${primary.length?'More':'ECU menus'}</span></summary><div class="compact-menu-list compact-more">${rest.map(c=>`<details><summary>${dsIcon(dsCategoryIcon(c.name))}<span>${escapeHTML(c.name)}</span></summary><div>${entries(c)}</div></details>`).join('')}</div></details>`:''}
 </div>`;
}
function tuning(){
 const st=S.tsStructure,current=st?.itemById.get(S.tsSelected);
 const pinned=current&&S.tuneFavorites.includes(current.id);
 return `${compactTuneMenus(st)}
 ${current?`<div class="compact-location"><span>${escapeHTML(current.section)}${current.group?' / '+escapeHTML(current.group):''}</span><button type="button" class="btn ghost tune-pin" data-tune-star="${escapeHTML(current.id)}" aria-label="${pinned?'Remove favorite':'Add favorite'}" aria-pressed="${Boolean(pinned)}">${pinned?'★':'☆'}</button></div>`:''}
 ${staged().length&&!S.editor?notice(`<strong>${staged().length} unburned tuning changes</strong> — RAM and flash are separate; burn only when ready.`,'warn'):''}
 <section class="compact-tune-workspace">${current?(S.editor?liveTuneStrip():'')+tuner():`<div class="compact-tune-empty"><h1>Tune</h1><p>${st?'Choose a menu above, or use Find to open a specific screen.':'Load an ECU definition in Playground to show tuning menus.'}</p></div>`}</section>`;
}
function iniMapCard(t){const f=S.definition?.cal.find(c=>c.name===t.z);return `<button class="ts-map-card" ${f?`data-load-field="${escapeHTML(f.name)}" data-field-page="${f.page}" data-table-id="${escapeHTML(t.id)}"`:'disabled'}>${dsIcon(11)}<span><strong>${escapeHTML(t.name)}</strong><small>${f?`${f.width} × ${f.height} · ${escapeHTML(f.units)}`:'Field unavailable'}</small></span><b>Open ›</b></button>`;}
function iniSettingRow(row){const f=S.definition?.cal.find(c=>c.name===row.name);if(!f)return `<div class="ini-unavailable">${escapeHTML(row.label||row.name)} <small>Unavailable in current definition</small></div>`;return `<button class="ts-setting" data-load-field="${escapeHTML(f.name)}" data-field-page="${f.page}"><span class="ts-setting-name">${escapeHTML(row.label||f.name)}${row.condition?'<small class="ini-condition">Conditional INI field · expression not evaluated</small>':''}</span>${settingValue(f)}<span class="setting-chevron" aria-hidden="true">›</span></button>`;}
function iniDialog(id,seen=new Set(),depth=0){const st=S.tsStructure;if(depth>32||seen.has(id))return `<div class="ini-unavailable">${escapeHTML(id)} · nested reference cannot be expanded</div>`;const t=st.tableMap.get(id);if(t?.z)return iniMapCard(t);const c=st.curveMap.get(id);if(c){return `<section class="ini-dialog"><h3>${escapeHTML(c.name)}</h3><div class="ini-settings">${[c.x,c.y].filter(Boolean).map((name,i)=>iniSettingRow({name,label:c.labels[i]||name})).join('')}</div></section>`;}const dialog=st.dialogs.get(id);if(!dialog)return `<div class="ini-unavailable">${escapeHTML(id)} <small>Unsupported INI panel</small></div>`;const next=new Set(seen);next.add(id);let out='',rows=[],panels=[];function flushRows(){if(rows.length){out+=`<div class="ini-settings">${rows.join('')}</div>`;rows=[]}}function flushPanels(){if(panels.length){out+=`<div class="ini-panel-layout">${panels.join('')}</div>`;panels=[]}}for(const row of dialog.layout){if(row.kind==='field'){flushPanels();rows.push(iniSettingRow(row));}else if(row.kind==='command'){flushRows();flushPanels();const cmd=currentCommandCatalog().byName.get(row.name);out+=`<div class="inline-ini-command"><div>${dsIcon(12)}<strong>${escapeHTML(row.label)}</strong><small>${row.condition?'Conditional · review required':'INI controller command'}</small></div><button class="btn ghost" data-ini-command-inspect="${escapeHTML(row.name)}">Inspect</button>${cmd?.readChainCandidate?`<button class="btn ghost" data-ini-command-read="${escapeHTML(row.name)}">Read</button>`:''}${row.name==='cmd_test_cancel'&&!row.condition?`<button class="btn danger" data-ini-test-abort>Abort test</button>`:''}${cmd?.resolution.ok&&!cmd.conditional&&!row.condition&&!cmd.readChainCandidate&&row.name!=='cmd_test_cancel'&&!/stim/i.test(row.name)?`<button class="btn primary" data-ini-command-guarded="${escapeHTML(row.name)}">Check &amp; run</button>`:''}</div>`;}else if(row.kind==='text'){flushRows();flushPanels();out+=`<p class="ini-description">${escapeHTML(row.label)}</p>`;}else if(row.kind==='metadata'){flushRows();flushPanels();out+=`<div class="ini-unavailable">${escapeHTML(row.label)} <small>${escapeHTML(row.directive)} · display metadata</small></div>`;}else{flushRows();const pos=['north','south','west','east','center'].includes(row.position)?row.position:'flow';panels.push(`<section class="ini-child ini-${pos}">${row.condition?'<small class="ini-condition">Conditional INI panel · expression not evaluated</small>':''}${iniDialog(row.id,next,depth+1)}</section>`);}}flushRows();flushPanels();return `<section class="ini-dialog"><h${depth?3:2}>${escapeHTML(dialog.label)}</h${depth?3:2}>${out||'<p class="tiny">No supported calibration controls in this INI dialog.</p>'}</section>`;}
function tuner(){const st=S.tsStructure,item=st?.itemById.get(S.tsSelected);if(S.editor)return editorView();if(!item)return pageHeader('TUNE','Tuning','Choose an INI menu')+statusMessage();const desc=item.section+(item.group?' / '+item.group:'');return `<div class="ini-screen-title"><div><small>${escapeHTML(desc)}</small><h1>${escapeHTML(item.label)}</h1></div>${(S.iniRevision==='website-demo'?'':button('ping','ECU status','ghost'))}</div>`+(S.iniRevision!=='website-demo'&&(!safeSignature()||!connected())?statusMessage():'')+iniDialog(item.id)+'<p id="ini-command-result" class="inline-command-result" role="status" aria-live="polite"></p>';}

function markHeader(){
 const chip=$('#connection-led');chip.classList.toggle('good',connected());chip.querySelector('span').textContent='OFFLINE PREVIEW';
 $('#signature').textContent=S.definition?.signature||'Load a definition';
 const side=$('#side-definition');if(side)side.textContent=hasDef()?`${S.definition.cal.length} CALIBRATION FIELDS`:'LOAD AN ECU DEFINITION';
 if(hasDef()&&!S.tsStructure)rebuildTs();navHighlight();
 const tuneButton=$('#nav [data-route="tuning"]');if(tuneButton){const pending=staged().length;tuneButton.classList.toggle('has-staged',pending>0);tuneButton.dataset.pending=String(pending);tuneButton.title=pending?`${pending} unsaved tuning changes — Burn to save`:'ECU tuning';}
}
function navTo(route){if(!confirmLeaveEditor())return false;S.commandOpen=false;S.route=route;S.search='';S.editor=null;S.field=null;
 if(route==='tuning'){S.tuneBrowserOpen=true;S.tuneAtRoot=true;S.tuneSearch='';}else if(route!=='tables'&&route!=='settings')S.tsSelected='';
 render();window.scrollTo({top:0,behavior:'instant'});return true;
}
function statusMessage(){return notice('WEBSITE SIMULATION — Local INI and sample/captured bytes only. No ECU connection or hardware commands.','warn');}
function nativeStatusMessage(){
  if(!S.status)return notice('The ESP32 web server has not responded. The interface can be previewed, but no ECU data is available.','warn');
  if(!connected())return notice('No verified rusEFI USB connection. Check USB host enumeration and the STM32 CDC data lines. BrickOS queries the ECU directly; no TCP or CAN tuning is used.','warn');
  if(!hasDef())return notice('ECU connected. '+escapeHTML(S.iniResolveState)+'. Exact INI: '+(S.iniExpectedUrl?`<a href="${escapeHTML(S.iniExpectedUrl)}" target="_blank" rel="noopener noreferrer">Open official firmware-matched INI</a>`:'No official archive URL available')+'.');
  if(S.signatureMismatch)return notice(`ECU signature (${escapeHTML(S.ecuSignature)}) does not match the loaded .ini signature (${escapeHTML(S.definition.signature)}). Calibration writes are blocked.`,'error');
  return notice(`Connected to <strong>${escapeHTML(S.ecuSignature)}</strong>. Field addresses and scaling come from the imported definition.`);
}

// Dashboard instruments are user-configurable views of validated INI output channels.
// A display scale is never used for ECU calibration writes or safety limits.
function recommendedRange(f){const n=f.name.toLowerCase();if(/rpm/.test(n))return [0,8000];if(/lambda/.test(n))return [0.6,1.6];if(/afr/.test(n))return [8,22];if(/cool|clt|intake|iat|temp/.test(n))return [-40,150];if(/vbatt|battery/.test(n))return [8,18];if(/map|boost|press/.test(n))return [0,300];return [0,100]}
const GAUGE_COLORS=['#50e0c4','#f2b366','#83a9f7','#b49bff','#e67f9d','#88db9b'];
function defaultGauges(){return mainFields().slice(0,6).map((f,i)=>{const [min,max]=recommendedRange(f);return {name:f.name,kind:'dial',min,max,color:GAUGE_COLORS[i%GAUGE_COLORS.length]}})}
function activeGauges(){return S.gaugeSlots.length?S.gaugeSlots:defaultGauges()}
function ensureGaugeSlots(){if(!S.gaugeSlots.length)S.gaugeSlots=defaultGauges();}
function gaugeInfo(g){const f=visibleChannels().find(c=>c.name===g.name);if(!f)return null;const [dmin,dmax]=recommendedRange(f);const min=Number.isFinite(Number(g.min))?Number(g.min):dmin,max=Number.isFinite(Number(g.max))?Number(g.max):dmax;return {field:f,min,max:max>min?max:min+1}}
function ensureLiveCoverage(field){if(field&&field.offset+(TYPES[field.type]||4)>768&&S.liveMode==='fast'){S.liveMode='full';S.liveSeq=0;toast('Switched to All channels for '+channelTitle(field.name));}}
function gaugeValuePercent(value,min,max){return value==null||!Number.isFinite(value)?0:Math.max(0,Math.min(1,(value-min)/(max-min)))}
function instrument(g,index){const info=gaugeInfo(g);if(!info)return '';
 const f=info.field,value=getLatest(f),fraction=gaugeValuePercent(value,info.min,info.max);
 const kind=['dial','bar','digital'].includes(g.kind)?g.kind:'dial',color=/^#[0-9a-fA-F]{6}$/.test(g.color||'')?g.color:GAUGE_COLORS[index%6];
 const dial=`<svg class="dial-svg" viewBox="0 0 200 125" aria-hidden="true"><path d="M 18 99 A 82 82 0 0 1 182 99" fill="none" stroke="#2a4053" stroke-width="10" stroke-linecap="round"/><path class="dial-progress" d="M 18 99 A 82 82 0 0 1 182 99" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(fraction*257.61).toFixed(2)} 258"/><g class="dial-pointer" transform="rotate(${(-90+180*fraction).toFixed(2)} 100 99)"><path d="M 100 104 L 98 35 Q 100 26 102 35 L 102 104 Z" fill="#eaf3fb"/></g><circle cx="100" cy="99" r="7" fill="${color}"/></svg>`;
 return `<article class="instrument instrument-${kind}" data-instrument="${escapeHTML(f.name)}" data-gauge-index="${index}" style="--instrument-accent:${color}"><div class="instrument-title"><span class="instrument-indicator"></span><span>${escapeHTML(channelTitle(f.name))}</span><button data-gauge-edit="${index}" aria-label="Customize ${escapeHTML(channelTitle(f.name))}" title="Customize gauge">⚙</button></div>${kind==='dial'?dial:''}<div class="instrument-reading">${format(value)}<small>${escapeHTML(f.units)}</small></div>${kind==='bar'?`<div class="instrument-bar"><i style="width:${(fraction*100).toFixed(1)}%"></i></div>`:''}${kind==='digital'?'<div class="instrument-digital-label">LIVE ECU CHANNEL</div>':''}<div class="instrument-foot"><span>${format(info.min)}</span><span>${format(info.max)}</span></div></article>`}
function cockpitToolbar(){return `<div class="cockpit-control"><span>DISPLAY</span><select id="dashboard-layout" class="selector" aria-label="Dashboard layout"><option value="split" ${S.dashboardLayout==='split'?'selected':''}>Gauges + scope</option><option value="gauges" ${S.dashboardLayout==='gauges'?'selected':''}>Gauge focus</option><option value="scope" ${S.dashboardLayout==='scope'?'selected':''}>Scope focus</option></select>${button('add-gauge','+ Add gauge','ghost')}${button('open-gauge-customizer','Customize','ghost')}</div>`}
function instrumentGrid(){return `<div class="instrument-grid">${activeGauges().map(instrument).join('')||'<p class="muted">No channels found in your INI.</p>'}</div>`}
function gaugeEditor(){if(S.gaugeEdit===null)return '';
 const slot=activeGauges()[S.gaugeEdit];if(!slot)return '';
 const channels=visibleChannels(),[defaultMin,defaultMax]=recommendedRange(channels.find(c=>c.name===slot.name)||{name:''});
 return `<div class="modal gauge-modal" role="presentation"><section class="dialog gauge-dialog" role="dialog" aria-modal="true" aria-labelledby="gauge-editor-title"><div class="dialog-head"><div><span class="app-section">COCKPIT CUSTOMIZATION</span><h2 id="gauge-editor-title">Configure gauge</h2></div><button class="btn ghost" data-action="gauge-cancel">Close</button></div><div class="gauge-form"><label>Live ECU channel<select class="selector" id="gauge-field">${groupedGaugeOptions(slot.name)}</select></label><label>Gauge style<select class="selector" id="gauge-kind">${[['dial','Analog dial'],['bar','Progress bar'],['digital','Digital readout']].map(([v,l])=>`<option value="${v}" ${slot.kind===v?'selected':''}>${l}</option>`).join('')}</select></label><div class="gauge-form-row"><label>Display minimum<input type="number" step="any" class="field" id="gauge-min" value="${Number.isFinite(Number(slot.min))?Number(slot.min):defaultMin}"></label><label>Display maximum<input type="number" step="any" class="field" id="gauge-max" value="${Number.isFinite(Number(slot.max))?Number(slot.max):defaultMax}"></label></div><label>Gauge accent<input type="color" id="gauge-color" value="${/^#[0-9a-fA-F]{6}$/.test(slot.color||'')?slot.color:'#50e0c4'}"></label></div><div class="btnrow spaced">${button('gauge-save','Save gauge','primary')}${button('gauge-move-prev','Move earlier','ghost',S.gaugeEdit===0?'disabled':'')}${button('gauge-move-next','Move later','ghost',S.gaugeEdit>=activeGauges().length-1?'disabled':'')}${button('gauge-remove','Remove gauge','danger')}</div><p class="hint spaced">Display settings are saved on this device only. ECU calibration and warnings are not changed.</p></section></div>`;
}
function gauge(field,value){
  let clamped=value==null?0:Math.max(0,Math.min(100,Math.abs(value)/(field.name.toLowerCase().includes('rpm')?8000:100)*100));
  return `<div class="gauge"><div class="label">${escapeHTML(channelTitle(field.name))}</div><div class="reading" data-gauge="${escapeHTML(field.name)}">${format(value)} <small class="unit">${escapeHTML(field.units)}</small></div><div class="bar"><b style="width:${clamped.toFixed(1)}%"></b></div></div>`;
}
function visibleChannels(){return (S.definition?.channels||[]).filter(c=>c.kind==='scalar' && c.scale!==null && c.translate!==null)}
function metric(name){const c=visibleChannels().find(f=>f.name.toLowerCase()===name.toLowerCase());return c?getLatest(c):null}
function getLatest(field){return Object.hasOwn(websiteValues,field.name)?websiteValues[field.name]:null;}
function mainFields(){
 // Prefer the real generated rusEFI output field identifiers; aliases come
 // from the INI name list, never from invented byte offsets.
 const priority=[['RPMValue','rpm'],['MAPValue','map'],['TPSValue','tps'],
  ['coolant','clt'],['intake','iat'],['VBatt','batteryVoltage'],
  ['lambdaValue','lambda'],['AFRValue','afr'],['lowFuelPressure','fuelPressure'],
  ['oilPressure'],['vehicleSpeedKph','vss']];
 const fields=visibleChannels(),found=[];
 for(const names of priority){const f=names.map(name=>fields.find(x=>x.name.toLowerCase()===name.toLowerCase())).find(Boolean);
  if(f&&!found.includes(f))found.push(f)
 }
 if(found.length<8)for(const f of fields){if(found.length>=8)break;if(f.offset<768&&!found.includes(f))found.push(f)}
 return found.slice(0,8);
}
function livePerformance(){const z=S.status||{};
 const received=Number(z.live_actual_hz??S.liveDisplayHz);
 return `<div class="live-performance" role="status" aria-label="Measured telemetry throughput">
   <div><span>ECU sampler</span><strong data-live-actual>${received.toFixed(1)} <small>Hz actual</small></strong></div>
   <div><span>ECU request</span><strong data-live-target>${S.ecuHz} <small>Hz</small></strong></div>
   <div><span>USB round-trip</span><strong data-live-usb>${Number(z.live_sample_duration_us||S.liveDurationMs*1000)/1000||0} <small>ms</small></strong></div>
   <div><span>Sample age</span><strong data-live-age>${z.live_sample_age_ms??0} <small>ms</small></strong></div>
   <div><span>Payload</span><strong data-live-throughput>${(Number(z.live_sample_bytes||0)*received/1024).toFixed(1)} <small>KB/s</small></strong></div>
   </div>`;
}
function rateControl(){return `<div class="rate-control"><label for="live-mode">Channels</label><select id="live-mode" class="selector"><option value="fast" ${S.liveMode==='fast'?'selected':''}>Fast · 768 B</option><option value="full" ${S.liveMode==='full'?'selected':''}>All · ${Math.min(3072,S.definition?.outputSize||3072)} B</option></select><label for="ecu-rate">ECU sampling</label><select id="ecu-rate" class="selector">${[100].map(x=>`<option value="${x}" ${S.ecuHz===x?'selected':''}>${x} Hz</option>`).join('')}</select><label for="live-rate">Browser receive</label><select id="live-rate" class="selector">${[10,20,50,100].map(x=>`<option value="${x}" ${S.liveHz===x?'selected':''}>${x} Hz</option>`).join('')}</select><small>USB sampling is fixed at 100 Hz; actual rates depend on USB and Wi-Fi latency.</small></div>`}

function scopeFields(){const fields=visibleChannels();const picks=S.scopeNames.length?S.scopeNames:mainFields().slice(0,3).map(c=>c.name);return picks.map(n=>fields.find(f=>f.name===n)).filter(Boolean).slice(0,3)}
function scopePanel(){const fields=scopeFields();
 const choices=visibleChannels();return `<section class="workspace-pane scope-pane"><div class="pane-title"><span class="pane-dot"></span><strong>LIVE DATA SCOPE</strong><small>Last 10 s</small></div><canvas id="live-scope" class="live-scope" width="1050" height="300" aria-label="Scrolling telemetry time plot"></canvas><div class="scope-legend">${fields.map((f,i)=>`<span><i style="background:${['#4fe0c4','#ffbc5a','#7a9df8'][i]}"></i>${escapeHTML(channelTitle(f.name))}</span>`).join('')}</div><details class="scope-config"><summary>Channels</summary><div class="scope-pickers">${[0,1,2].map((i)=>`<label>Trace ${i+1}<select class="selector" data-scope-index="${i}"><option value="">Disabled</option>${choices.map(f=>`<option value="${escapeHTML(f.name)}" ${fields[i]?.name===f.name?'selected':''}>${escapeHTML(channelTitle(f.name))}</option>`).join('')}</select></label>`).join('')}</div></details></section>`;
}
let dashboardToolsOpen=false;
function overview(){
 return `${S.tsStructure?compactTuneMenus(S.tsStructure):''}<header class="compact-page-title"><h1>Dashboard</h1><div class="compact-dashboard-actions"><button class="btn ghost" data-route="gauges">Gauges</button><details id="dash-tools" ${dashboardToolsOpen?'open':''}><summary>Display</summary><div class="dash-tools-panel">${cockpitToolbar()}<details><summary>Telemetry details</summary>${rateControl()}${livePerformance()}</details></div></details></div></header>
 <div class="workbench-grid compact-dash cockpit-layout-${S.dashboardLayout}"><section class="workspace-pane gauge-pane" aria-label="Live gauges">${instrumentGrid()}</section>${scopePanel()}</div>`+gaugeEditor();
}
function gauges(){
 const groups=groupedChannels(),names=groups.map(([name])=>name);
 if(channelCategory!=='All'&&!names.includes(channelCategory))channelCategory='All';
 const q=S.search.trim().toLowerCase(),filtered=groups.filter(([name])=>channelCategory==='All'||name===channelCategory).flatMap(([group,items])=>items.map(x=>({...x,group}))).filter(x=>[x.field.name,x.label,x.group].join(' ').toLowerCase().includes(q));
 const size=48;channelPage=Math.min(channelPage,Math.max(0,Math.ceil(filtered.length/size)-1));
 return pageHeader('COCKPIT','Gauge studio','Select from the original INI gauge categories',button('add-gauge','Add instrument','primary')+button('reset-gauges','Reset gauges','ghost'))+statusMessage()+
 `<section class="workspace-pane"><div class="pane-title"><span class="pane-dot"></span><strong>YOUR INSTRUMENTS</strong><small>Saved on this device</small></div>${instrumentGrid()}</section>
 <section class="workspace-pane spaced"><div class="pane-title"><strong>INI CHANNEL GROUPS</strong><small>${visibleChannels().length} total</small></div><div class="workspace-tools"><label>Gauge category <select class="selector" id="catalog-channel-group">${groupOptions(names,channelCategory)}</select></label><input class="search" id="channel-search" placeholder="Search any channel or category…" value="${escapeHTML(S.search)}" aria-label="Search live channels"></div><div class="channel-list">${filtered.slice(channelPage*size,(channelPage+1)*size).map(({field:f,label,group})=>`<button data-add-channel="${escapeHTML(f.name)}"><span><strong>${escapeHTML(label)}</strong><small>${escapeHTML(group)} · ${escapeHTML(f.name)} · ${escapeHTML(f.units)}</small></span><b>+ Add</b></button>`).join('')||'<p class="muted">No matching channels.</p>'}</div>${libraryPagination('channels',channelPage,filtered.length,size)}</section>`+gaugeEditor();
}
// Presentation-only grouping: fields remain sourced exclusively from the live ECU INI.
// Match specific terms before generic terms so an ignition timing field is not filed as a sensor.
const WORKSPACE_GROUPS={
 'Fuel': /fuel|inject|veTable|lambda|afr|mixture|stoich|wallWetting|crank.*enrich|accel.*enrich|wue|airmass/i,
 'Ignition': /ignit|spark|dwell|timing|knock|coil|multispark/i,
 'Idle': /idle|stepper|iac|acIdle/i,
 'Boost': /boost|wastegate|antiLag|launch|turbo/i,
 'Throttle': /etb|dbw|pedal|tps|throttle/i,
 'Sensors': /sensor|adc|thermistor|coolant|clt|iat|map_|maf|baro|pressure|voltage|vbatt|oxygen|wideband|analog/i,
 'Outputs': /output|pin|solenoid|relay|fan|pump|pwm|highside|lowside|vvt|alternator/i,
 'CAN & Connectivity': /can|lin|serial|usb|baud|wifi|broadcast|obd|network/i,
 'Engine': /engine|trigger|crank|cam|firing|cylinder|displacement|rpm|vehicle|speed|gear|limiter/i,
 'Advanced': /lua|script|debug|diagnostic|error|verbose|logging|sdCard|sd_|memory/i
};
const WORKSPACE_CATEGORIES=['All',...Object.keys(WORKSPACE_GROUPS),'Other'];
function fieldCategory(f){const name=String(f.name||'');for(const [category,pattern] of Object.entries(WORKSPACE_GROUPS)){if(pattern.test(name))return category}return 'Other'}
function workspaceFilters(category,prop,items){return `<div class="workspace-filters" aria-label="Filter by tuning system">${WORKSPACE_CATEGORIES.map(cat=>{const count=cat==='All'?items.length:items.filter(f=>fieldCategory(f)===cat).length;return `<button type="button" class="workspace-filter ${category===cat?'active':''}" data-workspace-filter="${prop}" data-category="${escapeHTML(cat)}" aria-pressed="${category===cat?'true':'false'}">${escapeHTML(cat)} <span>${count}</span></button>`}).join('')}</div>`}
function fieldGroupLabel(f){return `<span class="system-tag">${escapeHTML(fieldCategory(f))}</span>`}
function arrays(){return (S.definition?.cal||[]).filter(c=>c.kind==='array'&&c.height>1&&c.byteLength<=4096)}
function tables(){const all=arrays();const sel=all.filter(x=>(S.tableCategory==='All'||fieldCategory(x)===S.tableCategory)&&x.name.toLowerCase().includes(S.tableSearch.toLowerCase()));
 if(S.editor)return editorView();
 return pageHeader('03','Calibration maps','Firmware-defined tuning maps · organized by engine system',button('load-ini','Load ECU .ini','ghost'))+
 statusMessage()+`<div class="panel"><div class="panel-header"><h2>Map library</h2><span class="pill">${all.length} maps · ${sel.length} shown</span></div>
 ${workspaceFilters(S.tableCategory,'tables',all)}
 <div class="workspace-tools"><input id="table-search" class="search" placeholder="Search VE, ignition, lambda, corrections…" value="${escapeHTML(S.tableSearch)}" aria-label="Search calibration maps"><span class="tiny">${sel.length} matching maps</span></div>
 <div class="field-list">${sel.slice(0,180).map(x=>`<button class="field-item" data-load-field="${escapeHTML(x.name)}" data-field-page="${x.page}"><span><strong>${escapeHTML(cleanLabel(x.name))}</strong><small>PAGE ${x.page} · ${x.width} × ${x.height} · ${x.type} · OFFSET ${x.offset}</small></span>${fieldGroupLabel(x)}</button>`).join('')||'<p class="muted">No matching maps. Try All systems or a different search.</p>'}</div>
 ${sel.length>180?'<p class="hint spaced">Showing the first 180 matches. Refine the search for more.</p>':''}</div>`;
}
let libraryPage=0,channelPage=0,libraryCategory='All',channelCategory='All',catalogCache=null;
function presentationCatalog(){
 if(!S.definition)return {entries:[],channelGroups:new Map(),missingCodec:0};
 if(catalogCache?.def!==S.definition||catalogCache.raw!==S.rawIni)catalogCache={def:S.definition,raw:S.rawIni,data:iniPresentationCatalog(S.rawIni,S.definition,S.tsStructure||tunerStructure(S.rawIni))};
 return catalogCache.data;
}
function groupOptions(groups,selected){return ['All',...groups].map(g=>`<option value="${escapeHTML(g)}" ${g===selected?'selected':''}>${escapeHTML(g)}</option>`).join('');}
function libraryPagination(kind,index,total,size){
 const pages=Math.max(1,Math.ceil(total/size));return `<div class="btnrow spaced"><button class="btn ghost" data-catalog-page="${kind}:-1" ${index===0?'disabled':''}>Previous</button><span class="tiny">Page ${index+1} of ${pages} · ${total} results</span><button class="btn ghost" data-catalog-page="${kind}:1" ${index+1>=pages?'disabled':''}>Next</button></div>`;
}
function allSettings(){
 if(S.editor)return editorView();
 const catalog=presentationCatalog(),entries=catalog.entries,other='Not assigned to an INI menu';
 const groups=[...new Set(entries.flatMap(r=>r.locations.length?r.locations.map(l=>l.loc[0]):[other]))];
 if(libraryCategory!=='All'&&!groups.includes(libraryCategory))libraryCategory='All';
 const q=S.search.trim().toLowerCase();
 const shown=entries.filter(r=>(libraryCategory==='All'||(r.locations.length?r.locations.some(l=>l.loc[0]===libraryCategory):libraryCategory===other))&&[r.name,...r.locations.flatMap(l=>[l.label,...l.loc])].join(' ').toLowerCase().includes(q));
 const size=60;libraryPage=Math.min(libraryPage,Math.max(0,Math.ceil(shown.length/size)-1));
 const rows=shown.slice(libraryPage*size,(libraryPage+1)*size).map(r=>{
  const f=r.field,place=r.locations.find(l=>l.loc[0]===libraryCategory)||r.locations[0];
  const label=place?.label||cleanLabel(r.name),path=place?.loc.join(' / ')||other;
  const body=`<span><strong>${escapeHTML(label)}</strong><small>${escapeHTML(path)} · ${escapeHTML(r.name)} · Page ${r.page}</small></span>`;
  if(f&&r.declarations.length<=1)return `<button class="field-item" data-load-field="${escapeHTML(f.name)}" data-field-page="${f.page}">${body}${f.width*f.height===1?settingValue(f):fieldGroupLabel(f)}</button>`;
  return `<details class="field-item"><summary>${body}<small>${r.declarations.length>1?'Multiple INI variants · inspect declaration':'Definition present · codec unsupported'}</small></summary>${r.declarations.map(d=>`<p class="tiny">${escapeHTML(d)}</p>`).join('')}</details>`;
 }).join('');
 return pageHeader('04','ECU settings','Browse the ECU’s original menu hierarchy or search every declared parameter',button('load-ini','Load definition','ghost'))+
 statusMessage()+`<div class="panel"><div class="panel-header"><h2>INI parameter catalogue</h2><span class="pill">${entries.length} parameters · ${catalog.missingCodec} undecoded</span></div>
 <div class="workspace-tools"><label>INI menu <select class="selector" id="catalog-settings-group">${groupOptions(groups,libraryCategory)}</select></label><input class="search" id="setting-search" placeholder="Search settings, captions or menu names…" value="${escapeHTML(S.search)}" aria-label="Search settings"></div>
 <div class="field-list">${rows||'<p class="muted">No matching settings.</p>'}</div>${libraryPagination('settings',libraryPage,shown.length,size)}</div>`;
}
function groupedChannels(){
 const visible=new Set(visibleChannels().map(f=>f.name)),source=presentationCatalog().channelGroups;
 return [...source].map(([name,items])=>[name,items.filter(x=>visible.has(x.field.name))]).filter(([,items])=>items.length);
}
function groupedGaugeOptions(selected){
 return groupedChannels().map(([name,items])=>`<optgroup label="${escapeHTML(name)}">${items.map(({field:f,label})=>`<option value="${escapeHTML(f.name)}" ${f.name===selected?'selected':''}>${escapeHTML(label)} (${escapeHTML(f.units)})</option>`).join('')}</optgroup>`).join('');
}
function changed(){return S.editor&&S.editor.current.some((b,i)=>b!==S.editor.original[i])}
function effectiveField(f){return f.kind==='array'&&(f.scale===null||f.translate===null)?{...f,scale:1,translate:0,editable:true,units:'raw'}:f}
function entryValue(e,i){if(e.previewValues)return e.previewValues[i]??null;return getValue(e.current,relative(effectiveField(e.field),e.start),i,S.definition.endianness)}
function activeEdit(){return S.axisSelection?S.editorAxes?.[S.axisSelection.axis]:S.editor}
function selectedIndexes(){return S.axisSelection?[S.axisSelection.index]:S.selection}
function stageSelected(fn){return stage(selectedIndexes(),fn,activeEdit())}
function editorValue(index){return entryValue(S.editor,index)}
function reversedMapRows(y,height){return Boolean(y&&Number.isFinite(y.field.scale)&&Number.isFinite(y.field.translate)&&loadAxisReversed(Array.from({length:height},(_,i)=>entryValue(y,i))))}
function editorView(){
 const e=S.editor,f=e.field,table=f.height>1,curve=f.kind==='array'&&f.width>1&&f.height===1,grid=table||curve;
 const x=S.editorAxes?.x,y=S.editorAxes?.y,selected=S.axisSelection,dirty=staged(),preview=e.preview===true,reverse=reversedMapRows(y,f.height);
 const pageDirty=dirty.filter(d=>d.field.page===f.page);
 const isDirtyField=v=>v&&v.current.some((b,i)=>b!==v.original[i]);
 let content='',plot='';
 if(grid){
   const vals=Array.from({length:f.width*f.height},(_,i)=>editorValue(i));
   const numeric=vals.filter(Number.isFinite),lo=Math.min(...numeric),hi=Math.max(...numeric);
   let html=`<div class="table-scroll"><table class="tune-grid axis-grid"><thead><tr><th class="axis-corner">${x&&y?`${escapeHTML(y.field.units||'Load')} / ${escapeHTML(x.field.units||'RPM')}`:'ROW / COL'}</th>`+
    Array.from({length:f.width},(_,i)=>x?
      `<th class="axis-heading ${selected?.axis==='x'&&selected.index===i?'axis-selected':''}"><button data-axis-cell="x" data-axis-index="${i}" title="${preview?'Select RPM bin':'Edit X axis'}">${format(entryValue(x,i))}</button></th>`:
      `<th class="axis-heading">${i+1}</th>`).join('')+'</tr></thead><tbody>';
   for(let visualRow=0;visualRow<f.height;visualRow++){
     const r=mapRow(visualRow,f.height,reverse);
     html+=`<tr><th class="axis-heading ${selected?.axis==='y'&&selected.index===r?'axis-selected':''}">${y?`<button data-axis-cell="y" data-axis-index="${r}" title="${preview?'Select load bin':'Edit Y axis'}">${format(entryValue(y,r))}</button>`:r+1}</th>`;
     for(let c=0;c<f.width;c++){
       const index=r*f.width+c,v=vals[index],level=hi===lo?0.5:(v-lo)/(hi-lo),bg=level>.7?'hot':level>.3?'mid':'cool',sel=!selected&&S.selection.includes(index)?'sel':'';
       html+=`<td class="${bg} ${sel}"><button data-cell="${index}" title="${preview?'Click to inspect value':'Click to select, Shift-click for range, double-click to edit'}">${format(v)}</button></td>`;
     }html+='</tr>';
   }
   content=html+'</tbody></table></div>'+`<p class="hint">${x||y?'Grey headings are editable axis cells.':'No axis arrays resolved from this firmware definition.'} Select cells, then adjust or set a value.${[x,y].some(a=>a&&(a.field.scale===null||a.field.translate===null))?' Conditional axis conversion could not be resolved; affected axes display and edit raw ECU units.':''}</p>`+
     '';
   plot=table?'<div class="section-label">3D SURFACE PREVIEW</div><canvas id="map-surface" class="tuning-plot" width="900" height="260"></canvas>':'<div class="section-label">CURVE PREVIEW</div><canvas id="curve-chart" class="tuning-plot" width="900" height="235"></canvas>';
 }else{
   const val=editorValue(0);
   const selector=f.kind==='bits'&&f.options?.length>1&&f.options.length<257
     ?`<select id="scalar-value" class="field" style="width:100%" ${f.editable?'':'disabled'}>${f.options.map((name,i)=>`<option value="${i}" ${i===val?'selected':''}>${i} — ${escapeHTML(name)}</option>`).join('')}</select>`
     :`<input id="scalar-value" class="field" type="number" step="any" value="${Number.isFinite(val)?val:''}" style="width:100%" ${f.editable?'':'disabled'}>`;
   content=`<div class="panel"><div class="row"><div style="flex:1;min-width:140px"><h3>ECU value when opened</h3><div class="number">${format(getValue(e.original,relative(f,e.start),0,S.definition.endianness))} <span class="unit">${escapeHTML(f.units)}</span></div></div><div style="flex:2;min-width:180px"><label for="scalar-value">Value</label>${selector}</div></div></div>`;
 }
 if(preview)return `<div class="ds-editor-header">${button('close-editor','‹ Back','ghost')}<div><h1 class="preview-map-title">${dsIcon(11)}<span>${escapeHTML(S.editorTable?.name||cleanLabel(f.name))}</span></h1><small>${f.width} × ${f.height} · ${escapeHTML(f.units||f.type)}</small></div><span class="pill">READ-ONLY TUNE</span></div>
 <section class="panel ds-edit-panel preview-map"><div class="map-selection-bar"><strong>Saved tune</strong><span>${format(entryValue(activeEdit(),selectedIndexes()[0]))} ${escapeHTML(activeEdit().field.units||'')}</span></div>
 <p class="map-trace-status" id="map-trace-status" role="status">Waiting for live axis values</p>${content.split('<p class="hint">')[0]}
 <details class="map-plot-details"><summary>Map graph</summary>${plot}</details></section>`;
 return `<div class="ds-editor-header">${button('close-editor','‹ Back','ghost')}<div><h1>${escapeHTML(cleanLabel(f.name))}</h1><small>${f.width} × ${f.height} · ${escapeHTML(f.units||f.type)}</small></div><details class="editor-extras"><summary>Tools</summary><div>${button('backup','Backup & download','ghost')}${button('download-saved-backup','Download saved backup','ghost')}${button('export-patch','Save patch','ghost')}${button('import-patch','Load patch','ghost')}${button('ram-apply','Retry paused RAM operation','ghost',canApplyRam()?'':'disabled')}</div></details></div>`+
 (S.signatureMismatch?notice('Definition signature mismatch. ECU writes are blocked.','error'):'')+
 `<div class="grid g2 ds-editor-grid"><div class="panel ds-edit-panel"><div class="panel-header"><h2>${escapeHTML(f.name)}</h2><div class="btnrow"><span class="pill">${f.type}</span><span class="pill ${pageDirty.length?'orange':'green'}">${pageDirty.length?`${pageDirty.length} UNSAVED FIELDS`:'ECU MATCHED'}</span></div></div>${grid?`<div class="map-selection-bar"><strong>${S.axisSelection?`Axis ${S.axisSelection.axis.toUpperCase()} · ${S.axisSelection.index+1}`:`${S.selection.length} selected`}</strong><span>${escapeHTML(format(entryValue(activeEdit(),selectedIndexes()[0])))} ${escapeHTML(activeEdit().field.units||'')}</span>${button('range-mode',S.rangeMode?'Range ON':'Range OFF',S.rangeMode?'primary':'ghost')}</div>`:''}${grid?'<p class="map-trace-status" id="map-trace-status" role="status">Waiting for live axis values</p>':''}${content}<div class="toolbar spaced ds-edit-toolbar">${grid?
  `<div class="step-pairs"><div>${button('dec01','−0.1','ghost')}${button('inc01','+0.1','ghost')}</div><div>${button('dec1','−1','ghost')}${button('inc1','+1','ghost')}</div><div>${button('dec5','−5','ghost')}${button('inc5','+5','ghost')}</div></div><div class="map-edit-actions">${button('edit-selected','Set value','primary')}${button('smooth','Smooth','ghost')}</div>`:
  `<span class="scalar-staging-hint">Edits apply automatically when GPIO8 isolation is confirmed.</span>`}
 ${button('undo','Undo','ghost',S.undo.length?'':'disabled')}${button('redo','Redo','ghost',S.redo.length?'':'disabled')}</div>${plot?`<details class="map-plot-details" ${window.innerWidth>760?'open':''}><summary>Map graph</summary>${plot}</details>`:''}</div>
 <details class="panel ds-session"><summary>Calibration session & backups</summary><h2>Calibration session</h2><p class="note">Apply RAM verifies changes without saving flash. Nonzero RPM is permitted only in the existing GPIO8-isolated bench mode. Burn remains stopped-RPM only.</p>
 <div class="rule"></div>${dataRow('Pending fields',String(dirty.length))}${dataRow('Pending bytes',String(modifiedBytes()))}${dataRow('Current page',`${pageDirty.length} edited fields`)}${dataRow('Page backup',savedBackup(f.page)?'Saved on this device · downloadable':'Saved automatically on this device before write',savedBackup(f.page)?'good-text':'warn-text')}${dataRow('Page persistence',S.definition.pageBurnable?.[f.page-1]?'FLASH BURN SUPPORTED':'RAM / NO BURN COMMAND')}${dataRow('Write access',S.status?.write_access_ready?'ENABLED — RAM / STOPPED BURN':S.status?'ESP32 FIRMWARE REPORTS DISABLED':'WAITING FOR ESP32 STATUS',S.status?.write_access_ready?'good-text':'bad-text')}${dataRow('Authorization',S.status?.write_access_ready?'Existing GPIO8 bench or stopped RPM authorization':'Not enabled')}${dataRow('BrickOS firmware',S.status?.brick_os_build||'Version unknown — check actual ESP32 flash')}
 ${S.lastWriteError?notice('Previous burn attempt stopped at '+escapeHTML(S.lastWritePhase)+': '+escapeHTML(S.lastWriteError),'error'):''}<div class="rule"></div><div class="btnrow">${button('discard-page','Discard page edits','danger',pageDirty.length?'':'disabled')}</div><p class="hint spaced">Burn automatically checks stopped RPM, saves a full ECU backup on the ESP32, verifies write bytes, performs one flash command per changed burnable page and confirms readback. Apply RAM does not send a flash command. A different client must not edit at the same time.</p></details></div><div class="burn-dock"><div class="burn-dock-copy"><strong>${dirty.length?`${dirty.length} unsaved field${dirty.length!==1?'s':''} · ${modifiedBytes()} byte${modifiedBytes()!==1?'s':''}`:'No local unsaved edits'}</strong><span>${S.ramUncertain?'RAM outcome unknown — reconcile before continuing':ramPending()?'RAM applied · flash not saved':dirty.length?(S.autoRam?'RAM update pending':'RAM paused · see Tools'):'No local pending edits · ECU RAM view'}</span></div><div class="ram-burn-actions"><span class="pill">${S.autoRam&&S.status?.bench_ram_isolated===true?'GPIO8 · AUTO RAM':S.autoRam?'GPIO8 · WAITING':'RAM PAUSED'}</span>${button('burn',dirty.length?'Burn changes':'Saved','burn-button',dirty.length&&!S.ramUncertain&&!S.working?'':'disabled')}</div></div>`;
}

function logs(){const files=S.logs||[];
 return pageHeader('05','Logging & files','Record on the client, not the adapter',button('reload-logs','Refresh files','ghost'))+
 notice('Adapter recording is disabled. Internal flash is reserved for the ECU INI; calibration backups stay on the connected device. Brick Tuner Suite records to its own SD card; browser-local recording is not yet implemented.')+
 ` <div class="section-label">LEGACY FILE ARCHIVE</div><div class="panel"><div class="panel-header"><h2>Stored logs</h2><span class="pill">${files.length} visible</span></div>${files.map(f=>`<div class="file-row"><span><strong>${escapeHTML(f.name)}</strong><small class="muted"> · ${(f.size/1024).toFixed(1)} KB</small></span><button class="btn ghost" data-file="${escapeHTML(f.name)}" data-file-action="view">Analyze</button><div class="btnrow"><button class="btn ghost" data-file="${escapeHTML(f.name)}" data-file-action="download">Download</button><button class="btn danger" data-file="${escapeHTML(f.name)}" data-file-action="delete">Delete</button></div></div>`).join('')||'<p class="muted">No existing adapter logs.</p>'}</div>
 <div class="btnrow spaced">${button('import-log','Analyze local .blg file','ghost')}</div>${S.viewer?logViewer():''}`;
}
function logViewer(){const d=S.viewer,data=d.records||[];const channels=visibleChannels().filter(f=>f.offset>=d.offset&&f.offset+TYPES[f.type]<=d.offset+d.size);
 return `<div class="section-label">LOG ANALYZER</div><div class="panel"><div class="panel-header"><h2>Binary log viewer</h2>${button('export-csv','Export CSV','primary')}</div><p class="tiny">${data.length} records · offset ${d.offset} · ${d.size} bytes each ${d.truncated?'· Last record truncated':''}</p><div class="row spaced"><label>Plot channel</label><select id="log-channel" class="selector">${channels.map(x=>`<option value="${escapeHTML(x.name)}" ${x.name===S.viewChannel?'selected':''}>${escapeHTML(x.name)}</option>`).join('')}</select></div><canvas id="log-chart" class="logplot" width="1000" height="230"></canvas></div>`;
}
// Display-only connection observer. Never authorizes ECU transactions.
function observedConnection(status){
 if(!status)return 'ESP status unavailable';
 if(status.usb_device_ready!==true)return status.usb_device_ready===false?'USB not ready':'USB status unknown';
 if(status.ecu_session_connected!==true)return status.ecu_session_connected===false?'ECU session unavailable':'ECU session unknown';
 return 'ECU session reported ready';
}
function observeRecovery(o,state,now){
 if(o.state===null){o.state=state;return;}
 if(o.state===state)return;
 const ready='ECU session reported ready';
 if(o.state===ready&&state!==ready){o.losses++;o.downSince=now;}
 if(state===ready&&o.downSince!==null){o.recoveries++;o.lastMs=Math.max(0,now-o.downSince);o.downSince=null;}
 o.state=state;
}
const recoveryObservation={state:null,losses:0,recoveries:0,downSince:null,lastMs:null};
// Read-only system health: reuse existing status polling, no new ECU requests.
function healthMetrics(z){
 const num=(key,unit='',digits=0,scale=1)=>typeof z?.[key]==='number'&&Number.isFinite(z[key])?`${(z[key]*scale).toFixed(digits)}${unit}`:'Unavailable';
 const flag=key=>typeof z?.[key]==='boolean'?(z[key]?'Yes':'No'):'Unavailable';
 return [
 ['USB host start / initialized (uptime)',`${num('usb_host_start_ms',' ms')} / ${num('usb_host_ready_ms',' ms')}`],['USB last CDC open / line setup',`${num('usb_last_open_ms',' ms')} / ${num('usb_last_line_ms',' ms')}`],['USB open / line / control result',`${z?.usb_open_attempts>0?(z?.usb_last_open_error||'Unavailable'):'Not measured'} / ${z?.usb_successful_opens>0?(z?.usb_last_line_error||'Unavailable'):'Not measured'} / ${z?.usb_successful_opens>0?(z?.usb_last_control_error||'Unavailable'):'Not measured'}`],['USB ready (uptime)',num('usb_ready_ms',' ms')],['Storage boot / INI hash',`${num('storage_boot_ms',' ms')} / ${num('ini_boot_ms',' ms')}`],['ECU handshake duration',num('ecu_handshake_ms',' ms')],['ECU signature verified (uptime)',num('ecu_handshake_verified_ms',' ms')],
 ['ESP build',z?.brick_os_build||'Unavailable'],['ECU USB ready',flag('usb_device_ready')],['ECU session connected',flag('ecu_session_connected')],
 ['ECU handshake',z?.ecu_handshake_state||'Unavailable'],['ECU signature',z?.ecu_signature||'Not verified'],['Handshake attempts / successes',`${num('ecu_handshake_attempts')} / ${num('ecu_handshake_successes')}`],['INI cached',flag('ini_cached')],['INI cache busy',flag('ini_cache_busy')],['INI matches ECU',flag('ini_matches_ecu')],['INI size',num('ini_size',' bytes')],['INI SHA-256',z?.ini_sha256||'Unavailable'],['ECU SD state',z?.ecu_sd_ini_state||'Unavailable'],['Last USB error',z?.last_error||'Unavailable'],['Failed live read length / offset',`${num('live_last_failed_length',' B')} / ${num('live_last_failed_offset',' B')}`],
 ['Native scattered telemetry',z?.live_scatter_supported===true?'Supported':'Not enabled in this build'],['ESP sampler / target',`${num('live_actual_hz',' Hz',1)} / ${num('live_target_hz',' Hz')}`],['USB capture duration',num('live_sample_duration_us',' ms',2,0.001)],['ECU sample age',num('live_sample_age_ms',' ms')],
 ['Live samples OK / failed',`${num('live_samples_ok')} / ${num('live_samples_failed')}`],['USB requests OK / failed',`${num('ok_requests')} / ${num('failed_requests')}`],
 ['USB disconnects / open failures',`${num('usb_disconnects')} / ${num('usb_open_failures')}`],['Log queue drops',num('log_queue_drops')],['Wi-Fi clients',num('wifi_connected_clients')],['Wi-Fi last disconnect code',num('wifi_last_disconnect_reason')],
 ['ESP uptime',num('uptime_ms',' min',1,1/60000)],['Boot counter',num('boot_counter')],['Reset reason code',num('reset_reason')],['Last recorded query stage',z?.last_query_stage||'Unavailable'],['HTTP stack high-water',num('http_stack_free_words',' (reported units)')],['Storage status',z?.storage_error||'Unavailable']
 ];
}
function systemHealth(){
 const age=S.healthStatusAt?Date.now()-S.healthStatusAt:Infinity;
 const fresh=Boolean(S.status&&age>=0&&age<=5000);
 const rows=healthMetrics(fresh?S.status:null);
 const link=observedConnection(fresh?S.status:null);
 rows.push(['Status HTTP round trip',fresh&&S.healthStatusRtt!==null?`${S.healthStatusRtt.toFixed(1)} ms`:'Unavailable']);
 rows.push(['Observed connection',link],['Observed connection losses',String(recoveryObservation.losses)],['Observed recoveries',String(recoveryObservation.recoveries)],['Last observed outage',recoveryObservation.lastMs===null?'Not measured':`${recoveryObservation.lastMs} ms`]);
 const state=fresh?`Status received ${(age/1000).toFixed(1)} s ago`:'Status unavailable or stale';
 return `<div class="section-label">SYSTEM HEALTH · READ-ONLY</div><section class="panel"><div class="panel-header"><h2>Connection and device health</h2><span class="pill ${fresh?'green':'orange'}">${fresh?'FRESH':'STALE / UNKNOWN'}</span></div><p class="tiny">${escapeHTML(state)} · Existing status feed only. Missing measurements are unavailable, not zero. HTTP timing is not Wi-Fi-only latency.</p><div class="grid g2">${rows.map(([k,v])=>dataRow(k,v)).join('')}</div><button class="btn ghost" data-action="health-export">Export diagnostic snapshot</button></section>`;
}
/* A stable export surface outside the periodically replaced system page.
 * The text is always selectable; Share is optional on iOS/local HTTP. */
function diagnosticSnapshot(){
 const age=S.healthStatusAt?Date.now()-S.healthStatusAt:null;
 const fresh=!!S.status&&age!==null&&age>=0&&age<=5000;
 const z=S.status||S.lastHealthStatus||null;
 return JSON.stringify({schema:'brick-health-v2',captured_at:new Date().toISOString(),status:fresh?'fresh':z?'last-known (not current)':'unavailable',status_age_ms:age,
  metrics:Object.fromEntries(healthMetrics(z)),browser:{transport_error:S.statusTransportError||null,ini_state:S.iniResolveState||null,loaded_ini_signature:S.definition?.signature||null,loaded_ini_sha256:S.iniRevision||null,live_error:S.liveLastError||null,live_failures:S.liveFailureCount||0,live_request_bytes:S.definition?liveCaptureLength():null},
  recovery:{losses:recoveryObservation.losses,recoveries:recoveryObservation.recoveries,last_ms:recoveryObservation.lastMs}},null,2);
}
function openDiagnosticExport(){
 document.getElementById('brick-diagnostic-export')?.remove();
 const overlay=document.createElement('div');overlay.id='brick-diagnostic-export';overlay.className='modal';overlay.style.zIndex='10000';
 overlay.innerHTML='<section class="dialog" role="dialog" aria-modal="true" aria-label="Diagnostic snapshot" style="width:min(92vw,620px);max-height:85vh;overflow:auto"><h2>Diagnostic snapshot</h2><p class="tiny">Download, share, or select the text below and copy it. The report is fixed at the time you opened it.</p><textarea aria-label="Diagnostic report JSON" readonly rows="12" style="width:100%;box-sizing:border-box;font:12px monospace;overflow:auto"></textarea><div class="btnrow spaced"><button class="btn primary" data-export="save">Download JSON</button><button class="btn ghost" data-export="share">Share / Save to Files</button><button class="btn ghost" data-export="copy">Select / Copy</button><button class="btn ghost" data-export="close">Close</button></div><p class="tiny" role="status"></p></section>';
 const area=overlay.querySelector('textarea'),msg=overlay.querySelector('[role="status"]');
 const report=diagnosticSnapshot();area.value=report;
 overlay.addEventListener('click',async event=>{
  const action=event.target.closest('[data-export]')?.dataset.export;if(!action)return;
  if(action==='close'){overlay.remove();return;}
  if(action==='save'){
   const url=URL.createObjectURL(new Blob([report],{type:'application/json'}));
   const a=document.createElement('a');a.href=url;a.download='brick-health.json';document.body.append(a);a.click();a.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);msg.textContent='Download requested. If it does not appear, use Share or Select / Copy.';return;
  }
  if(action==='share'){
   try{const file=new File([report],'brick-health.json',{type:'application/json'});
    if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare({files:[file]})){await navigator.share({files:[file]});return;}
   }catch(e){if(e.name==='AbortError')return;}
   msg.textContent='File sharing is unavailable in this browser context. Use Download or select and copy the report.';return;
  }
  if(action==='copy'){
   area.focus();area.select();area.setSelectionRange(0,area.value.length);
   try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(report);msg.textContent='Copied.';return;}}catch{}
   msg.textContent='Report selected. Use the iPhone Copy menu (or long-press the text).';
  }
 });document.body.append(overlay);
}
function refreshSystemHealth(){const node=document.getElementById('system-health');if(node&&S.route==='system')node.innerHTML=systemHealth();}
setInterval(()=>{if(S.route==='system'&&S.healthStatusAt&&Date.now()-S.healthStatusAt>5000){const node=document.getElementById('system-health');if(node&&!node.textContent.includes('STALE / UNKNOWN'))refreshSystemHealth();}},1000);
// Command inventory uses the active definition, never a hardcoded ECU list.
let commandCatalogSource=null,commandCatalogData=null;
function currentCommandCatalog(){if(commandCatalogSource!==S.rawIni){commandCatalogSource=S.rawIni;commandCatalogData=iniCommandCatalog(S.rawIni);}return commandCatalogData||iniCommandCatalog('');}
function iniCommandPanel(){
 const c=currentCommandCatalog(),all=[...c.byName.values()],shown=all.filter(x=>x.buttons.length),declared=all.filter(x=>x.definitions).length;
 if(!S.rawIni)return '<div class="panel"><h2>INI command inventory</h2><p class="tiny">Load an ECU definition to inspect commands.</p></div>';
 const rows=all.map(x=>{const r=x.resolution,shape=r.ok?`${r.count} step${r.count===1?'':'s'}${x.conditional?' · conditional':''}`:r.reason;
 const label=x.buttons[0]?.label||x.name;
 return `<div class="data-row"><div><strong>${escapeHTML(label)}</strong><p class="tiny">${escapeHTML(x.name)} · ${escapeHTML(shape)} · ${x.buttons.length?'Button':'No button'}</p></div><button class="btn ghost" data-ini-command-inspect="${escapeHTML(x.name)}">Inspect</button>${['cmd_mount_pc','cmd_mount_ecu','cmd_unmount','cmd_toothlogger_shot'].includes(x.name)&&x.buttons.length?`<button class="btn primary" data-ini-storage="${escapeHTML(x.name)}">Run SD command</button>`:''}${x.readChainCandidate?`<button class="btn ghost" data-ini-command-read="${escapeHTML(x.name)}">Run verified read</button>`:''}${x.buttons.length&&x.buttons.every(b=>!b.conditional)&&x.resolution.ok&&!x.conditional&&!x.readChainCandidate&&!['cmd_mount_pc','cmd_mount_ecu','cmd_unmount','cmd_toothlogger_shot'].includes(x.name)&&x.name!=='cmd_test_cancel'&&!/stim/i.test(x.name)?`<button class="btn primary" data-ini-command-guarded="${escapeHTML(x.name)}">Check &amp; run</button>`:''}</div>`;}).join('');
 return `<div class="section-label">ECU COMMANDS · INI-DRIVEN</div><section class="panel"><h2>Controller command inventory</h2><p class="tiny">${declared} declared names · ${shown.length} distinct button commands · ${c.buttons.length} button references. Unconditional command chains can be submitted for verified read execution. BrickOS resolves the matching INI and accepts only supported read operations; supported unconditional sensor and output-test commands use slide confirmation and their existing guarded routes. Unsupported commands remain inspection-only.</p><details><summary>Show all INI commands</summary>${rows}</details><p id="ini-command-result" class="tiny" role="status" aria-live="polite"></p></section>`;
}
// R47: explicit browser confirmation for existing guarded routes only.
// A UI slider is confirmation, not proof of isolation or authorization.
let guardedUiBusy=false;
function guardedSlide(label,route){
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='guarded-command-dialog';
  dialog.innerHTML=`<form method="dialog"><h2>Confirm ECU command</h2><p class="guarded-label">${escapeHTML(label)}</p><p>${route==='GUARDED_OUTPUT_TEST'?'Isolated output test: verify harness power is disconnected and moving components are clear.':'Sensor capture: position the sensor, confirm the engine is stopped and harness is isolated.'}</p><p>GPIO8, current USB session, matching INI and the firmware's operation checks must pass. An acknowledgement does not verify physical state.</p><label for="guarded-command-slider">Slide to unlock</label><input id="guarded-command-slider" type="range" min="0" max="100" value="0" aria-label="Slide to unlock command"><div class="btnrow"><button class="btn ghost" value="cancel">Cancel</button><button class="btn danger" value="execute" disabled>Execute once</button></div></form>`;
  const slider=dialog.querySelector('input'),execute=dialog.querySelector('[value="execute"]');
  slider.addEventListener('input',()=>{execute.disabled=Number(slider.value)!==100;});
  const timer=setTimeout(()=>dialog.close('cancel'),20000);
  dialog.addEventListener('close',()=>{clearTimeout(timer);const confirmed=dialog.returnValue==='execute'&&Number(slider.value)===100;dialog.remove();resolve(confirmed);},{once:true});
  document.body.append(dialog);dialog.showModal();
 });
}
async function runGuardedIniCommand(name){
 if(guardedUiBusy||S.working)return;
 const entry=currentCommandCatalog().byName.get(name);
 if(!entry?.resolution.ok||entry.conditional||!entry.buttons.length||entry.buttons.some(b=>b.conditional)||/stim/i.test(name)){
  toast('Command unavailable: unresolved, conditional or simulator command.',true);return;
 }
 const signature=S.ecuSignature,revision=S.iniRevision;
 if(!connected()||!safeSignature()||!/^[a-f0-9]{64}$/i.test(revision)){toast('Matching verified ECU and INI required.',true);return;}
 guardedUiBusy=true;
 const same=()=>connected()&&safeSignature()&&!S.working&&S.ecuSignature===signature&&S.iniRevision===revision;
 try{
  const fresh=await api('/api/status');
  const epoch=fresh?.usb_disconnects;
  const context={signature,revision,usb_epoch:epoch,command:name};
  const check=(z)=>same()&&z?.ecu_session_connected===true&&z.usb_device_ready===true&&z.ecu_signature===signature&&z.ini_sha256===revision&&Number.isSafeInteger(epoch)&&epoch>=0&&z.usb_disconnects===epoch&&z.harness_disconnected===true&&z.ts_physical_output_tests_enabled===true;
  if(!check(fresh))throw Error('GPIO8 isolation, USB session or verified INI unavailable');
  const inspect=await api('/api/ts/inspect?name='+encodeURIComponent(name));
  const route=inspect.execution_route;
  if(!same()||inspect.ecu_command_sent!==false||!['GUARDED_SENSOR_CAPTURE','GUARDED_OUTPUT_TEST'].includes(route))throw Error('No reviewed execution route for this INI command');
  if(!await guardedSlide(entry.buttons[0]?.label||name,route))return;
  if(!check(await api('/api/status')))throw Error('ECU, INI or isolation changed; command cancelled');
  const current=await api('/api/ts/inspect?name='+encodeURIComponent(name));
  if(!same()||current.execution_route!==route||current.ecu_command_sent!==false)throw Error('Command route changed; command cancelled');
  let reply;
  if(route==='GUARDED_OUTPUT_TEST'){
   const prep=await api('/api/test/preflight',{...context,client:'browser'});
   if(!same()||!prep?.token)throw Error('Preflight expired or ECU changed');
   reply=await api('/api/test/start',{...context,token:prep.token,confirm:'HARNESS_REMOVED_SLIDE_CONFIRMED'});
  }else{
   reply=await api('/api/sensors/capture',{...context,confirm:'HARNESS_REMOVED_SLIDE_CONFIRMED'});
  }
  if(reply?.command_acknowledged!==true)throw Error('Acknowledgement unavailable; verify ECU state');
  toast(route==='GUARDED_SENSOR_CAPTURE'?'Capture acknowledged; reopen settings and verify before burning.':'Output test acknowledged; physical state not verified.');
 }catch(e){toast(String(e.message)+' — do not automatically retry; verify ECU state.',true);}
 finally{guardedUiBusy=false;}
}
// Report every command action even when navigation/rerender removes its inline result.
function reportIniCommand(message,isError=false){const node=$('#ini-command-result');if(node)node.textContent=message;toast(message,isError);}
async function runIniStorage(name){
 if(guardedUiBusy||S.working||!connected()||!safeSignature())return;
 const signature=S.ecuSignature,revision=S.iniRevision;
 const same=()=>connected()&&safeSignature()&&S.ecuSignature===signature&&S.iniRevision===revision&&!S.working;
 guardedUiBusy=true;
 try{
  const status=await api('/api/status'),info=await api('/api/ts/inspect?name='+encodeURIComponent(name));
  const route=info.execution_route;
  if(!same()||status.ecu_signature!==signature||status.ini_sha256!==revision||!Number.isSafeInteger(status.usb_disconnects)||!['GUARDED_STORAGE_MODE','GUARDED_DTC_SHOT'].includes(route))throw Error('Matching ECU and reviewed SD route required');
  if(!confirm((info.label||name)+'? SD ownership changes may stop ECU logging. Use an isolated stopped fixture.'))return;
  if(!same())throw Error('ECU session changed');
  const reply=await api(route==='GUARDED_DTC_SHOT'?'/api/ts/dtc-shot':'/api/ts/sd-mode',{name,signature,revision,usb_epoch:status.usb_disconnects});
  reportIniCommand(reply.value||'DTC capture acknowledged; check ECU SD report');
 }catch(e){reportIniCommand(e.message,true);}finally{guardedUiBusy=false;}
}
async function inspectIniCommand(name){
 const entry=currentCommandCatalog().byName.get(name);if(!entry){reportIniCommand('Command not found: '+name,true);return;}
 const revision=S.iniRevision,signature=S.ecuSignature;
 if(!safeSignature()||!connected()){reportIniCommand('Connect the matching ECU before checking its bridge route.',true);return;}
 reportIniCommand('Inspecting '+name+'…');
 try{
  const info=await api('/api/ts/inspect?name='+encodeURIComponent(name));
  if(revision!==S.iniRevision||signature!==S.ecuSignature||!safeSignature()||!connected())throw Error('ECU definition or session changed');
  reportIniCommand(name+': '+(info.execution_route||'No verified route')+' — inspection only; no ECU command sent.',info.execution_route==='UNSUPPORTED_REQUIRES_REVIEW');
 }catch(e){reportIniCommand('Inspection failed: '+e.message,true);}
}
async function readNamedIniQuery(name){
 const entry=currentCommandCatalog().byName.get(name);if(!entry?.readChainCandidate){reportIniCommand('No verified read candidate for '+name,true);return;}
 const signature=S.ecuSignature,revision=S.iniRevision;
 if(S.working||!connected()||!safeSignature()||!revision){reportIniCommand('Matching ECU and verified INI required; no command sent.',true);return;}
 const same=()=>!S.working&&connected()&&safeSignature()&&S.ecuSignature===signature&&S.iniRevision===revision;
 reportIniCommand('Checking read sequence '+name+'…');
 try{
  const status=await api('/api/status');
  if(!same()||!status.ecu_session_connected||status.ecu_signature!==signature||status.ini_sha256!==revision)throw Error('ECU or INI changed');
  const info=await api('/api/ts/inspect?name='+encodeURIComponent(name));
  if(!same()||info.execution_route!=='READ_QUERY'||info.ecu_command_sent!==false)throw Error('No verified read-only route');
  const reply=await api('/api/ts/named-read',{name,signature,revision});
  if(!same()||reply.mode!=='READ_QUERY')throw Error('ECU session changed or response invalid');
  reportIniCommand(name+': '+String(reply.value??''));
 }catch(e){reportIniCommand('Read query failed: '+e.message,true);}
}
let offlineIniAudit=null,offlineIniAuditRequest=0,offlineProject=null;
function previewFlags(input){const opts=Object.create(null);for(const token of (input||'').split(',').map(x=>x.trim()).filter(Boolean)){const m=token.match(/^([A-Za-z_]\w*)\s*=\s*([01])$/);if(!m)throw Error('Invalid project flag '+token);opts[m[1]]=m[2]==='1';}return opts;}
function refreshProject(p,save=false){
 p.replayRequest=(p.replayRequest||0)+1;p.replayResult=null;p.replayMessage='';
 p.properties=tsProjectProperties(p.raw,p.flags);
 const values=Object.create(null);
 for(const v of p.properties.variables){if(!v.editable)continue;try{if(Object.hasOwn(p.values,v.name))values[v.name]=validateTsPcVariable(v,p.values[v.name]);else if(v.defaultValue!==null)values[v.name]=v.defaultValue;}catch{}}
 p.values=values;
 if(save){try{const json=JSON.stringify({flags:p.flags,values:p.values});localStorage.setItem(p.key,json);if(localStorage.getItem(p.key)!==json)throw Error('Readback failed');p.message='Saved locally — preview only';}catch{p.message='Local storage unavailable — session only';}}
 offlineIniAudit={...p.report,file:p.file,selectedProfile:summarizeTsDefinition(p.raw,p.flags),expressionAudit:auditTsExpressions(p.raw,p.flags)};
}
function openProject(raw,file,flags){
 const report=inspectIniProtocol(raw),key='brickos-preview-properties-v1:'+encodeURIComponent(report.signature)+':'+raw.length+':'+crc32(new TextEncoder().encode(raw)).toString(16);
 let saved=null;try{saved=JSON.parse(localStorage.getItem(key)||'null');}catch{}
 const p={raw,file,report,key,flags:Object.assign(Object.create(null),saved?.flags||{},flags),values:Object.assign(Object.create(null),saved?.values||{}),message:''};
 refreshProject(p);return p;
}
function projectPanel(){
 const p=offlineProject;if(!p)return '';const prop=p.properties,E=escapeHTML;
 const groups=prop.groups.filter(g=>!g.hidden).map(g=>'<label>'+E(g.label)+'<select class="field" data-preview-group="'+E(g.name)+'"><option value="" disabled '+(g.selected===null?'selected':'')+'>Choose option</option>'+g.options.map(o=>'<option value="'+E(o.name)+'" '+(o.name===g.selected?'selected':'')+'>'+E(o.label||o.name)+'</option>').join('')+'</select></label>').join('');
 const flags=prop.simpleFlags.map(f=>'<label class="data-row"><span>'+E(f.name)+'</span><input type="checkbox" data-preview-flag="'+E(f.name)+'" '+(f.value?'checked':'')+'></label>').join('');
 const vars=prop.variables.map(v=>{
  const value=Object.hasOwn(p.values,v.name)?p.values[v.name]:null,attr=' data-preview-pc="'+E(v.name)+'" ';let input='';
  if(!v.editable)input='<span class="tiny">Unsupported</span>';
  else if(v.kind==='choice')input='<select class="field" '+attr+'><option value="" disabled '+(value===null?'selected':'')+'>Choose value</option>'+v.options.map(o=>'<option value="'+o.index+'" '+(!o.valid?'disabled ':'')+(o.index===value?'selected':'')+'>'+E(o.label)+'</option>').join('')+'</select>';
  else if(v.kind==='boolean')input='<select class="field" '+attr+'><option value="" disabled '+(value===null?'selected':'')+'>Choose value</option><option value="false" '+(value===false?'selected':'')+'>False</option><option value="true" '+(value===true?'selected':'')+'>True</option></select>';
  else if(v.kind==='number')input='<input class="field" type="number" '+attr+' min="'+v.min+'" max="'+v.max+'" step="'+(v.integer?'1':'any')+'" value="'+E(value??'')+'" placeholder="Not set">';
  else input='<input class="field" '+attr+' maxlength="'+v.maxLength+'" value="'+E(value??'')+'" placeholder="Not set">';
  return '<label class="data-row"><span>'+E(v.name)+(v.units?' · '+E(v.units):'')+'</span>'+input+'</label>';
 }).join('');
 const commands=prop.buttons.map(b=>'<div class="data-row"><span>'+E(b.label)+'<small class="tiny"> '+E(b.dialog)+' / '+E(b.command)+'</small></span><span class="tiny">'+E(b.condition||'Unconditional')+(b.behavior.length?' · '+E(b.behavior.join(', ')):'')+' · '+(b.declared?'Preview only':'Missing declaration')+'</span></div>').join('');
 return '<section><h3>Project Properties — local preview</h3><p class="tiny">Selections reprocess this offline INI, not the active ECU, calibration or live protocol.</p>'+groups+'<details open><summary>Project flags ('+prop.simpleFlags.length+')</summary>'+flags+'</details><details><summary>PC variables ('+prop.variables.length+')</summary>'+vars+'</details><details><summary>Declared command buttons ('+prop.buttons.length+')</summary>'+commands+'</details><p role="status" class="tiny">'+E(p.message)+'</p>'+prop.issues.map(i=>'<p class="tiny">'+E('Line '+i.line+': '+i.message)+'</p>').join('')+'</section>';
}
function replayInspector(){
 const p=offlineProject;if(!p)return '';
 const result=p.replayResult,t=result?.telemetry;
 const lines=t?Object.entries(t.values).filter(([name])=>!Object.hasOwn(t.directErrors,name)&&!Object.hasOwn(t.formulaErrors,name)).map(([name,value])=>name+' = '+JSON.stringify(value)).sort().join('\n'):'';
 return '<section><h3>Definition-driven telemetry inspector</h3><p class="tiny">Read-only display. Replay an explicit JSON capture or inspect an already received complete matching browser frame. Does not send ECU commands or change the active tune.</p><label>Capture JSON (signature, output hex, optional one-based pages object)<input type="file" class="field" id="ts-replay-fixture" accept=".json,application/json"></label><p class="tiny">Example: '+escapeHTML('{"signature":"ECU signature","output":"0102","pages":{"1":"0001"}}')+'</p><button type="button" id="ts-replay-current" class="ghost">Inspect current cached frame</button><p role="status" class="tiny">'+escapeHTML(p.replayMessage||'No capture evaluated')+'</p>'+
 (t?dataRow('Direct channels',t.decodedCount+' / '+t.directCount)+dataRow('Unresolved formulas',String(Object.keys(t.formulaErrors).length))+(result.calibration?dataRow('Calibration fields',result.calibration.decodedCount+' / '+result.calibration.constantCount):'')+'<details open><summary>Decoded values</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escapeHTML(lines)+'</pre></details><details><summary>Unresolved inputs and fields</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+escapeHTML(JSON.stringify({direct:t.directErrors,formulas:t.formulaErrors,calibration:result.calibration?.errors},null,2))+'</pre></details>':'')+'</section>';
}
function inspectCurrentReplay(){
 const p=offlineProject;if(!p)return;
 p.replayRequest=(p.replayRequest||0)+1;p.replayResult=null;
 try{
  if(p.raw!==S.rawIni||!connected()||!safeSignature()||!S.latest||Date.now()-S.latestMs>750)throw Error('A fresh matching active INI frame is required');
  const evaluator=createTsReplayEvaluator(p.raw,p.flags);
  if(evaluator.signature!==S.ecuSignature||S.latest.byteLength!==evaluator.outputSize)throw Error('Full matching output block required; select All channels first');
  p.replayResult={telemetry:evaluator.replay(S.latest,p.values)};
  p.replayMessage='Cached frame evaluated; calibration-dependent channels remain unresolved unless explicitly supplied.';
 }catch(e){p.replayMessage=String(e.message||e);}
 updateProjectUI();
}
document.addEventListener('click',e=>{if(e.target.closest('#ts-replay-current'))inspectCurrentReplay();});
function updateProjectUI(){const n=$('#offline-ini-report');if(n)n.innerHTML=offlineIniAuditReport(offlineIniAudit);}

function offlineIniAuditPanel(){const a=offlineIniAudit;return `<div class="panel"><div class="panel-header"><h2>Offline INI compatibility audit</h2></div><p class="tiny">Inspect a definition from any ECU without installing it, changing the active definition, or sending ECU commands.</p><label for="offline-ini-options">Explicit project flags (comma-separated NAME=0 or NAME=1)</label><input class="field" id="offline-ini-options" value="" placeholder="INI_VERSION_2=1, CELSIUS=0"><p class="tiny">Unspecified external options are reported; this preview never enables ECU commands.</p><label for="offline-ini-audit">Choose definition</label><input class="field" id="offline-ini-audit" type="file"><div id="offline-ini-report" role="status" aria-live="polite">${offlineIniAuditReport(a)}</div></div>`;}
function offlineIniAuditReport(a){if(!a)return '<p class="tiny">No offline definition inspected.</p>';if(a.error)return `<p class="notice warn">${escapeHTML(a.error)}</p>`;return `${dataRow('File',a.file)}${dataRow('Signature',a.signature||'Unresolved')}${dataRow('Protocol family',a.family)}${dataRow('Live transport',a.liveAdapter)}${dataRow('Parsed settings / channels',a.parsedSettings+' / '+a.parsedChannels)}${dataRow('Pages / output bytes',a.pageSizes.length+' / '+(a.outputSize??'Unresolved'))}${dataRow('Conditional directives',a.conditionalCount)}${dataRow('Repeated definitions',a.duplicateFields.length)}${dataRow('Command declarations / buttons',a.commandCount+' / '+a.buttonCount)}${projectPanel()}${replayInspector()}${a.expressionAudit?`<h3>Expression compatibility</h3>${dataRow('Calculated formulas parsed',a.expressionAudit.formulaParsed+' / '+a.expressionAudit.formulas)}${dataRow('Attribute expressions parsed',a.expressionAudit.attributeParsed+' / '+a.expressionAudit.attributeExpressions)}${dataRow('Functions requiring external context',a.expressionAudit.contextFunctions.join(', ')||'None')}<details><summary>Expression diagnostics (offline only)</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHTML(JSON.stringify(a.expressionAudit,null,2))}</pre></details>`:''}${a.selectedProfile?`<h3>Selected definition profile</h3>${Object.entries(a.selectedProfile.counts).map(([k,v])=>dataRow(k,String(v))).join('')}${dataRow('Unspecified project flags',a.selectedProfile.unknownOptions.join(', ')||'None')}${dataRow('Symbolic page IDs',String(a.selectedProfile.symbolicPageIds))}${dataRow('Duplicate fields / out of bounds',a.selectedProfile.duplicateFields.length+' / '+a.selectedProfile.outOfBounds.length)}${dataRow('Unresolved codecs',String(a.selectedProfile.unresolvedCodecs.length))}<details><summary>Selected protocol, options and unresolved declarations</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHTML(JSON.stringify(a.selectedProfile,null,2))}</pre></details>`:''}<p class="tiny">Offline inspection only — not a live compatibility pass.</p>${a.issues.map(x=>`<p class="tiny">${escapeHTML(x)}</p>`).join('')}<details><summary>Protocol declarations</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHTML(JSON.stringify(a.metadata,null,2))}</pre></details>`;}
let settingsSection='connection';
const settingsSections={
 connection:['Connection','Adapter status and TunerStudio'],
 definition:['ECU definition','INI libraries and import'],
 network:['Network','Wi-Fi and USB setup'],
 diagnostics:['Diagnostics','Tools and compatibility']
};
function system(){
 const z=S.status,isWebsite=location.pathname.startsWith('/playground/');
 const links=Object.entries(settingsSections).map(([key,[name,sub]])=>`<button type="button" data-settings-panel="${key}" aria-pressed="${settingsSection===key}"><strong>${name}</strong></button>`).join('');
 let content='';
 if(settingsSection==='connection')content=statusMessage()+`<div id="system-health">${systemHealth()}</div><div class="grid g2"><div class="panel"><div class="panel-header"><h2>ESP32 native USB tuner</h2><span class="pill ${z?'green':'orange'}">${z?'READY':'NOT READY'}</span></div>${dataRow('Transport',z?.transport||'Unavailable')}${dataRow('USB host',z?.usb_device_ready?'ECU USB CONNECTED':'WAITING FOR ECU USB')}${dataRow('Protocol','Native rusEFI TunerStudio over USB')}${dataRow('USB gateway',z?.usb_gateway||'—')}${dataRow('ECU session',z?.usb_device_ready?'USB AVAILABLE':'WAITING FOR USB')}${dataRow('Last transport error',z?.last_error||'—')}${dataRow('Storage',z?.storage||'—')}${dataRow('Firmware version',S.firmwareVersion||'Not requested')}${dataRow('Configuration errors',S.ecuErrorMessage||'Not checked')}</div>
 <div class="panel"><div class="panel-header"><h2>ECU definition</h2><span class="pill ${hasDef()?'green':'orange'}">${hasDef()?'LOADED':'MISSING'}</span></div>${dataRow('Connected ECU signature',S.ecuSignature||'—')}${dataRow('INI status',S.iniResolveState)}${dataRow('ECU SD INI import',S.status?.ecu_sd_ini_state||'Waiting for USB storage')}${dataRow('SD access attempts',String(S.status?.ecu_sd_ini_attempts??0))}${dataRow('Verified SD imports',String(S.status?.ecu_sd_ini_imports??0))}${dataRow('.ini expected signature',S.definition?.signature||'—')}${dataRow('Signature match',safeSignature()?'YES':'NO',safeSignature()?'good-text':'bad-text')}${dataRow('Calibration definitions',S.definition?.cal.length??0)}${dataRow('Output channel definitions',S.definition?.channels.length??0)}${dataRow('Write commands',z?.write_compiled?'ENABLED':z?'DISABLED BY INSTALLED ESP32 FIRMWARE':'ESP32 STATUS UNKNOWN')}${dataRow('Write authorization',z?.write_mode||'UNKNOWN')}${dataRow('Write runtime arm',z?.write_armed?'ACTIVE DURING WRITE':'Automatic (only during Burn)')}${dataRow('BrickOS firmware',z?.brick_os_build||'Older/unknown ESP32 firmware')}${button('disarm','Disarm writes','danger')}</div></div>
 <div class="section-label">DIRECT TUNERSTUDIO · TCP PORT 2000</div>
 <div class="panel"><h2>Native TunerStudio</h2>
 <p class="tiny">Connect TunerStudio directly to 192.168.4.1:2000. No browser preparation or helper is needed. TunerStudio manages its own tune files; the adapter checks the active INI, stopped isolated fixture and calibration readback automatically. Read from controller after another client changes calibration.</p>
 ${dataRow('Native TCP',z?.ts_native_supported?'SUPPORTED':'UPDATE REQUIRED')}
 ${dataRow('TunerStudio connection',z?.ts_observer_connected?'CONNECTED':'WAITING')}
 ${dataRow('Calibration owner',z?.cal_writer||'none')}
 ${dataRow('Last calibration writer',z?.cal_last_writer||'none')}</div>
 `;
 if(settingsSection==='definition')content=`<div class="section-label">ECU DEFINITION MANAGER · INTERNAL SPIFFS</div>
 <div class="panel"><div class="panel-header"><h2>Saved rusEFI definition</h2><span class="pill ${z?.ini_cached?'green':'orange'}">${z?.ini_cached?((z.ini_size/1024).toFixed(0)+' KB CACHED'):'NOT CACHED'}</span></div>
 <p class="tiny">Automatically imported from the ECU SD card over USB MSC LUN1 when available, saved on ESP32 SPIFFS, then cached on this phone for faster repeat loads. SHA-256 detects updates; live ECU signature checking remains required. Manual upload is a fallback.</p>
 <div class="spaced"><label for="ini-upload">Select rusEFI INI from this phone or computer</label><input class="field ini-file-input" id="ini-upload" type="file" accept=".ini,.txt,text/plain,application/octet-stream" aria-label="Choose rusEFI INI or text file"><p class="tiny">Select Browse in iPhone Files (not Photos). Filenames do not need to be rusefi.ini; the contents and ECU signature are checked.</p></div>
 <details class="spaced"><summary>iPhone alternative: paste INI text instead</summary><p class="tiny">Open the INI in Files or a text editor, copy its complete contents, then paste below. This bypasses iOS file-type restrictions.</p><textarea class="field ini-paste" id="ini-paste" rows="5" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="Paste full generated rusEFI INI here"></textarea><div class="btnrow spaced">${button('ini-paste-import','Import pasted INI','primary')}</div></details>
 <div class="ini-import-status spaced" id="ini-import-progress" role="status" aria-live="polite">${escapeHTML(S.iniImportProgress)}</div><div class="btnrow spaced">${button('ini-read','Load saved INI','primary')}${button('ini-save','Save current INI to ESP32','ghost')}${button('ini-delete','Delete saved INI','danger')}</div>
 <div class="rule"></div><p class="tiny">AP-only build: no internet downloads. The phone loads the ESP32's locally stored ECU SD definition, not an internet copy. Browser storage is optional; if unavailable, the phone reloads from the ESP32.</p></div>
 `;
 if(settingsSection==='network')content=`<div class="section-label">BRICKOS WI-FI ACCESS POINT</div>
  <div class="panel"><div class="panel-header"><h2>3DS and phone Wi-Fi setup</h2><span class="pill ${z?.ap_settings_pending?'orange':'green'}">${z?.ap_settings_pending?'CONFIRM NEW NETWORK':'LOCAL AP'}</span></div>
  <p class="tiny">The ESP32 provides the IP address, gateway and DNS automatically to your Nintendo 3DS. In 3DS System Settings leave IP and DNS on Auto; Wi-Fi Internet Connection Test can still report no internet because this network is local-only.</p>
  ${dataRow('Network name',z?.ap_ssid||'brick')}${dataRow('Security',z?.ap_password_set?'WPA2-PSK':'Open network')}${dataRow('DHCP server',z?.ap_dhcp_running?'ACTIVE':'NOT READY','')}${dataRow('Gateway / DNS',z?.ap_address||'192.168.4.1')}${dataRow('Local name',z?.ap_dns_name||'brick.ecu')}
  <div class="rule"></div>
  ${z?.ap_settings_pending?`<p class="notice warn"><strong>Confirm this network within 120 seconds of restart.</strong> If no browser confirms it, BrickOS automatically restores the previous SSID/password and restarts.</p><div class="btnrow spaced">${button('wifi-confirm','Confirm this Wi-Fi network','primary')}</div>`:
  `<div class="wifi-editor-fields spaced"><label>Wi-Fi name (SSID)<input class="field" id="wifi-ssid" maxlength="32" autocomplete="off" value="${escapeHTML(z?.ap_ssid||'brick')}"></label>
   <label>New Wi-Fi password <input class="field" id="wifi-password" type="password" minlength="8" maxlength="63" autocomplete="new-password" placeholder="${z?.ap_password_set?'Leave empty to keep password':'8–63 characters to enable WPA2'}"></label></div>
   <label class="wifi-open-toggle"><input id="wifi-open" type="checkbox"> Remove password (open Wi-Fi)</label>
   <p class="hint">Password changes happen here in the browser, not on the 3DS. Saving restarts the ESP32 and disconnects Wi-Fi; reconnect to the new SSID/password, open http://192.168.4.1/ and confirm. Incorrect settings revert after 120 seconds.</p>
   <div class="btnrow spaced">${button('wifi-save','Save Wi-Fi settings','primary')}</div>`}
  </div>
  <div class="section-label">USB CONNECTION</div><div class="panel"><h2>Connect Big Brick over USB</h2><div class="steps spaced"><div>Connect the STM32 USB device interface to the ESP32-S3 USB host interface using the same USB wiring as your proven working3wayhub firmware. USB host VBUS must be powered appropriately.</div><div>BrickOS speaks the rusEFI TunerStudio protocol directly to STM32 over USB; no TCP bridge or desktop TunerStudio connection is required.</div><div>Join the configured BrickOS Wi-Fi network (SSID shown above) and open <code>http://192.168.4.1/</code>; IP and DNS on the 3DS should both be Automatic.</div><div>BrickOS now attempts read-only ECU SD access over the STM32 USB Mass Storage interface (LUN1), if exposed by the installed firmware. Place a plain generated <code>rusefi.ini</code> on the card; it imports only when its signature matches the connected ECU. The ESP32 SPIFFS stores the verified copy. Existing USB CDC tuning remains active.</div></div></div>`;
 if(settingsSection==='diagnostics')content=(isWebsite?'':`<div class="btnrow settings-actions">${button('ping','Run ECU query','primary')}${button('ecu-version','Firmware version','ghost')}${button('ecu-errors','Check ECU errors','ghost')}</div>`)+(isWebsite?'':iniCommandPanel())+offlineIniAuditPanel();
 if(isWebsite&&settingsSection==='connection')content=`<section class="panel"><div class="panel-header"><h2>Offline simulator</h2><span class="pill">NO HARDWARE ACCESS</span></div><p>Playground uses the engine simulator and a saved tune. The browser preview never connects to a physical ECU.</p>${dataRow('Project',S.definition?.signature||'No definition loaded')}</section>`;
 if(isWebsite&&settingsSection==='definition')content=`<section class="panel"><div class="panel-header"><h2>Active definition</h2></div>${dataRow('Firmware',S.definition?.signature||'No definition loaded')}${dataRow('Calibration fields',S.definition?.cal.length??0)}${dataRow('Telemetry channels',S.definition?.channels.length??0)}<p class="hint">Change the INI or MSQ in Playground’s Load your project panel.</p></section>`;
 if(isWebsite&&settingsSection==='network')content=`<section class="panel"><div class="panel-header"><h2>Network</h2></div><p>Wi-Fi and USB setup are only available when using BrickOS on an adapter. No network settings are changed by this preview.</p></section>`;
 return `<header class="compact-page-title"><h1>Settings</h1></header><div class="settings-shell"><div class="settings-menu" role="group" aria-label="Settings sections">${links}</div><section class="settings-content" aria-label="${settingsSections[settingsSection][0]}">${content}</section></div>`;
}
let lastRenderedEditor='';
function render(){const dashTools=$('#dash-tools');if(dashTools)dashboardToolsOpen=dashTools.open;const key=S.editor?.key||'',old=$('.table-scroll'),scroll=key&&key===lastRenderedEditor&&old?[old.scrollLeft,old.scrollTop]:null;const views={overview,gauges,tables,settings:allSettings,logs,system,tuning,tuner};page.innerHTML=(views[S.route]||overview)()+(S.commandOpen?commandPalette():'')+websiteFieldDetail();markHeader();if(S.route==='tuning')drawTsTree();if(S.viewer)drawLogChart();drawTuneChart();if(S.route==='overview')drawLiveScope();drawBurnStatus();lastRenderedEditor=key;updateTuneLive();if(scroll){const next=$('.table-scroll');if(next){next.scrollLeft=scroll[0];next.scrollTop=scroll[1]}}updatePreviewNodes();}

function drawTuneChart(){
 const e=S.editor;if(!e||!e.field||e.field.kind!=='array')return;
 const f=e.field,field=relative(f,e.start),count=f.width*f.height;
 const vals=Array.from({length:count},(_,i)=>e.preview?entryValue(e,i):getValue(e.current,field,i,S.definition.endianness));
 const finite=vals.filter(Number.isFinite);if(!finite.length)return;
 let lo=Math.min(...finite),hi=Math.max(...finite);if(lo===hi){lo--;hi++}
 const curve=$('#curve-chart');
 if(curve){
  const ctx=curve.getContext('2d'),w=curve.width,h=curve.height;
  ctx.clearRect(0,0,w,h);ctx.fillStyle='#0c1414';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#324d43';ctx.lineWidth=1;
  for(let i=0;i<=4;i++){const y=24+(h-58)*i/4;
   ctx.beginPath();ctx.moveTo(45,y);ctx.lineTo(w-20,y);ctx.stroke();
   ctx.fillStyle='#92aba2';ctx.font='13px monospace';ctx.fillText((hi-(hi-lo)*i/4).toFixed(1),3,y+4);
  }
  ctx.lineWidth=2.5;ctx.strokeStyle='#c9ee84';ctx.beginPath();
  vals.forEach((v,i)=>{const x=48+(w-72)*i/(vals.length-1||1),y=24+(hi-v)/(hi-lo)*(h-58);
   if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
  });ctx.stroke();ctx.fillStyle='#c9ee84';
  vals.forEach((v,i)=>{const x=48+(w-72)*i/(vals.length-1||1),y=24+(hi-v)/(hi-lo)*(h-58);
   ctx.beginPath();ctx.arc(x,y,S.selection.includes(i)?6:3,0,Math.PI*2);ctx.fill();
  });
  return;
 }
 const canvas=$('#map-surface');if(!canvas)return;
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 ctx.clearRect(0,0,w,h);ctx.fillStyle='#0c1414';ctx.fillRect(0,0,w,h);
 const width=f.width,height=f.height;
 if(width<2||height<2)return;
 const reverse=reversedMapRows(S.editorAxes?.y,height);
 function pt(r,c){const normalized=(vals[mapRow(r,height,reverse)*width+c]-lo)/(hi-lo);
  const x=w/2+(c/(width-1)-r/(height-1))*w*.34;
  const y=h*.48+(c/(width-1)+r/(height-1))*h*.22-normalized*h*.35;
  return {x,y,z:normalized};}
 for(let r=height-2;r>=0;r--)for(let c=0;c<width-1;c++){
  const points=[pt(r,c),pt(r,c+1),pt(r+1,c+1),pt(r+1,c)];
  const level=points.reduce((n,x)=>n+x.z,0)/4;
  ctx.fillStyle=`hsl(${90-level*70}, 48%, ${18+level*23}%)`;
  ctx.strokeStyle='#a5c8b52b';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
  for(const q of points.slice(1))ctx.lineTo(q.x,q.y);
  ctx.closePath();ctx.fill();ctx.stroke();
 }
 ctx.fillStyle='#b2c9bd';ctx.font='13px monospace';ctx.fillText(e.preview?'SAVED TUNE · ISOMETRIC VIEW':'LIVE ECU VALUES · ISOMETRIC VIEW',16,22);
}
async function api(path,body=null,method='POST'){
 const opts=body===null?{cache:'no-store'}:{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)};
 if(method==='DELETE')opts.method='DELETE';
 // Only INI transfer metadata is given a client deadline here. Other
 // requests, especially mutations, keep their existing semantics.
 const controller=path==='/api/ini/status'?new AbortController():null;
 const timer=controller?setTimeout(()=>controller.abort(),5000):null;
 if(controller)opts.signal=controller.signal;
 try{
  const res=await fetch(path,opts);let obj=null;try{obj=await res.json()}catch{}
  if(!res.ok||obj?.ok===false){const e=Error(obj?.error||`HTTP ${res.status}`);e.httpStatus=res.status;throw e;}
  return obj;
 }catch(e){if(controller&&e.name==='AbortError')throw Error('INI metadata network timeout');throw e;}
 finally{if(timer!==null)clearTimeout(timer)}
}
// Read requests are idempotent, so only reads get transient HTTP/USB retries.
// C and B are NOT retried blindly: an ambiguous reply may follow a successful flash operation.
async function ts(cmd,args='',timeout_ms=2500,bench=false){
 const idempotent=cmd==='R'||cmd==='O';
 for(let attempt=0;;attempt++){
  try{
   const data=await api('/api/ts',{cmd,args,timeout_ms,...(['B','C'].includes(cmd)?{signature:S.ecuSignature,...browserWriterContext,...(bench&&cmd==='C'?{bench_ram_write:true}:{})}:{})});
   if(data.status!==0 && !(cmd==='B'&&data.status===4))throw Error('ECU rejected command '+cmd+' (status '+data.status+')');
   return unhex(data.hex||'');
  }catch(e){
   const transient=/HTTP 503|USB.*(?:TIMEOUT|NOT_FOUND)|network.*(?:busy|timeout)|request.*timeout|Failed to fetch|Load failed|network request to/i.test(e.message||'');
   if(!idempotent || attempt>=2 || !transient)throw e;
   await new Promise(resolve=>setTimeout(resolve,120*(attempt+1)));
  }
 }
}
const ascii=b=>new TextDecoder().decode(b).replace(/\0+$/,'').trim();
async function requestPing(){
 // Each connection query must re-read the live ECU signature. A previous cached
 // definition is never presumed compatible with a newly attached ECU.
 if((staged().length||S.ramUncertain)&&!confirm('Reconnect discards local calibration history, not ECU RAM. Read back and reconcile any unburned changes. Continue?'))return;
 S.connected=false;S.ecuSignature='';S.latest=null;clearCalibrationSession();S.iniResolveState='Checking ECU signature';render();
 try{
  const b=await ts('S','',4000);const signature=ascii(b);
  if(!signature.startsWith('rusEFI '))throw Error('Unexpected ECU signature');
  S.ecuSignature=signature;S.connected=true;
  await resolveLiveIni();
  toast('ECU connected: '+signature);
 }catch(e){S.connected=false;S.ecuSignature='';S.signatureMismatch=!!S.definition;S.iniResolveState='ECU handshake failed';toast('ECU handshake failed: '+e.message,true)}
 render();
}
let iniResolveTask=null;
async function resolveLiveIni(){
  if(!connected()||S.status?.ini_cache_busy)return;
  if(iniResolveTask)return iniResolveTask;
  const signature=S.ecuSignature;
  iniResolveTask=(async()=>{
  S.iniExpectedUrl=iniUrlForSignature(signature)||'';
  // ECU SD -> ESP SPIFFS -> optional phone local cache. The file hash tracks
  // change; a live ECU signature still gates access to calibration fields.
  const loaded=await loadCachedIni(false,signature);
  if(S.working||!connected()||S.ecuSignature!==signature)return;
  if(loaded && S.definition?.signature===signature){
    S.signatureMismatch=false;
    S.iniResolveState='Matching ECU INI loaded from saved definition';
    return;
  }
  S.definition=null;S.rawIni='';S.iniRevision='';S.tsStructure=null;
  drawTsTree();S.latest=null;clearCalibrationSession();
  S.signatureMismatch=true;
  // Preserve the actual download/parser error for diagnostics.
  S.iniResolveState='INI load failed: '+S.iniResolveState;
  })();
  try{await iniResolveTask}finally{iniResolveTask=null}
}
// Read-only status discovery; never retries a control operation.
async function fetchBridgeStatus(){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),2500);
 try{
  const res=await fetch('/api/status',{cache:'no-store',signal:controller.signal});
  const obj=await res.json();
  if(!res.ok||obj?.ok===false||!obj||typeof obj!=='object'||Array.isArray(obj))throw Error(obj?.error||`HTTP ${res.status}: invalid status`);
  return obj;
 }finally{clearTimeout(timer)}
}
let statusInFlight=null;
let lastVerifiedUsbSession=null;
async function getStatus(){
 if(statusInFlight)return statusInFlight;
 if(S.working)return;
 const work=readBridgeStatus();statusInFlight=work;
 try{await work}finally{if(statusInFlight===work)statusInFlight=null}
}
async function readBridgeStatus(){if(S.working)return;try{
 const healthStart=performance.now();
 const priorRevision=revisionKey();S.status=await fetchBridgeStatus();S.lastHealthStatus=S.status;if(priorRevision!==revisionKey()){resetSettingPreviews();updatePreviewNodes();}S.statusTransportError='';S.healthStatusAt=Date.now();S.healthStatusRtt=performance.now()-healthStart;observeRecovery(recoveryObservation,observedConnection(S.status),performance.now());refreshSystemHealth();
 const nowReady=S.status.usb_device_ready===true;
 const confirmedSignature=nowReady&&S.status.ecu_session_connected?S.status.ecu_signature:'';
 const usbSession=`${S.status.boot_counter}:${S.status.usb_disconnects}`;
 const usbChanged=lastVerifiedUsbSession!==null&&lastVerifiedUsbSession!==usbSession;
 if(confirmedSignature&&!S.working){
  if(confirmedSignature!==S.ecuSignature||usbChanged){
   // Reset on confirmed identity/generation changes, not a transient status timeout.
   clearCalibrationSession();S.latest=null;S.ecuSignature=confirmedSignature;
   S.iniResolveState='Signature verified by ESP32 USB client';
  }
  S.connected=true;lastVerifiedUsbSession=usbSession;
  if(S.status.ini_cache_busy)S.iniResolveState='ESP INI cache busy — retrying';
  else if(S.status.ini_cached&&(!S.definition||S.definition.signature!==confirmedSignature||
      (S.status.ini_sha256&&S.iniRevision!==S.status.ini_sha256))){
   resolveLiveIni().then(()=>render()).catch(()=>{});
  }
 }else if(!confirmedSignature&&!S.working&&(S.connected||S.ecuSignature)){
  S.connected=false;S.ecuSignature='';S.latest=null;clearCalibrationSession();S.signatureMismatch=true;
  S.iniResolveState='ECU USB disconnected; waiting for verified signature';
 }
 markHeader();
 // The ESP USB discovery task owns automatic signature verification.
 // A second client-side S query here competes for the shared USB protocol lock.
 if(nowReady&&!confirmedSignature)S.iniResolveState='ECU USB ready; waiting for verified signature';
 if((S.route==='logs'||S.route==='system')&&!document.activeElement?.matches('input,select'))render();
 }catch(e){S.statusTransportError=e.message;S.status=null;S.connected=false;markHeader();observeRecovery(recoveryObservation,observedConnection(null),performance.now());refreshSystemHealth()}}
function liveCaptureLength(){
 if(S.liveMode==='full')return Math.max(4,Math.min(3072,S.definition?.outputSize||3072));
 // Transfer only what visible instruments, scope and stationary-RPM checks need.
 // The 768-byte mode is a *maximum*, not a mandatory transfer length.
 const names=[...activeGauges().map(g=>g.name),...scopeFields().map(f=>f.name),'RPMValue','rpm'];
 const fields=visibleChannels().filter(f=>names.includes(f.name)&&f.offset>=0&&f.offset+TYPES[f.type]<=768);
 let length=Math.max(4,...fields.map(f=>f.offset+TYPES[f.type]));
 if(Number.isFinite(S.definition?.outputSize)&&S.definition.outputSize>0)length=Math.min(length,S.definition.outputSize);
 return Math.min(768,Math.max(4,length));
}
async function startLive(){
 if(document.hidden||iniLoadTask||statusPollDue||!safeSignature()||!connected()||S.liveBusy||S.working||previewFlight||peerViewBusy||statusInFlight)return;
 const len=liveCaptureLength();
 const effectiveHz=100;
 S.liveBusy=true;
 const liveController=new AbortController();const liveDeadline=setTimeout(()=>liveController.abort(),2500);
 try{
  let incoming=null,sequence=0,duration=0;
  const since=performance.now();
  if(!S.liveFallback){
    const response=await fetch(`/api/live?length=${len}&hz=${effectiveHz}`,{cache:'no-store',signal:liveController.signal});
    if(response.status===404){S.liveFallback=true;throw Error('Live endpoint missing')}
    if(!response.ok)throw Error('Live sampler pending (HTTP '+response.status+')');
    const frame=decodeLiveFrame(await response.arrayBuffer());
    if(frame.length!==len)throw Error('Wrong output block size');
    sequence=frame.sequence;duration=frame.usbDurationMs;
    if(sequence===S.liveSeq)return; // cached frame, no duplicate display or trace.
    incoming=frame.bytes;S.liveSeq=sequence;
  } else {
    incoming=new Uint8Array(len);for(let offset=0;offset<len;offset+=1024){let count=Math.min(1024,len-offset);let block=await ts('O',outputArgs(offset,count),2400);if(block.length!==count)throw Error('Legacy ECU output length mismatch');incoming.set(block,offset)}
    duration=performance.now()-since;
  }
  S.latest=incoming;S.latestMs=Date.now();
  S.liveRttMs=performance.now()-since;
  S.liveDurationMs=duration;S.liveFailureCount=0;S.liveLastError=null;
  S.liveRxCount++;
  if(!S.liveWindowMs)S.liveWindowMs=S.latestMs;
  if(S.latestMs-S.liveWindowMs>=1000){S.liveDisplayHz=S.liveRxCount*1000/(S.latestMs-S.liveWindowMs);S.liveWindowMs=S.latestMs;S.liveRxCount=0}
  const fields=scopeFields();
  S.trace.push({ms:S.latestMs,values:fields.map(f=>getLatest(f))});
  if(S.trace.length>800)S.trace.shift();
  if(S.route==='tuning'&&!S.tuneBrowserOpen)updateTuneLive();
  if(S.route==='overview'||S.route==='gauges'){renderLiveValues();if(!S.lastScopeDraw||performance.now()-S.lastScopeDraw>32){drawLiveScope();S.lastScopeDraw=performance.now()}}
 }catch(e){
  S.liveFailureCount++;S.liveLastError=e.name==='AbortError'?'Live HTTP timeout':e.message;
  // An HTTP sample timeout is not an ECU disconnect; /api/status is authoritative.
  if(S.liveFailureCount===8 && !S.liveFallback)console.warn('Telemetry awaiting sample:',e.message);
  if(S.liveFallback && S.liveFailureCount>10)console.warn('Legacy USB polling:',e.message);
 }finally{clearTimeout(liveDeadline);S.liveBusy=false}
}

function renderLiveValues(){
 const fields=new Map(visibleChannels().map(f=>[f.name,f]));
 document.querySelectorAll('[data-gauge]').forEach(el=>{
  const field=fields.get(el.dataset.gauge);if(!field)return;const val=getLatest(field);el.textContent=format(val)+' '+field.units;
  const bar=el.parentElement.querySelector('.bar b');if(bar){let max=field.name.toLowerCase().includes('rpm')?8000:100;bar.style.width=Math.min(100,Math.max(0,Math.abs(val??0)/max*100))+'%';}
 });
 document.querySelectorAll('[data-instrument]').forEach(el=>{
  const f=fields.get(el.dataset.instrument);if(!f)return;
  const g=activeGauges()[Number(el.dataset.gaugeIndex)];if(!g)return;
  const info=gaugeInfo(g);if(!info)return;
  const val=getLatest(f),fraction=gaugeValuePercent(val,info.min,info.max);
  const reading=el.querySelector('.instrument-reading');if(reading){const number=reading.firstChild;if(number?.nodeType===3)number.textContent=format(val);else reading.textContent=format(val)+' '+f.units;}
  const progress=el.querySelector('.dial-progress');if(progress)progress.setAttribute('stroke-dasharray',(fraction*257.61).toFixed(2)+' 258');
  const pointer=el.querySelector('.dial-pointer');if(pointer)pointer.setAttribute('transform',`rotate(${(-90+180*fraction).toFixed(2)} 100 99)`);
  const bar=el.querySelector('.instrument-bar i');if(bar)bar.style.width=(fraction*100).toFixed(1)+'%';
 });
 const actual=Number(S.status?.live_actual_hz??S.liveDisplayHz);
 const info={'[data-live-actual]':actual.toFixed(1)+' Hz actual','[data-live-usb]':S.liveDurationMs.toFixed(1)+' ms','[data-live-age]':(Date.now()-S.latestMs)+' ms','[data-live-throughput]':(actual*liveCaptureLength()/1024).toFixed(1)+' KB/s'};
 for(const [selector,value] of Object.entries(info))document.querySelectorAll(selector).forEach(node=>node.textContent=value);
}
function drawLiveScope(){
 const cv=document.getElementById('live-scope');if(!cv)return;
 const ctx=cv.getContext('2d');if(!ctx)return;
 const w=cv.width,h=cv.height;ctx.clearRect(0,0,w,h);ctx.fillStyle='#0c1219';ctx.fillRect(0,0,w,h);
 ctx.strokeStyle='#243342';ctx.lineWidth=1;
 for(let x=0;x<=w;x+=w/10){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}
 for(let y=0;y<=h;y+=h/5){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
 const fields=scopeFields(),trace=S.trace;if(trace.length<2)return;
 const newest=trace.at(-1).ms,oldest=Math.max(trace[0].ms,newest-10000),duration=Math.max(1000,newest-oldest);
 fields.forEach((f,j)=>{
  const vals=trace.map(q=>q.values[j]).filter(Number.isFinite);
  if(!vals.length)return;
  let lo=Math.min(...vals),hi=Math.max(...vals);
  if(hi-lo<1){lo-=1;hi+=1}
  const pad=(hi-lo)*.12;lo-=pad;hi+=pad;
  ctx.strokeStyle=['#4fe0c4','#ffbc5a','#7a9df8'][j];ctx.lineWidth=2.2;
  ctx.beginPath();let first=true;
  for(const q of trace){if(q.ms<oldest||!Number.isFinite(q.values[j]))continue;
   const x=(q.ms-oldest)/duration*w,y=h-16-(q.values[j]-lo)/(hi-lo)*(h-32);
   if(first){ctx.moveTo(x,y);first=false}else ctx.lineTo(x,y)
  }ctx.stroke();
 });
 ctx.font='12px ui-monospace,monospace';ctx.fillStyle='#7f95a8';ctx.fillText('Up to 10 s · real USB samples',14,18);
}
async function readBytes(page,start,length){const out=new Uint8Array(length);for(let pos=0;pos<length;pos+=1024){const n=Math.min(1024,length-pos);
 const data=await ts('R',readArgs(S.definition,page,start+pos,n),4500);
 if(data.length!==n)throw Error(`ECU returned ${data.length} bytes, expected ${n}`);
 out.set(data,pos);
}return out}
async function loadEntry(f){
 const key=entryKey(f);const cached=S.edits.get(key);if(cached&&pendingEntry(cached))return cached;
 if(!Number.isInteger(f.byteLength)||f.byteLength<1||f.byteLength>8192)throw Error('Calibration field too large for editor');
 const size=S.definition.pageSizes[f.page-1];
 if(!Number.isInteger(size)||f.offset<0||f.offset+f.byteLength>size)throw Error('Field outside declared INI page size');
 const bytes=await readBytes(f.page,f.offset,f.byteLength);
 const entry={key,field:f,start:f.offset,original:bytes.slice(),current:bytes.slice()};
 if(revisionKey()!==null)peerSeen.set(entry,revisionKey());
 const tracked=S.ramPages.get(f.page);if(tracked)for(let i=0;i<bytes.length;i++){const v=tracked.get(f.offset+i);if(v){if(bytes[i]!==v.ram){S.ramUncertain=true;throw Error("RAM changed outside this session; reconcile before editing")}entry.original[i]=v.original;}}
 S.edits.set(key,entry);return entry;
}
function loadWebsiteMap(name,page,tableId){
 const f=S.definition?.cal.find(f=>f.name===name&&f.page===page);
 if(!f)return toast('Field not found in current definition',true);
 if(f.kind!=='array'||f.height<2){websiteFieldPreview=f;render();return;}
 const tb=S.tsStructure?.tables.find(t=>(t.id===tableId||t.mapId===tableId)&&t.z===name)||S.tsStructure?.tables.find(t=>t.z===name);
 const make=field=>{
  if(!field)return null;
  const data=websiteSavedMaps&&Object.hasOwn(websiteSavedMaps,field.name)?websiteSavedMaps[field.name]:null;
  const bytes=copyPreviewField(field,websitePreviewPages);
  if(websiteSavedMaps){
   if(!bytes||!data||!Array.isArray(data.values)||data.values.length!==field.width*field.height||!data.values.every(Number.isFinite))return null;
   return {field:{...field,units:typeof data.units==='string'?data.units:field.units,scale:1,translate:0},start:field.offset,key:entryKey(field),current:bytes,original:bytes,preview:true,previewValues:data.values};
  }
  // For captured bytes, use the TunerStudio (raw + offset) × scale convention.
  if(!bytes||!Number.isFinite(field.scale)||!Number.isFinite(field.translate))return null;
  return {field:{...field,translate:field.translate*field.scale},start:field.offset,key:entryKey(field),current:bytes,original:bytes,preview:true};
 };
 const map=make(f),axes={};
 for(const [axis,size] of [['x',f.width],['y',f.height]]){
  axes[axis]=make(S.definition.cal.find(c=>c.name===tb?.[axis]&&c.kind==='array'&&c.width*c.height===size));
 }
 if(!map||!axes.x||!axes.y)return toast('No complete matching tune data for this map. Load a matching MSQ in Playground.',true);
 S.editor=map;S.editorAxes=axes;S.editorTable=tb;S.axisSelection=null;S.rangeMode=false;
 S.selectStart=mapRow(0,f.height,reversedMapRows(axes.y,f.height))*f.width;
 S.selection=[S.selectStart];render();
}
async function loadField(name,page,tableId=''){
 if(S.iniRevision==='website-demo')return loadWebsiteMap(name,page,tableId);
 if(S.working)return toast('Finish current operation first',true);
 if(!safeSignature())return toast('Connect a firmware-matched ECU first',true);
 const f=S.definition.cal.find(f=>f.name===name&&f.page===page);if(!f)return toast('Calibration field not found',true);
 if(!confirmLeaveEditor(entryKey(f)))return;
 S.working=true;
 try{
  if(previewFlight)await previewFlight;resetSettingPreviews();S.rangeMode=false;
  const entry=await loadEntry(f);S.editor=entry;S.editorAxes=null;S.editorTable=null;S.axisSelection=null;S.selection=[0];S.selectStart=0;
  const tables=S.tsStructure?.tables||[];
  const tb=tables.find(t=>(t.id===tableId||t.mapId===tableId)&&t.z===f.name)||tables.find(t=>t.z===f.name);
  if(tb&&f.kind==='array'&&f.height>1){
   const axes={};
   for(const [axis,size] of [['x',f.width],['y',f.height]]){
    const af=S.definition.cal.find(c=>c.name===tb[axis]&&c.kind==='array'&&c.width*c.height===size);
    if(af)axes[axis]=await loadEntry(af);
   }
   S.editorAxes=axes;S.editorTable=tb;
  }
  render();toast(`Opened ${f.name}${S.editorAxes? ' with ECU axis arrays':''}`);
 }catch(e){toast('Unable to read field: '+e.message,true)}finally{S.working=false}
}
// A scalar input stages edits immediately without rerendering the focused field.
function syncBurnDock(){
 const dock=$('.burn-dock');if(!dock)return;
 const changes=staged(),bytes=modifiedBytes();
 const title=dock.querySelector('.burn-dock-copy strong'),label=dock.querySelector('.burn-dock-copy span'),burn=dock.querySelector('[data-action="burn"]');
 if(title)title.textContent=changes.length?`${changes.length} unsaved fields · ${bytes} bytes`:'No local unsaved edits';
 if(label)label.textContent=S.ramUncertain?'RAM outcome unknown — reconcile before continuing':ramPending()?'RAM applied · flash not saved':changes.length?(S.autoRam?'RAM update pending':'RAM paused · see Tools'):'No local pending edits · ECU RAM view';
 const ram=$('.editor-extras [data-action="ram-apply"]');if(ram)ram.disabled=!canApplyRam();
 if(burn){burn.disabled=changes.length===0||S.ramUncertain||S.working;burn.textContent=changes.length?'Burn changes':'Saved';}
 const tuneButton=$('#nav [data-route="tuning"]');if(tuneButton){tuneButton.classList.toggle('has-staged',changes.length>0);tuneButton.dataset.pending=String(changes.length)}
}
function stage(index,fn,target=S.editor,redraw=true){
 const e=target;if(e?.preview)return;
 if(S.working||!e)return toast('Editor is busy',true);
 const f=effectiveField(e.field);if(!f.editable)return toast('Field uses unsupported conditional scaling; edit is unavailable',true);
 if(!index?.length)return;
 const before=e.current.slice(),after=before.slice(),rf=relative(f,e.start);
 try{for(const i of index){if(!Number.isInteger(i)||i<0||i>=f.width*f.height)throw Error('Invalid cell index');
   const old=getValue(after,rf,i,S.definition.endianness);
   putValue(after,rf,i,fn(old,i),S.definition.endianness);
  }}catch(ex){return toast(ex.message,true)}
 if(hex(after)===hex(before))return;
 S.undo.push({key:e.key,bytes:before});if(S.undo.length>60)S.undo.shift();S.redo=[];e.current=after;if(redraw){render();queueAutoRam();}else syncBurnDock();
}
function shiftCell(i,shift){if(!S.editor)return;S.axisSelection=null;
 if(shift||S.rangeMode){const w=S.editor.field.width,a=S.selectStart,r0=Math.min(Math.floor(a/w),Math.floor(i/w)),r1=Math.max(Math.floor(a/w),Math.floor(i/w)),c0=Math.min(a%w,i%w),c1=Math.max(a%w,i%w);S.selection=[];for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++)S.selection.push(r*w+c)}
 else {S.selectStart=i;S.selection=[i]}render();}
function shiftAxis(axis,i){if(!S.editorAxes?.[axis])return;S.axisSelection={axis,index:i};render()}
function smoothCells(){const e=activeEdit();if(!e||e.field.kind!=='array'||S.axisSelection)return;
 const f=e.field,field=relative(effectiveField(f),e.start),old=e.current.slice();
 if(f.height===1){stage(S.selection,(v,i)=>i===0||i===f.width-1?v:(getValue(old,field,i-1,S.definition.endianness)+2*v+getValue(old,field,i+1,S.definition.endianness))/4,e);return;}
 stage(S.selection,(v,i)=>{const r=Math.floor(i/f.width),c=i%f.width;if(!r||!c||r===f.height-1||c===f.width-1)return v;
  const a=[i,i-1,i+1,i-f.width,i+f.width];return a.reduce((sum,j)=>sum+getValue(old,field,j,S.definition.endianness),0)/5;
 },e);
}
async function backupPage(){const f=S.editor?.field;if(!f)return;
 const size=S.definition.pageSizes[f.page-1];
 if(!size||!Number.isInteger(size)||size>65536||size<=0)return toast('Cannot determine complete page size from this .ini',true);
 S.working=true;toast(`Backing up full ECU page ${f.page} (${size} bytes)…`);
 try {if(!S.ramPages.has(f.page))await storeBackup(f.page);await downloadSavedBackup(f.page);render();
 }catch(e){toast('Page backup failed: '+e.message,true)}finally{S.working=false}}
// Client-only prewrite archive. No temporary adapter flash backup.
const BACKUP_DB='brickos-calibration-archives-v1';
function savedBackup(page){return S.savedBackups.get(S.ecuSignature+':'+page)||null;}
function openBackupDB(){
 return new Promise((resolve,reject)=>{
   if(!globalThis.indexedDB){reject(Error('Device-local backup storage unavailable'));return;}
   const req=indexedDB.open(BACKUP_DB,1);
   req.onupgradeneeded=()=>{req.result.createObjectStore('pages',{keyPath:'id'});};
   req.onerror=()=>reject(req.error||Error('Cannot open device backup archive'));
   req.onblocked=()=>reject(Error('Close other BrickOS tabs to open backup storage'));
   req.onsuccess=()=>resolve(req.result);
 });
}
async function backupDBRead(id){
 const db=await openBackupDB();
 try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('pages','readonly'),req=tx.objectStore('pages').get(id);
   let data;req.onsuccess=()=>{data=req.result;};
   tx.oncomplete=()=>resolve(data);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Backup read failed'));
 });}finally{db.close();}
}
async function backupDBWrite(record){
 const db=await openBackupDB();
 try{await new Promise((resolve,reject)=>{
   // Do not silently downgrade to a relaxed write when strict durability is unavailable.
   const tx=db.transaction('pages','readwrite',{durability:'strict'});
   tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('Backup storage write failed'));
   if(tx.durability!=='strict'){tx.abort();reject(Error('Browser cannot guarantee strict backup commit'));return;}
   tx.objectStore('pages').add(record); // unique archive, never overwrite an older original
 });}finally{db.close();}
}
function verifyBackupRecord(record,expected){
 if(!record||record.ok!==true||record.complete!==true||record.format!=='brickos-page-backup-v1'||
    record.stored!=='CLIENT_REQUIRED'||record.signature!==expected.signature||
    record.ini_sha256!==expected.ini_sha256||record.page!==expected.page||record.page_id!==expected.page_id||
    record.length!==expected.size||record.boot_counter!==expected.boot_counter||record.usb_epoch!==expected.usb_epoch||
    !Number.isInteger(record.crc32)||record.crc32<0||record.crc32>0xffffffff||
    typeof record.hex!=='string'||record.hex.length!==expected.size*2)
    throw Error('Incomplete or mismatched ECU backup capture');
 const bytes=unhex(record.hex);
 if(bytes.length!==expected.size||crc32(bytes)!==record.crc32)throw Error('Backup CRC/length verification failed');
 return bytes;
}
async function requireSavedBackup(page){
 const receipt=savedBackup(page);
 if(!receipt)throw Error('Original backup receipt missing');
 const status=await api('/api/status');
 if(status.ecu_session_connected!==true||status.ecu_signature!==receipt.expected.signature||
    status.ini_sha256!==receipt.expected.ini_sha256||status.ini_matches_ecu!==true||
    status.boot_counter!==receipt.expected.boot_counter||status.usb_disconnects!==receipt.expected.usb_epoch)
    throw Error('Original backup belongs to a different ECU session');
 const record=await backupDBRead(receipt.id);
 verifyBackupRecord(record,receipt.expected);
 if(record.crc32!==receipt.crc32||record.hex!==receipt.hex)throw Error('Original local backup changed or was removed');
 return record;
}
async function storeBackup(page){
 const size=S.definition?.pageSizes?.[page-1];
 if(!Number.isInteger(size)||size<1||size>65536)throw Error('Invalid ECU page size for backup');
 const status=await api('/api/status');
 if(status.client_backup_protocol!=='page-json-v1'||status.ecu_session_connected!==true||
    status.ecu_signature!==S.ecuSignature||status.ini_sha256!==S.iniRevision||status.ini_matches_ecu!==true||
    !Number.isInteger(status.boot_counter)||!Number.isInteger(status.usb_disconnects))
    throw Error('Matching ECU/INI and client backup protocol required');
 const expected={page,page_id:pageId(S.definition,page),size,signature:S.ecuSignature,
    ini_sha256:S.iniRevision,boot_counter:status.boot_counter,usb_epoch:status.usb_disconnects};
 const capture=await api('/api/backup',expected);
 verifyBackupRecord(capture,expected);
 const random=new Uint32Array(4);crypto.getRandomValues(random);
 const id=Date.now().toString(36)+'-'+Array.from(random,x=>x.toString(16).padStart(8,'0')).join('');
 const record={...capture,id,captured_at:new Date().toISOString()};
 await backupDBWrite(record);
 const disk=await backupDBRead(id);
 verifyBackupRecord(disk,expected);
 if(disk.hex!==record.hex||disk.crc32!==record.crc32)throw Error('Device backup readback differs');
 const after=await api('/api/status');
 if(after.ecu_session_connected!==true||after.ecu_signature!==expected.signature||
    after.ini_sha256!==expected.ini_sha256||after.ini_matches_ecu!==true||
    after.boot_counter!==expected.boot_counter||after.usb_disconnects!==expected.usb_epoch||
    after.cal_revision!==capture.cal_revision)
    throw Error('ECU or calibration session changed while storing backup; no write sent');
 const receipt={id,expected,crc32:disk.crc32,hex:disk.hex};
 S.savedBackups.set(S.ecuSignature+':'+page,receipt);S.backups.add(page);
 return receipt;
}
async function downloadSavedBackup(page){
 const record=await requireSavedBackup(page);
 saveFile('brick_ecu_page'+page+'_'+record.id+'.json',new Blob([JSON.stringify(record)],{type:'application/json'}));
 toast('Verified local ECU backup exported');
}
function saveFile(name,blob){const a=document.createElement('a');const u=URL.createObjectURL(blob);a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function authoritativeRpm(){
 const rpm=visibleChannels().find(f=>['RPMValue','rpm','engineRpm'].includes(f.name));
 if(!rpm||!S.latest||rpm.offset+TYPES[rpm.type]>S.latest.length)return null;
 return getLatest(rpm);
}
// Independent USB-side stopped-engine check, immediately before any actual page changes.
// The dashboard is frozen while applying, so its last sample alone is not sufficient.
async function freshStoppedRpm(){
 const rpm=visibleChannels().find(f=>['RPMValue','rpm','engineRpm'].includes(f.name));
 if(!rpm||!Number.isInteger(rpm.offset)||rpm.offset<0)throw Error('No reliable ECU RPM output channel');
 const width=TYPES[rpm.type],raw=await ts('O',outputArgs(rpm.offset,width),4500);
 if(raw.length!==width)throw Error('RPM output reply length mismatch');
 const value=getValue(raw,{...rpm,offset:0},0,S.definition.endianness);
 if(value!==0)throw Error(`Engine RPM is ${value}; writes require a stopped engine`);
}
// Read-only retry after B: do not blindly resend a flash command. No fixed delay
// if the ECU is already ready; allow a short settling period only if it is not.
async function verifyAfterBurn(page,chunk){
 let failure=null;
 for(let attempt=0;attempt<4;attempt++){
  try{
   const verify=await readBytes(page,chunk.offset,chunk.modified.length);
   if(hex(verify)===hex(chunk.modified))return;
   failure=Error(`Post-burn mismatch at page ${page}, offset ${chunk.offset}`);
  }catch(e){failure=e}
  if(attempt<3)await new Promise(resolve=>setTimeout(resolve,[160,350,700][attempt]));
 }
 throw failure||Error(`Unable to verify burned page ${page}`);
}
async function applyRam(auto=false){
 cancelAutoRam();
 if(S.working||S.ramUncertain)return toast('Finish or reconcile the previous operation first',true);
 if(!safeSignature()||!connected())return toast('Connect a firmware-matched ECU first',true);
 let plan;try{plan=ramPlan()}catch(e){return toast(e.message,true)}
 if(!plan.length)return toast('No unapplied RAM edits');
 S.working=true;syncBurnDock();let armed=false,sent=false,phase='checking RAM capability';
 try{
  const runtime=await waitForWriter();S.status=runtime;
  if(!runtime.write_compiled||!runtime.write_access_ready||runtime.client_backup_protocol!=='page-json-v1'||runtime.ecu_signature!==S.ecuSignature||!runtime.ecu_session_connected||runtime.ini_sha256!==S.iniRevision)throw Error('Verified matching ECU, INI and client backup protocol required');
  if(runtime.write_armed)throw Error('Another calibration authorization is active; edit retained');
  // Only the existing isolated mode can authorize C at nonzero RPM. No B here.
  const bench=runtime.bench_ram_supported===true&&runtime.bench_ram_isolated===true;
  if(auto&&!bench)throw Error("Automatic RAM requires the existing GPIO8-isolated bench authorization");
  if(!bench)await freshStoppedRpm();
  const pages=[...new Set(plan.map(c=>c.page))];
  for(const pg of pages){phase=`saving verified backup page ${pg}`;if(!S.ramPages.has(pg))await storeBackup(pg);else await requireSavedBackup(pg);}
  for(const c of plan){phase=`checking RAM page ${c.page} at ${c.offset}`;if(hex(await readBytes(c.page,c.offset,c.original.length))!==hex(c.original))throw Error('ECU RAM changed on another device; reload and reconcile');}
  phase='authorizing RAM';
  const latest=await api('/api/status');if(latest.write_armed||latest.ts_pc_writer_waiting||latest.cal_revision!==runtime.cal_revision||latest.boot_counter!==runtime.boot_counter||latest.usb_disconnects!==runtime.usb_disconnects||latest.ecu_signature!==S.ecuSignature||latest.ini_sha256!==S.iniRevision||!latest.ecu_session_connected)throw Error('Calibration changed during preparation; no write sent, revalidate edits');
  if(bench&&latest.bench_ram_isolated!==true)throw Error('GPIO8 isolation is no longer confirmed');
  if(!bench)await freshStoppedRpm();
  const receipt=await armBrowser(bench,latest);
  armed=true;if(receipt.write_authorization!==(bench?'ISOLATED_BENCH_RAM':'STOPPED_RPM'))throw Error('Unexpected authorization response');
  for(const c of plan){
   if(!bench)await freshStoppedRpm();
   phase=`writing RAM page ${c.page}, offset ${c.offset}`;sent=true;
   await ts('C',writeArgs(S.definition,c.page,c.offset,c.modified),6000,bench);
   phase=`verifying RAM page ${c.page}, offset ${c.offset}`;
   const actual=await readBytes(c.page,c.offset,c.modified.length);
   if(hex(actual)!==hex(c.modified))throw Error('Immediate RAM readback mismatch');
   recordRam(c,actual);
  }
  S.autoRam=true;S.lastWriteError='';S.lastWritePhase='';toast('ECU RAM readback verified · flash not saved');
 }catch(e){S.autoRam=false;if(sent)S.ramUncertain=true;S.lastWritePhase=phase;S.lastWriteError=e.message+(sent?'; outcome may be uncertain — reconcile before continuing':'; no RAM write sent');toast(S.lastWriteError,true);}
 finally{if(armed||browserWriterToken)try{await releaseBrowser()}catch{}S.working=false;await getStatus();render()}
}
async function applyChanges(all=false){
 cancelAutoRam();S.autoRam=false;
 if(S.ramUncertain)return toast("RAM outcome unknown; reconnect and reconcile before burning",true);
 if(S.working)return toast('A calibration operation is already active',true);
 const focus=S.editor?.field.page;
 const entries=staged().filter(e=>all||e.field.page===focus);
 if(!entries.length)return toast('No staged changes');
 if(!safeSignature()||!connected())return toast('ECU signature must match the loaded .ini',true);
 // Query the live ESP32 firmware at the moment of applying edits. An old build
 // cannot be unlocked merely by changing the browser page or unpacking a ZIP.
 let runtime;
 try{runtime=await waitForWriter(); S.status=runtime}
 catch(e){return toast('Cannot verify ESP32 firmware write capability: '+e.message,true)}
 if(runtime.write_armed)return toast('Another calibration authorization is active; finish that session first',true);
 if(!runtime.write_compiled||!runtime.write_access_ready){
   const build=runtime.brick_os_build||'unknown';
   return toast(`ESP32 is running ${build} with writes DISABLED. Flash matching BrickOS firmware to the ESP32; updating the browser or project files alone will not unlock the installed firmware.`,true);
 }

 const pages=[...new Set(entries.map(e=>e.field.page))].sort((a,b)=>a-b);

 // Do not block calibration on an unrelated dashboard poll or its cached timestamp.
 // A direct ECU RPM query is made below and again immediately before each page write.
 let plan,flashPlan;
 try{plan=calibrationWritePlan(entries.map(e=>({...e,original:expectedRam(e)})));flashPlan=calibrationWritePlan(entries)}catch(e){return toast(e.message,true)}
 const bytes=flashPlan.reduce((n,p)=>n+p.modified.length,0);
 // Single-tap Burn: the live ECU safety, backup, signature and readback checks run automatically.
 S.working=true;
 beginBurn(entries.length,bytes);
 S.lastWriteError='';S.lastWritePhase='';
 let activePage=null,writeMayHaveStarted=false,armed=false,phase='initial stopped-RPM check';
 try{
  burnStep(1,'Preparing ECU backup','Checking engine RPM before any calibration changes.');
  await freshStoppedRpm();
  // ALWAYS capture each page fresh and persist it locally before transmitting.
  // Opening an iOS download sheet mid-transaction can disrupt network fetches.
  for(const pg of pages){
   phase=`saving verified ECU backup ${pg} on this device`;burnStep(1,'Backing up ECU',`Page ${pg} · a complete verified copy is being saved on this device.`);
   if(!S.ramPages.has(pg))await storeBackup(pg);else await requireSavedBackup(pg);
  }
  // All originally staged bytes must still match live ECU, before the first change.
  burnStep(2,'Checking changes',`Comparing ${plan.length} changed regions against ECU memory.`);
  for(const chunk of plan){
    phase=`checking page ${chunk.page} at offset ${chunk.offset} before write`;
    const actual=await readBytes(chunk.page,chunk.offset,chunk.original.length);
    if(hex(actual)!==hex(chunk.original))throw Error(`ECU data conflict on page ${chunk.page} at offset ${chunk.offset}. No writes started; reload the editor.`);
  }
  // Automatically arm a short-lived session only AFTER backup and conflict checks.
  phase='authorizing write session';burnStep(3,'Writing calibration','Authorizing this stopped-engine session and preparing ECU writes.');
  const armStatus=await api('/api/status');if(armStatus.write_armed||armStatus.ts_pc_writer_waiting||armStatus.cal_revision!==runtime.cal_revision||armStatus.boot_counter!==runtime.boot_counter||armStatus.usb_disconnects!==runtime.usb_disconnects||armStatus.ecu_signature!==S.ecuSignature)throw Error('Calibration changed during preparation; no write sent');
  await armBrowser(false,armStatus);armed=true;
  for(const pg of pages){
    activePage=pg;
    phase=`checking stopped RPM before writing page ${pg}`;
    await freshStoppedRpm();
    const region=plan.filter(c=>c.page===pg),savedRegion=flashPlan.filter(c=>c.page===pg);
    for(const chunk of region){
      burnStep(3,'Writing calibration',`Page ${pg} · offset ${chunk.offset} · ${chunk.modified.length} bytes`);
      phase=`writing page ${pg}, offset ${chunk.offset}`;
      writeMayHaveStarted=true; // If connection drops now, command outcome is UNKNOWN.
      await ts('C',writeArgs(S.definition,pg,chunk.offset,chunk.modified),6000);
      phase=`verifying written page ${pg}, offset ${chunk.offset}`;
      const verify=await readBytes(pg,chunk.offset,chunk.modified.length);
      if(hex(verify)!==hex(chunk.modified))throw Error(`Immediate readback mismatch on page ${pg}, offset ${chunk.offset}`);
    }
    for(const chunk of savedRegion){phase=`checking RAM before burn at ${chunk.offset}`;if(hex(await readBytes(pg,chunk.offset,chunk.modified.length))!==hex(chunk.modified))throw Error("RAM conflict before burn; no flash command sent");}
    if(savedRegion.length){
      await freshStoppedRpm();
      if(S.definition.pageBurnable?.[pg-1]){phase=`burning page ${pg}`;burnStep(4,'Burning ECU flash',`Page ${pg} · waiting for the ECU to acknowledge the flash command.`);writeMayHaveStarted=true;await ts('B',burnArgs(S.definition,pg),9000);}
      burnStep(5,'Verifying saved data',`Page ${pg} · comparing ECU RAM after the burn acknowledgment.`);
      for(const chunk of savedRegion){phase=`verifying page ${pg} after burn at offset ${chunk.offset}`;await verifyAfterBurn(pg,chunk);}
    }
    // This page has been confirmed; accept the current byte buffers as the new base.
    for(const e of S.edits.values())if(e.field.page===pg){
     const overlaps=[...region,...savedRegion].some(c=>c.offset<e.start+e.current.length&&e.start<c.offset+c.modified.length);
     if(overlaps){const actual=await readBytes(pg,e.start,e.current.length);e.current=actual.slice();e.original=actual.slice();}
     else e.original=e.current.slice();
    }
    S.ramPages.delete(pg);S.undo=[];S.redo=[];
  }
  const volatile=pages.filter(pg=>!S.definition.pageBurnable?.[pg-1]);
  S.lastWriteError='';S.lastWritePhase='';
  const summary=`ECU acknowledged applicable burns; RAM readback verified (${bytes} bytes across ${pages.length} page(s)); persistent flash not independently verified${volatile.length?'; pages '+volatile.join(', ')+' are RAM only and NOT persistent':''}.`;
  S.autoRam=true;endBurn(true,summary);toast(summary);
 }catch(ex){
   const interrupted=/Load failed|Failed to fetch|network request|NetworkError|HTTP 503/i.test(ex.message||'');
   const disposition=writeMayHaveStarted?'A write might have reached the ECU. Re-read its current values before trying again.':'No calibration write command was sent.';
   if(writeMayHaveStarted)S.ramUncertain=true;
   S.lastWritePhase=phase;
   S.lastWriteError=(interrupted?'ESP32 browser connection interrupted: ':'')+ex.message+'. '+disposition;
   endBurn(false,'Stopped at '+phase+': '+S.lastWriteError);toast('Burn stopped at '+phase+': '+S.lastWriteError,true);
 }
 finally{if(armed||browserWriterToken)try{await releaseBrowser()}catch{}S.working=false;await getStatus();render()}
}
function discardPage(){const pg=S.editor?.field.page;if(!pg)return;
 if(S.ramUncertain)return toast('Reconcile unknown ECU RAM before discarding',true);
 if(!confirm(S.ramPages.has(pg)?'Stage original values for restoration? Tap Apply RAM to send them; this action alone does not undo ECU RAM.':`Discard locally staged edits on ECU page ${pg}? No ECU commands will be sent.`))return;
 for(const e of S.edits.values())if(e.field.page===pg)e.current=e.original.slice();
 S.undo=[];S.redo=[];if(!ramPlan().length)S.autoRam=true;render();toast(S.ramPages.has(pg)?'Original values staged for restoration; ECU RAM unchanged':'Staged page edits discarded (ECU unchanged)');
}
async function reloadLogs(){try{const r=await api('/api/logs');S.logs=r.files||[];if(S.route==='logs')render()}
 catch(e){toast(e.message,true)}}
async function fileAction(name,action){
 if(action==='download'){
  const a=document.createElement('a');a.href='/api/log/get?name='+encodeURIComponent(name);
  a.download=name;a.rel='noopener';document.body.appendChild(a);a.click();a.remove();return;
 }
 if(action==='view'){
  try{const file=S.logs.find(f=>f.name===name);if(file?.size>25000000)throw Error('Analyze logs larger than 25 MB by downloading them first; the built-in viewer has a memory limit');
   const res=await fetch('/api/log/get?name='+encodeURIComponent(name));if(!res.ok)throw Error('HTTP '+res.status);
   S.viewer=readBLog(await res.arrayBuffer());S.viewChannel=visibleChannels()[0]?.name||'';render();toast('Opened '+name)}
  catch(e){toast('Unable to open log: '+e.message,true)}
  return;
 }
 if(action==='delete'){
  if(!confirm('Delete log '+name+' from the ESP32?'))return;
  try{await api('/api/log/delete?name='+encodeURIComponent(name),undefined,'DELETE');toast('Log deleted');await reloadLogs()}
  catch(e){toast(e.message,true)}
 }
}
function drawLogChart(){const cv=$('#log-chart'),d=S.viewer;if(!cv||!d)return;
 const ctx=cv.getContext('2d'),field=visibleChannels().find(x=>x.name===S.viewChannel);
 ctx.clearRect(0,0,cv.width,cv.height);ctx.strokeStyle='#3c4d45';ctx.lineWidth=1;
 for(let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(0,i*cv.height/5);ctx.lineTo(cv.width,i*cv.height/5);ctx.stroke()}
 if(!field||field.offset<d.offset||field.offset+TYPES[field.type]>d.offset+d.size)return;
 const points=d.records.map(o=>getValue(o.bytes,relative(field,d.offset),0,S.definition.endianness));
 const valid=points.filter(Number.isFinite);if(!valid.length)return;
 let lo=Math.min(...valid),hi=Math.max(...valid);if(hi===lo){lo-=1;hi+=1}
 ctx.strokeStyle='#c7e77e';ctx.lineWidth=2;ctx.beginPath();points.forEach((v,i)=>{
 const x=i/(points.length-1||1)*cv.width,y=cv.height-15-(v-lo)/(hi-lo)*(cv.height-30);
 if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
});ctx.stroke();ctx.fillStyle='#aebcae';ctx.font='12px monospace';ctx.fillText(`${field.name}  min ${format(lo)}  max ${format(hi)} ${field.units}`,12,20);
}
function exportCsv(){const d=S.viewer;if(!d)return;
 const fields=visibleChannels().filter(f=>f.offset>=d.offset&&f.offset+TYPES[f.type]<=d.offset+d.size);
 const rows=[['uptime_ms',...fields.map(f=>f.name)].join(',')];
 for(const rec of d.records){rows.push([rec.ms,...fields.map(f=>{
 const val=getValue(rec.bytes,relative(f,d.offset),0,S.definition.endianness);return val??'';
 })].join(','))}
 saveFile('brickos_log.csv',new Blob([rows.join('\n')],{type:'text/csv'}));
}

async function runAction(type){try{
 if(S.working&&['undo','redo','discard-page','import-patch','backup','ram-auto','ram-apply','burn','apply','apply-all'].includes(type))return toast('Calibration operation active',true);
 switch(type){
 
case 'health-export':openDiagnosticExport();break;
case 'open-command':showCommand();break;
 case 'close-command':S.commandOpen=false;render();break;
 case 'tune-root':S.tuneAtRoot=true;S.tuneSearch='';render();window.scrollTo(0,0);break;
 case 'tune-browse':if(!S.tuneBrowserOpen&&!confirmLeaveEditor())break;S.tuneBrowserOpen=!S.tuneBrowserOpen;if(S.tuneBrowserOpen){S.tuneAtRoot=!S.tsSelected;S.tuneSearch='';S.editor=null;S.field=null;}render();window.scrollTo(0,0);break;
case 'open-gauge-customizer':navTo('gauges');break;
case 'add-gauge':{ensureGaugeSlots();const fields=visibleChannels();const f=fields.find(c=>!S.gaugeSlots.some(g=>g.name===c.name))||fields[0];if(!f){toast('Load an INI to add gauges',true);break}if(S.gaugeSlots.length>=16){toast('Maximum 16 gauges',true);break}const [min,max]=recommendedRange(f);S.gaugeSlots.push({name:f.name,kind:'dial',min,max,color:GAUGE_COLORS[S.gaugeSlots.length%6]});ensureLiveCoverage(f);savePrefs();S.gaugeEdit=S.gaugeSlots.length-1;render();break;}
case 'gauge-cancel':S.gaugeEdit=null;render();break;
 case 'gauge-move-prev':case 'gauge-move-next':{ensureGaugeSlots();const i=S.gaugeEdit,step=type==='gauge-move-prev'?-1:1,j=i+step;if(i!==null&&j>=0&&j<S.gaugeSlots.length){[S.gaugeSlots[i],S.gaugeSlots[j]]=[S.gaugeSlots[j],S.gaugeSlots[i]];S.gaugeEdit=j;savePrefs();render();}break;}
case 'gauge-save':{const index=S.gaugeEdit;if(index===null)break;const name=$('#gauge-field')?.value,kind=$('#gauge-kind')?.value,min=Number($('#gauge-min')?.value),max=Number($('#gauge-max')?.value),color=$('#gauge-color')?.value;
  if(!visibleChannels().some(f=>f.name===name))throw Error('Choose a valid ECU output channel');if(!['dial','bar','digital'].includes(kind))throw Error('Unknown gauge style');if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min)throw Error('Maximum must exceed minimum');
  if(!/^#[0-9a-fA-F]{6}$/.test(color))throw Error('Invalid gauge color');ensureGaugeSlots();S.gaugeSlots[index]={name,kind,min,max,color};ensureLiveCoverage(visibleChannels().find(f=>f.name===name));S.gaugeEdit=null;savePrefs();render();toast('Gauge layout saved on this device');break;}
case 'gauge-remove':{const index=S.gaugeEdit;if(index!==null){ensureGaugeSlots();S.gaugeSlots.splice(index,1);S.gaugeEdit=null;savePrefs();render();toast('Gauge removed')}break;}
case 'reset-gauges':S.gaugeSlots=defaultGauges();S.gaugeEdit=null;savePrefs();render();toast('Default gauge layout restored');break;
 case 'export-patch':{
    if(!S.editor)return;
    const e=S.editor,patch=makePatch(S.definition,e.field,e.original,e.current);
    saveFile(`brick_${e.field.name}_page${e.field.page}.btune`,new Blob([JSON.stringify(patch,null,2)],{type:'application/json'}));
    toast('Saved portable staged calibration patch');break;
 }
 case 'import-patch':$('#patch-upload').click();break;
 case 'ecu-version':S.firmwareVersion=ascii(await ts('V','',4000));render();toast('Firmware version received');break;
 case 'ecu-errors':S.ecuErrorMessage=ascii(await ts('e','',4000))||'None reported';render();toast('ECU configuration status received');break;
 case 'import-log':$('#log-upload').click();break;
 case 'load-ini':navTo('system');$('#ini-upload')?.focus();toast('Choose a file or use Paste INI below');break;
 case 'ini-paste-import':{const text=$('#ini-paste')?.value||'';if(!text.trim())throw Error('Paste the complete INI first');try{setIniImportProgress('Parsing pasted INI and checking signature…');await activateIni(text);await saveCurrentIni()}catch(e){setIniImportProgress('Import failed: '+e.message,true);throw e}break;}
 case 'ini-read':await loadCachedIni(true);break;
 case 'ini-save':try{await saveCurrentIni()}catch(e){setIniImportProgress('Save failed: '+e.message,true);throw e}break;
 case 'ini-delete':await deleteCachedIni();break;

 case 'ping':await requestPing();break;
 case 'close-editor':if(!confirmLeaveEditor())break;S.editor=null;resetSettingPreviews();render();break;
 case 'range-mode':S.rangeMode=!S.rangeMode;if(S.selection.length)S.selectStart=S.selection[0];render();break;
 case 'backup':await backupPage();break;
 case 'download-saved-backup':if(S.editor)downloadSavedBackup(S.editor.field.page).catch(e=>toast(e.message,true));break;
 case 'undo':{if(S.undo.length){const item=S.undo.pop(),target=S.edits.get(item.key);if(target){S.redo.push({key:item.key,bytes:target.current.slice()});target.current=item.bytes;render();queueAutoRam()}}break}
 case 'redo':{if(S.redo.length){const item=S.redo.pop(),target=S.edits.get(item.key);if(target){S.undo.push({key:item.key,bytes:target.current.slice()});target.current=item.bytes;render();queueAutoRam()}}break}
 case 'inc01':stageSelected(v=>v+0.1);break;case 'dec01':stageSelected(v=>v-0.1);break;
 case 'inc1':stageSelected(v=>v+1);break;case 'dec1':stageSelected(v=>v-1);break;
 case 'inc5':stageSelected(v=>v+5);break;case 'dec5':stageSelected(v=>v-5);break;
 case 'smooth':smoothCells();break;
 case 'edit-selected':{const v=prompt('New numerical value for selected cells:');if(v===null||!v.trim())return;const n=Number(v);if(!Number.isFinite(n))return toast('Invalid number',true);stageSelected(()=>n);break}
 case 'set-scalar':{const v=Number($('#scalar-value')?.value);if(!Number.isFinite(v))return toast('Invalid value',true);stage([0],()=>v);break}
 case 'ram-apply':await applyRam();break;
 case 'burn':case 'apply':case 'apply-all':await applyChanges(true);break;
 case 'burn-dismiss':if(S.burnState.active)break;S.burnState.visible=false;drawBurnStatus();break;
 case 'discard-page':cancelAutoRam();S.autoRam=false;discardPage();break;
 case 'wifi-save':{
   const ssid=$('#wifi-ssid')?.value||'';
   const password=$('#wifi-password')?.value||'';
   const open=!!$('#wifi-open')?.checked;
   const bytes=new TextEncoder().encode(ssid).length;
   if(bytes<1||bytes>32)throw Error('Wi-Fi name must be 1–32 UTF-8 bytes');
   if(open&&password)throw Error('Choose either new password or open network');
   if(password&&(password.length<8||password.length>63||!/^[ -~]+$/.test(password)))
     throw Error('Use 8–63 printable ASCII characters for WPA2');
   if(!confirm('Restart BrickOS Wi-Fi now? Reconnect and confirm within 120 seconds or the old network will return.'))break;
   const body={ssid,open};
   if(password)body.password=password;
   await api('/api/wifi',body);
   toast('Wi-Fi restarting. Reconnect to '+ssid+' and open http://192.168.4.1/ to confirm.');
   break;
 }
 case 'wifi-confirm':
   await api('/api/wifi/confirm',{});
   await getStatus();render();toast('New Wi-Fi settings saved permanently');break;
 case 'disarm':await releaseBrowser();toast('Browser writes disarmed');await getStatus();render();break;
 case 'reload-logs':await reloadLogs();break;

 case 'export-csv':exportCsv();break;
 }}catch(e){toast(e.message,true)}}



document.addEventListener('click',async evt=>{
 const abort=evt.target.closest('[data-ini-test-abort]');if(abort){
  const signature=S.ecuSignature,revision=S.iniRevision;
  const entry=currentCommandCatalog().byName.get('cmd_test_cancel');
  if(!connected()||!safeSignature()||!revision||!entry?.resolution.ok||entry.conditional){toast('Matching verified ECU and INI required; abort not sent.',true);return;}
  abort.disabled=true;
  try{
   const info=await api('/api/ts/inspect?name=cmd_test_cancel');
   if(!connected()||!safeSignature()||signature!==S.ecuSignature||revision!==S.iniRevision||info.execution_route!=='GUARDED_ABORT'||info.ecu_command_sent!==false)throw Error('ECU or command route changed; abort not sent');
   const reply=await api('/api/test/abort',{signature});
   if(reply.command_acknowledged!==true)throw Error('Abort acknowledgement unavailable; output state unknown');
   toast('ECU abort acknowledged; verify actual hardware state');
  }catch(e){toast(e.message,true);}finally{abort.disabled=false;}
  return;
 }
 const guarded=evt.target.closest('[data-ini-command-guarded]');if(guarded){await runGuardedIniCommand(guarded.dataset.iniCommandGuarded);return;}
 const query=evt.target.closest('[data-ini-command-read]');if(query){await readNamedIniQuery(query.dataset.iniCommandRead);return;}
 const storageCommand=evt.target.closest('[data-ini-storage]');if(storageCommand){await runIniStorage(storageCommand.dataset.iniStorage);return;}
 const iniCommand=evt.target.closest('[data-ini-command-inspect]');if(iniCommand){await inspectIniCommand(iniCommand.dataset.iniCommandInspect);return;}
 if(evt.target.id==='command-backdrop'){S.commandOpen=false;render();return}
 const cmdRoute=evt.target.closest('[data-command-route]');if(cmdRoute){navTo(cmdRoute.dataset.commandRoute);return}
 const compactItem=evt.target.closest('[data-compact-item]');
 if(compactItem){const id=compactItem.dataset.compactItem;if(!chooseTsItem(id))return;
  const t=S.tsStructure?.tableMap.get(id);
  if(S.tsSelected===id&&S.iniRevision==='website-demo'&&t?.z){
   const field=S.definition.cal.find(f=>f.name===t.z&&f.height>1);
   if(field&&websitePreviewPages.has(field.page))await loadField(field.name,field.page,t.id);
  }
  page.querySelector('.ds-editor-header h1,.ini-screen-title h1')?.setAttribute('tabindex','-1');
  page.querySelector('.ds-editor-header h1,.ini-screen-title h1')?.focus({preventScroll:true});return;
 }
 const cmdItem=evt.target.closest('[data-command-item]');if(cmdItem){chooseTsItem(cmdItem.dataset.commandItem);return}
 const quick=evt.target.closest('[data-ts-category]');if(quick){if(!confirmLeaveEditor())return;S.editor=null;S.tuneCategory=quick.dataset.tsCategory;S.tuneAtRoot=false;S.tsSelected='';S.tuneBrowserOpen=true;S.route='tuning';render();return}
 const cat=evt.target.closest('[data-tune-category]');if(cat){if(!confirmLeaveEditor())return;S.editor=null;S.tuneCategory=cat.dataset.tuneCategory;S.tuneAtRoot=false;S.tuneSearch='';S.tuneBrowserOpen=true;if(S.route!=='tuning')S.route='tuning';render();window.scrollTo(0,0);return}
 const star=evt.target.closest('[data-tune-star]');if(star){const id=star.dataset.tuneStar;S.tuneFavorites=S.tuneFavorites.includes(id)?S.tuneFavorites.filter(x=>x!==id):[...S.tuneFavorites,id].slice(0,24);savePrefs();if(star.classList.contains('tune-pin')){star.textContent=S.tuneFavorites.includes(id)?'★':'☆';star.setAttribute('aria-pressed',String(S.tuneFavorites.includes(id)));star.setAttribute('aria-label',S.tuneFavorites.includes(id)?'Remove favorite':'Add favorite');}else drawTsTree();return}
 const editGauge=evt.target.closest('[data-gauge-edit]');if(editGauge){S.gaugeEdit=Number(editGauge.dataset.gaugeEdit);render();return}
 const addChannel=evt.target.closest('[data-add-channel]');if(addChannel){ensureGaugeSlots();const f=visibleChannels().find(c=>c.name===addChannel.dataset.addChannel);if(f&&S.gaugeSlots.length<16){const [min,max]=recommendedRange(f);S.gaugeSlots.push({name:f.name,kind:'dial',min,max,color:GAUGE_COLORS[S.gaugeSlots.length%6]});ensureLiveCoverage(f);savePrefs();render();toast('Added '+channelTitle(f.name))}else toast('Maximum 16 gauges per layout',true);return}
 const menuItem=evt.target.closest('[data-ts-item]');if(menuItem){chooseTsItem(menuItem.dataset.tsItem);return}
 const toggle=evt.target.closest('[data-ts-toggle]');if(toggle){const k=toggle.dataset.tsToggle;S.tsOpen[k]=S.tsOpen[k]===false?true:false;drawTsTree();return}
 const route=evt.target.closest('[data-route]');if(route){navTo(route.dataset.route);return}
 const section=evt.target.closest('[data-settings-panel]');
 if(section&&Object.hasOwn(settingsSections,section.dataset.settingsPanel)){settingsSection=section.dataset.settingsPanel;render();page.querySelector('[data-settings-panel][aria-pressed="true"]')?.focus({preventScroll:true});return;}
 const filter=evt.target.closest('[data-workspace-filter]');if(filter){if(filter.dataset.workspaceFilter==='tables')S.tableCategory=filter.dataset.category;else S.settingsCategory=filter.dataset.category;render();return}
 const axis=evt.target.closest('[data-axis-cell]');if(axis){shiftAxis(axis.dataset.axisCell,+axis.dataset.axisIndex);return}
 const cell=evt.target.closest('[data-cell]');if(cell){shiftCell(+cell.dataset.cell,evt.shiftKey);return}
 const field=evt.target.closest('[data-load-field]');if(field){await loadField(field.dataset.loadField,+field.dataset.fieldPage,field.dataset.tableId||'');return}
 const file=evt.target.closest('[data-file-action]');if(file){await fileAction(file.dataset.file,file.dataset.fileAction);return}
 const a=evt.target.closest('[data-action]');if(a){await runAction(a.dataset.action)}
});
document.addEventListener('click',e=>{for(const d of document.querySelectorAll('[data-compact-menu][open]'))if(!d.contains(e.target))d.open=false;});
document.addEventListener('toggle',e=>{if(e.target.matches?.('[data-compact-menu]')&&e.target.open){for(const d of document.querySelectorAll('[data-compact-menu][open]'))if(d!==e.target)d.open=false;}
 if(e.target.matches?.('[data-group-key]'))S.tuneGroupOpen.set(e.target.dataset.groupKey,e.target.open);},true);
document.addEventListener('dblclick',e=>{
 const node=e.target.closest('[data-cell],[data-axis-cell]');if(!node||!S.editor||S.editor.preview)return;
 if(node.dataset.axisCell)S.axisSelection={axis:node.dataset.axisCell,index:Number(node.dataset.axisIndex)};
 else{S.axisSelection=null;S.selection=[Number(node.dataset.cell)];S.selectStart=S.selection[0]}
 const entry=activeEdit(),i=selectedIndexes()[0];if(!entry)return;
 const v=prompt(`Value (${effectiveField(entry.field).units||'raw'}):`,String(entryValue(entry,i)));
 if(v!==null&&v.trim()!==''&&Number.isFinite(Number(v)))stageSelected(()=>Number(v));
});
document.addEventListener('input',e=>{
 if(e.target.id==='scalar-value'&&S.editor&&!S.working){
  cancelAutoRam();const raw=e.target.value,number=Number(raw);
  if(raw.trim()!==''&&Number.isFinite(number))stage([0],()=>number,S.editor,false);
 }
 if(e.target.id==='command-search'){S.commandSearch=e.target.value;const root=$('#command-results');if(root)root.innerHTML=commandResults();}
 if(e.target.id==='tune-search'){S.tuneSearch=e.target.value;drawTsTree();}
 if(e.target.id==='channel-search'||e.target.id==='setting-search'){libraryPage=channelPage=0;S.search=e.target.value;const id=e.target.id,cursor=e.target.selectionStart;render();let el=$('#'+id);if(el){el.focus();el.setSelectionRange(cursor,cursor)}}
 if(e.target.id==='table-search'){S.tableSearch=e.target.value;const cursor=e.target.selectionStart;render();let el=$('#table-search');el?.focus();el?.setSelectionRange(cursor,cursor)}
});
document.addEventListener('change',e=>{
 if(e.target.id==='ts-replay-fixture'){
  const p=offlineProject,file=e.target.files?.[0];if(!p||!file)return;
  const flags=p.flags,values=p.values,request=(p.replayRequest||0)+1;p.replayRequest=request;
  p.replayResult=null;p.replayMessage='Reading local capture…';updateProjectUI();
  (async()=>{try{
   if(file.size>16*1024*1024)throw Error('Capture exceeds 16 MiB');
   const capture=parseTsReplayFixture(await file.text());
   if(offlineProject!==p||p.replayRequest!==request||p.flags!==flags||p.values!==values)return;
   if(capture.signature!==p.properties.signature||!p.properties.signature)throw Error('Capture signature does not match selected INI');
   p.replayResult=replayTsSnapshot(p.raw,flags,capture.pages,capture.output,values);
   p.replayMessage='Capture evaluated locally: '+file.name;
  }catch(error){if(offlineProject!==p||p.replayRequest!==request||p.flags!==flags||p.values!==values)return;p.replayMessage=String(error.message||error);}
  updateProjectUI();})();return;
 }
 if(e.target.id==='offline-ini-audit'){
  const file=e.target.files?.[0];if(!file)return;const id=++offlineIniAuditRequest,node=$('#offline-ini-report');if(node)node.textContent='Inspecting definition locally…';
  const flags=$('#offline-ini-options')?.value||'';
  (async()=>{try{if(file.size>8*1024*1024)throw Error('Definition exceeds 8 MiB');const raw=await file.text();if(id!==offlineIniAuditRequest)return;offlineProject=openProject(raw,file.name,previewFlags(flags));}catch(error){if(id!==offlineIniAuditRequest)return;offlineProject=null;offlineIniAudit={error:String(error.message||error)};}updateProjectUI();})();return;
 }
 if(offlineProject&&e.target.matches('[data-preview-group],[data-preview-flag],[data-preview-pc]')){
  const p=offlineProject,el=e.target;
  try{
   if(el.dataset.previewGroup!==undefined)p.flags=selectTsProjectGroup(p.properties,p.flags,el.dataset.previewGroup,el.value);
   else if(el.dataset.previewFlag!==undefined)p.flags[el.dataset.previewFlag]=el.checked;
   else{const v=p.properties.variables.find(x=>x.name===el.dataset.previewPc);if(!v||el.value===''&&v.kind!=='string')throw Error('Choose a value');const value=['choice','number'].includes(v.kind)?Number(el.value):v.kind==='boolean'?el.value==='true':el.value;p.values[v.name]=validateTsPcVariable(v,value);}
   refreshProject(p,true);
  }catch(error){p.message=String(error.message||error);}
  updateProjectUI();return;
 }

 if(e.target.id==='scalar-value'&&S.editor&&!S.working&&e.target.value.trim()!==''){
  const number=Number(e.target.value);if(Number.isFinite(number)){stage([0],()=>number,S.editor,false);queueAutoRam();}
 }
 if(e.target.matches('.ts-group')){const group=e.target;const cat=group.closest('.ts-cat')?.querySelector('[data-ts-toggle]')?.dataset.tsToggle||'';S.tsOpen['g:'+cat+':'+group.querySelector('summary').textContent]=group.open}
 if(e.target.id==='live-rate'||e.target.id==='live-mode'||e.target.id==='ecu-rate'){if(e.target.id==='live-rate')S.liveHz=Number(e.target.value);else if(e.target.id==='ecu-rate')S.ecuHz=100;else S.liveMode=e.target.value;S.liveSeq=0;S.liveWindowMs=0;S.liveRxCount=0;S.trace=[];render()}
 if(e.target.id==='dashboard-layout'){S.dashboardLayout=e.target.value;savePrefs();render();}
 if(e.target.matches('[data-scope-index]')){const i=Number(e.target.dataset.scopeIndex);const names=scopeFields().map(f=>f.name);names[i]=e.target.value;S.scopeNames=names.filter(Boolean).slice(0,3);ensureLiveCoverage(visibleChannels().find(f=>f.name===e.target.value));S.trace=[];savePrefs();render();}
 if(e.target.id==='log-channel'){S.viewChannel=e.target.value;drawLogChart()}
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){const menu=document.querySelector('[data-compact-menu][open]');if(menu){menu.open=false;menu.querySelector('summary')?.focus();e.preventDefault();return;}}
 if(S.editor&&['INPUT','TEXTAREA','SELECT'].indexOf(document.activeElement?.tagName)<0&&!S.commandOpen){
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();runAction(e.shiftKey?'redo':'undo');return}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();runAction('redo');return}
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){
   const map=S.editor.field,reverse=reversedMapRows(S.editorAxes?.y,map.height);
   if(S.axisSelection){const axis=S.axisSelection.axis,lim=axis==='x'?map.width:map.height;
     const flip=axis==='y'&&reverse,visual=mapRow(S.axisSelection.index,lim,flip);
     const pos=Math.max(0,Math.min(lim-1,visual+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1)));shiftAxis(axis,mapRow(pos,lim,flip));
   }else{shiftCell(mapCellNeighbor(S.selection.at(-1)||0,map.width,map.height,e.key,reverse),e.shiftKey)}
   e.preventDefault();return;
  }
  if(e.key==='Enter'&&!S.editor.preview){e.preventDefault();runAction('edit-selected');return}
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showCommand();}else if(e.key==='Escape'&&S.commandOpen){S.commandOpen=false;render();}});
$('#connect').onclick=requestPing;
$('#patch-upload').addEventListener('change',async evt=>{
 cancelAutoRam();S.autoRam=false;const file=evt.target.files[0];if(!file)return;
 try{
  if(file.size>50000)throw Error('Patch too large');
  if(!S.editor)throw Error('Open the calibration field before importing a patch');
  const patch=JSON.parse(await file.text());
  const e=S.editor,data=validatePatch(S.definition,e.field,e.original,patch);
  S.undo.push({key:e.key,bytes:e.current.slice()});if(S.undo.length>60)S.undo.shift();S.redo=[];e.current=data;render();toast('Patch staged locally. No ECU writes performed.');
 }catch(e){toast('Patch import failed: '+e.message,true)}finally{evt.target.value=''}
});
$('#log-upload').addEventListener('change',async evt=>{
 const file=evt.target.files[0];if(!file)return;
 try{if(file.size>25000000)throw Error('The analyzer currently limits files to 25 MB');
  S.viewer=readBLog(await file.arrayBuffer());S.viewChannel=visibleChannels()[0]?.name||'';
  S.route='logs';render();toast('Imported local log for analysis');
 }catch(e){toast('Log import failed: '+e.message,true)}finally{evt.target.value=''}
});
async function activateIni(text,readyDefinition=null,revision=''){
  if(new TextEncoder().encode(text).length>2097152)throw Error('Definition is too large for the ESP32 cache');
  const def=readyDefinition||(connected()?matchingIni(text,S.ecuSignature,parseIni):parseIni(text));
  if(connected()&&def.signature!==S.ecuSignature)throw Error('INI signature differs from connected ECU');
  if(!def.channels.length||!def.cal.length)throw Error('Not a generated rusEFI definition');
  if(S.rawIni!==text||S.iniRevision!==revision)clearCalibrationSession();
  S.rawIni=text;S.definition=def;S.iniRevision=revision;rebuildTs();
  S.signatureMismatch=connected()&&!safeSignature();S.latest=null;
  render();toast('Loaded '+def.cal.length+' calibration fields and '+def.channels.length+' channels');
}
let iniLoadTask=null;
async function fetchIniBytes(meta,hash,size){
 const chunkProtocol=meta.transfer_protocol==='chunks-v1'||S.status?.ini_transfer_protocol==='chunks-v1';
 if(!hash||!size)throw Error('INI checksum or size unavailable; retrying');
 if(!chunkProtocol){
  // Legacy firmware only. Never downgrade an advertised chunk protocol.
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),20000);
  try{
   const response=await fetch('/api/ini/file',{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('INI file HTTP '+response.status);
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.byteLength!==size)throw Error(`Incomplete INI transfer: expected ${size}, received ${bytes.byteLength} bytes`);
   return bytes;
  }finally{clearTimeout(timer)}
 }
 const bytes=new Uint8Array(size);
 for(let offset=0;offset<size;){
  const length=Math.min(16384,size-offset);
  let chunk=null;
  for(let attempt=0;attempt<4;attempt++){
   const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),5000);
   try{
    const response=await fetch(`/api/ini/chunk?offset=${offset}&length=${length}&sha256=${hash}`,{cache:'no-store',signal:controller.signal});
    if(response.status===409)throw Error('INI cache changed during download');
    if(!response.ok)throw Error('INI chunk HTTP '+response.status+' at '+offset);
    const data=new Uint8Array(await response.arrayBuffer());
    if(data.length!==length)throw Error('Short INI chunk at '+offset);
    chunk=data;break;
   }catch(error){if(attempt===3||/cache changed/.test(error.message))throw error;}
   finally{clearTimeout(timer)}
   await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
  }
  bytes.set(chunk,offset);offset+=length;
  S.iniResolveState=`Downloading INI ${Math.floor(offset*100/size)}%`;
 }
 return bytes;
}
async function readIniMetadata(ensureSession=()=>{}){
 // An SD import/flash commit can outlast the normal four transfer retries.
 // Wait for a coherent hash-pinned snapshot, not an unverified full-file fallback.
 for(let attempt=0;attempt<40;attempt++){
  ensureSession();
  try{
   const meta=await api('/api/ini/status');
   if(!meta?.cached)throw Error('No saved INI on ESP32 yet');
   const hash=/^[a-f0-9]{64}$/i.test(meta.sha256||'')?meta.sha256.toLowerCase():'';
   const size=Number(meta.size)||0;
   if(size<100||size>2097152||!Number.isInteger(size))throw Error('Invalid INI cache size');
   if(!hash)throw Error('INI checksum unavailable; retrying');
   return {meta,hash,size};
  }catch(e){
   if(!/cache busy|checksum unavailable|HTTP 503|no saved INI|failed to fetch|load failed|network/i.test(e.message))throw e;
   if(attempt===39)throw Error('INI cache still unavailable: '+e.message);
   S.iniResolveState=`Waiting for ESP32 INI cache (${attempt+1}/40): ${e.message}`;
   await new Promise(resolve=>setTimeout(resolve,750));
  }
 }
}
async function verifyIniBytes(bytes,hash,size){
 if(bytes.byteLength!==size)throw Error(`Incomplete INI transfer: expected ${size}, received ${bytes.byteLength} bytes`);
 // WebCrypto is unavailable on many HTTP-only SoftAP browsers. In that
 // case, the server hash-pinned slices plus metadata recheck remain required.
 if(globalThis.crypto?.subtle){
  const digest=new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes));
  const actual=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw Error('INI checksum mismatch during download');
 }
}
async function loadCachedIni(showError=false,expectedSignature=''){
 if(!expectedSignature&&connected())expectedSignature=S.ecuSignature;
 if(iniLoadTask){const ok=await iniLoadTask;return !!ok&&(!expectedSignature||S.definition?.signature===expectedSignature);}
 const session=lastVerifiedUsbSession;
 const ensureSession=()=>{
  if(S.working||expectedSignature&&(!connected()||S.ecuSignature!==expectedSignature||lastVerifiedUsbSession!==session))throw Error('ECU session changed or busy during INI download');
 };
 iniLoadTask=(async()=>{
  for(let attempt=0;attempt<4;attempt++){
   ensureSession();
   try{
    const {meta,hash,size}=await readIniMetadata(ensureSession);
    if(S.iniRevision===hash&&S.definition&&(!expectedSignature||S.definition.signature===expectedSignature))return true;
    const prior=await Promise.race([readLocalIni(hash,expectedSignature,size),new Promise(resolve=>setTimeout(()=>resolve(null),750))]);
    ensureSession();
    const bytes=prior?null:await fetchIniBytes(meta,hash,size);
    if(bytes)await verifyIniBytes(bytes,hash,size);
    const raw=prior?prior.rawIni:new TextDecoder().decode(bytes);
    const def=prior?prior.definition:(expectedSignature?matchingIni(raw,expectedSignature,parseIni):parseIni(raw));
    const current=await readIniMetadata(ensureSession);
    if(current.size!==size||current.hash!==hash)throw Error('INI cache changed during download');
    ensureSession();
    await activateIni(raw,def,hash);
    if(!prior)writeLocalIni(hash,raw,def,size).catch(()=>{});
    S.iniResolveState=prior?'Reused locally parsed INI from ESP cache':'INI imported from ESP32 saved SD definition';
    return true;
   }catch(e){
    if(attempt===3||/signature differs|signature mismatch|not a generated|session changed|invalid INI cache size|cache still unavailable/i.test(e.message))throw e;
    S.iniResolveState=`INI transfer retry ${attempt+1}/3: ${e.message}`;
    await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
   }
  }
 })().catch(e=>{if(showError)toast('Load saved INI failed: '+e.message,true);S.iniResolveState=e.message;return false});
 try{return await iniLoadTask}finally{iniLoadTask=null}
}
function setIniImportProgress(message,failed=false){
 S.iniImportProgress=message;
 const indicator=$('#ini-import-progress');
 if(indicator){indicator.textContent=message;indicator.classList.toggle('error',failed)}
}
function uploadIniWithProgress(text){
 return new Promise((resolve,reject)=>{
  const request=new XMLHttpRequest();request.open('POST','/api/ini/upload',true);
  request.setRequestHeader('Content-Type','text/plain; charset=utf-8');
  request.timeout=60000;
  request.upload.onprogress=e=>{if(e.lengthComputable)setIniImportProgress(`Uploading INI to ESP32: ${Math.round(100*e.loaded/e.total)}% (${e.loaded}/${e.total} bytes)`);};
  request.onerror=()=>reject(Error('Network connection lost during upload'));
  request.ontimeout=()=>reject(Error('Upload timed out; check ESP32 Wi-Fi and storage'));
  request.onload=()=>{
   if(request.status>=200&&request.status<300){resolve();return}
   let detail='HTTP '+request.status;
   try{const data=JSON.parse(request.responseText);detail=data.error||data.message||detail}catch{if(request.responseText)detail=request.responseText.slice(0,150)}
   reject(Error('ESP32 rejected upload: '+detail));
  };
  request.send(text);
 });
}
async function saveCurrentIni(){
 if(!S.rawIni)throw Error('Import a generated INI first');
 setIniImportProgress('Uploading definition to ESP32 SPIFFS…');
 await uploadIniWithProgress(S.rawIni);
 setIniImportProgress('Upload complete. Verifying cached INI…');
 const resp=await fetch('/api/ini/file',{cache:'no-store'});
 if(!resp.ok)throw Error('ESP32 did not return a cached INI (HTTP '+resp.status+')');
 const saved=await resp.text();
 if(saved!==S.rawIni)throw Error('Cached INI differs from uploaded file');
 setIniImportProgress(`Complete — ${new TextEncoder().encode(saved).length} bytes saved and verified on ESP32`);
 const metadata=await api('/api/ini/status');
 const hash=/^[a-f0-9]{64}$/i.test(metadata.sha256||'')?metadata.sha256:'';
 S.iniRevision=hash;
 if(hash)writeLocalIni(hash,S.rawIni,S.definition,Number(metadata.size)||0).catch(()=>{});
 toast('Definition saved and verified on ESP32');await getStatus();
}
async function deleteCachedIni(){
 try{await api('/api/ini/file',{},'DELETE');await clearLocalIni();
    S.iniRevision='';S.rawIni='';S.definition=null;S.tsStructure=null;
    clearCalibrationSession();toast('Saved INI deleted');await getStatus();}
 catch(e){toast('Delete failed: '+e.message,true)}
}
// INI picker belongs to the dynamically rendered Connection screen.
// Delegate the event so the handler works after navigation/re-rendering on Safari/iOS.
document.addEventListener('change',async evt=>{
 if(evt.target.id!=='ini-upload')return;
 const f=evt.target.files?.[0];if(!f)return;
 if(S.iniBusy){setIniImportProgress('Another INI import is already running',true);return}
 S.iniBusy=true;
 try{
  setIniImportProgress(`Reading ${f.name} (${f.size} bytes)…`);
  if(f.size>2097152)throw Error(`File is ${f.size} bytes; ESP32 currently supports up to 2097152 bytes`);
  if(f.size<100)throw Error('File too short to be a complete generated INI');
  const text=await f.text();
  setIniImportProgress('Parsing definitions and checking the live ECU signature…');
  await activateIni(text);
  await saveCurrentIni();
 }catch(e){setIniImportProgress('Import failed: '+e.message,true);toast('Definition import failed: '+e.message,true)}
 finally{S.iniBusy=false;evt.target.value=''}
});
window.addEventListener('focus',refreshSystemHealth);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshSystemHealth()});
let statusPollTimer=null;
let statusPollDue=false;
function scheduleStatusPoll(delay=connected()?(S.editor?900:3500):500){
 clearTimeout(statusPollTimer);
 statusPollTimer=setTimeout(async()=>{
  if(document.hidden||S.working){statusPollDue=false;scheduleStatusPoll();return;}
  statusPollDue=true;
  if(S.liveBusy||previewFlight||peerViewBusy||statusInFlight){scheduleStatusPoll(40);return;}
  try{await getStatus()}catch{}
  finally{statusPollDue=false;scheduleStatusPoll()}
 },delay);
}
function wakeStatusPoll(){if(!S.working&&!statusInFlight)scheduleStatusPoll(0);}
async function initialize(){
 render();
 await getStatus();
 // Start discovery polling before optional INI/storage work can delay it.
 scheduleStatusPoll();
 if(!connected()&&!S.status?.ini_cache_busy)await loadCachedIni(false);
 await reloadLogs().catch(()=>{});
 window.addEventListener('online',wakeStatusPoll);
 window.addEventListener('focus',wakeStatusPoll);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)wakeStatusPoll()});
 let last=0;
 setInterval(()=>{if(!connected())return;const now=Date.now();if(now-last<1000/S.liveHz)return;last=now;startLive()},10);
 // Show the source as ready, but never silently generate simulated ECU data.
}
/* WEBSITE PREVIEW INITIALIZATION MOVED BELOW */

// Separate dialogue catalogue ships from ESP; no DS executable dialogue text.
// Guide removed from public UI; no catalogue download.


function websitePreviewStart(){
 S.connected=false;S.ecuSignature='';S.route='overview';render();
 document.addEventListener('click',e=>{const link=e.target.closest?.('a[href]');if(link){e.preventDefault();}},true);
 window.addEventListener('message',async e=>{
  if(e.source!==parent||!['https://brickecu.com','https://www.brickecu.com'].includes(e.origin))return;
  if(e.data?.type==='brickos-preview-stim'){
   if(!Array.isArray(e.data.values)||e.data.values.length!==9||!e.data.values.every(Number.isFinite)||!S.definition)return;
   const active=e.data.enabled===true,known=new Map(visibleChannels().map(f=>[f.name.toLowerCase(),f.name]));
   for(const k of Object.keys(websiteValues))delete websiteValues[k];Object.assign(websiteValues,websiteBaseValues);
   if(active){
    const bindings=Array.isArray(e.data.bindings)?e.data.bindings:[],aliases=Array.isArray(e.data.aliases)?e.data.aliases:[];
    for(let i=0;i<9;i++){
     const explicit=bindings.find(x=>x?.signal===i+1&&typeof x.name==='string'),names=explicit?[explicit.name]:Array.isArray(aliases[i])?aliases[i]:[];
     for(const name of names){if(typeof name!=='string')continue;const key=known.get(name.toLowerCase());if(key)websiteValues[key]=e.data.values[i];}
    }
    const now=Date.now();S.liveDisplayHz=S.latestMs?Math.min(60,1000/Math.max(1,now-S.latestMs)):10;S.latestMs=now;
    S.trace.push({ms:now,values:scopeFields().map(f=>getLatest(f))});S.trace=S.trace.filter(t=>now-t.ms<=10000).slice(-300);
   }else if(websiteSimActive){S.trace=[];}
   websiteSimActive=active;renderLiveValues();updateTuneLive();if(S.route==='overview')drawLiveScope();return;
  }
  if(e.data?.type!=='brickos-preview')return;
  const {raw,file,flags,values,fixture,savedMaps}=e.data;
  if(typeof raw!=='string'||raw.length>2097152)return;
  try{
   clearCalibrationSession();websiteFieldPreview=null;websitePreviewPages=new Map();websiteSavedMaps=savedMaps&&typeof savedMaps==='object'?savedMaps:null;S.connected=false;S.ecuSignature='';S.rawIni=raw;S.definition=parseIni(raw);S.iniRevision='website-demo';S.signatureMismatch=false;
   for(const key of Object.keys(websiteValues))delete websiteValues[key];for(const key of Object.keys(websiteBaseValues))delete websiteBaseValues[key];websiteSimActive=false;S.trace=[];
   for(const [key,value] of Object.entries(values||{}))if(typeof value==='number'&&Number.isFinite(value))websiteBaseValues[key]=websiteValues[key]=value;
   S.latest=null;S.gaugeSlots=[];S.scopeNames=[];S.route='overview';rebuildTs();
   offlineProject=openProject(raw,String(file||'Preview'),flags||{});
   if(fixture){try{const f=parseTsReplayFixture(fixture);if(f.signature!==offlineProject.properties.signature||f.signature!==S.definition.signature)throw Error('Capture signature mismatch');websitePreviewPages=f.pages;offlineProject.replayResult=replayTsSnapshot(raw,offlineProject.flags,f.pages,f.output,offlineProject.values);offlineProject.replayMessage='Local replay — '+file;}catch(err){offlineProject.replayMessage=String(err.message||err);}}
   render();
  }catch(err){toast('Preview: '+String(err.message||err),true);}
 });
 parent.postMessage({type:'brickos-preview-ready'},'*');
}

/* Preview preference bridge; no device access or change to iframe sandbox. */
{
 const allowedStyles=new Set(['brick','ts','haltech','link']);
 const selector=document.getElementById('workspace-style');
 const trustedParents=['https://brickecu.com','https://www.brickecu.com'];
 selector?.addEventListener('change',()=>{if(allowedStyles.has(selector.value))parent.postMessage({type:'brickos-preview-appearance-changed',style:selector.value},'*');});
 window.addEventListener('message',e=>{
  if(e.source!==parent||!trustedParents.includes(e.origin)||e.data?.type!=='brickos-preview-appearance'||!allowedStyles.has(e.data.style)||!selector)return;
  document.documentElement.dataset.workspaceStyle=e.data.style;selector.value=e.data.style;
 });
}

websitePreviewStart();


document.addEventListener('click',e=>{const q=e.target.closest?.('[data-catalog-page]');if(!q)return;const [kind,delta]=q.dataset.catalogPage.split(':');if(kind==='settings')libraryPage=Math.max(0,libraryPage+Number(delta));else channelPage=Math.max(0,channelPage+Number(delta));render();});
document.addEventListener('change',e=>{if(e.target.id==='catalog-settings-group'){libraryCategory=e.target.value;libraryPage=0;render();}else if(e.target.id==='catalog-channel-group'){channelCategory=e.target.value;channelPage=0;render();}});

document.addEventListener('click',e=>{if(e.target.closest?.('[data-website-field-close]')){websiteFieldPreview=null;render();}});
