'use strict';
// Exclusivo para las navegaciones de Compartir en Operaciones IMSS.
// No se guarda el PDF en el sitio estático, IndexedDB ni en Cache Storage.
const home=new URL('./',self.registration.scope);
const target=new URL('recibir-pdf',home).href;
const inbox=new Map();
const back=id=>Response.redirect(new URL('?compartir=1#'+id,home),303);
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.method==='POST'&&e.request.url===target)e.respondWith(receive(e.request));
});

async function receive(req){
 try{
  const origin=req.headers.get('Origin');
  if(req.mode!=='navigate'||(origin&&origin!=='null'&&origin!==home.origin)||
     !/^multipart\/form-data;/i.test(req.headers.get('content-type')||'')||
     Number(req.headers.get('content-length'))>8388608+65536)return back('invalido');
  const data=await req.formData();
  const files=data.getAll('documento');
  if(files.length<1||files.length>2||[...data.values()].filter(v=>v instanceof File).length!==files.length||
     files.reduce((n,f)=>n+f.size,0)>8388608)return back('invalido');
  for(const file of files){
   if(!(file instanceof File)||file.size<10||(file.type!=='application/pdf'&&!/\.pdf$/i.test(file.name))||
      await file.slice(0,5).text()!=='%PDF-'||!(await file.slice(-2048).text()).includes('%%EOF'))return back('invalido');
  }
  if(inbox.size>=3)return back('ocupado');
  const id=crypto.randomUUID();
  // La referencia viaja en el fragmento local. Un solo retiro mientras abre la página.
  const safe=files.map(f=>new File([f],'constancia.pdf',{type:'application/pdf'}));
  inbox.set(id,{file:safe.length===1?safe[0]:safe,until:Date.now()+45000});
  setTimeout(()=>inbox.delete(id),45000);
  return back(id);
 }catch{return back('invalido')}
}

self.addEventListener('message',e=>{
 if(e.data?.action!=='recibir-pdf'||e.source?.type!=='window'||e.source.frameType!=='top-level'||!e.ports[0])return;
 const url=new URL(e.source.url);
 if(url.origin!==home.origin||url.pathname!==home.pathname||url.searchParams.has('vista'))return;
 const key=e.data.id,entry=inbox.get(key);
 inbox.delete(key);
 e.ports[0].postMessage(entry&&entry.until>Date.now()?entry.file:null);
});
