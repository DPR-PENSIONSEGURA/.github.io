import {panel} from './ritmo.mjs?v=2';
import {evidenceForm,showProof} from './evidencia.mjs?v=1';
import {vigilar,enlaceCarpeta} from './carpeta.mjs?v=6';
import {shiftView} from './turnos.mjs?v=4';
import {registroEquipo} from './registro.mjs?v=2';
import {compartir} from './compartir.mjs?v=2';
import {orientacion} from './guia.mjs?v=4';
const $=id=>document.getElementById(id);
const control=new URLSearchParams(location.search).get('vista')==='control';
const api='https://api-326bly7kmq-uc.a.run.app/api/v1/'+(control?'admin/panel/':'')+'operaciones-imss';
const sessionKey=control?'dpr_staff_token':'nv_imss_exclusivo';
const getToken=()=>sessionStorage.getItem(sessionKey);
const states={reserva:'Confirmando',cola:'En cola',trabajando:'En atención',revision:'En revisión',contacto:'Requiere al titular',subiendo:'Verificando PDF',listo:'Entregada',cerrado:'Cerrada'};
const account={activo:'Acceso activo',pendiente:'Sin activar',invitado:'Invitación vigente'};
Object.assign(states,{devolviendo:'Verificando devolución',reembolsado:'Reembolsada'});
for(const s of ['devolviendo','reembolsado'])$('view').add(new Option(states[s],s));
const dateMX=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fmt=at=>dateMX.format(new Date(at));
const clockMX=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const received=j=>j.receivedAt||j.at;
const arrival=j=>received(j)?'Recibida '+fmt(received(j))+' CDMX':'Hora de entrada pendiente';
const jobs=()=>[...(model?.items||[]),...(model?.trials||[])];
const pending=()=>jobs().filter(x=>x.id&&x.state==='cola').sort((a,b)=>Number(!!b.extra)-Number(!!a.extra)||received(a)-received(b));
const processing=()=>jobs().find(x=>['trabajando','devolviendo','subiendo'].includes(x.state));
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
const block=cls=>make('div',null,cls);
const button=(text,cls,fn)=>{const b=make('button',text,cls);b.type='button';b.onclick=()=>guard(fn);return b};
const badge=(text,state)=>make('span',text,'badge '+state);
const say=(text,bad=false)=>{$('toast').hidden=false;$('toast').className=bad?'bad':'';$('toast').textContent=text};
let model,working=false,refreshing=false,epoch=0,manualId='',promptInstall=null;
let manualClaim=0,partial=null;
const isCard=j=>j?.extra==='Tarjeta NSS';
const serviceName=j=>j.extra||'Semanas cotizadas';
function serviceLabel(j){
 const label=make('strong',serviceName(j),'serviceLabel');
 label.dataset.kind=isCard(j)?'nss':j.extra?'vigencia':'semanas';
 return label;
}
const sameJob=(a,b)=>!!a&&!!b&&a.id===b.id&&a.claimed===b.claimed&&a.assigned===b.assigned&&a.extra===b.extra;
const missingLabel=kind=>kind==='tarjeta'?'la tarjeta NSS':'la hoja de asignación';
const current=()=>model&&[...(model.trials||[]),...model.items].find(j=>j.state==='trabajando'&&j.curp);
const canScan=()=>!working&&!refreshing&&!$('issue').open&&!$('share').open&&getToken()&&current();
const watcher=vigilar({active:current,send:(f,id)=>canScan()?guard(()=>send(f,id,'carpeta')):false,warn:m=>say(m,true)});
const folderName=()=>({uno:'IMSS-1',dos:'IMSS-2',tres:'IMSS-3',cuatro:'IMSS-4'})[model.me];
const done=j=>['listo','cerrado','reembolsado'].includes(j.state);
const shifts=shiftView({$,control,make,block,badge,button,guard,rpc,update,say,fmt});
const enrollment=control?null:registroEquipo({$,make,guard,rpc,update,say,fmt});
const shared=control?null:compartir({$,guard,say,update,send,current,getToken});
const summaryPanel=panel({$,control,make,block,button,rpc,update,say});
window.addEventListener('offline',summaryPanel.stale);
document.addEventListener('visibilitychange',()=>{if(document.hidden)summaryPanel.stale()});
const evidence=evidenceForm();
$('proofClose').onclick=()=>$('proofDialog').close();
$('board').classList.toggle('advisor',!control);
const android=/Android/i.test(navigator.userAgent);
const link=!control&&!android&&window.showDirectoryPicker?enlaceCarpeta(watcher,()=>{
 if(model&&!$('station').hidden){folderUI();guide?.sync()}
}):null;
const installed=()=>window.matchMedia('(display-mode: standalone)').matches;
let shareReady=false;
const guide=control?null:orientacion({$,current,folder:()=>watcher.connected(),android,canShare:()=>shareReady&&installed(),missing:()=>partial?.missing});
window.addEventListener('pagehide',()=>{partial=null;manualId='';$('manual').value=''});
window.addEventListener('pageshow',e=>{if(e.persisted&&!control&&model)guard(update)});
async function guard(fn){
 if(working)return;working=true;$('toast').hidden=true;
 try{await fn()}catch(e){say(e.message,true)}finally{working=false}
}
function closeSession(){
 summaryPanel.clear();$('proofDialog').close();$('nextImss').replaceChildren();
 $('capacitacion')?.remove();
 enrollment?.clear();
 $('team').replaceChildren();$('name').textContent='Centro de operaciones IMSS';
 guide?.clear();
 shared?.clear();
 shifts.clear();
 epoch++;link?.forget();watcher.clear();model=null;partial=null;manualId='';$('manual').value='';
 if(!control)sessionStorage.removeItem(sessionKey);
 $('trials').replaceChildren();$('rows').replaceChildren();$('focus').replaceChildren();$('board').hidden=true;$('exit').hidden=true;$('login').hidden=control;
 $('issue').close();$('invitation').close();$('code').value='';$('pass').value=$('inv').value=$('again').value='';
}
async function rpc(route='',body){
 const form=body instanceof FormData,file=body instanceof Blob||form;
 const res=await fetch(api+route,{method:body?'POST':'GET',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    signal:AbortSignal.timeout(file?60000:20000),headers:{...(route==='/login'?{}:{Authorization:'Bearer '+getToken()}),...(body&&!form?{'Content-Type':file?'application/pdf':'application/json'}:{})},
    body:body?(file?body:JSON.stringify(body)):undefined});
 const data=await res.json().catch(()=>({}));
 if(!res.ok||!data.success){
   if([401,403].includes(res.status)&&route!=='/login')closeSession();
   throw Error(data.message||'Operación sin confirmar. Actualiza antes de volver a intentar.');
 }
 return data;
}
async function update(){
 if(!getToken())return;
 const gen=++epoch;refreshing=true;
 try{
  const data=await rpc(control?'':'/cola?registro=1');
  if(gen!==epoch)return;
  const previous=current();model=data;
  if(!control&&!sameJob(previous,current())){
   partial=null;manualId='';watcher.focus();
  }
  $('login').hidden=true;$('board').hidden=false;$('exit').hidden=control;
  const blocked=enrollment?.render(data)===true;
  $('board').classList.toggle('needsRegistration',blocked);
  if(blocked){
   summaryPanel.clear();$('nextImss').hidden=true;
   $('capacitacion')?.remove();
   guide?.clear();link?.forget();watcher.clear();partial=null;manualId='';$('manual').value='';
   $('name').textContent=data.people[0].name;document.querySelector('#board .tag').textContent='EQUIPO NOVYRA';
   for(const id of ['pilot','station','trials'])$(id).hidden=true;
   for(const id of ['trials','rows','focus','metrics'])$(id).replaceChildren();
   shifts.render(data);$('stamp').textContent='Actualizado el '+fmt(Date.now());return;
  }
  if(link){await link.restore(folderName());if(gen!==epoch)return}
  $('pilot').hidden=!control;$('station').hidden=control;
  summaryPanel.render(data);
  if(control)renderAdmin();else renderStation();
  shifts.render(data);
  renderCapacitacion();renderTrials();renderRows();$('stamp').textContent='Actualizado el '+fmt(Date.now());
  shared?.check();
  guide?.sync();
 }catch(e){
  if(gen===epoch)summaryPanel.stale();
  throw e;
 }finally{refreshing=false}
}
async function admin(action,agent,id){
 const pause=(model.lote20?['dos','tres']:['uno','dos']).includes(agent);
 if(['invite','revoke'].includes(action)&&model.people.find(p=>p.id===agent)?.status!=='pendiente'&&!confirm(pause?'El acceso anterior quedará invalidado y se pausarán las entradas. ¿Continuar?':'Se invalidará el acceso anterior. ¿Continuar?'))return;
 const r=await rpc('',{action,agent,id});
 if(r.secret){
   $('invitationTitle').textContent=model.people.find(p=>p.id===agent).name;
   $('url').value=location.origin+'/operaciones-imss/';$('code').value=r.secret;$('copied').textContent='';
   $('invitation').showModal();
 }
 await update();
}
function renderCapacitacion(){
 $('capacitacion')?.remove();
 const c=model.capacitacion;
 if(!c?.progreso?.length||!control&&c.progreso.every(p=>p.terminadas>=23))return;
 const box=make('section',null,'white'),title=block('title');
 box.id='capacitacion';
 const completa=c.progreso.every(p=>p.asignadas>=23);
 title.append(make('h2','Capacitación · Semanas cotizadas'),badge('Solicitudes reales','revision'));
 box.append(title);
 for(const p of c.progreso){
  const name=control?model.people.find(x=>x.id===p.a)?.name+' · ':'';
  const text=p.etapa===1?'Inicio · '+p.cumplidas+' de 3 resueltas · '+p.asignadas+' asignadas':
    'Segunda tanda · '+(p.asignadas-3)+' de 20 asignadas · '+p.terminadas+' de 23 resueltas en total';
  box.append(make('p',name+text+(p.acceso?'':' · Revisar acceso')));
 }
 if(!c.activa&&!completa)box.append(make('p','Nuevas asignaciones en pausa.'));
 if(!control)box.append(make('small','Cada entrega o devolución afecta al cliente. Solo cuentan los PDF entregados y los errores definitivos con devolución confirmada.'));
 if(control&&!completa)box.append(button(c.activa?'Pausar capacitación':'Reanudar capacitación','minor',async()=>{
  if(confirm(c.activa?'¿Pausar las nuevas asignaciones de capacitación? Se conservan los folios actuales.':'¿Continuar con las plazas pendientes de las tres asesoras?'))await admin(c.activa?'pausarCapacitacion':'continuarCapacitacion','equipo');
 }));
 if(control)$('station').before(box);else $('shifts').after(box);
}
function renderAdmin(){
 const {people,items,enabled,limit}=model;
 $('export').hidden=false;$('export').disabled=!items.length;
 const used=items.filter(j=>!j.rutaUno&&!j.rutaCuatro&&!j.etapaCap).length,full=used>=limit;
 const batch=model.lote20;
 const ready=batch?['dos','tres'].every(id=>people.some(p=>p.id===id&&p.status==='activo'&&p.registro)):['uno','dos'].every(id=>people.some(p=>p.id===id&&p.status==='activo'));
 $('pilotTitle').textContent='Piloto de '+limit+' solicitudes';
 $('pilotLimit').textContent=' / '+limit;$('progress').max=limit;
 $('flag').textContent=full?'Cupo completo':enabled?'En curso':model.started?'En pausa':'Preparado';
 $('brief').textContent=full?'Las solicitudes nuevas siguen la ruta habitual.':enabled?'Las nuevas solicitudes del portal se alternan entre los asesores 1 y 2.':!ready?'Activa los dos accesos antes de iniciar. Las solicitudes siguen la ruta habitual.':'Al iniciar, los folios del piloto quedarán exclusivamente en estas bandejas.';
 $('used').textContent=used;$('progress').value=used;
 $('run').hidden=full;$('run').textContent=enabled?'Pausar entradas':model.started?'Reanudar piloto':'Iniciar piloto';
 if(model.soloUno){
  $('flag').textContent='Prueba · Asesor 1';
  $('brief').textContent=(model.pendientesUno===2
   ?'Las próximas dos solicitudes de Semanas normales del portal se asignarán al Asesor 1.'
   :'La próxima solicitud de Semanas normales del portal se asignará al Asesor 1.')+' El piloto general sigue en pausa.';
  $('run').textContent='Cancelar reserva';
 }
 const exclusiva=model.exclusivo==='dos';
 const destino=batch?'a Diafer y Addy':exclusiva?'solo a Diafer Escamilla':'a los asesores 1 y 2';
 if(batch){
  $('brief').textContent='Lote adicional · Diafer '+batch.dos+' de 10 · Addy '+batch.tres+' de 10. '+
    (full?'Las nuevas solicitudes siguen la ruta habitual.':!ready?'Revisa ambos accesos y registros.':(limit-items.length)+' lugares disponibles.');
 }
 if(exclusiva&&!full){
  $('flag').textContent=enabled?'En curso · Solo Diafer':'En pausa · Solo Diafer';
  $('brief').textContent=(enabled?'Diafer Escamilla recibe':'Al reanudar, Diafer Escamilla recibirá')+
   ' en exclusiva las solicitudes nuevas de Semanas normales del portal. Lugares disponibles: '+(limit-used)+'.';
 }
 $('run').disabled=!enabled&&!(exclusiva?people.some(p=>p.id==='dos'&&p.status==='activo'&&p.registro):ready);
 $('run').onclick=()=>guard(async()=>{
  if(confirm(enabled?'Los folios asignados seguirán disponibles. ¿Pausar nuevas entradas?':'¿Asignar '+destino+' las siguientes '+(limit-used)+' solicitudes de Semanas normales del portal sin enviarlas a proveedores?'))await admin(enabled?'pause':'start',!enabled&&exclusiva?'dos':undefined);
 });
 if(model.prioridadUno){
  const {activa,libre}=model.prioridadUno;
  $('pilotTitle').textContent='Reparto de Rodolfo';
  $('flag').textContent=activa?'Activo':'En pausa';
  const capacitando=model.capacitacion?.activa&&model.capacitacion.progreso.some(x=>x.acceso&&x.asignadas<x.cupo);
  $('brief').textContent=activa?'Primero Tarjeta NSS y Vigencia de Derechos. '+(capacitando?'Semanas da prioridad a la capacitación.':libre?'Disponible para una solicitud de Semanas.':'Las demás Semanas siguen su ruta habitual.'):'El reparto de Rodolfo está en pausa. Conserva sus folios asignados.';
  $('progress').hidden=true;
  $('used').textContent=items.filter(j=>j.assigned==='uno'&&!done(j)).length;
  $('pilotLimit').textContent=' abiertas';
  $('run').hidden=false;
  $('run').disabled=!activa&&!people.some(p=>p.id==='uno'&&p.status==='activo'&&p.registro);
  $('run').textContent=activa?'Pausar reparto de Rodolfo':'Reanudar reparto de Rodolfo';
  $('run').onclick=()=>guard(async()=>{
   if(confirm(activa?'¿Pausar entradas nuevas para Rodolfo? Conservará sus folios.':'¿Reactivar NSS, Vigencias y una solicitud de Semanas cuando quede libre?'))await admin(activa?'priorityOff':'priorityOn','uno');
  });
 }
 $('team').replaceChildren();
 for(const [idx,p] of people.entries()){
   const list=items.filter(j=>j.assigned===p.id),results=list.filter(j=>j.state==='listo');
   const card=block('white person'),header=block('kicker'),tools=block('actions');
   const carolina=p.id==='cuatro'&&model.prioridadCuatro;
   header.append(make('strong',(idx+1)+' · '+p.name+(p.id==='tres'?' · Apoyo por asignación':p.id==='cuatro'&&!carolina?' · Asignación manual':'')),badge(account[p.status],p.status));
   const avg=results.length?Math.round(results.reduce((n,j)=>n+j.updated-j.at,0)/results.length/60000)+' min en promedio':'Sin tiempo medio aún';
   card.append(header,make('p',list.length+' asignadas · '+results.length+' entregadas · '+avg));
   if(carolina){
     const on=carolina.activa;
     card.append(make('small',on?'Reparto activo · Prioridad para NSS y Vigencias. Una solicitud de Semanas cuando la bandeja esté libre.':'Reparto en pausa · Conserva los folios que ya tiene.'));
     if(on||p.status==='activo'&&p.registro)tools.append(button(on?'Pausar reparto de Carolina':'Reanudar reparto de Carolina','minor',async()=>{
      if(confirm(on?'¿Pausar las nuevas asignaciones a Carolina? Conservará sus folios.':'¿Reactivar NSS, Vigencias y Semanas para Carolina?'))await admin(on?'priorityOff':'priorityOn','cuatro');
     }));
   }
   if(p.registro){
    const proof=make('details',null,'adminReg');
    proof.append(make('summary','Registro confirmado · '+fmt(p.registro.at)),make('strong',p.registro.name),
     make('p','Teléfono · '+p.registro.phone),make('small',(p.id==='tres'?'Privacidad, apoyo y confidencialidad':'Privacidad, jornada y confidencialidad')+' · Versión '+p.registro.edition),
     make('small','Folio de registro · '+p.registro.id));
    card.append(proof);
   }else if(p.status==='activo')card.append(make('p','Pendiente de completar su registro','warning'));
   tools.append(button(p.status==='pendiente'?'Generar invitación':p.status==='invitado'?'Nueva invitación':'Restablecer acceso','minor',()=>admin('invite',p.id)));
   if(p.status!=='pendiente')tools.append(button('Revocar','link',()=>admin('revoke',p.id)));
   card.append(tools);$('team').append(card);
 }
}
function folderUI(){
 const on=watcher.connected();
 if(android){
  $('folder').hidden=true;
  $('fstatus').textContent=shareReady?'Compartir PDF desde Android':'Adjuntar desde el celular';
  $('fhelp').textContent=!shareReady?'Pulsa «Atender» y elige «Adjuntar PDF» desde Descargas.':
    installed()?'Pulsa «Atender». Abre el PDF y elige Compartir → Novyra IMSS. Revisa el folio y confirma. También puedes usar «Adjuntar PDF».':
    'Instala Novyra IMSS desde el menú de Chrome. Abre la aplicación y pulsa «Atender». En el PDF elige Compartir → Novyra IMSS. También puedes adjuntarlo desde Descargas.';
  return;
 }
 const reconnect=link?.canReconnect();
 $('fstatus').closest('.folder').classList.toggle('disconnected',!on);
 $('folder').textContent=on?'Desvincular':reconnect?'Reconectar carpeta':'Vincular carpeta';
 $('folder').hidden=!window.showDirectoryPicker;
 const title=on?'Carpeta activa · '+watcher.name():'Carpeta desconectada · Carga automática inactiva';
 if($('fstatus').textContent!==title)$('fstatus').textContent=title;
 $('fhelp').textContent=!window.showDirectoryPicker?'Abre esta página en Chrome o Edge de escritorio para vincular una carpeta. También puedes adjuntar el PDF manualmente.':on?
  'Pulsa «Atender» antes de guardar un PDF nuevo. Mantén abierta esta pestaña. '+(link?.remembered()?'Al recargar, la carpeta se reconectará si conserva el permiso de lectura.':'Si recargas, vuelve a vincular la carpeta.')+' Para archivos anteriores usa «Adjuntar PDF».':
  (reconnect?'Pulsa «Reconectar carpeta» y permite la lectura.':'Vincula tu carpeta local '+folderName()+' o '+folderName().replace('-',' ')+'.')+' Los PDF guardados antes de conectar se deben subir con «Adjuntar PDF».';
}
async function action(id,action){
 await rpc('/folio',{id,action});await update();
 if(action==='take'&&!guide?.active())$('focus').scrollIntoView({block:'nearest'});
 else if(action!=='take')showNext();
}
function showNext(){
 if(!control&&getToken()&&!current()&&!$('nextImss').hidden&&!guide?.active())$('nextImss').scrollIntoView({block:'center'});
}
function openIssue(j){
 if(control||!j?.id||j.id!==current()?.id||refreshing||$('issue').open)return;
 guide?.close();
 const modal=$('issue'),select=$('reason'),go=$('commitIssue'),impact=$('impact');
 const reasons=model.reasons||{};
 const benefit={saldo:'Se devolverá al saldo del cliente el importe cobrado por este folio.',paquete:'Se restituirá un uso al paquete del cliente.',premium:'Se restituirá la consulta incluida en Premium.'}[j.billing];
 $('issueRef').textContent=(j.extra||'Semanas cotizadas')+' · Folio '+j.id.slice(0,8)+' · '+arrival(j);
 const group=(name,items)=>{
  const opt=make('optgroup');opt.label=name;
  for(const [code,title] of Object.entries(items))opt.append(new Option(title,code));
  select.append(opt);
 };
 select.replaceChildren(new Option('Selecciona el motivo',''));
 group('Mantener el folio abierto',{contact:'Requiere al titular',temporary:'Falla temporal del IMSS'});
 if(benefit)group('Cerrar y reembolsar',reasons);
 select.onchange=()=>{
  const code=select.value,final=Object.hasOwn(reasons,code);
  evidence.select(code);go.disabled=!code;go.className=final?'danger':'primary';
  go.textContent=final?'Confirmar error y reembolsar':code?'Guardar sin reembolso':'Confirmar';
  impact.className=final?'final':'';
  impact.textContent=final?'Se cerrará el folio '+j.id.slice(0,8)+' por «'+reasons[code]+'». '+benefit+' Confirma solo si el error es definitivo y no hay un PDF pendiente de entrega.':
    code==='contact'?'Quedará pendiente de la intervención del titular. No se devolverá el cargo.':
    code==='temporary'?'El folio pasará a revisión sin cerrar la solicitud ni devolver el cargo.':
    benefit?'Elige si el caso puede continuar o si se debe cerrar definitivamente.':'El cobro requiere revisión de administración. No se puede devolver desde aquí.';
 };
 select.onchange();
 go.onclick=()=>guard(async()=>{
  const code=select.value;
  if(!code||!modal.open)return;
  if(j.id!==current()?.id||current()?.claimed!==j.claimed){modal.close();throw Error('El folio cambió. Actualiza la bandeja.')}
  let proof={};if(code==='ERR_INCONSISTENCIAS'){try{proof={evidence:evidence.confirmed()}}catch(err){$('proofStatus').textContent=err.message;$('proofStatus').scrollIntoView({block:'center'});return}}
  go.disabled=true;modal.close();
  try{
   if(code==='contact'||code==='temporary'){
    await action(j.id,code);say('Folio pendiente. No se aplicó devolución.');return;
   }
   if(!benefit||!Object.hasOwn(reasons,code))throw Error('Motivo de cierre no permitido.');
   say('Confirmando la devolución. No repitas el envío.');
   const r=await rpc('/error',{id:j.id,claimed:j.claimed,code,confirm:true,...proof});
   if(!r.refunded)throw Error('Devolución sin confirmar. Actualiza la bandeja antes de continuar.');
   say('Folio '+j.id.slice(0,8)+' · '+(r.kind==='saldo'?'Saldo devuelto al cliente.':'Uso restituido al cliente.'));
  }catch(e){
   say('Reporte sin confirmar para el folio '+j.id.slice(0,8)+'. '+(e.name==='TimeoutError'||e.name==='TypeError'?'Actualiza la bandeja antes de continuar.':e.message),true);
  }
  await update();
  if(sameJob(j,current()))$('focus').scrollIntoView({block:'start'});
  else showNext();
 });
 modal.showModal();
}
$('abortIssue').onclick=()=>$('issue').close();
async function send(input,id,via){
 const j=current(),card=isCard(j),selected=Array.isArray(input)?input:[input];
 if(!id||j?.id!==id||via==='manual'&&manualClaim!==j.claimed)throw Error('El folio cambió. Revisa la solicitud y selecciona el PDF de nuevo.');
 if(!selected.length||selected.length>(card?2:1))throw Error(card?'Elige solo los dos PDF del mismo trámite.':'Selecciona un solo PDF.');
 const pair=card&&sameJob(partial,j)&&selected.length===1?[partial.file,...selected]:selected;
 if(pair.some(f=>!f.name.toLowerCase().endsWith('.pdf')||!f.size)||pair.reduce((n,f)=>n+f.size,0)>8388608)throw Error('Elige archivos PDF de hasta 8 MB en total.');
 let file=pair[0];
 if(card){
  file=new FormData();file.set('claimed',String(j.claimed));
  for(const f of pair)file.append('documento',f.type==='application/pdf'?f:f.slice(0,f.size,'application/pdf'),'documento.pdf');
 }else if(guide?.active())guide.close();
 say(card?'Verificando los documentos de la tarjeta NSS…':'Verificando la constancia. No repitas la carga.');
 try{
  const source=['carpeta','compartir'].includes(via)?via:'manual';
  const r=await rpc('/documento/'+encodeURIComponent(id)+'?via='+source,file);
  if(card&&pair.length===1&&['asignacion','tarjeta'].includes(r.missing)&&sameJob(j,current())){
   partial={id,assigned:j.assigned,claimed:j.claimed,extra:j.extra,file:pair[0],missing:r.missing};
   say('Falta '+missingLabel(r.missing)+'. Adjunta el otro PDF en esta misma ventana. El folio sigue en atención.');
   renderStation();guide?.sync();guide?.reveal();return;
  }
  if(!r.delivered)throw Error('No se confirmó la entrega. Revisa el estado del folio.');
  if(card){partial=null;guide?.close()}
  say(r.duplicate?'El archivo ya estaba entregado.':'PDF entregado en el folio '+id.slice(0,8)+'. '+({carpeta:'Carga automática desde la carpeta.',compartir:'Recibido desde Compartir.',manual:'Carga manual.'})[source]);
 }catch(e){
  if(card){partial=null;guide?.close()}
  say(e.name==='TimeoutError'||e.name==='TypeError'?'No se confirmó el resultado. Actualiza el folio antes de reintentar.':e.message,true);
 }
 await update();showNext();
}
function pick(j){
 if(!sameJob(j,current()))throw Error('La solicitud cambió. Revisa la bandeja.');
 manualId=j.id;manualClaim=j.claimed;
 $('manual').multiple=isCard(j);$('manual').click();
}
function cardInputs(j){
 const group=block('nssPair'),head=block('kicker'),grid=block('nssGrid');
 const waiting=partial?.missing;
 head.append(make('strong','Documentos obligatorios'),badge(waiting?'1 de 2':'0 de 2',waiting?'trabajando':'cola'));
 const instructions=waiting?'Falta '+missingLabel(waiting)+'. Mantén abierta esta ventana y agrega el otro PDF.':
  'Elige ambos PDF juntos o uno por uno, en cualquier orden. También puedes elegir un PDF que ya incluya las dos páginas.';
 group.append(head,make('p',instructions));
 for(const [kind,name] of [['asignacion','Hoja de asignación'],['tarjeta','Tarjeta NSS']]){
  const ok=waiting&&kind!==waiting;
  const b=button((ok?'✓ ':'+ ')+name,ok?'nssReady':'minor',()=>pick(j));
  b.disabled=!!ok;
  b.setAttribute('aria-label',(ok?'Recibida · ':'Adjuntar · ')+name);
  if(kind===(waiting||'asignacion'))b.dataset.guide='pdf';
  grid.append(b);
 }
 group.append(grid,make('small','Hasta 8 MB en total. Al coincidir ambos documentos, Novyra entregará un solo PDF al cliente.'));
 if(waiting)group.append(button('Quitar archivo y volver a elegir','link',()=>{partial=null;renderStation();guide?.sync();guide?.reveal()}));
 return group;
}
const masked=(s,n=4)=>s?String(s).slice(0,n)+'••••••••'+String(s).slice(-2):'Protegido';
async function takeNext(expected){
 // Re-read before claiming. Never release, close or refund a stale active folio.
 await update();
 if(!getToken()||!model||$('station').hidden)return;
 const active=processing(),first=pending()[0];
 if(active){
  if(current())$('focus').scrollIntoView({block:'start'});
  return say(active.state==='trabajando'?
   'El folio '+active.id.slice(0,8)+' sigue en atención. Entrega el PDF, confirma el error o pide revisión antes de avanzar.':
   'Novyra aún verifica el resultado del folio '+active.id.slice(0,8)+'. Espera la confirmación.',true);
 }
 if(model.ritmo?.daily?.[0]?.mode==='break')return say('Finaliza tu descanso para continuar.');
 if(!first)return say('No hay solicitudes nuevas en cola.');
 if(expected!==first.id)return say('Cambió la cola. Revisa el folio que aparece ahora y pulsa «Siguiente solicitud».');
 await action(first.id,'take');
 if(current()?.id===first.id&&!guide?.active())$('focus').scrollIntoView({block:'start'});
}
function nextJob(){
 const next=$('nextImss'),queue=pending(),j=queue[0],active=processing();
 next.replaceChildren();next.hidden=!!current()&&!j;if(next.hidden)return;
 const stop=model.ritmo?.daily?.[0]?.mode==='break';
 const verifying=active&&!current();
 const intro=block(),title=make('h2',stop?'Descanso en curso':verifying?'Verificando el folio '+active.id.slice(0,8):j?queue.length+' en cola':'Sin solicitudes en cola');
 intro.append(title);next.append(intro);
 if(j){
  intro.append(serviceLabel(j),make('small','Folio '+j.id.slice(0,8)+' · '+arrival(j)));
  if(!stop&&!verifying){
   const advance=button('Siguiente solicitud','primary',()=>takeNext(j.id));
   advance.dataset.guide='take';advance.dataset.state='cola';next.append(advance);
  }
 }
 if(verifying)intro.append(make('small','Espera la confirmación antes de continuar. La bandeja se actualiza sola.'));
 else if(!j)intro.append(make('small','La bandeja se actualiza automáticamente.'));
}
async function verifyReceipt(j){
 await update();
 const found=[...model.items,...(model.trials||[])].find(x=>x.id===j.id);
 if(found?.state==='listo')return say('Documento entregado correctamente en Novyra.');
 if(!sameJob(current(),j))return say('El folio cambió. Comprueba su estado en la bandeja.',true);
 if(watcher.connected()){
  say('Todavía no hay entrega confirmada. Revisando la carpeta vinculada…');
  setTimeout(async()=>{if(canScan()&&sameJob(current(),j))try{await watcher.tick();if(sameJob(current(),j)&&canScan())say('Aún sin entrega confirmada. Se revisan automáticamente los PDF nuevos.')}catch{say('Revisa la conexión de la carpeta.',true)}},160);
 }else say('Todavía no hay un PDF entregado. Adjunta el documento o compártelo desde Android.');
}
function renderStation(){
 $('name').textContent=model.people[0].name;folderUI();nextJob();
 const j=current(),panel=$('focus');panel.hidden=!j;panel.replaceChildren();
 if(!j)return;
 const row=block('actions'),steps=block('actions steps'),tools=block('actions');
 for(const [label,site,step] of [['Abrir paso 1','Llave MX','llave'],['Abrir paso 2','IMSS','imss']]){
  const open=make('button',label,'minor');
  open.type='button';open.title=site+' · Abre en otra pestaña';open.dataset.guide=step;
  open.onclick=e=>{
   const active=current();
   try{
    if(!getToken()||!sameJob(j,active)||control||!active.pasos?.[step])throw Error();
    const url=new URL(active.pasos[step]);
    if(url.protocol!=='https:'||url.port||url.username||url.password||!url.hostname.endsWith('.gob.mx'))throw Error();
    window.open(url.href,'_blank','noopener,noreferrer');
   }catch{
    e.preventDefault();say('Paso no disponible. Actualiza la bandeja y confirma que el folio siga en atención.',true);
   }
  };
  steps.append(open);
 }
 const copy=button('Copiar CURP','minor',async()=>{
  try{await navigator.clipboard.writeText(j.curp)}
  catch{throw Error('No se pudo copiar. Permite el acceso al portapapeles y vuelve a intentarlo.')}
  say('CURP copiada.');guide?.copied(j.id);
 });
 copy.dataset.guide='curp';
 row.append(make('code',masked(j.curp)),copy);
 if(j.nss)row.append(make('code',masked(j.nss,2)),button('Copiar NSS','minor',async()=>{await navigator.clipboard.writeText(j.nss);say('NSS copiado.')}));
 const title=make('h2');title.append(serviceLabel(j),make('small','En atención · Folio '+j.id.slice(0,8)));
 const times=block('folioTimes');
 times.append(make('span',arrival(j)));
 if(j.claimed)times.append(make('span','Tomada '+fmt(j.claimed)));
 const clock=make('span','Ahora '+clockMX.format(Date.now())+' CDMX');clock.id='clockMX';times.append(clock);
 if(j.etapaCap)title.append(make('small','Capacitación · Solicitud real'));
 const contact=block('protectedData');
 for(const field of ['Correo electrónico','Teléfono']){const unit=block();unit.append(make('small',field),make('strong','🔒 Protegido'));contact.append(unit)}
 const state=block('focusTop');state.append(make('span','Solicitud actual','tag'),make('span','Esperando documento','waitDoc'));
 const commands=block('commands');
 const guideAction=button('Gestionar trámite','primary',()=>{steps.scrollIntoView({block:'center',behavior:'smooth'});steps.firstElementChild?.focus({preventScroll:true})});
 commands.append(guideAction,button('Verificar recepción del PDF','verify',()=>verifyReceipt(j)),button('Reportar error','danger',()=>openIssue(j)));
 panel.append(state,title,times,row,contact,commands,steps,make('p','El paso 1 abre Llave MX y el paso 2 abre el portal del IMSS. Si se requiere verificar la identidad, debe hacerlo el titular. Nunca solicites contraseñas ni códigos. Si falta información, marca «Requiere al titular».'));
 if(isCard(j))panel.append(cardInputs(j));
 else{
  const attach=button('Adjuntar PDF','primary',()=>pick(j));attach.dataset.guide='pdf';tools.append(attach);
 }
 tools.append(
   button('Requiere al titular','minor',()=>action(j.id,'contact')),button('Pedir revisión','minor',()=>action(j.id,'review')),button('Devolver a mi cola','link',()=>action(j.id,'release')));
 panel.append(tools);
}
function attend(j){
 const b=button('Atender','minor',()=>action(j.id,'take'));
 b.dataset.guide='take';b.dataset.state=j.state;
 return b;
}
function proofLink(j,actions){
 if(control&&j.evidencia)actions.append(button('Ver evidencia','minor',()=>showProof(rpc,j)));
}
function renderTrials(){
 const box=$('trials'),jobs=model.trials||[];
 box.replaceChildren();box.hidden=!jobs.length;
 document.querySelector('#board .tag').textContent='OPERACIONES IMSS';
 document.querySelector('#rows').parentElement.querySelector('h2').textContent='Bandeja de solicitudes';
 if(!jobs.length)return;
 const pair=jobs.some(j=>j.parNss),second=jobs.some(j=>j.segundaRonda);
 const batch=jobs.filter(j=>pair?j.parNss:!!j.segundaRonda===second);
 const head=block('title'),n=batch.filter(j=>j.state==='listo').length,refunded=batch.filter(j=>j.state==='reembolsado').length;
 head.append(make('h2',pair?'Diafer · Tarjeta NSS':second?'Prueba de Diafer · Segunda ronda':'Prueba de Diafer · Solicitudes reales'),badge(pair?states[batch[0].state]||'Próxima del portal':n+' de '+batch.length+' entregadas',pair?batch[0].state:'listo'));
 if(refunded)head.append(badge(refunded+' con devolución','reembolsado'));
 box.append(head,make('p',pair?'Se requieren la tarjeta NSS y la hoja de asignación. Novyra las une en un solo PDF.':(second?'Dos tarjetas NSS y dos vigencias':'Una por servicio')+', fuera del piloto de Semanas. Solo podrás atenderlas cuando aparezca el folio.','muted'));
 const previous=pair?jobs.filter(j=>!j.parNss).sort((a,b)=>b.at-a.at):second?jobs.filter(j=>!j.segundaRonda):[];
 for(const j of [...batch,...previous]){
  if(j===previous[0])box.append(make('h3',pair?'Pruebas anteriores':'Primera ronda'));
  const row=block('row'),details=block(),actions=block('actions'),status=block();
  details.append(serviceLabel(j),make('small',j.id?'Folio '+j.id.slice(0,8):'Próxima del portal'));
  status.append(badge(j.id?states[j.state]:'Esperando solicitud',j.state));
  if(j.note)status.append(make('small',j.note));
  if(control&&j.id)actions.append(button('Copiar folio','link',async()=>{await navigator.clipboard.writeText(j.id);say('Folio copiado.')}));
  proofLink(j,actions);
  if(!control&&j.id&&['cola','contacto','revision'].includes(j.state)&&!current())actions.append(attend(j));
  row.append(details,make('span',j.at?arrival(j):'Sin asignar'),status,actions);box.append(row);
 }
}
async function transferToDiafer(jobs){
 const active=jobs.some(j=>j.state==='trabajando');
 const note=active?'Rodolfo ya tomó esta Vigencia. Al transferirla perderá el acceso al folio. ':'';
 const label=jobs.length===1?'la Vigencia '+jobs[0].id.slice(0,8):'las '+jobs.length+' Vigencias en cola de Rodolfo';
 if(!confirm(note+'¿Reasignar '+label+' a Diafer? Se conservarán los folios y los cargos originales.'))return;
 const id=jobs.map(({id,updated,state})=>({id,updated,state}));
 const r=await rpc('',{action:'transferVigencias',agent:'dos',id});
 await update();
 say(r.moved===1?'Vigencia reasignada a Diafer.':r.moved+' Vigencias reasignadas a Diafer.');
}
function renderRows(){
 const all=model.items,by=state=>all.filter(j=>j.state===state).length;
 $('metrics').replaceChildren();
 for(const [label,n] of [['Por atender',all.filter(j=>!done(j)).length],['Entregadas',by('listo')],['Falta el titular',by('contacto')],['En revisión',by('revision')]]){
  const caption=(model.trials?.length?'Bandeja · ':'')+label;
  const stat=block('white stat');stat.append(make('small',caption),make('b',String(n)));$('metrics').append(stat);
 }
 const filter=$('view').value,rows=all.filter(j=>filter==='all'||(filter==='open'?!done(j):j.state===filter));
 if(filter==='open'){
  const order=j=>j.state==='trabajando'?0:j.state==='cola'?(j.extra?1:2):3;
  rows.sort((a,b)=>order(a)-order(b)||received(a)-received(b));
 }
 const box=$('rows');box.replaceChildren();
 const queued=control?rows.filter(j=>j.pasarADiafer&&j.state==='cola').slice(0,25):[];
 if(queued.length>1){
  const batch=block('title');
  batch.append(make('strong','Vigencias de Rodolfo en cola'),button('Reasignar '+queued.length+' a Diafer','primary',()=>transferToDiafer(queued)));
  box.append(batch);
 }
 if(!rows.length)box.append(make('p',filter==='open'?'No hay solicitudes por atender.':'Sin solicitudes en esta vista.','empty'));
 for(const j of rows){
  const row=block('row'),details=block(),actions=block('actions'),state=block();
  details.append(serviceLabel(j),make('small','Folio '+j.id.slice(0,8)+' · '+arrival(j)));
  if(j.etapaCap)details.append(make('small','Capacitación · Solicitud real'));
  const person=model.people.find(p=>p.id===j.assigned);
  state.append(badge(states[j.state],j.state));if(j.note)state.append(make('small',j.note));
  const allowed=['cola','revision','contacto'].includes(j.state);
  if(control){
   proofLink(j,actions);
   const others=model.people.filter(p=>p.id!==j.assigned&&p.status==='activo'&&(['uno','dos'].includes(p.id)||p.registro));
   if(j.pasarADiafer)actions.append(button('Reasignar a Diafer','minor',()=>transferToDiafer([j])));
   actions.append(button('Copiar folio','link',async()=>{await navigator.clipboard.writeText(j.id);say('Folio completo copiado.')}));
   if(!j.extra&&(allowed||j.state==='trabajando'))for(const other of others)actions.append(button('Reasignar a '+other.name,'minor',()=>confirm('¿Transferir este folio a '+other.name+'?')&&admin('assign',other.id,j.id)));
  }else if(allowed&&!current()){
   if((model.prioridadUno?.activa||model.prioridadCuatro?.activa)&&!j.extra&&all.some(x=>x.extra&&x.state==='cola'))actions.append(make('small','Primero atiende NSS y vigencias.'));
   else actions.append(attend(j));
  }
  row.append(details,make('span',person.name),state,actions);box.append(row);
 }
}
$('activate').onclick=()=>{
 const on=$('invLabel').hidden;
 $('invLabel').hidden=$('againLabel').hidden=!on;
 $('inv').required=$('again').required=on;$('pass').autocomplete=on?'new-password':'current-password';
 $('passTitle').textContent=on?'Crea una contraseña de al menos 12 caracteres':'Contraseña';
 $('heading').textContent=on?'Activa tu acceso':'Inicia sesión';$('activate').textContent=on?'Ya tengo contraseña':'Primera vez · Activar mi acceso';$('enter').textContent=on?'Activar y entrar':'Entrar al centro';
};
$('signin').onsubmit=e=>{e.preventDefault();guard(async()=>{
 const activating=!$('invLabel').hidden,password=$('pass').value;
 if(activating&&password!==$('again').value)throw Error('Las contraseñas no coinciden.');
 const result=await rpc('/login',{user:$('who').value,password,invite:activating?$('inv').value.trim():''});
 sessionStorage.setItem(sessionKey,result.token);
 $('signin').reset();if(activating)$('activate').click();
 await update();
})};
$('exit').onclick=()=>guard(async()=>{try{await rpc('/logout',{})}finally{closeSession()}});
$('refresh').onclick=()=>guard(async()=>{await update();guide?.reveal()});
 $('export').onclick=()=>guard(async()=>{
  if(!control)return;
  await update();
  const lines=[['Folio','Trámite','Responsable actual','Estado','Entrada CDMX','Último cambio CDMX','Minutos a entrega','Requirió al titular','Tuvo revisión','Motivo o resultado']];
  for(const j of model.items)lines.push([j.id,serviceName(j),model.people.find(p=>p.id===j.assigned).name,states[j.state],fmt(j.at),fmt(j.updated),j.state==='listo'?Math.round((j.updated-j.at)/6000)/10:'',j.contact?'Sí':'No',j.review?'Sí':'No',j.note||'']);
  const text=lines.map(line=>line.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=make('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8'}));a.download='Novyra-piloto-IMSS.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
 });
