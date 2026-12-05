const BASE='https://api-326bly7kmq-uc.a.run.app/api/v1/admin/panel/weeks-resend';
const STORAGE='nv-admin-weeks-resend';
export async function mountWeeksResend({document:doc=document,session=window.nvPanelReady,fetcher=fetch,storage=sessionStorage,refresh=()=>window.cargarSolicitudesAdminDesdeBackend?.()}={}){
 const button=doc.getElementById('nvWeeksResend');if(!button)return;
 let staff;try{staff=await session;}catch{return;}if(staff?.is_owner!==true)return;button.hidden=false;
 const dialog=doc.createElement('dialog');dialog.className='nv-weeks-resend-dialog';dialog.setAttribute('aria-labelledby','nvWeeksResendTitle');
 dialog.innerHTML='<form method="dialog" class="nv-weeks-resend-card"><h2 id="nvWeeksResendTitle">Reenviar semanas cotizadas</h2><p class="nv-weeks-resend-message" role="status" aria-live="polite"></p><p class="nv-weeks-resend-detail"></p><div class="nv-weeks-resend-samples"></div><div class="nv-weeks-resend-actions"><button type="button" class="nv-weeks-resend-cancel">Cancelar</button><button type="button" class="nv-weeks-resend-confirm" hidden>Confirmar reenvío</button></div></form>';
 doc.body.append(dialog);
 const message=dialog.querySelector('[role="status"]'),detail=dialog.querySelector('.nv-weeks-resend-detail'),samples=dialog.querySelector('.nv-weeks-resend-samples'),confirm=dialog.querySelector('.nv-weeks-resend-confirm'),cancel=dialog.querySelector('.nv-weeks-resend-cancel');
 let busy=false,locked=false,batch=null,mode='preview';
 const setBusy=value=>{busy=value;button.disabled=value;button.classList.toggle('is-busy',value);button.setAttribute('aria-busy',String(value));confirm.disabled=value;};
 const show=()=>{if(!dialog.open)dialog.showModal();};
 const call=async(path,body={})=>{
  const token=storage.getItem('dpr_staff_token');if(!token)throw Error('Inicia sesión de nuevo para continuar.');
  let response,data;
  try{response=await fetcher(BASE+path,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(path==='/preview'?60000:45000)});data=await response.json();}
  catch{throw Error('No se pudo confirmar la respuesta. Pulsa el botón azul para consultar y continuar el mismo reenvío.');}
  if(!response.ok||data?.success!==true)throw Error(data?.message||'No se pudo completar la acción.');return data;
 };
 const progress=data=>{message.textContent=`Procesadas ${data.processed} de ${data.total} solicitudes.`;detail.textContent=`En cola: ${data.queued} · Omitidas: ${data.skipped} · Por revisar: ${data.failed}`;};
 const process=async()=>{
  locked=true;confirm.hidden=true;cancel.hidden=true;setBusy(true);samples.replaceChildren();
  try{
   let data=await call('/'+batch.batch_id+'/status');
   while(data.state!=='complete'){
    if(data.state!=='confirmed')throw Error('Este reenvío aún no está confirmado. Vuelve a buscar.');
    data=await call('/'+batch.batch_id+'/process');progress(data);
    if(data.busy)await new Promise(resolve=>setTimeout(resolve,2000));
   }
   storage.removeItem(STORAGE);message.textContent=`Se programó el reenvío de ${data.queued} solicitudes a Semanas 9.`;
   detail.textContent=`Omitidas: ${data.skipped}. Por revisar: ${data.failed}. Las omitidas ya cambiaron de estado o tienen un envío activo. No se generaron nuevos cobros.`;
   cancel.textContent='Cerrar';batch=null;try{await refresh();}catch{}
  }catch(e){message.textContent=e.message;detail.textContent='El avance quedó guardado. Puedes cerrar y volver a pulsar el botón azul para continuar.';cancel.textContent='Cerrar';}
  finally{locked=false;cancel.hidden=false;setBusy(false);}
 };
 cancel.addEventListener('click',()=>{if(!locked)dialog.close();});dialog.addEventListener('cancel',event=>{if(locked)event.preventDefault();});
 confirm.addEventListener('click',async()=>{
  if(busy||!batch)return;setBusy(true);
  try{
   if(mode==='preview'){
    storage.setItem(STORAGE,JSON.stringify({batch_id:batch.batch_id,total:batch.total}));
    await call('/'+batch.batch_id+'/confirm',{confirmed:true,total:batch.total});
   }
   await process();
  }catch(e){message.textContent=e.message;detail.textContent='No pulses confirmar de nuevo. Cierra y usa el botón azul para consultar el estado.';confirm.hidden=true;cancel.textContent='Cerrar';}
  finally{setBusy(false);}
 });
 button.addEventListener('click',async event=>{
  event.stopPropagation();if(busy)return;setBusy(true);locked=false;batch=null;mode='preview';confirm.hidden=true;cancel.hidden=false;cancel.textContent='Cancelar';samples.replaceChildren();message.textContent='Buscando todas las semanas cotizadas en proceso…';detail.textContent='Espera un momento. La búsqueda incluye todas las páginas.';show();
  try{
   const saved=storage.getItem(STORAGE);let previous=null;try{previous=saved?JSON.parse(saved):null;}catch{storage.removeItem(STORAGE);}
   if(previous?.batch_id){
    const state=await call('/'+previous.batch_id+'/status');
    if(['confirmed','complete'].includes(state.state)){batch=previous;await process();return;}
    if(state.state==='preview'){
     batch={...previous,...state};mode='resume-confirmation';message.textContent=`Encontramos un reenvío de ${state.total} solicitudes cuya confirmación no quedó registrada.`;detail.textContent='Puedes confirmarlo para continuar. Si venció la búsqueda, cierra y vuelve a buscar.';confirm.textContent='Confirmar reenvío';confirm.hidden=false;mode='preview';storage.removeItem(STORAGE);return;
    }
    storage.removeItem(STORAGE);
   }
   batch=await call('/preview');
   if(!batch.total){message.textContent='No hay semanas cotizadas en proceso para reenviar.';detail.textContent='Se excluyeron solicitudes con documento, finalizadas o con devolución.';cancel.textContent='Cerrar';return;}
   message.textContent=`Se encontraron ${batch.total} semanas cotizadas en proceso. ¿Confirmas el reenvío?`;
   detail.textContent='Se enviarán a Semanas 9 con el mismo folio y sin un nuevo cobro. Antes de enviar cada una se verificará que siga pendiente.';
   if(batch.samples?.length){const label=doc.createElement('p');label.textContent=batch.total>batch.samples.length?'Primeras solicitudes encontradas:':'Solicitudes encontradas:';samples.append(label);for(const r of batch.samples){const p=doc.createElement('div');p.textContent=r.curp;samples.append(p);}}
   confirm.textContent=`Confirmar ${batch.total} reenvíos`;confirm.hidden=false;
  }catch(e){message.textContent=e.message;detail.textContent='No se confirmó ningún reenvío nuevo.';cancel.textContent='Cerrar';}
  finally{setBusy(false);}
 });
 return {button,dialog};
}
if(typeof window!=='undefined')mountWeeksResend();
