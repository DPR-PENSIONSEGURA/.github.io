const estilosAvisoDashboard = {
    info: { etiqueta: 'Aviso', lista: 'bg-blue-50 text-blue-800 border-blue-200' },
    promo: { etiqueta: 'Promoción', lista: 'bg-orange-50 text-orange-800 border-orange-200' },
    urgente: { etiqueta: 'Urgente', lista: 'bg-red-50 text-red-800 border-red-200' },
    mantenimiento: { etiqueta: 'Mantenimiento', lista: 'bg-amber-50 text-amber-800 border-amber-200' },
    success: { etiqueta: 'Disponible', lista: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
};
let avisosCintaDashboard = [];
let pausaCintaHover = false;
let pausaCintaFoco = false;
let controlesCintaAvisosInstalados = false;
let temporizadorResizeCinta = null;

function categoriaAvisoDashboard(tipo) {
    const valor = String(tipo || 'info').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/promo|oferta|descuento/.test(valor)) return 'promo';
    if (/urgent|crit|emergen/.test(valor)) return 'urgente';
    if (/manten|actualizacion|pausa|interrup/.test(valor)) return 'mantenimiento';
    if (/exito|correct|disponible|activo|success/.test(valor)) return 'success';
    return 'info';
}

function crearGrupoCintaAvisosDashboard(avisos, clon = false) {
    const grupo = document.createElement('div');
    grupo.className = 'notice-ribbon-group';
    grupo.setAttribute('aria-hidden', 'true');
    if (clon) grupo.dataset.clone = 'true';
    avisos.forEach(aviso => {
        const categoria = categoriaAvisoDashboard(aviso.tipo);
        const estilo = estilosAvisoDashboard[categoria];
        const titulo = String(aviso.titulo || '').trim();
        const mensaje = String(aviso.mensaje || '').trim();
        const textoCompleto = [titulo, mensaje].filter(Boolean).join(' · ') || estilo.etiqueta;
        const segmento = document.createElement('div');
        segmento.className = 'notice-ribbon-segment';
        segmento.dataset.category = categoria;
        segmento.title = textoCompleto;
        const etiqueta = document.createElement('span');
        etiqueta.className = 'notice-ribbon-tag';
        etiqueta.textContent = estilo.etiqueta;
        const texto = document.createElement('span');
        texto.className = 'notice-ribbon-copy';
        texto.textContent = textoCompleto;
        segmento.append(etiqueta, texto);
        grupo.append(segmento);
    });
    return grupo;
}

function renderizarCintaAvisosDashboard(avisos) {
    const principal = document.getElementById('avisoPrincipalDashboard');
    const track = document.getElementById('avisoCarouselTrack');
    const anuncioAccesible = document.getElementById('avisoRibbonAnnouncement');
    if (!principal || !track) return;
    avisosCintaDashboard = Array.isArray(avisos) ? avisos : [];
    track.replaceChildren();
    if (!avisosCintaDashboard.length) {
        principal.hidden = true;
        if (anuncioAccesible) anuncioAccesible.textContent = 'No hay avisos activos.';
        return;
    }

    const grupo = crearGrupoCintaAvisosDashboard(avisosCintaDashboard);
    track.append(grupo);
    track.append(crearGrupoCintaAvisosDashboard(avisosCintaDashboard, true));
    principal.hidden = false;
    if (anuncioAccesible) anuncioAccesible.textContent = `Hay ${avisosCintaDashboard.length} avisos activos. Selecciona Ver todos para leerlos completos.`;

    requestAnimationFrame(() => {
        if (!grupo.isConnected || principal.hidden) return;
        const anchoGrupo = grupo.getBoundingClientRect().width;
        const anchoVentana = principal.querySelector('.notice-ribbon-window')?.getBoundingClientRect().width || 0;
        if (!anchoGrupo) return;
        const copiasNecesarias = Math.max(1, Math.ceil(anchoVentana / anchoGrupo));
        for (let i = 1; i < copiasNecesarias; i++) track.append(crearGrupoCintaAvisosDashboard(avisosCintaDashboard, true));
        track.style.setProperty('--notice-ribbon-distance', `-${anchoGrupo}px`);
        track.style.setProperty('--notice-ribbon-duration', `${Math.max(22, Math.min(90, anchoGrupo / 42))}s`);
    });
}

function actualizarPausaCintaAvisosDashboard() {
    const principal = document.getElementById('avisoPrincipalDashboard');
    principal?.classList.toggle('notice-ribbon-paused', pausaCintaHover || pausaCintaFoco || document.hidden);
}

