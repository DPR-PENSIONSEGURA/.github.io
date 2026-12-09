const number = new Intl.NumberFormat('es-MX');
const time = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'short'
});

export function instalarActividadPortal(api) {
  const panel = document.getElementById('actividadPortal');
  const status = panel.querySelector('[role="status"]');
  const refresh = panel.querySelector('button');
  const fields = [...panel.querySelectorAll('[data-activity]')];
  let busy = false;
  const visible = () => !document.hidden && panel.getClientRects().length > 0;

  async function cargar() {
    if (busy || !visible()) return;
    busy = true;
    refresh.disabled = true;
    status.textContent = 'Actualizando…';
    try {
      const data = await api('/api/v1/admin/panel/portal-activity');
      const values = { ...data.opened, requested_today: data.requested_today };
      const asOf = new Date(data.as_of);
      if (!data.success || !Number.isFinite(asOf.getTime()) || fields.some(el => {
        const n = values[el.dataset.activity];
        return !Number.isSafeInteger(n) || n < 0;
      })) throw new Error('Conteo incompleto');
      for (const el of fields) el.textContent = number.format(values[el.dataset.activity]);
      status.textContent = 'Actualizado el ' + time.format(asOf) + ' · Ciudad de México';
    } catch {
      for (const el of fields) el.textContent = '—';
      status.textContent = 'No se pudo consultar la actividad. Pulsa Actualizar para reintentar.';
    } finally {
      busy = false;
      refresh.disabled = false;
    }
  }

  refresh.addEventListener('click', cargar);
  document.addEventListener('visibilitychange', cargar);
  window.setInterval(cargar, 60000);
  cargar();
  return cargar;
}
