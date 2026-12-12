/* BrickOS rusEFI definition and calibration codec. No external dependencies.
 * Numeric expressions in generated INI files are evaluated by a small arithmetic
 * parser, never eval(), Function(), or browser JavaScript execution.
 */
export const TYPES = {U08:1,S08:1,U16:2,S16:2,U32:4,S32:4,F32:4,F64:8};
export function splitArgs(s) {
  const out=[];let cur='',depth=0,quote=false,escape=false;
  for(const c of s){
    if(c==='"'&&!escape) quote=!quote;
    if(!quote){if('[{('.includes(c))depth++;if(']})'.includes(c))depth=Math.max(0,depth-1);}
    if(c===','&&!quote&&!depth){out.push(cur.trim());cur='';continue}
    cur+=c;escape=c==='\\'&&!escape;if(c!=='\\')escape=false;
  }
  out.push(cur.trim());return out;
}
function stripComment(s){let quote=false,escape=false;for(let i=0;i<s.length;i++){
  const c=s[i];if(c==='"'&&!escape)quote=!quote;
  if(c===';'&&!quote)return s.slice(0,i).trim();escape=c==='\\'&&!escape;if(c!=='\\')escape=false;
}return s.trim()}
function clean(s){return String(s||'').trim().replace(/^"|"$/g,'').trim()}
export function mathValue(input,macros={}) {
  if(input===undefined||input===null)return null;
  let expr=String(input).trim().replace(/^\{(.*)\}$/,'$1');
  if(!expr || expr.includes('@@') || /[<>=?!&|;:`]/.test(expr))return null;
  let pos=0;
  function space(){while(/\s/.test(expr[pos]||''))pos++}
  function primary(){space();const c=expr[pos];
    if(c==='+'||c==='-'){pos++;const v=primary();return v===null?null:(c==='-'?-v:v)}
    if(c==='('){pos++;const v=add();space();if(expr[pos++]!==')')throw Error('Expected )');return v}
    const rem=expr.slice(pos);
    const number=rem.match(/^(?:0x[0-9a-f]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/i);
    if(number){pos+=number[0].length;return Number(number[0])}
    const word=rem.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if(word){pos+=word[0].length;if(Object.prototype.hasOwnProperty.call(macros,word[0])){
      const v=mathValue(macros[word[0]],{});if(v!==null)return v;
    }throw Error('Unresolved symbol')}
    throw Error('Invalid expression');
  }
  function multiply(){let v=primary();for(;;){space();let op=expr[pos];if(op!=='*'&&op!=='/')break;pos++;let b=primary();v=op==='*'?v*b:v/b;}return v}
  function add(){let v=multiply();for(;;){space();let op=expr[pos];if(op!=='+'&&op!=='-')break;pos++;let b=multiply();v=op==='+'?v+b:v-b;}return v}
  try{const n=add();space();return pos===expr.length&&Number.isFinite(n)?n:null}catch{return null}
}
// Identity parity with BrickOS ini-compatibility-r7-review (397c2eac, 207ee74).
// Quoted content is exact: do not trim a firmware signature's interior spaces.
function exactIniIdentity(records){
 const declarations=records.filter(r=>['tunerstudio','megatune'].includes(r.section.toLowerCase())&&r.key.toLowerCase()==='signature');
 const values=declarations.map(r=>{const value=r.value.trim(),quote=value[0];if(quote==='"'||quote==="'"){const end=value.lastIndexOf(quote);return end>0?value.slice(1,end):null;}return value;});
 const signatures=[...new Set(values)],valid=signatures.length===1&&typeof signatures[0]==='string'&&signatures[0].length>0;
 return {signature:valid?signatures[0]:'',valid,signatures,sections:declarations.map(r=>r.section),reason:valid?'':!declarations.length?'Missing ECU signature':signatures.length>1?'Conflicting ECU signatures':'Invalid or empty ECU signature'};
}
export function parseIni(text) {
  let section='',page=1;const macros={},constantLines=[],channelLines=[],tables=[],rawSections={},identityRecords=[];
  const lines=String(text).replace(/\r/g,'').split('\n');
  for(const original of lines){let line=stripComment(original);if(!line)continue;
    if(/^#define\s+/i.test(line)){
      const m=line.match(/^#define\s+(\w+)\s*=\s*(.*)$/);if(m)macros[m[1]]=clean(m[2]);continue;
    }
    const sec=line.match(/^\[([^\]]+)\]/);if(sec){section=sec[1].trim().toLowerCase();continue}
    const eq=line.indexOf('=');if(eq<1)continue;
    const name=line.slice(0,eq).trim(),value=line.slice(eq+1).trim();
    if(['tunerstudio','megatune'].includes(section)&&name.toLowerCase()==='signature')identityRecords.push({section,key:name,value});
    if(!rawSections[section])rawSections[section]={};
    if(rawSections[section][name]===undefined)rawSections[section][name]=value;
    if(section==='constants' && name.toLowerCase()==='page') {const n=mathValue(value,macros);if(n>0)page=n;continue}
    if(section==='constants')constantLines.push({name,value,page});
    if(section==='outputchannels')channelLines.push({name,value,page:0});
    if(section==='tableeditor' && name.toLowerCase()==='table')tables.push(clean(value));
  }
  const constants=rawSections.constants||{},channels=rawSections.outputchannels||{};
  const listVal=(str)=>splitArgs(str||'').map(v=>mathValue(v,macros));
  const sizes=listVal(constants.pageSize);
  // rusEFI's generated INI uses quoted escaped byte pairs ("\\x00\\x01")
  // rather than numeric page IDs. The %2i packet identifier is little endian.
  const ids=splitArgs(constants.pageIdentifier||'').map(item=>{
    const numeric=mathValue(item,macros);if(numeric!==null)return numeric;
    const raw=clean(item),match=raw.match(/^\\x([0-9a-f]{2})\\x([0-9a-f]{2})$/i);
    return match?parseInt(match[1],16)|(parseInt(match[2],16)<<8):null;
  });
  let all=[];
  function parseField(item,scope){
    const vals=splitArgs(item.value),kind=clean(vals[0]).toLowerCase();
    if(!['scalar','array','bits'].includes(kind))return null;
    const type=clean(vals[1]).toUpperCase();if(!TYPES[type])return null;
    const offset=mathValue(vals[2],macros);if(offset===null||offset<0||!Number.isInteger(offset))return null;
    let width=1,height=1,index=3;
    if(kind==='array'){
      const match=(vals[3]||'').match(/\[\s*(\d+)\s*(?:x\s*(\d+)\s*)?\]/i);
      if(!match)return null;
      width=Number(match[1]);height=Number(match[2]||1);index=4;
      if(width*height>16384)return null;
    }
    let bitRange=null;
    if(kind==='bits'){
      const m=(vals[3]||'').match(/\[\s*(\d+)\s*(?::\s*(\d+))?\s*\]/);
      if(m){bitRange=[+m[1],+(m[2]||m[1])];}index=4;
    }
    const options=kind==='bits'?vals.slice(index).map(clean):[];
    const units=kind==='bits'?'':clean(vals[index]);
    // For scalar/array, scale and translate follow units. A runtime expression is not safe to write.
    const scale=kind==='bits'?1:mathValue(vals[index+1],macros);
    const translate=kind==='bits'?0:mathValue(vals[index+2],macros);
    const field={name:item.name,kind,type,offset,page:item.page,scope,
      units,options,scale,translate,bitRange,width,height,byteLength:width*height*TYPES[type],
      editable:scope==='cal' && (kind==='bits'||(scale!==null&&scale!==0&&translate!==null))};
    return field;
  }
  const cal=constantLines.map(x=>parseField(x,'cal')).filter(Boolean);
  const out=channelLines.map(x=>parseField(x,'output')).filter(Boolean);
  const identity=exactIniIdentity(identityRecords),signature=identity.signature;
  return {signature,cal,channels:out,macros,pageSizes:sizes,pageIdentifiers:ids,
    pageBurnable:splitArgs(constants.burnCommand||'').map(x=>/^B%2i$/i.test(clean(x))),
    pageWritable:splitArgs(constants.pageChunkWrite||'').map(x=>/^C%2i%2o%2c%v$/i.test(clean(x))),
    blockingFactor:mathValue(constants.blockingFactor,macros),
    outputSize:mathValue(channels.ochBlockSize,macros),
    endianness:/big/i.test(constants.endianness||'')?'big':'little',tables,
    warnings:[...(signature?[]:[identity.reason]),...(out.length?[]:['No output channels parsed']),...(cal.length?[]:['No calibration fields parsed'])]};
}
export function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')}
export function unhex(str){if(!/^(?:[0-9a-f]{2})*$/i.test(str||''))throw Error('Invalid hex');return Uint8Array.from(str.match(/../g)||[],v=>parseInt(v,16))}
export function le16(x){return [x&255,(x>>8)&255]}
export function pageId(def,page){
  if(!Number.isInteger(page)||page<1||page>(def.pageSizes?.length||0))throw Error('Unknown ECU calibration page');
  const id=def.pageIdentifiers?.[page-1];
  if(!Number.isInteger(id)||id<0||id>65535)throw Error('Invalid INI page identifier');
  return id;
}
export function readArgs(def,page,offset,count){if(!Number.isInteger(offset)||!Number.isInteger(count)||offset<0||offset>65535||count<1||count>1024||offset+count>65536)throw Error('Read out of range');return hex([...le16(pageId(def,page)),...le16(offset),...le16(count)])}
export function outputArgs(offset,count){if(offset<0||count<1||count>1024||offset+count>65536)throw Error('Output range invalid');return hex([...le16(offset),...le16(count)])}
export function writeArgs(def,page,offset,data){if(!Number.isInteger(offset)||data.length<1||data.length>512||offset<0||offset+data.length>65536)throw Error('Write out of range');return hex([...le16(pageId(def,page)),...le16(offset),...le16(data.length),...data])}
export function burnArgs(def,page){return hex(le16(pageId(def,page)))}
export function getValue(bytes,field,index=0,endianness='little'){
  const n=TYPES[field.type],off=field.offset+index*n;
  if(off<0||off+n>bytes.length)return null;
  const dv=new DataView(bytes.buffer,bytes.byteOffset+off,n),little=endianness!=='big';
  let raw;
  switch(field.type){case 'U08':raw=dv.getUint8(0);break;case 'S08':raw=dv.getInt8(0);break;
  case 'U16':raw=dv.getUint16(0,little);break;case 'S16':raw=dv.getInt16(0,little);break;
  case 'U32':raw=dv.getUint32(0,little);break;case 'S32':raw=dv.getInt32(0,little);break;
  case 'F32':raw=dv.getFloat32(0,little);break;case 'F64':raw=dv.getFloat64(0,little);break;default:return null}
  if(field.kind==='bits'&&field.bitRange){const [a,b]=field.bitRange;return Math.floor(raw/2**a)%2**(b-a+1)}
  if(field.scale===null||field.translate===null)return raw;
  return raw*field.scale+field.translate;
}
export function putValue(bytes,field,index,value,endianness='little'){
  if(!field.editable)throw Error('Field is not safely editable');
  const n=TYPES[field.type],off=field.offset+index*n;
  if(off<0||off+n>bytes.length)throw Error('Write outside page buffer');
  const dv=new DataView(bytes.buffer,bytes.byteOffset+off,n),little=endianness!=='big';
  if(!Number.isFinite(value))throw Error('Invalid numeric value');
  let raw;
  if(field.kind==='bits' && field.bitRange){const [a,b]=field.bitRange;
    const old=getValue(bytes,{...field,kind:'scalar',scale:1,translate:0},index,endianness);
    const span=2**(b-a+1),bit=2**a;
    if(!Number.isInteger(value)||value<0||value>=span)throw Error('Bit value outside field range');
    raw=old-(Math.floor(old/bit)%span)*bit+value*bit;
  } else raw=(value-field.translate)/field.scale;
  if(!field.type.startsWith('F')){
    if(!Number.isInteger(value) && field.kind==='bits')throw Error('Bit value must be integer');
    raw=Math.round(raw);
    const range={U08:[0,255],S08:[-128,127],U16:[0,65535],S16:[-32768,32767],U32:[0,4294967295],S32:[-2147483648,2147483647]}[field.type];
    if(!Number.isFinite(raw)||raw<range[0]||raw>range[1])throw Error('Value outside field range');
  }
  switch(field.type){case 'U08':dv.setUint8(0,raw);break;case 'S08':dv.setInt8(0,raw);break;
  case 'U16':dv.setUint16(0,raw,little);break;case 'S16':dv.setInt16(0,raw,little);break;
  case 'U32':dv.setUint32(0,raw,little);break;case 'S32':dv.setInt32(0,raw,little);break;
  case 'F32':dv.setFloat32(0,raw,little);break;case 'F64':dv.setFloat64(0,raw,little);break}
}
// TunerStudio (ECU) calibration fields reference absolute offsets within each page.
export function relative(field,rangeStart){return {...field,offset:field.offset-rangeStart}}
export function crc32(buf){let c=0xffffffff;for(const b of buf){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
export function readBLog(buffer){const b=new Uint8Array(buffer),d=new DataView(buffer);if(b.length<12||String.fromCharCode(...b.slice(0,6))!=='BRLOG1')throw Error('Invalid BrickOS binary log');const offset=d.getUint16(6,true),size=d.getUint16(8,true),interval=d.getUint16(10,true);if(size<1||size>512)throw Error('Invalid record length');const records=[];for(let i=12;i+4+size<=b.length;i+=4+size){records.push({ms:d.getUint32(i,true),bytes:b.slice(i+4,i+4+size)})}return {offset,size,interval,records,truncated:(b.length-12)%(4+size)!==0}}


// Portable staged calibration patch. Does NOT contain executable code and can
// only be applied to the exact matching ECU definition, field and original data.
export function makePatch(def,field,original,modified){
  if(!def.signature || original.length!==modified.length || original.length!==field.byteLength)
    throw Error('Cannot export an incomplete calibration patch');
  const patch={format:'BrickOS-calibration-patch',version:1,
    signature:def.signature,page:field.page,field:field.name,offset:field.offset,
    type:field.type,length:field.byteLength,original:hex(original),modified:hex(modified)};
  patch.crc32=crc32(new TextEncoder().encode(JSON.stringify(patch)));
  return patch;
}
export function validatePatch(def,field,original,patch){
  if(!patch || patch.format!=='BrickOS-calibration-patch' || patch.version!==1)
    throw Error('Unsupported tune patch format');
  if(!def.signature || def.signature!==patch.signature || field.page!==patch.page ||
      field.name!==patch.field || field.offset!==patch.offset ||
      field.type!==patch.type || field.byteLength!==patch.length)
    throw Error('Patch does not match this ECU firmware and field');
  const copy={...patch};delete copy.crc32;
  if(crc32(new TextEncoder().encode(JSON.stringify(copy)))!==patch.crc32)
    throw Error('Patch checksum mismatch');
  if(hex(original)!==patch.original)
    throw Error('ECU field differs from patch source; refusing stale patch');
  const data=unhex(patch.modified);
  if(data.length!==field.byteLength)throw Error('Patch data size mismatch');
  return data;
}

/* Exact rusEFI official INI resolver. Never guess a target from the board name. */
export function iniUrlForSignature(value){
  const signature=String(value||'').trim();
  // Official rusEFI signature structure: white-label branch.year.month.day.board.hash.
  const m=signature.match(/^rusEFI ([A-Za-z0-9_-]+)\.(\d{4})\.(\d{2})\.(\d{2})\.([A-Za-z0-9_-]+)\.(\d+)$/);
  if(!m)return null; // Custom white labels require a separately published definition.
  return `https://rusefi.com/online/ini/rusefi/${m[1]}/${m[2]}/${m[3]}/${m[4]}/${m[5]}/${m[6]}.ini`;
}
export function matchingIni(text, signature, parseIni){
  const def=parseIni(text);
  if(!def.signature || def.signature!==signature)throw Error('INI signature differs from live ECU: expected '+signature+'; received '+(def.signature||'missing'));
  if(!def.channels.length || !def.cal.length)throw Error('Incomplete rusEFI INI definition');
  return def;
}

// Independent INI command inventory and reference resolver. Metadata only:
// no evaluation of INI expressions, byte encoding, USB I/O, or command dispatch.
export function iniCommandCatalog(text){
 const declarations=new Map(),buttons=[];let section='',dialog='',depth=0;
 const identifier=/^[A-Za-z0-9_]{1,63}$/;
 for(const original of String(text||'').split(/\r?\n/)){
  const line=stripComment(original);if(!line)continue;
  if(/^#\s*(if|ifdef|ifndef)\b/i.test(line)){depth++;continue;}
  if(/^#\s*endif\b/i.test(line)){depth=Math.max(0,depth-1);continue;}
  if(line.startsWith('#'))continue;
  const header=line.match(/^\[([^\]]+)\]$/);if(header){section=header[1].trim().toLowerCase();dialog='';continue;}
  const eq=line.indexOf('=');if(eq<1)continue;
  const key=line.slice(0,eq).trim(),args=splitArgs(line.slice(eq+1));
  if(section==='controllercommands'&&identifier.test(key)){
   const parts=[],conditions=[];let invalid=false;
   for(const arg of args){
    if(/^\{[\s\S]*\}$/.test(arg))conditions.push(arg);
    else if(/^"(?:[^"\\]|\\.)*"$/.test(arg))parts.push({kind:'literal',value:arg});
    else if(identifier.test(arg))parts.push({kind:'reference',name:arg});
    else invalid=true;
   }
   const existing=declarations.get(key)||[];
   existing.push({parts,conditions,conditional:depth>0,invalid:invalid||!parts.length});declarations.set(key,existing);
  }else if(section==='userdefined'){
   if(key.toLowerCase()==='dialog')dialog=clean(args[0]);
   if(key.toLowerCase()==='commandbutton'&&args.length>=2){
    const name=clean(args[1]);if(!identifier.test(name))continue;
    buttons.push({name,label:clean(args[0]),dialog,conditions:args.slice(2),conditional:depth>0||args.length>2});
   }
  }
 }
 // Bounded traversal to report cycles, missing/ambiguous references and chained steps.
 function resolve(name,path=[],budget={steps:0}){
  if(path.includes(name))return {ok:false,reason:'Cyclic reference'};
  if(path.length>=24||++budget.steps>256)return {ok:false,reason:'Reference limit'};
  const matches=declarations.get(name)||[];
  if(!matches.length)return {ok:false,reason:'Missing declaration'};
  if(matches.length!==1)return {ok:false,reason:'Ambiguous declaration'};
  const d=matches[0];if(d.invalid)return {ok:false,reason:'Unrecognized syntax'};
  let count=0,readOnly=true,conditional=d.conditional||d.conditions.length>0;
  for(const part of d.parts){
   if(part.kind==='literal'){if(++budget.steps>256)return {ok:false,reason:'Step limit'};count++;readOnly&&=/^"[SV]"$/.test(part.value);}
   else {const child=resolve(part.name,[...path,name],budget);if(!child.ok)return child;count+=child.count;readOnly&&=child.readOnly;conditional||=child.conditional;}
  }
  return {ok:true,count,conditional,readOnly};
 }
 const names=new Set([...declarations.keys(),...buttons.map(b=>b.name)]);
 const byName=new Map();for(const name of names){
  const refs=buttons.filter(b=>b.name===name),defs=declarations.get(name)||[],resolution=resolve(name);
  const single=defs.length===1&&defs[0].parts.length===1&&defs[0].parts[0].kind==='literal'&&/^"[SV]"$/.test(defs[0].parts[0].value);
  byName.set(name,{name,buttons:refs,definitions:defs.length,resolution,conditional:!!resolution.conditional||refs.some(b=>b.conditional),
   literalReadCandidate:!!(single&&resolution.ok&&!resolution.conditional&&refs.length&&!refs.some(b=>b.conditional)),
   readChainCandidate:!!(resolution.ok&&resolution.readOnly&&!resolution.conditional&&refs.length&&!refs.some(b=>b.conditional))});
 }
 return {byName,buttons};
}

// TunerStudio menu/dialog layout parser (read-only navigation metadata)
const tsClean=s=>String(s||'').trim().replace(/^"|"$/g,'').replace(/&/g,'');
function lines(text,section){let active=false,out=[];for(const line of String(text||'').replace(/\r/g,'').split('\n')){const h=line.match(/^\s*\[([^\]]+)\]/);if(h){active=h[1].toLowerCase()===section.toLowerCase();continue}if(active){const s=line.trim();if(s&&!s.startsWith(';')&&!s.startsWith('#'))out.push(s)}}return out}
function args(raw){return splitArgs(raw).map(tsClean)}
export function tunerStructure(text){
 const roots=[];let category=null,group=null;
 for(const line of lines(text,'Menu')){
  if(/^menuDialog\s*=/i.test(line)){category=null;group=null;continue}
  const m=line.match(/^(menu|groupMenu|subMenu|groupChildMenu)\s*=\s*(.*)$/i);if(!m)continue;
  const kind=m[1].toLowerCase(),a=args(m[2]);
  if(kind==='menu'){category={name:a[0],groups:[],items:[],entries:[]};roots.push(category);group=null}
  if(!category)continue;
  if(kind==='groupmenu'){group={name:a[0],items:[]};category.groups.push(group);category.entries.push({kind:'group',value:group})}
  if(kind==='submenu'||kind==='groupchildmenu'){
   if(!a[0]||a[0].startsWith('std_separator'))continue;
   const item={id:a[0],label:a[1]||a[0],section:category.name,group:kind==='groupchildmenu'&&group?group.name:null};
   if(kind==='groupchildmenu'&&group)group.items.push(item);else {category.items.push(item);category.entries.push({kind:'item',value:item});}
  }
 }
 const tableMap=new Map();let table=null;
 for(const line of lines(text,'TableEditor')){
  const m=line.match(/^(table|xBins|yBins|zBins)\s*=\s*(.*)$/i);if(!m)continue;
  if(m[1].toLowerCase()==='table'){
   const a=args(m[2]);table={name:a[2]||a[0],id:a[0],mapId:a[1],z:'',x:'',y:'',xChannel:'',yChannel:''};tableMap.set(a[0],table);if(a[1])tableMap.set(a[1],table);
  }else if(table){const a=args(m[2]);const prop=m[1].toLowerCase()[0];table[prop]=a[0]||'';if(prop==='x'||prop==='y')table[prop+'Channel']=/^[A-Za-z_]\w*$/.test(a[1]||'')?a[1]:''}
 }
 const curveMap=new Map();let curve=null;
 for(const line of lines(text,'CurveEditor')){
  const m=line.match(/^(curve|xBins|yBins|columnLabel)\s*=\s*(.*)$/i);if(!m)continue;
  const a=args(stripComment(m[2])),kind=m[1].toLowerCase();
  if(kind==='curve'){curve={id:a[0],name:a[1]||a[0],x:'',y:'',labels:[]};curveMap.set(curve.id,curve);}
  else if(curve){if(kind==='columnlabel')curve.labels=a;else curve[kind[0]]=a[0]||'';}
 }
 const dialogs=new Map();let dialog=null;
 for(const line of [...lines(text,'UserDefined'),...lines(text,'UiDialogs')]){
  const m=line.match(/^(dialog|field|panel|commandButton|displayOnlyField|settingSelector|indicatorPanel|liveGraph|gauge|indicator|label)\s*=\s*(.*)$/i);if(!m)continue;
  const a=args(m[2]),kind=m[1].toLowerCase(),raw=splitArgs(stripComment(m[2]));
  if(kind==='dialog'){dialog={id:a[0],label:a[1]||a[0],fields:[],panels:[],layout:[]};dialogs.set(a[0],dialog)}
  else if(dialog&&kind==='field'&&a.length>1&&/^[A-Za-z_]\w*$/.test(a[1])){const field={label:a[0],name:a[1],condition:raw.slice(2).filter(v=>v.startsWith('{')).join(' ')};dialog.fields.push(field);dialog.layout.push({kind:'field',...field});}
  else if(dialog&&kind==='commandbutton'&&a[1]){dialog.layout.push({kind:'command',label:a[0]||a[1],name:a[1],condition:raw.slice(2).join(', ')});}
  else if(dialog&&kind==='field'&&a[0]&&!a[1]){dialog.layout.push({kind:'text',label:a[0]});}
  else if(dialog&&kind==='field'&&a[0]&&a[1]){dialog.layout.push({kind:'metadata',label:a[0],name:a[1],directive:kind});}
  else if(dialog&&kind==='panel'&&a[0]){dialog.panels.push(a[0]);const position=a.find((v,i)=>i>0&&/^(north|south|east|west|center)$/i.test(v))||'';dialog.layout.push({kind:'panel',id:a[0],position:position.toLowerCase(),condition:raw.slice(1).filter(v=>v.startsWith('{')).join(' ')});}
  else if(dialog&&a[0])dialog.layout.push({kind:'metadata',label:a[0],name:a[1]||a[0],directive:kind});
 }
 const byId=new Map();for(const cat of roots){for(const item of cat.items)byId.set(item.id,item);for(const g of cat.groups)for(const item of g.items)byId.set(item.id,item)}
 function resolve(id,depth=0,seen=new Set()){
  if(depth>32||seen.has(id))return {fields:[],tables:[]};seen.add(id);
  const foundTables=[],foundFields=[];const tb=tableMap.get(id);
  if(tb&&tb.z)foundTables.push(tb);
  const d=dialogs.get(id);
  if(d){foundFields.push(...d.fields);for(const p of d.panels){const child=resolve(p,depth+1,new Set(seen));foundFields.push(...child.fields);foundTables.push(...child.tables)}}
  return {fields:[...new Map(foundFields.map(f=>[f.name,f])).values()],tables:[...new Map(foundTables.map(t=>[t.id,t])).values()]};
 }
 return {categories:roots,itemById:byId,resolve,dialogs,tableMap,curveMap,tables:[...new Set(tableMap.values())],tableCount:new Set([...tableMap.values()]).size,dialogCount:dialogs.size};
}

// BLV1: 16-byte little-endian header, then raw rusEFI output channel data.
// Exact framing checks prevent stale/corrupted telemetry from reaching gauges.
export function decodeLiveFrame(buffer) {
  const bytes=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer);
  if(bytes.length<20 || bytes[0]!==66 || bytes[1]!==76 || bytes[2]!==86 || bytes[3]!==49)
    throw Error('Invalid BLV1 telemetry header');
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const sequence=data.getUint32(4,true),timestamp=data.getUint32(8,true);
  const length=data.getUint16(12,true),usbDurationMs=data.getUint16(14,true);
  if(length<4||length>3072||bytes.length!==16+length)
    throw Error('Incomplete telemetry frame');
  return {sequence,timestamp,length,usbDurationMs,bytes:bytes.slice(16)};
}

