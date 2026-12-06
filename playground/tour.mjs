const $=id=>document.getElementById(id),dialog=$('demo-tour'),key='brick-playground-tour-v1';
const steps=[
 ['Welcome to BrickOS','A real matching rusEFI Proteus F7 definition and saved tune are loaded automatically. You can explore without an ECU or downloading anything.','Included demo project → replace INI and MSQ anytime.'],
 ['Pick your tuning station','Switch between the Nintendo 3DS, DSi and BrickOS browser stations. The 3DS and browser can use the same selected project; DSi is a native boot preview and cannot yet receive the simulated ECU project.','Station selector → start the real app or browser preview.'],
 ['Drive the simulated engine','Use the shared engine controls to change RPM, load and other signals, choose a driving profile or configure the engine. Watch the supported gauges and table traces respond.','Engine control → Idle, Cruise, Full load or Play drive.'],
 ['Try your own ECU definition','Select your TunerStudio INI and optionally its matching MSQ. The parser runs locally; files are not shared unless you explicitly choose to submit an INI for review.','Load your project → select files and wait for analysis.'],
 ['See your compatibility statistics','Scroll to the compatibility report below the simulator to see decoded channels, expressions, tables, menus, commands, calibration imports and unresolved items. This checks definition/replay support, not physical ECU compatibility.','INI compatibility statistics → expand diagnostics or download the report.']
];let step=0;
function draw(){const [title,copy,target]=steps[step];$('tour-step').textContent='QUICK START / '+(step+1)+' OF '+steps.length;$('tour-title').textContent=title;$('tour-copy').textContent=copy;$('tour-target').textContent=target;$('tour-back').disabled=step===0;$('tour-next').textContent=step===steps.length-1?'Start exploring':'Next →';}
function finish(){try{localStorage.setItem(key,'1')}catch{}if(dialog.open)dialog.close();}
function open(){if(dialog.open)return;step=0;draw();dialog.showModal();}
$('tour-open').addEventListener('click',open);$('tour-next').addEventListener('click',()=>{if(step===steps.length-1)finish();else{step++;draw();}});$('tour-back').addEventListener('click',()=>{if(step>0){step--;draw();}});$('tour-skip').addEventListener('click',finish);$('tour-close').addEventListener('click',finish);dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
$('report-jump').addEventListener('click',()=>{const details=$('report').querySelector('details');if(details)details.open=true;});
let seen=false;try{seen=localStorage.getItem(key)==='1'}catch{}if(!seen&&!new URLSearchParams(location.search).has('manual'))open();
