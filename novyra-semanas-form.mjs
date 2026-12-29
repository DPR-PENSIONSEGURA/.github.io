import {curpValida,leerCurpsSemanas,leerParesSemanas,cotizarSemanas,precioSemanas} from './novyra-semanas-pares.mjs?v=pares-20261228-1';

export function crearFormularioSemanas({content,t,api,beneficios,actualizar,finalizar,notificar=message=>alert(message),confirmar=message=>confirm(message)}) {
    const doc=content.ownerDocument;
    const el=(tag,text,cls='')=>{const x=doc.createElement(tag);if(text)x.textContent=text;x.className=cls;return x;};
    content.replaceChildren();
    const heading=el('h3','Semanas cotizadas','nv-weeks-title');
    let requiereNss=t.nss===true;
    const label=el('label','','ux-field-label');label.htmlFor='curp_p';
    const input=el('textarea','','input-light nv-weeks-input');input.id='curp_p';input.rows=4;input.autocomplete='off';input.spellcheck=false;
    const help=el('p','','ux-field-help');help.id='nvWeeksHelp';input.setAttribute('aria-describedby',help.id);
    const nssBox=el('div','','nv-weeks-nss');
    const nssLabel=el('label','Número de Seguridad Social (NSS)','ux-field-label');nssLabel.htmlFor='nss_p';
    const nss=el('input','','input-light');nss.id='nss_p';nss.type='text';nss.inputMode='numeric';
    nss.autocomplete='off';nss.placeholder='11 dígitos, incluidos los ceros iniciales';
    nssBox.append(nssLabel,nss);
    const price=el('p','','nv-weeks-prices');
    const table=el('div','','nv-weeks-review');
    const status=el('p','','ux-field-help');status.setAttribute('role','status');
    const pay=el('button','Revisar solicitudes','orange-btn nv-weeks-pay');pay.type='button';pay.id='btnPagarTramite';
    content.append(heading,label,input,nssBox,help,price,table,status,pay);
    let busy=false,frozen=false,items=[],signature='';
    function ajustarCaptura(){
        const lista=requiereNss && !nss.value.trim() && /[,;\s]|\S{19}/.test(input.value.trim());
        nssBox.hidden=!requiereNss||lista;
        input.rows=requiereNss&&!lista?1:4;
        label.textContent=requiereNss?(lista?'CURP y NSS de cada persona':'CURP'):'CURP de cada persona';
        input.placeholder=requiereNss?'18 caracteres o pega una lista':'Escribe o pega la CURP';
        help.textContent=requiereNss?'Para varias personas, pega en el primer campo CURP y NSS separados por un espacio. Separa cada par con una coma o un salto de línea.':'Separa las CURP con comas o escribe una por renglón.';
    }
    function leerCaptura(){
        if(!requiereNss)return leerCurpsSemanas(input.value);
        if(nssBox.hidden)return leerParesSemanas(input.value);
        if(!curpValida(input.value.trim()))throw Error('Revisa la CURP. Debe tener 18 caracteres y formato válido.');
        if(!/^\d{11}$/.test(nss.value.trim()))throw Error('Escribe el NSS de 11 dígitos, sin espacios.');
        return leerParesSemanas(input.value.trim()+' '+nss.value.trim());
    }

    function refreshQuotes() {
        price.textContent='$'+precioSemanas()+' MXN por solicitud. Puedes usar una consulta de tu paquete de semanas o de Premium.';
        const pending=items.filter(x=>x.state==='draft');
        const quotes=cotizarSemanas(pending,beneficios());
        for(const item of items){const quote=quotes.find(x=>x.curp===item.curp);if(quote)Object.assign(item,quote);}
        table.replaceChildren();
        if(items.length){
            const summary=el('table');summary.className='nv-weeks-table';const head=el('thead'),header=el('tr');
            for(const title of [requiereNss?'CURP y NSS':'CURP','Estado','Importe'])header.append(el('th',title));head.append(header);summary.append(head);
            const body=el('tbody');
            for(const item of items){
                const row=el('tr'),datos=el('td',item.curp);
                if(item.nss)datos.append(el('div','NSS '+item.nss,'nv-weeks-number'));
                row.append(datos);
                const detail=item.state==='sent'?'Enviada':item.state==='uncertain'?'Por confirmar':'Por enviar';
                row.append(el('td',detail),el('td',item.beneficio||('$'+Number(item.cargo||0).toFixed(2))));
                body.append(row);
            }
            summary.append(body);table.append(summary);
        }
        const total=quotes.reduce((sum,x)=>sum+x.cargo,0);
        pay.textContent=!items.length?'Revisar solicitudes':pending.length?'Enviar '+pending.length+' solicitud'+(pending.length===1?'':'es')+' · $'+total.toFixed(2):'No hay solicitudes por enviar';
        pay.disabled=busy||!!items.length&&!pending.length;
        return {pending,total};
    }

    function review() {
        if(frozen)return true;
        try{
            const parsed=leerCaptura(),next=JSON.stringify(parsed);
            if(next!==signature){signature=next;items=parsed.map(x=>({...x,state:'draft'}));}
            status.textContent='';refreshQuotes();return true;
        }catch(error){
            status.textContent=error.message;
            if(!nssBox.hidden&&curpValida(input.value.trim()))nss.focus();else input.focus();
            return false;
        }
    }

    async function submit() {
        if(busy)return;
        if(!items.length){review();return;}
        if(!review())return;
        const {pending,total}=refreshQuotes();if(!pending.length)return;
        busy=true;pay.disabled=true;input.disabled=nss.disabled=true;
        try{
            if(!confirmar('Enviar '+pending.length+' solicitud'+(pending.length===1?'':'es')+' de semanas cotizadas.\nImporte estimado: $'+total.toFixed(2)+' MXN.\n¿Confirmas?'))return;
            frozen=true;input.readOnly=nss.readOnly=true;
            for(let i=0;i<pending.length;i++){
                const item=pending[i];pay.textContent='Enviando '+(i+1)+' de '+pending.length+'…';
                const body={service_name:'SEMANAS COTIZADAS',service_display_name:'SEMANAS COTIZADAS',costo:item.catalogo,expected_charge:item.cargo,paquete_id:item.paquete_id,curp:item.curp,detalles_extra:{lote_total:pending.length,lote_posicion:i+1,...(t.reintento_origen_id?{reintento_origen_id:t.reintento_origen_id}:{})},cuestionario:'N/A'};
                if(item.nss)body.nss=item.nss;
                try{
                    const response=await api('/api/v1/dashboard/requests',{method:'POST',body:JSON.stringify(body)});
                    if(response?.success!==true||!response.solicitud_id){const error=Error('El servidor no confirmó el envío.');error.deliveryUncertain=true;throw error;}
                    item.state='sent';item.requestId=response.solicitud_id;
                }catch(error){
                    if(!requiereNss&&!error.deliveryUncertain&&error.code==='WEEKS_NSS_REQUIRED'&&items.every(x=>x.state==='draft')){
                        requiereNss=true;frozen=false;input.readOnly=nss.readOnly=false;
                        reiniciar();
                        status.textContent='Ahora se requiere el NSS de 11 dígitos de cada persona. Completa los datos y vuelve a revisar. No se realizó ningún cobro.';
                        return;
                    }
                    if(error.deliveryUncertain)item.state='uncertain';
                    status.textContent=error.deliveryUncertain?'El envío de '+item.curp+' no se pudo confirmar. Revisa tu historial antes de continuar.':(error.message||'No se pudo enviar '+item.curp).replace(/\.?$/,'.')+' Las solicitudes enviadas no se repetirán.';
                    notificar(status.textContent);return;
                }
            }
            status.textContent='Solicitudes enviadas. Puedes seguirlas en Mis solicitudes.';notificar(status.textContent);finalizar();
        }finally{busy=false;input.disabled=nss.disabled=false;refreshQuotes();await actualizar();}
    }

    function reiniciar(){
        items=[];signature='';status.textContent='';ajustarCaptura();refreshQuotes();
    }
    input.oninput=nss.oninput=()=>{if(!busy&&!frozen)reiniciar();};
    reiniciar();
    pay.onclick=submit;
    return {submit,actualizarTarifa(){if(!busy&&price.isConnected)refreshQuotes();},get busy(){return busy;},get items(){return items;},
        loadIdentifiers(values,numero=''){
            if(busy||frozen)return;
            input.value=values.join(', ');
            nss.value=requiereNss&&values.length===1&&/^\d{11}$/.test(numero)?String(numero):'';
            reiniciar();
        }};
}