/** Construct a minimal write plan from multiple staged fields. No ECU communication.
 * Overlapping edits are only valid if they agree on original and desired bytes.
 * Chunks are maximally 128 bytes, avoiding large packets and unnecessary writes.
 */
export function calibrationWritePlan(entries,maxChunk=128){
  if(!Number.isInteger(maxChunk)||maxChunk<1||maxChunk>512)throw Error('Invalid write chunk size');
  const pages=new Map();
  for(const e of entries){
    if(!e?.field||!Number.isInteger(e.start)||e.start<0||!(e.original instanceof Uint8Array)||!(e.current instanceof Uint8Array)||e.original.length!==e.current.length)throw Error('Invalid staged calibration field');
    let bytes=pages.get(e.field.page);if(!bytes){bytes=new Map();pages.set(e.field.page,bytes)}
    for(let i=0;i<e.original.length;i++){
      if(e.original[i]===e.current[i])continue;
      const pos=e.start+i,old=e.original[i],desired=e.current[i];
      if(pos>65535)throw Error('Calibration byte outside page');
      const found=bytes.get(pos);
      if(found&&(found.original!==old||found.modified!==desired))throw Error('Overlapping edits conflict at page '+e.field.page+', byte '+pos);
      bytes.set(pos,{original:old,modified:desired});
    }
  }
  const plan=[];
  for(const [page,bytes] of [...pages].sort((a,b)=>a[0]-b[0])){
    const sorted=[...bytes].sort((a,b)=>a[0]-b[0]);
    for(let i=0;i<sorted.length;){
      const offset=sorted[i][0],original=[],modified=[];
      do{original.push(sorted[i][1].original);modified.push(sorted[i][1].modified);i++}
      while(i<sorted.length&&sorted[i][0]===offset+modified.length&&modified.length<maxChunk);
      plan.push({page,offset,original:Uint8Array.from(original),modified:Uint8Array.from(modified)});
    }
  }
  return plan;
}

