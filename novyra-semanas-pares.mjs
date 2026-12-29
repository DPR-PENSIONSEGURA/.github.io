export const CAMBIO_SEMANAS = Date.parse('2026-12-28T00:00:00-06:00');
const ANTERIOR_SEMANAS = Date.parse('2026-12-17T00:00:00-06:00');
export function precioSemanas(ahora=Date.now()){return ahora>=CAMBIO_SEMANAS?19:ahora>=ANTERIOR_SEMANAS?20:22;}
export const esSemanaNormal = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase() === 'SEMANAS COTIZADAS';
export function curpValida(value) {
    const s = String(value || '').toUpperCase();
    if (!/^[A-Z][AEIOUX][A-Z]{2}\d{6}[HM](?:AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/.test(s)) return false;
    const y = (/\d/.test(s[16]) ? 1900 : 2000) + Number(s.slice(4, 6)), m = Number(s.slice(6, 8)), d = Number(s.slice(8, 10)), date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
export function leerCurpsSemanas(texto) {
    const text = String(texto || '').toUpperCase().trim();
    if (text.length > 12000) throw Error('El mensaje es demasiado largo. Envía como máximo 50 personas.');
    const parts = text.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    if (!parts.length) throw Error('Escribe al menos una CURP.');
    if (parts.length > 50) throw Error('Puedes enviar como máximo 50 personas por mensaje.');
    const seen = new Set();
    return parts.map((part, i) => {
        if (!curpValida(part)) throw Error('Revisa la CURP ' + (i + 1) + '. Debe tener 18 caracteres.');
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
        part.length === 29 && curpValida(part.slice(0,18)) ? [part.slice(0,18),part.slice(18)] : [part]);
    if (!parts.length) throw Error('Escribe la CURP y el NSS de 11 dígitos.');
    if (parts.length > 100) throw Error('Puedes enviar como máximo 50 personas por mensaje.');
    const curps = new Set(), numeros = new Set(), items = [];
    for (let i = 0; i < parts.length; i += 2) {
        const curp = parts[i], nss = parts[i+1], persona = i / 2 + 1;
        if (!curpValida(curp)) throw Error('Revisa la CURP de la persona ' + persona + '. Debe tener 18 caracteres y formato válido.');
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
