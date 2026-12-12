// Local, disposable FAT16 DLDI image for the offline Brick DSi emulator.
// No existing SD image is read, modified, or persisted by this helper.
export function buildBrickProjectImage(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 100 || bytes.length > 2*1024*1024)
    throw new Error('Expected an INI between 100 bytes and 2 MiB');
  const sector=512, start=2048, total=32768, sectorsPerCluster=2, fatSectors=64, rootEntries=512;
  const image=new Uint8Array((start+total)*sector), view=new DataView(image.buffer);
  const u16=(offset,x)=>view.setUint16(offset,x,true),u32=(offset,x)=>view.setUint32(offset,x,true);
  const ascii=(offset,s)=>{for(let i=0;i<s.length;i++)image[offset+i]=s.charCodeAt(i)};
  // One LBA FAT16 partition, aligned at 1 MiB.
  image[446+1]=0xfe;image[446+2]=0xff;image[446+3]=0xff;image[446+4]=0x06;
  image[446+5]=0xfe;image[446+6]=0xff;image[446+7]=0xff;
  u32(446+8,start);u32(446+12,total);u16(510,0xaa55);
  const boot=start*sector;
  image.set([0xeb,0x3c,0x90],boot);ascii(boot+3,'BRICKDSI');u16(boot+11,sector);
  image[boot+13]=sectorsPerCluster;u16(boot+14,1);image[boot+16]=2;
  u16(boot+17,rootEntries);u16(boot+19,total);image[boot+21]=0xf8;u16(boot+22,fatSectors);
  u16(boot+24,63);u16(boot+26,255);u32(boot+28,start);u32(boot+32,0);
  image[boot+36]=0x80;image[boot+38]=0x29;u32(boot+39,0x42524943);
  ascii(boot+43,'BRICK DEMO ');ascii(boot+54,'FAT16   ');u16(boot+510,0xaa55);
  const fat=boot+sector, root=fat+2*fatSectors*sector, data=root+rootEntries*32;
  const clusterSize=sectorsPerCluster*sector, clusters=Math.ceil(bytes.length/clusterSize);
  const clusterOffset=c=>data+(c-2)*clusterSize;
  function next(c,n){u16(fat+c*2,n);u16(fat+fatSectors*sector+c*2,n)}
  next(0,0xfff8);next(1,0xffff);next(2,0xffff);
  for(let i=0;i<clusters;i++)next(3+i,i===clusters-1?0xffff:4+i);
  function entry(off,name,attr,cluster,size){
    if(name.length!==11)throw Error('Invalid FAT short name');
    ascii(off,name);image[off+11]=attr;u16(off+16,0x5821);u16(off+24,0x5821);
    u16(off+26,cluster);u32(off+28,size);
  }
  entry(root,'BRICKECU   ',0x10,2,0);
  const directory=clusterOffset(2);
  entry(directory,'.          ',0x10,2,0);entry(directory+32,'..         ',0x10,0,0);
  entry(directory+64,'ECU     INI',0x20,3,bytes.length);
  image.set(bytes,clusterOffset(3));
  return image;
}
