import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile,stat } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'.');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.json':'application/json','.png':'image/png'};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  let path=resolve(root,'.'+decodeURIComponent(url.pathname));
  if(path!==root&&!path.startsWith(root+sep))throw Error('bad path');
  if((await stat(path)).isDirectory())path=resolve(path,'index.html');
  const data=await readFile(path);
  res.writeHead(200,{'content-type':types[extname(path)]||'application/octet-stream','cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp','cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' blob:; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"});res.end(req.method==='HEAD'?undefined:data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--disable-dev-shm-usage','--no-sandbox']});
 const rootPage=await browser.newPage({viewport:{width:1440,height:1000}});let page=rootPage;
 page.on('console',msg=>{if(msg.type()==='error')console.log('browser:',msg.text());});
 page.on('pageerror',e=>console.log('page error:',e.message));
 await page.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base||u.protocol==='blob:'||u.protocol==='data:'?r.continue():r.abort();});
 await page.goto(base+'/playground/native/?sw=1');
 assert.equal(await page.evaluate(()=>crossOriginIsolated),true);
 await page.locator('#build-dialog[open]').waitFor();
 await page.locator('[data-aspiration="na"]').click();
 assert.equal(await page.locator('#build-boost-row').isVisible(),false);
 await page.locator('[data-aspiration="turbo"]').click();
 await page.locator('#build-boostPsi').fill('12');
 await page.locator('#build-save').click();
 assert.equal(await page.locator('#build-dialog').isVisible(),false);
 await page.reload();
 await page.locator('#build-active').filter({hasText:'12 psi'}).waitFor();
 assert.equal(await page.locator('#build-dialog').isVisible(),false);
 await page.locator('#build-open').click();
 assert.equal(await page.locator('#build-boostPsi').inputValue(),'12');
 await page.locator('#build-defaults').click();
 assert.equal(await page.locator('#brick-ini').isVisible(),true);assert.equal(await page.locator('#brick-msq').isVisible(),true);
 assert.equal(await page.evaluate(()=>{const e=document.querySelector('#setup-panel');return [...e.querySelectorAll('input,select')].every(x=>x.getBoundingClientRect().right<=e.getBoundingClientRect().right+1);}),true);
 const layout=await page.evaluate(()=>{const a=document.querySelector('.console').getBoundingClientRect(),b=document.querySelector('.engine-stim').getBoundingClientRect();return {side:b.left>=a.right-1,aligned:Math.abs(a.top-b.top)<12};});assert.ok(layout.side&&layout.aligned,JSON.stringify(layout));
 const fixture=await readFile(resolve(root,'playground/sample.ini'),'utf8');
 assert.match(fixture,/\[Menu\]\s*menuDialog\s*=\s*main\b/i,'Native demo must declare its main menu');
 const mixtureFixture=fixture.replace('demoGain = scalar','useMetricOnInterface = bits, U08, 2, [0:0], "Imperial", "Metric"\nfuelAlgorithm = bits, U08, 2, [1:2], "MAP", "TPS", "MAF", "Other"\nveOverrideMode = bits, U08, 2, [3:4], "None", "MAP", "TPS", "Other"\ndemoGain = scalar').replace('loadBins = array, U16, 12, [4], "kPa", 1, 0, 20, 100, 0','loadBins = array, U16, 12, [4], "kPa", {!(veOverrideMode == 1 || (veOverrideMode == 0 && fuelAlgorithm == 0)) || useMetricOnInterface ? 1 : 0.145038}, 0, 20, 100, 0').replace('yBins = loadBins, map','yBins = loadBins, mapDisplay').replace('rpmK = { rpm / 1000 }','mapDisplay = { useMetricOnInterface ? map : map * 0.145038 }\nrpmK = { rpm / 1000 }').replace('ochBlockSize = 12','ochBlockSize = 14').replace('rpmK = { rpm / 1000 }','lambda = scalar, U16, 12, "", 0.001, 0\nrpmK = { rpm / 1000 }');
 await rootPage.goto(base+'/playground/?sw=1&manual=1&sample=small');
 assert.equal(await rootPage.evaluate(()=>crossOriginIsolated),true);
 await rootPage.locator('#lab-status').filter({hasText:'Local analysis complete'}).waitFor({timeout:30000});
 // Verify the guide never scrolls, and controls remain usable with it open.
 for(const viewport of [{width:1440,height:1000},{width:390,height:740}]){
  await rootPage.setViewportSize(viewport);
  await rootPage.locator('#tour-open').click();
  for(const name of ['stations','engine-build','drive-profile','engine-presets','project-files','included-project','compatibility-stats']){
   await rootPage.waitForFunction(n=>document.querySelector('.tour-highlight')?.dataset.tour===n||n==='compatibility-stats'&&document.querySelector('.tour-highlight')?.dataset.tour==='compatibility-overview',name);
   const before=await rootPage.evaluate(()=>({x:scrollX,y:scrollY}));
   await rootPage.locator('[data-tour="'+name+'"]').scrollIntoViewIfNeeded();
   await rootPage.waitForTimeout(120);
   const bounds=await rootPage.evaluate(()=>{const c=document.querySelector('#demo-tour').getBoundingClientRect();return {fits:c.left>=0&&c.top>=0&&c.right<=innerWidth+1&&c.bottom<=innerHeight+1,nonModal:!document.querySelector('#demo-tour').matches(':modal'),transparent:getComputedStyle(document.querySelector('#tour-spotlight')).pointerEvents==='none'};});
   assert.ok(bounds.fits&&bounds.nonModal&&bounds.transparent,JSON.stringify({name,viewport,bounds}));
   if(name==='engine-build'){await rootPage.locator('#build-open').click();await rootPage.locator('#build-dialog[open]').waitFor();await rootPage.locator('#build-close').click();}
   if(name==='project-files'){await rootPage.locator('#ini').setInputFiles({name:'guide-test.ini',mimeType:'text/plain',buffer:Buffer.from(fixture)});await rootPage.locator('#lab-status').filter({hasText:'Local analysis complete'}).waitFor({timeout:30000});}
   const scroll=await rootPage.evaluate(()=>({x:scrollX,y:scrollY}));
   await rootPage.locator('#tour-next').click();await rootPage.waitForTimeout(100);
   assert.deepEqual(await rootPage.evaluate(()=>({x:scrollX,y:scrollY})),scroll,'Guide must not change page scroll');
  }
  assert.equal(await rootPage.locator('#tour-spotlight').isVisible(),false);
  assert.equal(await rootPage.locator('.tour-highlight').count(),0);
  if(viewport.width===390){
   await rootPage.locator('body.phone-mode').waitFor();
   await rootPage.locator('#view-mode-toggle').click();await rootPage.locator('body.desktop-forced').waitFor();
   await rootPage.locator('#view-mode-toggle').click();await rootPage.locator('body.phone-mode').waitFor();
   const child=await (await rootPage.locator('#ds-frame').elementHandle()).contentFrame();await child.locator('body.phone-console').waitFor();
   const sizes=await child.evaluate(()=>{const a=document.querySelector('#upper-screen').getBoundingClientRect(),b=document.querySelector('#lower-screen').getBoundingClientRect(),c=document.querySelector('#touch-controls').getBoundingClientRect();return {sameWidth:Math.abs(a.width-b.width)<2,below:c.top>=b.bottom-1};});assert.ok(sizes.sameWidth&&sizes.below,JSON.stringify(sizes));
  }
 }
 await rootPage.setViewportSize({width:1440,height:1000});
 await rootPage.locator('#ini').setInputFiles({name:'mixture-test.ini',mimeType:'text/plain',buffer:Buffer.from(mixtureFixture)});
 await rootPage.locator('#lab-status').filter({hasText:'Local analysis complete'}).waitFor({timeout:30000});
 const child=await rootPage.locator('#ds-frame').elementHandle();page=await child.contentFrame();
 await page.waitForSelector('body.embedded-kiosk');
 assert.equal(await page.evaluate(()=>crossOriginIsolated),true);
 assert.equal(await page.locator('#brick-ini').isVisible(),false);
 assert.equal(await page.locator('#brick-msq').isVisible(),false);
 await page.locator('#cpu-clock').selectOption('50');
 await rootPage.locator('#native-launch').click();
 assert.equal(new URL(rootPage.url()).pathname,'/playground/');
 console.log('Single-page kiosk: shared uploaded INI, no duplicate file pickers, isolated native frame.');
 await page.waitForFunction(()=>document.querySelector('#s-status')?.classList.contains('good')&&Number(document.querySelector('#s-frames')?.textContent)>15,{},{timeout:180000});
 await page.waitForFunction(()=>{const c=document.querySelector('#screen'),ctx=c.getContext('2d');if(!ctx)return false;const d=ctx.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=32)if(d[i]+d[i+1]+d[i+2]>80)n++;return n>100;},{},{timeout:60000});
 // Verify two independent native-ratio screens and exact source crops in software mode.
 const geometry=await page.evaluate(()=>{const s=document.querySelector('#screen'),a=document.querySelector('#upper-screen'),b=document.querySelector('#lower-screen'),ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();return {source:[s.width,s.height],upper:[a.width,a.height],lower:[b.width,b.height],upperRatio:ar.width/ar.height,lowerRatio:br.width/br.height,gap:br.top-ar.bottom,scale:br.width/ar.width};});
 assert.deepEqual(geometry.upper,[400,240]);assert.deepEqual(geometry.lower,[320,240]);
 assert.ok(Math.abs(geometry.upperRatio-5/3)<.01&&Math.abs(geometry.lowerRatio-4/3)<.01&&geometry.gap>0&&Math.abs(geometry.scale-.8)<.02,JSON.stringify(geometry));
 const physical=await page.evaluate(()=>{
 const rect=q=>document.querySelector(q).getBoundingClientRect(),lid=rect('.lid'),base=rect('.shell'),top=rect('.upper-display'),bottom=rect('.lower-display'),circle=rect('.left .stick'),dpad=rect('.dpad'),cstick=rect('.right .stick'),abxy=rect('.abxy'),system=rect('.system');
 return {lidRatio:lid.height/lid.width,baseRatio:base.height/base.width,topWidth:top.width/lid.width,bottomWidth:bottom.width/base.width,controlsBeside:circle.right<bottom.left&&dpad.right<bottom.left&&cstick.left>bottom.right&&abxy.left>bottom.right&&system.left>bottom.right,controlOrder:circle.bottom<dpad.top&&cstick.bottom<abxy.top&&abxy.bottom<system.top};
 });
 assert.ok(Math.abs(physical.lidRatio-.51)<.02&&Math.abs(physical.baseRatio-.50)<.02&&Math.abs(physical.topWidth-.67)<.02&&Math.abs(physical.bottomWidth-.536)<.02&&physical.controlsBeside&&physical.controlOrder,JSON.stringify(physical));
 await page.waitForFunction(()=>{const s=document.querySelector('#screen'),a=document.querySelector('#upper-screen'),b=document.querySelector('#lower-screen');const expected=document.createElement('canvas');expected.width=400;expected.height=240;const c=expected.getContext('2d',{alpha:false});c.imageSmoothingEnabled=false;function same(view,x,y,w,h){expected.width=view.width;expected.height=view.height;c.imageSmoothingEnabled=false;c.drawImage(s,x,y,w,h,0,0,view.width,view.height);const d=c.getImageData(0,0,view.width,view.height).data,e=view.getContext('2d').getImageData(0,0,view.width,view.height).data;return d.every((v,i)=>v===e[i]);}return same(a,0,0,s.width,s.height/2)&&same(b,s.width/10,s.height/2,s.width*.8,s.height/2);},{},{timeout:60000});
 console.log('Separate native screen crops and physical aspect ratios verified:',JSON.stringify(geometry));
 const msqTest=await page.evaluate(async()=>{const {parseMsq,encodeMsq}=await import('/playground/msq.mjs');const raw=await (await fetch('/playground/sample.ini')).text();const tune=parseMsq('<msq><versionInfo signature="BrickOS playground example"/><page number="0"><constant name="demoGain">42</constant></page></msq>');const r=encodeMsq(raw,{},tune,{native:true});return {imported:r.imported,first:r.pages.get(1)?.[0]};});assert.deepEqual(msqTest,{imported:1,first:42});
 const before=Number(await page.locator('#s-frames').textContent());
 await rootPage.keyboard.down('KeyE');await page.waitForFunction(()=>document.querySelector('#shoulder-combo').dataset.held==='true');await rootPage.keyboard.up('KeyE');await page.waitForFunction(()=>document.querySelector('#shoulder-combo').dataset.held==='false');
 await rootPage.keyboard.press('ArrowDown');await rootPage.keyboard.press('x');
 await page.waitForFunction(n=>Number(document.querySelector('#s-frames')?.textContent)>n+10,before,{timeout:60000});
 const sharedBefore=await rootPage.locator('#stim-rpm').inputValue();await rootPage.locator('#browser-tab').click();await rootPage.locator('#stim-rpm').fill('1234');await rootPage.locator('#ds-tab').click();assert.equal(await rootPage.locator('#stim-rpm').inputValue(),'1234');assert.equal(await rootPage.locator('#shared-sim').count(),1);assert.equal(await rootPage.locator('#shared-sim').isVisible(),true);
 const manifest=JSON.parse(await readFile(resolve(root,'playground/native/manifest.json'),'utf8'));
 assert.equal(manifest.stimProtocol,2,"Native simulator protocol must be verified before publishing");
 assert.equal(manifest.traceProtocol,1,"Native map tracer is required; do not publish a guest without it");
 {
  await rootPage.locator('#stim-idle').click();
  if(manifest.traceProtocol){
   await rootPage.locator('#map-open').click();
   await page.waitForFunction(()=>document.querySelector('#native-trace')?.dataset.valid==='1'&&Math.abs(Number(document.querySelector('#native-trace')?.dataset.x)-850)<1,{},{timeout:90000});
   // The trace mailbox is not enough: verify the actual upper LCD contains the native cream crosshair.
   // This fixture is a 4x4 grid: map_geometry uses x=47, y=11, cw=87.5, ch=46.
   const visibleCursor=()=>{const el=document.querySelector('#native-trace'),cv=document.querySelector('#upper-screen'),ctx=cv.getContext('2d');
    const x=Number(el.dataset.px),y=Number(el.dataset.py);if(!Number.isFinite(x)||!Number.isFinite(y))return false;
    const data=ctx.getImageData(0,0,cv.width,cv.height).data,scale=cv.width/400;
    const white=(x,y)=>{const i=(Math.round(y*scale)*cv.width+Math.round(x*scale))*4;return data[i]>225&&data[i+1]>225&&data[i+2]>225;};
    for(const vx of [x,3-x])for(const vy of [y,3-y]){const cx=47+(vx+.5)*87.5,cy=11+(vy+.5)*46;
      if([-5,-3,0,3,5].every(d=>white(cx+d,cy)&&white(cx,cy+d)))return true;}
    return false;};
   await page.waitForFunction(visibleCursor,{},{timeout:30000});
   const old=await page.locator('#native-trace').getAttribute('data-py');
   await rootPage.locator('#stim-cruise').click();
   await page.waitForFunction(old=>{const e=document.querySelector('#native-trace');return e.dataset.valid==='1'&&Math.abs(Number(e.dataset.x)-2800)<1&&Math.abs(Number(e.dataset.y)-65)<.1&&e.dataset.py!==old;},old,{timeout:90000});
   await page.waitForFunction(visibleCursor,{},{timeout:30000});
   console.log('Native fuel-table trace moved through conditional INI axes. FPS:',await page.locator('#fps').textContent());
   await rootPage.locator('#stim-idle').click();
  }
  await page.waitForFunction(()=>Number(document.querySelector('#stim-readback [data-channel="rpm"]')?.dataset.value)===850,{},{timeout:90000});
  await rootPage.locator('#stim-cruise').click();
  await page.waitForFunction(()=>Number(document.querySelector('#stim-readback [data-channel="rpm"]')?.dataset.value)===2800&&Number(document.querySelector('#stim-readback [data-channel="map"]')?.dataset.value)===65,{},{timeout:90000});
  await rootPage.locator('#stim-rpm').fill('4200');
  await page.waitForFunction(()=>Number(document.querySelector('#stim-readback [data-channel="rpm"]')?.dataset.value)===4200,{},{timeout:30000});
  await rootPage.locator('#stim-stop').click();
  await page.waitForFunction(()=>Number(document.querySelector('#stim-readback [data-channel="rpm"]')?.dataset.value)===0,{},{timeout:30000});
  assert.equal(await rootPage.locator('#stim-box-afr').isVisible(),true);
  assert.equal(await rootPage.locator('#stim-box-lambda').isVisible(),true);
  await rootPage.locator('#stim-afr').fill('12');
  await page.waitForFunction(()=>Math.abs(Number(document.querySelector('#stim-readback [data-channel="afr"]')?.dataset.value)-12)<.01&&Math.abs(Number(document.querySelector('#stim-readback [data-channel="lambda"]')?.dataset.value)-12/14.7)<.001,{},{timeout:30000});
  await rootPage.locator('#build-open').click();
  await rootPage.locator('#stim-stoich').fill('10');
  await rootPage.locator('#build-save').click();
  await page.waitForFunction(()=>Math.abs(Number(document.querySelector('#stim-readback [data-channel="afr"]')?.dataset.value)-8.2)<.01&&Math.abs(Number(document.querySelector('#stim-readback [data-channel="lambda"]')?.dataset.value)-.82)<.001,{},{timeout:30000});
  await rootPage.locator('#build-open').click();
  await rootPage.locator('#stim-stoich').fill('14.7');
  await rootPage.locator('#build-save').click();
  console.log('Native AFR and lambda linked, including adjustable stoichiometric AFR.');
  await rootPage.locator('#stim-profile').selectOption('track');
  await rootPage.locator('#stim-play').click();
  await page.waitForFunction(()=>Number(document.querySelector('#stim-readback [data-channel="rpm"]')?.dataset.value)>4000,{},{timeout:30000});
  await rootPage.locator('#stim-play').click();
  assert.equal(await rootPage.locator('#stim-play').getAttribute('aria-pressed'),'false');
  console.log('Native driving profile verified through guest RPM readback.');
  console.log('Native telemetry readback verified: RPM 850 -> 2800 -> 4200 -> 0, MAP 65 kPa.');
 }
 await rootPage.screenshot({path:'native-preview-smoke.png',fullPage:true});
 console.log('Native executable booted, rendered a nonblank framebuffer and continued emulating after input.');
 }catch(error){
 const pages=browser?.contexts().flatMap(c=>c.pages())||[];
 for(const page of pages){
  try{console.log('Failure diagnostics:',await page.evaluate(()=>({status:document.querySelector('#game-status')?.textContent,stim:document.querySelector('#stim-status')?.textContent,readback:document.querySelector('#stim-readback')?.textContent,bindings:document.querySelector('#stim-bindings')?.textContent,axes:document.querySelector('#stim-axis-list')?.textContent,log:document.querySelector('#log')?.textContent?.slice(-8000)})));await page.screenshot({path:'native-preview-smoke.png',fullPage:true});}catch{}
 }
 throw error;
}finally{await browser?.close();server.close();}
