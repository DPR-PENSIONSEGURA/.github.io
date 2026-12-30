const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node};
const btn=(text,handler,cls)=>{const b=el('button',text,cls);b.type='button';b.onclick=handler;return b};
const mx=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
const cash=n=>n==null?'Sin dato':mx.format(n/100);
const dt=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'});
const date=s=>s?dt.format(new Date(s)):'Sin fecha';
const services={normal:'Semanas cotizadas',detallada:'Semanas detalladas',sindo_ultimo_retiro:'SINDO último retiro'};
const prices={get normal(){const at=Date.now();return at>=Date.parse('2026-12-30T16:00:00-06:00')?1700:at>=Date.parse('2026-12-28T00:00:00-06:00')?1900:2000},detallada:2500,sindo_ultimo_retiro:4500};
Object.assign(services,{curp:'CURP',acta_nacimiento:'Acta de nacimiento',acta_matrimonio:'Acta de matrimonio',rfc_clon:'RFC Clon',recibo_cfe:'Recibo CFE'});
Object.assign(prices,{curp:400,acta_nacimiento:1100,acta_matrimonio:1100,rfc_clon:1500,recibo_cfe:700});
const titles={add:'Registrar cliente',gift:'Asignar cortesías',price:'Ajustar tarifa',limits:'Editar límites',resume:'Activar acceso',pause:'Suspender acceso',revoke:'Revocar credenciales'};
const states={proceso:['En proceso','warn'],revision:['En revisión','warn'],error:['Con error','bad'],reembolso:['Reembolsada',''],lista:['Lista','good']};
const risk={REPLAY:'Peticiones repetidas',RATE:'Excesos por minuto',QUOTA:'Límite diario alcanzado',DENIED:'Acciones denegadas',REVIEW:'Operaciones por revisar',CONFLICT:'Referencias en conflicto'};
const messages={FORBIDDEN:'Solo la cuenta propietaria puede entrar.',INACTIVE:'La cuenta no está activa o no es una cuenta de cliente.',MISSING:'No se encontró una cuenta con esos datos.',INVALID:'Revisa los valores y el motivo. No se permiten más de 100 cortesías acumuladas por trámite.',EXISTS:'Este cliente ya está registrado.',STALE:'El cliente cambió. Cierra esta ventana y vuelve a consultar el detalle.',NOT_READY:'Falta completar la conexión del cliente o habilitar la API general.',OFFLINE:'No se pudo comprobar la operación. Consulta el historial antes de volver a intentarla.'};
const chip=(s,cls='')=>el('span',s,'pill '+cls);
const endpoint='https://api-326bly7kmq-uc.a.run.app/api/v1/admin/panel/clientes-api';
let page=1,email='',listReq=0,detailReq=0,editClient,kind,working=false;
async function call(body){
 let r,o;
 try{
  const token=sessionStorage.getItem('dpr_staff_token');if(!token)throw Error();
  r=await fetch(endpoint,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
  o=await r.json();
 }catch{throw Error(messages.OFFLINE)}
 if(!r.ok||!o.success||!o.data?.ok)throw Error(r.status===401?'Tu sesión venció. Vuelve a iniciar sesión.':messages[o.error]||messages.OFFLINE);
 return o.data;
}
function table(head,rows,none,cls){
 if(!rows.length)return el('p',none,'empty');
 const tbl=el('table',undefined,cls),tr=tbl.createTHead().insertRow();
 for(const h of head){const th=el('th',h);th.scope='col';tr.append(th)}
 const body=tbl.createTBody();
 for(const values of rows){
  const row=body.insertRow();
  values.forEach((v,i)=>{const td=row.insertCell();if(i&&head[i]&&!(v instanceof HTMLButtonElement))td.dataset.label=head[i];td.append(...(Array.isArray(v)?v:[v]))});
 }
 return tbl;
}
function pager(n,total,go){
 if(total<=20&&n===1)return [];
 const prev=btn('Anterior',()=>go(n-1)),next=btn('Siguiente',()=>go(n+1));
 prev.disabled=n<=1;next.disabled=n*20>=total;
 return [prev,el('small',n+' de '+Math.max(1,Math.ceil(total/20))),next];
}
const approvalTag=decision=>decision==='approved'?chip('Alta autorizada','good'):decision==='declined'?chip('Alta rechazada','bad'):chip('Por autorizar','warn');
function badge(c,gate){
 if(!c.user_ok)return chip('Cuenta inactiva','bad');
 if(!c.key||!c.cert)return chip('Sin credenciales','warn');
 if(!c.enabled)return chip('Suspendido');
 if(Date.parse(c.expires)<=Date.now())return chip('Vencido','bad');
 return gate?chip('Activo','good'):chip('API en pausa','warn');
}
function notice(s,cls=''){ $('notice').textContent=s;$('notice').className=cls }
async function load(success=''){
 const seq=++listReq;
 $('list').replaceChildren(el('p','Consultando clientes…','empty'));
 $('new').disabled=true;$('pages').replaceChildren();$('updated').textContent='';$('queue').replaceChildren();
 try{
  const data=await call({action:'list',page,...(email?{email}:{})});
  if(seq!==listReq)return;
  $('new').disabled=false;
  for(const k of ['today','total','enabled','alerts'])$(k).textContent=data[k];
  notice([success,data.gate?'':'La API general está en pausa. Puedes preparar las cuentas sin abrir el acceso ni emitir cargos.'].filter(Boolean).join(' '),data.gate?'good':'');
  if(data.queue?.unavailable)$('queue').append(el('p','No se pudieron consultar las altas. Actualiza la lista.','callout'));
  else if(data.queue?.count&&data.queue.first){
   const q=el('div',undefined,'callout flex');
   q.append(el('strong',data.queue.count===1?'Una solicitud de API por autorizar':data.queue.count+' solicitudes de API por autorizar'),
    btn('Revisar solicitud',()=>detail(data.queue.first),'primary'));
   $('queue').append(q);
  }
  const rows=data.rows.map(c=>{
   const total=Object.values(c.credits||{}).reduce((a,b)=>a+b,0);
   return [[el('strong',c.email||'Cuenta sin correo'),c.alerts?chip(c.alerts===1?'1 alerta':c.alerts+' alertas','warn'):el('small',c.paid?'Cobro con saldo':'Solo cortesías')],c.decision?[approvalTag(c.decision),badge(c,data.gate)]:badge(c,data.gate),el('span',cash(c.balance),'amount'),[el('b',cash(c.spent)),el('small',c.today+' de '+c.daily_count+' solicitudes')],String(total),btn('Administrar',()=>detail(c.id))];
  });
  $('list').replaceChildren(table(['Cliente','Acceso','Saldo','Consumo hoy','Cortesías',''],rows,email?'Este correo no tiene una integración registrada.':'Todavía no hay clientes API. Registra una cuenta existente de Novyra para comenzar.'));
  $('pages').replaceChildren(...pager(page,email?data.rows.length:data.total,n=>{page=n;load()}));
  $('updated').textContent='Actualizado el '+date(Date.now());
 }catch(e){
  if(seq!==listReq)return;
  for(const k of ['today','total','enabled','alerts'])$(k).textContent='—';
  $('list').replaceChildren(el('p',e.message,'empty'));notice('');$('updated').textContent='Usa ↻ para volver a consultar.';
 }
}
function section(container,title){
 const b=el('section',undefined,'block');b.append(el('h3',title));container.append(b);return b;
}
function auditText(e){
 const d=e.detail||{},service=services[d.service];
 if(e.verb==='gift')return service+' · +'+d.quantity+(d.quantity===1?' cortesía':' cortesías');
 if(e.verb==='price')return service+' · '+cash(d.before??prices[d.service])+' → '+cash(d.price);
 if(e.verb==='limits')return [d.before,d.after].map(a=>a[0]+'/min, '+a[1]+'/día, '+cash(a[2])).join(' → ');
 if(e.verb==='revoke')return 'Certificados revocados · '+d.certificates;
 if(e.verb==='credentials')return 'Vencimiento · '+date(d.expires);
 if(e.verb==='authorize')return service+' · '+(d.repeated?'Recurrente':'Un folio')+' · '+d.hours+' h · '+d.ref;
 if(e.verb==='withdraw')return d.ref;
 if(e.verb==='approve'||e.verb==='decline')return 'Convenio v'+d.version+' · Folio '+d.receipt;
 return '';
}
async function detail(id,n=1,success='',toConsents=false){
 const seq=++detailReq,box=$('details');
 if(!$('detail').open)$('detail').showModal();
 $('name').textContent='Detalle';box.replaceChildren(el('p','Actualizando datos…'));
 try{
  const data=await call({action:'detail',id,page:n});
  if(seq!==detailReq||!$('detail').open)return;
  const c=data.client;
  $('name').textContent=c.email||'Cliente sin correo';box.replaceChildren();
  if(success)box.append(el('p',success,'callout good'));
  const tags=el('div',undefined,'flex');
  tags.append(badge(c,data.gate),el('small',c.paid?'Cobro con saldo al agotar cortesías':'Al agotar las cortesías se detienen las solicitudes'));
  box.append(tags);
  const facts=el('div',undefined,'facts');
  for(const [label,value] of [['Saldo actual',cash(c.balance)],['Consumo de hoy',cash(c.spent)],['Solicitudes de hoy',c.today+' / '+c.daily_count],['Alertas en 24 h',c.alerts]]){
   const f=el('div');f.append(el('span',label),el('strong',value));facts.append(f);
  }
  box.append(facts);
  const agreement=data.enrollment;
  if(agreement){
   const step=section(box,'Alta electrónica');
   if(agreement.unavailable)step.append(el('p','No se pudo comprobar el convenio. Revisa la cuenta y la versión disponible.','callout'));
   else if(agreement.receipt){
    const a=agreement.receipt;
    step.append(chip('Aceptado · v'+agreement.version,'good'),el('p',a.name+(a.company?' · '+a.company:' · En nombre propio'),'accepted-by'),
     el('small',date(a.date)+' · Folio '+a.id,'accepted-by'));
    step.append(approvalTag(agreement.decision));
    if(agreement.periodic){
     const p=agreement.periodic;
     step.append(chip(p.state==='current'?'Aviso vigente hasta '+date(p.expires):p.state==='expired'?'Confirmación vencida':'Falta confirmar el aviso',p.state==='current'?'good':'warn'));
    }
    if(agreement.reviewed_at)step.append(el('small','Revisión · '+date(agreement.reviewed_at)));
    if(!c.enabled&&c.user_ok){
     const review=el('div',undefined,'actions');
     if(agreement.decision!=='approved')review.append(btn(titles.approve,()=>edit('approve',c,a),'primary'));
     if(agreement.decision!=='declined')review.append(btn(titles.decline,()=>edit('decline',c,a),'danger'));
     step.append(el('p','La autorización permite completar el alta. La conexión se activa aparte en Acceso y seguridad.','muted'),review);
    }
   }else{
    step.append(chip('Pendiente de aceptación','warn'),el('p','Comparte el enlace con el cliente. Debe abrirlo con su cuenta de Novyra. La aceptación no habilita trámites ni cobros.'));
    const copy=btn('Copiar enlace de alta',async()=>{
     const link='https://novyraservices.org/alta-api/';
     try{await navigator.clipboard.writeText(link);copy.textContent='Enlace copiado'}
     catch{copy.replaceWith(el('p',link,'reference'))}
    });
    step.append(copy);
   }
  }
  const access=section(box,'Acceso y seguridad');
  access.append(el('p','Clave de API '+(c.key?'registrada':'pendiente')+' · '+(c.cert?'Certificado vigente hasta el '+date(c.cert):'Sin certificado vigente'),'muted'));
  const missing=[];
  if(!agreement?.receipt)missing.push('convenio pendiente');
  else if(agreement.decision!=='approved')missing.push(agreement.decision==='declined'?'alta rechazada':'autorización pendiente');
  if(!data.gate)missing.push('API general en pausa');
  if(!c.user_ok)missing.push('cuenta de Novyra inactiva');
  if(Date.parse(c.expires)<=Date.now())missing.push('vigencia pendiente');
  if(!c.scopes.length||!c.services.length)missing.push('permisos pendientes');
  if(!c.key||!c.cert)missing.push('credenciales pendientes');
  if(missing.length)access.append(el('p','Acceso bloqueado · '+missing.join(' · '),'callout'));
  else access.append(el('small',(c.enabled?'Acceso vigente hasta el ':'Permiso configurado hasta el ')+date(c.expires)));
  const bar=el('div',undefined,'actions');
  const toggle=btn(c.enabled?titles.pause:titles.resume,()=>edit(c.enabled?'pause':'resume',c));
  toggle.disabled=!c.enabled&&missing.length>0;
  const revoke=btn(titles.revoke,()=>edit('revoke',c),'danger');revoke.disabled=!c.key&&!c.cert;
  bar.append(toggle,btn(titles.credentials,()=>edit('credentials',c)),revoke);access.append(bar);
  const consents=showConsents(box,data,n);
  const fees=section(box,'Tarifas y cortesías');
  fees.append(table(['Servicio','Precio por folio','Cortesías restantes'],c.services.map(s=>[services[s],cash(c.prices[s]??prices[s]),String(c.credits[s])]),'Sin servicios habilitados.','compact'));
  const costs=el('div',undefined,'actions');
  if(c.services.length)costs.append(btn(titles.gift,()=>edit('gift',c)),btn(titles.price,()=>edit('price',c)));
  fees.append(costs);
  const limits=section(box,'Límites de uso');
  limits.append(el('p',c.rpm+' llamadas por minuto · '+c.daily_count+' solicitudes al día · '+cash(c.daily_cents)+' por día','muted'),btn(titles.limits,()=>edit('limits',c),'flush'));
  const warnings=section(box,'Alertas de las últimas 24 horas');
  if(!data.signals.length)warnings.append(el('small','Sin alertas registradas para esta cuenta.'));
  for(const s of data.signals)warnings.append(el('p',(risk[s.code]||'Por revisar')+' · '+s.n+' · Última el '+date(s.recent),'callout'));
  const orders=section(box,'Solicitudes · '+data.total);
  orders.append(table(['Servicio y folio','Fecha','Importe','Estado'],data.orders.map(o=>[[el('b',services[o.service]),el('small',o.id)],date(o.date),o.trial?'Cortesía':cash(o.amount),chip(...states[o.state])]),'Este cliente todavía no tiene solicitudes por API.','compact'));
  const nav=el('nav');nav.append(...pager(n,data.total,p=>detail(id,p)));orders.append(nav);
  const history=section(box,'Últimos cambios administrativos');
  if(!data.history.length)history.append(el('small','Sin cambios registrados desde que se instaló el panel.'));
  for(const e of data.history){
   const item=el('div',undefined,'event');
   item.append(el('b',titles[e.verb]),el('small',date(e.at_time)+' · '+e.actor),el('p',e.reason));
   if(auditText(e))item.append(el('small',auditText(e)));
   history.append(item);
  }
  if(toConsents)consents.scrollIntoView({block:'start'});else if(n>1)orders.scrollIntoView({block:'start'});else $('detail').scrollTop=0;
 }catch(e){if(seq===detailReq)box.replaceChildren(el('p',e.message,'callout'))}
}

function field(name,label,type,value,attr={}){
 const block=el('label',label),input=el(type==='select'?'select':'input');
 input.id='f-'+name;input.required=true;
 if(type==='select'){
  for(const s of editClient.services)if(kind!=='authorize'||['normal','detallada','sindo_ultimo_retiro'].includes(s))input.append(new Option(services[s],s));
 }else{input.type=type;input.value=value;Object.assign(input,attr)}
 block.append(input);$('fields').append(block);return input;
}
const value=name=>$('f-'+name).value;
const amount=name=>Math.round(Number(value(name))*100);

let selectedGrant;
Object.assign(titles,{approve:'Autorizar acceso',decline:'Rechazar solicitud',authorize:'Registrar autorización',withdraw:'Revocar autorización',credentials:'Vincular credenciales'});
messages.CERTIFICATE='Revisa que el certificado público vigente y la huella correspondan a esta cuenta y hayan sido emitidos por Novyra.';
function showConsents(box,data,n){
 const c=data.client,s=section(box,'Autorizaciones de titulares');
 if(data.enrollment?.periodic){
  s.append(el('p','La empresa confirma el aviso en su perfil cada 15 días. Conserva en su sistema el consentimiento de cada titular. Novyra no solicita referencias ni documentos adicionales por folio.','muted'));
  if(!data.consent_count)return s;
  s.append(el('p','Referencias anteriores a la confirmación empresarial'));
 }else{
 s.append(el('p','Tú autorizas a la empresa. Desde su sistema, la empresa registra el consentimiento de cada titular y conserva la evidencia. Aquí puedes consultar las referencias y revocarlas.','muted'));
 if(c.services.some(id=>['normal','detallada','sindo_ultimo_retiro'].includes(id))){
  const manual=el('details');
  manual.append(el('summary','Registro manual opcional para IMSS'),el('p','Úsalo solo si verificaste la identidad del titular y su permiso. Entrega la referencia únicamente a la empresa autorizada.','muted'),btn(titles.authorize,()=>edit('authorize',c),'flush'));
  s.append(manual);
 }
 }
 const rows=(data.consents||[]).map(g=>{
  const used=g.uses>0&&!g.repeated,expired=Date.parse(g.expires)<=Date.now();
  const actions=el('div',undefined,'actions'),ref=el('small',g.ref,'reference');
  if(!g.revoked_at&&!expired&&!used){
   const copy=btn('Copiar',async()=>{try{await navigator.clipboard.writeText(g.ref);copy.textContent='Copiada'}catch{getSelection()?.selectAllChildren(ref);copy.textContent='Copia la selección'}});
   actions.append(copy);
  }
  if(!g.revoked_at)actions.append(btn('Revocar',()=>edit('withdraw',c,g),'danger'));
  const state=g.revoked_at?'Revocada':expired?'Vencida':used?'Utilizada':'Vigente';
  return [[el('b',services[g.service]),ref,el('small','Evidencia · '+g.evidence_no)],[chip(state,state==='Vigente'?'good':''),el('small',date(g.expires))],g.repeated?g.uses+' usos':g.uses+' de 1',actions];
 });
 s.append(table(['Trámite y referencia','Vigencia','Usos',''],rows,'Sin autorizaciones registradas en esta página.','compact'));
 const nav=el('nav');
 nav.append(...pager(n,data.consent_count||0,p=>detail(c.id,p,'',true)));
 s.append(nav);return s;
}
function identityFields(action){
 if(action==='credentials'){
  field('certificate','Certificado público emitido por Novyra (.pem)','file','',{accept:'.pem,.crt'});
  field('fingerprint','Huella SHA-256 de la clave de API (64 caracteres)','text','',{pattern:'[0-9A-Fa-f]{64}',maxLength:64,autocomplete:'off',spellcheck:false});
 }
 if(action!=='authorize')return;
 const service=field('service','Trámite autorizado','select');
 const curp=field('curp','CURP del titular','text','',{minLength:18,maxLength:18,autocomplete:'off',spellcheck:false});
 const nss=field('nss','Número de Seguridad Social','text','',{pattern:'[0-9]{11}',maxLength:11,inputMode:'numeric',autocomplete:'off'});
 service.onchange=()=>{
  for(const [input,skip] of [[curp,'sindo_ultimo_retiro'],[nss,'normal']]){
   input.parentNode.hidden=service.value===skip;
   input.required=service.value!==skip;
   if(!input.required)input.value='';
  }
 };service.onchange();
 const channel=field('channel','Medio de autorización','select');
 channel.replaceChildren(new Option('Documento firmado','firma'),new Option('WhatsApp','whatsapp'),new Option('Consentimiento en el portal','portal'));
 field('evidence','Evidencia revisada para este trámite','file','',{accept:'.pdf,.png,.jpg,.jpeg,.txt'});
 $('fields').append(el('small','Solo se guarda la huella digital del archivo. Conserva el original en tu expediente privado.'));
 const mode=field('mode','Alcance del consentimiento','select');
 mode.replaceChildren(new Option('Un solo folio','single'),new Option('Varios folios durante la vigencia','repeated'));
 field('hours','Horas de vigencia desde ahora (máximo 168)','number',24,{min:1,max:168,step:1});
 const accept=field('verified','Verifiqué la identidad, el trámite, el alcance y la vigencia autorizados por el titular.','checkbox','');
 accept.parentNode.className='attestation';accept.parentNode.prepend(accept);
 for(const input of $('fields').querySelectorAll('input,select'))if(input!==accept)input.addEventListener('input',()=>{accept.checked=false});
}
async function submitChange(data){
 if(kind==='withdraw')data.ref=selectedGrant.ref;
 if(kind==='approve'||kind==='decline')data.receipt=selectedGrant.id;
 if(kind==='authorize'){
  const file=$('f-evidence').files[0];
  if(!file?.size||file.size>12*1024*1024)throw Error('Elige una evidencia de hasta 12 MB con contenido.');
  const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  Object.assign(data,{evidence_no:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join(''),service:value('service'),hours:Number(value('hours')),channel:value('channel'),repeated:value('mode')==='repeated',verified:$('f-verified').checked});
  if(data.service!=='sindo_ultimo_retiro')data.curp=value('curp').trim().toUpperCase();
  if(data.service!=='normal')data.nss=value('nss').trim();
 }
 if(kind==='credentials'){
  const f=$('f-certificate').files[0];
  if(!f?.size||f.size>8192)throw Error(messages.CERTIFICATE);
  const pem=(await f.text()).trim();
  if(!/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/.test(pem))throw Error(messages.CERTIFICATE);
  Object.assign(data,{account:editClient.email,certificate:pem,fingerprint:value('fingerprint').trim().toLowerCase()});
 }
 try{return await call(data)}catch(err){
  if(err.message===messages.EXISTS&&kind==='authorize')throw Error('Esta evidencia ya se registró. Consulta las referencias de este cliente.');
  if(err.message===messages.EXISTS&&kind==='credentials')throw Error('Certificado o huella ya registrados. Verifica la ficha antes de volver a intentar.');
  if(err.message===messages.INVALID&&kind==='authorize')throw Error('Revisa la CURP, el número de seguro, la vigencia y el motivo sin datos del titular.');
  throw err;
 }
}
function edit(action,c,grant){
 if(working)return;
 editClient=c;kind=action;selectedGrant=grant;
 $('fields').replaceChildren();$('reason').value=action==='add'?'Registro para el alta electrónica':'';$('error').textContent='';
 $('reason').parentElement.hidden=action==='add';
 $('reason').required=action!=='add';
 $('title').textContent=titles[action];$('person').textContent=c?.email||'Cuenta de Novyra';
 $('confirm').className='primary'+(action==='revoke'?' danger':'');
 $('confirm').textContent=action==='revoke'?'Revocar y suspender':'Confirmar';
 const num=(n,label,val,max)=>field(n,label,'number',val,{min:1,step:1,max});
 const money=(n,label,val)=>field(n,label,'number',(val/100).toFixed(2),{min:'0.01',max:12500,step:'0.01'});
 if(action==='add')field('email','Correo registrado en Novyra','email',email,{maxLength:254});
 if(['price','gift'].includes(action)){
  const sel=field('service','Servicio','select');
  if(action==='price'){
   const input=money('price','Nuevo precio por solicitud (MXN)',c.prices[sel.value]??prices[sel.value]);
   sel.onchange=()=>{input.value=((c.prices[sel.value]??prices[sel.value])/100).toFixed(2);preview()};
  }else num('quantity','Cortesías adicionales',1,100);
 }
 if(action==='limits'){
  num('rpm','Llamadas por minuto',c.rpm,180);
  num('daily_count','Solicitudes por día',c.daily_count,500);
  money('daily_cents','Tope de consumo diario (MXN)',c.daily_cents);
 }
 identityFields(action);
 preview();$('change').showModal();$('change').scrollTop=0;
}
function preview(){
 const c=editClient;
 const svc=$('f-service')?.value;
 let text={add:'Se crea una ficha sin acceso, cargos ni cortesías. La configuración de credenciales se realiza por separado.',revoke:'Esta acción es irreversible. Se invalidarán la clave y todos los certificados de este cliente. El acceso quedará suspendido.',pause:'El cliente dejará de usar la API. Las solicitudes enviadas pueden completarse. Su saldo no cambia.',resume:'Se restablecerán únicamente los permisos ya configurados para este cliente.',limits:'Los límites se aplican a las nuevas operaciones. El consumo diario se cuenta desde medianoche en Ciudad de México.'}[kind];
 if(kind==='price')text='Precio actual '+cash(c.prices[svc]??prices[svc])+'. Nuevo precio '+cash(amount('price'))+'. Tarifa general '+cash(prices[svc])+'. Solo afecta folios futuros de pago.';
 if(kind==='gift'){
  const next=c.credits[svc]+Number(value('quantity'));
  text='Pasará de '+c.credits[svc]+' a '+next+(next===1?' cortesía disponible para ':' cortesías disponibles para ')+services[svc]+'. El saldo no cambia.';
 }
 if(kind==='authorize')text=(value('mode')==='single'?'Un solo folio. ':'Permite varias solicitudes para el mismo titular y trámite. ')+ 'La autorización vence en '+value('hours')+' horas. Elige un plazo cubierto por la evidencia. Evita incluir datos personales en el motivo.';
 if(kind==='credentials')text='Usa solo el certificado público y la huella. No pegues claves privadas. Se revocará el certificado anterior y el acceso quedará suspendido.';
 if(kind==='withdraw')text='Se bloquearán nuevas solicitudes y descargas para '+services[selectedGrant.service]+' con la referencia '+selectedGrant.ref+'. Los trámites ya enviados podrán concluir.';
 if(kind==='approve')text='El cliente verá su solicitud autorizada. El acceso técnico seguirá inactivo hasta que se verifique la conexión y se active por separado. No se asignan cortesías ni cargos.';
 if(kind==='decline')text='El cliente verá su solicitud rechazada. Mantendrá su cuenta del portal. El motivo quedará en tu historial interno.';
 $('preview').textContent=text;
}
async function save(e){
 e.preventDefault();if(working)return;
 const reason=$('reason').value.trim();
 if(reason.length<4){$('error').textContent='Escribe un motivo de al menos cuatro caracteres.';return}
 const data={action:kind,reason,confirm:true};
 if(editClient)Object.assign(data,{id:editClient.id,revision:editClient.revision});
 if(kind==='add')data.email=value('email').trim().toLowerCase();
 if(kind==='price'||kind==='gift')data.service=value('service');
 if(kind==='price')data.price=amount('price');
 if(kind==='gift')data.quantity=Number(value('quantity'));
 if(kind==='limits')Object.assign(data,{daily_count:Number(value('daily_count')),rpm:Number(value('rpm')),daily_cents:amount('daily_cents')});
 working=true;$('error').textContent='';
 const locks=[...$('edit').elements];for(const n of locks)n.disabled=true;
 try{
  const result=await submitChange(data);
  $('change').close();
  if(kind==='add'){$('email').value='';email='';page=1}
  await Promise.all([load(),detail(result.id,1,'Cambio guardado en el historial.',kind==='authorize'||kind==='withdraw')]);
 }catch(e){$('error').textContent=e.message}
 finally{working=false;for(const n of locks)n.disabled=false}
}
async function start(){
 const staff=await window.nvPanelReady;
 if(staff?.is_owner!==true||staff.role!=='admin'||staff.service||staff.must_change_password){$('auth').textContent=messages.FORBIDDEN;return}
 $('app').hidden=false;$('auth').hidden=true;
 $('search').onsubmit=e=>{e.preventDefault();email=$('email').value.trim().toLowerCase();page=1;load()};
 $('refresh').onclick=()=>{email='';page=1;$('email').value='';load()};
 $('new').onclick=()=>edit('add',null);
 $('close').onclick=()=>$('detail').close();
 $('detail').onclose=()=>{detailReq++;$('details').replaceChildren()};
 $('cancel-top').onclick=$('cancel').onclick=()=>$('change').close();
 $('change').oncancel=e=>{if(working)e.preventDefault()};
 $('change').onclose=()=>{$('fields').replaceChildren();$('reason').value='';selectedGrant=null};
 $('fields').oninput=preview;$('edit').onsubmit=save;
 await load();
}
start().catch(()=>$('auth').textContent='No se pudo verificar la sesión. Inicia sesión de nuevo.');
