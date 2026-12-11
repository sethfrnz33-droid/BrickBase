import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import vm from 'node:vm';
import {previewGeometry} from './browser-viewport.mjs';

assert.deepEqual(previewGeometry('desktop',770),{width:1280,height:820,label:'Desktop',scale:770/1280});
assert.deepEqual(previewGeometry('phone',770),{width:390,height:844,label:'Phone',scale:1});
assert.equal(previewGeometry('phone',320).scale,320/390);
assert.equal(previewGeometry('constructor',640).width,1280);
assert.equal(previewGeometry('desktop',0).scale,1);

function mount({isPhone=false, width=770, storage=new Map()}={}){
 const style=new Map(),listeners={};
 const viewport={clientWidth:width,style:{setProperty(k,v){style.set(k,v);}}};
 const status={textContent:''};
 const buttons=['desktop','phone'].map(mode=>({
  dataset:{browserView:mode},attributes:{},
  setAttribute(k,v){this.attributes[k]=v;},
  addEventListener(type,action){assert.equal(type,'click');this.click=action;},
 }));
 const media={matches:isPhone,addEventListener(type,action){listeners[type]=action;}};
 class Observer{constructor(cb){listeners.resize=cb;}observe(node){assert.equal(node,viewport);}}
 const document={getElementById(id){return {'browser-view-viewport':viewport,'browser-view-size':status}[id];},querySelectorAll(){return buttons;}};
 const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)};
 const source=fs.readFileSync(new URL('./browser-viewport.mjs',import.meta.url),'utf8');
 vm.runInNewContext(source.replace('export function','function'),{document,ResizeObserver:Observer,matchMedia:()=>media,localStorage});
 return {style,listeners,buttons,status,media,viewport,storage};
}
const desktop=mount();
assert.equal(desktop.style.get('--browser-guest-width'),'1280px');
assert.equal(desktop.buttons[0].attributes['aria-pressed'],'true');
assert.match(desktop.status.textContent,/Desktop viewport · 1280 × 820 · fit to panel/);
desktop.buttons[1].click();
assert.equal(desktop.style.get('--browser-guest-width'),'390px');
assert.equal(desktop.buttons[1].attributes['aria-pressed'],'true');
desktop.viewport.clientWidth=320;
desktop.listeners.resize();
assert.equal(desktop.style.get('--browser-guest-scale'),String(320/390));
const restored=mount({storage:desktop.storage});
assert.equal(restored.style.get('--browser-guest-width'),'390px');
const phone=mount({isPhone:true});
assert.equal(phone.style.get('--browser-guest-width'),'390px');
phone.media.matches=false;
phone.listeners.change();
assert.equal(phone.style.get('--browser-guest-width'),'1280px');
phone.buttons[0].click();
phone.media.matches=true;
phone.listeners.change();
assert.equal(phone.style.get('--browser-guest-width'),'1280px');
console.log('15 browser viewport checks passed');