function instalarControlesCintaAvisosDashboard() {
    if (controlesCintaAvisosInstalados) return;
    const principal = document.getElementById('avisoPrincipalDashboard');
    if (principal) {
        principal.addEventListener('mouseenter', () => { pausaCintaHover = true; actualizarPausaCintaAvisosDashboard(); });
        principal.addEventListener('mouseleave', () => { pausaCintaHover = false; actualizarPausaCintaAvisosDashboard(); });
        principal.addEventListener('focusin', () => { pausaCintaFoco = true; actualizarPausaCintaAvisosDashboard(); });
        principal.addEventListener('focusout', event => {
            if (!principal.contains(event.relatedTarget)) {
                pausaCintaFoco = false;
                actualizarPausaCintaAvisosDashboard();
            }
        });
    }
    document.addEventListener('visibilitychange', actualizarPausaCintaAvisosDashboard);
    window.addEventListener('resize', () => {
        clearTimeout(temporizadorResizeCinta);
        temporizadorResizeCinta = setTimeout(() => renderizarCintaAvisosDashboard(avisosCintaDashboard), 160);
    });
    controlesCintaAvisosInstalados = true;
}

function crearAvisoVacioDashboard(mensaje) {
    const tarjeta = document.createElement('div');
    tarjeta.className = 'p-4 rounded-2xl bg-slate-50 border border-slate-200';
    const texto = document.createElement('p');
    texto.className = 'text-sm font-bold text-slate-500';
    texto.textContent = mensaje;
    tarjeta.append(texto);
    return tarjeta;
}

export async function cargarAvisosPortal(requestDashboardApi, onNotices = () => {}) {
    const cont = document.getElementById('listaAvisosDashboard');
    instalarControlesCintaAvisosDashboard();

    try {
        const data = await requestDashboardApi('/api/v1/dashboard/notices');
        const avisos = Array.isArray(data.notices) ? data.notices : [];
        onNotices(avisos);
        if (cont) cont.replaceChildren();
        if (!avisos.length) {
            renderizarCintaAvisosDashboard([]);
            if (cont) cont.append(crearAvisoVacioDashboard('No hay avisos activos por el momento.'));
            return;
        }

        renderizarCintaAvisosDashboard(avisos);

        avisos.forEach(aviso => {
            const categoria = categoriaAvisoDashboard(aviso.tipo);
            const estilo = estilosAvisoDashboard[categoria];
            const fechaBase = aviso.creado ? new Date(aviso.creado) : null;
            const fecha = fechaBase && !Number.isNaN(fechaBase.getTime()) ? fechaBase.toLocaleString('es-MX', {
                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
            }) : '';
            const tarjeta = document.createElement('article');
            tarjeta.className = `p-4 rounded-2xl border ${estilo.lista}`;
            const cabecera = document.createElement('div');
            cabecera.className = 'flex items-start justify-between gap-3 mb-2';
            const tipo = document.createElement('p');
            tipo.className = 'text-[9px] font-black uppercase tracking-widest';
            tipo.textContent = estilo.etiqueta;
            cabecera.append(tipo);
            if (aviso.fijado === true) {
                const fijado = document.createElement('span');
                fijado.className = 'text-[8px] font-black uppercase bg-white/70 px-2 py-1 rounded-full';
                fijado.textContent = 'Fijado';
                cabecera.append(fijado);
            }
            const titulo = document.createElement('p');
            titulo.className = 'text-sm font-black';
            titulo.textContent = String(aviso.titulo || estilo.etiqueta);
            const mensaje = document.createElement('p');
            mensaje.className = 'text-[12px] font-bold mt-1 leading-relaxed';
            mensaje.textContent = String(aviso.mensaje || '');
            const fechaTexto = document.createElement('p');
            fechaTexto.className = 'text-[9px] font-black opacity-50 uppercase mt-3';
            fechaTexto.textContent = fecha;
            tarjeta.append(cabecera, titulo, mensaje, fechaTexto);
            cont?.append(tarjeta);
        });
    } catch (error) {
        console.error('avisos', error);
        if (cont) {
            cont.replaceChildren();
            const tarjeta = document.createElement('div');
            tarjeta.className = 'p-4 rounded-2xl bg-red-50 border border-red-200';
            const titulo = document.createElement('p');
            titulo.className = 'text-sm font-black text-red-700';
            titulo.textContent = 'No se pudieron cargar los avisos publicados desde admin.';
            const detalle = document.createElement('p');
            detalle.className = 'text-[11px] font-bold text-red-500 mt-1';
            detalle.textContent = error?.message || 'Revisa el backend de avisos.';
            tarjeta.append(titulo, detalle);
            cont.append(tarjeta);
        }
    }
}
