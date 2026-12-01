export function buildBrowserApp(source,prefix,hook){
 const replace=(text,needle,next)=>{if(text.split(needle).length!==2)throw Error('Upstream preview hook changed: '+needle);return text.replace(needle,next);};
 let app=replace(source,'initialize();\n','/* WEBSITE PREVIEW INITIALIZATION MOVED BELOW */\n');
 app=replace(app,'function getLatest(field){if(!S.latest)return null;return getValue(S.latest,field,0,S.definition.endianness)}','function getLatest(field){return Object.hasOwn(websiteValues,field.name)?websiteValues[field.name]:null;}');
 app=replace(app,"function statusMessage(){","function statusMessage(){return notice('WEBSITE SIMULATION — Local INI and sample/captured bytes only. No ECU connection or hardware commands.','warn');}\nfunction nativeStatusMessage(){");
 app=replace(app,"chip.querySelector('span').textContent=connected()?'ECU CONNECTED':'NO ECU';","chip.querySelector('span').textContent='OFFLINE PREVIEW';");
 app=replace(app,"$('#signature').textContent=S.ecuSignature||'Waiting for rusEFI';","$('#signature').textContent=S.definition?.signature||'Load a definition';");
 return prefix+app+'\n'+hook;
}
export function buildBrowserHtml(source){
 return source.replace('href="/app.css"','href="./app.css"').replace('src="/app.js"','src="./app.js"').replace('<body>','<body><div class="web-preview-banner" style="padding:8px;text-align:center;background:#162d39;color:#d5f6ff;font-weight:700">BRICKOS WEBSITE PREVIEW · LOCAL DATA · NO ECU CONNECTION</div>');
}
