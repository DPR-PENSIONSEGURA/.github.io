const URL_NOVA='https://novyra-nova-memoria.consultoriadpr.workers.dev/v1/estado';
const temas={precio:'Precios y tiempos de entrega',factubot:'FactuBot',papeleria:'Papelería digital',catalogo:'Catálogo general',demora:'Seguimiento de trámite',recarga:'Saldo y recargas'};
const n=v=>Number(v||0).toLocaleString('es-MX');
const cantidad=(v,uno,varios)=>n(v)+' '+(v===1?uno:varios);
const formato=(v,c='USD')=>v===0?'$0.00 '+c:'$'+(v/1e9).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:9})+' '+c;
const fecha=(ms,hh=false)=>new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',...(hh?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{day:'numeric',month:'short',year:'numeric'})}).format(ms);
const $=id=>document.getElementById(id);
const poner=(id,txt)=>{$(id).textContent=txt};
const elemento=(tag,txt)=>{const el=document.createElement(tag);el.textContent=txt;return el};
let data=null,dias=7,ocupado=false,autorizado=false;
function estado(m,clase=''){poner('state',m);$('state').className=clase}
function presentar(){
 if(!data)return;
 const periodo=data.periodos.find(p=>p.dias===dias);
 const ensayo=periodo.datos.find(x=>x.tema==='ensayo');
 const precios=periodo.datos.find(x=>x.tema==='precio');
 const suma=k=>periodo.datos.reduce((v,x)=>v+(x.tema==='ensayo'?0:x[k]),0);
 const activas=data.activas.length,evitadas=suma('evitadas'),sinMuestra=suma('sinMuestra'),costo=suma('costo'),ahorro=suma('ahorro');
 const gastoConocido=!suma('sinUso')||suma('llamadas')>suma('sinUso');
 const ahorroConocido=!sinMuestra||evitadas>sinMuestra;
 const ratio=costo+ahorro>0&&!sinMuestra&&!suma('sinUso')?ahorro*100/(ahorro+costo):null;
 const cambios=a=>periodo.cambios.find(x=>x.accion===a)?.n||0;
 poner('since','Medición desde el '+fecha(data.desde)+' · Hora de Ciudad de México');
 poner('save',ahorroConocido?formato(ahorro):'Sin referencia');
 poner('saveNote',cantidad(evitadas,'llamada evitada','llamadas evitadas')+' · '+n(suma('tokensAhorrados'))+' tokens estimados');
 poner('ratio',ratio===null?'Porcentaje pendiente de datos':ratio.toLocaleString('es-MX',{maximumFractionDigits:1})+' % menos de gasto estimado en atención');
 $('bar').style.width=(ratio||0)+'%';
 poner('active',n(activas));
 poner('changes',cantidad(cambios('APRENDER'),'guardada','guardadas')+' · '+cantidad(cambios('OLVIDAR'),'retirada','retiradas')+' en el periodo');
 poner('reuse',cantidad(suma('memoria'),'reutilización','reutilizaciones')+' en el periodo');
 poner('cost',gastoConocido?formato(costo):'Sin lectura');
 poner('calls',cantidad(suma('llamadas'),'llamada','llamadas')+' de atención a OpenAI');
 poner('tokens',n(suma('tokens'))+' tokens reportados');
 poner('learned',activas+' de '+Object.keys(temas).length+' temas activos');
 const notas=[];
 if(sinMuestra)notas.push(cantidad(sinMuestra,'reutilización','reutilizaciones')+' aún sin costo de referencia.');
 if(suma('sinUso'))notas.push(cantidad(suma('sinUso'),'llamada','llamadas')+' sin consumo confirmado.');
 if(notas.length)notas.push('Los importes incluyen solo las muestras disponibles.');
 poner('gap',notas.join(' '));$('gap').hidden=!notas.length;
 $('topics').replaceChildren();
 for(const [tema,label] of Object.entries(temas)){
   const x=periodo.datos.find(d=>d.tema===tema);
   const a=data.activas.find(d=>d.tema===tema);
   const fila=elemento('div','');fila.className='row';fila.setAttribute('role','row');
   const importe=x?.sinMuestra&&x.sinMuestra===x.evitadas?'Sin muestra':formato(x?.ahorro||0).replace(' USD','');
   const dinamica=tema==='precio';
   for(const [i,valor] of [label,a?(dinamica?'Automática':'Aprendida'):'Sin guardar',dinamica?'—':n(x?.memoria),dinamica?'—':n(x?.evitadas),dinamica?'—':importe].entries()){
     const celda=elemento('span',valor);celda.setAttribute('role','cell');
     if(i===1){celda.className='badge'+(a?' on':'');if(a)celda.title='Desde el '+fecha(a.fecha)}
     if(i>=2)celda.dataset.label=['Reutilizaciones','Llamadas evitadas','Ahorro en USD'][i-2];
     fila.append(celda);
   }
   $('topics').append(fila);
 }
 $('empty').hidden=activas>0;
 $('activity').replaceChildren();
 for(const [nombre,v] of [
  ['Borradores publicados',suma('propuestas')],['Respuestas enviadas',suma('envios')],
  ['Cotizaciones automáticas enviadas',precios?.automaticas||0],
  ['Cotizaciones enviadas con aprobación',(precios?.envios||0)-(precios?.automaticas||0)],
  ['Versiones corregidas',cambios('CORREGIR')],['Pruebas internas',ensayo?.propuestas||0]
 ])$('activity').append(elemento('dt',nombre),elemento('dd',n(v)));
 poner('testcost','Los ensayos se muestran por separado. En este periodo registraron '+cantidad(ensayo?.llamadas,'llamada','llamadas')+' y '+formato(ensayo?.costo||0)+' de consumo estimado.'+(ensayo?.sinUso?' Hay llamadas sin consumo confirmado.':''));
 const rate=$('rate').valueAsNumber;
 poner('pesos',rate>0&&rate<=999?'Ahorro estimado '+(ahorroConocido?formato(ahorro*rate,'MXN'):'sin referencia')+' · Consumo de atención '+(gastoConocido?formato(costo*rate,'MXN'):'sin lectura'):'');
 $('app').hidden=false;
}
async function cargar(){
 if(ocupado||!autorizado)return;
 ocupado=true;$('refresh').disabled=true;
 try{
   const token=sessionStorage.getItem('dpr_staff_token');
   if(!token)throw Error('sesion');
   const r=await fetch(URL_NOVA,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(16000),cache:'no-store',redirect:'error'});
   if([401,403].includes(r.status))throw Error('sesion');
   if(r.status===204){estado('En espera de la primera sincronización con NOVA.');return}
   if(!r.ok)throw Error();
   const x=await r.json();if(x.v!==1)throw Error();
   data=x;presentar();
   const reciente=Date.now()-x.fecha<185000;
   estado((reciente?'Actualizado a las ':'Sincronización demorada · Última lectura a las ')+fecha(x.fecha,true)+' h · '+fecha(x.fecha),reciente?'ok':'warning');
 }catch(e){
   $('app').hidden=true;data=null;
   if(e.message==='sesion'){autorizado=false;estado('Inicia sesión con la cuenta propietaria para ver las métricas.','warning')}
   else estado('No se pudo consultar NOVA. Presiona Actualizar para intentarlo de nuevo.','warning');
 }finally{ocupado=false;$('refresh').disabled=!autorizado}
}
async function iniciar(){
 const s=await window.nvPanelReady;
 if(!s?.is_owner||s.role!=='admin'||s.service||s.must_change_password){estado('Este apartado está reservado para la cuenta propietaria.','warning');return}
 autorizado=true;
 for(const el of document.querySelectorAll('[data-days]'))el.onclick=()=>{
   dias=Number(el.dataset.days);
   for(const b of document.querySelectorAll('[data-days]'))b.setAttribute('aria-pressed',String(b===el));
   presentar();
 };
 $('refresh').onclick=cargar;$('rate').oninput=presentar;
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)cargar()});
 window.addEventListener('pageshow',e=>{if(e.persisted)cargar()});
 setInterval(()=>{if(!document.hidden)cargar()},60000);
 await cargar();
}
iniciar().catch(()=>estado('No se pudo verificar la sesión. Vuelve al panel para entrar de nuevo.','warning'));
