const ruta='/api/v1/dashboard/aviso-operaciones-imss';
const scope=new Set(['SEMANAS COTIZADAS','VIGENCIA DE DERECHOS','TARJETA NSS']);
export function requiereAviso(valor){
 return scope.has(String(valor||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase());
}
const vigente=a=>a?.success===true&&a.vigente===true&&Number.isFinite(Date.parse(a.vence));
const fecha=s=>new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Mexico_City'}).format(new Date(s));
function presentar(estado,aceptar){
 return new Promise((resolve,reject)=>{
   const dialog=document.createElement('dialog');
   dialog.className='nv-aviso-imss';
   dialog.setAttribute('aria-labelledby','nv-imss-titulo');
   dialog.innerHTML='<section><div class="nv-imss-marca"><strong>N</strong> Novyra Services</div>'+
    '<h2 id="nv-imss-titulo">Aviso para asesores</h2>'+
    '<p class="nv-imss-vigencia">Una confirmación cada 15 días</p>'+
    '<div class="nv-imss-texto"></div>'+
    '<label><input type="checkbox"><span>Acepto los términos y condiciones de este aviso y confirmo mi declaración.</span></label>'+
    '<p role="alert"></p><footer><button type="button">Cancelar</button><button type="button" disabled>Aceptar y continuar</button></footer></section>';
   const cuerpo=dialog.querySelector('.nv-imss-texto');
   for(const parrafo of estado.texto.split('\n\n')){
     const p=document.createElement('p');p.textContent=parrafo;cuerpo.append(p);
   }
   const check=dialog.querySelector('input'),[cancel,ok]=dialog.querySelectorAll('button');
   const error=dialog.querySelector('[role=alert]');
   let done=null,busy=false;
   check.onchange=()=>{ok.disabled=!check.checked||busy};
   dialog.oncancel=e=>{if(busy)e.preventDefault()};
   cancel.onclick=()=>dialog.close();
   dialog.onclose=()=>{dialog.remove();resolve(done)};
   ok.onclick=async()=>{
     if(!check.checked||busy)return;
     busy=true;error.textContent='';ok.textContent='Guardando…';
     check.disabled=cancel.disabled=ok.disabled=true;
     try{
       const a=await aceptar();
       if(a.active!==false&&(!vigente(a)||a.version!==estado.version))throw Error();
       done=a;dialog.close();
     }catch{
       busy=false;cancel.disabled=check.disabled=false;check.checked=false;
       ok.textContent='Aceptar y continuar';
       error.textContent='No se confirmó la aceptación. Vuelve a intentarlo o cierra y abre el trámite. No se envió la solicitud.';
     }
   };
   document.body.append(dialog);
   try{dialog.showModal()}catch(e){dialog.remove();reject(e)}
 });
}
export function avisoAsesor(api,usuario){
 let consultando=false;
 async function revisar(){
   const uid=usuario();
   if(!uid||consultando)return null;
   consultando=true;
   try{
     const a=await api(ruta,{method:'GET',cache:'no-store'});
     if(uid!==usuario())return null;
     if(a?.success===true&&a.active===false)return {active:false};
     if(vigente(a))return a;
     if(a?.success!==true||a.vigente!==false||!a.texto||!a.version)throw Error();
     const estado=await presentar(a,()=>{
       if(uid!==usuario())throw Error();
       return api(ruta,{method:'POST',cache:'no-store',body:JSON.stringify({acepto:true,version:a.version})});
     });
     return uid===usuario()?estado:null;
   }catch{
     alert('No se pudo consultar el aviso para asesores. Vuelve a abrir el trámite. No se generó ningún cargo.');
     return null;
   }finally{consultando=false}
 }
 function mostrarFecha(content,estado){
   const p=document.createElement('p');p.className='nv-imss-fecha';
   p.textContent='Aviso vigente hasta el '+fecha(estado.vence)+' (CDMX).';
   content.append(p);
 }
 return {revisar,mostrarFecha};
}
