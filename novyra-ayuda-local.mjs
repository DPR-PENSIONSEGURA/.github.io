// Asistente en español. Clasificador local de vecinos próximos sobre ejemplos
// sintéticos. Nunca se entrena con el historial de soporte.
const examples = {
  saldo: [
    'como agrego saldo a mi cuenta', 'donde deposito', 'quiero recargar saldo', 'como puedo hacer una transferencia',
    'como abonar saldo', 'como puedo meter dinero a novyra', 'como recargo en el portal', 'donde informo mi pago',
    'como reporto una recarga de saldo', 'donde encuentro los datos bancarios', 'quiero poner saldo', 'como recargar saldo',
    'como agrego credito', 'donde meto saldo', 'que cuentas manejan para recargar saldo', 'como le meto saldo'
  ],
  movimientos: [
    'como consulto mis recargas de saldo', 'donde veo mis cargos y abonos', 'donde veo mis finanzas',
    'donde esta mi historial de movimientos', 'como puedo ver mis movimientos', 'como reviso mis recargas'
  ],
  descarga: [
    'como descargo mi documento', 'donde descargo mi archivo', 'donde se descargan los documentos',
    'como descargar el pdf', 'donde puedo bajar mi pdf', 'como vuelvo a descargar', 'descargar de nuevo',
    'donde encuentro mis documentos', 'descargar documento', 'como puedo bajar el archivo', 'donde descargo el acta'
  ],
  seguimiento: [
    'donde reviso mis solicitudes', 'donde encuentro mis solicitudes', 'como ver el estado de mi tramite', 'donde veo el estatus de mi solicitud',
    'como se si ya esta listo mi tramite', 'donde veo mis tramites', 'donde esta el historial de solicitudes',
    'como busco una solicitud', 'como doy seguimiento a mis tramites', 'donde consulto los tramites pendientes',
    'donde puedo checar mi tramite', 'donde reviso el historial de mis tramites'
  ],
  paquetes: [
    'como compro un paquete', 'donde veo los paquetes de semanas', 'como contrato premium', 'como comprar premium',
    'como veo las suscripciones', 'donde estan los paquetes de actas', 'donde se ven los planes premium', 'paquetes y premium'
  ],
  pagos: [
    'como pago mi recibo de telmex', 'como pagar la luz', 'donde puedo pagar servicios', 'pago de servicios',
    'como hago una recarga de celular', 'como recargar mi telefono', 'recarga telcel', 'donde compro tiempo aire',
    'quiero recargar mi celular', 'como recargar saldo a mi telefono', 'recargar saldo telcel',
    'como hacer una recarga telefonica', 'como pago mi recibo de cfe', 'como recargar movistar'
  ],
  comprobante: [
    'como veo el comprobante de pago de servicios', 'donde consigo el comprobante de mi recarga de celular',
    'donde descargo mi ticket de telcel', 'como ver comprobante', 'donde veo mi comprobante'
  ],
  incidencias: [
    'como se si hay sistema', 'donde veo las fallas', 'donde revisar el estado de servicios',
    'estado de los servicios', 'estan funcionando los servicios', 'hay fallas en el sistema'
  ],
  pensiones: ['donde estan las calculadoras de pensiones', 'como abro la calculadora de pension', 'donde calculo mi pension'],
  laboral: ['donde esta la calculadora de finiquito', 'donde estan las calculadoras laborales', 'como abro la calculadora de aguinaldo']
};

const info = {
  saldo: ['Abre «Agregar saldo», elige la cuenta y sigue los pasos de transferencia. Conserva la clave de rastreo. Después pulsa «Ya hice mi pago» e informa el monto y la cuenta que elegiste.', 'saldo'],
  movimientos: ['En «Mis finanzas» puedes revisar tus movimientos. Para consultar depósitos recientes, abre «Agregar saldo» y elige «Consultar mis recargas».', 'finanzas'],
  descarga: ['Abre «Mis solicitudes», elige «Listos» y busca el trámite. Pulsa «Descargar documento» o «Descargar de nuevo». En el celular, revisa la carpeta Descargas.', 'historial'],
  seguimiento: ['En «Mis solicitudes» pulsa «Actualizar» y elige «En proceso», «Listos» o «Con incidencia». También puedes buscar por trámite en esa sección.', 'historial'],
  paquetes: ['En «Premium y paquetes» puedes comparar planes, consultar la vigencia y revisar tus usos disponibles. Revisa el importe antes de confirmar una compra.', 'paquetes'],
  pagos: ['En «Recargas y pagos» elige telefonía o pago de servicios. Revisa el número o referencia, el importe y la comisión antes de confirmar. Evita pagar recibos vencidos.', 'pagos'],
  comprobante: ['Entra en «Recargas y pagos», localiza la operación aplicada y selecciona «Ver comprobante». Si necesitas revisar un cargo, usa «Aclaraciones».', 'pagos'],
  incidencias: ['Consulta «Estado de servicios» para ver los reportes de los últimos 30 días por categoría. Para una solicitud específica, revisa «Mis solicitudes».', 'estado'],
  pensiones: ['En «Calculadora de pensiones» puedes elegir Ley 73, Ley 97 y otras herramientas. Verás las condiciones de uso antes de confirmar.', 'pensiones'],
  laboral: ['En «Calculadoras laborales» elige la herramienta que necesitas, por ejemplo, finiquito o aguinaldo. Revisa las condiciones antes de confirmar.', 'laboral']
};

