
import {readMsq} from "./msq.mjs";
import {drivingSample,configureDrivingBuild,defaultBuild,buildPreset,normalizeBuild} from "./native/driving-profiles.mjs?v=11-build";
const $=id=>document.getElementById(id),MAX=2097152,frame=$('native'),status=$('lab-status'),ini=$('ini'),capture=$('capture'),flags=$('flags'),search=$('search'),shareStatus=$('share-status');
let projectNotice='',sampleName='Built-in demo project',file=null,raw='',fixture=null,msq=null,report=null,demo=false,worker=null,timer=null,generation=0,browserReady=false,browserStarted=false,activeFlags={},projectReading=false,msqReading=false,msqError='',projectRevision=0;
function node(tag,value){const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;}
function projectFlags(){const result=Object.create(null);for(const part of flags.value.split(',').map(s=>s.trim()).filter(Boolean)){const m=part.match(/^([A-Za-z_]\w*)\s*=\s*([01])$/);if(!m)throw Error('Flags must use NAME=1 or NAME=0');result[m[1]]=m[2]==='1';}return result;}
function sendFrame(){if(browserReady&&report&&raw&&!projectReading&&!msqReading&&!msqError&&lastBrowserRevision!==projectRevision){lastBrowserRevision=projectRevision;frame.contentWindow.postMessage({type:'brickos-preview',raw,file:file?.name||sampleName,flags:activeFlags,values:report.values,fixture:report.msqFixture||fixture,savedMaps:report.msqFixture&&msq?Object.fromEntries(msq.constants.filter(c=>Array.isArray(report.msq.values[c.key])).map(c=>[c.key,{values:report.msq.values[c.key],units:c.units}])):null},'*');sendSharedStim();}}
// The preview has an opaque sandbox origin; persist only the validated presentation preference here.
const previewAppearanceKey='brickos-preview-appearance-v1',previewAppearanceStyles=new Set(['brick','ts','haltech','link']);
window.addEventListener('message',e=>{
 if(e.source!==frame.contentWindow)return;
 if(e.data?.type==='brickos-preview-ready'){
  browserReady=true;sendFrame();let style='brick';try{const saved=localStorage.getItem(previewAppearanceKey);if(previewAppearanceStyles.has(saved))style=saved;}catch{}
  frame.contentWindow.postMessage({type:'brickos-preview-appearance',style},'*');
 }else if(e.data?.type==='brickos-preview-appearance-changed'&&previewAppearanceStyles.has(e.data.style)){
  try{localStorage.setItem(previewAppearanceKey,e.data.style);}catch{}
 }
});
fetch('/playground/source.json').then(r=>r.json()).then(x=>$('revision').textContent=x.release+' · '+x.sourceCommit.slice(0,8)+(x.iniIdentityReview?' · INI identity '+x.iniIdentityReview.release:'')).catch(()=>{$('revision').textContent='Source revision unavailable';});
function coverageRow(label,done,total,description){
 const row=node('div');row.className='coverage-row';const head=node('div');head.className='coverage-head';head.append(node('strong',label),node('span',Number.isFinite(done)&&Number.isFinite(total)&&total>0?done+' / '+total+' · '+Math.round(done/total*100)+'%':total===0?'None declared':'Not tested'));
 row.append(head);if(Number.isFinite(done)&&Number.isFinite(total)&&total>0){const progress=node('progress');progress.max=total;progress.value=Math.max(0,Math.min(total,done));progress.setAttribute('aria-label',label);row.append(progress);}row.append(node('small',description));return row;
}
function quickMetric(label,value){const box=node('div');box.append(node('strong',value),node('small',label));return box;}
function pendingReport(message){
 $('compat-state').textContent=message;$('compat-state').dataset.state='pending';$('verdict').textContent=message;$('report-download').disabled=true;
 $('compat-quick').replaceChildren(...['Direct telemetry','Calculated telemetry','Calibration import','Tables / curves'].map(label=>quickMetric(label,'—')));
 $('stats').replaceChildren();$('compat-coverage').replaceChildren();$('compat-issues').replaceChildren(node('p',message));$('decoded').replaceChildren();$('diagnostics').textContent='';$('msq-report').hidden=true;
}
function failedReport(message){pendingReport(message);$('compat-state').dataset.state='error';}
function showCompatibility(){
 const s=report.summary,c=report.counts,r=report.replay,m=report.msq;
 const ratio=(n,d)=>Number.isFinite(n)&&Number.isFinite(d)?n+' / '+d:'Not tested';
 $('compat-state').dataset.state=report.error||!s.validPreprocessing?'error':'ready';
 $('compat-state').textContent=(file?.name||sampleName)+' — '+(report.error?'Partial analysis: '+report.error:!s.validPreprocessing?'Preprocessing incomplete':'Definition analyzed locally')+(report.projectNotice?' · '+report.projectNotice:'');
 $('compat-quick').replaceChildren(quickMetric('Direct telemetry',ratio(r?.direct,r?.total)),quickMetric('Calculated telemetry',ratio(r?.formulaResolved,r?.formulaTotal)),quickMetric('MSQ constants imported',ratio(m?.imported,m?.total)),quickMetric('Tables / curves',c.tables+' / '+c.curves));
 $('compat-coverage').replaceChildren(
 coverageRow('Direct telemetry',r?.direct,r?.total,'Decoded from '+(r?.mode||'no successful replay')+'.'),
 coverageRow('Calculated telemetry',r?.formulaResolved,r?.formulaTotal,'Expressions resolved with the available replay values.'),
 coverageRow('Calibration field layouts',c.constants-(s.unresolvedCodecs||[]).filter(x=>report.constantNames?.includes(x.name)).length,c.constants,'Known binary field layouts; not proof of safe writes.'),
 coverageRow('Saved tune import',m?.imported,m?.total,m?'Matching MSQ constants mapped to INI storage.':'No successfully imported matching MSQ.'),
 );
 const findings=[];
 if(report.error)findings.push(['Replay / tune error',report.error]);
 if(report.projectNotice)findings.push(['Demo project',report.projectNotice]);
 if(!s.validPreprocessing)findings.push(['Definition preprocessing','Incomplete; results may be partial.']);
 if(s.unknownOptions?.length)findings.push(['Unresolved project flags',s.unknownOptions.join(', ')]);
 for(const [label,items] of [['Direct channel errors',r?.directErrors],['Calculated expression errors',r?.formulaErrors],['MSQ import errors',Object.entries(m?.errors||{})],['Unresolved field codecs',s.unresolvedCodecs],['Out-of-bounds fields',s.outOfBounds],['Duplicate fields',s.duplicateFields],['Definition issues',s.issues]]){
 if(items?.length){const details=node('details');details.append(node('summary',label+' · '+items.length));const list=node('div');list.className='lab-scroll';for(const item of items.slice(0,100)){const line=Array.isArray(item)?item.join(': '):[item.name,item.line?'line '+item.line:'',item.message].filter(Boolean).join(' · ')||JSON.stringify(item);list.append(node('p',line));}if(items.length>100)list.append(node('p','Download report for all '+items.length+' items.'));details.append(list);findings.push(details);}
 }
 $('compat-issues').replaceChildren(...(findings.length?findings.map(x=>{if(!Array.isArray(x))return x;const p=node('p');p.append(node('strong',x[0]+': '),document.createTextNode(x[1]));return p;}):[node('p','No unresolved items reported by these checks.')]));
}
function stats(){const c=report.counts,r=report.replay,arr=[['INI signature identity',report.summary.protocol.identity?.valid?'Resolved':'Unresolved'],['Direct channels decoded',r?r.direct+' / '+r.total:'Not replayed'],['Calculated channels resolved',r?r.formulaResolved+' / '+r.formulaTotal:'Not replayed'],['Calibration fields defined',c.constants],['Tables / curves',c.tables+' / '+c.curves],['Menus / dialogs',c.menus+' / '+c.dialogs],['Commands declared',c.commands],['Gauges declared',c.gauges],['Unresolved codecs',report.summary.unresolvedCodecs.length]];if(report.calibration)arr.push(['Calibration fields decoded',report.calibration.decoded+' / '+report.calibration.total]);$('stats').replaceChildren(...arr.map(([label,value])=>{const box=node('div');box.className='lab-stat';box.append(node('strong',value),node('small',label));return box;}));}
const formatted=v=>typeof v==='number'?Number.isFinite(v)?v.toLocaleString('en',{maximumFractionDigits:4}):'Unavailable':typeof v==='string'?v:JSON.stringify(v);
function rows(target,entries,max=2000){target.replaceChildren();for(const [k,v] of entries.slice(0,max)){const row=node('div');row.className='lab-row';row.append(node('span',k),node('strong',formatted(v)));target.append(row);}if(entries.length>max)target.append(node('p','Showing '+max+' of '+entries.length+'; download report for all entries.'));}
function renderValues(){if(!report)return;const q=search.value.toLowerCase();const entries=[...Object.entries(report.values),...(report.replay?.directErrors||[]).map(([k,v])=>[k,'Unresolved: '+v]),...(report.replay?.formulaErrors||[]).map(([k,v])=>[k,'Unresolved: '+v])];rows($('decoded'),entries.filter(([k,v])=>(k+' '+v).toLowerCase().includes(q)));}
function draw(){ $('report').hidden=false;$('report-download').disabled=false;$('identity').textContent=(file?.name||sampleName)+' · '+(report.summary.protocol.signature||'No resolved signature');stats();showCompatibility();$('verdict').textContent=(report.replay?report.replay.mode+' — '+report.replay.direct+' direct channels decoded and '+report.replay.formulaResolved+' calculated channels resolved. ':'No valid replay. ')+(report.error?report.error+' ':'')+'Offline decoding is not live hardware or native 3DS compatibility certification.';$('diagnostics').textContent=JSON.stringify({features:report.counts,profile:report.summary.profile,unknownOptions:report.summary.unknownOptions,preprocessingValid:report.summary.validPreprocessing,issues:report.summary.issues,duplicates:report.summary.duplicateFields,outOfBounds:report.summary.outOfBounds,expressionAudit:report.expr,protocol:report.summary.protocol,legacyBrowserFields:report.legacy},null,2);renderValues();$('msq-report').hidden=!report.msq;if(report.msq){$('msq-status').textContent=report.msq.imported+' / '+report.msq.total+' MSQ constants imported; '+Object.keys(report.msq.errors).length+' unresolved. Missing fields are not imported.';rows($('msq-values'),[...Object.entries(report.msq.values),...Object.entries(report.msq.errors).map(([k,v])=>[k,'Unresolved: '+v])]);}else if(msq)$('msq-status').textContent=report.error||'MSQ import unavailable.';setupSimProject();sendFrame();}
function analyze(){if(!raw)return;projectRevision++;if(nativeRunning)nativeButton.textContent='Apply selected project / restart';report=null;$('report').hidden=false;pendingReport('Analyzing this INI locally…');$('identity').textContent=file?.name||sampleName;status.textContent='Analyzing locally with the BrickOS source parser…';const token=++generation;if(worker)worker.terminate();clearTimeout(timer);try{activeFlags=projectFlags();}catch(e){status.textContent=e.message;failedReport(e.message);return;}try{worker=new Worker('/playground/audit-worker.mjs?v=17',{type:'module'});}catch(e){failedReport('Could not start the local analysis worker: '+e.message);return;}const current=worker;const fail=msg=>{if(token!==generation)return;clearTimeout(timer);current.terminate();status.textContent=msg;failedReport(msg);};timer=setTimeout(()=>fail('Analysis timed out; try a smaller definition or a narrower project profile.'),60000);worker.onerror=()=>fail('Local parser could not start. Refresh and retry.');worker.onmessage=({data})=>{if(token!==generation)return;clearTimeout(timer);current.terminate();if(!data.ok){status.textContent='Analysis failed: '+data.error;failedReport(status.textContent);return;}report={...data,projectNotice};status.textContent='Local analysis complete.';draw();postDsiProject();};worker.postMessage({raw,flags:activeFlags,fixture,demo,msq});}
function resetShare(){ $('share').hidden=!file;$('consent').checked=false;$('send').disabled=true;shareStatus.textContent=''; }
async function sample(){
 const id=++generation;projectReading=true;$('msq').disabled=true;report=null;if(worker)worker.terminate();clearTimeout(timer);msqReading=false;msqError='';file=null;raw='';fixture=null;msq=null;demo=true;ini.value=capture.value=flags.value=$('msq').value='';$('report-download').disabled=true;resetShare();
 projectNotice='';pendingReport('Loading included Proteus F7 demo project…');status.textContent='Loading included Proteus F7 demo project…';$('msq-status').textContent='Loading matching tune…';
 try{
  let loadedRaw,loadedMsq=null,fallback=false;
  try{
   if(new URLSearchParams(location.search).get('sample')==='small')throw Error('Minimal test fixture selected');
   const [definition,tune]=await Promise.all([fetch('/playground/demo-project/rusefi_proteus_f7.ini'),fetch('/playground/demo-project/CurrentTune.msq')]);
   if(!definition.ok)throw Error('Included INI unavailable (HTTP '+definition.status+')');
   loadedRaw=await definition.text();
   try{if(!tune.ok)throw Error('Included MSQ unavailable (HTTP '+tune.status+')');loadedMsq=await readMsq(new File([await tune.blob()],'CurrentTune.msq'));}catch(err){projectNotice='Included tune unavailable: '+err.message;}
   // The worker validates the exact selected INI identity before importing MSQ.
  }catch(err){fallback=true;projectNotice='Proteus project unavailable: '+err.message;const response=await fetch('/playground/sample.ini');if(!response.ok)throw Error('Demo project unavailable: '+err.message);loadedRaw=await response.text();loadedMsq=null;}
  if(id!==generation)return;raw=loadedRaw;msq=loadedMsq;sampleName=fallback?'Minimal synthetic sample':'rusEFI Proteus F7 · included demo';$('msq-status').textContent=fallback?'Minimal fallback sample; no saved tune loaded.':loadedMsq?'CurrentTune.msq loaded · checking firmware signature.':'No demo tune loaded · '+projectNotice;projectReading=false;$('msq').disabled=false;analyze();maybeAutoStart();
 }catch(e){if(id===generation){projectReading=false;$('msq').disabled=false;status.textContent=e.message;failedReport(e.message);}}
}
ini.addEventListener('change',async()=>{const next=ini.files?.[0];if(!next)return;if(next.size<20||next.size>MAX){ini.value='';status.textContent='Choose an INI between 20 bytes and 2 MiB.';return;}const id=++generation;projectReading=true;msqReading=false;msqError='';raw='';report=null;$('msq').disabled=true;$('msq').value='';if(worker)worker.terminate();clearTimeout(timer);try{const text=await next.text();if(id!==generation)return;file=next;projectNotice='';raw=text;projectReading=false;$('msq').disabled=false;fixture=null;msq=null;capture.value=$('msq').value='';$('msq-status').textContent='Choose a matching MSQ for this definition.';demo=false;resetShare();analyze();}catch(e){if(id===generation){projectReading=false;$('msq').disabled=false;status.textContent=e.message;}}});
capture.addEventListener('change',async()=>{const f=capture.files?.[0];if(!f){fixture=null;analyze();return;}if(f.size>8*MAX){status.textContent='Capture exceeds 16 MiB.';return;}const id=generation;try{const text=await f.text();if(id!==generation)return;fixture=text;analyze();}catch(e){status.textContent=e.message;}});
$('msq').addEventListener('change',async()=>{const selected=$('msq').files?.[0];msq=null;msqError='';projectNotice='';msqReading=!!selected;if(!selected){analyze();return;}try{const parsed=await readMsq(selected);if($('msq').files?.[0]!==selected)return;msq=parsed;msqReading=false;analyze();}catch(e){if($('msq').files?.[0]!==selected)return;msqReading=false;msqError=e.message;projectNotice='MSQ import failed: '+msqError;$('msq-status').textContent=msqError;analyze();}});
$('sample').addEventListener('click',sample);$('analyze').addEventListener('click',analyze);search.addEventListener('input',renderValues);

