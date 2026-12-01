const normalizar = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
const esSemanaNormal = s => ['SEMANAS COTIZADAS', 'SEMANAS COTIZADAS NORMAL'].includes(normalizar(s?.tipo));
const tieneArchivo = s => Boolean(String(s?.archivoFinal || s?.archivo_final || '').trim());
const tieneError = s => Boolean(s?.codigo_error || s?.reembolsado === true || Number(s?.monto_reembolsado) > 0 || /ERROR|FALLA|RECHAZ|CANCEL|VENCID|EXPIR|LIMITE DE CONSULTAS/.test(normalizar(s?.estatus)));
const curpSolicitud = s => normalizar(s?.curp || s?.detalles_extra?.curp);

export function puedeReintentarSemana(s) {
    return esSemanaNormal(s) && !tieneArchivo(s) && (tieneError(s) || s.finalizado === true)
        && /^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curpSolicitud(s));
}

export function haySemanaPendiente(s, solicitudes) {
    const curp = curpSolicitud(s);
    return solicitudes.some(row => esSemanaNormal(row) && curpSolicitud(row) === curp
        && row.finalizado !== true && !tieneArchivo(row) && !tieneError(row));
}

// Reuse the normal request form, its price confirmation and its send protections.
// Opening a retry only reads current state; it never changes balances or old requests.
export function crearReintentoSemanas({api, actualizarCatalogo, obtenerServicio, abrirFormulario,
    actualizarHistorial, ocupado = () => false, notificar = message => alert(message), documento = document}) {
    let preparando = false, solicitudActiva = '';

    function sincronizarBotones() {
        for (const button of documento.querySelectorAll('[data-reintento-id]')) {
            const active = preparando && button.dataset.reintentoId === solicitudActiva;
            button.disabled = preparando;
            button.setAttribute('aria-busy', String(active));
            button.querySelector('[data-reintento-texto]').textContent = active ? 'Preparando…' : 'Reintentar';
        }
    }

    async function abrir(id) {
        if (preparando) return;
        if (ocupado()) { notificar('Termina o cierra la solicitud que tienes abierta antes de reintentar.'); return; }
        preparando = true; solicitudActiva = String(id); sincronizarBotones();
        try {
            const data = await api('/api/v1/dashboard/requests', {method: 'GET'});
            if (!Array.isArray(data?.requests)) throw Error('No pudimos comprobar el estado de la solicitud. Actualiza e intenta de nuevo.');
            actualizarHistorial?.(data.requests); sincronizarBotones();
            const original = data.requests.find(row => String(row.id) === String(id));
            if (!puedeReintentarSemana(original)) throw Error('La solicitud cambió de estado. Revisa su resultado antes de volver a solicitarla.');
            if (haySemanaPendiente(original, data.requests)) throw Error('Ya tienes semanas cotizadas en proceso para esta CURP. Espera su resultado.');
            await actualizarCatalogo();
            const service = obtenerServicio();
            if (!service || service.pausado === true || !Number.isFinite(Number(service.precio)) || Number(service.precio) <= 0)
                throw Error('Las semanas cotizadas no están disponibles para reintento en este momento.');
            if (ocupado()) throw Error('Termina o cierra la solicitud que tienes abierta antes de reintentar.');
            await abrirFormulario({...original, curp: curpSolicitud(original)}, service);
        } catch (error) {
            notificar(error?.message || 'No pudimos preparar el reintento. No se envió ninguna solicitud.');
        } finally {
            preparando = false; solicitudActiva = ''; sincronizarBotones();
        }
    }

    function crearBoton(s) {
        const button = documento.createElement('button');
        button.type = 'button'; button.className = 'nv-retry-weeks';
        button.dataset.reintentoId = String(s.id);
        button.setAttribute('aria-label', 'Reintentar semanas cotizadas de ' + curpSolicitud(s));
        button.title = 'Revisar datos y confirmar una nueva solicitud de semanas cotizadas';
        const svg = documento.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true'); svg.classList.add('nv-retry-weeks__arrows');
        const arrows = documento.createElementNS('http://www.w3.org/2000/svg', 'path');
        arrows.setAttribute('d', 'M20 7v5h-5M4 17v-5h5M6.1 6.1A8 8 0 0 1 19 8l1 4M4 12l1 4a8 8 0 0 0 12.9 1.9');
        svg.append(arrows);
        const label = documento.createElement('span'); label.dataset.reintentoTexto = ''; label.textContent = 'Reintentar';
        button.append(svg, label); button.addEventListener('click', () => abrir(s.id));
        button.disabled = preparando; button.setAttribute('aria-busy', 'false');
        return button;
    }

    return {abrir, crearBoton};
}
