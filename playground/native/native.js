import {drivingSample,configureDrivingBuild,defaultBuild,buildPreset,normalizeBuild} from './driving-profiles.mjs?v=11-build';
import {readMsq,encodeMsq,loadPreview} from '../msq.mjs';
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('embedded')==='1';
if(embedded)document.body.classList.add('embedded-kiosk');
const reportPhoneHeight=()=>{if(embedded&&document.body.classList.contains('phone-console')&&!document.fullscreenElement){const h=document.querySelector('main').getBoundingClientRect().height;if(h>0)window.parent.postMessage({type:'brick-playground-height',height:Math.ceil(h)+2},location.origin);}};
window.addEventListener('message',e=>{if(e.source===window.parent&&e.origin===location.origin&&e.data?.type==='brick-playground-display'&&['phone','desktop'].includes(e.data.mode)){document.body.classList.toggle('phone-console',e.data.mode==='phone');requestAnimationFrame(reportPhoneHeight);}});
if(embedded&&typeof ResizeObserver==='function')new ResizeObserver(reportPhoneHeight).observe(document.querySelector('main'));
document.addEventListener('fullscreenchange',reportPhoneHeight);

const tellParent=(type,extra={})=>{if(embedded)window.parent.postMessage({type,...extra},location.origin);};
let embeddedProject=null,manifestReady=false,externalSimulation=null;
const $=id=>document.getElementById(id),canvas=$('screen'),start=$('demo'),status=$('game-status'),log=$('log'),mode=$('s-status');
const upper=$('upper-screen'),lower=$('lower-screen'),upperCtx=upper.getContext('2d',{alpha:false}),lowerCtx=lower.getContext('2d',{alpha:false});
upperCtx.imageSmoothingEnabled=false;lowerCtx.imageSmoothingEnabled=false;
const off={status:0,seq:4,width:8,height:12,ptr:16,buttons:24,x:28,y:32,touch:36,lx:40,ly:44,frames:48,fps:64,msgseq:72,msg:76,rx:332,ry:336,audioWrite:348,audioRead:352};
const keys={ArrowUp:4,ArrowDown:5,ArrowLeft:6,ArrowRight:7,KeyX:8,KeyZ:0,KeyS:9,KeyA:1,KeyQ:10,KeyW:11,Enter:3,Backspace:2};
const comboKey='KeyE',comboMask=(1<<10)|(1<<11);
const axes={KeyJ:['lx',-1],KeyL:['lx',1],KeyI:['ly',-1],KeyK:['ly',1]};
const padMap={0:0,1:8,2:1,3:9,4:10,5:11,6:12,7:13,8:2,9:3,12:4,13:5,14:6,15:7};
let stimSequence=0,stimAckAt=0,stimLastAck=0,stimDefinition=null,lastReadback='';
let lastUIRefresh=0,lastButtons=-1,manifest,worker,memory,base=0,ctx,frameSeq=-1,image,pressed=new Set(),active=new Map(),stick=new Map(),pointer=null,lastMsg=0,lastCount=0,lastProgress=0;
let sharedView=null,sharedBytes=null,sharedData=null;
function views(){if(memory&&(!sharedView||sharedView.buffer!==memory.buffer)){sharedView=new Int32Array(memory.buffer);sharedBytes=new Uint8Array(memory.buffer);sharedData=new DataView(memory.buffer);}}
function read(k){return sharedView?Atomics.load(sharedView,(base+off[k])>>2):0;}
function write(k,v){if(sharedView)Atomics.store(sharedView,(base+off[k])>>2,v);}
function report(msg){status.textContent=msg;tellParent('brick-native-status',{message:msg});log.textContent=(log.textContent+msg+'\n').slice(-24000);}
function fail(msg){tellParent('brick-native-error',{message:msg});if(typeof intro!=='undefined'&&!intro.hidden)closeIntro();mode.textContent='Error';mode.className='bad';report(msg);$('restart').disabled=false;}
const clamp=v=>Math.max(-1,Math.min(1,v));
function touch(e,down){if(read('status')!==2)return;const r=lower.getBoundingClientRect();const x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));write('x',Math.round((0.1+0.8*x)*65534-32767));write('y',Math.round((0.5+0.5*y)*65534-32767));if(down!==undefined)write('touch',down?1:0);}
lower.addEventListener('pointerdown',e=>{if(pointer!==null||read('status')!==2||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();lower.focus();pointer=e.pointerId;lower.setPointerCapture(pointer);touch(e,true);});
lower.addEventListener('pointermove',e=>{if(e.pointerId===pointer)touch(e);});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])lower.addEventListener(ev,e=>{if(e.pointerId===pointer){write('touch',0);pointer=null;}});
for(const b of document.querySelectorAll('[data-button],[data-mask]')){
 b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);active.set(e.pointerId,b.dataset.mask?Number(b.dataset.mask):1<<Number(b.dataset.button));b.classList.add('pressed');});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,e=>{active.delete(e.pointerId);if(![...active.values()].includes(b.dataset.mask?Number(b.dataset.mask):1<<Number(b.dataset.button)))b.classList.remove('pressed');});
}
for(const el of document.querySelectorAll('[data-stick]')){
 const move=e=>{const r=el.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width*2-1),y=clamp((e.clientY-r.top)/r.height*2-1);stick.set(e.pointerId,{side:el.dataset.stick,x,y});el.style.setProperty('--x',x*12+'px');el.style.setProperty('--y',y*12+'px');};
 el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture(e.pointerId);move(e);});
 el.addEventListener('pointermove',e=>{if(stick.has(e.pointerId))move(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{stick.delete(e.pointerId);el.style.removeProperty('--x');el.style.removeProperty('--y');});
}
window.addEventListener('keydown',e=>{if(!worker||$('build-dialog')?.open||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)||(!Object.hasOwn(keys,e.code)&&!Object.hasOwn(axes,e.code)&&e.code!==comboKey))return;e.preventDefault();pressed.add(e.code);});
window.addEventListener('keyup',e=>pressed.delete(e.code));
function reset(){pressed.clear();active.clear();stick.clear();pointer=null;for(const el of document.querySelectorAll('.pressed'))el.classList.remove('pressed');lastButtons=-1;for(const k of ['buttons','touch','lx','ly','rx','ry'])write(k,0);}
window.addEventListener('blur',reset);document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
function frame(now){
 if(!memory)return;views();
 const st=read('status'),count=read('frames');
 if(st===3){let msg=new Uint8Array(memory.buffer,base+off.msg,256);const end=msg.indexOf(0);fail(new TextDecoder().decode(end>=0?msg.subarray(0,end):msg)||'Native executable failed to load');return;}
 if(st===2){
  let buttons=0,a={lx:0,ly:0,rx:0,ry:0};
  if(!document.hidden&&!$('build-dialog')?.open){
   for(const code of pressed){if(Object.hasOwn(keys,code))buttons|=1<<keys[code];if(axes[code])a[axes[code][0]]+=axes[code][1];}
   if(pressed.has(comboKey))buttons|=comboMask;
   for(const mask of active.values())buttons|=mask;
   for(const s of stick.values()){const k=s.side==='left'?'l':'r';a[k+'x']=s.x;a[k+'y']=s.y;}
   const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);if(pad){for(const [i,b] of Object.entries(padMap))if(pad.buttons[i]?.pressed)buttons|=1<<b;for(const [i,k] of ['lx','ly','rx','ry'].entries())if(Math.abs(pad.axes[i]||0)>.15&&!a[k])a[k]=pad.axes[i];}
  }
  if(buttons!==lastButtons){write('buttons',buttons);$('shoulder-combo').dataset.held=String((buttons&comboMask)===comboMask);lastButtons=buttons;}for(const k of Object.keys(a))write(k,Math.round(clamp(a[k])*32767));
  // The preview is intentionally silent; drain the upstream ring so it never blocks the guest.
  write('audioRead',read('audioWrite'));
  const seq=read('seq');if(seq!==frameSeq){const w=read('width'),h=read('height'),ptr=read('ptr');if(w>0&&h>0&&w*h<=1048576){
   if(ctx&&ptr>0&&ptr+w*h*4<=memory.buffer.byteLength){if(!image||image.width!==w||image.height!==h){canvas.width=w;canvas.height=h;image=new ImageData(w,h);}image.data.set(sharedBytes.subarray(ptr,ptr+w*h*4));ctx.putImageData(image,0,0);}
   // Azahar default layout: 400x240 top, centered 320x240 bottom. Both are exact crops of the native output, not UI recreations.
   const sw=canvas.width,sh=canvas.height;if(sw&&sh){const uw=sw,uh=sh/2,lw=Math.round(sw*.8);if(upper.width!==uw||upper.height!==uh){upper.width=uw;upper.height=uh;upperCtx.imageSmoothingEnabled=false;}if(lower.width!==lw||lower.height!==uh){lower.width=lw;lower.height=uh;lowerCtx.imageSmoothingEnabled=false;}upperCtx.drawImage(canvas,0,0,sw,uh,0,0,uw,uh);lowerCtx.drawImage(canvas,sw/10,uh,sw*.8,uh,0,0,lw,uh);frameSeq=seq;}
  }}
  if(count!==lastCount){lastCount=count;lastProgress=now;if(mode.className!=='good'){mode.textContent='Running';mode.className='good';tellParent('brick-native-running');}if(status.textContent!=='Native app running locally — use the controls.')status.textContent='Native app running locally — use the controls.';}else if(lastProgress&&now-lastProgress>10000){status.textContent='Emulation is slow or stalled. Try software rendering or restart.';}
  if(now-lastUIRefresh>=125){lastUIRefresh=now;$('s-frames').textContent=String(count);const fps=sharedData.getFloat32(base+off.fps,true),ms=sharedData.getFloat32(base+60,true);$('fps').textContent=fps.toFixed(1)+' fps'+(Number.isFinite(ms)&&ms>0?' · '+ms.toFixed(0)+' ms/frame':'');}
 }
 requestAnimationFrame(frame);
}
const intro=$('intro-overlay'),introVideo=$('intro-video');let introAvailable=false,introSkipped=false;
function closeIntro(){introSkipped=true;introVideo.pause();intro.hidden=true;}
$('intro-skip').onclick=closeIntro;introVideo.addEventListener('ended',closeIntro);introVideo.addEventListener('error',closeIntro);
window.addEventListener('keydown',e=>{if(!$('build-dialog')?.open&&!intro.hidden&&['KeyX','Escape','Enter'].includes(e.code)){e.preventDefault();e.stopImmediatePropagation();closeIntro();}},true);
async function checkIntro(){try{const r=await fetch('./intro.webm',{method:'HEAD'});introAvailable=r.ok&&/video\//i.test(r.headers.get('content-type')||'');if(introAvailable&&!introSkipped)introVideo.src='./intro.webm';}catch{}}
function playIntro(){if(!introAvailable||introSkipped)return;intro.hidden=false;introVideo.play().catch(closeIntro);}
let warmCore=null;function preloadCore(){if(!warmCore){warmCore=import('../browser/core.mjs');warmCore.catch(()=>{warmCore=null;});}return warmCore;}
let warmWorker=null;function preloadWorker(){if(!warmWorker){warmWorker=new Worker('./native-worker.js?v=14',{type:'module'});warmWorker.onerror=()=>{warmWorker?.terminate();warmWorker=null;};}return warmWorker;}
let warmRom=null;function preloadRom(){if(!warmRom&&manifest?.guestSha256){warmRom=checkedFile('./homebrew/BrickTunerSuite.3dsx?v='+manifest.guestSha256,manifest.guestSha256);warmRom.catch(()=>{warmRom=null;});}return warmRom;}
async function checkedFile(path,sha){const r=await fetch(path,{cache:'force-cache'});if(!r.ok)throw Error('Missing '+path+' (HTTP '+r.status+')');const b=await r.arrayBuffer();if(sha){const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');if(hash!==sha)throw Error('Native executable verification failed');}return b;}
async function boot(){
 if(worker)return;start.disabled=true;playIntro();report('Loading native emulator and compiled executable…');
 try{
  if(!crossOriginIsolated||typeof SharedArrayBuffer==='undefined')throw Error('This browser or deployment does not support cross-origin-isolated WebAssembly threads.');
  const romPromise=preloadRom();
  const selected=embedded?null:$('brick-ini').files[0];let p=embedded?embeddedProject:null;if(embedded&&!p?.raw)throw Error('Select a project in the Playground first.');if(!embedded&&!selected)try{p=JSON.parse(sessionStorage.getItem('brickos-native-preview-v1')||'null')||await loadPreview()||{};}catch{}
  p=p||{};if(selected){if(selected.size>2097152)throw Error('INI exceeds 2 MiB');p={raw:await selected.text()};}
  const tune=embedded?null:$('brick-msq').files[0];if(tune)p.msq=await readMsq(tune);
  if(!p.raw){const r=await fetch('../sample.ini');if(!r.ok)throw Error('Sample INI unavailable');p={...p,raw:await r.text(),demo:true};}
  if(typeof p.raw!=='string'||new TextEncoder().encode(p.raw).length>2097152)throw Error('Invalid INI');
  let bytes=null,pages=[];try{const {buildTsDefinition,parseTsReplayFixture}=await preloadCore();const d=buildTsDefinition(p.raw,p.flags||{}),n=d.protocol.outputSize;stimDefinition=d;populateBindings(d);populateMaps(d);if(Number.isSafeInteger(n)&&n>0&&n<=3072&&!Object.keys(p.flags||{}).length){if(p.fixture){const c=parseTsReplayFixture(p.fixture);if(c.signature===d.protocol.signature&&c.output.length===n){bytes=new Uint8Array(c.output);let total=0;for(const [page,data] of c.pages){if(page>=1&&page<=64&&data.length<=2097152&&total+data.length<=4194304){pages.push({page,data:new Uint8Array(data)});total+=data.length;}}}}else{bytes=null; /* native ECU model generates live values from INI fields */}}}catch{}
  if(p.msq){if(manifest.sourceCommit==='a7cf6a066930d63050245720fde56eb7d0f9a5d2')throw Error('The MSQ-capable simulator has not been deployed yet');if(Object.keys(p.flags||{}).length)throw Error('Native MSQ preview does not yet support project flag overrides');const result=encodeMsq(p.raw,p.flags||{},p.msq,{native:true});if(!result.imported)throw Error('No MSQ constants could be mapped to the native INI');pages=[...result.pages].map(([page,data])=>({page,data}));$('tune-status').textContent=p.msq.name+' — '+result.imported+' / '+result.total+' imported, '+Object.keys(result.errors).length+' unresolved; '+result.missing.length+' INI fields not imported.';}
  const rom=await romPromise;warmRom=null;if(new TextDecoder().decode(new Uint8Array(rom,0,4))!=='3DSX')throw Error('Invalid guest executable');
  const sw=new URLSearchParams(location.search).has('sw')||!canvas.transferControlToOffscreen;let target=null;if(!sw){try{target=canvas.transferControlToOffscreen();}catch{}}
  if(!target)ctx=canvas.getContext('2d',{willReadFrequently:true});
  worker=preloadWorker();warmWorker=null;
  worker.onerror=e=>fail('Emulator worker failed: '+e.message);
  worker.onmessage=({data})=>{if(data.type==='error')fail(data.message);else if(data.type==='log'){log.textContent=(log.textContent+data.line+'\n').slice(-24000);}else if(data.type==='stim-ack'){showStimAck(data.ack);}else if(data.type==='stim-written'){stimInFlight=false;flushStim();}else if(data.type==='trace'){showTrace(data.trace);}else if(data.type==='ready'){if(data.size!==360){fail('Incompatible emulator shared-memory ABI');return;}memory=data.memory;base=data.base;views();lastProgress=performance.now();$('stim-status').textContent=manifest.stimProtocol===2?'Waiting for native ECU telemetry acknowledgement…':'This published executable does not support live engine controls.';sendStim();$('map-open').disabled=!manifest.traceProtocol;requestAnimationFrame(frame);}};
  worker.postMessage({type:'boot',rom,ini:p.raw,bytes,pages,canvas:target,scale:target?Number($('render-scale').value):1,cpu:Number($('cpu-clock').value),stim:stimPacket(),bindings:stimBindings(),seq:++stimSequence},target?[rom,target]:[rom]);$('restart').disabled=false;lower.focus();
 }catch(e){fail(String(e.message||e));if(!worker)start.disabled=false;}
}
const stimDefs=[
 ['rpm','RPM',0,9000,1,850,'rpm'],['map','MAP',15,300,.1,35,'kPa'],['tps','Throttle',0,100,.1,3,'%'],['afr','AFR',9,20,.1,14.7,''],['lambda','Lambda',.65,1.4,.01,1,''],['clt','Coolant',-20,130,1,87,'°C'],['iat','Intake air',-20,100,1,29,'°C'],['battery','Battery',9,16,.1,13.8,'V'],['load','Engine load',0,200,1,30,'%']
];
let stoichAFR=14.7;
const stimInputs=stimDefs.map(([id,label,min,max,step,initial,unit])=>{
 const box=document.createElement('div');box.className='stim-channel';box.id='stim-box-'+id;if(id==='lambda')box.hidden=true;
 const l=document.createElement('label');l.htmlFor='stim-'+id;l.append(document.createTextNode(label));
 const output=document.createElement('output');output.htmlFor=l.htmlFor;l.append(output);
 const input=document.createElement('input');input.type=id==='lambda'?'hidden':'range';input.id=l.htmlFor;
 input.min=min;input.max=max;input.step=step;input.value=initial;
 const display=()=>{const v=Number(input.value).toFixed(id==='lambda'?3:step<1?(step===.01?2:1):0)+(unit?' '+unit:'');if(output.textContent!==v)output.textContent=v;};
 input.addEventListener('input',()=>{stopDrive(false);$('stim-profile').value='manual';driveElapsed=0;if(id==='lambda')stimInputs[3].input.value=String(Number(input.value)*stoichAFR);if(id==='afr'||id==='lambda')syncMixture();display();sendStim();});
 box.append(l,input);
 $('stim-grid').append(box);display();return {input,display};
});
function syncMixture(){stimInputs[4].input.value=String(Number(stimInputs[3].input.value)/stoichAFR);stimInputs[3].display();stimInputs[4].display();}
function setMixtureRange(){const afr=stimInputs[3].input;afr.min=String(Math.floor(stoichAFR*.6*10)/10);afr.max=String(Math.ceil(stoichAFR*1.4*10)/10);}
setMixtureRange();syncMixture();
function applyStoich(n){
 if(!Number.isFinite(n)||n<5||n>20)return;
 const lambda=Number(stimInputs[3].input.value)/stoichAFR;stoichAFR=n;setMixtureRange();stimInputs[3].input.value=String(lambda*stoichAFR);syncMixture();sendStim();
}
function stimPacket(){if(embedded&&externalSimulation)return [externalSimulation.enabled?1:0,...externalSimulation.values];const values=driving&&driveRaw?[...driveRaw]:stimInputs.map(x=>Number(x.input.value));if(driving&&driveRaw)values[3]*=stoichAFR/14.7;values[4]=values[3]/stoichAFR;return [$('stim-enable').checked?1:0,...values];}
let stimSent=0;
const aliases=[['rpm','engineSpeed','RPMValue','engineRpm'],['map','mapValue','manifoldPressure','mapFast','mapSlow','manifoldAbsolutePressure'],['tps','TPSValue','tps1','throttlePosition','throttlePos','pedalPosition'],['afr','AFRValue','afr1','afr2','airFuelRatio'],['lambda','lambda1','lambda2'],['clt','coolant','coolantTemperature','cltValue'],['iat','intake','mat','intakeAirTemperature','iatValue'],['batteryVoltage','VBatt','battery','batt'],['fuelLoad','ignitionLoad','ignLoad','engineLoad','load','veLoad','fuelingLoad']];
const bindingSelects=[];
function updateMixtureVisibility(d){
 const keys=new Set([...d.fields.filter(f=>f.scope==='outputchannels'&&f.codecKnown).map(f=>f.key.toLowerCase()),...(d.calculated||[]).map(f=>f.key.toLowerCase())]);
 const has=i=>!!bindingSelects[i]?.value||aliases[i].some(n=>keys.has(n.toLowerCase()));
 const afr=has(3),lambda=has(4);
 $('stim-box-afr').hidden=!afr;$('stim-box-lambda').hidden=!lambda;
 const l=stimInputs[4].input;l.type=afr?'hidden':'range';l.min=.6;l.max=1.4;l.step=.001;
 
 for(const i of [3,4])bindingSelects[i].parentElement.hidden=!(i===3?afr:lambda);
 syncMixture();
}
function populateBindings(d){
 const fields=d.fields.filter(f=>f.scope==='outputchannels'&&f.kind==='scalar'&&f.codecKnown&&f.offset>=0&&f.offset+f.byteLength<=3072&&/^[A-Za-z_][A-Za-z0-9_.$]{0,58}$/.test(f.key));
 const exact=new Set();for(const key of ['tableeditor','curveeditor'])for(const r of d.sections.get(key)||[]){if(/^[xy]bins$/i.test(r.key)){const name=r.value.split(',')[1]?.trim().replace(/^"|"$/g,'');if(name)exact.add(name);}}
 const ordered=[...fields].sort((a,b)=>Number(exact.has(b.key))-Number(exact.has(a.key))||a.key.localeCompare(b.key));
 $('stim-bindings').replaceChildren();bindingSelects.length=0;
 stimDefs.forEach(([id,label],i)=>{const l=document.createElement('label');l.textContent=label;const select=document.createElement('select');select.setAttribute('aria-label',label+' INI channel');select.add(new Option('Automatic aliases',''));for(const f of ordered)select.add(new Option(f.key+' · '+(f.args[3]||'').replaceAll('"','')+(exact.has(f.key)?' · table axis':''),f.key));const found=aliases[i].map(n=>fields.find(f=>f.key.toLowerCase()===n.toLowerCase())).find(Boolean);if(found)select.value=found.key;select.onchange=()=>{updateMixtureVisibility(d);sendStim();};l.append(select);$('stim-bindings').append(l);bindingSelects.push(select);});
 updateMixtureVisibility(d);
 $('stim-axis-list').textContent=exact.size?'INI table trace channels: '+[...exact].join(', '):'No explicit table-axis channels found in this INI.';
}
function stimBindings(){if(embedded&&externalSimulation&&Array.isArray(externalSimulation.bindings))return externalSimulation.bindings;return bindingSelects.map((s,i)=>({signal:i+1,name:s.value})).filter(x=>x.name);}
let stimInFlight=false,stimPending=null,sharedReadback=[];let lastSharedPublish=0;
function flushStim(){if(!worker||!memory||stimInFlight||!stimPending)return;stimInFlight=true;worker.postMessage(stimPending);stimPending=null;stimSent=performance.now();}
function sendStim(){if(worker&&manifest?.stimProtocol===2){stimPending={type:'stim',values:stimPacket(),bindings:stimBindings(),seq:++stimSequence};flushStim();}publishSharedStim();}function publishSharedStim(){if(!embedded||!embeddedProject||performance.now()-lastSharedPublish<100)return;lastSharedPublish=performance.now();const packet=stimPacket();tellParent('brick-native-stim-state',{enabled:packet[0]===1,values:packet.slice(1),readback:sharedReadback,bindings:stimBindings(),build:engineBuild,stoich:stoichAFR,mode:$('stim-profile').value,playing:driving,elapsed:driveElapsed});}
let mapSerial=0;
function populateMaps(d){const sel=$('map-select');sel.replaceChildren();for(const r of d.sections.get('tableeditor')||[]){if(r.key.toLowerCase()!=='table')continue;const a=r.value.split(',').map(x=>x.trim().replace(/^"|"$/g,''));if(/^[A-Za-z_][A-Za-z0-9_.$]{0,78}$/.test(a[0]))sel.add(new Option(a[2]||a[0],a[0]));}const ve=[...sel.options].find(o=>/^ve table$|^demo ve table$/i.test(o.text));if(ve)sel.value=ve.value;$('table-jump').hidden=!sel.options.length||!manifest.traceProtocol;}
$('map-open').onclick=()=>{if(worker&&memory&&manifest.traceProtocol&&$('map-select').value){worker.postMessage({type:'open-table',id:$('map-select').value,seq:++mapSerial});lower.focus();}};
const fullConsole=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.querySelector('.console').requestFullscreen();}catch(e){report('Fullscreen unavailable: '+e.message);}};$('fullscreen').onclick=fullConsole;$('console-fullscreen').onclick=fullConsole;document.addEventListener('fullscreenchange',()=>{$('fullscreen').textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';$('console-fullscreen').textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen console';});
function showTrace(text){const el=$('native-trace');const [head,x,y]=text.trim().split('\n');const a=head.split(' ');if(a[0]!=='TRACE')return;if(a[1]==='idle'){el.hidden=true;el.dataset.valid='0';return;}if(a.length!==9)return;el.hidden=false;el.dataset.valid=a[1];el.dataset.x=a[5];el.dataset.y=a[6];el.dataset.px=a[7];el.dataset.py=a[8];el.textContent=a[1]==='1'?'Live native cursor: '+x+' '+Number(a[5]).toFixed(1)+' / '+(y||'')+' '+Number(a[6]).toFixed(1):'Native trace waiting: '+(a[2]==='1'&&a[3]==='1'?'unresolved axis channel':'axis data')+' ('+x+' / '+(y||'')+')';}

function showStimAck(text){
 const lines=text.trim().split('\n'),head=lines.shift().split(' ');if(head[0]!=='BST2'||head.length!==4)return;
 const seq=Number(head[1]);if(!Number.isSafeInteger(seq)||seq<stimLastAck)return;stimLastAck=seq;stimAckAt=performance.now();
 const readback=lines.map(line=>{const [i,name,value]=line.split(' ');return {signal:Number(i),name,value:Number(value)};}).filter(x=>x.signal>=1&&x.signal<=9&&Number.isFinite(x.value));
 sharedReadback=readback;publishSharedStim();$('stim-status').textContent=head[2]==='1'?'Native ECU received '+readback.length+' signal groups · frame '+head[3]:'Manual stimulation disabled · frame '+head[3];
 $('stim-status').dataset.ack=String(seq);$('stim-status').dataset.frame=head[3];const snapshot=JSON.stringify(readback);if(snapshot===lastReadback)return;lastReadback=snapshot;const root=$('stim-readback'),nodes=[...root.children];for(let i=0;i<readback.length;i++){const x=readback[i],p=nodes[i]||root.appendChild(document.createElement('div'));p.dataset.channel=x.name;p.dataset.value=String(x.value);const label=x.name+': '+x.value.toFixed(2);if(p.textContent!==label)p.textContent=label;}while(root.children.length>readback.length)root.lastElementChild.remove();
}
setInterval(()=>{if(worker&&memory&&manifest?.stimProtocol===2&&stimSent&&performance.now()-(stimAckAt||stimSent)>3500)$('stim-status').textContent='Native telemetry acknowledgement stalled; input is not confirmed.';},1000);
let driving=false,driveStarted=0,driveElapsed=0,lastDriveTick=0,driveRaw=null,lastDriveDisplay=0;
function setStim(v,display=true){driveRaw=v;if(display){v.forEach((x,i)=>{if(i===4)return;stimInputs[i].input.value=i===3?x*stoichAFR/14.7:x;stimInputs[i].display();});syncMixture();}sendStim();}
function stopDrive(sync=true){if(sync&&driving&&driveRaw){const v=driveRaw;driving=false;setStim(v);}driving=false;driveRaw=null;$('stim-play').textContent='Play drive';$('stim-play').setAttribute('aria-pressed','false');$('stim-clock').textContent='Manual / paused';}
function driveTick(now){
 if(driving&&now-lastDriveTick>=1000/30){
  lastDriveTick=now;driveElapsed=(now-driveStarted)/1000;
  const display=now-lastDriveDisplay>=125;if(display)lastDriveDisplay=now;setStim(drivingSample($('stim-profile').value,driveElapsed),display);
  if(display)$('stim-clock').textContent='Synthetic drive · '+driveElapsed.toFixed(1)+' s';
 }
 requestAnimationFrame(driveTick);
}
requestAnimationFrame(driveTick);setInterval(publishSharedStim,250);if(embedded)new MutationObserver(()=>tellParent('brick-native-trace',{valid:$('native-trace').dataset.valid==='1',text:$('native-trace').textContent})).observe($('native-trace'),{attributes:true,childList:true,characterData:true,subtree:true});
$('stim-profile').onchange=()=>{stopDrive();driveElapsed=0;if($('stim-profile').value!=='manual')setStim(drivingSample($('stim-profile').value,0));};
$('stim-play').onclick=()=>{if(driving){stopDrive();return;}if($('stim-profile').value==='manual')$('stim-profile').value='street';$('stim-enable').checked=true;driveStarted=performance.now()-driveElapsed*1000;lastDriveTick=0;driving=true;$('stim-play').textContent='Pause drive';$('stim-play').setAttribute('aria-pressed','true');setStim(drivingSample($('stim-profile').value,driveElapsed));};
$('stim-enable').onchange=()=>{if(!$('stim-enable').checked)stopDrive();sendStim();};
let engineBuild={...defaultBuild},preferredBoost=defaultBuild.boostPsi;
const buildKeys=['boostPsi','redline','spoolRpm','fullBoostRpm','idleRpm','idleMap','displacement','mass','ambientKpa'];
const buildStorageKey='brick-playground-engine-build-v1',buildDialog=$('build-dialog');
const aspirationNames={na:'N/A',turbo:'Turbo',roots:'Roots / twin-screw',centrifugal:'Centrifugal'};
let savedBuild=false;
function readBuildDraft(){
 const input={aspiration:$('build-aspiration').value};
 for(const key of buildKeys){const el=$('build-'+key);const value=Number(el.value);input[key]=el.value!==''&&Number.isFinite(value)?value:(key==='boostPsi'?preferredBoost:engineBuild[key]);}
 return input;
}
function fuelChoice(value){return ['14.7','14.1','9.8','6.45'].find(x=>Math.abs(Number(x)-value)<.001)||'custom';}
function fillBuildDraft(build,boost,fuel){
 $('build-aspiration').value=build.aspiration;
 for(const key of buildKeys)$('build-'+key).value=key==='boostPsi'?boost:build[key];
 $('stim-stoich').value=fuel;$('build-fuel').value=fuelChoice(fuel);
 renderBuildDraft();
}
function renderBuildDraft(){
 const input=readBuildDraft(),b=normalizeBuild(input);
 const boostLimit=Math.min(28,(300-b.ambientKpa)/6.894757);
 const slider=$('build-boost-slider');slider.max=String(boostLimit);slider.value=String(b.aspiration==='na'?Math.max(0,Math.min(boostLimit,input.boostPsi)):b.boostPsi);
 $('build-boostPsi').max=String(boostLimit);$('build-boost-max').textContent=boostLimit.toFixed(1).replace(/\.0$/,'')+' psi';
 $('build-boost-row').hidden=b.aspiration==='na';$('build-spool-row').hidden=$('build-full-row').hidden=b.aspiration!=='turbo';
 for(const button of document.querySelectorAll('[data-aspiration]'))button.setAttribute('aria-pressed',String(button.dataset.aspiration===b.aspiration));
 $('build-summary').textContent=(b.ambientKpa+b.boostPsi*6.894757).toFixed(0)+' kPa max MAP  /  '+b.redline+' RPM';
}
function showActiveBuild(){
 $('build-active').textContent=aspirationNames[engineBuild.aspiration]+(engineBuild.aspiration==='na'?'':' · '+Number(engineBuild.boostPsi.toFixed(2))+' psi');
}
function persistBuild(){
 savedBuild=true;
 try{localStorage.setItem(buildStorageKey,JSON.stringify({version:1,build:engineBuild,preferredBoost,stoich:stoichAFR}));$('build-storage-status').textContent='Saved on this browser only.';}catch{$('build-storage-status').textContent='Storage unavailable; settings last for this session.';}
}
function commitBuild(persist=true){
 const input=readBuildDraft(),b=normalizeBuild(input),fuel=Number($('stim-stoich').value);
 if(!Number.isFinite(fuel)||fuel<5||fuel>20){$('build-storage-status').textContent='Enter a stoichiometric AFR from 5 to 20.';$('stim-stoich').focus();return false;}
 const changed=JSON.stringify(engineBuild)!==JSON.stringify(b),wasDriving=driving,mode=$('stim-profile').value;
 preferredBoost=Math.max(0,Math.min(28,input.boostPsi));
 engineBuild=configureDrivingBuild(b);
 applyStoich(fuel);
 if(changed){stopDrive(false);driveElapsed=0;if(mode!=='manual'){setStim(drivingSample(mode,0));if(wasDriving){driveStarted=performance.now();lastDriveTick=0;driving=true;$('stim-play').textContent='Pause drive';$('stim-play').setAttribute('aria-pressed','true');}}else setStim(buildPreset(engineBuild,'idle'));}
 showActiveBuild();if(persist)persistBuild();return true;
}
function openBuild(){
 fillBuildDraft(engineBuild,engineBuild.aspiration==='na'?preferredBoost:engineBuild.boostPsi,stoichAFR);
 $('build-storage-status').textContent='Saved on this browser only.';
 reset();if(!buildDialog.open)buildDialog.showModal();
}
function dismissBuild(){
 if(!savedBuild){fillBuildDraft(defaultBuild,defaultBuild.boostPsi,14.7);if(!commitBuild())return;}
 buildDialog.close();
}
$('build-open').onclick=openBuild;$('build-close').onclick=dismissBuild;
buildDialog.addEventListener('cancel',e=>{e.preventDefault();dismissBuild();});
$('build-save').onclick=()=>{if(commitBuild())buildDialog.close();};
$('build-defaults').onclick=()=>{fillBuildDraft(defaultBuild,defaultBuild.boostPsi,14.7);if(commitBuild())buildDialog.close();};
for(const key of buildKeys)$('build-'+key).addEventListener('change',renderBuildDraft);
for(const button of document.querySelectorAll('[data-aspiration]'))button.addEventListener('click',()=>{$('build-aspiration').value=button.dataset.aspiration;renderBuildDraft();});
$('build-boost-slider').addEventListener('input',()=>{$('build-boostPsi').value=$('build-boost-slider').value;renderBuildDraft();});
$('build-aspiration').addEventListener('change',renderBuildDraft);
$('build-fuel').addEventListener('change',()=>{const value=$('build-fuel').value;if(value==='custom'){$('stim-stoich').focus();return;}$('stim-stoich').value=value;});
$('stim-stoich').addEventListener('input',()=>{$('build-fuel').value=fuelChoice(Number($('stim-stoich').value));});
try{const saved=JSON.parse(localStorage.getItem(buildStorageKey)||'null');if(saved?.version===1&&saved.build&&typeof saved.build==='object'){engineBuild=configureDrivingBuild(saved.build);preferredBoost=Number.isFinite(saved.preferredBoost)?Math.max(0,Math.min(28,saved.preferredBoost)):engineBuild.boostPsi;const fuel=Number(saved.stoich);if(Number.isFinite(fuel)&&fuel>=5&&fuel<=20)applyStoich(fuel);savedBuild=true;}}catch{}
fillBuildDraft(engineBuild,engineBuild.aspiration==='na'?preferredBoost:engineBuild.boostPsi,stoichAFR);
showActiveBuild();setStim(buildPreset(engineBuild,'idle'));
if(!savedBuild&&!embedded)openBuild();
for(const id of ['idle','cruise','pull','stop'])$('stim-'+id).onclick=()=>{stopDrive();driveElapsed=0;$('stim-profile').value='manual';$('stim-enable').checked=true;setStim(buildPreset(engineBuild,id));};
$('restart').onclick=()=>{if(embedded)tellParent('brick-native-restart');else location.reload();};start.onclick=boot;
if(embedded){const software=document.querySelector('a[href="?sw=1"]');software?.addEventListener('click',e=>{e.preventDefault();tellParent('brick-native-restart',{software:true});});}
window.addEventListener('message',e=>{
 if(!embedded||e.origin!==location.origin||e.source!==window.parent)return;
 if(e.data?.type==='brick-native-stim-sample'){const s=e.data.state;if(!s||!Array.isArray(s.values)||s.values.length!==9||!s.values.every(Number.isFinite))return;externalSimulation=s;sendStim();return;}
 if(e.data?.type==='brick-native-open-map'){if(worker&&memory&&manifest.traceProtocol&&[...$('map-select').options].some(o=>o.value===e.data.id)){worker.postMessage({type:'open-table',id:e.data.id,seq:++mapSerial});lower.focus();}return;}
 if(e.data?.type==='brick-native-stim-control'){
  const s=e.data.state;if(!s||!Array.isArray(s.values)||s.values.length!==9||!s.values.every(Number.isFinite))return;
  stopDrive(false);if(Number.isFinite(s.stoich)&&s.stoich>=5&&s.stoich<=20)applyStoich(s.stoich);
  if(s.build){engineBuild=configureDrivingBuild(s.build);showActiveBuild();fillBuildDraft(engineBuild,engineBuild.aspiration==='na'?preferredBoost:engineBuild.boostPsi,stoichAFR);}
  $('stim-enable').checked=s.enabled===true;const mode=['street','highway','track'].includes(s.mode)?s.mode:'manual';$('stim-profile').value=mode;
  const raw=s.values.slice();raw[3]*=14.7/stoichAFR;setStim(raw);
  driveElapsed=Number.isFinite(s.elapsed)?Math.max(0,s.elapsed):0;
  if(s.playing&&mode!=='manual'&&s.enabled){driveStarted=performance.now()-driveElapsed*1000;lastDriveTick=0;driving=true;$('stim-play').textContent='Pause drive';$('stim-play').setAttribute('aria-pressed','true');}
  sendStim();return;
 }
 if(e.data?.type!=='brick-native-start'||!manifestReady||worker||start.disabled)return;
 const p=e.data.project;
 if(typeof p?.raw!=='string'||!p.raw){tellParent('brick-native-error',{message:'No valid INI was provided.'});return;}
 embeddedProject=p;if(p.simulation&&Array.isArray(p.simulation.values)&&p.simulation.values.length===9&&p.simulation.values.every(Number.isFinite))externalSimulation=p.simulation;boot();
});
(async()=>{try{const r=await fetch('./manifest.json',{cache:'no-store'});if(!r.ok)throw Error('Build has not been published');manifest=await r.json();if(!manifest.ready||manifest.offlineOnly!==true||manifest.emulatorCommit!=='4e7b35f99338ca0f5be579e2819ca40c32b8d70b')throw Error('Verified build unavailable');start.disabled=false;manifestReady=true;checkIntro();preloadRom();preloadCore();if(crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined')preloadWorker();status.textContent='Ready — '+manifest.sourceCommit.slice(0,8)+' native build.';tellParent('brick-native-ready',{sourceCommit:manifest.sourceCommit,isolated:crossOriginIsolated});if(manifest.stimProtocol!==2){$('stim-status').textContent='Live simulator unavailable in this executable revision.';for(const el of document.querySelectorAll('.engine-stim input,.engine-stim button,.engine-stim select'))el.disabled=true;}}catch(e){status.textContent=e.message;tellParent('brick-native-error',{message:e.message});}})();
