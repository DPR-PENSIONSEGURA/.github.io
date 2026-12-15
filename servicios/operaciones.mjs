import {session} from '/pensiones/session.mjs';
const API='https://api-326bly7kmq-uc.a.run.app/api/v1/dashboard/taecel', $=id=>document.getElementById(id),money=n=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n/100),date=n=>new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Mexico_City'}).format(new Date(n));
let auth,products=[],kind='recarga',confirmation=null,paying=false,pending=false,loading=false,usingAmountButtons=false;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function message(text,error=false){$('message').textContent=text;$('message').dataset.error=String(error);}
async function api(path,body){const token=await auth.getToken(),r=await fetch(API+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});let j;try{j=await r.json();}catch{throw Error('No pudimos confirmar la respuesta. Revisa tus operaciones antes de solicitar de nuevo.');}if(!r.ok||j.success===false)throw Error(j.message||'No fue posible completar la operación.');return j;}
function selected(){return products.find(p=>p.code===$('product').value);}
function carrierKey(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');}
function carriers(){const prior=$('carrier').value,q=carrierKey($('search').value),priority=['telcel','bait','att','movistar','unefon'];const names=[...new Set(products.filter(p=>p.kind===kind&&carrierKey(p.carrier).includes(q)).map(p=>p.carrier))].sort((a,b)=>{const ai=priority.indexOf(carrierKey(a)),bi=priority.indexOf(carrierKey(b));return (ai<0?priority.length:ai)-(bi<0?priority.length:bi)||a.localeCompare(b,'es');});$('carrier').replaceChildren(new Option('Selecciona una empresa',''),...names.map(n=>new Option(n,n)));if(names.includes(prior))$('carrier').value=prior;chooseCarrier();}
function chooseCarrier(){const prior=$('product').value,list=products.filter(p=>p.kind===kind&&p.carrier===$('carrier').value);$('product').replaceChildren(new Option('Selecciona un producto',''),...list.map(p=>new Option((p.amountCents==null?'Pago de monto libre':money(p.amountCents))+' · '+(p.name||p.carrier)+(p.amountCents!=null&&p.validity?' · '+p.validity.slice(0,80):''),p.code)));if(list.some(p=>p.code===prior))$('product').value=prior;else if(list.length===1)$('product').value=list[0].code;usingAmountButtons=kind==='recarga'&&list.length>1&&list.every(p=>p.amountCents!=null);$('product-field').hidden=usingAmountButtons;$('product').required=!usingAmountButtons;$('recharge-amount-picker').hidden=!usingAmountButtons;const grid=$('recharge-amount-buttons');grid.replaceChildren();if(usingAmountButtons){const amountCounts=new Map();for(const p of list)amountCounts.set(p.amountCents,(amountCounts.get(p.amountCents)||0)+1);for(const p of list){const duplicate=amountCounts.get(p.amountCents)>1,label=money(p.amountCents)+(duplicate&&p.name?' · '+p.name:'');const button=el('button',label,'tae-amount-button');button.type='button';button.dataset.productCode=p.code;button.setAttribute('aria-label','Recargar '+label);button.setAttribute('aria-pressed',String(p.code===$('product').value));if(duplicate&&p.name)button.title=p.name;button.addEventListener('click',()=>{$('product').value=p.code;chooseProduct();});grid.append(button);}}chooseProduct();}
function chooseProduct(){const p=selected();$('amount').readOnly=p?.amountCents!=null;$('amount').value=p?.amountCents!=null?(p.amountCents/100).toFixed(2):'';$('amount-field').hidden=usingAmountButtons||p?.amountCents!=null;$('reference-label').firstChild.textContent=(p?.reference.label||'Número o referencia')+' ';for(const id of ['reference','confirm-reference']){const input=$(id);input.removeAttribute('minlength');input.maxLength=p?.reference.max||64;input.minLength=p?.reference.min||1;if(input.dataset.carrier&&input.dataset.carrier!==$('carrier').value)input.value='';input.dataset.carrier=$('carrier').value;$(id).inputMode=p?.reference.numeric===false?'text':'numeric';$(id).pattern=p?.reference.numeric===false?'[A-Za-z0-9]+':'[0-9]+';}$('product-note').textContent=p?.validity||'';for(const button of $('recharge-amount-buttons').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.productCode===p?.code));}
function setKind(value){kind=value;$('bill-warning').hidden=kind!=='servicio';message(kind==='servicio'?'Revisa la fecha límite antes de pagar tu recibo.':'Confirma el número de celular antes de recargar.');for(const k of ['recarga','servicio'])$('tab-'+k).setAttribute('aria-pressed',String(k===kind));$('fee-note').textContent=kind==='recarga'?'Comisión Novyra: $5 por recarga telefónica. Verás el total antes de confirmar.':'Comisión Novyra: $10 por pago de servicio. Verás el total antes de confirmar.';$('search').value='';$('reference').value='';$('confirm-reference').value='';carriers();}
async function balance(){try{const c=await api('/catalog');products=c.products;if(Number.isFinite(c.balanceCents))$('balance').textContent=money(c.balanceCents);return c;}catch(e){message(e.message,true);throw e;}}
async function history(){if(loading||!auth)return;loading=true;$('refresh').disabled=true;try{const data=await api('/transactions'),box=$('history');box.replaceChildren();pending=false;if(data.transactions.length)$('services-history').hidden=false;if(!data.transactions.length)box.append(el('p','Aún no tienes recargas o pagos de servicios en Novyra.','tae-note'));for(const t of data.transactions){const row=el('article',null,'tae-transaction'),copy=el('div'),title=el('strong',t.carrier);copy.append(title,el('small',t.reference),el('small',date(t.createdAt)+' · Total '+money(t.totalCents)));const labels={completed:'Exitosa',refunded:'Saldo devuelto',not_charged:'Sin cargo',closed_by_admin:'Cerrada'},status=labels[t.phase]||'En proceso';if(!labels[t.phase])pending=true;const chip=el('span',status,'tae-chip');chip.dataset.state=t.phase;row.append(copy,chip);if(t.receipt){const a=el('a','Ver comprobante ↗');a.href=t.receipt;a.target='_blank';a.rel='noopener noreferrer';copy.append(a);}if(t.error)copy.append(el('small',t.error));box.append(row);}}catch(e){message(e.message,true);}finally{loading=false;$('refresh').disabled=false;}}
const serviceNotice='servicios-20261215-v1';
const liability='Novyra no se hace responsable de los errores en los datos que captures y confirmes. Si la operación se aplica a otra cuenta, podrías perder el importe.';
const dialog=$('confirm-dialog');
function readyToPay(){
  return !!confirmation && dialog.open && !paying && $('accept').checked &&
    (confirmation.quote.kind==='recarga'||(confirmation.quote.kind==='servicio'&&$('bill-ack').checked));
}
function refreshConfirmation(){
  $('pay').disabled=!readyToPay();
  for(const id of ['edit-quote','close-quote','accept','bill-ack'])$(id).disabled=paying;
}
function clearConfirmation(){
  confirmation=null;
  $('accept').checked=$('bill-ack').checked=false;
  $('pay').disabled=true;
}
dialog.addEventListener('cancel',event=>{if(paying)event.preventDefault()});
dialog.addEventListener('close',()=>{if(!dialog.open)clearConfirmation()});
$('edit-quote').addEventListener('click',()=>{
  if(paying)return;
  dialog.close();clearConfirmation();
  $('reference').focus();$('reference').select();
});
for(const id of ['accept','bill-ack'])$(id).addEventListener('change',refreshConfirmation);

