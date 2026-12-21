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
   approved:['Solicitud autorizada','Novyra aprobó tu solicitud. El acceso técnico todavía no está activo. Contacta a Novyra para verificar la configuración.'],
   declined:['Solicitud rechazada','Tu cuenta del portal sigue disponible. Si necesitas aclarar la decisión, escribe a Novyra con el folio de abajo.'],
   active:['Acceso activo','Registra en tu sistema la autorización de cada titular y conserva la evidencia. Una aceptación puede incluir varios trámites elegidos por esa persona. La API devuelve una referencia por trámite.'],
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
