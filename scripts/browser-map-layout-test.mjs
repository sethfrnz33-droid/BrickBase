import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadAxisReversed,mapRow,mapCellNeighbor,copyPreviewField} from '../playground/browser/map-layout.mjs';
import {parseIni,parseTsReplayFixture,relative,getValue,tunerStructure} from '../playground/browser/core.mjs';

import {analyzeDefinition} from '../playground/audit-worker.mjs';
import {productionRequest} from '../checkout/worker.mjs';

test('high load appears above low load without sorting nonmonotonic bins',()=>{
 assert.equal(loadAxisReversed([20,50,100]),true);
 for(const a of [[100,50,20],[20,10,50],[20,20,50],[20,NaN],[20],[]])assert.equal(loadAxisReversed(a),false);
 assert.deepEqual([0,1,2].map(r=>mapRow(r,3,true)),[2,1,0]);
});
test('keyboard follows visual direction, no left/right row wrapping',()=>{
 for(const flipped of [true,false]){
  const top=flipped?6:0,bottom=flipped?0:6;
  assert.equal(mapCellNeighbor(top,3,3,'ArrowUp',flipped),top);
  assert.equal(mapCellNeighbor(top,3,3,'ArrowDown',flipped),3);
  assert.equal(mapCellNeighbor(bottom,3,3,'ArrowDown',flipped),bottom);
  assert.equal(mapCellNeighbor(3,3,3,'ArrowLeft',flipped),3);
  assert.equal(mapCellNeighbor(5,3,3,'ArrowRight',flipped),5);
 }
});
test('saved Proteus VE map uses original cells and axes from matching MSQ',async()=>{
 const raw=await readFile('playground/demo-project/rusefi_proteus_f7.ini','utf8');
 const xml=await readFile('playground/demo-project/CurrentTune.msq','utf8');
 const constants=[...xml.matchAll(/<constant\b([^>]+)>([^<]+)<\/constant>/g)].map(([,attrs,text])=>{
  const attr=k=>attrs.match(new RegExp('(?:^| )'+k+'="([^"]*)"'))?.[1]??null;
  return {key:attr('name'),units:attr('units'),rows:attr('rows'),cols:attr('cols'),text:text.trim()};
 }).filter(c=>['veTable','veLoadBins','veRpmBins','veOverrideMode','fuelAlgorithm','useMetricOnInterface'].includes(c.key));
 assert.equal(constants.length,6);
 const msq={name:'CurrentTune.msq',signature:xml.match(/<versionInfo\b[^>]+signature="([^"]+)"/)?.[1],constants};
 const result=analyzeDefinition({raw,msq,demo:true});
 const f=parseTsReplayFixture(result.msqFixture);
 const d=parseIni(raw);
 assert.equal(f.signature,d.signature);
 const table=tunerStructure(raw).tables.find(t=>t.z==='veTable');
 assert.ok(table);
 const [map,x,y]=[table.z,table.x,table.y].map(name=>d.cal.find(x=>x.name===name));
 const bins=y=>Array.from({length:y.width*y.height},(_,i)=>getValue(copyPreviewField(y,f.pages),relative(y,y.offset),i,d.endianness));
 const loads=result.msq.values[y.name],rpms=bins(x), cellValues=bins(map);
 assert.equal(loads[0],15);
 assert.ok(loads.at(-1)>loads[0]);
 assert.ok(loadAxisReversed(loads));
 assert.ok(rpms[0]<rpms.at(-1));
 assert.ok(loads[mapRow(0,map.height,true)]>loads[mapRow(map.height-1,map.height,true)]);
 const lastRowFirstCell=(map.height-1)*map.width;
 assert.equal(cellValues[mapRow(0,map.height,true)*map.width],cellValues[lastRowFirstCell]);
 assert.ok(cellValues.some(v=>v>0));
 assert.equal(copyPreviewField({...map,offset:-1},f.pages),null);
 const copied=copyPreviewField(map,f.pages);
 const first=f.pages.get(map.page)[map.offset];
 copied[0]^=255;
 assert.equal(f.pages.get(map.page)[map.offset],first);
});
test('audit worker isolation and browser sandbox stay in place',async()=>{
 const env={ASSETS:{fetch:async()=>new Response('asset',{headers:{'content-type':'text/javascript'}})}};
 const audit=await productionRequest(new Request('https://brickecu.com/playground/audit-worker.mjs?v=17'),env);
 assert.equal(audit.headers.get('cross-origin-embedder-policy'),'require-corp');
 const module=await productionRequest(new Request('https://brickecu.com/playground/browser/map-layout.mjs'),env);
 assert.equal(module.status,200);
 assert.match(module.headers.get('content-security-policy'),/connect-src 'none'/);
 const html=await readFile('playground/index.html','utf8');
 assert.match(html,/<iframe id="native"[^>]+sandbox="allow-scripts"/);
});
