'use strict';

const DAY = 86400000;
const cdmxDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit'
});

// Page by primary key so the REST row limit cannot truncate a busy day.
async function forEachPage(read, query, visit) {
  let cursor = '';
  for (;;) {
    const after = cursor ? '&id=gt.' + encodeURIComponent(cursor) : '';
    const rows = await read(query + '&order=id.asc&limit=1000' + after);
    if (!Array.isArray(rows)) throw new Error('Respuesta de actividad incompleta');
    if (!rows.length) return;
    for (const row of rows) visit(row);
    const next = rows[rows.length - 1].id;
    if (!next || next === cursor) throw new Error('Página de actividad incompleta');
    cursor = next;
  }
}

async function portalActivity(read, now = new Date()) {
  const until = now.toISOString();
  const today = cdmxDate.format(now) + 'T00:00:00.000-06:00';
  const thresholds = {
    last_15_minutes: now.getTime() - 900000,
    today: Date.parse(today),
    last_7_days: now.getTime() - 7 * DAY,
    last_30_days: now.getTime() - 30 * DAY
  };
  const latest = new Map();
  const applicants = new Set();
  const since = new Date(thresholds.last_30_days).toISOString();
  await Promise.all([
    forEachPage(read, 'asesores?select=id,firebase_uid,opened:raw_data->>ultima_conexion_panel&firebase_uid=not.is.null' +
      '&raw_data->>ultima_conexion_panel=gte.' + since + '&raw_data->>ultima_conexion_panel=lte.' + until,
      row => {
        const stamp = Date.parse(row.opened);
        if (row.firebase_uid && Number.isFinite(stamp)) latest.set(row.firebase_uid, Math.max(latest.get(row.firebase_uid) || 0, stamp));
      }),
    forEachPage(read, 'solicitudes?select=id,firebase_uid&firebase_uid=not.is.null&fecha=gte.' +
      new Date(thresholds.today).toISOString() + '&fecha=lte.' + until,
      row => { if (row.firebase_uid) applicants.add(row.firebase_uid); })
  ]);
  const opened = {};
  for (const [name, start] of Object.entries(thresholds)) {
    let count = 0;
    for (const stamp of latest.values()) if (stamp >= start && stamp <= now.getTime()) count++;
    opened[name] = count;
  }
  return { success: true, as_of: until, opened, requested_today: applicants.size };
}

module.exports = { portalActivity };