function showConfirmation(q){
  const bill=q.kind==='servicio',phone=!bill||carrierKey(q.carrier)==='telmex';
  $('confirm-title').textContent=bill?'Confirma tu pago':'Confirma tu recarga';
  $('review-company').textContent=q.carrier+' · '+(phone?'Número telefónico':'Referencia de pago');
  $('review-number').textContent=q.reference;
  $('review-number').classList.toggle('long-ref',q.reference.length>12);
  $('review-hint').textContent=bill?(phone?'Compara los 10 dígitos con tu recibo.':'Compara la referencia completa con tu recibo.'):'Comprueba el número antes de recargar.';
  $('quote-details').replaceChildren();
  for(const [label,value] of [['Importe',q.amountCents],['Comisión Novyra',q.feeCents],['Total a cobrar',q.totalCents]])
    $('quote-details').append(el('dt',label),el('dd',money(value)));
  $('notice-title').textContent=bill?'No pagues recibos vencidos':'Verifica el número de destino';
  $('notice-text').textContent=(bill?'Paga al menos 48 horas antes del vencimiento. ':'')+liability;
  $('provider-conditions').hidden=!q.validity;
  $('provider-conditions').open=false;
  $('quote-validity').textContent=q.validity||'';
  $('bill-ack-row').hidden=!bill;
  $('bill-ack').checked=$('accept').checked=false;
  $('pay').textContent='Confirmar y pagar '+money(q.totalCents);
  $('confirmation-message').textContent='';
  dialog.showModal();dialog.scrollTop=0;refreshConfirmation();
}
function readForm(){
  return {product:$('product').value,reference:$('reference').value,confirmReference:$('confirm-reference').value,amount:$('amount').value};
}
$('payment-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(paying||dialog.open||$('review').disabled)return;
  clearConfirmation();
  $('review').disabled=true;
  try{
    const form=readForm(),type=kind;
    if(!form.product)throw Error(kind==='recarga'?'Elige el monto de recarga que necesitas.':'Elige un producto para continuar.');
    if(form.reference!==form.confirmReference)throw Error('Los números o referencias no coinciden. Verifícalos antes de continuar.');
    const {quote:q,token}=await api('/quote',form);
    if(type!==kind||JSON.stringify(form)!==JSON.stringify(readForm()))throw Error('Cambiaste los datos. Vuelve a revisar la operación.');
    if(!token||q?.kind!==kind||q.product!==form.product||q.reference!==form.reference||q.carrier!==$('carrier').value||
       q.amountCents!==Math.round(Number(form.amount)*100)||q.totalCents!==q.amountCents+q.feeCents)
      throw Error('Los datos no coinciden con la operación. Actualiza la página y revisa los datos.');
    confirmation={id:crypto.randomUUID(),token,quote:q};
    showConfirmation(q);
  }catch(e){message(e.message,true);$('message').scrollIntoView({block:'nearest'});}
  finally{$('review').disabled=false;}
});
$('pay').addEventListener('click',async()=>{
  if(!readyToPay())return;
  const order={id:confirmation.id,quoteToken:confirmation.token,confirmed:true};
  if(confirmation.quote.kind==='servicio')order.serviceNotice=serviceNotice;
  paying=true;refreshConfirmation();
  $('confirmation-message').textContent='Guardando tu operación…';
  try{
    const data=await api('/transactions',order);
    try{sessionStorage.setItem('novyra-taecel-last',data.transaction.id)}catch{}
    dialog.close();clearConfirmation();
    message(data.transaction.phase==='not_charged'?data.transaction.error:'Operación registrada. Puedes seguir su estado en «Mis operaciones».',data.transaction.phase==='not_charged');
    await history();await balance().catch(()=>{});
  }catch(e){
    $('accept').checked=$('bill-ack').checked=false;
    $('confirmation-message').textContent=e.message+' Revisa «Mis operaciones» antes de volver a solicitar.';
    $('confirmation-message').scrollIntoView({block:'nearest'});await history();
  }finally{paying=false;refreshConfirmation();}
});
$('tab-recarga').addEventListener('click',()=>setKind('recarga'));$('tab-servicio').addEventListener('click',()=>setKind('servicio'));$('search').addEventListener('input',carriers);$('carrier').addEventListener('change',chooseCarrier);$('product').addEventListener('change',chooseProduct);$('refresh').addEventListener('click',()=>{void history();void balance().catch(()=>{});});
function preparing(text){$('services-flow').hidden=true;$('payment-form').hidden=true;$('services-balance').hidden=true;$('services-unavailable').hidden=false;message(text,true);}
try{auth=await session();const access=await api('/access');if(!access.available){preparing('Recargas y pagos de servicios no están disponibles por el momento. Intenta más tarde.');await history();}else{await balance();$('services-unavailable').hidden=true;$('services-flow').hidden=false;$('services-history').hidden=false;$('services-balance').hidden=false;$('services-title').replaceChildren(document.createTextNode('Recarga. Paga.'),el('br'),el('span','Sigue con tu día.'));$('payment-form').hidden=false;const params=new URLSearchParams(location.search);setKind(params.get('tipo')==='servicio'?'servicio':'recarga');const requestedCarrier=params.get('empresa');if(requestedCarrier){$('search').value=requestedCarrier;carriers();const match=products.find(p=>p.kind===kind&&carrierKey(p.carrier).includes(carrierKey(requestedCarrier)))?.carrier;if(match){$('carrier').value=match;chooseCarrier();$('search').value='';carriers();}}await history();}}catch(e){preparing(e.message);}
setInterval(()=>{if(auth&&pending&&!document.hidden)void history();},15000);
