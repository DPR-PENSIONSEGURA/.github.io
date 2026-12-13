const amount = new Intl.NumberFormat('es-MX', {style:'currency', currency:'MXN'});
const count = new Intl.NumberFormat('es-MX');
const date = new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const labels = {done:'Entregado', pending:'En proceso', review:'Revisar envío', returned:'Reembolsado', renewed:'Nueva localización'};

export function instalarActividadRFC(api) {
  const panel = document.getElementById('actividadRFC');
  if (!panel) return;
  const button = panel.querySelector('button');
  const status = panel.querySelector('[role=status]');
  const fields = [...panel.querySelectorAll('[data-rfc-metric]')];
  const body = panel.querySelector('tbody');
  const details = panel.querySelector('details');
  panel.hidden = false;
  let busy = false;

  async function cargar() {
    if (busy || document.hidden || !panel.getClientRects().length) return;
    busy = button.disabled = true;
    status.textContent = 'Consultando entregas…';
    try {
      const data = await api('/api/v1/admin/panel/rfc-index');
      if (!data.success || !Array.isArray(data.recent) || !fields.every(el=>Number.isFinite(data[el.dataset.rfcMetric]))) throw Error();
      for (const field of fields) {
        const key = field.dataset.rfcMetric;
        field.textContent = (key==='saved'?amount:count).format(data[key]);
      }
      status.textContent = (data.enabled?'Reutilización activa':'Reutilización en pausa') +
        ' · ' + count.format(data.curps) + ' con CURP · ' + count.format(data.local) + ' localizaciones directas · ' +
        count.format(data.direct) + ' RFC verificables entregados' +
        (data.unpriced?' · '+count.format(data.unpriced)+' sin tarifa confirmada':'');
      body.replaceChildren();
      for (const row of data.recent) {
        const tr = document.createElement('tr');
        const values = [date.format(new Date(row.when)),row.folio,row.mode==='local'?'Localización de idCIF':'RFC verificable',labels[row.status]||'Revisar'];
        for (const text of values) {
          const td = document.createElement('td');
          td.className = 'border-t py-2 pr-4 text-slate-700';
          td.textContent = text;
          tr.append(td);
        }
        body.append(tr);
      }
      details.hidden = !data.recent.length;
    } catch {
      for (const field of fields) field.textContent = '—';
      details.hidden = true;
      status.textContent = 'No se pudieron consultar las entregas. Pulsa Actualizar para reintentar.';
    } finally {
      busy = button.disabled = false;
    }
  }
  button.addEventListener('click',cargar);
  cargar();
  return cargar;
}
