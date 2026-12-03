
import {readMsq} from "./msq.mjs";
import {drivingSample,configureDrivingBuild,defaultBuild,buildPreset} from "./native/driving-profiles.mjs?v=11-build";
const $=id=>document.getElementById(id),MAX=2097152,frame=$('native'),status=$('lab-status'),ini=$('ini'),capture=$('capture'),flags=$('flags'),search=$('search'),shareStatus=$('share-status');
let file=null,raw='',fixture=null,msq=null,report=null,demo=false,worker=null,timer=null,generation=0,browserReady=false,browserStarted=false,activeFlags={},projectReading=false,msqReading=false,msqError='',projectRevision=0;
function node(tag,value){const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;}
function projectFlags(){const result=Object.create(null);for(const part of flags.value.split(',').map(s=>s.trim()).filter(Boolean)){const m=part.match(/^([A-Za-z_]\w*)\s*=\s*([01])$/);if(!m)throw Error('Flags must use NAME=1 or NAME=0');result[m[1]]=m[2]==='1';}return result;}
function sendFrame(){if(browserReady&&report&&raw&&!projectReading&&!msqReading&&!msqError&&lastBrowserRevision!==projectRevision){lastBrowserRevision=projectRevision;frame.contentWindow.postMessage({type:'brickos-preview',raw,file:file?.name||'Sample definition',flags:activeFlags,values:report.values,fixture:report.msqFixture||fixture},'*');sendSharedStim();}}
window.addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data?.type==='brickos-preview-ready'){browserReady=true;sendFrame();}});
fetch('/playground/source.json').then(r=>r.json()).then(x=>$('revision').textContent=x.release+' · '+x.sourceCommit.slice(0,8)).catch(()=>{$('revision').textContent='Source revision unavailable';});
function stats(){const c=report.counts,r=report.replay,arr=[['Direct channels decoded',r?r.direct+' / '+r.total:'Not replayed'],['Calculated channels resolved',r?r.formulaResolved+' / '+r.formulaTotal:'Not replayed'],['Calibration fields defined',c.constants],['Tables / curves',c.tables+' / '+c.curves],['Menus / dialogs',c.menus+' / '+c.dialogs],['Commands declared',c.commands],['Gauges declared',c.gauges],['Unresolved codecs',report.summary.unresolvedCodecs.length]];if(report.calibration)arr.push(['Calibration fields decoded',report.calibration.decoded+' / '+report.calibration.total]);$('stats').replaceChildren(...arr.map(([label,value])=>{const box=node('div');box.className='lab-stat';box.append(node('strong',value),node('small',label));return box;}));}
const formatted=v=>typeof v==='number'?Number.isFinite(v)?v.toLocaleString('en',{maximumFractionDigits:4}):'Unavailable':typeof v==='string'?v:JSON.stringify(v);
function rows(target,entries,max=2000){target.replaceChildren();for(const [k,v] of entries.slice(0,max)){const row=node('div');row.className='lab-row';row.append(node('span',k),node('strong',formatted(v)));target.append(row);}if(entries.length>max)target.append(node('p','Showing '+max+' of '+entries.length+'; download report for all entries.'));}
function renderValues(){if(!report)return;const q=search.value.toLowerCase();const entries=[...Object.entries(report.values),...(report.replay?.directErrors||[]).map(([k,v])=>[k,'Unresolved: '+v]),...(report.replay?.formulaErrors||[]).map(([k,v])=>[k,'Unresolved: '+v])];rows($('decoded'),entries.filter(([k,v])=>(k+' '+v).toLowerCase().includes(q)));}
function draw(){ $('report').hidden=false;$('identity').textContent=(file?.name||'Built-in sample')+' · '+(report.summary.protocol.signature||'No resolved signature');stats();$('verdict').textContent=(report.replay?report.replay.mode+' — '+report.replay.direct+' direct channels decoded and '+report.replay.formulaResolved+' calculated channels resolved. ':'No valid replay. ')+(report.error?report.error+' ':'')+'Offline decoding is not live hardware or native 3DS compatibility certification.';$('diagnostics').textContent=JSON.stringify({features:report.counts,profile:report.summary.profile,unknownOptions:report.summary.unknownOptions,preprocessingValid:report.summary.validPreprocessing,issues:report.summary.issues,duplicates:report.summary.duplicateFields,outOfBounds:report.summary.outOfBounds,expressionAudit:report.expr,protocol:report.summary.protocol,legacyBrowserFields:report.legacy},null,2);renderValues();$('msq-report').hidden=!report.msq;if(report.msq){$('msq-status').textContent=report.msq.imported+' / '+report.msq.total+' MSQ constants imported; '+Object.keys(report.msq.errors).length+' unresolved. Missing fields are not imported.';rows($('msq-values'),[...Object.entries(report.msq.values),...Object.entries(report.msq.errors).map(([k,v])=>[k,'Unresolved: '+v])]);}else if(msq)$('msq-status').textContent=report.error||'MSQ import unavailable.';sendFrame();}
function analyze(){if(!raw)return;projectRevision++;if(nativeRunning)nativeButton.textContent='Apply selected project / restart';report=null;$('report').hidden=true;status.textContent='Analyzing locally with the BrickOS source parser…';const token=++generation;if(worker)worker.terminate();clearTimeout(timer);try{activeFlags=projectFlags();}catch(e){status.textContent=e.message;return;}worker=new Worker('/playground/audit-worker.mjs',{type:'module'});const current=worker;const fail=msg=>{if(token!==generation)return;clearTimeout(timer);current.terminate();status.textContent=msg;};timer=setTimeout(()=>fail('Analysis timed out; try a smaller definition or a narrower project profile.'),20000);worker.onerror=()=>fail('Local parser could not start. Refresh and retry.');worker.onmessage=({data})=>{if(token!==generation)return;clearTimeout(timer);current.terminate();if(!data.ok){status.textContent='Analysis failed: '+data.error;return;}report=data;status.textContent='Local analysis complete.';draw();};worker.postMessage({raw,flags:activeFlags,fixture,demo,msq});}
function resetShare(){ $('share').hidden=!file;$('consent').checked=false;$('send').disabled=true;shareStatus.textContent=''; }
async function sample(){const id=++generation;projectReading=true;$('msq').disabled=true;report=null;if(worker)worker.terminate();clearTimeout(timer);msqReading=false;msqError='';file=null;raw='';fixture=null;msq=null;demo=true;ini.value=capture.value=flags.value=$('msq').value='';$('msq-status').textContent='Optional matching tune; processed locally.';resetShare();try{const response=await fetch('/playground/sample.ini');if(!response.ok)throw Error('Sample unavailable');const text=await response.text();if(id!==generation)return;raw=text;projectReading=false;$('msq').disabled=false;analyze();maybeAutoStart();}catch(e){if(id===generation){projectReading=false;$('msq').disabled=false;status.textContent=e.message;}}}
ini.addEventListener('change',async()=>{const next=ini.files?.[0];if(!next)return;if(next.size<20||next.size>MAX){ini.value='';status.textContent='Choose an INI between 20 bytes and 2 MiB.';return;}const id=++generation;projectReading=true;msqReading=false;msqError='';raw='';report=null;$('msq').disabled=true;$('msq').value='';if(worker)worker.terminate();clearTimeout(timer);try{const text=await next.text();if(id!==generation)return;file=next;raw=text;projectReading=false;$('msq').disabled=false;fixture=null;msq=null;capture.value=$('msq').value='';$('msq-status').textContent='Choose a matching MSQ for this definition.';demo=false;resetShare();analyze();}catch(e){if(id===generation){projectReading=false;$('msq').disabled=false;status.textContent=e.message;}}});
capture.addEventListener('change',async()=>{const f=capture.files?.[0];if(!f){fixture=null;analyze();return;}if(f.size>8*MAX){status.textContent='Capture exceeds 16 MiB.';return;}const id=generation;try{const text=await f.text();if(id!==generation)return;fixture=text;analyze();}catch(e){status.textContent=e.message;}});
$('msq').addEventListener('change',async()=>{const selected=$('msq').files?.[0];msq=null;msqError='';msqReading=!!selected;if(!selected){analyze();return;}try{const parsed=await readMsq(selected);if($('msq').files?.[0]!==selected)return;msq=parsed;msqReading=false;analyze();}catch(e){if($('msq').files?.[0]!==selected)return;msqReading=false;msqError=e.message;$('msq-status').textContent=msqError;report=null;}});
$('sample').addEventListener('click',sample);$('analyze').addEventListener('click',analyze);search.addEventListener('input',renderValues);

