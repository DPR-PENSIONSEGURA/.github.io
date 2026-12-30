export function vigilar({active,send,warn}){
 let folder=null,epoch=0,running=false,seen=new Map(),staged=new Map(),holder='',since=0;
 const fingerprint=f=>[f.size,f.lastModified].join('-');
 function clear(){epoch++;folder=null;holder='';seen.clear();staged.clear()}
 async function choose(directory,expected){
   clear();
   if(!/^IMSS-[1234]$/.test(expected)||directory.name.trim().toUpperCase().replace(/^IMSS[ -]+/,'IMSS-')!==expected)throw Error('Selecciona la carpeta de tu usuario. Puede llamarse '+expected+' o '+expected.replace('-',' ')+'.');
   const turn=epoch,previous=new Map();
   for await(const h of directory.values()){
    if(turn!==epoch)return;
    if(h.kind==='file'&&/\.pdf$/i.test(h.name))previous.set(h.name,fingerprint(await h.getFile()));
   }
   if(turn!==epoch)return;
   seen=previous;folder=directory;focus();
   if(seen.size)warn('La carpeta ya tenía archivos. Para uno anterior usa «Adjuntar PDF». Los nuevos se leerán automáticamente.');
 }
 function focus(){
   epoch++;holder=active()?.id||'';since=Date.now();staged.clear();
 }
 async function tick(){
   if(!folder||running)return;
   running=true; const turn=epoch,assigned=holder,dir=folder;
   try{
    const files=[],names=new Set();
    for await(const h of dir.values()){
      if(turn!==epoch||assigned!==holder)return;
      if(h.kind!=='file'||!h.name.toLowerCase().endsWith('.pdf'))continue;
      const file=await h.getFile(),v=fingerprint(file);
      if(turn!==epoch||assigned!==holder)return;
      names.add(file.name);
      if(seen.get(file.name)===v)continue;
      if(!assigned||active()?.id!==assigned){seen.set(file.name,v);continue}
      if(file.lastModified<since){seen.set(file.name,v);warn('El PDF tiene una fecha anterior a la atención del folio. Verifícalo y usa «Adjuntar PDF».');continue}
      if(!file.size||file.size>8388608){warn('El archivo debe pesar entre 1 byte y 8 MB.');seen.set(file.name,v);continue}
      files.push({file,v});
    }
    if(turn!==epoch||assigned!==holder)return;
    for(const name of seen.keys())if(!names.has(name))seen.delete(name);
    if(files.length>(active()?.extra==='Tarjeta NSS'?2:1)){
      files.forEach(x=>seen.set(x.file.name,x.v));staged.clear();
      warn('Hay varios PDF nuevos. Ninguno se envió. Revisa el folio y elige el archivo manualmente.');return;
    }
    if(files.length===0){staged.clear();return}
    const stable=files.every(({file,v})=>staged.get(file.name)===v);
    staged.clear();
    if(!stable){for(const {file,v} of files)staged.set(file.name,v);return}
    if(assigned!==active()?.id||turn!==epoch)return;
    // Si el panel se ocupó durante la lectura, todavía no se inició el envío.
    const accepted=send(files.length===1?files[0].file:files.map(x=>x.file),assigned);
    if(accepted===false)return;
    for(const {file,v} of files)seen.set(file.name,v);
    await accepted;
   }finally{running=false}
 }
 return {choose,clear,tick,focus,connected:()=>!!folder,name:()=>folder?.name||''};
}

// El identificador aleatorio de la pestaña separa sesiones. En IndexedDB solo
// queda la referencia del directorio de cada puesto, nunca el token ni los PDF.
async function directoryStore(key,action,value){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('novyra-imss-carpetas',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('puestos');
  req.onerror=req.onblocked=()=>reject(Error('Almacenamiento local no disponible.'));
  req.onsuccess=()=>resolve(req.result);
 });
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('puestos',action==='get'?'readonly':'readwrite');
   const table=tx.objectStore('puestos');
   const request=action==='put'?table.put(value,key):table[action](key);
   tx.oncomplete=()=>resolve(request.result);
   tx.onabort=tx.onerror=()=>reject(Error('No se pudo guardar el vínculo.'));
  });
 }finally{db.close()}
}

export function enlaceCarpeta(watcher,notify){
 const sessionKey='nv_imss_carpeta';
 let key='',handle=null,version=0,busy=false,remembered=false;
 const granted=async dir=>!dir.queryPermission||await dir.queryPermission({mode:'read'})==='granted';
 function forget(){
  const old=key;
  ++version;busy=false;key='';handle=null;remembered=false;watcher.clear();
  sessionStorage.removeItem(sessionKey);
  if(old)directoryStore(old,'delete').catch(()=>{});
 }
 async function restore(expected){
  if(expected===key||!/^IMSS-[1234]$/.test(expected))return;
  if(key)forget();
  key=expected;
  const marker=sessionStorage.getItem(sessionKey);
  if(!marker)return;
  const turn=++version;busy=true;
  try{
   const saved=await directoryStore(key,'get');
   if(turn!==version||!saved||saved.marker!==marker)return;
   handle=saved.directory;remembered=true;
   if(await granted(handle)&&turn===version)await watcher.choose(handle,expected);
  }catch{if(turn===version){watcher.clear();handle=null;remembered=false}}
  finally{if(turn===version)busy=false}
 }
 async function toggle(expected){
  if(busy||expected!==key)return;
  if(watcher.connected()){forget();key=expected;notify();return}
  const turn=++version;busy=true;
  try{
   // La petición de permiso solo puede salir de una acción del asesor.
   let dir=handle;
   if(dir?.requestPermission){
    if(await dir.requestPermission({mode:'read'})!=='granted'){
     if(turn===version)forget();
     throw Error('Permiso sin conceder. Pulsa «Vincular carpeta» para elegirla de nuevo.');
    }
   }else dir=await window.showDirectoryPicker({mode:'read',id:'novyra-imss'});
   if(turn!==version)return;
   await watcher.choose(dir,expected);
   if(turn!==version||!watcher.connected())return;
   handle=dir;remembered=false;
   try{
    const marker=crypto.randomUUID();
    await directoryStore(key,'put',{marker,directory:dir});
    if(turn===version){sessionStorage.setItem(sessionKey,marker);remembered=true}
   }catch{ /* La carga de esta pestaña sigue funcionando sin almacenamiento. */ }
  }catch(e){
   if(turn===version&&e.name!=='AbortError'){forget();key=expected}
   if(e.name!=='AbortError')throw e;
  }finally{
   if(turn===version)busy=false;
   if(!key)key=expected;
   notify();
  }
 }
 async function check(){
  if(!handle||busy)return;
  const turn=version;busy=true;
  try{
   const ok=await granted(handle);
   if(turn!==version||ok===watcher.connected())return;
   if(ok)await watcher.choose(handle,key);
   else watcher.clear();
   if(turn===version)notify();
  }catch{if(turn===version)lost()}
  finally{if(turn===version)busy=false}
 }
 function lost(){
  const expected=key;
  forget();key=expected;notify();
 }
 return {restore,toggle,check,forget,lost,remembered:()=>remembered,canReconnect:()=>!!handle?.requestPermission};
}
