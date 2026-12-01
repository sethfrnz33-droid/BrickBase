import {buildTsDefinition,TYPES,compileTsExpression,evaluateTsExpression} from './browser/core.mjs';
const MAX=4*1024*1024;
const unquote=s=>String(s??'').trim().replace(/^"([\s\S]*)"$/,'$1');
export async function readMsq(file){
 if(!file||file.size<40||file.size>MAX)throw Error('MSQ must be between 40 bytes and 4 MiB');
 const bytes=await file.arrayBuffer(),head=new TextDecoder().decode(bytes.slice(0,256));
 const bom=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
 const charset=bom[0]===255&&bom[1]===254?'utf-16le':bom[0]===254&&bom[1]===255?'utf-16be':/encoding\s*=\s*["'](ISO-8859-1|windows-1252)["']/i.test(head)?'windows-1252':'utf-8';
 return parseMsq(new TextDecoder(charset).decode(bytes),file.name);
}
export function parseMsq(xml,name='Tune.msq'){
 if(typeof xml!=='string'||xml.length>MAX||/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))throw Error('Unsupported MSQ XML');
 const d=new DOMParser().parseFromString(xml,'application/xml');
 if(d.getElementsByTagName('parsererror').length||d.documentElement.localName!=='msq')throw Error('Invalid MSQ XML');
 const elements=tag=>Array.from(d.getElementsByTagNameNS('*',tag));
 const versions=elements('versionInfo'),signature=versions[0]?.getAttribute('signature');
 if(versions.length!==1||!signature)throw Error('MSQ firmware signature missing');
 const constants=elements('constant');if(!constants.length||constants.length>40000)throw Error('No supported MSQ constants or too many');
 return {name,signature,constants:constants.map(e=>{
  if(e.children.length)throw Error('Nested MSQ constant is unsupported');
  const key=e.getAttribute('name');if(!key)throw Error('Unnamed MSQ constant');
  return {key,text:e.textContent.trim(),units:e.getAttribute('units'),rows:e.getAttribute('rows'),cols:e.getAttribute('cols')};
 })};
}
const numeric=s=>{if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s)||!Number.isFinite(Number(s)))throw Error('Not a finite numeric value');return Number(s);};
const writers={U08:['setUint8',0,255],S08:['setInt8',-128,127],U16:['setUint16',0,65535],S16:['setInt16',-32768,32767],U32:['setUint32',0,4294967295],S32:['setInt32',-2147483648,2147483647],F32:['setFloat32'],F64:['setFloat64']};
export function encodeMsq(raw,flags,msq,{native=false}={}){
 const d=buildTsDefinition(raw,flags||{});
 if(!d.selected.valid||!d.protocol.signature||msq.signature!==d.protocol.signature)throw Error('MSQ firmware signature differs from selected INI');
 const endian=unquote(d.protocol.endianness).toLowerCase();if(!['little','big'].includes(endian))throw Error('INI byte order unresolved');
 const little=endian==='little',fields=d.fields.filter(f=>f.scope==='constants'),byName=new Map(),counts=new Map(),values=Object.create(null),errors=Object.create(null),pages=new Map(),masks=new Map();
 for(const f of fields){if(!byName.has(f.key))byName.set(f.key,[]);byName.get(f.key).push(f);}
 for(const c of msq.constants)counts.set(c.key,(counts.get(c.key)||0)+1);
 let total=0;const pending=new Map(msq.constants.map(c=>[c.key,c]));
 const context=Object.create(null);
 const conversion=s=>{const x=evaluateTsExpression(compileTsExpression(s),context);if(typeof x!=='number'||!Number.isFinite(x))throw Error('Unresolved numeric conversion');return x;};
 function pageFor(f){const n=d.protocol.pageSizes[f.page-1];if(!Number.isSafeInteger(n)||n<1||n>2097152||f.page>64||f.page<1||!f.codecKnown||f.offset+f.byteLength>n)throw Error('Unresolved or out-of-bounds INI layout');
  if(!pages.has(f.page)){if(total+n>MAX)throw Error('Calibration page memory limit');total+=n;pages.set(f.page,new Uint8Array(n));masks.set(f.page,new Uint8Array(n));}return pages.get(f.page);}
 let changed=true;
 while(changed&&pending.size){changed=false;
 for(const [key,c] of pending){try{
  const matches=byName.get(key)||[];if(counts.get(key)!==1||matches.length!==1)throw Error(matches.length?'Ambiguous constant name':'Not defined in active INI');
  const f=matches[0],type=f.type?.toUpperCase(),width=TYPES[type],writer=writers[type];if(!width||!writer)throw Error('Unsupported constant type');
  const p=pageFor(f),mask=masks.get(f.page),tmp=p.slice(f.offset,f.offset+f.byteLength),bitsMask=new Uint8Array(f.byteLength),dv=new DataView(tmp.buffer);
  let value;
  if(f.kind==='bits'){
   if(!/^U(?:08|16|32)$/.test(type))throw Error('Unsupported bit storage');
   const b=f.args[3]?.match(/^\[\s*(\d+)\s*(?::\s*(\d+))?\s*(?:\+\s*(\d+))?\s*\]$/);
   if(!b)throw Error('Unresolved bit range');
   const lo=+b[1],hi=+(b[2]??b[1]),bias=+(b[3]||0);if(lo>hi||hi>=width*8)throw Error('Invalid bit range');
   const labels=f.args.slice(4).map(unquote),label=unquote(c.text),index=labels.indexOf(label);
   if(index>=0&&labels.lastIndexOf(label)!==index)throw Error('Ambiguous option label');
   const rawBit=index>=0?index:numeric(label)-bias;if(!Number.isInteger(rawBit)||rawBit<0||rawBit>=2**(hi-lo+1))throw Error('Unknown option or bit value');
   let previous=0n;for(let j=0;j<width;j++)previous|=BigInt(tmp[little?j:width-1-j])<<BigInt(j*8);
   const bm=((1n<<BigInt(hi-lo+1))-1n)<<BigInt(lo),next=(previous&~bm)|(BigInt(rawBit)<<BigInt(lo));
   for(let j=0;j<width;j++){const k=little?j:width-1-j;tmp[k]=Number((next>>BigInt(j*8))&255n);bitsMask[k]=Number((bm>>BigInt(j*8))&255n);}
   value=index>=0?label:rawBit+bias;context[key]=rawBit+bias;
  }else if(f.kind==='scalar'||f.kind==='array'){
   const pos=f.kind==='array'?4:3,scale=conversion(f.args[pos+1]),offset=conversion(f.args[pos+2]);if(scale===0)throw Error('Zero scale');
   const unit=unquote(f.args[pos]);if(c.units&&unit&&!unit.startsWith('{')&&c.units!==unit)throw Error('MSQ/INI unit mismatch');
   const tokens=c.text.split(/[\s,]+/).filter(Boolean),count=f.byteLength/width;
   if(tokens.length!==count)throw Error('MSQ value count differs from INI shape');
   if(f.kind==='array'){
    const shape=f.args[3].match(/^\[\s*(\d+)\s*(?:x\s*(\d+))?\s*\]$/i);if(!shape)throw Error('Array shape unresolved');
    if(c.rows&&c.cols&&shape[2]&&(+c.rows!==+shape[2]||+c.cols!==+shape[1]))throw Error('MSQ table dimensions differ from INI');
   }
   const vals=tokens.map(numeric);
   for(let j=0;j<vals.length;j++){
    // The R70 native guest displays raw*scale+translate; TS replay uses (raw+translate)*scale.
    // Encode separately so both previews display the saved engineering values.
    let n=native?(vals[j]-offset)/scale:vals[j]/scale-offset;
    if(writer.length>1){n=Math.round(n);if(n<writer[1]||n>writer[2])throw Error('Value exceeds storage range');}
    if(!Number.isFinite(n)||type==='F32'&&!Number.isFinite(Math.fround(n)))throw Error('Value exceeds storage range');
    dv[writer[0]](j*width,n,little);
   }
   bitsMask.fill(255);value=f.kind==='scalar'?vals[0]:vals;
   if(f.kind==='scalar')context[key]=value;
  }else throw Error('Unsupported constant class');
  for(let j=0;j<tmp.length;j++)if(((p[f.offset+j]^tmp[j])&mask[f.offset+j]&bitsMask[j])!==0)throw Error('Conflicting overlapping INI fields');
  for(let j=0;j<tmp.length;j++){p[f.offset+j]=(p[f.offset+j]&~bitsMask[j])|(tmp[j]&bitsMask[j]);mask[f.offset+j]|=bitsMask[j];}
  values[key]=value;delete errors[key];pending.delete(key);changed=true;
 }catch(e){errors[key]=String(e.message||e);delete context[key];}}}
 // Never represent untouched pages as successfully imported.
 for(const [page,mask] of masks)if(!mask.some(Boolean))pages.delete(page);
 return {pages,values,errors,imported:Object.keys(values).length,total:msq.constants.length,missing:fields.filter(f=>!Object.hasOwn(values,f.key)).map(f=>f.key)};
}
export function asFixture(signature,pages,output){
 const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
 return JSON.stringify({signature,pages:Object.fromEntries([...pages].map(([p,b])=>[p,hex(b)])),output:hex(output)});
}
function openStore(){return new Promise((resolve,reject)=>{const r=indexedDB.open('brickos-preview-local',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export async function storePreview(payload){const db=await openStore();try{await new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(payload,'launch');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
export async function loadPreview(){const db=await openStore();try{return await new Promise((resolve,reject)=>{const r=db.transaction('data','readonly').objectStore('data').get('launch');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}}