/* R52: offline protocol inventory. This is intentionally separate from the
 * active rusEFI codec. No profile generated here authorizes any ECU request. */
export function inspectIniProtocol(text) {
  if(typeof text!=='string'||!text.trim()||text.length>8*1024*1024)throw Error('Expected an INI file up to 8 MiB');
  const metadata=Object.create(null), issues=[], branches=[], fields=new Map();
  const familyKeys=new Set(['signature','querycommand','versioninfo','endianness','npages','pagesize','pageidentifier','pagereadcommand','pagechunkwrite','burncommand','blockingfactor','ochgetcommand','ochblocksize','crc32checkcommand','usecrc','serialprotocol','pageactivate']);
  let section='',page=1,conditionalCount=0,syntaxErrors=0,fieldCount=0;
  const commands=new Set(), menuButtons=new Set();
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/);
  for(let idx=0;idx<lines.length;idx++){
    const line=stripComment(lines[idx]);if(!line)continue;
    const directive=line.match(/^#\s*(if|ifdef|ifndef|elif|else|endif)\b\s*(.*)$/i);
    if(directive){conditionalCount++;const op=directive[1].toLowerCase();
      if(['if','ifdef','ifndef'].includes(op)){branches.push({line:idx+1,expression:directive[2],op,elseSeen:false});}
      else if(op==='endif'){if(!branches.pop())syntaxErrors++;}
      else if(!branches.length||branches.at(-1).elseSeen){syntaxErrors++;}
      else {const prev=branches.at(-1);branches[branches.length-1]={line:idx+1,expression:directive[2],op,elseSeen:op==='else',root:prev.root||prev.line};}
      continue;
    }
    if(line.startsWith('#'))continue;
    const sec=line.match(/^\[([^\]]+)\]/);if(sec){section=sec[1].trim().toLowerCase();continue;}
    const eq=line.indexOf('=');if(eq<1)continue;
    const name=line.slice(0,eq).trim(),key=name.toLowerCase(),value=line.slice(eq+1).trim();
    if(section==='constants'&&key==='page'){const n=mathValue(value);if(Number.isInteger(n)&&n>0)page=n;continue;}
    if(['constants','outputchannels','megatune','tunerstudio'].includes(section)&&familyKeys.has(key)){
      (metadata[key]??=[]).push({section,line:idx+1,value,conditional:branches.length>0});
    }
    if(['constants','outputchannels'].includes(section)&&/^(scalar|array|bits|string)\s*,/i.test(value)){
      const id=section+':'+(section==='constants'?page:0)+':'+name;
      const prior=fields.get(id)||0;fields.set(id,prior+1);fieldCount++;
    }
    if(section==='controllercommands')commands.add(name);
    if(key==='commandbutton'){const a=splitArgs(value);if(a[1])menuButtons.add(clean(a[1]));}
  }
  syntaxErrors+=branches.length;
  const uniqueValues=key=>[...new Set((metadata[key]||[]).map(v=>v.value))];
  const identity=exactIniIdentity((metadata.signature||[]).map(r=>({...r,key:'signature'})));
  const signatures=identity.signatures,sig=identity.signature;
  const family=/\bFOME\b/i.test(sig)?'FOME':/rusEFI/i.test(sig)?'rusEFI':/speeduino/i.test(sig)?'Speeduino':/MS3|MegaSquirt.?3/i.test(sig)?'MegaSquirt MS3':/MS2|MicroSquirt|MegaSquirt.?2/i.test(sig)?'MegaSquirt MS2/MicroSquirt':'Unknown';
  const one=key=>uniqueValues(key).length===1?uniqueValues(key)[0]:null;
  const pageSizes=one('pagesize')?splitArgs(one('pagesize')).map(v=>mathValue(v)):[];
  const identifiers=one('pageidentifier')?splitArgs(one('pageidentifier')).map(v=>{
    const literal=clean(v),tokens=[];let pos=0;
    // Keep identifiers as byte sequences; never reinterpret them using host endianness.
    while(pos<literal.length){const rest=literal.slice(pos),hexByte=rest.match(/^\\x([0-9a-f]{2})/i),symbol=rest.match(/^\\\$([A-Za-z_][A-Za-z0-9_]*)/);
      if(hexByte){tokens.push({kind:'byte',value:parseInt(hexByte[1],16)});pos+=hexByte[0].length;}
      else if(symbol){tokens.push({kind:'symbol',name:symbol[1]});pos+=symbol[0].length;}
      else {const n=mathValue(literal);if(pos===0&&Number.isInteger(n)&&n>=0&&n<=65535)return {literal,tokens:[],numeric:n,resolved:false};return {literal,tokens,resolved:false,unsupported:true};}
    }
    return {literal,tokens,resolved:tokens.length>0&&tokens.every(t=>t.kind==='byte')};
  }):[];
  const duplicateFields=[...fields].filter(([,n])=>n>1).map(([key,count])=>({key,count}));
  const ambiguousMetadata=Object.keys(metadata).filter(k=>uniqueValues(k).length>1);
  const conditionalMetadata=Object.keys(metadata).filter(k=>metadata[k].some(v=>v.conditional));
  if(!sig)issues.push('Missing or conflicting ECU signature');
  if(syntaxErrors)issues.push('Unbalanced or invalid conditional directives');
  if(ambiguousMetadata.length)issues.push('Multiple metadata variants require explicit INI project options');
  if(conditionalMetadata.length)issues.push('Conditional protocol metadata is not selected automatically');
  if(duplicateFields.length)issues.push('Repeated field definitions require conditional resolution');
  if(identifiers.some(x=>!x.resolved))issues.push('Page identifiers need a protocol-specific interpretation or project options');
  if(pageSizes.some(n=>!Number.isSafeInteger(n)||n<=0))issues.push('Invalid or unresolved page size');
  const declaredPages=mathValue(one('npages'));
  if(declaredPages!==null&&declaredPages!==pageSizes.length)issues.push('Declared page count differs from resolved size list');
  if(family!=='rusEFI')issues.push('No validated live transport adapter for this signature family in R52');
  const current=parseIni(text);
  return {signature:sig,signatures,family,metadata,pageSizes,identifiers,declaredPages,endianness:one('endianness'),outputSize:mathValue(one('ochblocksize')),conditionalCount,syntaxErrors,conditionalMetadata,ambiguousMetadata,duplicateFields,fieldCount,parsedSettings:current.cal.length,parsedChannels:current.channels.length,commandCount:commands.size,buttonCount:menuButtons.size,issues,liveAdapter:family==='rusEFI'?'Existing rusEFI path; audit is not validation':'Not implemented',offlineOnly:true};
}


