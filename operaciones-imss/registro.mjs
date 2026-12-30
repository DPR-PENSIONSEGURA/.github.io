// El servidor entrega el texto y su versión después de autenticar la invitación.
export function registroEquipo({$,make,guard,rpc,update,say,fmt}){
 const box=$('register'),form=$('regForm'),toggle=$('myRecord'),sections=$('regSections');
 let code='',version='',owner='',required=false;
 const details=[];
 function clear(){
  code=version=owner='';required=false;details.length=0;
  form.reset();sections.replaceChildren();$('regReceipt').replaceChildren();
  $('regProblem').hidden=true;box.hidden=toggle.hidden=true;toggle.setAttribute('aria-expanded','false');
 }
 function show(on){
  box.hidden=!on;toggle.setAttribute('aria-expanded',String(on));
  toggle.textContent=on?'Cerrar registro':'Mi registro';
 }
 toggle.onclick=()=>{show(box.hidden);if(!box.hidden)box.scrollIntoView({block:'start'})};
 $('regClose').onclick=()=>{show(false);toggle.focus()};
 $('regPrint').onclick=()=>{
  if(required||box.hidden)return;
  const closed=details.filter(d=>!d.open);
  for(const d of closed)d.open=true;
  window.addEventListener('afterprint',()=>{for(const d of closed)d.open=false},{once:true});
  window.print();
 };
 function render(data){
  const info=data.registro;
  if(!info){clear();return false}
  const {terms,receipt}=info;
  const signature=[data.me,info.version,receipt?.id||'pending',info.payUpdate?.join(' ')].join('/');
  // La actualización periódica de la cola respeta lo escrito en el formulario.
  if(signature===code)return required;
  clear();code=signature;owner=data.me;version=info.version;required=info.required;
  $('regInputs').hidden=!required;
  $('regName').disabled=$('regPhone').disabled=!required;
  $('regReceipt').hidden=required;
  $('regTitle').textContent=required?'Registro de asesor':'Mi constancia';
  $('regSub').textContent=required?'Completa tus datos y confirma los tres acuerdos para atender solicitudes.':'Confirmaste los tres apartados de esta versión.';
  $('regEdition').textContent='Versión '+terms.edition;
  $('regSubmit').hidden=!required;
  $('regPrint').hidden=$('regClose').hidden=toggle.hidden=required;
  if(receipt){
   for(const [label,value] of [['Nombre completo',receipt.name],['Teléfono',receipt.phone],['Aceptación · CDMX',fmt(receipt.at)],['Folio de registro',receipt.id]]){
    $('regReceipt').append(make('small',label),make('strong',value));
   }
  }
  if(receipt&&info.payUpdate){
   const updateBox=make('section',null,'regSection');
   updateBox.append(make('h3','Comisiones vigentes'),...info.payUpdate.map(text=>make('p',text)),
    make('strong','Debajo se conserva la constancia original. Para calcular tu pago se usa el esquema vigente de arriba.'));
   sections.append(updateBox);
  }
  for(const [i,k] of ['privacy','work','confidentiality'].entries()){
   const section=make('section',null,'regSection'),item=terms[k];
   const head=make('h3');head.append(make('span',String(i+1)),document.createTextNode(item.title));
   section.append(head,make('p',item.intro));
   if(k==='work'&&!info.payUpdate){
    for(const text of item.paragraphs)section.append(make('p',text));
   }else{
    const more=make('details');details.push(more);
    more.append(make('summary',k==='work'?'Consultar condiciones anteriores':k==='privacy'?'Leer aviso completo':'Ver obligaciones de confidencialidad'));
    for(const text of item.paragraphs)more.append(make('p',text));
    section.append(more);
   }
   const label=make(required?'label':'p',null,'regCheck');
   if(required){
    const check=make('input');check.type='checkbox';check.required=true;check.name=k;
    label.append(check);
   }else label.append(make('b','✓'));
   label.append(make('span',item.acknowledge));section.append(label);
   sections.append(section);
  }
  show(required);return required;
 }
 form.onsubmit=e=>{
  e.preventDefault();
  if(!required||!version)return;
  const submitted=code;
  const data={name:$('regName').value,phone:$('regPhone').value,version};
  for(const key of ['privacy','work','confidentiality'])data[key]=form.elements[key].checked;
  guard(async()=>{
   const problem=$('regProblem');problem.hidden=true;
   $('regSubmit').disabled=true;
   try{
    if(!owner||submitted!==code)throw Error('El registro cambió. Revisa la versión actual.');
    const r=await rpc('/registro',data);
    if(r.receipt?.version!==version||!r.receipt?.id)throw Error('No se confirmó el registro. Actualiza antes de repetir.');
    await update();say('Registro confirmado. Puedes consultar tu constancia en «Mi registro».');
    window.scrollTo({top:0,behavior:'instant'});
   }catch(e){
    if(!code)throw e;
    problem.textContent=e.name==='TypeError'||e.name==='TimeoutError'?'No se confirmó el resultado. Actualiza el panel para comprobarlo.':e.message;
    problem.hidden=false;problem.scrollIntoView({block:'nearest'});
   }finally{$('regSubmit').disabled=false}
  });
 };
 return {render,clear};
}
