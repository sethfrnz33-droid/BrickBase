// Usage: node scripts/sync-playground.mjs ../BrickOS
// Run from BrickBase with a local authorized checkout of BrickOS at the desired release.
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {buildBrowserApp,buildBrowserHtml} from '../playground/build-preview.mjs';
const source=resolve(process.argv[2]||'../BrickOS');
const revision=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const manifest=JSON.parse(await readFile('playground/source.json','utf8'));
delete manifest.iniIdentityReview;
manifest.sourceCommit=revision;manifest.release=execFileSync('git',['-C',source,'log','-1','--format=%s'],{encoding:'utf8'}).trim().slice(0,120);
const web=resolve(source,'firmware/BrickOS/web');
await mkdir('playground/browser',{recursive:true});await mkdir('playground/art',{recursive:true});
const prefix=await readFile('playground/preview-prefix.txt','utf8'),hook=await readFile('playground/preview-hook.txt','utf8');
for(const name of ['app.js','app.css','core.mjs','ini-fast-cache.mjs','index.html']){
 const raw=await readFile(resolve(web,name),'utf8');
 manifest.sourceFiles[name]=execFileSync('git',['-C',source,'hash-object',resolve(web,name)],{encoding:'utf8'}).trim();
 await writeFile('playground/browser/'+name,name==='app.js'?buildBrowserApp(raw,prefix,hook):name==='index.html'?buildBrowserHtml(raw):raw);
}
for(const [name,entry] of Object.entries(manifest.artwork)){
 const file=resolve(source,entry.path);entry.sha=execFileSync('git',['-C',source,'hash-object',file],{encoding:'utf8'}).trim();await copyFile(file,'playground/art/'+name);
}
await writeFile('playground/source.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Synced BrickOS '+revision+'; run site tests before deployment.');