let selectedStation='3ds',dsiEpoch=0,dsiRom=null,dsiReady=false,lastBrowserRevision=-1,lastDsiRevision=-1;
const dsiFrame=$('dsi-frame'),dsiLabel=$('dsi-status'),dsiButton=$('dsi-launch');
function postDsiProject(){
 if(!dsiReady||selectedStation!=='dsi'||!report||!raw||projectReading||lastDsiRevision===projectRevision)return;
 lastDsiRevision=projectRevision;
 dsiLabel.textContent='Preparing selected INI and local DSi ECU model…';
 dsiFrame.contentWindow.postMessage({type:'brick-dsi-project',raw,file:file?.name||sampleName,revision:projectRevision,fixture:report.msqFixture||fixture,stim:sharedPacket()},location.origin);
}
function postDsiRom(){if(dsiReady&&dsiRom&&dsiFrame.getAttribute('src'))dsiFrame.contentWindow.postMessage({type:'brick-dsi-local-rom',file:dsiRom},location.origin);}
$('dsi-local-rom').addEventListener('change',()=>{dsiRom=$('dsi-local-rom').files?.[0]||null;if(dsiRom){dsiLabel.textContent='Using local NDS for this session';postDsiRom();}});
async function startDsi(){
 const epoch=++dsiEpoch;dsiButton.disabled=true;dsiLabel.textContent='Checking native DSi runtime and NDS…';
 try{
  const res=await fetch('/playground/dsi/runtime/manifest.json',{cache:'no-store'});if(!res.ok)throw Error('DSi runtime has not been published.');
  const m=await res.json();if(m.commit!=='4aee467df214df7f2f346bcba2219dd7bfafc4b2'||m.offlineOnly!==true)throw Error('Unverified DSi runtime.');
  if(epoch!==dsiEpoch)return;
  dsiReady=false;lastDsiRevision=-1;dsiFrame.hidden=false;dsiFrame.src='/playground/dsi/runtime/index.html?embedded=1&station='+Date.now();dsiLabel.textContent='Booting native DSi station…';dsiButton.textContent='Restart DSi';dsiButton.disabled=false;
 }catch(e){if(epoch===dsiEpoch){dsiLabel.textContent=e.message;dsiButton.disabled=false;}}
}
const sharedEngine={build:{...defaultBuild},stoich:14.7,mode:'manual',playing:false,elapsed:0,anchor:performance.now(),enabled:true,values:buildPreset(defaultBuild,'idle'),bindings:[]};
const aliases=[['rpm','engineSpeed','RPMValue','engineRpm'],['map','mapValue','manifoldPressure','mapFast','mapSlow','manifoldAbsolutePressure'],['tps','TPSValue','tps1','throttlePosition','throttlePos','pedalPosition'],['afr','AFRValue','afr1','afr2','airFuelRatio'],['lambda','lambda1','lambda2','lambdaValue'],['clt','coolant','coolantTemperature','cltValue'],['iat','intake','mat','intakeAirTemperature','iatValue'],['batteryVoltage','VBatt','battery','batt'],['fuelLoad','ignitionLoad','ignLoad','engineLoad','load','veLoad','fuelingLoad']];
const defs=[['rpm','RPM',0,9000,1,'rpm'],['map','MAP',15,300,.1,'kPa'],['tps','Throttle',0,100,.1,'%'],['afr','AFR',3,28,.1,''],['lambda','Lambda',.6,1.4,.001,''],['clt','Coolant',-20,130,1,'°C'],['iat','Intake air',-20,100,1,'°C'],['battery','Battery',9,16,.1,'V'],['load','Engine load',0,200,1,'%']];
const controls=defs.map(([id,label,min,max,step,unit],i)=>{const box=node('div');box.className='stim-channel';box.id='stim-box-'+id;const l=node('label',label);l.htmlFor='stim-'+id;const out=node('output');l.append(out);const input=node('input');input.type='range';input.id=l.htmlFor;input.min=min;input.max=max;input.step=step;input.value=sharedEngine.values[i];box.append(l,input);$('stim-grid').append(box);input.addEventListener('input',()=>{snapshotDrive();sharedEngine.playing=false;sharedEngine.mode='manual';sharedEngine.elapsed=0;sharedEngine.values[i]=Number(input.value);if(i===3)sharedEngine.values[4]=sharedEngine.values[3]/sharedEngine.stoich;if(i===4)sharedEngine.values[3]=sharedEngine.values[4]*sharedEngine.stoich;sharedEngine.enabled=true;updateShared();});return {input,out,unit,step};});
const buildKeys=['boostPsi','redline','spoolRpm','fullBoostRpm','idleRpm','idleMap','displacement','mass','ambientKpa'],buildDialog=$('build-dialog'),buildStorageKey='brick-playground-engine-build-v1';
let preferredBoost=defaultBuild.boostPsi;try{const saved=JSON.parse(localStorage.getItem(buildStorageKey)||'null');if(saved?.version===1){sharedEngine.build=configureDrivingBuild(saved.build);preferredBoost=Number.isFinite(saved.preferredBoost)?saved.preferredBoost:sharedEngine.build.boostPsi;if(Number.isFinite(saved.stoich)&&saved.stoich>=5&&saved.stoich<=20)sharedEngine.stoich=saved.stoich;sharedEngine.values=buildPreset(sharedEngine.build,'idle');sharedEngine.values[3]*=sharedEngine.stoich/14.7;}}catch{}
function draftBuild(){const v={aspiration:$('build-aspiration').value};for(const key of buildKeys){const el=$('build-'+key);v[key]=el.value!==''&&Number.isFinite(Number(el.value))?Number(el.value):sharedEngine.build[key];}return v;}
function fuelChoice(v){return ['14.7','14.1','9.8','6.45'].find(x=>Math.abs(Number(x)-v)<.001)||'custom';}
function renderDraft(){const v=draftBuild(),b=normalizeBuild(v),limit=Math.min(28,(300-b.ambientKpa)/6.894757);$('build-boost-slider').max=limit;$('build-boost-slider').value=Math.min(limit,v.boostPsi);$('build-boostPsi').max=limit;$('build-boost-max').textContent=limit.toFixed(1)+' psi';$('build-boost-row').hidden=b.aspiration==='na';$('build-spool-row').hidden=$('build-full-row').hidden=b.aspiration!=='turbo';for(const el of document.querySelectorAll('[data-aspiration]'))el.setAttribute('aria-pressed',String(el.dataset.aspiration===b.aspiration));$('build-summary').textContent=(b.ambientKpa+b.boostPsi*6.894757).toFixed(0)+' kPa max MAP / '+b.redline+' RPM';}
function fillDraft(b,boost,fuel){$('build-aspiration').value=b.aspiration;for(const k of buildKeys)$('build-'+k).value=k==='boostPsi'?boost:b[k];$('stim-stoich').value=fuel;$('build-fuel').value=fuelChoice(fuel);renderDraft();}
function commitBuild(startDrive=false){const v=draftBuild(),fuel=Number($('stim-stoich').value);if(!Number.isFinite(fuel)||fuel<5||fuel>20){$('build-storage-status').textContent='Enter a stoichiometric AFR from 5 to 20.';return;}snapshotDrive();const lambda=sharedEngine.values[4],next=configureDrivingBuild(v),changed=JSON.stringify(next)!==JSON.stringify(sharedEngine.build);sharedEngine.build=next;sharedEngine.stoich=fuel;preferredBoost=Math.max(0,Math.min(28,v.boostPsi));if(changed){sharedEngine.elapsed=0;sharedEngine.anchor=performance.now();if(sharedEngine.mode==='manual'){sharedEngine.values=buildPreset(next,'idle');sharedEngine.values[3]*=fuel/14.7;}}else{sharedEngine.values[3]=lambda*fuel;sharedEngine.values[4]=lambda;}try{localStorage.setItem(buildStorageKey,JSON.stringify({version:1,build:next,preferredBoost,stoich:fuel}));}catch{}if(startDrive){sharedEngine.enabled=true;if(sharedEngine.mode==='manual')sharedEngine.mode='street';sharedEngine.playing=true;sharedEngine.anchor=performance.now();}buildDialog.close();updateShared();}
$('build-open').onclick=()=>{fillDraft(sharedEngine.build,sharedEngine.build.aspiration==='na'?preferredBoost:sharedEngine.build.boostPsi,sharedEngine.stoich);buildDialog.showModal();};$('build-close').onclick=()=>buildDialog.close();$('build-save').onclick=()=>commitBuild(true);$('build-defaults').onclick=()=>{fillDraft(defaultBuild,defaultBuild.boostPsi,14.7);commitBuild();};
for(const key of buildKeys)$('build-'+key).addEventListener('change',renderDraft);for(const button of document.querySelectorAll('[data-aspiration]'))button.addEventListener('click',()=>{$('build-aspiration').value=button.dataset.aspiration;renderDraft();});$('build-boost-slider').oninput=()=>{$('build-boostPsi').value=$('build-boost-slider').value;renderDraft();};$('build-fuel').onchange=()=>{if($('build-fuel').value!=='custom')$('stim-stoich').value=$('build-fuel').value;};$('stim-stoich').oninput=()=>{$('build-fuel').value=fuelChoice(Number($('stim-stoich').value));};
function currentShared(){if(sharedEngine.playing&&sharedEngine.mode!=='manual'){const v=drivingSample(sharedEngine.mode,Math.max(0,sharedEngine.elapsed+(performance.now()-sharedEngine.anchor)/1000));v[3]*=sharedEngine.stoich/14.7;v[4]=v[3]/sharedEngine.stoich;sharedEngine.values=v;}return sharedEngine;}
function sharedPacket(){const s=currentShared();return {values:s.values.slice(),enabled:s.enabled,bindings:s.bindings,aliases,build:s.build,stoich:s.stoich,mode:s.mode,playing:s.playing,elapsed:s.elapsed+(s.playing?(performance.now()-s.anchor)/1000:0)};}
function sendSharedStim(){const packet=sharedPacket();if(dsiReady&&lastDsiRevision===projectRevision)dsiFrame.contentWindow.postMessage({type:'brick-dsi-stim',state:packet},location.origin);if(browserReady&&lastBrowserRevision===projectRevision)frame.contentWindow.postMessage({type:'brickos-preview-stim',...packet},'*');if(nativeRunning&&nativeRevision===projectRevision&&dsFrame.getAttribute('src'))dsFrame.contentWindow.postMessage({type:'brick-native-stim-sample',state:packet},location.origin);}
function syncNativeStim(){sendSharedStim();}
function renderSharedStim(){const s=currentShared();$('stim-enable').checked=s.enabled;$('stim-profile').value=s.mode;$('stim-play').textContent=s.playing?'Pause drive':'Play drive';$('stim-play').setAttribute('aria-pressed',String(s.playing));$('stim-clock').textContent=s.playing?'Synthetic drive · '+sharedPacket().elapsed.toFixed(1)+' s':'Manual / paused';$('build-active').textContent=({na:'N/A',turbo:'Turbo',roots:'Roots / twin-screw',centrifugal:'Centrifugal'})[s.build.aspiration]+(s.build.aspiration==='na'?'':' · '+Number(s.build.boostPsi.toFixed(2))+' psi');$('stim-rpm').max=s.build.redline;$('stim-afr').min=Math.floor(s.stoich*.6*10)/10;$('stim-afr').max=Math.ceil(s.stoich*1.4*10)/10;controls.forEach(({input,out,unit,step},i)=>{if(document.activeElement!==input)input.value=s.values[i];out.textContent=Number(s.values[i]).toFixed(i===4?3:step<1?1:0)+(unit?' '+unit:'');});$('map-open').disabled=!(nativeRunning&&selectedStation==='3ds'&&$('map-select').value);const station=selectedStation==='3ds'?'3DS':selectedStation==='dsi'?'DSi':'Browser';const ready=selectedStation==='3ds'?nativeRunning&&nativeRevision===projectRevision:selectedStation==='dsi'?dsiReady&&lastDsiRevision===projectRevision:browserReady&&lastBrowserRevision===projectRevision;const message=!s.enabled?'Simulator disabled':!ready?'Simulator enabled · waiting for '+station:'Synthetic data · '+station+(s.playing?' · driving':' · manual');$('stim-status').textContent=message;$('mobile-stim-enable').checked=s.enabled;$('mobile-stim-play').textContent=s.playing?'Pause drive':'Play drive';$('mobile-stim-play').setAttribute('aria-pressed',String(s.playing));$('mobile-stim-status').textContent=message;}
function snapshotDrive(){currentShared();if(sharedEngine.playing)sharedEngine.elapsed+=(performance.now()-sharedEngine.anchor)/1000;sharedEngine.anchor=performance.now();}
function updateShared(){renderSharedStim();sendSharedStim();}
$('mobile-stim-enable').onchange=()=>{if($('stim-enable').checked!==$('mobile-stim-enable').checked)$('stim-enable').click();};
$('mobile-stim-play').onclick=()=>$('stim-play').click();
function preset(id){sharedEngine.playing=false;sharedEngine.mode='manual';sharedEngine.elapsed=0;sharedEngine.anchor=performance.now();sharedEngine.enabled=true;sharedEngine.values=buildPreset(sharedEngine.build,id);sharedEngine.values[3]*=sharedEngine.stoich/14.7;updateShared();}
$('stim-profile').onchange=()=>{snapshotDrive();sharedEngine.mode=$('stim-profile').value;sharedEngine.elapsed=0;sharedEngine.anchor=performance.now();sharedEngine.playing=false;if(sharedEngine.mode!=='manual'){const v=drivingSample(sharedEngine.mode,0);v[3]*=sharedEngine.stoich/14.7;sharedEngine.values=v;}updateShared();};
$('stim-play').onclick=()=>{snapshotDrive();if(sharedEngine.mode==='manual')sharedEngine.mode='street';sharedEngine.playing=!sharedEngine.playing;sharedEngine.enabled=true;updateShared();};
$('stim-enable').onchange=()=>{snapshotDrive();sharedEngine.enabled=$('stim-enable').checked;if(!sharedEngine.enabled)sharedEngine.playing=false;updateShared();};
for(const id of ['idle','cruise','pull','stop'])$('stim-'+id).onclick=()=>preset(id);
function setupSimProject(){if(!report)return;const names=(report.channels||[]).filter(x=>typeof x.name==='string');$('stim-bindings').replaceChildren();sharedEngine.bindings=[];defs.forEach(([id,label],i)=>{const l=node('label',label),select=node('select');select.setAttribute('aria-label',label+' INI channel');select.add(new Option('Automatic aliases',''));for(const ch of names)select.add(new Option(ch.name,ch.name));const match=aliases[i].map(n=>names.find(ch=>ch.name.toLowerCase()===n.toLowerCase())).find(Boolean);if(match)select.value=match.name;if(select.value)sharedEngine.bindings.push({signal:i+1,name:select.value});select.onchange=()=>{sharedEngine.bindings=sharedEngine.bindings.filter(x=>x.signal!==i+1);if(select.value)sharedEngine.bindings.push({signal:i+1,name:select.value});updateShared();};l.append(select);$('stim-bindings').append(l);});$('stim-axis-list').textContent=names.length+' declared INI output channels';$('map-select').replaceChildren();for(const t of report.tables||[])$('map-select').add(new Option(t.label,t.id));$('table-jump').hidden=!$('map-select').options.length;updateShared();}
$('map-select').onchange=renderSharedStim;$('map-open').onclick=()=>{if(nativeRunning&&selectedStation==='3ds')dsFrame.contentWindow.postMessage({type:'brick-native-open-map',id:$('map-select').value},location.origin);};
setInterval(updateShared,100);
function selectView(station){
 const previous=selectedStation;
 selectedStation=station;
 $('ds').hidden=station!=='3ds';$('dsi').hidden=station!=='dsi';$('browser').hidden=station!=='browser';
 for(const [id,active] of [['ds-tab',station==='3ds'],['dsi-tab',station==='dsi'],['browser-tab',station==='browser']]){
  const button=$(id);button.setAttribute('aria-pressed',String(active));button.querySelector('.station-indicator').textContent=active?'SELECTED':'SELECT STATION';
 }
 // Keep each iframe and its native memory alive. Only explicit restart discards edits.
 if(station==='dsi'){if(!dsiFrame.getAttribute('src')&&!dsiButton.disabled)startDsi();else postDsiProject();}
 else if(station==='browser'){if(!browserStarted)startBrowser();else{if(lastBrowserRevision!==projectRevision)sendFrame();sendSharedStim();}renderSharedStim();}
 else if(!dsFrame.getAttribute('src')){try{loadNative(currentProject());}catch(e){loadNative();nativeLabel.textContent=e.message;}}
 else if(nativeRunning&&nativeRevision!==projectRevision)nativeButton.textContent='Apply selected project / restart';
 if(station==='3ds'&&previous!=='3ds')syncNativeStim();renderSharedStim();requestAnimationFrame(fitStationFrames);
}
window.addEventListener('message',e=>{
 if(e.origin!==location.origin)return;
 if(e.source===dsiFrame.contentWindow&&dsiFrame.getAttribute('src')){
  if(e.data?.type==='brick-dsi-status'){dsiLabel.textContent=String(e.data.message).slice(0,180);$('dsi-local-label').hidden=!/not been published|wrong size|checksum mismatch|failed to fetch/i.test(dsiLabel.textContent);}
  if(e.data?.type==='brick-dsi-ready'){dsiReady=true;postDsiRom();postDsiProject();}
  if(e.data?.type==='brick-dsi-project-result'&&e.data.revision===lastDsiRevision){dsiLabel.textContent=String(e.data.message).slice(0,180);if(!e.data.ok)lastDsiRevision=-1;}
 }
 if(e.source===dsFrame.contentWindow&&e.data?.type==='brick-native-stim-state'&&nativeRevision===projectRevision){const readback=Array.isArray(e.data.readback)?e.data.readback:[];const root=$('stim-readback');root.replaceChildren(...readback.filter(x=>typeof x.name==='string'&&Number.isFinite(x.value)).map(x=>node('div',x.name+': '+x.value.toFixed(2))));}
 if(e.source===dsFrame.contentWindow&&e.data?.type==='brick-native-trace'){$('native-trace').hidden=!e.data.valid;$('native-trace').textContent=String(e.data.text||'');}
});
dsiButton.addEventListener('click',startDsi);
function fitStationFrames(){} // CSS grid owns the stable viewport; scrolling never resizes an emulator.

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
 return {raw,file:file?.name||sampleName,flags:projectFlags(),fixture,demo,msq,revision:projectRevision,simulation:sharedPacket()};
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
 else if(d?.type==='brick-native-running'){nativeRunning=true;nativeButton.disabled=false;nativeButton.textContent='Restart 3DS with selected project';nativeLabel.textContent='3DS running locally.';sendSharedStim();}
 else if(d?.type==='brick-native-error'){clearTimeout(nativeReadyTimer);nativeButton.disabled=false;nativeButton.textContent='Retry 3DS demo';nativeLabel.textContent=d.message;}
 else if(d?.type==='brick-native-restart'){try{if(d.software)softwareMode=true;loadNative(currentProject());}catch(err){nativeLabel.textContent=err.message;}}
});
nativeButton.addEventListener('click',()=>{
 autoStartSample=false;try{const p=currentProject();if(nativeRunning||nativeSent||!nativeAvailable){loadNative(p);return;}if(nativeAvailable)sendNative(p);else loadNative(p);}catch(e){nativeLabel.textContent=e.message;}
});
// Start only the selected station after listeners are installed.
const initialStation=new URLSearchParams(location.search).get('station');selectView(['dsi','browser','3ds'].includes(initialStation)?initialStation:'3ds');renderSharedStim();
