// Fetch the file before starting a same-origin blob download. A remote <a download>
// can be treated as navigation by the browser instead of saving the document.
const RESULT_PAGE=/\/api\/v1\/(?:infonavit-api|afore|idcif)\/result\//;
const MIME_EXTENSIONS={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/zip':'zip','application/xml':'xml','text/xml':'xml','text/plain':'txt','text/html':'html','application/msword':'doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx','application/vnd.ms-excel':'xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'};
function fileUrl(value){
    try{const u=new URL(String(value||'').trim().replace(/^\/\//,'https://'));if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return '';return u.href;}catch{return '';}
}
function filenamePart(value,fallback,max){
    const clean=String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,max);
    return clean||fallback;
}
export function nombreArchivo(solicitud={},extension='pdf'){
    const identifier=filenamePart(solicitud.curp||solicitud.nss||solicitud.rfc||solicitud.detalles_extra?.rfc||solicitud.id,'NOVYRA',40).toUpperCase();
    const service=filenamePart(solicitud.tipo,'documento',100);
    return identifier+'_'+service+'.'+extension;
}
async function guardarArchivo(url,solicitud){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),60000);
    let response,blob;
    try{
        response=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal});
        if(!response.ok)throw Error('El documento no está disponible para descargar. Actualiza tus solicitudes e inténtalo de nuevo.');
        blob=await response.blob();
    }finally{clearTimeout(timeout);}
    if(!blob.size)throw Error('El documento está vacío. Contacta a soporte para revisar el archivo.');
    const type=(response.headers.get('Content-Type')||blob.type||'').split(';')[0].trim().toLowerCase();
    if(type==='application/json'||type.endsWith('+json')||(type==='text/html'&&!RESULT_PAGE.test(new URL(url).pathname)))throw Error('No recibimos el archivo del documento. Actualiza tus solicitudes e inténtalo de nuevo.');
    const signature=new Uint8Array(await blob.slice(0,5).arrayBuffer());
    const pdf=signature.length===5&&String.fromCharCode(...signature)==='%PDF-';
    const pathExtension=new URL(url).pathname.match(/\.(pdf|png|jpe?g|webp|zip|xml|txt|html|docx?|xlsx?)$/i)?.[1]?.toLowerCase();
    if((type==='application/pdf'||pathExtension==='pdf')&&!pdf)throw Error('El archivo recibido no es un PDF válido. Contacta a soporte.');
    const extension=pdf?'pdf':MIME_EXTENSIONS[type]||pathExtension||'bin';
    // Keep the actual type for printable Novyra reports and other non-PDF files.
    const content=pdf&&blob.type!=='application/pdf'?new Blob([blob],{type:'application/pdf'}):blob;
    const href=URL.createObjectURL(content),link=document.createElement('a');
    link.href=href;link.download=nombreArchivo(solicitud,extension);link.hidden=true;
    document.body.append(link);
    try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(href),60000);}
    return link.download;
}
export function crearDescargador({api,buscarSolicitud,actualizar,notificar=message=>alert(message)}){
    const pending=new Map();
    return function descargar(id,url,trigger){
        const key=String(id||'');if(pending.has(key))return pending.get(key);
        const controls=[...document.querySelectorAll('[data-descarga-id]')].filter(b=>b.dataset.descargaId===key);
        if(trigger&&!controls.includes(trigger))controls.push(trigger);
        const before=controls.map(button=>({button,text:button.textContent,disabled:button.disabled,busy:button.getAttribute('aria-busy')}));
        for(const {button}of before){button.disabled=true;button.textContent='Descargando…';button.setAttribute('aria-busy','true');}
        const operation=(async()=>{
            try{
                let archivoUrl=fileUrl(url);
                if(!archivoUrl||RESULT_PAGE.test(new URL(archivoUrl).pathname)){
                    const data=await api('/api/v1/dashboard/requests/'+encodeURIComponent(key)+'/file-url');
                    archivoUrl=fileUrl(data.url);
                }
                if(!archivoUrl)throw Error('El enlace del documento no es válido. Contacta a soporte para revisar el archivo.');
                const solicitud=buscarSolicitud(key)||{id:key};
                await guardarArchivo(archivoUrl,solicitud);
                // Record a download only after the file was retrieved and the save started.
                try{await api('/api/v1/dashboard/requests/'+encodeURIComponent(key)+'/downloaded',{method:'POST'});}catch{console.warn('No se pudo registrar la descarga iniciada.');}
                try{await actualizar();}catch{console.warn('No se pudo actualizar la lista de solicitudes.');}
                return true;
            }catch(error){
                notificar(error.name==='AbortError'?'La descarga tardó demasiado. Revisa tu conexión e inténtalo de nuevo.':error instanceof TypeError?'No pudimos descargar el archivo. Revisa tu conexión y actualiza tus solicitudes.':error.message||'No pudimos descargar el archivo. Inténtalo de nuevo.');
                return false;
            }finally{
                for(const {button,text,disabled,busy}of before){button.textContent=text;button.disabled=disabled;if(busy===null)button.removeAttribute('aria-busy');else button.setAttribute('aria-busy',busy);}
                pending.delete(key);
            }
        })();
        pending.set(key,operation);return operation;
    };
}
