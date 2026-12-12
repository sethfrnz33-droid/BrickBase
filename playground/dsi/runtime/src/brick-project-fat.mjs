// Local disposable 64 MiB FAT32 DLDI image for offline preview.
// No existing SD image is accessed or overwritten.
export function buildBrickProjectImage(bytes) {
 if(!(bytes instanceof Uint8Array)||bytes.length<100||bytes.length>2*1024*1024)throw Error('Expected an INI between 100 bytes and 2 MiB');
 const sector=512,start=2048,diskSectors=131072,total=diskSectors-start,reserved=32,spc=1;
 // FAT length computed until every data cluster is addressable.
 let fatSectors=1;
 for(;;){const count=Math.floor((total-reserved-2*fatSectors)/spc),need=Math.ceil((count+2)*4/sector);if(need<=fatSectors)break;fatSectors=need;}
 const image=new Uint8Array(diskSectors*sector),v=new DataView(image.buffer);
 const u16=(o,x)=>v.setUint16(o,x,true),u32=(o,x)=>v.setUint32(o,x,true);
 const ascii=(o,s)=>{for(let i=0;i<s.length;i++)image[o+i]=s.charCodeAt(i)};
 const m=446;image[m+1]=0xfe;image[m+2]=image[m+3]=255;image[m+4]=0x0c;image[m+5]=0xfe;image[m+6]=image[m+7]=255;u32(m+8,start);u32(m+12,total);u16(510,0xaa55);
 const boot=start*sector;
 image.set([0xeb,0x58,0x90],boot);ascii(boot+3,'MSWIN4.1');u16(boot+11,sector);image[boot+13]=spc;u16(boot+14,reserved);image[boot+16]=2;image[boot+21]=0xf8;
 u16(boot+24,63);u16(boot+26,255);u32(boot+28,start);u32(boot+32,total);u32(boot+36,fatSectors);u32(boot+44,2);u16(boot+48,1);u16(boot+50,6);image[boot+64]=0x80;image[boot+66]=0x29;u32(boot+67,0x42524943);ascii(boot+71,'BRICK DEMO ');ascii(boot+82,'FAT32   ');u16(boot+510,0xaa55);
 const info=boot+sector,count=Math.floor((total-reserved-2*fatSectors)/spc),fileClusters=Math.ceil(bytes.length/sector);
 u32(info,0x41615252);u32(info+484,0x61417272);u32(info+488,count-3-fileClusters);u32(info+492,5+fileClusters);u32(info+508,0xaa550000);
 image.copyWithin(boot+6*sector,boot,boot+sector);image.copyWithin(boot+7*sector,info,info+sector);
 const fat=boot+reserved*sector,data=fat+2*fatSectors*sector,cluster=c=>data+(c-2)*sector;
 function next(c,n){u32(fat+c*4,n);u32(fat+fatSectors*sector+c*4,n)}
 next(0,0x0ffffff8);next(1,0x0fffffff);next(2,0x0fffffff);next(3,0x0fffffff);
 const first=4;for(let i=0;i<fileClusters;i++)next(first+i,i===fileClusters-1?0x0fffffff:first+i+1);
 const probe=first+fileClusters;next(probe,0x0fffffff);
 function entry(o,name,attr,c,size){if(name.length!==11)throw Error('Invalid FAT short name');ascii(o,name);image[o+11]=attr;u16(o+16,0x5821);u16(o+24,0x5821);u16(o+20,c>>>16);u16(o+26,c&65535);u32(o+28,size);}
 entry(cluster(2),'BRICKECU   ',0x10,3,0);
 const dir=cluster(3);entry(dir,'.          ',0x10,3,0);entry(dir+32,'..         ',0x10,2,0);entry(dir+64,'ECU     INI',0x20,first,bytes.length);
 // Pre-create the exact libfat startup write-probe filename as an LFN.
 // The guest still has to successfully open, write, close and remove it.
 const name='BTSTES~1   ',lfn='.bts-test',checksum=[...name].reduce((sum,c)=>(((sum&1)<<7)+(sum>>1)+c.charCodeAt(0))&255,0);
 const off=dir+96;image[off]=0x41;image[off+11]=0x0f;image[off+13]=checksum;
 const chars=[1,3,5,7,9,14,16,18,20,22,24,28,30];
 chars.forEach((p,i)=>u16(off+p,i<lfn.length?lfn.charCodeAt(i):i===lfn.length?0:0xffff));
 entry(dir+128,name,0x20,probe,1);image[cluster(probe)]=0x42;
 image.set(bytes,cluster(first));return image;
}
