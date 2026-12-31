// Guía local, sin persistir la identidad ni invocar al servidor. Solo señala controles.
export function orientacion({$,current,folder,android,canShare,missing=()=>null}){
 const start=$('guideStart'),panel=$('guidePanel'),back=$('guidePrev'),next=$('guideNext');
 let step=0,folio=null,target=null,frame=0,waiting=false,revealNext=false;
 const active=()=>step!==0;
 function detach(){
  target?.classList.remove('guideTarget');
  target?.removeAttribute('aria-describedby');
  target=null;
 }
 function close(){
  cancelAnimationFrame(frame);detach();
  step=0;folio=null;panel.hidden=true;waiting=false;revealNext=false;
  start.setAttribute('aria-expanded','false');
 }
 function clear(){close();start.hidden=true}
 function dismiss(){
  const old=target;close();
  if(old?.isConnected)old.focus({preventScroll:true});
 }
 // Anclar a la página permite desplazarse libremente sin cubrir otros controles.
 function place(reveal){
  if(!target?.isConnected||panel.hidden)return;
  const rect=target.getBoundingClientRect(),mid=rect.left+rect.width/2;
  const width=panel.offsetWidth,height=panel.offsetHeight;
  const left=Math.max(10,Math.min(mid-width/2,document.documentElement.clientWidth-width-10));
  const anchor=rect.top+scrollY;
  // Mantén visibles la identificación al copiarla y los pasos de los portales.
  const above=anchor>=height+30&&(step===5||(step===1&&innerWidth>740&&rect.left>=innerWidth/2));
  const top=above?anchor-height-18:anchor+rect.height+18;
  panel.classList.toggle('guideAbove',above);
  panel.style.left=Math.round(left)+'px';panel.style.top=Math.round(top)+'px';
  panel.style.setProperty('--tip',Math.round(Math.max(22,Math.min(width-22,mid-left)))+'px');
  if(reveal){
   const low=Math.min(anchor,top),high=Math.max(anchor+rect.height,top+height);
   const gap=Math.max(8,(innerHeight-high+low)/2);
   const y=high-low>innerHeight-16&&above?anchor+rect.height-innerHeight+10:low-gap;
   window.scrollTo({top:Math.max(0,y),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   target.focus({preventScroll:true});
  }
 }
 function position(reveal=false){
  revealNext||=reveal;
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(()=>{place(revealNext);revealNext=false});
 }
 function info(j){
  if(waiting)return ['Espera un folio disponible','Cuando llegue un folio, te señalaré «Siguiente solicitud». También puedes pulsar «Actualizar».'];
  if(step===1)return ['Asígnate una solicitud','Pulsa «Siguiente solicitud» para tomar el folio que aparece arriba o «Atender» en la bandeja. La guía te llevará a los datos del trámite.'];
  if(step===2)return ['Copia la CURP','Pulsa «Copiar CURP» para llevarla al portal.'+(j.nss?' Usa «Copiar NSS» si el IMSS lo solicita.':''),'Ya la copié'];
  if(step===3)return ['Abre Llave MX','Pulsa «Abrir paso 1» si el titular necesita crear su cuenta. Pídele que verifique su identidad personalmente. No le pidas contraseñas ni códigos.','Ya tiene cuenta'];
  if(j.extra==='Tarjeta NSS'){
   if(step===4)return ['Descarga los dos documentos','Pulsa «Abrir paso 2». Con el titular, obtén la hoja de asignación y la tarjeta NSS del mismo trámite. Conserva los PDF originales.','Ya tengo ambos'];
   if(missing())return ['Falta '+(missing()==='tarjeta'?'la tarjeta NSS':'la hoja de asignación'),'Agrega el otro PDF en esta ventana. Novyra verificará ambos y los unirá. Comprueba que el folio diga «Entregada».'];
   const source=folder()?'Guarda los dos PDF nuevos en la carpeta vinculada o adjúntalos aquí.':
    android&&canShare()?'Comparte juntos los dos PDF con Novyra IMSS o adjúntalos aquí.':'Elige los PDF juntos o por separado en esta ventana.';
   return ['Adjunta ambos documentos',source+' Novyra unirá la hoja de asignación y la tarjeta NSS. Si ya están juntas, elige ese PDF. Verifica «Entregada».'];
  }
  if(step===4)return ['Abre el portal del IMSS','Pulsa «Abrir paso 2». Con el titular, solicita '+(j.extra?'la constancia de Vigencia de Derechos':'el reporte de Semanas cotizadas')+' y descarga el PDF. Vuelve a Novyra para adjuntarlo.','Ya tengo el PDF'];
  const via=folder()?'Guarda el PDF nuevo en tu carpeta vinculada. Si ya estaba ahí, usa «Adjuntar PDF».':
   android&&canShare()?'Elige «Adjuntar PDF» o comparte el archivo con Novyra IMSS y confirma el folio.':
   'Pulsa «Adjuntar PDF» y selecciona el original en Descargas.';
  return ['Entrega el documento',via+' Comprueba que el folio diga «Entregada».'];
 }
 function show(n,reveal=true){
  const j=current();
  if(!active()||n<1||n>5||(n>1&&(!j||j.id!==folio)))return;
  const name=['','take','curp','llave','imss','pdf'][n];
  const first=document.querySelector('[data-guide="take"][data-state="cola"]');
  const el=(n===1&&first)||document.querySelector('[data-guide="'+name+'"]');
  if(!el&&n!==1){close();return}
  const pending=!el;
  reveal=reveal||pending!==waiting;
  detach();target=el||$('refresh');step=n;waiting=pending;
  const [title,copy,skip]=info(j);
  $('guideCount').textContent='Paso '+step+' de 5';
  $('guideTitle').textContent=title;$('guideText').textContent=copy;
  Array.from($('guideTrack').children).forEach((dot,i)=>dot.classList.toggle('on',i<step));
  back.hidden=step<3;next.hidden=!skip;next.textContent=skip||'';
  panel.hidden=false;start.setAttribute('aria-expanded','true');
  target.classList.add('guideTarget');
  target.setAttribute('aria-describedby','guideCount guideTitle guideText');
  position(reveal);
 }
 function sync(){
  start.hidden=false;
  if(!active())return;
  const j=current();
  if($('share').open||$('issue').open||(folio&&j?.id!==folio)){close();return}
  if(step===1&&j){folio=j.id;show(2);return}
  show(step,false);
 }
 start.onclick=()=>{
  if(active()){position(true);return}
  folio=current()?.id||null;step=folio?2:1;show(step);
 };
 $('guideClose').onclick=dismiss;
 back.onclick=()=>{if(step>2)show(step-1)};
 next.onclick=()=>{if(step>=2&&step<5)show(step+1)};
 $('focus').addEventListener('click',event=>{
  if(!active()||event.defaultPrevented||current()?.id!==folio)return;
  const key=event.target.closest('.steps button[data-guide]')?.dataset.guide;
  if(key==='llave')show(4);
  if(key==='imss')show(5);
 });
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&active()&&!document.querySelector('dialog[open]'))dismiss();
 });
 window.addEventListener('resize',()=>{if(active())position()});
 const observer=new ResizeObserver(()=>{if(active())position()});
 observer.observe($('board'));
 return {sync,close,clear,active,reveal:()=>{if(active())position(true)},copied:id=>{if(step===2&&id===folio)show(3)}};
}
