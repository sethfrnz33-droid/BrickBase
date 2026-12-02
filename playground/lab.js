
import {readMsq,storePreview} from "./msq.mjs";
const $=id=>document.getElementById(id),MAX=2097152,frame=$('native'),status=$('lab-status'),ini=$('ini'),capture=$('capture'),flags=$('flags'),search=$('search'),shareStatus=$('share-status');
let file=null,raw='',fixture=null,msq=null,report=null,demo=false,worker=null,timer=null,generation=0,browserReady=false,browserStarted=false,activeFlags={};
function node(tag,value){const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;}
function projectFlags(){const result=Object.create(null);for(const part of flags.value.split(',').map(s=>s.trim()).filter(Boolean)){const m=part.match(/^([A-Za-z_]\w*)\s*=\s*([01])$/);if(!m)throw Error('Flags must use NAME=1 or NAME=0');result[m[1]]=m[2]==='1';}return result;}
function sendFrame(){if(browserReady&&report&&raw)frame.contentWindow.postMessage({type:'brickos-preview',raw,file:file?.name||'Sample definition',flags:activeFlags,values:report.values,fixture:report.msqFixture||fixture},'*');}
window.addEventListener('message',e=>{if(e.source===frame.contentWindow&&e.data?.type==='brickos-preview-ready'){browserReady=true;sendFrame();}});
fetch('/playground/source.json').then(r=>r.json()).then(x=>$('revision').textContent=x.release+' · '+x.sourceCommit.slice(0,8)).catch(()=>{$('revision').textContent='Source revision unavailable';});
function stats(){const c=report.counts,r=report.replay,arr=[['Direct channels decoded',r?r.direct+' / '+r.total:'Not replayed'],['Calculated channels resolved',r?r.formulaResolved+' / '+r.formulaTotal:'Not replayed'],['Calibration fields defined',c.constants],['Tables / curves',c.tables+' / '+c.curves],['Menus / dialogs',c.menus+' / '+c.dialogs],['Commands declared',c.commands],['Gauges declared',c.gauges],['Unresolved codecs',report.summary.unresolvedCodecs.length]];if(report.calibration)arr.push(['Calibration fields decoded',report.calibration.decoded+' / '+report.calibration.total]);$('stats').replaceChildren(...arr.map(([label,value])=>{const box=node('div');box.className='lab-stat';box.append(node('strong',value),node('small',label));return box;}));}
const formatted=v=>typeof v==='number'?Number.isFinite(v)?v.toLocaleString('en',{maximumFractionDigits:4}):'Unavailable':typeof v==='string'?v:JSON.stringify(v);
function rows(target,entries,max=2000){target.replaceChildren();for(const [k,v] of entries.slice(0,max)){const row=node('div');row.className='lab-row';row.append(node('span',k),node('strong',formatted(v)));target.append(row);}if(entries.length>max)target.append(node('p','Showing '+max+' of '+entries.length+'; download report for all entries.'));}
function renderValues(){if(!report)return;const q=search.value.toLowerCase();const entries=[...Object.entries(report.values),...(report.replay?.directErrors||[]).map(([k,v])=>[k,'Unresolved: '+v]),...(report.replay?.formulaErrors||[]).map(([k,v])=>[k,'Unresolved: '+v])];rows($('decoded'),entries.filter(([k,v])=>(k+' '+v).toLowerCase().includes(q)));}
function draw(){ $('report').hidden=false;$('identity').textContent=(file?.name||'Built-in sample')+' · '+(report.summary.protocol.signature||'No resolved signature');stats();$('verdict').textContent=(report.replay?report.replay.mode+' — '+report.replay.direct+' direct channels decoded and '+report.replay.formulaResolved+' calculated channels resolved. ':'No valid replay. ')+(report.error?report.error+' ':'')+'Offline decoding is not live hardware or native 3DS compatibility certification.';$('diagnostics').textContent=JSON.stringify({features:report.counts,profile:report.summary.profile,unknownOptions:report.summary.unknownOptions,preprocessingValid:report.summary.validPreprocessing,issues:report.summary.issues,duplicates:report.summary.duplicateFields,outOfBounds:report.summary.outOfBounds,expressionAudit:report.expr,protocol:report.summary.protocol,legacyBrowserFields:report.legacy},null,2);renderValues();$('msq-report').hidden=!report.msq;if(report.msq){$('msq-status').textContent=report.msq.imported+' / '+report.msq.total+' MSQ constants imported; '+Object.keys(report.msq.errors).length+' unresolved. Missing fields are not imported.';rows($('msq-values'),[...Object.entries(report.msq.values),...Object.entries(report.msq.errors).map(([k,v])=>[k,'Unresolved: '+v])]);}else if(msq)$('msq-status').textContent=report.error||'MSQ import unavailable.';sendFrame();}
function analyze(){if(!raw)return;report=null;$('report').hidden=true;status.textContent='Analyzing locally with the BrickOS source parser…';const token=++generation;if(worker)worker.terminate();clearTimeout(timer);try{activeFlags=projectFlags();}catch(e){status.textContent=e.message;return;}worker=new Worker('/playground/audit-worker.mjs',{type:'module'});const current=worker;const fail=msg=>{if(token!==generation)return;clearTimeout(timer);current.terminate();status.textContent=msg;};timer=setTimeout(()=>fail('Analysis timed out; try a smaller definition or a narrower project profile.'),20000);worker.onerror=()=>fail('Local parser could not start. Refresh and retry.');worker.onmessage=({data})=>{if(token!==generation)return;clearTimeout(timer);current.terminate();if(!data.ok){status.textContent='Analysis failed: '+data.error;return;}report=data;status.textContent='Local analysis complete.';draw();};worker.postMessage({raw,flags:activeFlags,fixture,demo,msq});}
function resetShare(){ $('share').hidden=!file;$('consent').checked=false;$('send').disabled=true;shareStatus.textContent=''; }
async function sample(){const id=++generation;file=null;raw='';fixture=null;msq=null;demo=true;ini.value=capture.value=flags.value=$('msq').value='';$('msq-status').textContent='Optional matching tune; processed locally.';resetShare();try{const response=await fetch('/playground/sample.ini');if(!response.ok)throw Error('Sample unavailable');const text=await response.text();if(id!==generation)return;raw=text;analyze();}catch(e){status.textContent=e.message;}}
ini.addEventListener('change',async()=>{const next=ini.files?.[0];if(!next)return;if(next.size<20||next.size>MAX){status.textContent='Choose an INI between 20 bytes and 2 MiB.';return;}const id=++generation;if(worker)worker.terminate();clearTimeout(timer);try{const text=await next.text();if(id!==generation)return;file=next;raw=text;fixture=null;msq=null;capture.value=$('msq').value='';$('msq-status').textContent='Choose a matching MSQ for this definition.';demo=false;resetShare();analyze();}catch(e){status.textContent=e.message;}});
capture.addEventListener('change',async()=>{const f=capture.files?.[0];if(!f){fixture=null;analyze();return;}if(f.size>8*MAX){status.textContent='Capture exceeds 16 MiB.';return;}const id=generation;try{const text=await f.text();if(id!==generation)return;fixture=text;analyze();}catch(e){status.textContent=e.message;}});
$('msq').addEventListener('change',async()=>{const selected=$('msq').files?.[0];msq=null;if(!selected){analyze();return;}const id=generation;try{const parsed=await readMsq(selected);if(id!==generation)return;msq=parsed;analyze();}catch(e){$('msq-status').textContent=e.message;analyze();}});
$('sample').addEventListener('click',sample);$('analyze').addEventListener('click',analyze);search.addEventListener('input',renderValues);