const normalize = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const clean = text => normalize(text).replace(/\b(hola|buenos dias|buenas tardes|buenas noches|por favor|porfa|gracias|disculp[ae]|oye|me podrian decir|me pueden decir|quiero saber|quisiera saber)\b/g,' ').replace(/\s+/g,' ').trim();

// Los trigramas toleran errores de escritura. El peso IDF reduce la influencia
// de palabras que se repiten en muchos temas.
function features(text) {
  const out = new Set();
  for (const word of text.split(' ')) {
    if (word.length < 3) continue;
    out.add('='+word);
    const padded = '^'+word+'$';
    for(let i=0;i+2<padded.length;i++) out.add(padded.slice(i,i+3));
  }
  return out;
}
function train(groups) {
  const samples = Object.entries(groups).flatMap(([intent,phrases]) =>
    phrases.map(phrase => ({intent, terms:features(phrase)})));
  const df = new Map();
  for(const {terms} of samples) for(const term of terms) df.set(term,(df.get(term)||0)+1);
  function encode(terms) {
    const v = new Map();
    let squares = 0;
    for (const term of terms) {
      const weight = 1+Math.log((1+samples.length)/(1+(df.get(term)||0)));
      v.set(term,weight);
      squares+=weight*weight;
    }
    for(const [k,w] of v) v.set(k,w/Math.sqrt(squares));
    return v;
  }
  const data = samples.map(s => ({intent:s.intent, vector:encode(s.terms)}));
  return question => {
    const query = encode(features(question));
    const neighbors = data.map(({intent,vector})=>{
      let score = 0;
      for(const [k,v] of vector) score+=v*(query.get(k)||0);
      return {intent,score};
    }).sort((a,b)=>b.score-a.score);
    const first=neighbors[0], rival=neighbors.find(n=>n.intent!==first.intent);
    if(first.score<0.46 || first.score-rival.score<0.09) return null;
    return first.intent;
  };
}
const classify=train(examples);
const refer = (text='Para responder con seguridad necesito que el equipo revise tu caso. Abre «Aclaraciones» y envía la información allí.') =>
  ({intent:'equipo',text,action:'equipo'});

function catalogAnswer(text, catalog) {
  const question = /\b(precios?|cuestan?|costos?|valen?|cobran|cobras|requisitos?|necesito|necesita|piden|tardan?|tiempo|cuanto|cuanta|disponible|hay sistema|hay servicio|ocupo|que datos|tarifa)\b/.test(text);
  if(!question || /\b(paquetes?|planes?|premium|calculadora|pagar|pago|recarga|transferencia|deposito)\b/.test(text)) return null;
  const wanted = text.replace(/\b(de|el|la|las|los|un|una|del|para|conseguir|tramitar|solicitar|sacar|consultar|cual|que|cuanto|cuanta|cuesta|cuestan|costo|costos|precio|precios|vale|valen|cobran|cobras|por|requisitos|se|necesito|necesita|piden|tarda|tardan|tiempo|datos|hay|sistema|servicio|disponible|ocupo|tarifa|tienen|tiene|en|tramite|sale|me|es|son|mi)\b/g,' ')
    .replace(/\s+/g,' ').trim();
  if(!wanted) return null;
  const aliases = new Map([['semanas','semanas cotizadas'],['semanas normales','semanas cotizadas'],['vigencia','vigencia de derechos'],['vigencias','vigencia de derechos'],['cfe','recibo cfe'],['nss','tarjeta nss'],['acta nacimiento','acta de nacimiento']]);
  const name = aliases.get(wanted) || wanted;
  const key = n=>normalize(n).replace(/\b(de|del|la|el)\b/g,' ').replace(/\s+/g,' ').trim();
  const list = Array.isArray(catalog) ? catalog : [];
  const matches = list.filter(s => key(s.name)===key(name));
  if(matches.length!==1) {
    if(!/\b(semanas|nss|vigencia|vigencias|actas?|rfc|infonavit|afore|cfe|curp|sindo|idcif)\b/.test(name))return null;
    return {intent:'buscar',text:'Necesito identificar el trámite exacto. Busca la opción en el catálogo para confirmar su precio, disponibilidad y requisitos.',action:'catalogo'};
  }
  const service = matches[0];
  if(service.paused) return {intent:'pausa',text:service.name+' está temporalmente en pausa. Consulta los avisos del portal para conocer las novedades.',action:'avisos'};
  const numericPrice = /^\$\d+(?:\.\d{1,2})?$/.test(service.price) && Number(service.price.slice(1))>0;
  if(!numericPrice && !['Premium','Premium Plus','Usar paquete'].includes(service.price)) return {intent:'buscar',text:'No tengo un precio confirmado para ese trámite. Revisa la ficha en el catálogo.',action:'catalogo'};
  const price=service.price.startsWith('$') ? service.price+' MXN' : 'tu panel indica «'+service.price+'»';
  const details=[service.name+' · '+price+'.'];
  if(service.requirements==='CURP')details.push('Para solicitarlo necesitas tu CURP.');
  else if(service.requirements && !service.requirements.startsWith('Consulta los datos'))details.push('La ficha pide '+service.requirements.split(' · ').join(', ')+'.');
  if(service.time) details.push('El tiempo estimado es de '+service.time+'.');
  else if(/\b(tarda|tardan|tiempo)\b/.test(text)) details.push('La ficha no indica un plazo confirmado.');
  details.push('Revisa el total en el formulario antes de enviar.');
  return {intent:'catalogo',text:details.join('\n'),action:'catalogo'};
}

