const unavailable='El PDF ya no está disponible. Vuelve a compartirlo o usa «Adjuntar PDF».';
const expire='Terminó el tiempo para confirmar. Vuelve a compartir el PDF. No se subió ningún archivo.';
const missing='PDF recibido. No hay un folio en atención y no se subió el archivo. Pulsa «Atender» y vuelve a compartirlo.';
const changed='El folio o la sesión cambió. No se subió el PDF. Verifica la solicitud y vuelve a compartirlo.';

function retrieve(id){
 return new Promise((resolve,reject)=>{
  const worker=navigator.serviceWorker?.controller;
  if(!worker)return reject(Error(unavailable));
  const {port1,port2}=new MessageChannel();
  const timer=setTimeout(()=>{port1.close();reject(Error(unavailable))},5000);
  port1.onmessage=({data})=>{
   clearTimeout(timer);port1.close();
   const files=Array.isArray(data)?data:[data];
   if(files.length>=1&&files.length<=2&&files.every(f=>f instanceof File&&f.type==='application/pdf'&&f.size>0)&&files.reduce((n,f)=>n+f.size,0)<=8388608)resolve(files);
   else reject(Error(unavailable));
  };
  worker.postMessage({action:'recibir-pdf',id},[port2]);
 });
}

// La sesión pertenece a la ventana. Una nueva ventana sin sesión debe iniciar sesión.
// Ni el archivo ni el acceso del asesor se comunican a otras pestañas.
export function compartir({$,guard,say,update,send,current,getToken}){
 const dialog=$('share'),ok=$('shareOk'),help=$('loginHelp'),intro=help.textContent;
 const defaultText=$('shareText').textContent;
 let pending=null,job=null,timer,until=0;
 function clear(){
  clearTimeout(timer);pending=null;job=null;until=0;
  if(dialog.open)dialog.close();
  help.textContent=intro;$('shareJob').textContent=$('shareRef').textContent='';
 }
 function check(){
  if(!pending)return;
  const j=current();
  if(Date.now()>=until){clear();say(expire,true);return}
  if(!j||!j.claimed||!getToken()){clear();say(missing,true);return}
  if(job){
   if(job.id!==j.id||job.claimed!==j.claimed||job.assigned!==j.assigned||job.extra!==j.extra){
    clear();say(changed,true);
   }
   return;
  }
  const card=j.extra==='Tarjeta NSS';
  if(!card&&pending.length>1){clear();say('Comparte un solo PDF para este servicio. Solo Tarjeta NSS admite dos archivos.',true);return}
  job={id:j.id,claimed:j.claimed,assigned:j.assigned,extra:j.extra};
  $('shareJob').textContent=j.extra||'Semanas cotizadas';
  $('shareRef').textContent='Folio '+j.id.slice(0,8)+' · '+pending.length+' PDF · '+Math.ceil(pending.reduce((n,f)=>n+f.size,0)/1024)+' KB';
  $('shareText').textContent=card?'Confirma el folio. Se entregarán juntas la tarjeta NSS y la hoja de asignación. Si falta una, adjúntala después desde Descargas en esta misma ventana.':defaultText;
  ok.disabled=false;dialog.showModal();
 }
 async function receive(){
  const url=new URL(location.href);
  if(!url.searchParams.has('compartir'))return;
  const id=url.hash.slice(1);
  history.replaceState(null,'',url.pathname);
  if(id==='invalido')return say('Comparte un solo PDF original o los dos de Tarjeta NSS, hasta 8 MB en total. No se subió ningún archivo.',true);
  if(!/^[a-f0-9-]{36}$/.test(id))return say(unavailable,true);
  try{
   pending=await retrieve(id);
   until=Date.now()+120000;
   timer=setTimeout(()=>{clear();say(expire,true)},120000);
   help.textContent='PDF recibido. Inicia sesión en los próximos 2 minutos para confirmar el folio.';
  }catch{clear();say(unavailable,true)}
 }
 $('shareCancel').onclick=()=>{clear();say('Cancelado. No se subió el PDF.')};
 dialog.oncancel=e=>{e.preventDefault();$('shareCancel').click()};
 ok.onclick=()=>guard(async()=>{
  if(!pending||!job||!dialog.open||ok.disabled)return;
  ok.disabled=true;
  const expected=job;
  try{
   // La cola puede haber cambiado en la computadora mientras se revisaba el PDF.
   await update();
   if(!pending||!dialog.open||job!==expected)return;
   if(Date.now()>=until)throw Error(expire);
   if(current()?.id!==expected.id||current()?.claimed!==expected.claimed||!getToken())throw Error(changed);
   const file=pending;clear();
   await send(file,expected.id,'compartir');
  }catch(e){clear();throw e}
 });
 window.addEventListener('pagehide',clear);
 return {receive,check,clear};
}