let selectedStation='3ds',dsiEpoch=0,dsiRom=null,dsiReady=false,lastBrowserRevision=-1;
const dsiFrame=$('dsi-frame'),dsiLabel=$('dsi-status'),dsiButton=$('dsi-launch');
function postDsiRom(){if(dsiReady&&dsiRom&&dsiFrame.getAttribute('src'))dsiFrame.contentWindow.postMessage({type:'brick-dsi-local-rom',file:dsiRom},location.origin);}
$('dsi-local-rom').addEventListener('change',()=>{dsiRom=$('dsi-local-rom').files?.[0]||null;if(dsiRom){dsiLabel.textContent='Using local NDS for this session';postDsiRom();}});
async function startDsi(){
 const epoch=++dsiEpoch;dsiButton.disabled=true;dsiLabel.textContent='Checking native DSi runtime and NDS…';
 try{
  const res=await fetch('/playground/dsi/runtime/manifest.json',{cache:'no-store'});if(!res.ok)throw Error('DSi runtime has not been published.');
  const m=await res.json();if(m.commit!=='4aee467df214df7f2f346bcba2219dd7bfafc4b2'||m.offlineOnly!==true)throw Error('Unverified DSi runtime.');
  if(epoch!==dsiEpoch)return;
  dsiReady=false;dsiFrame.hidden=false;dsiFrame.src='/playground/dsi/runtime/index.html?embedded=1&station='+Date.now();dsiLabel.textContent='Booting native DSi station…';dsiButton.textContent='Restart DSi';dsiButton.disabled=false;
 }catch(e){if(epoch===dsiEpoch){dsiLabel.textContent=e.message;dsiButton.disabled=false;}}
}
const sharedEngine={build:{...defaultBuild},stoich:14.7,mode:'manual',playing:false,elapsed:0,anchor:performance.now(),enabled:true,values:buildPreset(defaultBuild,'idle'),bindings:[]};
const aliases=[['rpm','engineSpeed','RPMValue','engineRpm'],['map','mapValue','manifoldPressure','mapFast','mapSlow','manifoldAbsolutePressure'],['tps','TPSValue','tps1','throttlePosition','throttlePos','pedalPosition'],['afr','AFRValue','afr1','afr2','airFuelRatio'],['lambda','lambda1','lambda2','lambdaValue'],['clt','coolant','coolantTemperature','cltValue'],['iat','intake','mat','intakeAirTemperature','iatValue'],['batteryVoltage','VBatt','battery','batt'],['fuelLoad','ignitionLoad','ignLoad','engineLoad','load','veLoad','fuelingLoad']];
function currentShared(){
 if(sharedEngine.playing&&sharedEngine.mode!=='manual'&&selectedStation!=='3ds'){
  configureDrivingBuild(sharedEngine.build);
  const v=drivingSample(sharedEngine.mode,Math.max(0,sharedEngine.elapsed+(performance.now()-sharedEngine.anchor)/1000));v[3]*=sharedEngine.stoich/14.7;v[4]=v[3]/sharedEngine.stoich;sharedEngine.values=v;
 }
 return sharedEngine;
}
function sharedPacket(){const s=currentShared();return {values:s.values.slice(),enabled:s.enabled,bindings:s.bindings,aliases,build:s.build,stoich:s.stoich,mode:s.mode,playing:s.playing,elapsed:s.elapsed+(s.playing&&selectedStation!=='3ds'?(performance.now()-s.anchor)/1000:0)};}
function sendSharedStim(){if(browserReady&&lastBrowserRevision===projectRevision)frame.contentWindow.postMessage({type:'brickos-preview-stim',...sharedPacket()},'*');}
function syncNativeStim(){if(nativeRunning&&nativeRevision===projectRevision&&dsFrame.getAttribute('src'))dsFrame.contentWindow.postMessage({type:'brick-native-stim-control',state:sharedPacket()},location.origin);}
function renderSharedStim(){
 $('shared-sim').hidden=selectedStation==='3ds';
 const s=currentShared(),root=$('shared-sim-values');root.replaceChildren();
 $('shared-sim-status').textContent=(selectedStation==='dsi'?'Shared engine signals — DSi guest transport not connected. ': 'Shared engine signals — live simulated ECU channels. ')+(s.enabled?(s.playing?s.mode+' drive':'Manual / paused'):'Disabled');
 $('shared-mode').value=s.mode;$('shared-play').textContent=s.playing?'Pause drive':'Play drive';$('shared-enable').checked=s.enabled;
 for(const [i,label] of ['RPM','MAP','TPS','AFR','Lambda','CLT','IAT','Battery','Load'].entries()){const n=Number(s.values[i]);if(Number.isFinite(n))root.append(node('span',label+' '+n.toFixed(i===4?3:i===0?0:1)));}
}
function snapshotDrive(){currentShared();if(sharedEngine.playing)sharedEngine.elapsed+=(performance.now()-sharedEngine.anchor)/1000;sharedEngine.anchor=performance.now();}
$('shared-mode').addEventListener('change',()=>{snapshotDrive();sharedEngine.mode=$('shared-mode').value;sharedEngine.elapsed=0;sharedEngine.anchor=performance.now();if(sharedEngine.mode==='manual')sharedEngine.playing=false;else {configureDrivingBuild(sharedEngine.build);const v=drivingSample(sharedEngine.mode,0);v[3]*=sharedEngine.stoich/14.7;sharedEngine.values=v;}renderSharedStim();sendSharedStim();});
$('shared-play').addEventListener('click',()=>{snapshotDrive();if(sharedEngine.mode==='manual')sharedEngine.mode='street';sharedEngine.playing=!sharedEngine.playing;sharedEngine.enabled=true;renderSharedStim();sendSharedStim();});
$('shared-enable').addEventListener('change',()=>{snapshotDrive();sharedEngine.enabled=$('shared-enable').checked;if(!sharedEngine.enabled)sharedEngine.playing=false;renderSharedStim();sendSharedStim();});
for(const button of document.querySelectorAll('[data-shared-preset]'))button.addEventListener('click',()=>{sharedEngine.playing=false;sharedEngine.mode='manual';sharedEngine.elapsed=0;sharedEngine.anchor=performance.now();sharedEngine.enabled=true;const v=buildPreset(sharedEngine.build,button.dataset.sharedPreset);v[3]*=sharedEngine.stoich/14.7;sharedEngine.values=v;renderSharedStim();sendSharedStim();});
setInterval(()=>{if(selectedStation!=='3ds'){renderSharedStim();sendSharedStim();}},100);
function selectView(station){
 const previous=selectedStation;if(previous!==station&&previous!=='3ds')snapshotDrive();if(previous!==station)sharedEngine.anchor=performance.now();
 selectedStation=station;
 $('ds').hidden=station!=='3ds';$('dsi').hidden=station!=='dsi';$('browser').hidden=station!=='browser';
 for(const [id,active] of [['ds-tab',station==='3ds'],['dsi-tab',station==='dsi'],['browser-tab',station==='browser']]){
  const button=$(id);button.setAttribute('aria-pressed',String(active));button.querySelector('.station-indicator').textContent=active?'SELECTED':'SELECT STATION';
 }
 // Keep each iframe and its native memory alive. Only explicit restart discards edits.
 if(station==='dsi'){if(!dsiFrame.getAttribute('src')&&!dsiButton.disabled)startDsi();}
 else if(station==='browser'){if(!browserStarted)startBrowser();else{if(lastBrowserRevision!==projectRevision)sendFrame();sendSharedStim();}renderSharedStim();}
 else if(!dsFrame.getAttribute('src')){try{loadNative(currentProject());}catch(e){loadNative();nativeLabel.textContent=e.message;}}
 else if(nativeRunning&&nativeRevision!==projectRevision)nativeButton.textContent='Apply selected project / restart';
 if(station==='3ds'&&previous!=='3ds')syncNativeStim();renderSharedStim();requestAnimationFrame(fitStationFrames);
}
window.addEventListener('message',e=>{
 if(e.origin!==location.origin)return;
 if(e.source===dsiFrame.contentWindow&&dsiFrame.getAttribute('src')){
  if(e.data?.type==='brick-dsi-status'){dsiLabel.textContent=String(e.data.message).slice(0,180);$('dsi-local-label').hidden=!/not been published|wrong size|checksum mismatch|failed to fetch/i.test(dsiLabel.textContent);}
  if(e.data?.type==='brick-dsi-ready'){dsiReady=true;postDsiRom();}
 }
 if(e.source===dsFrame.contentWindow&&e.data?.type==='brick-native-stim-state'&&nativeRevision===projectRevision&&selectedStation==='3ds'){
  const p=e.data;if(Array.isArray(p.values)&&p.values.length===9&&p.values.every(Number.isFinite)){sharedEngine.values=p.values;sharedEngine.enabled=p.enabled===true;sharedEngine.bindings=Array.isArray(p.bindings)?p.bindings:[];if(p.build&&typeof p.build==='object')sharedEngine.build=configureDrivingBuild(p.build);if(Number.isFinite(p.stoich)&&p.stoich>=5&&p.stoich<=20)sharedEngine.stoich=p.stoich;sharedEngine.mode=['street','highway','track'].includes(p.mode)?p.mode:'manual';sharedEngine.playing=p.playing===true;sharedEngine.elapsed=Number.isFinite(p.elapsed)?Math.max(0,p.elapsed):0;sharedEngine.anchor=performance.now();}
 }
});
$('sim-return').addEventListener('click',()=>selectView('3ds'));
dsiButton.addEventListener('click',startDsi);
function fitStationFrames(){
 const viewport=window.visualViewport?.height||window.innerHeight;
 for(const el of [dsFrame,dsiFrame,frame]){if(!el||el.closest('[hidden]'))continue;const y=el.getBoundingClientRect().top;const available=Math.floor(viewport-Math.max(0,Math.min(y,viewport-300))-10);el.style.setProperty('--station-fit',Math.max(290,available)+'px');}
}
window.addEventListener('resize',fitStationFrames);window.addEventListener('scroll',fitStationFrames,{passive:true});window.visualViewport?.addEventListener('resize',fitStationFrames);
function startBrowser(){
 if(!browserStarted){browserStarted=true;lastBrowserRevision=-1;frame.hidden=false;frame.src='/playground/browser/';$('browser-launch').textContent='Apply selected project';}
 else sendFrame();
}
$('browser-launch').addEventListener('click',()=>{if(projectReading||msqReading||msqError){status.textContent=msqError||'Project files are still loading.';return;}if(!report)analyze();startBrowser();});
$('ds-tab').addEventListener('click',()=>selectView('3ds'));$('dsi-tab').addEventListener('click',()=>selectView('dsi'));$('browser-tab').addEventListener('click',()=>selectView('browser'));
$('report-download').addEventListener('click',()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download='brickos-compatibility-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('consent').addEventListener('change',()=>$('send').disabled=!file||!$('consent').checked);
$('send').addEventListener('click',async()=>{if(!file||!$('consent').checked)return;const selected=file,contact=$('contact');if(!contact.checkValidity()){shareStatus.textContent='Enter a valid email or leave it blank.';return;}$('send').disabled=true;shareStatus.textContent='Sending the original INI with your permission…';try{const response=await fetch('/api/compatibility/share',{method:'POST',headers:{'content-type':'application/octet-stream','x-ini-name':encodeURIComponent(selected.name),'x-ini-consent':'yes','x-contact-email':contact.value.trim()},body:selected});const result=await response.json();if(!response.ok||!result.accepted)throw Error(result.error||'Submission unavailable');shareStatus.textContent='INI accepted for delivery to Brick ECU. Thank you.';$('consent').checked=false;}catch(e){shareStatus.textContent=e.message+' You can also email the original INI manually to brickecu@gmail.com.';}finally{$('send').disabled=!file||!$('consent').checked;}});
sample();

const dsFrame=$('ds-frame'),nativeButton=$('native-launch'),nativeLabel=$('native-status');
let nativeAvailable=false,nativeRunning=false,nativePending=null,nativeSent=null,nativeRevision=-1,nativeReadyTimer,autoStartSample=!new URLSearchParams(location.search).has('manual'),softwareMode=new URLSearchParams(location.search).has('sw');
function loadNative(project=null){
 nativeAvailable=false;nativeRunning=false;nativePending=project;nativeSent=null;nativeButton.disabled=true;nativeButton.textContent='Starting 3DS…';nativeLabel.textContent='Loading native 3DS station…';
 clearTimeout(nativeReadyTimer);const url=new URL('/playground/native/',location.origin);url.searchParams.set('embedded','1');url.searchParams.set('station',String(Date.now()));if(softwareMode)url.searchParams.set('sw','1');dsFrame.src=url.href;
 nativeReadyTimer=setTimeout(()=>{if(!nativeAvailable&&!$('ds').hidden){nativeLabel.textContent='3DS station did not initialize. Retry or reload the Playground.';nativeButton.disabled=false;}},30000);
}
function maybeAutoStart(){if(autoStartSample&&nativeAvailable&&!$('ds').hidden&&!nativeSent&&!nativePending&&demo&&raw&&!projectReading&&!msqReading){autoStartSample=false;sendNative(currentProject());}}
function currentProject(){
 if(projectReading||msqReading)throw Error('Project files are still loading.');
 if(msqError)throw Error('MSQ import failed: '+msqError);
 if(!raw)throw Error('No INI loaded. Select an INI or reset to sample.');
 return {raw,file:file?.name||'Sample definition',flags:projectFlags(),fixture,demo,msq,revision:projectRevision};
}
function sendNative(project){
 nativePending=null;nativeSent=project;nativeRevision=project.revision;nativeButton.disabled=true;nativeLabel.textContent='Starting the real 3DS application…';
 dsFrame.contentWindow.postMessage({type:'brick-native-start',project},location.origin);
}
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==dsFrame.contentWindow||!dsFrame.getAttribute('src'))return;
 const d=e.data;
 if(d?.type==='brick-native-ready'){
  clearTimeout(nativeReadyTimer);nativeAvailable=d.isolated===true;nativeButton.disabled=!nativeAvailable;
  nativeLabel.textContent=nativeAvailable?'Native 3DS ready · '+d.sourceCommit.slice(0,8):'Browser isolation unavailable. Reload this page after deployment.';nativeButton.textContent='Start 3DS with selected project';
  if(nativeAvailable&&nativePending)sendNative(nativePending);else maybeAutoStart();
 }else if(d?.type==='brick-native-status')nativeLabel.textContent=d.message;
 else if(d?.type==='brick-native-running'){nativeRunning=true;nativeButton.disabled=false;nativeButton.textContent='Restart 3DS with selected project';nativeLabel.textContent='3DS running locally.';}
 else if(d?.type==='brick-native-error'){clearTimeout(nativeReadyTimer);nativeButton.disabled=false;nativeButton.textContent='Retry 3DS demo';nativeLabel.textContent=d.message;}
 else if(d?.type==='brick-native-restart'){try{if(d.software)softwareMode=true;loadNative(currentProject());}catch(err){nativeLabel.textContent=err.message;}}
});
nativeButton.addEventListener('click',()=>{
 autoStartSample=false;try{const p=currentProject();if(nativeRunning||nativeSent||!nativeAvailable){loadNative(p);return;}if(nativeAvailable)sendNative(p);else loadNative(p);}catch(e){nativeLabel.textContent=e.message;}
});
// Start only the selected station after listeners are installed.
if(new URLSearchParams(location.search).get('station')==='dsi')selectView('dsi');else selectView('3ds');requestAnimationFrame(fitStationFrames);new ResizeObserver(fitStationFrames).observe(document.querySelector('.station-launch'));
