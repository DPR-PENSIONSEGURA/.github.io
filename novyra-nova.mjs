// Las llamadas con costo no usan la repetición entre servidores del portal.
export function createNovaClient({endpoint,token}){
  return async (path,body)=>{
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),path==='art'?195000:path.startsWith('art/')?45000:11000);
    try {
      const headers={Authorization:'Bearer '+await token()};
      if(body)headers['Content-Type']='application/json';
      const res=await fetch(endpoint+'/api/v1/dashboard/nova/'+path,{
        method:body?'POST':'GET',headers,signal:controller.signal,cache:'no-store',redirect:'error',
        body:body?JSON.stringify(body):undefined
      });
      const data=await res.json();
      if(!res.ok||!data.success)throw new Error(data.error_code||'SIN_RESPUESTA');
      return data;
    }finally{clearTimeout(timeout)}
  };
}
export async function iniciarNova(options){
  const api=createNovaClient(options);
  const config=await api('status');
  if(options.mismaSesion&&!options.mismaSesion())return;
  const work=[];
  if(config.chat||config.account)work.push(import('./novyra-ayuda.mjs?v=20261215c').then(({montarAyuda})=>
    (!options.mismaSesion||options.mismaSesion())&&montarAyuda({catalogo:options.catalogo,navegacion:options.navegacion,
      cuenta:config.account?async tipo=>{
        const res=await api('actividad/'+tipo);
        if(!options.mismaSesion()||!Array.isArray(res.items))throw Error('SIN_HISTORIAL');
        return res.items;
      }:null,
      alCambiarSesion:options.alCambiarSesion,
      nova:config.chat?{words:config.words,consultar:words=>api('chat',{words})}:null})));
  if(config.art)work.push(import('./novyra-estudio.mjs?v=20261215b').then(({montarEstudio})=>montarEstudio(api,config)));
  await Promise.all(work);
}