/* Universal TS definition inventory, v1. No ECU I/O, no eval, no write authorization.
 * Preserve active declarations and source lines rather than guessing firmware layouts.
 * Unimplemented syntax is reported, never silently used for live calibration. */
function tsQuoted(s){
 const m=String(s).trim().match(/^"([\s\S]*)"$/);
 return m?m[1]:String(s).trim();
}
function tsCondition(raw,flags,unknown){
 const re=/\s*(\&\&|\|\||!|\(|\)|[A-Za-z_]\w*|0|1)/y;
 let i=0,tokens=[];
 while(i<raw.length){if(!raw.slice(i).trim())break;re.lastIndex=i;const m=re.exec(raw);if(!m)throw Error('Unsupported conditional: '+raw);tokens.push(m[1]);i=re.lastIndex;}
 if(tokens.length>512)throw Error('Conditional token limit');
 let p=0;
 function atom(){
  const t=tokens[p++];
  if(t==='!')return !atom();
  if(t==='('){const n=or();if(tokens[p++]!==')')throw Error('Unclosed conditional');return n;}
  if(t==='0'||t==='1')return t==='1';
  if(t&&/^[A-Za-z_]\w*$/.test(t)){
   if(t==='defined'&&tokens[p]==='('){p++;const k=tokens[p++];if(!/^[A-Za-z_]\w*$/.test(k||'')||tokens[p++]!==')')throw Error('Invalid defined()');return flags.get(k)===true;}
   if(!flags.has(t))unknown.add(t);
   return flags.get(t)===true;
  }
  throw Error('Invalid conditional token');
 }
 function and(){let a=atom();while(tokens[p]==='&&'){p++;const b=atom();a=a&&b;}return a;}
 function or(){let a=and();while(tokens[p]==='||'){p++;const b=and();a=a||b;}return a;}
 const v=or();if(p!==tokens.length)throw Error('Unsupported conditional expression');return v;
}
/* Quoted help/labels can contain physical newlines. Comments inside them
 * remain text; do not reinterpret a continuation as a setting or section. */
function tsQuotedLine(raw,quote=false){
 let escape=false,end=raw.length;
 for(let i=0;i<raw.length;i++){
  const c=raw[i];if(c==='"'&&!escape)quote=!quote;
  if(c===';'&&!quote){end=i;break;}
  escape=c==='\\'&&!escape;
 }
 return {text:raw.slice(0,end),quote};
}
export function selectTsDefinition(text,projectOptions={}){
 if(typeof text!=='string'||!text.trim()||text.length>8*1024*1024)throw Error('Expected definition text up to 8 MiB');
 const flags=new Map(),overrides=new Map(),macros=new Map(),unknown=new Set(),issues=[],stack=[],records=[],directives=[];
 for(const [name,value] of Object.entries(projectOptions)){
  if(!/^[A-Za-z_]\w*$/.test(name)||typeof value!=='boolean')throw Error('Invalid project option '+name);
  overrides.set(name,value);flags.set(name,value);
 }
 let section='',active=true,conditionalCount=0;
 const lines=text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/);
 const issue=(line,message)=>issues.push({line,message});
 for(let i=0;i<lines.length;i++){
  const at=i+1;
  let row=tsQuotedLine(lines[i]),line=row.text.trim();
  if(!line)continue;
  if(active&&line[0]!=='#'&&line.includes('=')&&row.quote){
   let combined=row.text;
   while(row.quote&&i+1<lines.length){row=tsQuotedLine(lines[++i],true);combined+='\n'+row.text;}
   if(row.quote){issue(at,'Unterminated multiline quoted value');return {records:[],flags:Object.fromEntries(flags),macros,unknown:[...unknown],issues,conditionalCount,directives,valid:false};}
   line=combined.trim();
  }
  if(line[0]==='#'){
   const d=line.match(/^#\s*([A-Za-z_]\w*)\b\s*(.*)$/);
   if(!d){if(active)issue(at,'Unrecognized directive');continue;}
   const op=d[1].toLowerCase(),arg=d[2].trim();
   directives.push({line:at,op,arg,active});
   if(['if','ifdef','ifndef','elif','else','endif'].includes(op))conditionalCount++;
   try{
    if(['if','ifdef','ifndef'].includes(op)){
     if(stack.length>=128)throw Error('Conditional nesting limit');
     const parent=active;
     let chosen=false;
     if(parent){
      if(op==='if')chosen=tsCondition(arg,flags,unknown);
      else {if(!/^[A-Za-z_]\w*$/.test(arg))throw Error('Invalid conditional name');if(!flags.has(arg))unknown.add(arg);chosen=flags.get(arg)===true;if(op==='ifndef')chosen=!chosen;}
     }
     stack.push({parent,taken:chosen,seenElse:false});active=parent&&chosen;
    }else if(op==='elif'||op==='else'){
     const frame=stack.at(-1);if(!frame||frame.seenElse)throw Error('Unexpected #'+op);
     if(op==='else'&&arg)throw Error('Unexpected text after #else');
     const chosen=frame.parent&&!frame.taken&&(op==='else'||tsCondition(arg,flags,unknown));
     if(op==='else')frame.seenElse=true;
     frame.taken=frame.taken||chosen;active=chosen;
    }else if(op==='endif'){
     if(arg)throw Error('Unexpected text after #endif');
     const frame=stack.pop();if(!frame)throw Error('Unexpected #endif');active=frame.parent;
    }else if(active&&(op==='set'||op==='unset')){
     if(!/^[A-Za-z_]\w*$/.test(arg))throw Error('Invalid project flag');
     flags.set(arg,overrides.has(arg)?overrides.get(arg):op==='set');
    }else if(active&&op==='define'){
     const m=arg.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);if(!m)throw Error('Unsupported #define');
     // Resolve list substitutions against the definitions in scope NOW.
     // A list may legally extend its own previous definition.
     let value=m[2];
     try{value=tsExpandList(value,macros).join(', ');}catch(e){issue(at,e.message);}
     macros.set(m[1],value);
    }else if(active&&op==='error')issue(at,'Active #error: '+arg);
    else if(active)issue(at,'Unsupported #'+op+' (not executed)');
   }catch(e){issue(at,e.message);return {records:[],flags:Object.fromEntries(flags),macros,unknown:[...unknown],issues,conditionalCount,directives,valid:false};}
   continue;
  }
  if(!active)continue;
  const header=line.match(/^\[([^\]]+)\]\s*$/);
  if(header){section=header[1].trim();continue;}
  const eq=line.indexOf('=');
  if(eq<1){issue(at,'Unparsed active line');continue;}
  const key=line.slice(0,eq).trim(),value=line.slice(eq+1).trim();
  let expandedArgs=null;
  if(/^(?:scalar|array|bits|string)\s*,/i.test(value)&&['constants','outputchannels','pcvariables'].includes(section.toLowerCase())){
   try{expandedArgs=tsExpandList(value,macros);}catch(e){issue(at,e.message);}
  }
  records.push({section,key,value,line:at,expandedArgs});
 }
 if(stack.length)issue(lines.length,'Unclosed conditional block');
 return {records,flags:Object.fromEntries(flags),macros,unknown:[...unknown].sort(),issues,conditionalCount,directives,valid:!stack.length};
}
/* Expand a standalone, unquoted list macro recursively. Keep escaped protocol
 * symbols such as \$tsCanId separate; they are not list macros. */