function selectView(isBrowser){
 $('ds').hidden=isBrowser;$('browser').hidden=!isBrowser;
 for(const [id,active] of [['ds-tab',!isBrowser],['browser-tab',isBrowser]]){
  const button=$(id);button.setAttribute('aria-pressed',String(active));button.querySelector('.station-indicator').textContent=active?'SELECTED':'SELECT STATION';
 }
 if(isBrowser&&browserStarted)sendFrame();
}
$('browser-launch').addEventListener('click',()=>{
 if(!browserStarted){browserStarted=true;frame.hidden=false;frame.src='/playground/browser/';$('browser-launch').textContent='Focus browser demo';}
 else sendFrame();
 frame.scrollIntoView({block:'start'});
});
$('ds-tab').addEventListener('click',()=>selectView(false));$('browser-tab').addEventListener('click',()=>selectView(true));
$('report-download').addEventListener('click',()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download='brickos-compatibility-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('consent').addEventListener('change',()=>$('send').disabled=!file||!$('consent').checked);
$('send').addEventListener('click',async()=>{if(!file||!$('consent').checked)return;const selected=file,contact=$('contact');if(!contact.checkValidity()){shareStatus.textContent='Enter a valid email or leave it blank.';return;}$('send').disabled=true;shareStatus.textContent='Sending the original INI with your permission…';try{const response=await fetch('/api/compatibility/share',{method:'POST',headers:{'content-type':'application/octet-stream','x-ini-name':encodeURIComponent(selected.name),'x-ini-consent':'yes','x-contact-email':contact.value.trim()},body:selected});const result=await response.json();if(!response.ok||!result.accepted)throw Error(result.error||'Submission unavailable');shareStatus.textContent='INI accepted for delivery to Brick ECU. Thank you.';$('consent').checked=false;}catch(e){shareStatus.textContent=e.message+' You can also email the original INI manually to brickecu@gmail.com.';}finally{$('send').disabled=!file||!$('consent').checked;}});
sample();

let nativeAvailable=false;
async function checkNative(){
 const label=$('native-status'),button=$('native-launch');
 try{const r=await fetch('/playground/native/manifest.json',{cache:'no-store'});if(!r.ok)throw Error();const m=await r.json();if(m.ready!==true||!m.sourceCommit||!m.emulatorCommit)throw Error();nativeAvailable=true;label.textContent='Native source '+m.sourceCommit.slice(0,8)+' · local emulation';button.disabled=false;}
 catch{label.textContent='The native emulator build has not been published yet. Browser compatibility analysis is available now.';button.disabled=true;}
}
$('native-launch').addEventListener('click',async()=>{
 if(!nativeAvailable)return;
 if(!raw){$('native-status').textContent='Project is still loading. Try again when ready.';return;}
 const payload={raw,file:file?.name||'Sample definition',flags:activeFlags,fixture,demo,msq};
 try{payload.flags=projectFlags();}catch(e){$('native-status').textContent=e.message;return;}
 try{await storePreview(payload);sessionStorage.removeItem('brickos-native-preview-v1');}catch{try{sessionStorage.setItem('brickos-native-preview-v1',JSON.stringify(payload));}catch{$('native-status').textContent='Local storage unavailable; select your INI and MSQ directly in the emulator.';return;}}
 location.assign('/playground/native/');
});
checkNative();
