const mx=c=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(c/100);
const clock=t=>t?new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(t):'—';
const span=t=>Math.floor(t/3600000)+' h '+String(Math.floor(t/60000)%60).padStart(2,'0')+' min';
const modes={off:'Fuera de turno',work:'En turno',wait:'En espera',break:'En descanso'};
const warn=s=>s.type==='patron'?s.count+' de los últimos '+s.of+' cierres por inconsistencias. Revisa los motivos.':s.type==='folio'?'El folio lleva '+s.minutes+' min en atención. Verifica si necesita ayuda.':'Hay '+s.count+' en cola. Han pasado '+s.minutes+' min sin tomar una solicitud.';
// La asistencia y el permiso para recibir nuevos folios son estados distintos.
export function estadoReparto(data){
 if(data.me!=='uno'||!data.prioridadUno)return null;
 const {activa}=data.prioridadUno;
 if(activa===false)return ['Reparto pausado','No recibirás solicitudes nuevas. Un aviso anterior de WhatsApp no cambia este estado.'];
 if(activa===true)return ['Reparto habilitado','Consulta «Por atender» para ver tus folios. Un aviso de WhatsApp no asigna folios.'];
 return ['Reparto sin confirmar','Actualiza la bandeja para comprobar el estado.'];
}
export function panel({$,control,make,block,button,rpc,update,say}){
 const root=$('rhythm');let previous=null,success=null;
 let expiry,notice;
 const forget=()=>{clearTimeout(expiry);notice=null};
 function stale(){
  if(!notice)return;
  notice.className='attn';
  notice.replaceChildren(make('strong','Reparto sin confirmar. '),make('span','Actualiza la bandeja antes de atender.'));
 }
 const value=(name,v,cls='')=>{const p=block('statLive '+cls);p.append(make('small',name),make('strong',String(v)));return p};
 const clear=()=>{forget();root.replaceChildren();root.hidden=true;previous=success=null};
 const info=(x)=>[x.entry?'Entrada '+clock(x.entry):'Sin entrada registrada',x.exit?'Salida '+clock(x.exit):'', 'En turno '+span(x.work+x.wait),'Descanso '+span(x.rest),'Espera '+span(x.wait)].filter(Boolean).join('   ·   ');
 function render(data){
  forget();
  if(!data.ritmo)return clear();
  const r=data.ritmo;root.hidden=false;
  const expanded=new Set([...root.querySelectorAll('details[open]')].map(k=>k.id));root.replaceChildren();
  const details=x=>{
   const d=make('details');d.id='detalle-'+x.agent;d.open=expanded.has(d.id);
   const rate=x.folioTime?(x.docs*3600000/x.folioTime).toFixed(2):'—';
   d.append(make('summary','Ver actividad por hora'),make('p','Acceso '+clock(x.login)+' · Primer folio '+clock(x.first)+' · Último PDF '+clock(x.last)+' · '+span(x.folioTime)+' en folios cerrados · '+rate+' PDF/h en folios','histText'));
   if(x.breaks.length)d.append(make('p','Descansos · '+x.breaks.map(k=>clock(k.at)+' – '+clock(k.to)).join(' / '),'histText'));
   const t=make('table'),line=(cells,head)=>{const tr=make('tr');for(const v of cells)tr.append(make(head?'th':'td',String(v)));t.append(tr)};
   line(['Hora','PDF','Errores','Total'],true);for(const h of x.byHour)line([h.h+':00',h.pdf,h.errors,h.pdf+h.errors]);
   if(x.byHour.length)d.append(t);return d;
  };
  if(control){
   root.append(make('h2','Rendimiento de hoy'),make('p','Ciudad de México · IVY avisa en Equipo DPR si hay demoras o errores repetidos.','muted'));
   const grid=block('agentGrid');
   for(const x of r.daily){
    const box=block('agentLive'),line=block('liveHead');
    line.append(make('strong',data.people.find(p=>p.id===x.agent)?.name),make('span',modes[x.mode],'light '+x.mode));
    const counts=block('summaryLive');
    const payment=x.amount==null?'Medición':mx(x.amount);
    counts.append(value('Cierres',x.closed),value('PDF',x.docs),value('Errores',x.errors),value('Pago',payment));
    box.append(line,counts,make('p',info(x),'histText'),make('p',x.queued+' en cola · '+(x.busy?'Folio abierto '+span(x.openMs):'Sin folio activo')+' · '+(x.closed?Math.round(x.docs*100/x.closed)+'% entregado':'Sin cierres'),'histText'));
    for(const sig of x.signals)box.append(make('p',warn(sig),'attn '+sig.type));
    box.append(details(x));grid.append(box);
   }
   root.append(grid);return;
  }
  const x=r.daily[0];
  const latest=x.lastDoc;
  if(previous&&latest&&previous.agent===x.agent&&previous.lastDoc?.id!==latest.id&&latest.at>=previous.seen-1500){
    success={...latest,until:Date.now()+90000};
  }
  previous={agent:x.agent,lastDoc:latest,seen:r.at};
  const status=block('headLive'),title=block('liveHead'),cmd=block('actions');
  title.append(make('span',modes[x.mode],'light '+x.mode),make('span','Hoy · '+clock(r.at),'histText'));
  const act=(action,label,kind='minor')=>button(label,kind,async()=>{
   if(action==='end'&&!confirm('¿Registrar tu salida de Operaciones IMSS?'))return;
   await rpc('/asistencia',{action,version:x.version});await update();say(({enter:'Entrada registrada.',pause:'Descanso iniciado.',resume:'De vuelta en turno.',wait:'Espera registrada.',end:'Salida registrada.'})[action]);
  });
  if(x.mode==='off')cmd.append(act('enter',x.exit?'Volver al turno':'Registrar entrada','primary'));
  else{
   if(x.mode==='work')cmd.append(act('pause','Descanso'));
   if(x.mode==='work'&&x.busy)cmd.append(act('wait','En espera del IMSS'));
   if(x.mode!=='work')cmd.append(act('resume',x.mode==='break'?'Terminar descanso':'Terminar espera','primary'));
   if(!x.busy)cmd.append(act('end','Registrar salida'));
  }
  status.append(title,cmd);
  const tiles=block('summaryLive');
  tiles.append(value('Solicitudes atendidas',x.closed),value('Documentos entregados',x.docs,'paid'),value('Errores registrados',x.errors,'err'),value('Pago acumulado',x.amount==null?'Solo medición':mx(x.amount),'money'));
  const current=estadoReparto(data);
  if(current){
   notice=block(data.prioridadUno.activa===true?'doneLive':'attn');
   notice.dataset.reparto='actual';
   notice.append(make('strong',current[0]+'. '),make('span',current[1]));
   root.append(notice);
   expiry=setTimeout(stale,45000);
  }
  root.append(status,tiles,make('p',info(x),'histText'));
  if(x.mode==='break')root.append(make('p','Descanso en curso. Termínalo para retomar la atención.','attn'));
  for(const sig of x.signals)root.append(make('p',warn(sig),'attn '+sig.type));
  if(success&&success.until>Date.now()){
   const box=block('doneLive');box.setAttribute('role','status');
   const note=success.bonus===null?'Solo medición':success.bonus?'Comisión registrada · '+mx(success.bonus):'Entrega incluida en tu base';
   box.append(make('strong','✓ Documento entregado correctamente'),make('p','Folio '+success.id.slice(0,8)+' · '+note),make('p',x.busy?'Ya tienes otra solicitud en atención.':x.queued?'La siguiente solicitud está lista para atender.':'Esperando la siguiente solicitud.'));
   root.append(box);
  }
  root.append(details(x));
 }
 return {render,clear,stale};
}
