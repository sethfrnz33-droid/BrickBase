// Offline-only ECU model. Never opens a socket or forwards a command to hardware.
import {parseIni,iniCommandCatalog,putValue,pageId} from '../../../browser/core.mjs';
const enc=new TextEncoder(),dec=new TextDecoder();
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const json=x=>({type:'application/json',body:enc.encode(JSON.stringify(x))});
const bytes=(type,body)=>({type,body});
const norm=s=>String(s).toLowerCase().replace(/[^a-z0-9]/g,'');
export class BrickPreviewEcu{
 static async create(project,notify=()=>{}){
  const model=new BrickPreviewEcu(project,notify);
  model.hash=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',model.raw)));
  return model;
 }
 constructor(project,notify){
  this.raw=enc.encode(project.raw);this.def=parseIni(project.raw);
  if(!this.def.signature)throw Error('INI lacks an unambiguous ECU signature');
  this.commands=iniCommandCatalog(project.raw).byName;
  this.notify=notify;this.activeOutput=null;this.outputUntil=0;this.seq=0;this.cached=true;this.last='Waiting for DSi traffic';this.rev=0;
  this.pages=new Map();this.unmappedPages=[];this.fixture=project.fixture?.signature===this.def.signature?project.fixture:null;
  this.def.pageSizes.forEach((n,i)=>{if(Number.isInteger(n)&&n>0&&n<=65536){const source=this.fixture?.pages?.get?.(i+1);try{const id=pageId(this.def,i+1);if(this.pages.has(id))throw Error('Ambiguous page ID');this.pages.set(id,source?.length===n?new Uint8Array(source):new Uint8Array(n));}catch{this.unmappedPages.push(i+1);}}});
  this.output=new Uint8Array(Math.max(4,Math.min(65536,this.def.outputSize||4096)));
  if(project.fixture?.signature===this.def.signature&&project.fixture.output?.length===this.output.length)this.output.set(project.fixture.output);
  this.updateStim(project.stim);
 }
 updateStim(stim){
  if(!stim?.enabled||!Array.isArray(stim.values)){this.rpm=null;if(this.activeOutput)this.clearOutput('Stopped: simulator disabled');return;}this.rpm=Number(stim.values[0]);if(!Number.isFinite(this.rpm))this.rpm=null;
  if(this.rpm!==0&&this.activeOutput)this.clearOutput('Stopped: simulated engine RPM changed');
  for(let i=0;i<stim.values.length;i++){
   const aliases=[stim.bindings?.[i],...(stim.aliases?.[i]||[])].filter(Boolean).map(norm);
   for(const f of this.def.channels.filter(f=>aliases.includes(norm(f.name))&&f.kind==='scalar'&&f.scale&&f.translate!==null)){
    try{putValue(this.output,{...f,editable:true},0,Number(stim.values[i]),this.def.endianness);}catch{}
   }
  }
 }
 status(){return {simulated:true,brick_os_build:'WEB-SIM-ONLY',ecu_session_connected:true,ecu_connected:true,ecu_signature:this.def.signature,ini_matches_ecu:this.cached,ini_cached:this.cached,ini_size:this.cached?this.raw.length:0,ini_sha256:this.cached?this.hash:'',ini_storage_available:true,ini_cache_busy:false,boot_counter:1,usb_disconnects:0,usb_epoch:0,cal_revision:this.rev,ts_cal_revision:0,write_armed:false,ts_pc_writer_active:false,ts_pc_writer_waiting:false,live_push_v1:false,bench_interlock_revision:'GPIO8_HIGH_ISOLATED_R2',bench_ram_isolated:true,harness_disconnected:true,output_test_active:!!this.activeOutput,rpm:this.rpm??-1};}
 live(length){const n=Math.max(4,Math.min(65535,Number(length)||this.output.length));const b=new Uint8Array(16+n);b.set(enc.encode('BLV1'));const d=new DataView(b.buffer);d.setUint32(4,++this.seq,true);d.setUint16(12,n,true);b.set(this.output.subarray(0,n),16);return b;}
 event(message){this.last=message;this.notify(message);}
 clearOutput(message){this.activeOutput=null;this.outputUntil=0;this.event('SIMULATED — '+message);}
 showOutput(name,label){
  if(name==='cmd_test_cancel'){this.clearOutput('Output test cancelled');return;}
  if(!name.startsWith('cmd_test_')){this.event('SIMULATED command acknowledged: '+label);return;}
  this.activeOutput=name;this.outputUntil=Date.now()+3000;const expiry=this.outputUntil;
  this.event('SIMULATED OUTPUT ACTIVE: '+label+' (visual preview, 3 seconds)');
  setTimeout(()=>{if(this.outputUntil===expiry)this.clearOutput('Output test complete: '+label);},3000);
 }
 route(rawRequest){
  const req=dec.decode(rawRequest),end=req.indexOf('\r\n\r\n'),[method,target]=(req.split('\r\n')[0]||'').split(' ');
  let url;try{url=new URL(target,'http://192.168.4.1');}catch{return this.wrap(400,json({ok:false,error:'Bad request'}));}
  let body={};try{if(end>=0&&req.slice(end+4))body=JSON.parse(req.slice(end+4));}catch{}
  const path=url.pathname,reply=(data,status=200)=>this.wrap(status,data),reject=message=>reply(json({ok:false,error:message,simulated:true}),409);
  if(method==='GET'&&path==='/api/status')return reply(json(this.status()));
  if(method==='GET'&&path==='/api/live')return reply(bytes('application/octet-stream',this.live(url.searchParams.get('length'))));
  if(method==='GET'&&path==='/api/ini/file')return this.cached?reply(bytes('application/octet-stream',this.raw)):reject('Simulated INI cleared');
  if(method==='DELETE'&&path==='/api/ini/file'){this.cached=false;return reply(json({ok:true,simulated:true}));}
  if(method==='GET'&&path==='/api/ts/inspect'){
   const name=url.searchParams.get('name'),c=this.commands.get(name),valid=!!(this.cached&&c?.resolution.ok&&c.buttons.length);
   return reply(json({ok:true,name,mode:'INSPECTION_ONLY',declared_in_ini:!!c?.definitions,shown_as_button:!!c?.buttons.length,ecu_command_sent:false,execution_route:valid?'INI_EXECUTE':'INSPECTION_ONLY',condition_state:'enabled',plan_parsed:!!c?.resolution.ok,plan_steps:c?.resolution.count||0,plan_parameters:0,plan_conditions:0,simulated:true}));
  }
  if(method==='POST'&&path==='/api/ts/execute'){
   const c=this.commands.get(body.name);
   if(this.activeOutput&&body.name!=='cmd_test_cancel')return reject('Simulated output test already active');
   if(!this.cached||body.signature!==this.def.signature||body.revision!==this.hash||body.usb_epoch!==0||body.confirm!=='INI_COMMAND_CONFIRMED'||!c?.resolution.ok||!c.buttons.length)return reject('Invalid simulated command identity');
   if(this.rpm!==0&&body.name!=='cmd_test_cancel')return reject('Set shared simulator RPM to zero before running a command');
   const count=c.resolution.count,label=c.buttons[0].label||body.name;
   this.showOutput(body.name,label);
   return reply(json({ok:true,simulated:true,mode:'INI_EXECUTE',lifecycle:'complete',command_acknowledged:true,attempted:count,completed:count,value:'Simulated: '+label}));
  }
  if(method==='POST'&&path==='/api/ts'){
   const args=typeof body.args==='string'&&/^(?:[0-9a-f]{2})*$/i.test(body.args)?Uint8Array.from(body.args.match(/../g)||[],x=>parseInt(x,16)):new Uint8Array();
   const d=new DataView(args.buffer);
   if(body.cmd==='S')return reply(json({status:0,hex:hex(enc.encode(this.def.signature)),simulated:true}));
   if(body.cmd==='O')return reply(json({status:0,hex:hex(this.output),simulated:true}));
   if(body.cmd==='R'&&args.length===6){const p=this.pages.get(d.getUint16(0,true)),o=d.getUint16(2,true),n=d.getUint16(4,true);if(p&&n&&o+n<=p.length)return reply(json({status:0,hex:hex(p.subarray(o,o+n)),usb_epoch:0,cal_revision:this.rev,ts_cal_revision:0,simulated:true}));}
   return reject('Unsupported simulated protocol request');
  }
  return reply(json({ok:false,error:'Offline endpoint not implemented',simulated:true}),404);
 }
 wrap(status,data){const headers=enc.encode('HTTP/1.1 '+status+' '+(status===200?'OK':'Error')+'\r\nContent-Type: '+data.type+'\r\nContent-Length: '+data.body.length+'\r\nConnection: close\r\n\r\n');const out=new Uint8Array(headers.length+data.body.length);out.set(headers);out.set(data.body,headers.length);return out;}
}
