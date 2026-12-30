const mx=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100);
const local=(t,opts)=>new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',...opts}).format(t);
const time=t=>t?local(t,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'Sin registro';
const day=s=>local(new Date(s+'T12:00:00Z'),{weekday:'short',day:'numeric',month:'short',year:'numeric'});
export function shiftView({$,control,make,block,badge,button,guard,rpc,update,say,fmt}){
 let data,history=false,previous=0;
 const form=$('schedule'),fields=form.elements,planner=$('planner');
 const clear=()=>{
  planner.close();form.reset();fields.agent.replaceChildren();$('shiftCards').replaceChildren();
  $('notifications').textContent='';$('shifts').hidden=true;history=false;data=null;
 };
 const submit=async(row,action)=>{
  const prompt=action==='exit'?'¿Registrar tu salida ahora?':action==='review'?'¿Pedir a administración que revise este corte?':'¿Confirmar el corte de '+day(row.date)+' por '+mx(row.amount)+'? Esta confirmación no acredita que hayas recibido el pago.';
  if(!confirm(prompt))return;
  await rpc('/turno',{date:row.date,version:row.version,action});
  await update();say(action==='exit'?'Salida registrada.':'El aviso quedó registrado en el panel de Diana.');
 };
 function card(row){
  const {plan,answer,closing,active,completed,amount}=row;
  const box=block('shiftBox'),head=block('title'),details=block('shiftGrid'),buttons=block('actions');
  const name=data.people.find(p=>p.id===row.agent)?.name;
  const title=control?name+' · '+day(row.date):closing?'Turno finalizado':day(row.date);
  const flag=answer?.action==='accept'?'Corte aceptado':answer?'Revisión solicitada':row.changed?'Hay cambios':!plan?'Solo medición':closing?active?'Por confirmar':'Sin actividad':'Programado';
  head.append(make('strong',title),badge(flag,answer?.action==='accept'?'listo':closing?'revision':''));
  box.append(head);
  if(plan)box.append(make('p',(!control&&closing?day(row.date)+' · ':'')+'Horario de '+time(plan.start)+' a '+time(plan.end)+' · '+(row.byExtra?'Base '+mx(plan.guarantee)+' por las primeras 50 entregas. Desde la 51, '+mx(plan.rate)+' por Semanas y '+mx(row.services?.nss.rate??500)+' por Vigencia o tarjeta NSS, en orden de entrega.':mx(plan.rate)+' por PDF · Mínimo '+mx(plan.guarantee)),'muted'));
  for(const [label,at] of [['Acceso al portal',row.firstLogin],['Primera atención',row.first],['Último PDF',row.last],['Salida registrada',row.exit]]){
   const cell=block('shiftCell');cell.append(make('small',label),make('strong',time(at)));details.append(cell);
  }
  box.append(details);
  const count=completed+' '+(completed===1?'folio':'folios')+(control||!closing?(completed===1?' entregado':' entregados'):'');
  const info=(!control&&closing?'Entregaste ':'')+count;
  box.append(make('strong',info+(amount!==null?' · '+(control?'Importe':closing?'Tu pago estimado':'Estimado')+' '+mx(amount):''),'amount'));
  if(row.services){
   const counts=block('shiftGrid');
   for(const [key,label] of [['weeks','Semanas'],['vigencia','Vigencias'],['nss','Tarjetas NSS']]){
    const part=row.services[key],cell=block('shiftCell');
    cell.append(make('small',label),make('strong',String(part.count)));
    if(row.byExtra&&part.extra)cell.append(make('small',part.extra+' × '+mx(part.rate)+' = '+mx(part.commission)));
    counts.append(cell);
   }
   if(row.byExtra){
    const cell=block('shiftCell');
    cell.append(make('small','Incluidas en la base'),make('strong',String(completed-row.extraCount)+' de 50'));
    counts.append(cell);
   }
   box.append(counts);
  }
  const other=[row.refunds+' con devolución'];
  if(row.other)other.unshift(row.other+' PDF de otros servicios');
  if(row.logout)other.push('Último cierre de sesión '+time(row.logout));
  box.append(make('small',other.join(' · ')));
  if(plan&&amount!==null){
   const detail=row.byExtra?'Base '+mx(plan.guarantee)+' + '+mx(row.commission)+' de comisión ('+row.extraCount+' adicionales)':'Producción '+mx(row.variable)+(amount>row.variable?' + complemento '+mx(amount-row.variable):'');
   box.append(make('p',detail+' · Pago previsto el '+day(row.payday)));
   if(row.lowVolume)box.append(make('p','Menos de 20 entregas · Revisión de actividad sin retener el pago de la jornada.','checkVolume'));
  }
  if(row.changed)box.append(make('p','Se actualizaron los resultados. El nuevo total sustituye al anterior para el mismo día.','warning'));
  if(answer)box.append(make('p',(answer.action==='accept'?'Confirmación':'Solicitud de revisión')+' recibida el '+fmt(answer.at)+'. No acredita pago.'));
  if(!control&&active){
   if(row.date===data.shifts.today&&!row.exit&&!row.busy)buttons.append(button('Registrar salida','minor',()=>submit(row,'exit')));
   if(closing&&row.busy)box.append(make('p','Termina o libera la solicitud activa para revisar el corte.'));
   if(closing&&!row.busy&&answer?.action!=='accept'){
    buttons.append(button('Aceptar corte','primary',()=>submit(row,'accept')));
    if(!answer)buttons.append(button('Pedir aclaración','minor',()=>submit(row,'review')));
    box.append(make('small','Confirmas el conteo. Tu derecho al pago se conserva si pides revisión.'));
   }
  }
  if(buttons.childElementCount)box.append(buttons);
  return box;
 }
 function render(model){
  if(!model?.shifts){clear();return}
  data=model;
  const {today,rows}=data.shifts;
  $('shifts').hidden=false;$('program').hidden=!control;
  $('shiftHeading').textContent=control?'Turnos y cortes':'Mi turno';
  $('history').textContent=history?'Volver a hoy':'Historial';
  const notify=$('notifications');
  const latest=rows.filter(s=>s.answer||s.changed).sort((a,b)=>(b.answer?.at||0)-(a.answer?.at||0));
  const newest=latest[0],alerts=latest.filter(s=>s.changed||s.answer?.action==='review').length;
  const low=rows.filter(s=>s.lowVolume);
  notify.hidden=!control||(!newest&&!low.length);
  if(!notify.hidden){
   notify.replaceChildren();
   if(newest){
    const name=data.people.find(p=>p.id===newest.agent).name;
    notify.textContent=name+' · '+(newest.changed?'Corte actualizado':newest.answer.action==='accept'?'Corte aceptado':'Revisión solicitada')+' · '+day(newest.date)+' · '+mx(newest.amount)+(alerts?' · '+alerts+' por revisar en el historial':'');
   }
   if(low.length){
    const item=low[0],name=data.people.find(p=>p.id===item.agent).name;
    notify.append(make('p',name+' · '+day(item.date)+' · '+item.completed+' entregas. Revisar actividad sin retener el pago.'+(low.length>1?' Hay '+low.length+' jornadas con menos de 20 entregas en el historial.':''),'checkVolume'));
   }
  }
  const visible=rows.filter(s=>history||s.date===today||(s.closing&&s.active&&s.answer?.action!=='accept')||s.date>today&&s.date===rows.filter(k=>k.agent===s.agent&&k.date>today).at(-1)?.date);
  visible.sort((x,y)=>Number(y.date===today)-Number(x.date===today));
  const cards=$('shiftCards');
  cards.replaceChildren(...visible.map(card));
  if(history){
   const payments=new Map();
   for(const s of rows.filter(s=>s.closing&&s.active)){
    const id=s.payday+s.agent;
    if(!payments.has(id))payments.set(id,{agent:s.agent,date:s.payday,sum:0,pending:0,accepted:0});
    const p=payments.get(id);p.sum+=s.amount;
    if(s.answer?.action==='accept')p.accepted+=s.amount;else p.pending++;
   }
   if(payments.size){
    const group=block('shiftBox');
    group.append(make('strong','Pagos previstos por fecha'),make('small','Los importes incluyen los cortes pendientes de confirmación. Verifica descansos y ajustes antes de pagar. No se realizan transferencias.'));
    for(const p of payments.values()){
     const label=control?data.people.find(person=>person.id===p.agent).name+' · ':'';
     group.append(make('p',label+day(p.date)+' · '+mx(p.sum)+' en total · '+mx(p.accepted)+' confirmado · '+p.pending+' por revisar'));
    }
    cards.prepend(group);
   }
  }
 }
 $('history').onclick=()=>{history=!history;render(data)};
 const preset=()=>{
  const plan=data.shifts.rows.find(s=>s.agent===fields.agent.value&&s.date===fields.date.value)?.plan;
  previous=plan?.setAt||0;
  fields.start.value=plan?time(plan.start):'';fields.end.value=plan?time(plan.end):'';
  fields.rate.value=plan?plan.rate/100:7;fields.guarantee.value=plan?plan.guarantee/100:350;
 };
 fields.agent.onchange=fields.date.onchange=preset;
 $('program').onclick=()=>{
  if(!control||!data)return;
  fields.agent.replaceChildren(...data.people.filter(p=>p.id!=='tres').map(p=>new Option(p.name,p.id)));
  fields.date.min=data.shifts.today;
  const d=new Date(data.shifts.today+'T12:00:00Z');
  fields.date.value=new Date(+d+86400000).toISOString().slice(0,10);
  fields.date.max=new Date(+d+31*86400000).toISOString().slice(0,10);
  preset();planner.showModal();
 };
 $('cancelShift').onclick=()=>planner.close();
 form.onsubmit=e=>{
  e.preventDefault();if(!control)return;
  guard(async()=>{
   const body=Object.fromEntries(new FormData(form));body.previous=previous;
   for(const k of ['rate','guarantee'])body[k]=Math.round(Number(body[k])*100);
   if(!confirm('¿Guardar el turno de '+fields.agent.selectedOptions[0].text+' del '+day(body.date)+' de '+body.start+' a '+body.end+' con base de '+mx(body.guarantee)+' por las primeras 50 entregas combinadas y, desde la 51, '+mx(body.rate)+' por Semanas y $5 por Vigencia o tarjeta NSS?'))return;
   planner.close();await rpc('/turno',body);await update();say('Turno programado. No se realizó ningún pago.');
  });
 };
 return {clear,render};
}
