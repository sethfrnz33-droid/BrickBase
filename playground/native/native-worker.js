// Minimal isolated frontend for the upstream GPL Azahar WASM runtime.
import createGaemboy3DS from './gaemboy3ds.js';
let started=false,runtime=null,pendingStim=null,pendingBindings=[],pendingSeq=0,lastAck='',lastBindings=null,lastTrace='';
const stimPath='/gaemboy/3ds/saves/Azahar/sdmc/BrickECU/website-stim.bin';
function stimWrite(FS,values,bindings,seq){if(!Array.isArray(values)||values.length!==10||!values.every(Number.isFinite))return;const data=new Uint8Array(48);data.set([66,83,84,50]);const dv=new DataView(data.buffer);values.forEach((v,i)=>dv.setFloat32(4+i*4,v,true));dv.setUint32(44,seq>>>0,true);const bindingText=(bindings||[]).filter(x=>Number.isInteger(x.signal)&&x.signal>=1&&x.signal<=9&&/^[A-Za-z_][A-Za-z0-9_.$]{0,58}$/.test(x.name)).map(x=>x.signal+'='+x.name).join('\n')+'\n';if(bindingText!==lastBindings){FS.writeFile(stimPath.replace('website-stim.bin','website-bindings.txt'),bindingText);lastBindings=bindingText;}FS.writeFile(stimPath,data);}
function mkdir(FS,path){let cur='';for(const part of path.split('/').filter(Boolean)){cur+='/'+part;if(!FS.analyzePath(cur).exists)FS.mkdir(cur);}}
self.onmessage=async({data})=>{
 if(data.type==='open-table'){if(runtime&&Number.isSafeInteger(data.seq)&&/^[A-Za-z_][A-Za-z0-9_.$]{0,78}$/.test(data.id))runtime.FS.writeFile(stimPath.replace('website-stim.bin','website-open-table.txt'),data.seq+' '+data.id+'\n');return;}
 if(data.type==='stim'){pendingStim=data.values;pendingBindings=data.bindings;pendingSeq=data.seq;if(runtime){stimWrite(runtime.FS,pendingStim,pendingBindings,pendingSeq);self.postMessage({type:'stim-written',seq:pendingSeq});}return;}if(started||data.type!=='boot')return;started=true;pendingStim=data.stim;pendingBindings=data.bindings;pendingSeq=data.seq;
 try{
  if(!(data.rom instanceof ArrayBuffer)||typeof data.ini!=='string'||new TextEncoder().encode(data.ini).length>2097152)throw Error('Invalid preview data');
  const cpu=[50,75,100].includes(data.cpu)?data.cpu:100;const args=['/rom/BrickTunerSuite.3dsx','--opt=citra_cpu_clock_percentage='+cpu,'--opt=citra_is_new_3ds=disabled'];if(!data.canvas)args.push('--sw');else args.push('--opt=citra_resolution_factor='+(data.scale===2?2:1));
  let lines=0;
  const log=line=>{if(lines++<500)self.postMessage({type:'log',line:String(line).slice(0,500)});};
  const m=await createGaemboy3DS({
   canvas:data.canvas||undefined,arguments:args,locateFile:path=>new URL(path,import.meta.url).href,print:log,printErr:log,
   preRun:[m=>{
    const FS=m.FS;mkdir(FS,'/rom');FS.writeFile('/rom/BrickTunerSuite.3dsx',new Uint8Array(data.rom));
    const sd='/gaemboy/3ds/saves/Azahar/sdmc';mkdir(FS,sd+'/BrickECU');mkdir(FS,sd+'/3ds');
    FS.writeFile(sd+'/3ds/dspfirm.cdc',new Uint8Array(1024));
    FS.writeFile(sd+'/BrickECU/ecu.ini',data.ini);stimWrite(FS,pendingStim,pendingBindings,pendingSeq);
    let total=0;for(const p of data.pages||[]){if(Number.isInteger(p.page)&&p.page>=1&&p.page<=64&&p.data instanceof Uint8Array&&p.data.length<=2097152&&total+p.data.length<=4194304){FS.writeFile(sd+'/BrickECU/website-page-'+p.page+'.bin',p.data);total+=p.data.length;}}
    if(data.bytes instanceof Uint8Array&&data.bytes.length&&data.bytes.length<=3072)FS.writeFile(sd+'/BrickECU/website-live.bin',data.bytes);
   }]
  });
  runtime=m;stimWrite(m.FS,pendingStim,pendingBindings,pendingSeq);setInterval(()=>{try{const ack=m.FS.readFile(stimPath.replace('website-stim.bin','website-stim-ack.txt'),{encoding:'utf8'});if(ack!==lastAck&&/^BST2 \d+ [01] \d+\n/.test(ack)){lastAck=ack;self.postMessage({type:'stim-ack',ack});}}catch{}},50);setInterval(()=>{try{const trace=m.FS.readFile(stimPath.replace('website-stim.bin','website-trace.txt'),{encoding:'utf8'});if(trace!==lastTrace&&trace.startsWith('TRACE ')){lastTrace=trace;self.postMessage({type:'trace',trace});}}catch{}},150);self.postMessage({type:'ready',memory:m.wasmMemory,base:m._gb3ds_state(),size:m._gb3ds_state_size()});
 }catch(e){self.postMessage({type:'error',message:String(e.message||e)});}
};
