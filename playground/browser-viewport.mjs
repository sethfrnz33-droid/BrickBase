const formats=Object.freeze({
 desktop:Object.freeze({width:1280,height:820,label:'Desktop'}),
 phone:Object.freeze({width:390,height:844,label:'Phone'}),
});
export function previewGeometry(mode,available){
 const format=Object.hasOwn(formats,mode)?formats[mode]:formats.desktop;
 const scale=Number.isFinite(available)&&available>0?Math.min(1,available/format.width):1;
 return {...format,scale};
}

const viewport=typeof document==='undefined'?null:document.getElementById('browser-view-viewport');
if(viewport){
 const controlKey='brick-browser-preview-size-v1';
 const media=matchMedia('(max-width: 760px), (max-width: 1000px) and (pointer: coarse)');
 const buttons=Array.from(document.querySelectorAll('[data-browser-view]'));
 const status=document.getElementById('browser-view-size');
 let preferred=null;
 try{
   const stored=localStorage.getItem(controlKey);
   if(Object.hasOwn(formats,stored))preferred=stored;
 }catch{}
 function resize(){
   const mode=preferred??(media.matches?'phone':'desktop');
   const {width,height,label,scale}=previewGeometry(mode,viewport.clientWidth);
   viewport.style.setProperty('--browser-guest-width',width+'px');
   viewport.style.setProperty('--browser-guest-height',height+'px');
   viewport.style.setProperty('--browser-guest-scale',String(scale));
   for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.browserView===mode));
   const value=label+' viewport · '+width+' × '+height+(scale<0.999?' · fit to panel':'');
   if(status.textContent!==value)status.textContent=value;
 }
 for(const button of buttons)button.addEventListener('click',()=>{
   const mode=button.dataset.browserView;
   if(!Object.hasOwn(formats,mode))return;
   preferred=mode;
   try{localStorage.setItem(controlKey,mode);}catch{}
   resize();
 });
 media.addEventListener('change',resize);
 if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(viewport);
 else window.addEventListener('resize',resize);
 resize();
}