function tsExpandList(value,macros){
 const args=[];let budget=65536;
 function walk(raw,path){
  if(path.length>64)throw Error('Macro nesting limit');
  for(const token of splitArgs(raw)){
   if(--budget<0)throw Error('Macro expansion limit');
   const m=token.match(/^\$([A-Za-z_]\w*)$/);
   if(!m){args.push(token);continue;}
   const name=m[1];if(path.includes(name))throw Error('Macro cycle: '+name);
   if(!macros.has(name))throw Error('Unresolved macro: '+name);
   walk(macros.get(name),[...path,name]);
  }
 }
 walk(value,[]);return args;
}
function tsPageToken(token){
 const literal=tsQuoted(token),tokens=[];let pos=0;
 while(pos<literal.length){
  const rest=literal.slice(pos),b=rest.match(/^\\x([0-9a-f]{2})/i),v=rest.match(/^\\\$([A-Za-z_]\w*)/);
  if(b){tokens.push({kind:'byte',value:parseInt(b[1],16)});pos+=b[0].length;}
  else if(v){tokens.push({kind:'symbol',name:v[1]});pos+=v[0].length;}
  else if(pos===0&&/^\d+$/.test(literal))return {literal,tokens,numeric:Number(literal)};
  else return {literal,tokens,unresolved:true};
 }
 return {literal,tokens};
}
export function buildTsDefinition(text,projectOptions={}){
 const selected=selectTsDefinition(text,projectOptions);
 const sections=new Map(),byKey=new Map(),fields=[],calculated=[],pcVariables=[],duplicates=[],issues=[...selected.issues];
 let page=1;
 const macros=Object.fromEntries(selected.macros),count=(s,k)=>sections.get(s)?.filter(r=>r.key.toLowerCase()===k).length||0;
 for(const r of selected.records){
  const section=r.section.toLowerCase(),key=r.key.toLowerCase();
  if(!sections.has(section))sections.set(section,[]);
  sections.get(section).push(r);
  const index=section+':'+key;
  if(!byKey.has(index))byKey.set(index,[]);
  byKey.get(index).push(r);
  if(section==='constants'&&key==='page'){const n=mathValue(r.value,macros);if(Number.isInteger(n)&&n>0)page=n;else issues.push({line:r.line,message:'Unresolved page number'});continue;}
  if(!['constants','outputchannels','pcvariables'].includes(section))continue;
  if(r.value.startsWith('{')){
   if(section==='outputchannels')calculated.push({...r,args:splitArgs(r.value)});
   continue;
  }
  const args=splitArgs(r.value),kind=args[0]?.toLowerCase();
  if(!['scalar','array','bits','string'].includes(kind))continue;
  const expanded=r.expandedArgs||args;
  const field={...r,kind,type:expanded[1],args:expanded,scope:section,page:section==='constants'?page:0};
  if(section==='pcvariables'){pcVariables.push(field);continue;}
  const width=TYPES[field.type?.toUpperCase()];
  const offset=mathValue(expanded[2],macros);
  field.offset=offset;
  let elements=1;
  if(kind==='array'){
   const shape=expanded[3]?.match(/^\[\s*(\d+)\s*(?:x\s*(\d+)\s*)?\]$/i);
   elements=shape?Number(shape[1])*Number(shape[2]||1):null;
  }
  field.byteLength=width&&Number.isSafeInteger(elements)&&elements>0?width*elements:null;
  field.codecKnown=Number.isSafeInteger(offset)&&offset>=0&&field.byteLength!==null&&kind!=='string';
  fields.push(field);
 }
 const seen=new Map();
 for(const f of [...fields,...calculated.map(r=>({...r,scope:'outputchannels',page:0}))]){
  const k=f.scope+':'+f.page+':'+f.key;
  if(seen.has(k))duplicates.push({name:f.key,lines:[seen.get(k),f.line]});else seen.set(k,f.line);
 }
 function one(section,key){const a=byKey.get(section+':'+key)||[];if(a.length>1)issues.push({line:a[1].line,message:'Repeated active '+key});return a.length===1?a[0].value:null;}
 const identity=exactIniIdentity(selected.records),signature=identity.signature;
 if(!identity.valid)issues.push({line:0,message:identity.reason});
 const sizes=one('constants','pagesize'),identifiers=one('constants','pageidentifier');
 const pageSizes=sizes?splitArgs(sizes).map(x=>mathValue(x,macros)):[];
 const pageIdentifiers=identifiers?splitArgs(identifiers).map(tsPageToken):[];
 const declaredPages=mathValue(one('constants','npages'),macros);
 const outputSize=mathValue(one('outputchannels','ochblocksize'),macros);
 const bounds=[];
 for(const f of fields){
  const limit=f.scope==='constants'?pageSizes[f.page-1]:outputSize;
  if(f.codecKnown&&Number.isSafeInteger(limit)&&f.offset+f.byteLength>limit)bounds.push({name:f.key,line:f.line,page:f.page,offset:f.offset,length:f.byteLength,limit});
 }
 const featureCounts={
  sections:sections.size,records:selected.records.length,constants:fields.filter(f=>f.scope==='constants').length,
  directChannels:fields.filter(f=>f.scope==='outputchannels').length,calculatedChannels:calculated.length,pcVariables:pcVariables.length,
  menus:count('menu','menu'),menuItems:count('menu','submenu')+count('menu','groupchildmenu'),
  dialogs:count('userdefined','dialog'),tables:count('tableeditor','table'),curves:count('curveeditor','curve'),
  referenceTables:count('referencetables','referencetable'),loggers:count('loggerdefinition','loggerdef'),
  commands:sections.get('controllercommands')?.length||0,gauges:sections.get('gaugeconfigurations')?.filter(r=>r.key.toLowerCase()!=='gaugecategory').length||0,
  datalogEntries:count('datalog','entry'),portEditors:sections.get('porteditor')?.length||0
 };
 const protocol={signature,identity,iniSpecVersion:one('tunerstudio','inispecversion'),endianness:one('constants','endianness'),
  declaredPages,pageSizes,pageIdentifiers,outputSize,queryCommand:one('megatune','querycommand'),outputCommand:one('outputchannels','ochgetcommand'),
  pageRead:one('constants','pagereadcommand'),pageWrite:one('constants','pagechunkwrite'),burn:one('constants','burncommand')};
 return {selected,sections,fields,calculated,pcVariables,featureCounts,protocol,duplicates,bounds,issues,offlineOnly:true,liveCompatible:false};
}
export function summarizeTsDefinition(text,projectOptions={}){
 const d=buildTsDefinition(text,projectOptions);
 return {offlineOnly:true,liveCompatible:false,profile:d.selected.flags,unknownOptions:d.selected.unknown,validPreprocessing:d.selected.valid,
  conditionalCount:d.selected.conditionalCount,counts:d.featureCounts,protocol:d.protocol,
  duplicateFields:d.duplicates,outOfBounds:d.bounds,issues:d.issues,
  unresolvedCodecs:d.fields.filter(f=>!f.codecKnown).map(f=>({name:f.key,line:f.line})),
  symbolicPageIds:d.protocol.pageIdentifiers.filter(x=>x.tokens.some(t=>t.kind==='symbol')).length};
}

