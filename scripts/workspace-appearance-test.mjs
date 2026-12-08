import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const root=new URL('../playground/browser/',import.meta.url);
const html=readFileSync(new URL('index.html',root),'utf8');
const css=readFileSync(new URL('app.css',root),'utf8');
const js=readFileSync(new URL('app.js',root),'utf8');
const code=js.match(/\/\* WORKSPACE_APPEARANCE_BEGIN[\s\S]+?\/\* WORKSPACE_APPEARANCE_END \*\//)?.[0];
test('workspace styles are validated, persisted and presentation-only',()=>{
 assert.ok(code);assert.doesNotMatch(code,/fetch\(|\bS\.|render\(|\bapi\(|\bts\(/);
 for(const style of ['brick','ts','haltech','link'])assert.match(html,new RegExp('value="'+style+'"'));
 for(const style of ['ts','haltech','link'])assert.ok(css.includes('[data-workspace-style="'+style+'"]'));
 const mount=(saved,blocked=false)=>{
  const control={value:'',addEventListener(type,fn){this[type]=fn;}},root={dataset:{}},storage={value:saved,getItem(){if(blocked)throw Error('blocked');return this.value},setItem(key,v){if(blocked)throw Error('blocked');this.value=v}};
  vm.runInNewContext(code,{document:{getElementById:()=>control,documentElement:root},localStorage:storage});
  return {control,root,storage};
 };
 const a=mount('link');assert.equal(a.root.dataset.workspaceStyle,'link');
 for(const style of ['ts','haltech','brick','link']){a.control.value=style;a.control.change();assert.equal(a.root.dataset.workspaceStyle,style);assert.equal(a.storage.value,style);}
 a.control.value='unknown';a.control.change();assert.equal(a.root.dataset.workspaceStyle,'brick');
 const b=mount(null,true);b.control.value='haltech';b.control.change();assert.equal(b.root.dataset.workspaceStyle,'haltech');
 assert.equal(mount('bad').root.dataset.workspaceStyle,'brick');
});