$('back').hidden=!control;$('view').onchange=()=>{renderRows();guide?.sync()};
$('manual').onchange=()=>{const files=Array.from($('manual').files);$('manual').value='';if(files.length)guard(()=>send(files,manualId,'manual'))};
$('folder').onclick=()=>guard(()=>link?.toggle(folderName()));
$('done').onclick=()=>$('invitation').close();
$('invitation').onclose=()=>{$('code').value='';$('copied').textContent=''};
for(const [id,target] of [['copyUrl','url'],['copyCode','code']])$(id).onclick=async()=>{
 try{await navigator.clipboard.writeText($(target).value);$('copied').textContent='Copiado.'}catch{$(target).select();$('copied').textContent='Selecciona y copia el texto.'}
};
window.addEventListener('beforeinstallprompt',e=>{
 if(control)return;e.preventDefault();promptInstall=e;$('install').hidden=android&&!shareReady;
});
$('install').onclick=async()=>{await promptInstall?.prompt();$('install').hidden=true;promptInstall=null};
if(!control&&navigator.serviceWorker){
 navigator.serviceWorker.register('./recibir.js',{scope:'./',updateViaCache:'none'})
  .then(()=>navigator.serviceWorker.ready).then(reg=>{
   if(reg.scope!==new URL('./',location.href).href)return;
   shareReady=true;
   if(model)folderUI();
   if(promptInstall)$('install').hidden=false;
  }).catch(()=>{}); // Adjuntar PDF sigue disponible con el registro desactivado.
}
guard(async()=>{
 await shared?.receive();
 if(getToken())await update();
 else if(control)say('Abre esta sección desde el menú de administración con tu cuenta propietaria.',true);
 else $('login').hidden=false;
});
setInterval(()=>{
 const clock=$('clockMX');if(clock)clock.textContent='Ahora '+clockMX.format(Date.now())+' CDMX';
 if(!working&&!refreshing&&getToken()&&!$('proofDialog').open&&!$('invitation').open&&!$('issue').open&&!$('share').open)update().catch(()=>say('No se pudo actualizar la bandeja. Revisa la conexión.',true));
},15000);
if(link){
 const scan=async()=>{
  if(!model||!getToken()||working||refreshing||$('station').hidden)return;
  await link.check();
  if(canScan())await watcher.tick().catch(()=>{link.lost();say('Se perdió acceso a la carpeta. Vuelve a vincularla.',true)});
 };
 setInterval(scan,2400);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void scan()});
}