/* INI-driven local Project Properties. Deliberately separate from live ECU I/O. */
export function tsProjectProperties(text,flags={}){
 const d=buildTsDefinition(text,flags),groups=new Map(),issues=[],owners=new Map();
 let group=null;
 for(const r of d.sections.get('settinggroups')||[]){
  const a=splitArgs(r.value),name=tsQuoted(a[0]||''),label=tsQuoted(a[1]||'');
  if(a.length!==2||!/^[A-Za-z_]\w*$/.test(name)){issues.push({line:r.line,message:'Malformed setting group entry'});continue;}
  if(r.key.toLowerCase()==='settinggroup'){group={name,label,hidden:label==='',options:[],line:r.line};groups.set(name,group);}
  else if(r.key.toLowerCase()==='settingoption'&&group&&!group.options.some(o=>o.name===name))group.options.push({name,label,line:r.line});
  else issues.push({line:r.line,message:'Unsupported or duplicate setting option'});
 }
 for(const g of groups.values()){
  for(const o of g.options)if(o.name!=='DEFAULT'){if(owners.has(o.name)&&owners.get(o.name)!==g.name)issues.push({line:o.line,message:'Shared group flag '+o.name});owners.set(o.name,g.name);}
  const on=g.options.filter(o=>o.name!=='DEFAULT'&&d.selected.flags[o.name]===true);
  g.selected=on.length===1?on[0].name:on.length===0&&g.options.some(o=>o.name==='DEFAULT')?'DEFAULT':null;
  if(on.length>1)issues.push({line:g.line,message:'Conflicting options'});
 }
 const defaults=new Map();
 for(const r of d.sections.get('constantsextensions')||[])if(r.key.toLowerCase()==='defaultvalue'){const a=splitArgs(r.value);if(a.length===2)defaults.set(tsQuoted(a[0]),a[1]);}
 const variables=[],seen=new Set(),macros=Object.fromEntries(d.selected.macros);
 for(const r of d.sections.get('pcvariables')||[]){
  const a=r.expandedArgs||splitArgs(r.value),kind=a[0]?.toLowerCase(),v={name:r.key,kind,line:r.line,raw:r.value,editable:false,defaultValue:null};
  if(seen.has(v.name)){issues.push({line:r.line,message:'Duplicate PC variable'});continue;}seen.add(v.name);
  if(kind==='bits'||kind==='list'){
   v.kind='choice';v.options=(kind==='bits'?a.slice(3):a.slice(1)).map((x,index)=>({index,label:tsQuoted(x),valid:!/^INVALID$/i.test(tsQuoted(x))}));
   v.editable=v.options.some(o=>o.valid);
  }else if(kind==='string'){
   v.encoding=tsQuoted(a[1]||'');v.maxLength=Number(a[2]);v.editable=Number.isSafeInteger(v.maxLength)&&v.maxLength>0&&v.maxLength<=65536;
  }else if(['scalar','int','double'].includes(kind)){
   v.kind='number';v.units=kind==='scalar'?tsQuoted(a[2]||''):'';
   v.min=mathValue(a[kind==='scalar'?5:1],macros);v.max=mathValue(a[kind==='scalar'?6:2],macros);
   v.integer=kind==='int'||kind==='scalar'&&mathValue(a[7],macros)===0;
   v.editable=Number.isFinite(v.min)&&Number.isFinite(v.max)&&v.min<=v.max;
  }else if(kind==='boolean'){v.editable=true;}
  if(defaults.has(v.name)&&v.editable){
   const raw=defaults.get(v.name);let value=tsQuoted(raw);
   try{
    if(v.kind==='choice'){if(raw.startsWith('"')){const m=v.options.filter(o=>o.valid&&o.label===value);if(m.length!==1)throw Error('Ambiguous default');value=m[0].index;}else value=Number(value);}
    else if(v.kind==='number')value=Number(value);
    else if(v.kind==='boolean'){if(!/^(true|false|0|1)$/i.test(value))throw Error('Invalid boolean');value=/^(true|1)$/i.test(value);}
    v.defaultValue=validateTsPcVariable(v,value);
   }catch(e){issues.push({line:r.line,message:'Invalid default '+v.name+': '+e.message});}
  }
  if(!v.editable)issues.push({line:r.line,message:'Unsupported PC variable '+v.name});
  variables.push(v);
 }
 const commands=new Map(),buttons=[];
 for(const r of d.sections.get('controllercommands')||[]){if(!commands.has(r.key))commands.set(r.key,[]);commands.get(r.key).push({line:r.line,steps:splitArgs(r.value).length});}
 let dialog='';
 for(const r of d.sections.get('userdefined')||[]){
  const a=splitArgs(r.value),key=r.key.toLowerCase();
  if(key==='dialog')dialog=tsQuoted(a[0]||'');
  else if(key==='commandbutton'){const command=tsQuoted(a[1]||'');buttons.push({dialog,label:tsQuoted(a[0]||''),command,condition:a[2]||'',behavior:a.slice(3),line:r.line,declared:commands.has(command),execution:'preview-only'});}
 }
 return {signature:d.protocol.signature,groups:[...groups.values()],simpleFlags:Object.entries(d.selected.flags).filter(([n])=>!owners.has(n)&&n!=='DEFAULT').map(([name,value])=>({name,value})),variables,buttons,commands:[...commands].map(([name,definitions])=>({name,definitions})),issues,valid:d.selected.valid,offlineOnly:true};
}
export function selectTsProjectGroup(p,flags,name,choice){
 const g=p.groups.find(x=>x.name===name);
 if(!g||g.hidden||!g.options.some(o=>o.name===choice))throw Error('Unknown or hidden setting option');
 const next=Object.assign(Object.create(null),flags);for(const o of g.options)if(o.name!=='DEFAULT')next[o.name]=o.name===choice;return next;
}
export function validateTsPcVariable(v,value){
 if(!v?.editable)throw Error('Unsupported PC variable');
 if(v.kind==='choice'){if(!Number.isInteger(value)||!v.options.some(o=>o.index===value&&o.valid))throw Error('Invalid list choice');}
 else if(v.kind==='number'){if(typeof value!=='number'||!Number.isFinite(value)||value<v.min||value>v.max||v.integer&&!Number.isInteger(value))throw Error('Outside declared numeric range or precision');}
 else if(v.kind==='boolean'){if(typeof value!=='boolean')throw Error('Boolean required');}
 else if(v.kind==='string'){
  if(typeof value!=='string'||value.includes('\0'))throw Error('Invalid string');
  if(/^ASCII$/i.test(v.encoding)&&/[^\x00-\x7f]/.test(value))throw Error('ASCII required');
  let bytes=0;for(const ch of value){const n=ch.codePointAt(0);if(n>=0xd800&&n<=0xdfff)throw Error('Invalid Unicode');bytes+=n<128?1:n<2048?2:n<65536?3:4;}
  if(bytes>v.maxLength)throw Error('String exceeds byte length');
 }else throw Error('Unsupported PC variable');
 return value;
}


/* R65: bounded expression AST for offline definition analysis and data replay.
 * No dynamic code evaluation, command construction, ECU I/O or authorization.
 * Unknown functions, missing inputs and invalid arithmetic remain explicit. */
