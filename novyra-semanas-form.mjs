import {leerParesSemanas,cotizarSemanas} from './novyra-semanas-pares.mjs?v=20261130-1';

export function crearFormularioSemanas({content,t,api,beneficios,actualizar,finalizar,notificar=message=>alert(message),confirmar=message=>confirm(message)}) {
    const doc=content.ownerDocument;
    const el=(tag,text,cls='')=>{const x=doc.createElement(tag);if(text)x.textContent=text;x.className=cls;return x;};
    content.replaceChildren();
    const heading=el('h3','Semanas cotizadas','nv-weeks-title');
    const label=el('label','CURP y NSS de cada persona','ux-field-label');label.htmlFor='curp_p';
    const input=el('textarea','','input-light nv-weeks-input');input.id='curp_p';input.rows=4;input.autocomplete='off';input.spellcheck=false;
    input.placeholder='CURP NSS, CURP1 NSS1, CURP2 NSS2';
    const help=el('p','Separa a las personas con comas o renglones. Cada CURP debe ir junto a su NSS de 11 dígitos. Si falta el NSS, puedes aceptar su localización.','ux-field-help');help.id='nvWeeksHelp';input.setAttribute('aria-describedby',help.id);
    const price=el('p','Con NSS: $19 por persona. Sin NSS: $23 al aceptar la localización. En Premium y paquetes se incluye sin cargo adicional.','nv-weeks-prices');
    const warning=el('aside','','nv-weeks-consent');warning.hidden=true;warning.setAttribute('aria-live','polite');
    const table=el('div','','nv-weeks-review');
    const status=el('p','','ux-field-help');status.setAttribute('role','status');
    const pay=el('button','Revisar solicitudes','orange-btn nv-weeks-pay');pay.type='button';pay.id='btnPagarTramite';
    content.append(heading,label,input,help,price,warning,table,status,pay);
    let busy=false,frozen=false,items=[],decisions=new Map(),signature='';

    function refreshQuotes() {
        const pending=items.filter(x=>x.state==='draft'&&(!x.nss?decisions.get(x.curp)==='accepted':true));
        const quotes=cotizarSemanas(pending,beneficios());
        for(const item of items){const quote=quotes.find(x=>x.curp===item.curp);if(quote)Object.assign(item,quote);}
        table.replaceChildren();
        if(items.length){
            const summary=el('table');summary.className='nv-weeks-table';const head=el('thead'),header=el('tr');
            for(const title of ['CURP','NSS','Importe'])header.append(el('th',title));head.append(header);summary.append(head);
            const body=el('tbody');
            for(const item of items){
                const row=el('tr');row.append(el('td',item.curp));
                const detail=item.state==='sent'?'Solicitud enviada':item.state==='uncertain'?'Envío por confirmar':!item.nss&&decisions.get(item.curp)==='declined'?'Búsqueda declinada':item.nss||'Localizar NSS';
                row.append(el('td',detail));
                const waiting=!item.nss&&!decisions.has(item.curp),declined=decisions.get(item.curp)==='declined';
                row.append(el('td',waiting?'Por confirmar':declined?'Sin cargo':item.beneficio?item.beneficio:'$'+Number(item.cargo||0).toFixed(2)));body.append(row);
            }
            summary.append(body);table.append(summary);
        }
        const waiting=items.some(x=>x.state==='draft'&&!x.nss&&!decisions.has(x.curp));
        const total=quotes.reduce((sum,x)=>sum+x.cargo,0);
        pay.textContent=!items.length?'Revisar solicitudes':waiting?'Primero acepta o declina la búsqueda':pending.length?'Enviar '+pending.length+' solicitud'+(pending.length===1?'':'es')+' · $'+total.toFixed(2):'No hay solicitudes por enviar';
        pay.disabled=busy||!!items.length&&(!pending.length||waiting);
        return {pending,total};
    }

    function consent() {
        warning.replaceChildren();const missing=items.filter(x=>x.state==='draft'&&!x.nss&&!decisions.has(x.curp));warning.hidden=!missing.length;
        if(!missing.length)return;
        const allQuotes=cotizarSemanas(items.filter(x=>x.state==='draft'),beneficios()),paid=allQuotes.filter(x=>!x.nss&&x.cargo>0).length;
        warning.append(el('strong','Localización del NSS'));
        warning.append(el('p',paid?'Localizar el NSS agrega $4 al costo por persona sin NSS. El total por esas solicitudes será de $23 cada una.':'La localización del NSS está incluida en tu Premium o paquete. No se agregará ningún cargo.'));
        warning.append(el('p','Falta el NSS de '+missing.length+' persona'+(missing.length===1?'':'s')+'. Aceptar autoriza la búsqueda. Declinar excluye esas solicitudes y conserva las que ya tienen NSS.'));
        const actions=el('div','','nv-weeks-consent-actions'),accept=el('button','Aceptar','nv-weeks-accept'),decline=el('button','Declinar','nv-weeks-decline');accept.type=decline.type='button';
        const decide=value=>{if(busy)return;for(const item of missing)decisions.set(item.curp,value);consent();refreshQuotes();if(value==='declined')status.textContent='Se excluyeron las solicitudes sin NSS. Puedes escribir sus números y revisar de nuevo.';};
        accept.onclick=()=>decide('accepted');decline.onclick=()=>decide('declined');actions.append(accept,decline);warning.append(actions);
    }

    function review() {
        if(frozen)return true;
        try{
            const parsed=leerParesSemanas(input.value),next=JSON.stringify(parsed);
            if(next!==signature){signature=next;decisions=new Map();items=parsed.map(x=>({...x,state:'draft'}));}
            status.textContent='';consent();refreshQuotes();return true;
        }catch(error){status.textContent=error.message;input.focus();return false;}
    }

    async function submit() {
        if(busy)return;
        if(!items.length){review();return;}
        if(!review())return;
        if(items.some(x=>x.state==='draft'&&!x.nss&&!decisions.has(x.curp))){consent();return;}
        const {pending,total}=refreshQuotes();if(!pending.length)return;
        busy=true;pay.disabled=true;input.disabled=true;
        try{
            if(!confirmar('Enviar '+pending.length+' solicitud'+(pending.length===1?'':'es')+' de semanas cotizadas.\nImporte estimado: $'+total.toFixed(2)+' MXN.\n¿Confirmas?'))return;
            frozen=true;input.readOnly=true;
            for(let i=0;i<pending.length;i++){
                const item=pending[i];pay.textContent='Enviando '+(i+1)+' de '+pending.length+'…';
                const body={service_name:'SEMANAS COTIZADAS',service_display_name:'SEMANAS COTIZADAS',costo:item.catalogo,expected_charge:item.cargo,paquete_id:item.paquete_id,curp:item.curp,nss:item.nss||'N/A',detalles_extra:{localizar_nss:!item.nss,lote_total:pending.length,lote_posicion:i+1,...(t.reintento_origen_id?{reintento_origen_id:t.reintento_origen_id}:{})},cuestionario:'N/A'};
                try{
                    const response=await api('/api/v1/dashboard/requests',{method:'POST',body:JSON.stringify(body)});
                    if(response?.success!==true||!response.solicitud_id){const error=Error('El servidor no confirmó el envío.');error.deliveryUncertain=true;throw error;}
                    item.state='sent';item.requestId=response.solicitud_id;
                }catch(error){
                    if(error.deliveryUncertain)item.state='uncertain';
                    status.textContent=error.deliveryUncertain?'El envío de '+item.curp+' no se pudo confirmar. Revisa tu historial; no se reenviará automáticamente.':(error.message||'No se pudo enviar '+item.curp)+'. Las solicitudes enviadas no se repetirán.';
                    notificar(status.textContent);return;
                }
            }
            status.textContent='Solicitudes enviadas. Puedes seguirlas en Mis solicitudes.';notificar(status.textContent);finalizar();
        }finally{busy=false;input.disabled=false;refreshQuotes();await actualizar();}
    }

    input.oninput=()=>{if(!busy&&!frozen){items=[];decisions=new Map();signature='';warning.hidden=true;table.replaceChildren();status.textContent='';refreshQuotes();}};
    pay.onclick=submit;
    return {submit,get busy(){return busy;},get items(){return items;},loadIdentifiers(values){if(busy||frozen)return;input.value=values.join(', ');items=[];decisions=new Map();signature='';refreshQuotes();}};
}