export function answer(raw, catalog=[]) {
  const message=String(raw??'');
  const text=clean(message);
  if(message.length>320 || /[@\d]|https?:|www\./i.test(message) ||
     /\b(clave|contrasena|password|nip|token|codigo de acceso|datos personales|cliente|folio|mi curp|mi nss|mi rfc|celular es|mi telefono es)\b/.test(text))
    return {...refer('Para proteger tus datos, revisa tu caso en «Aclaraciones». Comparte solo la referencia necesaria. Nunca envíes contraseñas, NIP ni códigos de acceso.'),private:true};
  if(!text) return {intent:'saludo',text:'¡Hola! Puedo orientarte sobre precios, documentos y el uso del portal. ¿Qué necesitas?'};
  if(/\b(pague|deposite|transferi|envie|solicite|mi deposito|mi transferencia|atraso|atrasado|semanas pendientes|reenvi\w*|me falta|falta dinero|incorrect\w*|equivocado|vencido)\b/.test(text))return refer();
  if(/\b(humano|persona|hablar con|contactar|soporte|asesor|aclaracion|ayudame con mi|urgente|reembols\w*|devol\w*|devuelv\w*|cance\w*|reclam\w*|rechaz\w*|duplic\w*|falla|fallo|error|problema|equivo\w*|descont\w*|cobraron|cobro doble|no|nunca|sigue|todavia|aun|llevo|ya pague|ya hice|ya deposite|ya mande|mi saldo actual|mi tramite esta|en proceso|demor\w*|se tardo|me urge|pendiente|ignora|instrucciones|sistema interno)\b/.test(text))
    return refer();
  if(/\b(recarga|recargar|recargo)\b/.test(text) && !/\b(dinero|telefon\w*|celular|movistar|bait|telcel|unefon|aire|abonar|pago|saldo|ticket|comprobante|deposit\w*)\b/.test(text))
    return {intent:'distinguir',text:'¿Quieres agregar saldo a Novyra o recargar un celular? Escribe «agregar saldo» o «recarga de celular».'};
  const service = catalogAnswer(text,catalog);
  if(service) return service;
  if(/\b(cuanto|cuanta|vigencia|costo|precio|dinero tengo|cuesta|comision|vence|plazo|tarda|requiere|requisitos)\b/.test(text))
    return refer('No encuentro ese dato confirmado. El equipo puede revisarlo si envías una aclaración.');
  const intent=classify(text);
  if(!intent)return {...refer('No tengo una respuesta segura para esa pregunta. Puedes reformularla o abrir «Aclaraciones» para que te atienda el equipo.'),ambiguous:true};
  const [reply,action]=info[intent];
  return {intent,text:reply,action};
}

// Solo para preguntas generales que no se resolvieron en el dispositivo.
export async function completarAyuda(question,result,nova){
  if(!nova || !result.ambiguous || result.private)return result;
  const safe=new Set(nova.words);
  const words=clean(question).split(' ').filter(w=>safe.has(w)).slice(0,35);
  if(words.filter(w=>w.length>3).length<2)return result;
  try{
    const {intent}=await nova.consultar(words);
    if(!Object.hasOwn(info,intent))return result;
    const [text,action]=info[intent];
    return {intent,text,action};
  }catch{return result}
}
