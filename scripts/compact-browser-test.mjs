import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {tunerStructure} from '../playground/browser/core.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const app=read('playground/browser/app.js');
const css=read('playground/browser/workspace.css');

test('compact menus retain every INI leaf, all categories and the active screen',()=>{
 const source=app.slice(app.indexOf('function compactTuneItemIcon('),app.indexOf('function tuning(){'));
 const scope=vm.createContext({S:{tsSelected:''},dsCategoryIcon:()=>0,dsIcon:i=>'<img alt="" data-icon="'+i+'">',escapeHTML:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')});
 vm.runInContext(source,scope);
 const render=scope.compactTuneMenus;
 const tree=tunerStructure(read('playground/demo-project/rusefi_proteus_f7.ini'));
 scope.S.tsSelected=[...tree.itemById.keys()][0];
 const markup=render(tree);
 const leaves=tree.categories.flatMap(c=>c.entries.flatMap(e=>e.kind==='item'?[e.value]:e.value.items));
 assert.equal((markup.match(/data-compact-item=/g)||[]).length,leaves.length);
 for(const c of tree.categories)assert.ok(markup.includes(scope.escapeHTML(c.name)),c.name);
 assert.match(markup,/aria-current="true"/);
 assert.match(markup,/>Fuel<\/span><\/summary>/);
 assert.match(markup,/>Ignition<\/span><\/summary>/);
 assert.match(markup,/>More<\/span><\/summary>/);
 const unknown=render({categories:[{name:'Custom <Firmware>',entries:[{kind:'item',value:{id:'custom"item',label:'<Target>'}}]}]});
 assert.match(unknown,/>ECU menus<\/span><\/summary>/);
 assert.match(unknown,/custom&quot;item/);
 assert.doesNotMatch(unknown,/<Target>/);
 const ve=leaves.find(x=>x.section==='Fuel'&&x.label==='VE');
 assert.ok(ve);
 assert.equal(scope.compactTuneItemIcon(tree,ve.id),11);
 assert.match(markup,/<img alt="" data-icon="11"><span>VE<\/span>/);
 assert.equal(scope.compactTuneItemIcon({dialogs:new Map([['cycle',{layout:[{id:'cycle'}]}]])},'cycle'),12);
});

test('single work surface keeps tools behind a disclosure and map entry read-only',()=>{
 const overview=app.slice(app.indexOf('function overview(){'),app.indexOf('function gauges(){'));
 const tuning=app.slice(app.indexOf('function tuning(){'),app.indexOf('function iniMapCard('));
 assert.match(overview,/compactTuneMenus/);
 assert.match(overview,/dash-tools/);
 assert.match(overview,/Telemetry details/);
 assert.doesNotMatch(overview,/QUICK ACCESS|ECU HEALTH/);
 assert.doesNotMatch(tuning,/tune-browser|ts-tree|tune-start-tiles/);
 assert.match(app,/if\(compactItem\)\{[^\n]+if\(!chooseTsItem\(id\)\)return/);
 assert.match(app,/S\.iniRevision==='website-demo'&&t\?\.z/);
 assert.match(app,/if\(e\?\.preview\)return/);
 assert.match(css,/@media \(max-width:760px\)/);
});
