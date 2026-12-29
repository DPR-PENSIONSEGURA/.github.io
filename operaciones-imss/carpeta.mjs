export function vigilar({active,send,warn}){
 let folder=null,epoch=0,running=false,seen=new Map(),staged=new Map(),holder='',since=0;
 const fingerprint=f=>[f.size,f.lastModified].join('-');
 function clear(){epoch++;folder=null;holder='';seen.clear();staged.clear()}
 async function choose(directory,expected){
   clear();
   if(!/^IMSS-[12]$/.test(expected)||directory.name.trim().toUpperCase().replace(/^IMSS[ -]+/,'IMSS-')!==expected)throw Error('Selecciona la carpeta de tu usuario. Puede llamarse '+expected+' o '+expected.replace('-',' ')+'.');
   const turn=epoch;
   for await(const h of directory.values()){
    if(h.kind==='file'&&/\.pdf$/i.test(h.name))seen.set(h.name,fingerprint(await h.getFile()));
   }
   if(turn!==epoch)return;
   folder=directory;focus();
   if(seen.size)warn('La carpeta ya tenía archivos. Para uno anterior usa «Adjuntar PDF». Los nuevos se leerán automáticamente.');
 }
 function focus(){
   holder=active()?.id||'';since=Date.now();staged.clear();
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
      names.add(file.name);
      if(seen.get(file.name)===v)continue;
      if(!assigned||active()?.id!==assigned){seen.set(file.name,v);continue}
      if(file.lastModified<since){seen.set(file.name,v);warn('El PDF tiene una fecha anterior a la atención del folio. Verifícalo y usa «Adjuntar PDF».');continue}
      if(!file.size||file.size>8388608){warn('El archivo debe pesar entre 1 byte y 8 MB.');seen.set(file.name,v);continue}
      files.push({file,v});
    }
    if(turn!==epoch||assigned!==holder)return;
    for(const name of seen.keys())if(!names.has(name))seen.delete(name);
    if(files.length>1){
      files.forEach(x=>seen.set(x.file.name,x.v));staged.clear();
      warn('Hay varios PDF nuevos. Ninguno se envió. Revisa el folio y elige el archivo manualmente.');return;
    }
    if(files.length===0){staged.clear();return}
    const {file,v}=files[0];
    if(staged.get(file.name)!==v){staged.set(file.name,v);return}
    seen.set(file.name,v);staged.clear();
    if(assigned===active()?.id&&turn===epoch)await send(file,assigned);
   }finally{running=false}
 }
 return {choose,clear,tick,focus,connected:()=>!!folder,name:()=>folder?.name||''};
}
