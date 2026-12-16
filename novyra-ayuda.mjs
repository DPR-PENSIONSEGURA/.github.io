import {answer,completarAyuda} from './novyra-ayuda-local.mjs?v=20261215b';

function node(type, text, css) {
  const el=document.createElement(type);
  if(text) el.textContent=text;
  if(css) el.className=css;
  return el;
}
function button(text, action, css) {
  const el=node('button',text,css);
  el.type='button';
  el.addEventListener('click',action);
  return el;
}

function lectura(question) {
  const q=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(/@|\d{5}|https?:|[<>]|\b(?:clave|contrasena|nip|token|otra cuenta|otro cliente|cancelar|reintentar|reenvia|reembolsa|devuelve|aclaracion|ayuda humana|hablar con)\b/.test(q))return null;
  if(!/\b(?:mi|mis|me|hice|deposite|transferi|pague|revisa|consulta|consultar|ultima|ultimo|fallo|rechazaron|error|errores|incidencias|tramites recientes)\b/.test(q))return null;
  if(/\b(?:como (?:puedo )?(?:hago|hacer|agregar|recargar|pagar|descargar)|cuanto cuesta|precio|comision|requisitos)\b/.test(q))return null;
  if(/\b(?:recargas?|depositos?|transferencias?|deposite|transferi)\b/.test(q)){
    if(/telcel|movistar|bait|unefon|at&t|celular|telefon|tiempo aire/.test(q))return 'pagos';
    return /saldo|deposit|transfer|novyra/.test(q)?'recargas':'elegir';
  }
  if(/\b(?:pago de servicios?|pagos de servicios|recibo pagado|recibo de telmex)\b/.test(q))return 'pagos';
  if(/\b(?:error|errores|incidencias?|fallo|fallaron|rechazaron|reembolso|devolvieron|rechazad[ao]s?)\b/.test(q))return 'errores';
  if(/\b(?:tramites?|solicitudes?|solicitud|pedidos?|en proceso)\b/.test(q)&&!/descarg|requisito|solicitar/.test(q))return 'tramites';
  return null;
}
function mostrarMovimientos(reply,items,tipo,mostrarEquipo,scroll,question) {
  const pesos=new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'});
  const fecha=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
  const category={recargas:'Recargas de saldo',pagos:'Recargas de celular y pagos',tramites:'Mis trámites',errores:'Trámites con incidencia'}[tipo];
  const terms=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const words=terms(question).match(/\b(?:afore|infonavit|acta|matrimonio|nacimiento|defuncion|rfc|semanas|vigencia|nss|curp|cfe|telcel|telmex|bait|movistar|unefon)\b/g)||[];
  const list=items.filter(i=>(tipo!=='errores'||i.issue)&&(tipo==='recargas'||words.every(word=>terms(i.title).includes(word))));
  let page=0;
  function show(){
    const start=page*4;
    reply.replaceChildren(node('strong',category));
    if(!list.length)reply.append(node('p','No encontré coincidencias en tus registros recientes.'));
    for(const x of list.slice(start,start+4)){
      const item=node('details',null,'ay-item');
      const when=x.date?new Date(x.date):null;
      const summary=node('summary');
      const label=x.title+(x.end?' · ••••'+x.end:'');
      const amount=Number.isFinite(x.amount)?pesos.format(x.amount):'';
      summary.append(node('strong',label),node('small',[
        when&&Number.isFinite(when.getTime())?fecha.format(when):'Sin fecha',
        x.refunded?'':amount
      ].filter(Boolean).join(' · ')));
      item.append(summary,node('p',x.status));
      if(x.refunded)item.append(node('p',amount?'Reembolso registrado de '+amount:'Devolución registrada','ay-refund'));
      reply.append(item);
    }
    const first=reply.querySelector('details');
    if(first)first.open=true;
    if(page)reply.append(button('Anteriores',()=>{page--;show()},'ay-chip'));
    if(start+4<list.length)reply.append(button('Ver más',()=>{page++;show()},'ay-chip'));
    reply.append(node('small','Hasta 100 registros recientes · Hora de Ciudad de México'),button('Abrir aclaraciones',mostrarEquipo,'ay-link'));
    scroll.scrollTop+=reply.getBoundingClientRect().top-scroll.getBoundingClientRect().top-8;
  }
  show();
}
export function montarAyuda({catalogo, navegacion,nova,cuenta,alCambiarSesion}) {
  const root=document.getElementById('chat-window');
  if(!root || root.classList.contains('nv-ayuda'))return;
  const header=root.querySelector('.chat-header');
  const messages=root.querySelector('#chat-messages');
  const form=root.querySelector('form');
  if(!header || !messages || !form)return;
  const nav=node('div',null,'ay-tabs');
  const assist=button('Asistente',()=>switchMode(false),'ay-tab');
  const human=button('Aclaraciones',()=>switchMode(true),'ay-tab');
  nav.append(assist,human);
  const pane=node('section',null,'ay-panel');
  const scroll=node('div',null,'ay-scroll');
  const intro=node('div',null,'ay-intro');
  intro.append(node('strong','¿En qué te ayudo?'),node('p',cuenta?'Revisa tus movimientos y el motivo de un error. Elige un registro para ver el detalle.':'Respuestas automáticas sobre el portal. Si necesitas revisar tu caso, puedes escribirle al equipo.'));
  const quick=node('div',null,'ay-quick');
  if(cuenta)for(const label of ['Mis recargas','Mis trámites','Mis errores'])quick.append(button(label,()=>ask(label),'ay-chip'));
  for(const [label,q] of [
    ['Precio de semanas','¿Cuánto cuestan las semanas cotizadas?'],
    ['Agregar saldo','¿Cómo agrego saldo?'],
    ['Descargar un PDF','¿Cómo descargo mi documento?'],
    ['Ver comprobante','¿Dónde veo mi comprobante?']
  ])quick.append(button(label,()=>ask(q),'ay-chip'));
  const log=node('div',null,'ay-log');
  log.setAttribute('role','log');
  log.setAttribute('aria-label','Preguntas al asistente');
  scroll.append(intro,quick,log);
  const compose=node('form',null,'ay-compose');
  const field=node('input');
  field.type='text'; field.maxLength=320; field.autocomplete='off';
  field.placeholder='Escribe tu pregunta…';
  field.setAttribute('aria-label','Pregunta al asistente');
  const send=node('button','Enviar');
  send.type='submit'; send.disabled=true;
  field.oninput=()=>{send.disabled=!field.value.trim()};
  compose.addEventListener('submit',ev=>{
    ev.preventDefault();
    if(!field.value.trim())return;
    ask(field.value.trim());
    field.value='';send.disabled=true;field.focus();
  });
  const bottom=node('div',null,'ay-bottom');
  bottom.append(node('p',nova?'Solo las dudas generales pueden usar Google Gemini. Evita datos personales o claves.':'Evita escribir datos personales, contraseñas o códigos.'),compose,
    button('Hablar con el equipo',()=>switchMode(true),'ay-staff'));
  compose.append(field,send);
  pane.append(scroll,bottom);
  const cases=node('div',null,'ay-cases');
  function switchMode(team) {
    assist.setAttribute('aria-pressed',String(!team));
    human.setAttribute('aria-pressed',String(team));
    pane.hidden=team; cases.hidden=!team;
    if(team)messages.scrollTop=messages.scrollHeight;
    else scroll.scrollTop=scroll.scrollHeight;
  }
  async function ask(question) {
    let result;
    try {result=answer(question,catalogo())}
    catch {result=answer(question)}
    const turn=node('div',null,'ay-turn');
    const tipo=cuenta&&lectura(question);
    turn.append(node('p',result.private?'Consulta privada':question,'ay-mine'));
    const reply=node('div',null,'ay-reply');
    turn.append(reply); log.append(turn);
    while(log.children.length>10)log.firstChild.remove();
    if(tipo){
      async function buscar(kind){
        reply.textContent='Revisando tu cuenta…';
        scroll.scrollTop=scroll.scrollHeight;
        try{
          const items=await cuenta(kind==='errores'?'tramites':kind);
          if(turn.isConnected)mostrarMovimientos(reply,items,kind,()=>switchMode(true),scroll,question);
        }catch{
          reply.replaceChildren(node('p','No pude consultar tu historial. Puedes volver a revisarlo o abrir una aclaración.'),button('Abrir aclaraciones',()=>switchMode(true),'ay-link'));
        }
      }
      if(tipo==='elegir'){
        reply.append(node('p','¿Qué tipo de movimiento quieres revisar?'),
          button('Saldo Novyra',()=>buscar('recargas'),'ay-chip'),
          button('Celular y servicios',()=>buscar('pagos'),'ay-chip'));
        scroll.scrollTop=scroll.scrollHeight;
      }else await buscar(tipo);
      return;
    }
    if(nova && result.ambiguous){
      reply.textContent='Consultando la ayuda de Novyra…';
      scroll.scrollTop=scroll.scrollHeight;
      result=await completarAyuda(question,result,nova);
    }
    reply.replaceChildren(node('p',result.text));
    if(result.action==='equipo'){
      reply.append(button('Abrir aclaraciones',()=>switchMode(true),'ay-link'));
    }else if(Object.hasOwn(navegacion,result.action)){
      const [label,go]=navegacion[result.action];
      reply.append(button(label,()=>{window.toggleChat();go()},'ay-link'));
    }
    scroll.scrollTop=scroll.scrollHeight;
  }
  // El teclado móvil cambia el alto disponible justo después de enviar.
  let observer;
  if(typeof ResizeObserver !== 'undefined'){
    observer=new ResizeObserver(()=>{if(log.childElementCount)scroll.scrollTop=scroll.scrollHeight});
    observer.observe(scroll);
  }
  // Se conservan los nodos originales y su envío manual. El refresco de
  // aclaraciones puede pintar #chat-messages sin borrar la conversación local.
  const originalTitle=header.querySelector('span').textContent;
  header.querySelector('span').textContent=nova||cuenta?'Nova · Ayuda Novyra':'Ayuda Novyra';
  const close=header.querySelector('button');
  close.textContent='×';close.setAttribute('aria-label','Cerrar ayuda');
  cases.append(messages,form);
  root.append(nav,pane,cases);
  root.classList.add('nv-ayuda');
  switchMode(false);
  function cerrar(e){if(e.key==='Escape'&&root.style.display==='flex')window.toggleChat()}
  root.addEventListener('keydown',cerrar);
  function clear(){log.replaceChildren();field.value='';send.disabled=true}
  window.addEventListener('pagehide',clear);
  let unsubscribe;
  if(cuenta)unsubscribe=alCambiarSesion?.(()=>{
    clear();
    observer?.disconnect();
    unsubscribe?.();
    window.removeEventListener('pagehide',clear);
    root.removeEventListener('keydown',cerrar);
    root.classList.remove('nv-ayuda');
    header.querySelector('span').textContent=originalTitle;
    messages.replaceChildren();
    form.reset();
    root.replaceChildren(header,messages,form);
    root.style.display='none';
  });
}
