export const CAMBIO_SEMANAS = Date.parse('2026-12-30T16:00:00-06:00');
const CAMBIO_28 = Date.parse('2026-12-28T00:00:00-06:00');
const ANTERIOR_SEMANAS = Date.parse('2026-12-17T00:00:00-06:00');
export function precioSemanas(ahora=Date.now()){return ahora>=CAMBIO_SEMANAS?17:ahora>=CAMBIO_28?19:ahora>=ANTERIOR_SEMANAS?20:22;}
export const esSemanaNormal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase() === 'SEMANAS COTIZADAS';
export function errorCurpPortal(value,now=Date.now()){
 const s=String(value??'').trim().toUpperCase();
 if(!/^[A-Z0-9]{18}$/.test(s))return 'Debe tener 18 caracteres, sin signos ni espacios.';
 if(!/^[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/.test(s))
  return 'El formato es incorrecto. Compara las letras y los números con la constancia de CURP.';
 if(!/^(AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)$/.test(s.slice(11,13)))
  return 'Revisa la clave de la entidad de nacimiento en la constancia de CURP.';
 const y=(/\d/.test(s[16])?1900:2000)+Number(s.slice(4,6)),m=Number(s.slice(6,8)),d=Number(s.slice(8,10));
 const date=new Date(Date.UTC(y,m-1,d));
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)
  return 'La fecha de nacimiento no existe. Revisa el año, mes y día de la CURP.';
 if(+date>now-6*3600000)return 'La fecha de nacimiento es futura. Revisa la fecha y el carácter 17.';
 const abc='0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
 let sum=0;
 for(let i=0;i<18;i++)sum+=abc.indexOf(s[i])*(18-i);
 return sum%10===0?'':'El dígito verificador no coincide. Compara los 18 caracteres con la constancia oficial. No cambies solo el último.';
}
export function curpValida(value){return !errorCurpPortal(value)}
export function leerCurpsSemanas(texto) {
    const text = String(texto || '').toUpperCase().trim();
    if (text.length > 12000) throw Error('El mensaje es demasiado largo. Envía como máximo 50 personas.');
    const parts = text.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    if (!parts.length) throw Error('Escribe al menos una CURP.');
    if (parts.length > 50) throw Error('Puedes enviar como máximo 50 personas por mensaje.');
    const seen = new Set();
    return parts.map((part, i) => {
        const error=errorCurpPortal(part); if(error) throw Error('Revisa la CURP ' + (i + 1) + '. '+error);
        if (seen.has(part)) throw Error('La CURP ' + part + ' está repetida. Incluye a cada persona una sola vez.');
        seen.add(part);
        return {curp: part};
    });
}
export function leerParesSemanas(texto) {
    const text = String(texto || '').toUpperCase().trim();
    if (text.length > 12000) throw Error('El mensaje es demasiado largo. Envía como máximo 50 personas.');
    // Mantener el orden de captura. Nunca agrupar las CURP y los NSS por separado.
    const parts = text.split(/[,;\s]+/).filter(Boolean).flatMap(part =>
        part.length === 29 && /^\d{11}$/.test(part.slice(18)) ? [part.slice(0,18),part.slice(18)] : [part]);
    if (!parts.length) throw Error('Escribe la CURP y el NSS de 11 dígitos.');
    if (parts.length > 100) throw Error('Puedes enviar como máximo 50 personas por mensaje.');
    const curps = new Set(), numeros = new Set(), items = [];
    for (let i = 0; i < parts.length; i += 2) {
        const curp = parts[i], nss = parts[i+1], persona = i / 2 + 1;
        const error=errorCurpPortal(curp); if(error) throw Error('Revisa la CURP de la persona ' + persona + '. '+error);
        if (!/^\d{11}$/.test(nss || '')) throw Error('Revisa el NSS de la persona ' + persona + '. Escribe 11 dígitos después de su CURP.');
        if (curps.has(curp)) throw Error('La CURP de la persona ' + persona + ' está repetida.');
        if (numeros.has(nss)) throw Error('El NSS de la persona ' + persona + ' ya aparece con otra CURP. Verifica los datos.');
        curps.add(curp); numeros.add(nss);
        items.push({curp, nss});
    }
    return items;
}
export function cotizarSemanas(items, {paquete = null, premium = 0} = {}) {
    let pack = Math.max(0, Number(paquete?.restantes || 0)), free = Math.max(0, Number(premium || 0));
    return items.map(item => {
        let benefit = '', paquete_id = null;
        if (pack > 0) { pack--; benefit = 'Paquete de semanas'; paquete_id = paquete.id; }
        else if (free > 0) { free--; benefit = 'Premium'; }
        const catalogo = precioSemanas();
        return {...item, paquete_id, beneficio: benefit, catalogo, cargo: benefit ? 0 : catalogo};
    });
}
