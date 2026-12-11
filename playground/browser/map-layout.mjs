// Display order only. Raw axis indexes and calibration byte offsets stay intact.
export function loadAxisReversed(values){
 return values.length>1&&values.every((v,i)=>Number.isFinite(v)&&(i===0||v>values[i-1]));
}
export function mapRow(position,height,reverse){
 return reverse?height-1-position:position;
}
export function mapCellNeighbor(index,width,height,key,reverse){
 const row=Math.floor(index/width),col=index%width;
 const visualRow=mapRow(row,height,reverse);
 const targetRow=Math.max(0,Math.min(height-1,visualRow+(key==='ArrowUp'?-1:key==='ArrowDown'?1:0)));
 const targetCol=Math.max(0,Math.min(width-1,col+(key==='ArrowLeft'?-1:key==='ArrowRight'?1:0)));
 return mapRow(targetRow,height,reverse)*width+targetCol;
}
export function copyPreviewField(field,pages){
 const p=pages.get(field.page),length=field.byteLength;
 if(!p||!Number.isSafeInteger(field.offset)||field.offset<0||!Number.isSafeInteger(length)||length<=0||field.offset+length>p.length)return null;
 return p.slice(field.offset,field.offset+length);
}
