// Transform the pinned GPL emulator frontend, NOT the native Brick Tuner Suite renderer.
// Usage: node scripts/prepare-native-emulator.mjs <gaemboy checkout> <output> <offline 3dsx> <BrickOS commit>
import {readFile,writeFile,mkdir,copyFile,cp,readdir,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
export const EMULATOR_COMMIT='6b6285edbf145073247a43fd7cbe7ad1497e483f';
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Upstream interface changed: '+a.slice(0,100));return s.replace(a,b);};
export function patchPage(s){
 s=replace(s,'function boot(file) {','function boot(file, preview) {\n  if (!preview || file.name !== "BrickTunerSuite.3dsx") { notice("Only the bundled Brick Tuner Suite preview is supported.", "bad"); return; }');
 s=replace(s,"worker.postMessage({ type: 'boot', file, extraArgs, canvas: offscreen }, [offscreen]);","worker.postMessage({ type: 'boot', file, extraArgs, canvas: offscreen, preview }, [offscreen]);");
 s=replace(s,"worker.postMessage({ type: 'boot', file, extraArgs });","worker.postMessage({ type: 'boot', file, extraArgs, preview });");
 s=replace(s,"$('demo').onclick = () => startDemo($('demo').dataset.file);",String.raw`$('demo').onclick = async () => {
 if(worker)return;
 const button=$('demo');button.disabled=true;ensureAudio();
 try{
  let p={};try{p=JSON.parse(sessionStorage.getItem('brickos-native-preview-v1')||'{}');sessionStorage.removeItem('brickos-native-preview-v1');}catch{}
  const ini=$('brick-ini').files[0];
  if(ini){if(ini.size>2097152)throw Error('INI exceeds 2 MiB');p={raw:await ini.text(),file:ini.name};}
  if(!p.raw){const r=await fetch('../sample.ini');if(!r.ok)throw Error('Sample definition unavailable');p={raw:await r.text(),demo:true};}
  if(typeof p.raw!=='string'||new TextEncoder().encode(p.raw).length>2097152)throw Error('Invalid INI');
  const {buildTsDefinition,parseTsReplayFixture}=await import('../browser/core.mjs');
  let bytes=null;
  try{const d=buildTsDefinition(p.raw,p.flags||{}),n=d.protocol.outputSize;
    if(Number.isInteger(n)&&n>0&&n<=3072&&!Object.keys(p.flags||{}).length){
      if(p.fixture){const c=parseTsReplayFixture(p.fixture);if(c.signature===d.protocol.signature&&c.output.length===n)bytes=c.output;}
      else {bytes=new Uint8Array(n);if(p.demo&&n===12){const dv=new DataView(bytes.buffer);[2450,480,1420,184,870,290].forEach((v,i)=>dv.setUint16(i*2,v,true));}}
    }
  }catch{}
  const r=await fetch('./homebrew/BrickTunerSuite.3dsx');if(!r.ok)throw Error('Native executable unavailable');
  boot(new File([await r.blob()],'BrickTunerSuite.3dsx'),{ini:p.raw,bytes});
 }catch(e){notice('Native preview could not start: '+e.message,'bad');button.disabled=false;}
};`);
 return s;
}
export function patchWorker(s){
 s=replace(s,'FS.mount(FS.filesystems.IDBFS, {}, SAVES);','FS.mount(FS.filesystems.MEMFS, {}, SAVES); // Ephemeral virtual SD; never retain visitor INIs.');
 s=replace(s,"          m.removeRunDependency('gb3ds-idbfs');",String.raw`          const preview=data.preview;
          if(preview&&typeof preview.ini==='string'&&new TextEncoder().encode(preview.ini).length<=2097152){
            const root=SAVES+'/Azahar/sdmc/BrickECU';ensurePath(FS,root);
            FS.writeFile(root+'/ecu.ini',preview.ini);
            if(preview.bytes instanceof Uint8Array&&preview.bytes.length>0&&preview.bytes.length<=3072)FS.writeFile(root+'/website-live.bin',preview.bytes);
          }
          m.removeRunDependency('gb3ds-idbfs');`);
 return s;
}
export function patchHtml(s){
 s=replace(s,'<html lang="it">','<html lang="en">');
 s=replace(s,'<title>GAEMBOY 3DS</title>','<title>Brick Tuner Suite | Native emulator</title>');
 s=replace(s,'<h1 id="selection-title">GAEMBOY 3DS</h1>','<h1 id="selection-title">BRICK TUNER SUITE</h1>');
 s=replace(s,'<p class="sub">Scegli un gioco. Resta sul tuo dispositivo, nessun upload.</p>','<p class="sub">Actual Nintendo 3DS homebrew executable, running locally in WebAssembly. No ECU connection, no physical writes. All INI data stays on this device.</p><p><a href="/playground/">Back to Compatibility Lab</a></p><label for="brick-ini">Optional replacement INI</label> <input id="brick-ini" type="file" accept=".ini,text/plain">');
 s=replace(s,'<div class="selection-actions">','<div class="selection-actions" hidden>');
 s=replace(s,'<button id="demo3d" type="button" class="alt" data-file="craftus_reloaded.3dsx">Craftus Reloaded (3D)</button>','<button id="demo3d" type="button" hidden disabled data-file="unavailable.3dsx">Unavailable</button>');
 s=replace(s,'<button id="demo" type="button" class="alt" data-file="SuperHaxagon.3dsx">Super Haxagon (2D)</button>','<button id="demo" type="button" data-file="BrickTunerSuite.3dsx">Launch Brick Tuner Suite</button>');
 s=replace(s,'<h2>Demo</h2>','<h2>Native offline preview</h2>');
 s=replace(s,'<h1 id="game-title">Gioco</h1>','<h1 id="game-title">Brick Tuner Suite</h1>');
 s=s.replace('</head>','<style>.selection-actions,#library,#demo3d,#save,#storage-actions,#cheat-actions,#media-actions{display:none!important}#touch-controls{display:block!important} [hidden]{display:none!important}</style></head>');
 return s;
}
async function main(){
 const [sourceArg,outArg,romArg,commit]=process.argv.slice(2);if(!sourceArg||!outArg||!romArg||!/^[a-f0-9]{40}$/.test(commit||''))throw Error('Usage: prepare-native-emulator <source> <output> <3dsx> <40-char BrickOS commit>');
 const source=resolve(sourceArg),out=resolve(outArg),rom=resolve(romArg),head=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
 if(head!==EMULATOR_COMMIT)throw Error('Unreviewed emulator revision '+head);
 const dist=join(source,'azahar-web','dist');await mkdir(out,{recursive:true});
 for(const name of await readdir(dist)){if(/\.(?:js|mjs|wasm|css|html)$/.test(name))await copyFile(join(dist,name),join(out,name));}
 for(const [name,patch] of [['gaemboy3ds-page.js',patchPage],['gaemboy3ds-worker.js',patchWorker],['index.html',patchHtml]])await writeFile(join(out,name),patch(await readFile(join(out,name),'utf8')));
 await mkdir(join(out,'homebrew'),{recursive:true});const b=await readFile(rom);if(b.subarray(0,4).toString()!=='3DSX')throw Error('Not a native 3DSX executable');await writeFile(join(out,'homebrew','BrickTunerSuite.3dsx'),b);
 for(const name of ['gaemboy3ds.wasm','gaemboy3ds.js','homebrew/BrickTunerSuite.3dsx'])if((await stat(join(out,name))).size>25*1024*1024)throw Error(name+' exceeds Cloudflare asset limit');
 await copyFile(join(source,'LICENSE'),join(out,'LICENSE.txt'));await copyFile(join(source,'CREDITS.md'),join(out,'CREDITS.txt'));
 await writeFile(join(out,'SOURCE.txt'),'GPL emulator: https://github.com/DomenicoGonnelli/gaemboy-3ds-web/tree/'+head+'\nPatches: https://github.com/sethfrnz33-droid/BrickBase/blob/main/scripts/prepare-native-emulator.mjs\nAzahar source and dependencies: see pinned upstream fetch script.\nNative Brick Tuner Suite homebrew is a separate executable.\n');
 await writeFile(join(out,'manifest.json'),JSON.stringify({ready:true,sourceCommit:commit,emulatorCommit:head,offlineOnly:true},null,2)+'\n');
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))main().catch(e=>{console.error(e);process.exitCode=1;});