const TS_PRECEDENCE=Object.freeze({'||':1,'&&':2,'|':3,'^':4,'&':5,'==':6,'!=':6,'<':7,'<=':7,'>':7,'>=':7,'<<':8,'>>':8,'+':9,'-':9,'*':10,'/':10,'%':10});
export function compileTsExpression(source){
 let raw=String(source).trim();
 if(raw.startsWith('{')&&raw.endsWith('}'))raw=raw.slice(1,-1).trim();
 if(!raw||raw.length>32768)throw Error('Empty or oversized expression');
 const tokens=[];let at=0;
 while(at<raw.length){
  if(/\s/.test(raw[at])){at++;continue;}
  const s=raw.slice(at),n=s.match(/^(?:0[xX][0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/);
  if(n){tokens.push({kind:'number',value:Number(n[0])});at+=n[0].length;}
  else if(s[0]==='"'||s[0]==="'"){
   const q=s[0];let j=1,value='',closed=false;
   for(;j<s.length;j++){
    if(s[j]===q){closed=true;j++;break;}
    if(s[j]==='\\'&&j+1<s.length){const v=s[++j];value+=v==='n'?'\n':v==='r'?'\r':v==='t'?'\t':v===q||v==='\\'?v:'\\'+v;}
    else value+=s[j];
   }
   if(!closed)throw Error('Unterminated string');tokens.push({kind:'string',value});at+=j;
  }else{
   const id=s.match(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/),op=s.match(/^(?:&&|\|\||==|!=|<=|>=|<<|>>|[+\-*/%<>&|^!~?:(),\[\]])/);
   if(id){tokens.push({kind:'id',value:id[0]});at+=id[0].length;}
   else if(op){tokens.push({kind:'op',value:op[0]});at+=op[0].length;}
   else throw Error('Unsupported expression token at '+at+': '+s.slice(0,20));
  }
  if(tokens.length>4096)throw Error('Expression token limit');
 }
 let p=0,depth=0;
 const peek=()=>tokens[p]?.value,take=()=>tokens[p++],expect=x=>{if(peek()!==x)throw Error('Expected '+x);take();};
 function primary(){
  if(++depth>128)throw Error('Expression nesting limit');
  const t=take();if(!t)throw Error('Unexpected end of expression');
  let node;
  if(t.kind==='op'&&['!','~','-','+'].includes(t.value))node={type:'unary',op:t.value,arg:primary()};
  else if(t.kind==='number'||t.kind==='string')node={type:'literal',value:t.value};
  else if(t.value==='('){node=expr(0);expect(')');}
  else if(t.kind==='id'){
   if(peek()==='('){
    take();const args=[];
    if(peek()!==')'){do{args.push(expr(0));if(peek()!==',')break;take();}while(true);}
    expect(')');node={type:'call',name:t.value,args};
   }else node={type:'symbol',name:t.value};
  }else throw Error('Unexpected '+t.value);
  while(peek()==='['){take();const index=expr(0);expect(']');node={type:'index',array:node,index};}
  depth--;return node;
 }
 function expr(min){
  if(++depth>128)throw Error('Expression nesting limit');
  let left=primary();
  while(Object.hasOwn(TS_PRECEDENCE,peek())&&TS_PRECEDENCE[peek()]>=min){
   const op=take().value,right=expr(TS_PRECEDENCE[op]+1);left={type:'binary',op,left,right};
  }
  if(min===0&&peek()==='?'){take();const yes=expr(0);expect(':');const no=expr(0);left={type:'conditional',condition:left,yes,no};}
  depth--;return left;
 }
 const ast=expr(0);if(p!==tokens.length)throw Error('Unexpected token '+peek());return ast;
}
const TS_PURE_FUNCTIONS=Object.freeze({
 sin:[1,Math.sin],cos:[1,Math.cos],asin:[1,Math.asin],acos:[1,Math.acos],tan:[1,Math.tan],atan:[1,Math.atan],
 sqrt:[1,Math.sqrt],abs:[1,Math.abs],log:[1,Math.log],log10:[1,Math.log10],recip:[1,x=>1/x],
 pow:[2,Math.pow],round:[1,Math.round],floor:[1,Math.floor],ceil:[1,Math.ceil],exp:[1,Math.exp],
 min:[-1,Math.min],max:[-1,Math.max],isNaN:[1,x=>Number.isNaN(x)?1:0]
});
const TS_SPECIAL_FUNCTIONS=new Set(['arrayValue','tableLookup','selectExpression','stringValue','bitStringValue']);
function tsNumeric(v){if(typeof v!=='number'||!Number.isFinite(v))throw Error('Expected finite numeric input');return v;}
function tsInterpolation(array,index){
 if(!Array.isArray(array)||!array.length)throw Error('Missing array data');
 const x=Math.max(0,Math.min(array.length-1,tsNumeric(index))),lo=Math.floor(x),hi=Math.ceil(x);
 return tsNumeric(array[lo])+(tsNumeric(array[hi])-tsNumeric(array[lo]))*(x-lo);
}
function tsAxisIndex(axis,value){
 if(!Array.isArray(axis)||!axis.length)throw Error('Missing lookup axis');
 const x=tsNumeric(value);for(let i=0;i<axis.length;i++){tsNumeric(axis[i]);if(i&&axis[i]<=axis[i-1])throw Error('Axis must increase strictly');}
 if(x<=axis[0])return 0;if(x>=axis.at(-1))return axis.length-1;
 let i=1;while(axis[i]<x)i++;return i-1+(x-axis[i-1])/(axis[i]-axis[i-1]);
}
export function evaluateTsExpression(ast,values={},choiceLists={}){
 const get=name=>{if(!Object.hasOwn(values,name))throw Error('Missing input '+name);return values[name];};
 let budget=16384;
 function e(n,depth=0){
  if(--budget<0||depth>256)throw Error('Evaluation limit');
  const v=x=>e(x,depth+1),num=x=>tsNumeric(v(x)),truth=x=>num(x)!==0;
  if(n.type==='literal')return n.value;
  if(n.type==='symbol')return get(n.name);
  if(n.type==='conditional')return truth(n.condition)?v(n.yes):v(n.no);
  if(n.type==='index'){const arr=v(n.array),i=num(n.index);if(!Array.isArray(arr)||!Number.isSafeInteger(i)||i<0||i>=arr.length)throw Error('Invalid array index');return arr[i];}
  if(n.type==='unary'){const x=num(n.arg);return n.op==='!'?(x===0?1:0):n.op==='~'?~x:n.op==='-'?-x:x;}
  if(n.type==='binary'){
   if(n.op==='&&')return truth(n.left)&&truth(n.right)?1:0;
   if(n.op==='||')return truth(n.left)||truth(n.right)?1:0;
   const a=num(n.left),b=num(n.right);let out;
   switch(n.op){
    case '+':out=a+b;break;case '-':out=a-b;break;case '*':out=a*b;break;case '/':out=a/b;break;case '%':out=a%b;break;
    case '<':return +(a<b);case '<=':return +(a<=b);case '>':return +(a>b);case '>=':return +(a>=b);case '==':return +(a===b);case '!=':return +(a!==b);
    case '&':return a&b;case '|':return a|b;case '^':return a^b;case '<<':return a<<b;case '>>':return a>>b;
    default:throw Error('Unknown operator');
   }return tsNumeric(out);
  }
  if(n.type==='call'){
   const {name,args}=n;
   if(name==='selectExpression'){if(args.length<2)throw Error('Missing alternatives');const i=Math.round(num(args[0]));if(i<0||i>=args.length-1)throw Error('Selection out of bounds');return v(args[i+1]);}
   if(name==='stringValue'){if(args.length!==1)throw Error('Expected one string');const x=v(args[0]);if(typeof x!=='string')throw Error('Expected string input');return x;}
   if(name==='bitStringValue'){if(args.length!==2||args[0].type!=='symbol')throw Error('Expected choice name and index');const k=args[0].name,i=num(args[1]),list=Object.hasOwn(choiceLists,k)?choiceLists[k]:null;if(!Array.isArray(list)||!Number.isInteger(i)||i<0||i>=list.length||typeof list[i]!=='string')throw Error('Missing choice data');return list[i];}
   if(name==='arrayValue'){if(args.length!==2)throw Error('Expected array and index');return tsInterpolation(v(args[0]),num(args[1]));}
   if(name==='tableLookup'){
    if(args.length===3){const array=v(args[0]),axis=v(args[1]);if(!Array.isArray(array)||!Array.isArray(axis)||array.length!==axis.length)throw Error('Lookup shape mismatch');return tsInterpolation(array,tsAxisIndex(axis,num(args[2])));}
    if(args.length===5){const grid=v(args[0]),x=v(args[1]),y=v(args[2]);if(!Array.isArray(grid)||!Array.isArray(x)||!Array.isArray(y)||grid.length!==y.length||grid.some(row=>!Array.isArray(row)||row.length!==x.length))throw Error('Grid shape mismatch');const xi=tsAxisIndex(x,num(args[3])),yi=tsAxisIndex(y,num(args[4]));return tsInterpolation(grid.map(row=>tsInterpolation(row,xi)),yi);}
    throw Error('Unsupported lookup arity');
   }
   if(!Object.hasOwn(TS_PURE_FUNCTIONS,name))throw Error('Function requires an unimplemented or explicit external context: '+name);
   const [arity,fn]=TS_PURE_FUNCTIONS[name];if(arity===-1?!args.length:args.length!==arity)throw Error('Wrong argument count for '+name);
   if(name==='isNaN'){try{return +Number.isNaN(v(args[0]));}catch(err){throw err;}}
   return tsNumeric(fn(...args.map(num)));
  }
  throw Error('Invalid expression node');
 }
 return e(ast);
}
export function inspectTsExpression(ast){
 const dependencies=new Set(),functions=new Set(),stack=[ast];let nodes=0;
 while(stack.length){
  const n=stack.pop();if(++nodes>8192)throw Error('AST size limit');
  if(n.type==='symbol')dependencies.add(n.name);
  if(n.type==='call'){functions.add(n.name);stack.push(...n.args);}
  for(const key of ['arg','left','right','condition','yes','no','array','index'])if(n[key])stack.push(n[key]);
 }
 return {dependencies:[...dependencies].sort(),functions:[...functions].sort(),contextFunctions:[...functions].filter(n=>!Object.hasOwn(TS_PURE_FUNCTIONS,n)&&!TS_SPECIAL_FUNCTIONS.has(n)).sort()};
}
export function auditTsExpressions(text,flags={}){
 const d=buildTsDefinition(text,flags),formulas=[],attributeSyntax=[],functions=new Set(),unresolved=new Set();
 for(const r of d.calculated){
  const expr=r.args[0];
  try{const ast=compileTsExpression(expr),info=inspectTsExpression(ast);for(const f of info.functions)functions.add(f);for(const f of info.contextFunctions)unresolved.add(f);formulas.push({name:r.key,line:r.line,ok:true,...info});}
  catch(err){formulas.push({name:r.key,line:r.line,ok:false,error:String(err.message||err)});}
 }
 for(const r of d.selected.records){
  if(r.section.toLowerCase()==='outputchannels'&&r.value.startsWith('{'))continue;
  const args=splitArgs(r.value);
  for(let i=0;i<args.length;i++){const s=args[i].trim();if(!s.startsWith('{')||!s.endsWith('}'))continue;
   try{const info=inspectTsExpression(compileTsExpression(s));attributeSyntax.push({section:r.section,key:r.key,line:r.line,arg:i,ok:true,...info});for(const f of info.functions)functions.add(f);for(const f of info.contextFunctions)unresolved.add(f);}
   catch(err){attributeSyntax.push({section:r.section,key:r.key,line:r.line,arg:i,ok:false,error:String(err.message||err)});}
  }
 }
 return {offlineOnly:true,formulas:formulas.length,formulaParsed:formulas.filter(x=>x.ok).length,formulaErrors:formulas.filter(x=>!x.ok),attributeExpressions:attributeSyntax.length,attributeParsed:attributeSyntax.filter(x=>x.ok).length,attributeErrors:attributeSyntax.filter(x=>!x.ok),functions:[...functions].sort(),contextFunctions:[...unresolved].sort(),formulaDependencies:formulas};
}
/* Evaluate formula graph on explicit replay data. Never substitute zero for
 * missing ECU inputs, and never use these outputs for actuator permissions. */
function tsCachedCompiler(){
 const cache=new Map();
 return source=>{
  if(!cache.has(source)){try{cache.set(source,{ast:compileTsExpression(source)});}catch(e){cache.set(source,{error:String(e.message||e)});}}
  const entry=cache.get(source);if(entry.error)throw Error(entry.error);return entry.ast;
 };
}
export function replayTsCalculatedChannels(text,flags={},inputs={},choiceLists={}){
 return replayTsCalculatedDefinition(buildTsDefinition(text,flags),inputs,choiceLists,tsCachedCompiler());
}
function replayTsCalculatedDefinition(d,inputs,choiceLists,compile){
 const nodes=new Map(),errors=Object.create(null),values=Object.assign(Object.create(null),inputs),seen=new Set();
 for(const r of d.calculated){
  if(seen.has(r.key)||Object.hasOwn(values,r.key)){errors[r.key]='Duplicate calculated channel or supplied input';nodes.delete(r.key);continue;}
  seen.add(r.key);
  try{nodes.set(r.key,compile(r.args[0]));}catch(err){errors[r.key]=err.message;}
 }
 let progress=true,passes=0;
 while(progress&&nodes.size&&passes++<=d.calculated.length){
  progress=false;
  for(const [name,ast] of nodes){
   try{const result=evaluateTsExpression(ast,values,choiceLists);if(typeof result!=='string')tsNumeric(result);values[name]=result;nodes.delete(name);delete errors[name];progress=true;}
   catch(err){errors[name]=String(err.message||err);}
  }
 }
 return {offlineOnly:true,values,unresolved:errors};
}


/* Decode recorded or synthetic output blocks using the selected definition.
 * The caller supplies bytes; this module does not request ECU data. */
function tsReplayEndian(d){
 if(!d.selected.valid)throw Error('Invalid conditional profile');
 const endian=String(d.protocol.endianness||'').trim().replace(/^"|"$/g,'').toLowerCase();
 if(endian!=='big'&&endian!=='little')throw Error('Unspecified or unsupported byte order');
 return endian==='little';
}
function tsReplayView(bytes,size){
 if(!Number.isSafeInteger(size)||size<1||!ArrayBuffer.isView(bytes)||bytes.BYTES_PER_ELEMENT!==1||bytes.byteLength!==size)throw Error('Byte block length differs from definition');
 return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
}
function decodeTsReplayFields(fields,little,viewFor,inputs,compile=tsCachedCompiler()){
 const values=Object.assign(Object.create(null),inputs),errors=Object.create(null);
 const read=(dv,type,offset)=>{
  switch(type.toUpperCase()){
   case 'U08':return dv.getUint8(offset);case 'S08':return dv.getInt8(offset);
   case 'U16':return dv.getUint16(offset,little);case 'S16':return dv.getInt16(offset,little);
   case 'U32':return dv.getUint32(offset,little);case 'S32':return dv.getInt32(offset,little);
   case 'F32':return dv.getFloat32(offset,little);case 'F64':return dv.getFloat64(offset,little);
   default:throw Error('Unsupported output type');
  }
 };
 const pending=new Map(),seen=new Set();
 for(const f of fields){
  if(seen.has(f.key)||Object.hasOwn(inputs,f.key)){pending.delete(f.key);errors[f.key]='Ambiguous field name';continue;}
  seen.add(f.key);pending.set(f.key,f);
 }
 let progress=true;
 while(progress&&pending.size){
  progress=false;
  for(const [name,f] of pending){
   try{
    const dv=viewFor(f);
    if(!dv)throw Error('Missing calibration page '+f.page);
    if(!f.codecKnown||f.offset+f.byteLength>dv.byteLength)throw Error('Unresolved or out-of-bounds layout');
    const width=TYPES[f.type.toUpperCase()],args=f.args;
    let value;
    if(f.kind==='bits'){
     if(!/^U(?:08|16|32)$/.test(f.type.toUpperCase()))throw Error('Bit storage must be unsigned');
     const bits=args[3]?.match(/^\[\s*(\d+)\s*(?::\s*(\d+))?\s*(?:\+\s*(\d+))?\s*\]$/);
     if(!bits)throw Error('Unsupported bit range');
     const low=Number(bits[1]),high=Number(bits[2]??bits[1]),bias=Number(bits[3]||0);
     if(low>high||high>=width*8)throw Error('Bit range outside storage');
     value=Math.floor(read(dv,f.type,f.offset)/2**low)%2**(high-low+1)+bias;
    }else if(f.kind==='scalar'||f.kind==='array'){
     const pos=f.kind==='array'?4:3;
     const scale=tsNumeric(evaluateTsExpression(compile(args[pos+1]),values));
     const translate=tsNumeric(evaluateTsExpression(compile(args[pos+2]),values));
     const scalar=offset=>tsNumeric((tsNumeric(read(dv,f.type,offset))+translate)*scale);
     if(f.kind==='scalar')value=scalar(f.offset);
     else{
      const shape=args[3].match(/^\[\s*(\d+)\s*(?:x\s*(\d+)\s*)?\]$/i);
      if(!shape)throw Error('Unresolved array dimensions');
      const columns=Number(shape[1]),rows=Number(shape[2]||1),flat=[];
      for(let i=0;i<columns*rows;i++)flat.push(scalar(f.offset+i*width));
      value=shape[2]?Array.from({length:rows},(_,i)=>flat.slice(i*columns,(i+1)*columns)):flat;
     }
    }else throw Error('Unsupported output class');
    values[name]=value;pending.delete(name);delete errors[name];progress=true;
   }catch(err){errors[name]=String(err.message||err);}
  }
 }
 return {offlineOnly:true,values,errors,directCount:seen.size,decodedCount:[...seen].filter(n=>Object.hasOwn(values,n)&&!Object.hasOwn(errors,n)).length};
}

export function decodeTsOutputBlock(text,flags={},bytes,inputs={}){
 const d=buildTsDefinition(text,flags),little=tsReplayEndian(d),dv=tsReplayView(bytes,d.protocol.outputSize);
 return decodeTsReplayFields(d.fields.filter(f=>f.scope==='outputchannels'),little,()=>dv,inputs);
}
/* R66: replay explicitly supplied complete calibration pages, indexed by the
 * one-based INI page number (not a wire page identifier). No ECU I/O. */
export function decodeTsCalibrationPages(text,flags={},pages=new Map(),inputs={}){
 const d=buildTsDefinition(text,flags),little=tsReplayEndian(d),views=new Map();
 if(!(pages instanceof Map))throw Error('Calibration pages must be a Map');
 for(const [page,bytes] of pages){
  if(!Number.isSafeInteger(page)||page<1||page>d.protocol.pageSizes.length)throw Error('Unknown calibration page '+page);
  views.set(page,tsReplayView(bytes,d.protocol.pageSizes[page-1]));
 }
 const result=decodeTsReplayFields(d.fields.filter(f=>f.scope==='constants'),little,f=>views.get(f.page),inputs);
 return {offlineOnly:true,values:result.values,errors:result.errors,constantCount:result.directCount,decodedCount:result.decodedCount};
}
/* Only successful, unambiguous decoded constants become telemetry context. */
export function replayTsSnapshot(text,flags={},pages=new Map(),output,inputs={},choiceLists={}){
 const calibration=decodeTsCalibrationPages(text,flags,pages,inputs);
 const context=Object.assign(Object.create(null),calibration.values);
 for(const key of Object.keys(calibration.errors))delete context[key];
 return {offlineOnly:true,calibration,telemetry:replayTsOutputBlock(text,flags,output,context,choiceLists)};
}
export function replayTsOutputBlock(text,flags={},bytes,inputs={},choiceLists={}){
 return createTsReplayEvaluator(text,flags).replay(bytes,inputs,choiceLists);
}
/* Prepared definition and ASTs are scoped to one immutable INI/profile.
 * Display/replay only: no transport, ECU commands, or control decisions. */
export function createTsReplayEvaluator(text,flags={}){
 const d=buildTsDefinition(text,flags),little=tsReplayEndian(d),compile=tsCachedCompiler();
 const fields=d.fields.filter(f=>f.scope==='outputchannels'),formulaNames=new Set(d.calculated.map(f=>f.key));
 return {outputSize:d.protocol.outputSize,signature:d.protocol.signature,
  replay(bytes,inputs={},choiceLists={}){
   const view=tsReplayView(bytes,d.protocol.outputSize);
   return replayTsPrepared(d,fields,formulaNames,little,view,inputs,choiceLists,compile);
  }};
}
function replayTsPrepared(d,fields,formulaNames,little,view,inputs,choiceLists,compile){
 let seed=Object.assign(Object.create(null),inputs),direct,calculated;
 // Direct scaling can depend on calculated channels and vice versa.
 // Feed only resolved, non-conflicting calculated values into the next
 // byte-decoding pass; the next expression pass recomputes those values.
 for(let pass=0;pass<=Math.min(128,d.calculated.length+1);pass++){
  direct=decodeTsReplayFields(fields,little,()=>view,seed,compile);
  const base=Object.assign(Object.create(null),direct.values);
  for(const k of formulaNames)if(!Object.hasOwn(inputs,k))delete base[k];
  calculated=replayTsCalculatedDefinition(d,base,choiceLists,compile);
  const next=Object.assign(Object.create(null),inputs);
  for(const k of formulaNames)if(Object.hasOwn(calculated.values,k)&&!Object.hasOwn(calculated.unresolved,k)&&!Object.hasOwn(inputs,k))next[k]=calculated.values[k];
  const a=Object.keys(next),b=Object.keys(seed);
  if(a.length===b.length&&a.every(k=>Object.hasOwn(seed,k)&&Object.is(next[k],seed[k])))break;
  if(pass===Math.min(128,d.calculated.length+1))throw Error('Cross-channel dependency iteration limit');
  seed=next;
 }
 return {offlineOnly:true,directCount:direct.directCount,decodedCount:direct.decodedCount,directErrors:direct.errors,values:calculated.values,formulaErrors:calculated.unresolved};
}

/* Explicit fixture import format for the browser replay inspector. */
export function parseTsReplayFixture(text){
 if(typeof text!=='string'||text.length>16*1024*1024)throw Error('Fixture exceeds 16 MiB');
 const f=JSON.parse(text);
 if(!f||typeof f!=='object'||Array.isArray(f)||typeof f.signature!=='string'||!f.signature||typeof f.output!=='string')throw Error('Fixture requires signature and output hex');
 const pages=new Map(),raw=f.pages??{};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Pages must be an object');
 for(const [key,value] of Object.entries(raw)){
  if(!/^[1-9][0-9]*$/.test(key)||!Number.isSafeInteger(Number(key))||typeof value!=='string')throw Error('Invalid page entry');
  pages.set(Number(key),unhex(value));
 }
 return {signature:f.signature,output:unhex(f.output),pages};
}


// Presentation catalogue: never fabricates addresses, scaling or write eligibility.
export function iniPresentationCatalog(text,def,structure=tunerStructure(text)){
 const fields=new Map(),byName=new Map(),paths=new Map(),rawEntries=[];
 const key=(page,name)=>page+':'+name;
 for(const f of def?.cal||[]){
   fields.set(key(f.page,f.name),f);
   if(!byName.has(f.name))byName.set(f.name,[]);byName.get(f.name).push(f);
 }
 for(const cat of structure.categories){
   for(const item of [...cat.items,...cat.groups.flatMap(g=>g.items)]){
     const loc=[cat.name,item.group,item.label].filter(Boolean);
     const resolved=structure.resolve(item.id);
     const names=[...resolved.fields.map(f=>[f.name,f.label]),...resolved.tables.flatMap(t=>[t.x,t.y,t.z].filter(Boolean).map(n=>[n,n]))];
     const curve=structure.curveMap.get(item.id);if(curve)for(const n of [curve.x,curve.y])if(n)names.push([n,n]);
     for(const [name,label] of names){if(!paths.has(name))paths.set(name,[]);paths.get(name).push({loc,label});}
   }
 }
 let section='',page=1;
 const declared=new Set();
 for(const original of String(text).replace(/\r/g,'').split('\n')){
   const line=stripComment(original);if(!line)continue;
   const sec=line.match(/^\[([^\]]+)\]/);if(sec){section=sec[1].toLowerCase();continue;}
   if(section!=='constants')continue;
   const eq=line.indexOf('=');if(eq<1)continue;
   const name=line.slice(0,eq).trim(),value=line.slice(eq+1).trim();
   if(name.toLowerCase()==='page'){const p=Number(value);if(Number.isInteger(p)&&p>0)page=p;continue;}
   const kind=(splitArgs(value)[0]||'').trim().toLowerCase();
   if(!['scalar','array','bits','string'].includes(kind))continue;
   const id=key(page,name);declared.add(id);
   rawEntries.push({id,name,page,kind,field:fields.get(id)||null,source:value,locations:paths.get(name)||[]});
 }
 // Preserve decoded entries even when a nonliteral page expression was used.
 for(const [id,f] of fields)if(!declared.has(id))rawEntries.push({id,name:f.name,page:f.page,kind:f.kind,field:f,source:'',locations:paths.get(f.name)||[]});
 const grouped=new Map();
 for(const row of rawEntries){
   const prior=grouped.get(row.id);
   if(!prior)grouped.set(row.id,{...row,declarations:[row.source]});
   else if(!prior.declarations.includes(row.source))prior.declarations.push(row.source);
 }
 const entries=[...grouped.values()];
 const channels=new Map((def?.channels||[]).map(f=>[f.name,f]));
 const channelGroups=new Map(),seen=new Set();let group='Other INI gauges';
 for(const line of lines(text,'GaugeConfigurations')){
   const eq=line.indexOf('=');if(eq<1)continue;
   const name=line.slice(0,eq).trim(),a=args(line.slice(eq+1));
   if(name.toLowerCase()==='gaugecategory'){group=a[0]||'Other INI gauges';continue;}
   const field=channels.get(a[0]);if(!field||seen.has(field.name))continue;
   if(!channelGroups.has(group))channelGroups.set(group,[]);
   channelGroups.get(group).push({field,label:a[1]||field.name});seen.add(field.name);
 }
 const other=[...channels.values()].filter(f=>!seen.has(f.name)).map(field=>({field,label:field.name}));
 if(other.length)channelGroups.set('Other INI outputs',other);
 return {entries,channelGroups,rawDeclarationCount:rawEntries.length,missingCodec:entries.filter(r=>!r.field).length};
}
