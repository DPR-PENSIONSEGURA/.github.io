const reasons=[
 ['ERR_IMSS','Falla del sistema IMSS'],
 ['ERR_LIMITE','Límite de consultas'],
 ['ERR_INEXISTENTE','Documento no encontrado'],
 ['ERR_NSS_CURP','CURP o NSS incorrecto'],
 ['ERR_INCONSISTENCIAS','Inconsistencias en datos']
];
const paths={
 retry:'M20 11a8 8 0 1 0-2.2 6.5 M20 4v7h-7',
 refund:'M4 10h11a6 6 0 0 1 0 12h-3 M10 4l-6 6 6 6',
 upload:'M12 16V3 M6 9l6-6 6 6 M4 15v5h16v-5'
};
const pdfData=async file=>{
 if(!file||!file.size||file.size>6*1024*1024||!/\.pdf$/i.test(file.name)||await file.slice(0,5).text()!=='%PDF-')throw Error('Selecciona un archivo PDF válido de hasta 6 MB.');
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=reader.onabort=()=>reject(Error('No pudimos leer el archivo. Selecciónalo de nuevo.'));
  reader.readAsDataURL(file);
 });
};
export const canResolve=item=>item?.source==='consulta_unica'&&item.status==='review'&&
 ['standard','detailed','rights_validity','semanas cotizadas','semanas detalladas','semanas cotizadas detalladas','vigencia de derechos','vigencia'].includes(String(item.service).trim().toLowerCase());

export function resolution({item,make,box,call,refresh,lock}){
 const sam=item.origin==='sambot',doc=box.ownerDocument;
 const labels={retry:'Reintentar',refund:sam?'Marcar error y liberar':'Marcar error y reembolsar',upload:'Subir documento'};
 const wrap=make('section',undefined,'resolution'),heading=make('h3','Resolver solicitud');
 const actions=make('div',undefined,'resolve-actions'),note=make('p','Verificando el folio…','resolve-note');
 wrap.setAttribute('aria-label','Resolver solicitud');note.setAttribute('role','status');note.setAttribute('aria-live','polite');
 const form=make('form',undefined,'resolve-form');form.hidden=true;
 wrap.append(heading,actions,note,form);box.append(wrap);
 let current=null,busy=false;
 const buttons={},path='/consulta_unica/'+encodeURIComponent(item.id)+'/resolver',version=Date.parse(item.updated_at);
 const request=(action,more={})=>call(path,{body:{version,action,...more}});
 const inform=(text,error=false)=>{note.textContent=text;note.hidden=!text;note.classList.toggle('failure',error);};
 function button(label,style,type='button'){
  const b=make('button',label,'button resolve-'+style);b.type=type;return b;
 }
 function icon(name){
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),d=doc.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');d.setAttribute('d',paths[name]);svg.append(d);return svg;
 }
 function reset(){
  form.replaceChildren();form.hidden=true;actions.hidden=false;inform('');buttons[current]?.focus();current=null;
 }
 function choose(name){
  if(busy||buttons[name].disabled)return;
  current=name;actions.hidden=true;form.hidden=false;inform('');
  const text={
   retry:'Se comprobará la consulta anterior. Si ya hay un resultado, se recuperará. Si falló, se solicitará de nuevo sin otro cargo al cliente.',
   refund:sam?'El trámite se cerrará con el motivo elegido y se liberará la reserva del grupo.':'Se cerrará el trámite y se devolverá el saldo o el uso del paquete que se descontó.',
   upload:sam?'Se verificará el PDF, se enviará al grupo de origen y se aplicará el cargo reservado.':'Se validará el PDF y se entregará en la solicitud original. Revisa que corresponda al titular.'
  };
  form.replaceChildren(make('strong',labels[name]),make('p',text[name]));
  const field=make('label');
  if(name==='refund'){
   field.append('Motivo del error');
   const select=make('select');select.required=true;select.name='reason';
   for(const [value,label] of [['','Selecciona un motivo'],...reasons]){const option=make('option',label);option.value=value;select.append(option);}
   field.append(select);form.append(field);
  }
  if(name==='upload'){
   field.append('Documento PDF · hasta 6 MB');
   const input=make('input');input.name='pdf';input.type='file';input.accept='.pdf,application/pdf';input.required=true;
   field.append(input);form.append(field);
  }
  const identity=make('p',(sam?'SamBot':'Novyra')+' · '+item.identifier+' · Folio '+item.request_ref,'resolve-folio');
  const row=make('div',undefined,'resolve-confirm'),cancel=button('Cancelar','cancel');
  const confirm=button(({retry:'Confirmar reintento',refund:sam?'Confirmar y liberar':'Confirmar devolución',upload:'Confirmar entrega'})[name],name,'submit');
  cancel.addEventListener('click',reset);row.append(cancel,confirm);form.append(identity,row);
  (field.querySelector('input,select')||cancel).focus({preventScroll:true});
  wrap.scrollIntoView({block:'nearest'});
 }
 for(const name of Object.keys(labels)){
  const b=button(labels[name],name);b.prepend(icon(name));b.disabled=true;
  b.addEventListener('click',()=>choose(name));buttons[name]=b;actions.append(b);
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy||!current||!wrap.isConnected)return;
  const action=current;busy=true;lock(true);form.setAttribute('aria-busy','true');
  const fields=Array.from(form.elements);fields.forEach(el=>el.disabled=true);
  inform(action==='upload'?'Validando el documento…':'Comprobando la solicitud…');
  let started=false;
  try{
   const extra=action==='upload'?{pdf:await pdfData(form.elements.pdf.files[0])}:action==='refund'?{reason:form.elements.reason.value}:{};
   started=true;const result=await request(action,extra);
   const message={queued:'Reintento programado en el mismo folio.',waiting:'Se está recuperando la consulta existente.',refunded:'Error registrado y devolución aplicada.',released:'Error registrado y reserva liberada.',completed:'Documento entregado.'}[result.outcome];
   if(!message)throw Error('Actualiza el detalle para comprobar el resultado.');
   await refresh(message);
  }catch(e){
   if(!started){
    fields.forEach(el=>el.disabled=false);inform(e.message,true);
   }else{
    form.hidden=true;form.replaceChildren();current=null;
    inform((e.code?e.message:'No se confirmó el resultado. Comprueba el folio antes de repetir la acción.')+' Pulsa «Actualizar detalle» para verificarlo.',true);
   }
  }finally{busy=false;form.removeAttribute('aria-busy');lock(false);}
 });
 request('inspect').then(result=>{
  if(!wrap.isConnected)return;
  for(const name of Object.keys(buttons))buttons[name].disabled=!result.allowed?.includes(name);
  inform(buttons.retry.disabled?'El reintento no está disponible mientras haya otra consulta activa o el servicio esté pausado.':'');
 }).catch(e=>inform(e.message||'Actualiza el detalle para verificar el folio.',true));
}
