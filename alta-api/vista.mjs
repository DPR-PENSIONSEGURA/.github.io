const $=id=>document.getElementById(id);
const item=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
function documents(target,doc){
 target.replaceChildren();
 for(const part of [doc.notice,doc.agreement]){
  const panel=document.createElement('details');
  panel.append(item('summary',part.title+' · v'+doc.version),item('p',doc.operator));
  for(const [topic,...blocks] of part.sections)panel.append(item('h3',topic),...blocks.map(p=>item('p',p)));
  target.append(panel);
 }
}
export function mount(request,demo=false){
 let busy=false,epoch=0;
 $('demo').hidden=!demo;
 if(demo){document.querySelector('header a').hidden=true;$('send').textContent='Simular aceptación'}
 const clear=()=>{
  if($('kit')){$('kit').hidden=true;$('downloadKit').onclick=null;$('kitStatus').textContent=''}
  if($('period')){$('period').replaceChildren();$('period').hidden=true}
  $('form').reset();$('data').replaceChildren();$('accepted').replaceChildren();$('rules').replaceChildren();
  $('sheet').hidden=true;$('receipt').hidden=true;$('warning').textContent='';$('email').textContent='';
  $('form').onsubmit=null;$('form').oninput=null;
 };
 const error=code=>{
  clear();$('loading').hidden=false;$('retry').hidden=false;$('login').hidden=code!=='SESSION';
  $('loading').textContent=({
   SESSION:'Inicia sesión en Novyra con la cuenta registrada y vuelve a esta pestaña.',
   NOT_INVITED:'Esta cuenta no tiene un alta de API disponible. Verifica el correo con Novyra.',
   ACCOUNT_CHANGED:'La cuenta cambió. Contacta a Novyra para revisar tu alta.',
   CHANGED:'La cuenta o el convenio cambió. Consulta la versión actual antes de aceptar.',
   DRAFT:'El convenio está en revisión. La aceptación aún no está disponible.'
  })[code]||'No se pudo confirmar el estado. Vuelve a consultar antes de intentar de nuevo.';
 };
 function draw(r){
  const d=r.documents,a=r.receipt;
  if(!d?.version||!r.email)throw Error('OFFLINE');
  $('form').hidden=!!a;$('receipt').hidden=!a;
  const stage=r.active&&r.decision==='approved'?'active':r.decision||'pending';
  const [heading,description]=({
   approved:['Solicitud autorizada','Ya puedes preparar tu integración y probar el simulador. Espera a que aparezca «Acceso activo» para enviar solicitudes reales.'],
   declined:['Solicitud rechazada','Tu cuenta del portal sigue disponible. Si necesitas aclarar la decisión, escribe a Novyra con el folio de abajo.'],
   active:['Acceso activo',r.periodic?'Conserva en tu sistema el consentimiento vigente de cada titular. Tu empresa confirma el aviso aquí cada 15 días, sin adjuntar autorizaciones a cada solicitud.':'Registra en tu sistema la autorización de cada titular y conserva la evidencia. Una aceptación puede incluir varios trámites elegidos por esa persona. La API devuelve una referencia por trámite.'],
   pending:['Solicitud en revisión','Recibimos tu solicitud. Puedes volver a esta página desde tu perfil para consultar la decisión de Novyra.']
  })[stage]||['Verifica tu solicitud','Actualiza el estado para consultar la decisión.'];
  $('title').textContent=a?(demo?'Ejemplo de comprobante':heading):'Solicitar acceso a la API';
  $('intro').textContent=a?description:'Conecta tu sistema con Novyra para solicitar trámites y consultar resultados. Revisa los documentos y envía tu solicitud.';
  if(a){
   const fields=[['Cuenta',r.email],['Nombre',a.name],['Empresa',a.company||'En nombre propio'],['Versión',d.version],['Fecha (Ciudad de México)',new Intl.DateTimeFormat('es-MX',{dateStyle:'long',timeStyle:'medium',timeZone:'America/Mexico_City'}).format(new Date(a.date))],['Folio',a.id],['Huella del texto',r.digest]];
   const steps=['Solicitud recibida',stage==='declined'?'Rechazada':stage==='pending'?'En revisión':'Autorizada',stage==='active'?'Acceso activo':'Acceso inactivo'];
   $('steps').replaceChildren(...steps.map((title,i)=>{
    const li=item('li',title);
    if(i===0||i===1&&stage==='approved'||stage==='active')li.className='done';
    else if(i===1)li.className=stage==='declined'?'denied':'pending';
    return li;
   }));
   $('refreshStatus').onclick=load;
   if(!demo&&r.decision==='approved'&&a.id&&$('kit')){
    const button=$('downloadKit'),label=button.querySelector('span'),status=$('kitStatus');
    $('kit').hidden=false;button.disabled=false;button.removeAttribute('aria-busy');label.textContent='Descargar paquete';
    button.onclick=async()=>{
     if(busy||button.disabled)return;
     const ticket=epoch;
     button.disabled=true;button.setAttribute('aria-busy','true');label.textContent='Preparando ZIP…';
     status.textContent='';status.dataset.fail='false';
     try{
      const file=await request({op:'package',account:r.account,digest:r.digest,receipt:a.id});
      if(ticket!==epoch)return;
      if(!(file instanceof Blob)||file.type!=='application/zip')throw Error('OFFLINE');
      const link=document.createElement('a'),url=URL.createObjectURL(file);
      link.href=url;link.download='Novyra-API.zip';link.hidden=true;
      try{document.body.append(link);link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
      status.textContent='Descarga iniciada. Extrae el ZIP y abre el archivo LEEME para comenzar.';
     }catch(e){
      if(ticket!==epoch)return;
      if(e.message==='SESSION')return error('SESSION');
      if(['NOT_APPROVED','NOT_INVITED','CHANGED','ACCOUNT_CHANGED'].includes(e.message))return load();
      status.dataset.fail='true';status.textContent='No pudimos descargar el paquete. Intenta de nuevo en unos momentos.';
     }finally{
      if(ticket===epoch){button.disabled=false;button.removeAttribute('aria-busy');label.textContent='Descargar paquete'}
     }
    };
   }
   if(r.periodic&&r.decision==='approved'){
    const panel=$('period'),p=r.periodic;
    panel.hidden=false;panel.dataset.state=p.state;
    const current=p.state==='current';
    panel.append(item('h2',current?'Confirmación vigente':p.state==='expired'?'Renueva la confirmación de tu empresa':'Confirma el aviso de tu empresa'));
    if(current){
     const fmt=new Intl.DateTimeFormat('es-MX',{dateStyle:'long',timeStyle:'short',timeZone:'America/Mexico_City'});
     panel.append(item('p','Vigente hasta el '+fmt.format(new Date(p.expires))+' (hora del centro de México).'));
    }else{
     panel.append(item('p','Confirma una vez cada 15 días para solicitar trámites por API. Sin esta confirmación se pausan las solicitudes nuevas. No tendrás que adjuntar documentos ni pedir otra aprobación a Novyra por cada consulta.'));
    }
    panel.append(item('p',p.text));
    if(!current&&p.challenge){
     const label=item('label',''),check=item('input',''),button=item('button','Confirmar por 15 días');
     label.className='check';check.type='checkbox';check.id='notice15';
     button.type='button';button.id='confirm15';button.disabled=true;
     label.append(check,item('span','Confirmo esta declaración en representación de mi empresa.'));
     check.onchange=()=>{button.disabled=busy||!check.checked};
     button.onclick=async()=>{
      if(busy||!check.checked)return;
      const ticket=epoch;busy=true;check.disabled=button.disabled=true;button.textContent='Guardando confirmación…';
      try{
       const next=await request({op:'confirm',account:r.account,digest:r.digest,challenge:p.challenge,confirm:true});
       if(ticket!==epoch)return;
       if(next.account!==r.account||next.digest!==r.digest||next.periodic?.state!=='current')throw Error('CHANGED');
       clear();draw(next);panel.scrollIntoView({block:'nearest'});
      }catch(e){if(ticket===epoch)error(e.message)}finally{if(ticket===epoch)busy=false}
     };
     panel.append(label,button);
    }
   }
   fields.push(['Estado',heading]);
   if(r.reviewed_at)fields.push(['Revisión (Ciudad de México)',new Intl.DateTimeFormat('es-MX',{dateStyle:'long',timeStyle:'medium',timeZone:'America/Mexico_City'}).format(new Date(r.reviewed_at))]);
   $('data').replaceChildren(...fields.flatMap(([key,val])=>[item('dt',key),item('dd',val)]));
   documents($('accepted'),d);$('accepted').append(item('p',d.read),item('p',d.accept));
   $('print').onclick=()=>{for(const x of $('accepted').querySelectorAll('details'))x.open=true;window.print()};
  }else{
   $('email').textContent=r.email;documents($('rules'),d);
   $('printTerms').onclick=()=>{for(const x of $('rules').querySelectorAll('details'))x.open=true;window.print()};
   $('readLabel').textContent=d.read;$('agreeLabel').textContent=d.accept;
   function check(e){
    if(e?.target===$('name')||e?.target===$('company'))$('agree').checked=false;
    const company=$('company').value.trim();
    $('send').disabled=busy||$('name').value.trim().length<2||(company!==''&&company.length<2)||!$('notice').checked||!$('agree').checked;
   }
   $('form').oninput=check;check();
   $('form').onsubmit=async event=>{
    event.preventDefault();check();if(busy||$('send').disabled)return;
    const ticket=epoch;
    const payload={op:'accept',account:r.account,digest:r.digest,name:$('name').value.trim(),company:$('company').value.trim(),notice_read:$('notice').checked,agreement:$('agree').checked};
    busy=true;for(const field of $('form').elements)field.disabled=true;
    try{
     const result=await request(payload);
     if(ticket!==epoch)return;
     if(!result.receipt||result.account!==r.account||result.digest!==r.digest)throw Error('CHANGED');
     clear();draw(result);window.scrollTo(0,0);
    }catch(err){
     if(ticket!==epoch)return;
     if(err.message==='INVALID')$('warning').textContent='Revisa el nombre y la empresa. No incluyas claves ni símbolos especiales.';
     else error(err.message);
    }finally{if(ticket===epoch){busy=false;for(const f of $('form').elements)f.disabled=false;check()}}
   };
  }
  $('loading').hidden=true;$('sheet').hidden=false;
 }
 async function load(){
  const ticket=++epoch;clear();busy=false;for(const f of $('form').elements)f.disabled=false;
  $('retry').hidden=true;$('login').hidden=true;$('loading').hidden=false;$('loading').textContent='Verificando tu cuenta de Novyra…';
  try{const data=await request({op:'read'});if(ticket===epoch)draw(data)}
  catch(e){if(ticket===epoch)error(e.message)}
 }
 $('retry').onclick=load;
 window.addEventListener('pageshow',ev=>{if(ev.persisted)load()});
 return load;
}
