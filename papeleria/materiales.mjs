const app=document.getElementById('nvp-app');
const el=s=>app.querySelector(s),query=el('#nvp-query'),focus=el('#nvp-focus'),grid=el('#nvp-grid'),pages=el('.nv-pages');
const start=document.getElementById('start'),feedback=el('#nvp-feedback');
const base='https://api-326bly7kmq-uc.a.run.app/api/v1/dashboard/papeleria/';
 const icons={
  wallet:'M4 7h16v13H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12v3m4 4h-5a2 2 0 0 0 0 5h5z',
  history:'M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6m2-3v6l4 2',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  close:'M6 6l12 12M6 18 18 6',
  grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  list:'M4 5h1m4 0h12M4 12h1m4 0h12M4 19h1m4 0h12',
  map:'m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15',
  book:'M12 6c-3-2-6-2-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  bio:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2',
  chart:'M9 2h6v6H9zM2 16h6v6H2zm14 0h6v6h-6zM5 16v-4h14v4m-7-4V8',
  eye:'M2 12S5.5 5 12 5s10 7 10 7-3.5 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  down:'M12 2v13m-5-5 5 5 5-5M4 15v5h16v-5',
  back:'M20 12H4m6-6-6 6 6 6',
  done:'M3 12l6 6L21 5',
  next:'m9 5 7 7-7 7',prev:'m15 5-7 7 7 7'
 };
 const icon=(name,size=17)=>'<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" width="'+size+'" height="'+size+'" viewBox="0 0 24 24"><path d="'+icons[name]+'"/></svg>';
 app.querySelectorAll('[data-ico]').forEach(node=>node.innerHTML=icon(node.dataset.ico,node.dataset.ico==='search'?20:17));
 const labels=['Mapas','Monografías','Biografías','Esquemas'],types=['Mapa','Monografía','Biografía','Esquema'],glyphs=['map','book','bio','chart'];
 const tabs=el('.nv-tabs');
 tabs.innerHTML=['Todo',...labels].map((label,i)=>'<button type="button" style="--tint:var(--t'+i+')" data-act="tab" data-value="'+(i-1)+'">'+(i?icon(glyphs[i-1],16):'')+label+'</button>').join('');
 const clean=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

