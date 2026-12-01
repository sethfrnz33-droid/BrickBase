import {readMsq,encodeMsq,loadPreview} from '../msq.mjs';
const $=id=>document.getElementById(id),canvas=$('screen'),start=$('demo'),status=$('game-status'),log=$('log'),mode=$('s-status');
const upper=$('upper-screen'),lower=$('lower-screen'),upperCtx=upper.getContext('2d',{alpha:false}),lowerCtx=lower.getContext('2d',{alpha:false});
upperCtx.imageSmoothingEnabled=false;lowerCtx.imageSmoothingEnabled=false;
const off={status:0,seq:4,width:8,height:12,ptr:16,buttons:24,x:28,y:32,touch:36,lx:40,ly:44,frames:48,fps:64,msgseq:72,msg:76,rx:332,ry:336,audioWrite:348,audioRead:352};
const keys={ArrowUp:4,ArrowDown:5,ArrowLeft:6,ArrowRight:7,KeyX:8,KeyZ:0,KeyS:9,KeyA:1,KeyQ:10,KeyW:11,Enter:3,Backspace:2};
const axes={KeyJ:['lx',-1],KeyL:['lx',1],KeyI:['ly',-1],KeyK:['ly',1]};
const padMap={0:0,1:8,2:1,3:9,4:10,5:11,6:12,7:13,8:2,9:3,12:4,13:5,14:6,15:7};
let manifest,worker,memory,base=0,ctx,frameSeq=-1,image,pressed=new Set(),active=new Map(),stick=new Map(),pointer=null,lastMsg=0,lastCount=0,lastProgress=0;
function read(k){return memory?Atomics.load(new Int32Array(memory.buffer),(base+off[k])>>2):0;}
function write(k,v){if(memory)Atomics.store(new Int32Array(memory.buffer),(base+off[k])>>2,v);}
function report(msg){status.textContent=msg;log.textContent=(log.textContent+msg+'\n').slice(-24000);}
function fail(msg){mode.textContent='Error';mode.className='bad';report(msg);$('restart').disabled=false;}
const clamp=v=>Math.max(-1,Math.min(1,v));
function touch(e,down){if(read('status')!==2)return;const r=lower.getBoundingClientRect();const x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));write('x',Math.round((0.1+0.8*x)*65534-32767));write('y',Math.round((0.5+0.5*y)*65534-32767));if(down!==undefined)write('touch',down?1:0);}
lower.addEventListener('pointerdown',e=>{if(pointer!==null||read('status')!==2||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();lower.focus();pointer=e.pointerId;lower.setPointerCapture(pointer);touch(e,true);});
lower.addEventListener('pointermove',e=>{if(e.pointerId===pointer)touch(e);});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])lower.addEventListener(ev,e=>{if(e.pointerId===pointer){write('touch',0);pointer=null;}});
for(const b of document.querySelectorAll('[data-button]')){
 b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);active.set(e.pointerId,Number(b.dataset.button));b.classList.add('pressed');});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,e=>{active.delete(e.pointerId);if(![...active.values()].includes(Number(b.dataset.button)))b.classList.remove('pressed');});
}
for(const el of document.querySelectorAll('[data-stick]')){
 const move=e=>{const r=el.getBoundingClientRect(),x=clamp((e.clientX-r.left)/r.width*2-1),y=clamp((e.clientY-r.top)/r.height*2-1);stick.set(e.pointerId,{side:el.dataset.stick,x,y});el.style.setProperty('--x',x*12+'px');el.style.setProperty('--y',y*12+'px');};
 el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture(e.pointerId);move(e);});
 el.addEventListener('pointermove',e=>{if(stick.has(e.pointerId))move(e);});
 for(const ev of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(ev,e=>{stick.delete(e.pointerId);el.style.removeProperty('--x');el.style.removeProperty('--y');});
}
window.addEventListener('keydown',e=>{if(!worker||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)||(!Object.hasOwn(keys,e.code)&&!Object.hasOwn(axes,e.code)))return;e.preventDefault();pressed.add(e.code);});
window.addEventListener('keyup',e=>pressed.delete(e.code));
function reset(){pressed.clear();active.clear();stick.clear();pointer=null;for(const el of document.querySelectorAll('.pressed'))el.classList.remove('pressed');for(const k of ['buttons','touch','lx','ly','rx','ry'])write(k,0);}
window.addEventListener('blur',reset);document.addEventListener('visibilitychange',()=>{if(document.hidden)reset();});
function frame(now){
 if(!memory)return;
 const st=read('status'),count=read('frames');
 if(st===3){let msg=new Uint8Array(memory.buffer,base+off.msg,256);const end=msg.indexOf(0);fail(new TextDecoder().decode(end>=0?msg.subarray(0,end):msg)||'Native executable failed to load');return;}
 if(st===2){
  let buttons=0,a={lx:0,ly:0,rx:0,ry:0};
  if(!document.hidden){
   for(const code of pressed){if(Object.hasOwn(keys,code))buttons|=1<<keys[code];if(axes[code])a[axes[code][0]]+=axes[code][1];}
   for(const b of active.values())buttons|=1<<b;
   for(const s of stick.values()){const k=s.side==='left'?'l':'r';a[k+'x']=s.x;a[k+'y']=s.y;}
   const pad=Array.from(navigator.getGamepads?.()||[]).find(Boolean);if(pad){for(const [i,b] of Object.entries(padMap))if(pad.buttons[i]?.pressed)buttons|=1<<b;for(const [i,k] of ['lx','ly','rx','ry'].entries())if(Math.abs(pad.axes[i]||0)>.15&&!a[k])a[k]=pad.axes[i];}
  }
  write('buttons',buttons);for(const k of Object.keys(a))write(k,Math.round(clamp(a[k])*32767));
  // The preview is intentionally silent; drain the upstream ring so it never blocks the guest.
  write('audioRead',read('audioWrite'));
  const seq=read('seq');if(seq!==frameSeq){const w=read('width'),h=read('height'),ptr=read('ptr');if(w>0&&h>0&&w*h<=1048576){
   if(ctx&&ptr>0&&ptr+w*h*4<=memory.buffer.byteLength){if(!image||image.width!==w||image.height!==h){canvas.width=w;canvas.height=h;image=new ImageData(w,h);}image.data.set(new Uint8Array(memory.buffer,ptr,w*h*4));ctx.putImageData(image,0,0);}
   // Azahar default layout: 400x240 top, centered 320x240 bottom. Both are exact crops of the native output, not UI recreations.
   const sw=canvas.width,sh=canvas.height;if(sw&&sh){upperCtx.drawImage(canvas,0,0,sw,sh/2,0,0,400,240);lowerCtx.drawImage(canvas,sw/10,sh/2,sw*0.8,sh/2,0,0,320,240);frameSeq=seq;}
  }}
  if(count!==lastCount){lastCount=count;lastProgress=now;mode.textContent='Running';mode.className='good';status.textContent='Native app running locally — use the controls.';}else if(lastProgress&&now-lastProgress>10000){status.textContent='Emulation is slow or stalled. Try software rendering or restart.';}
  $('s-frames').textContent=String(count);$('fps').textContent=new DataView(memory.buffer).getFloat32(base+off.fps,true).toFixed(1)+' fps';
 }
 requestAnimationFrame(frame);
}
async function checkedFile(path,sha){const r=await fetch(path,{cache:'no-store'});if(!r.ok)throw Error('Missing '+path+' (HTTP '+r.status+')');const b=await r.arrayBuffer();if(sha){const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');if(hash!==sha)throw Error('Native executable verification failed');}return b;}
async function boot(){
 if(worker)return;start.disabled=true;report('Loading native emulator and compiled executable…');
 try{
  if(!crossOriginIsolated||typeof SharedArrayBuffer==='undefined')throw Error('This browser or deployment does not support cross-origin-isolated WebAssembly threads.');
  let p={};try{p=JSON.parse(sessionStorage.getItem('brickos-native-preview-v1')||'null')||await loadPreview()||{};}catch{}
  const selected=$('brick-ini').files[0];if(selected){if(selected.size>2097152)throw Error('INI exceeds 2 MiB');p={raw:await selected.text()};}
  const tune=$('brick-msq').files[0];if(tune)p.msq=await readMsq(tune);
  if(!p.raw){const r=await fetch('../sample.ini');if(!r.ok)throw Error('Sample INI unavailable');p={...p,raw:await r.text(),demo:true};}
  if(typeof p.raw!=='string'||new TextEncoder().encode(p.raw).length>2097152)throw Error('Invalid INI');
  let bytes=null,pages=[];try{const {buildTsDefinition,parseTsReplayFixture}=await import('../browser/core.mjs');const d=buildTsDefinition(p.raw,p.flags||{}),n=d.protocol.outputSize;if(Number.isSafeInteger(n)&&n>0&&n<=3072&&!Object.keys(p.flags||{}).length){if(p.fixture){const c=parseTsReplayFixture(p.fixture);if(c.signature===d.protocol.signature&&c.output.length===n){bytes=new Uint8Array(c.output);let total=0;for(const [page,data] of c.pages){if(page>=1&&page<=64&&data.length<=2097152&&total+data.length<=4194304){pages.push({page,data:new Uint8Array(data)});total+=data.length;}}}}else{bytes=null; /* native ECU model generates live values from INI fields */}}}catch{}
  if(p.msq){if(manifest.sourceCommit==='a7cf6a066930d63050245720fde56eb7d0f9a5d2')throw Error('The MSQ-capable simulator has not been deployed yet');if(Object.keys(p.flags||{}).length)throw Error('Native MSQ preview does not yet support project flag overrides');const result=encodeMsq(p.raw,p.flags||{},p.msq,{native:true});if(!result.imported)throw Error('No MSQ constants could be mapped to the native INI');pages=[...result.pages].map(([page,data])=>({page,data}));$('tune-status').textContent=p.msq.name+' — '+result.imported+' / '+result.total+' imported, '+Object.keys(result.errors).length+' unresolved; '+result.missing.length+' INI fields not imported.';}
  const rom=await checkedFile('./homebrew/BrickTunerSuite.3dsx',manifest.guestSha256);if(new TextDecoder().decode(new Uint8Array(rom,0,4))!=='3DSX')throw Error('Invalid guest executable');
  const sw=new URLSearchParams(location.search).has('sw')||!canvas.transferControlToOffscreen;let target=null;if(!sw){try{target=canvas.transferControlToOffscreen();}catch{}}
  if(!target)ctx=canvas.getContext('2d',{willReadFrequently:true});
  worker=new Worker('./native-worker.js?v=3',{type:'module'});
  worker.onerror=e=>fail('Emulator worker failed: '+e.message);
  worker.onmessage=({data})=>{if(data.type==='error')fail(data.message);else if(data.type==='log'){log.textContent=(log.textContent+data.line+'\n').slice(-24000);}else if(data.type==='ready'){if(data.size!==360){fail('Incompatible emulator shared-memory ABI');return;}memory=data.memory;base=data.base;lastProgress=performance.now();requestAnimationFrame(frame);}};
  worker.postMessage({type:'boot',rom,ini:p.raw,bytes,pages,canvas:target},target?[rom,target]:[rom]);$('restart').disabled=false;lower.focus();
 }catch(e){fail(String(e.message||e));if(!worker)start.disabled=false;}
}
$('restart').onclick=()=>location.reload();start.onclick=boot;
(async()=>{try{const r=await fetch('./manifest.json',{cache:'no-store'});if(!r.ok)throw Error('Build has not been published');manifest=await r.json();if(!manifest.ready||manifest.offlineOnly!==true||manifest.emulatorCommit!=='4e7b35f99338ca0f5be579e2819ca40c32b8d70b')throw Error('Verified build unavailable');start.disabled=false;status.textContent='Ready — '+manifest.sourceCommit.slice(0,8)+' native build.';}catch(e){status.textContent=e.message;}})();
