const W=512,H=168;
const $=id=>document.getElementById(id);
export function evidenceForm(){
 const host=$('evidenceInput'),input=$('shot'),src=$('originalShot'),dst=$('proofShot'),ok=$('noData'),msg=$('proofStatus');
 let rect,anchor,version=0,pixels='';
 const status=text=>{msg.textContent=text};
 function reset(){
  version++;input.value='';pixels='';ok.checked=false;ok.disabled=true;
  dst.hidden=src.hidden=true;src.width=dst.width=1;anchor=rect=null;
  status('Selecciona solo el aviso. Evita nombres, CURP, NSS, contraseñas y códigos.');
 }
 function select(code){
  host.hidden=code!=='ERR_INCONSISTENCIAS';
  reset();
 }
 input.onchange=async()=>{
  const file=input.files[0];reset();const rev=version;
  if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8*1024*1024){status('Elige una captura PNG, JPG o WebP de hasta 8 MB.');return}
  let image;
  try{
   image=await createImageBitmap(file);
   if(rev!==version)return;
   const scale=Math.min(1,1600/Math.max(image.width,image.height));
   src.width=Math.round(image.width*scale);src.height=Math.round(image.height*scale);
   const ctx=src.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,src.width,src.height);ctx.drawImage(image,0,0,src.width,src.height);
   src.hidden=false;status('Arrastra sobre el texto del error para recortarlo. Solo se guardará el recorte en blanco y negro.');
  }catch{status('No se pudo leer la imagen. Elige otra captura.')}finally{image?.close()}
 };
 const pos=e=>{const b=src.getBoundingClientRect();return [Math.round(Math.max(0,Math.min(1,(e.clientX-b.left)/b.width))*src.width),Math.round(Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))*src.height)]};
 function draw(){
  pixels='';ok.disabled=true;ok.checked=false;dst.hidden=true;
  if(!rect||rect.w<42||rect.h<10||rect.w*rect.h>0.95*src.width*src.height)return status('Recorta únicamente el mensaje. Deja fuera cualquier dato del titular.');
  const {x,y,w,h}=rect;dst.width=W;dst.height=H;
  const ctx=dst.getContext('2d',{willReadFrequently:true}),s=Math.min(W/w,H/h);ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
  ctx.drawImage(src,x,y,w,h,(W-s*w)/2,(H-s*h)/2,w*s,h*s);
  const img=ctx.getImageData(0,0,W,H),bytes=new Uint8Array(W*H/8);
  let ink=0;
  for(let i=0;i<W*H;i++){
   const p=i*4,a=img.data,v=(a[p]*3+a[p+1]*6+a[p+2])<1860;
   if(v){bytes[i>>3]|=128>>(i%8);ink++}
   a[p]=a[p+1]=a[p+2]=v?0:255;
  }
  ctx.putImageData(img,0,0);dst.hidden=false;
  if(ink<140||ink>=35000||new Set(bytes).size<8)return status('Vuelve a seleccionar el texto. Comprueba que se lea bien.');
  pixels=btoa(String.fromCharCode(...bytes));ok.disabled=false;
  status('Vista previa del recorte. Si aparece algún dato personal, selecciona de nuevo.');
 }
 src.onpointerdown=e=>{src.setPointerCapture(e.pointerId);anchor=pos(e);pixels='';ok.checked=false;ok.disabled=true};
 src.onpointermove=e=>{
  if(!anchor)return;const [a,b]=anchor,[x,y]=pos(e);
  rect={x:Math.min(a,x),y:Math.min(b,y),w:Math.abs(x-a),h:Math.abs(y-b)};draw()
 };
 src.onpointerup=e=>{src.onpointermove(e);anchor=null};src.onpointercancel=()=>{anchor=null};
 $('cropCenter').onclick=()=>{if(!src.hidden){rect={x:0,y:Math.round(src.height*.2),w:src.width,h:Math.round(src.height*.6)};draw()}};
 $('issue').addEventListener('close',()=>{if(!$('issue').open)reset()});
 return {select,confirmed:()=>{if(!pixels||!ok.checked||ok.disabled)throw Error('Adjunta y confirma el recorte del aviso sin datos personales.');return {confirm:true,pixels}}};
}
export async function showProof(rpc,j){
 const data=await rpc('/evidencia',{id:j.id}),el=$('proofAdmin'),ctx=el.getContext('2d');
 const img=ctx.createImageData(W,H),bytes=atob(data.pixels);
 for(let i=0;i<W*H;i++){
  const v=bytes.charCodeAt(i>>3)&(128>>(i%8))?0:255;
  img.data.set([v,v,v,255],i*4);
 }
 ctx.putImageData(img,0,0);$('proofLabel').textContent='Inconsistencia · Folio '+j.id.slice(0,8);
 $('proofDialog').onclose=()=>ctx.clearRect(0,0,W,H);$('proofDialog').showModal();
}