const cash=n=>'$'+n.toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});
const slugs=['mapas','monografias','biografias','esquemas'];
const state={category:slugs.indexOf(location.hash.slice(1)),page:0,section:'catalog',layout:'grid',id:null};
let session,uid,all=[],byId=new Map(),orders=[],balance=0,price=3,total=1,busy=false,timer,version=0;
const images=new Map(),has=a=>orders.includes(a.id),size=8;
const back='<button type="button" class="nv-back" data-act="back">'+icon('back')+'Volver al catálogo</button>';
const category=a=>'<div class="nv-type">'+icon(glyphs[a.c],15)+types[a.c]+'</div>';
const count=a=>a.count+(a.count===1?' página':' páginas');
const preview=a=>'<img data-img="'+a.id+'" alt="" draggable="false" '+(images.has(a.id)?'src="'+images.get(a.id)+'"':'')+'>';
const retry='<button type="button" class="nv-out" data-act="sync">Actualizar</button>';
function notice(message,button=''){
 const area=state.id===null?feedback:focus.querySelector('.nv-report')||feedback;
 area.hidden=!message;
 area.textContent=message;
 if(button)area.insertAdjacentHTML('beforeend',button);
}
function login(message){
 app.hidden=true;start.hidden=false;
 document.getElementById('start-info').textContent=message;
 start.querySelector('a').href='/login.html';start.querySelector('a').textContent='Iniciar sesión';
 if(!start.querySelector('button')){
  const reload=document.createElement('button');reload.textContent='Reintentar';reload.onclick=()=>location.reload();start.append(reload);
 }
}
async function request(action,body={}){
 let user;
 try{user=await session()}catch{login('Inicia sesión en Novyra para ver tu catálogo y tus descargas.');throw Error('Sesión no disponible.')}
 if(uid&&uid!==user.uid){location.reload();throw Error('Cambió la cuenta.')}
 uid=user.uid;
 const token=await user.getToken();
 const r=await fetch(base+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(60000)});
 if(r.ok&&['comprar','descargar'].includes(action)&&r.headers.get('content-type')?.startsWith('application/pdf'))return r;
 const q=await r.json();
 if(!r.ok||q.success!==true){
  if(r.status===401||r.status===403&&action==='estado')login(q.message||'Comprueba tu sesión de Novyra.');
  throw Object.assign(Error(q.message||'No fue posible consultar el catálogo.'),{visible:true});
 }
 return q;
}
function receive(obj){
 for(const [k,v] of Object.entries(obj))if(typeof v==='string'&&/^\/9j\/[A-Za-z0-9+/=]+$/.test(v))images.set(Number(k),'data:image/jpeg;base64,'+v);
}
async function refresh(){
 const q=await request('estado');
 if(q.price!==3||!Number.isFinite(q.balance)||!q.list?.length)throw Error('Catálogo no disponible.');
 all=q.list.map(([id,c,name,edition,count,wide,raw])=>({id,c,name,edition,count,wide,key:clean([types[c],labels[c],name,edition,raw].join(' '))}));
 byId=new Map(all.map(a=>[a.id,a]));orders=q.owned.filter(id=>byId.has(id));
 balance=q.balance;price=q.price;receive(q.images);
}
function thumbnails(){
 clearTimeout(timer);const current=++version;
 const missing=Array.from(app.querySelectorAll('[data-img]:not([src])'),i=>Number(i.dataset.img));
 if(!missing.length)return;
 timer=setTimeout(async()=>{
  try{
   const q=await request('vistas',{ids:missing});receive(q.images);
   if(version!==current)return;
   for(const i of app.querySelectorAll('[data-img]:not([src])')){
    const src=images.get(Number(i.dataset.img));if(src)i.src=src;
   }
   const btn=focus.querySelector('[data-act="buy"]');
   if(btn&&images.has(state.id)&&!busy){btn.disabled=false;btn.textContent='Comprar y descargar por $3 MXN'}
  }catch{if(version===current&&!busy)notice('La vista previa no está disponible. Intenta actualizar.',retry)}
 },140);
}
function item(a){
 const own=has(a),title=esc(a.name);
 return '<article class="nv-item" style="--tint:var(--t'+(a.c+1)+')">'+
  '<button class="nv-cover" type="button" aria-label="Vista previa de '+title+'" data-act="open" data-value="'+a.id+'">'+preview(a)+'</button>'+
  '<div class="nv-copy">'+category(a)+'<h3>'+title+'</h3><p>'+esc([a.edition,count(a)].filter(Boolean).join(' · '))+'</p>'+
  '<div class="nv-actions nv-flex">'+(own?'<span class="nv-ok">En tu cuenta</span>':'<b>'+cash(price)+'</b>')+
  '<button class="nv-peek" type="button" data-act="open" data-value="'+a.id+'" aria-label="'+(own?'Ver descarga de ':'Ver material ')+title+'">'+icon(own?'down':'eye',16)+(own?'Ver PDF':'Vista previa')+'</button></div></div></article>';
}
function detail(a){
 const own=has(a),enough=balance>=price;
 const meta=[a.edition,'PDF',count(a),a.wide?'Horizontal':'Vertical','Tamaño carta'].filter(Boolean).join(' · ');
 const money=(label,n)=>'<div class="nv-flex"><span>'+label+'</span><b>'+cash(n)+'</b></div>';
 const cost=own?'<div class="nv-flex nv-ok">'+icon('done',20)+'Guardado en Mis descargas</div>'+
   '<button class="nv-primary" type="button" data-act="download">'+icon('down')+'Descargar PDF sin costo adicional</button>':
   '<div class="nv-bill">'+money('Precio del PDF',price)+money('Saldo disponible',balance)+(enough?money('Saldo después de la compra',balance-price):'')+'</div>'+
   (enough?'<button class="nv-primary" type="button" data-act="buy" '+(images.has(a.id)?'>'+icon('down')+'Comprar y descargar por $3 MXN':'disabled>Preparando vista previa…')+'</button>':
   '<p role="alert">Te faltan '+cash(price-balance)+' MXN para comprar este PDF.</p><a class="nv-primary" href="/dashboard.html">Ir al panel para agregar saldo</a>');
 focus.innerHTML='<button type="button" class="nv-back" data-act="return">'+icon('back')+(state.section==='history'?'Mis descargas':'Volver al catálogo')+'</button>'+
  '<div class="nv-detail" style="--tint:var(--t'+(a.c+1)+')"><div class="nv-sheet">'+preview(a)+'<span>Vista previa en baja resolución · Página 1 de '+a.count+'</span></div>'+
  '<div class="nv-data">'+category(a)+'<h2>'+esc(a.name)+'</h2><p class="nv-details">'+esc(meta)+'</p>'+
  '<p class="nv-hint">El PDF para imprimir conserva su calidad y viene sin la marca de vista previa.</p>'+
  '<div role="status" class="nv-report"></div>'+cost+
  '<p class="nv-hint">'+(own?'Puedes volver a descargar este archivo cuando lo necesites.':'Se descuenta una sola vez de tu saldo de Novyra. Después podrás descargarlo de nuevo desde Mis descargas sin pagar otra vez.')+'</p>'+
  '<button type="button" class="nv-out" data-act="return">'+(own?'Volver':'Cancelar')+'</button></div></div>';
}
function render(){
 feedback.hidden=true;
 el('#nvp-balance').textContent=cash(balance);
 const history=state.section==='history',active=byId.get(state.id);
 el('#nvp-results').hidden=!!active;el('#nvp-catalog').hidden=history||!!active;focus.hidden=!active&&!history;
 if(active){grid.replaceChildren();detail(active);thumbnails();return}
 focus.innerHTML=history?back:'';
 el('[data-act=clear]').hidden=!query.value;
 tabs.querySelectorAll('button').forEach(t=>t.setAttribute('aria-pressed',String(+t.dataset.value===state.category)));
 el('.nv-view').querySelectorAll('button').forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.act===state.layout)));
 const stop=new Set(['de','del','la','los','las','el','un','una','y','en','para','pdf']);
 const terms=clean(query.value).split(' ').filter(v=>v&&!stop.has(v));
 const items=history?orders.map(id=>byId.get(id)):all.filter(a=>(state.category<0||state.category===a.c)&&terms.every(t=>a.key.includes(t)));
 el('#nvp-title').textContent=history?'Mis descargas':items.length.toLocaleString('es-MX')+(items.length===1?' material':' materiales');
 el('#nvp-cost').textContent=history?'Vuelve a descargar sin costo':cash(price)+' MXN por archivo · Vista previa gratis';
 grid.classList.toggle('nv-rows',state.layout==='list');
 total=Math.max(1,Math.ceil(items.length/size));state.page=Math.min(state.page,total-1);
 grid.innerHTML=items.slice(state.page*size,(state.page+1)*size).map(item).join('')||
  '<div class="nv-empty">'+icon(history?'history':'search',27)+'<h3>'+(history?'Aún no tienes descargas':'No encontramos ese material')+'</h3><button class="nv-out" data-act="reset" type="button">Ver todos los materiales</button></div>';
 pages.hidden=total<=1;
 pages.innerHTML='<button type="button" class="nv-out" data-act="prev" aria-label="Página anterior" '+(state.page===0?'disabled':'')+'>'+icon('prev')+'</button><span>Página '+(state.page+1)+' de '+total+'</span><button type="button" class="nv-out" data-act="next" aria-label="Página siguiente" '+(state.page===total-1?'disabled':'')+'>'+icon('next')+'</button>';
 thumbnails();
}
async function transaction(button,action){
 busy=true;
 const a=byId.get(state.id),buy=action==='buy';
 try{
  if(!a||buy===has(a)||buy&&(!images.has(a.id)||balance<price))return;
  button.disabled=true;
  button.textContent='Preparando tu PDF…';
  focus.setAttribute('aria-busy','true');
  const response=await request(buy?'comprar':'descargar',buy?{id:a.id,confirmed:true,price}:{id:a.id});
  const pdf=await response.blob();
  if(pdf.size<500||await pdf.slice(0,5).text()!=='%PDF-')throw Error('PDF no válido');
  if(!has(a))orders.unshift(a.id);
  const newBalance=response.headers.get('X-Novyra-Balance');
  if(newBalance!==null&&Number.isFinite(+newBalance))balance=+newBalance;
  else await refresh();
  const link=document.createElement('a'),url=URL.createObjectURL(pdf);
  link.href=url;
  link.download=[types[a.c],a.name,a.edition].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\x00-\x1f]/g,' ') + '.pdf';
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  render();
  notice(response.headers.get('X-Novyra-Charged')==='3'?'Compra confirmada por $3 MXN. Tu descarga ha comenzado.':'Descarga iniciada sin un nuevo cargo.');
 }catch(e){
  let updated=false;
  try{await refresh();updated=true}catch{}
  render();
  if(buy&&has(a))notice('Este PDF ya es tuyo. Descárgalo aquí sin pagar de nuevo.');
  else notice(e.visible?e.message:updated?'No se completó la descarga. Vuelve a intentarlo.':'No pudimos confirmar la operación. Revisa Mis descargas.',retry);
 }finally{
  focus.removeAttribute('aria-busy');busy=false;
 }
}
async function sync(history){
 busy=true;
 if(history){state.section='history';state.id=null;state.page=0;render();window.scrollTo(0,0)}
 notice('Actualizando tu cuenta…');
 try{await refresh();render();if(!history)notice('Saldo actualizado.')}
 catch{notice('No se pudo actualizar la cuenta. Intenta de nuevo.',retry)}
 finally{busy=false}
}
query.addEventListener('input',()=>{if(!busy){state.page=0;render()}});
for(const event of ['contextmenu','dragstart'])app.addEventListener(event,e=>{if(e.target.closest('.nv-cover img,.nv-sheet img'))e.preventDefault()});
app.addEventListener('click',e=>{
 const t=e.target.closest('button[data-act]');
 if(!t||t.disabled||busy)return;
 const action=t.dataset.act;
 switch(action){
  case 'grid':case 'list':state.layout=action;break;
  case 'tab':state.category=+t.dataset.value;state.page=0;break;
  case 'clear':query.value='';state.page=0;query.focus();break;
  case 'reset':state.category=-1;query.value='';state.section='catalog';state.page=0;state.id=null;break;
  case 'prev':case 'next':state.page=Math.min(total-1,Math.max(0,state.page+(action==='prev'?-1:1)));break;
  case 'open':state.id=+t.dataset.value;break;
  case 'return':state.id=null;break;
  case 'back':state.section='catalog';state.id=null;state.page=0;break;
  case 'history':return sync(true);
  case 'sync':return sync(false);
  case 'buy':case 'download':return transaction(t,action);
  default:return;
 }
 render();
 if(!['clear','list','grid','tab'].includes(action))window.scrollTo(0,0);
 if(action==='open')focus.querySelector('.nv-back')?.focus({preventScroll:true});
});
app.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.id!==null&&!busy)focus.querySelector('button')?.click()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
window.addEventListener('hashchange',()=>{if(!busy){state.category=slugs.indexOf(location.hash.slice(1));state.page=0;state.id=null;state.section='catalog';render()}});
try{
 ({session}=await import('/pensiones/session.mjs'));
 await refresh();start.hidden=true;app.hidden=false;render();
}catch(e){
 if(!start.querySelector('button'))login(e.visible?e.message:'No pudimos cargar el catálogo. Revisa tu conexión e inténtalo de nuevo.');
}
