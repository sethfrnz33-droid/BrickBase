import {buildTsDefinition,summarizeTsDefinition,auditTsExpressions,createTsReplayEvaluator,parseTsReplayFixture,replayTsSnapshot,parseIni,tunerStructure} from './browser/core.mjs';
import {encodeMsq,asFixture} from './msq.mjs';
export function analyzeDefinition({raw,flags={},fixture=null,demo=false,msq=null}){
 const def=buildTsDefinition(raw,flags),summary=summarizeTsDefinition(raw,flags),expr=auditTsExpressions(raw,flags),legacy=parseIni(raw);
 const size=def.protocol.outputSize;let replay=null,calibration=null,msqReport=null,msqFixture=null,error='',mode='Synthetic zero-byte sample';
 try{
  if(!def.protocol.identity.valid)throw Error(def.protocol.identity.reason);
  if(msq){
   const imported=encodeMsq(raw,flags,msq);msqReport={name:msq.name,imported:imported.imported,total:imported.total,values:imported.values,errors:imported.errors,missing:imported.missing};
   let output=null;if(fixture){const c=parseTsReplayFixture(fixture);if(c.signature!==def.protocol.signature)throw Error('Capture signature differs from INI');output=c.output;}
   else if(Number.isSafeInteger(size)&&size>0&&size<=1048576)output=new Uint8Array(size);
   if(output){const r=replayTsSnapshot(raw,flags,imported.pages,output);replay=r.telemetry;calibration=r.calibration;mode=fixture?'MSQ tune + matching telemetry capture':'MSQ tune + synthetic telemetry';msqFixture=asFixture(def.protocol.signature,imported.pages,output);}
  }else if(fixture){const capture=parseTsReplayFixture(fixture);if(capture.signature!==def.protocol.signature)throw Error('Capture signature differs from INI');const r=replayTsSnapshot(raw,flags,capture.pages,capture.output);replay=r.telemetry;calibration=r.calibration;mode='User-provided capture';}
  else if(Number.isSafeInteger(size)&&size>0&&size<=1048576){const bytes=new Uint8Array(size);if(demo&&size===12){const d=new DataView(bytes.buffer);[2450,480,1420,184,870,290].forEach((v,i)=>d.setUint16(i*2,v,true));mode='Built-in synthetic sample';}replay=createTsReplayEvaluator(raw,flags).replay(bytes);}
  else error='No bounded output block size.';
 }catch(e){error=String(e.message||e);if(msq&&def.protocol.identity.valid&&Number.isSafeInteger(size)&&size>0&&size<=1048576&&!fixture){try{replay=createTsReplayEvaluator(raw,flags).replay(new Uint8Array(size));mode='Synthetic telemetry (tune import incomplete)';}catch{}}}
 const values=Object.fromEntries(replay?Object.entries(replay.values).filter(([k])=>!Object.hasOwn(replay.directErrors,k)&&!Object.hasOwn(replay.formulaErrors,k)):[]);
 const tables=tunerStructure(raw).tables.map(x=>({id:x.id,label:x.label||x.title||x.id}));
 return {summary,constantNames:def.fields.filter(f=>f.scope==='constants').map(f=>f.key),msq:msqReport,msqFixture,counts:def.featureCounts,expr,legacy:{fields:legacy.cal.length,channels:legacy.channels.length},replay:replay?{direct:replay.decodedCount,total:replay.directCount,formulaResolved:def.calculated.filter(x=>Object.hasOwn(values,x.key)).length,formulaTotal:def.calculated.length,directErrors:Object.entries(replay.directErrors),formulaErrors:Object.entries(replay.formulaErrors),mode}:null,calibration:calibration?{decoded:calibration.decodedCount,total:calibration.constantCount}:null,values,channels:def.fields.filter(x=>x.scope==='outputchannels').map(x=>({name:x.key,units:x.args?.[3]||''})),tables,error};
}
if(typeof self!=='undefined')self.onmessage=({data})=>{try{self.postMessage({ok:true,...analyzeDefinition(data)});}catch(e){self.postMessage({ok:false,error:String(e.message||e)});}};
