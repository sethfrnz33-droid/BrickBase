// Minimal isolated frontend for the upstream GPL Azahar WASM runtime.
import createGaemboy3DS from './gaemboy3ds.js';
let started=false;
function mkdir(FS,path){let cur='';for(const part of path.split('/').filter(Boolean)){cur+='/'+part;if(!FS.analyzePath(cur).exists)FS.mkdir(cur);}}
self.onmessage=async({data})=>{
 if(started||data.type!=='boot')return;started=true;
 try{
  if(!(data.rom instanceof ArrayBuffer)||typeof data.ini!=='string'||new TextEncoder().encode(data.ini).length>2097152)throw Error('Invalid preview data');
  const args=['/rom/BrickTunerSuite.3dsx'];if(!data.canvas)args.push('--sw');
  let lines=0;
  const log=line=>{if(lines++<500)self.postMessage({type:'log',line:String(line).slice(0,500)});};
  const m=await createGaemboy3DS({
   canvas:data.canvas||undefined,arguments:args,locateFile:path=>new URL(path,import.meta.url).href,print:log,printErr:log,
   preRun:[m=>{
    const FS=m.FS;mkdir(FS,'/rom');FS.writeFile('/rom/BrickTunerSuite.3dsx',new Uint8Array(data.rom));
    const sd='/gaemboy/3ds/saves/Azahar/sdmc';mkdir(FS,sd+'/BrickECU');mkdir(FS,sd+'/3ds');
    FS.writeFile(sd+'/3ds/dspfirm.cdc',new Uint8Array(1024));
    FS.writeFile(sd+'/BrickECU/ecu.ini',data.ini);
    let total=0;for(const p of data.pages||[]){if(Number.isInteger(p.page)&&p.page>=1&&p.page<=64&&p.data instanceof Uint8Array&&p.data.length<=2097152&&total+p.data.length<=4194304){FS.writeFile(sd+'/BrickECU/website-page-'+p.page+'.bin',p.data);total+=p.data.length;}}
    if(data.bytes instanceof Uint8Array&&data.bytes.length&&data.bytes.length<=3072)FS.writeFile(sd+'/BrickECU/website-live.bin',data.bytes);
   }]
  });
  self.postMessage({type:'ready',memory:m.wasmMemory,base:m._gb3ds_state(),size:m._gb3ds_state_size()});
 }catch(e){self.postMessage({type:'error',message:String(e.message||e)});}
};
