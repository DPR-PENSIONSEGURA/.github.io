const { setGlobalOptions } = require("firebase-functions/v2/options");
const { onRequest } = require("firebase-functions/https");
const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const express = require("express");
const cors = require("cors");
const Busboy = require("busboy");
const crypto = require("crypto");
let cloudinaryClient = null;

setGlobalOptions({ maxInstances: 10 });

admin.initializeApp();

const db = admin.firestore();
const backupDb = getFirestore(admin.app(), "revert-saldos");
const FieldValue = admin.firestore.FieldValue;
const FieldPath = admin.firestore.FieldPath;

const app = express();

app.use(cors({ origin: true }));
app.use(express.json({ limit: "2mb" }));

const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const SUPABASE_SCHEMA = process.env.SUPABASE_SCHEMA || "api";

function assertSupabaseConfigured() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    const error = new Error("Supabase no esta configurado en el backend.");
    error.statusCode = 500;
    error.errorCode = "SUPABASE_NOT_CONFIGURED";
    throw error;
  }
}

async function supabaseRequest(path, options = {}) {
  assertSupabaseConfigured();

  let res = null;
  const timeoutMs = Number(options.timeoutMs || 12000);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const requestOptions = { ...options };
  delete requestOptions.timeoutMs;

  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      ...requestOptions,
      signal: requestOptions.signal || controller.signal,
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
        "Accept-Profile": SUPABASE_SCHEMA,
        "Content-Profile": SUPABASE_SCHEMA,
        ...(requestOptions.headers || {})
      }
    });
  } catch (error) {
    const mensaje = error.name === "AbortError"
      ? `Supabase tardo mas de ${Math.round(timeoutMs / 1000)} segundos en responder`
      : error.message;
    const requestError = new Error(`No se pudo conectar a Supabase: ${mensaje}`);
    requestError.statusCode = 500;
    requestError.errorCode = "SUPABASE_FETCH_FAILED";
    throw requestError;
  } finally {
    clearTimeout(timeout);
  }

  const text = await res.text();
  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch (error) {
    data = text || null;
  }

  if (!res.ok) {
    const error = new Error(`Supabase error ${res.status}: ${text}`);
    error.statusCode = 500;
    error.errorCode = "SUPABASE_REQUEST_FAILED";
    throw error;
  }

  return data;
}

async function supabaseRequestAll(path, options = {}) {
  const pageSize = Math.min(Math.max(Number(options.pageSize || 1000), 1), 1000);
  const maxRows = Math.min(Math.max(Number(options.maxRows || 20000), pageSize), 50000);
  const timeoutMs = Number(options.timeoutMs || 22000);
  const rows = [];
  const separator = path.includes("?") ? "&" : "?";

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const page = await supabaseRequest(
      `${path}${separator}limit=${pageSize}&offset=${offset}`,
      { timeoutMs }
    );
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  return rows;
}

function supabaseEq(value) {
  return encodeURIComponent(String(value || ""));
}

async function getSupabaseAsesorByUid(uid) {
  const rows = await supabaseRequest(
    `asesores?firebase_uid=eq.${supabaseEq(uid)}&select=id,firebase_uid,email,nombre,saldo_actual,activo,raw_data&limit=1`
  );

  return rows?.[0] || null;
}

function mapSupabaseSolicitud(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const fechaSolicitud = firstValidDateValue(
    row.fecha,
    row.fecha_creacion,
    raw.fecha,
    raw.fechaSolicitud,
    raw.fecha_solicitud,
    raw.fechaRegistro,
    raw.fecha_registro,
    raw.fechaCreacion,
    raw.fecha_creacion
  );
  const deliverySeconds = deliverySecondsForSolicitud(row);
  return {
    id: row.firebase_id || row.id,
    asesor_uid: row.firebase_uid,
    nombre_asesor: row.email || "",
    tipo: row.tipo || "",
    costo: Number(row.costo || 0),
    estatus: row.estatus || "",
    finalizado: row.finalizado === true,
    reembolsado: row.reembolsado === true,
    monto_reembolsado: Number(row.monto_reembolsado || 0),
    green_message_id: row.green_message_id || "",
    codigo_error: row.codigo_error || "",
    detalle_error: row.detalle_error || "",
    fecha_finalizacion: completionDateForSolicitud(row)?.toISOString() || null,
    tiempo_entrega_segundos: deliverySeconds,
    tiempo_entrega_texto: deliverySeconds === null ? "" : formatActualDeliveryTime(deliverySeconds),
    curp: row.curp || "",
    nss: row.nss || "",
    archivoFinal: resolveArchivoFinal(row),
    fecha: fechaSolicitud,
    fecha_creacion: fechaSolicitud,
    fechaSolicitud,
    detalles_extra: row.detalles_extra || {},
    cuestionario: row.cuestionario || {},
    descargado_cliente: raw.descargado_cliente === true
  };
}

function mapSupabaseAdminSolicitud(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const fechaSolicitud = firstValidDateValue(
    row.fecha,
    row.fecha_creacion,
    raw.fecha,
    raw.fechaSolicitud,
    raw.fecha_solicitud,
    raw.fechaRegistro,
    raw.fecha_registro,
    raw.fechaCreacion,
    raw.fecha_creacion,
    raw.ultima_actividad,
    raw.fecha_tomado
  );
  return {
    ...raw,
    id: row.firebase_id || row.id,
    supabase_id: row.id,
    firebase_id: row.firebase_id || "",
    asesor_uid: row.firebase_uid,
    firebase_uid: row.firebase_uid,
    nombre_asesor: row.email || raw.nombre_asesor || raw.email || "",
    email: row.email || raw.email || "",
    tipo: row.tipo || raw.tipo || "",
    costo: Number(row.costo || raw.costo || 0),
    estatus: row.estatus || raw.estatus || "",
    finalizado: row.finalizado === true || raw.finalizado === true,
    reembolsado: row.reembolsado === true || raw.reembolsado === true,
    monto_reembolsado: Number(row.monto_reembolsado || raw.monto_reembolsado || 0),
    green_message_id: row.green_message_id || raw.green_message_id || "",
    codigo_error: row.codigo_error || raw.codigo_error || "",
    detalle_error: row.detalle_error || raw.detalle_error || "",
    fecha_finalizacion: row.fecha_finalizacion || raw.fecha_finalizacion || null,
    curp: row.curp || raw.curp || "",
    nss: row.nss || raw.nss || "",
    archivoFinal: resolveArchivoFinal(row),
    fecha: fechaSolicitud,
    fecha_creacion: fechaSolicitud,
    fechaSolicitud,
    created_at: fechaSolicitud,
    fecha_terminado: firstValidDateValue(raw.fecha_terminado, raw.fechaTerminado, raw.fecha_finalizado),
    fecha_finalizado: firstValidDateValue(raw.fecha_finalizado, raw.fecha_terminado, raw.fechaTerminado),
    detalles_extra: row.detalles_extra || raw.detalles_extra || {},
    cuestionario: row.cuestionario || raw.cuestionario || {},
    origen: raw.origen || "Portal"
  };
}

function isMeaningfulAdminSolicitud(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const values = [
    row.tipo,
    row.email,
    row.curp,
    row.nss,
    raw.tipo,
    raw.email,
    raw.nombre_asesor,
    raw.nombre_cliente,
    raw.curp,
    raw.nss
  ];
  return values.some((value) => {
    const text = normalizeString(value);
    return text && text !== "N/A" && text !== "..." && text.toUpperCase() !== "S/N";
  });
}

function mapSupabaseRecharge(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  return {
    id: row.firebase_id || row.id,
    uid: row.firebase_uid || raw.uid || raw.asesor_uid || "",
    asesor_uid: row.firebase_uid || raw.asesor_uid || raw.uid || "",
    asesorEmail: row.email || raw.asesorEmail || raw.email || "",
    email: row.email || raw.email || raw.asesorEmail || "",
    monto: Number(row.monto || 0),
    rastreo: row.rastreo || raw.rastreo || "",
    comprobante: row.comprobante_url || raw.comprobante || raw.comprobante_url || "",
    estatus: row.estatus || raw.estatus || "pendiente",
  };
}

function isMeaningfulRecharge(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const monto = Number(row.monto || raw.monto || 0);
  const rastreo = normalizeString(row.rastreo || raw.rastreo).toUpperCase();
  const email = normalizeString(row.email || raw.email || raw.asesorEmail);
  const comprobante = normalizeString(row.comprobante_url || raw.comprobante || raw.comprobante_url);
  const hasReference = rastreo && rastreo !== "N/A" && rastreo !== "..." && rastreo !== "S/N";
  const hasOwner = email && email !== "N/A" && email !== "..." && email.toUpperCase() !== "S/N";
  return Number.isFinite(monto) && monto > 0 && (hasReference || hasOwner || comprobante);
}

function mapSupabaseChat(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  return {
    id: row.firebase_id || row.id,
    asesor_uid: row.firebase_uid,
    firebase_uid: row.firebase_uid,
    email: row.email || raw.email || "",
    remitente: row.remitente || row.email || "",
    texto: row.texto || "",
    respondido: row.respondido === true,
    fecha: row.fecha || raw.fecha || null,
    tipo: raw.tipo || "mensaje",
    servicio: raw.servicio || "",
    datos_servicio: raw.datos_servicio || "",
    nota_usuario: raw.nota_usuario || "",
    estado_aclaracion: raw.estado_aclaracion || (row.respondido === true ? "atendida" : "en_revision"),
    nota_admin: raw.nota_admin || "",
    fecha_respuesta: raw.fecha_respuesta || null,
  };
}

function mapSupabaseNotice(row) {
  const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const created = row.creado || row.fecha || row.created_at || raw.creado || raw.fecha || raw.created_at || null;
  return {
    id: row.firebase_id || row.id,
    supabase_id: row.id,
    firebase_id: row.firebase_id || "",
    titulo: row.titulo || raw.titulo || raw.title || "",
    mensaje: row.mensaje || row.texto || raw.mensaje || raw.texto || raw.message || "",
    tipo: row.tipo || raw.tipo || "info",
    activo: row.activo !== false && raw.activo !== false,
    fijado: row.fijado === true || raw.fijado === true,
    creado: created,
    creado_por: row.creado_por || raw.creado_por || "admin"
  };
}

function sortNotices(rows) {
  return (rows || []).map(mapSupabaseNotice).sort((a, b) => {
    const fixed = Number(b.fijado === true) - Number(a.fijado === true);
    if (fixed !== 0) return fixed;
    const fb = b.creado ? new Date(b.creado).getTime() : 0;
    const fa = a.creado ? new Date(a.creado).getTime() : 0;
    return fb - fa;
  });
}

async function updateSupabaseNoticeByAnyId(id, patch) {
  const encoded = supabaseEq(id);
  let rows = await supabaseRequest(`avisos?firebase_id=eq.${encoded}&select=*`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(patch),
    timeoutMs: 12000
  });
  if (!rows || rows.length === 0) {
    rows = await supabaseRequest(`avisos?id=eq.${encoded}&select=*`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
      timeoutMs: 12000
    });
  }
  return rows || [];
}

async function deleteSupabaseNoticeByAnyId(id) {
  const encoded = supabaseEq(id);
  let rows = await supabaseRequest(`avisos?firebase_id=eq.${encoded}&select=*`, {
    method: "DELETE",
    headers: { Prefer: "return=representation" },
    timeoutMs: 12000
  });
  if (!rows || rows.length === 0) {
    rows = await supabaseRequest(`avisos?id=eq.${encoded}&select=*`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
      timeoutMs: 12000
    });
  }
  return rows || [];
}
async function insertSupabaseMovimientoSaldo(row) {
  try {
    const movimiento = {
      firebase_uid: row.firebase_uid,
      email: row.email || "",
      tipo: row.tipo,
      monto: Number(row.monto || 0),
      saldo_antes: row.saldo_antes === null || row.saldo_antes === undefined ? null : Number(row.saldo_antes),
      saldo_despues: row.saldo_despues === null || row.saldo_despues === undefined ? null : Number(row.saldo_despues),
      descripcion: row.descripcion || "",
      referencia: row.referencia || row.referencia_id || "",
      origen: row.origen || "backend",
      fecha_movimiento: row.fecha_movimiento || new Date().toISOString(),
      raw_data: row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {}
    };
    await supabaseRequest("movimientos_saldo", {
      method: "POST",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify([movimiento])
    });
  } catch (error) {
    console.warn("No se pudo registrar movimiento de saldo en Supabase", {
      error: error.message,
      firebase_uid: row.firebase_uid,
      referencia_id: row.referencia_id
    });
  }
}

const BLOCKED_IPS = new Set([
  "2001:67c:2628:647:37:1300:0:86"
]);

app.use((req, res, next) => {
  const ip = getRequestIp(req);

  if (ip && BLOCKED_IPS.has(ip)) {
    return res.status(403).json({
      success: false,
      error_code: "IP_BLOCKED",
      message: "Acceso bloqueado por seguridad."
    });
  }

  return next();
});

const N8N_WEBHOOK_URL = "https://n8n.srv1567730.hstgr.cloud/webhook/Nueva_acta";

const SERVICE_MAP = {
  SEMANAS_COTIZADAS: "SEMANAS COTIZADAS",
  SEMANAS_DETALLADAS: "SEMANAS DETALLADAS",
  SEMANAS_SUBDELEGACION: "SEMANAS DE SUBDELEGACIÓN",

  SINDO_ULTIMO_RETIRO: "SINDO ULTIMO RETIRO",
  SINDO_ALFANUMERICO: "SINDO ALFANUMÉRICO",
  SINDO_SALARIO_PROMEDIO: "SINDO SALARIO PROMEDIO",
  SINDO_VIGENCIA: "SINDO VIGENCIA",
  SINDO_COMPLETO: "SINDO COMPLETO",

  TARJETA_NSS: "Tarjeta NSS",
  VIGENCIA_DERECHOS: "Vigencia de Derechos",
  INCAPACIDAD: "Incapacidad",
  RECETAS: "Recetas",
  INSCRIPCION_MODALIDAD_10: "Inscripción Modalidad 10",
  ALTA_MENSUAL: "Alta Mensual",
  ALTA_DESEMPLEO_LINEA_CAPTURA: "Alta Para Desempleo con linea de captura",
  ALTA_DESEMPLEO_APORTACIONES: "Alta para Desempleo con aportaciones",

  RFC_CLON: "RFC Clon",
  RFC_VERIFICABLE: "RFC Verificable",
  RFC_IDCIF: "RFC con IDCIF",
  RFC_ORIGINAL: "RFC Original",
  LOCALIZACION_IDCIF: "Localización de IDcif",

  BURO_CREDITO: "Buró de Crédito",
  CURP: "CURP",
  RECIBO_CFE: "Recibo CFE",
  ACTA_NACIMIENTO: "Acta de Nacimiento",
  ACTA_MATRIMONIO: "Acta de Matrimonio",
  ACTA_DIVORCIO: "Acta de Divorcio",
  ACTA_DEFUNCION: "Acta de Defunción",
  ACTA_NACIMIENTO_FOLIO: "Acta de Nacimiento con Folio",
  ACTA_MATRIMONIO_FOLIO: "Acta de Matrimonio con Folio",
  ACTA_DIVORCIO_FOLIO: "Acta de Divorcio con Folio",
  ACTA_DEFUNCION_FOLIO: "Acta de Defunción con Folio",

  LOCALIZACION_CONTRASENA_INFONAVIT: "Localización de Contraseña",
  RESETEO_INFONAVIT: "Reseteo Cuenta",
  PRECALIFICACION_MEJORAVIT: "Precalificación Mejoravit",
  PRECALIFICACION_LINEA_II: "Precalificación Linea II",
  CREAR_CUENTA_INFONAVIT: "CREAR CUENTA EN MI CUENTAINFONAVIT",
  HISTORICO_INFONAVIT: "Histórico Infonavit",

  REGISTRO_AFORE_DISTANCIA: "Registro a Distancia",
  RETIRO_DESEMPLEO_AFORE: "Retiro Desempleo a Distancia",
  CAMBIO_CONTRASENA_AFORE: "Cambiar Contraseña AFORE Web",
  ESTADO_CUENTA_AFORE_AZTECA: "Estado de cuenta AFORE - Azteca",
  ESTADO_CUENTA_AFORE_COPPEL: "Estado de cuenta AFORE - Coppel",
  ESTADO_CUENTA_AFORE_PROFUTURO: "Estado de cuenta AFORE - Profuturo",
  ESTADO_CUENTA_AFORE_INVERCAP: "Estado de cuenta AFORE - Invercap",
  ESTADO_CUENTA_AFORE_SURA: "Estado de cuenta AFORE - Sura",
  ESTADO_CUENTA_AFORE_BANORTE: "Estado de cuenta AFORE - Banorte",
  ESTADO_CUENTA_AFORE_PRINCIPAL: "Estado de cuenta AFORE - Principal",
  ESTADO_CUENTA_AFORE_BANAMEX: "Estado de cuenta AFORE - Banamex",
  CITA_AFORE_INVERCAP: "Cita Invercap",
  CITA_AFORE_BANAMEX: "Cita Banamex",
  CITA_AFORE_COPPEL: "Cita Coppel",

  ANALISIS_RAPIDO_PENSION: "Análisis rápido de pensión",
  ANALISIS_DETALLADO_PENSION: "Análisis Detallado de pensión",

  // Alias legacy temporales para no romper integraciones anteriores.
  VIGENCIA: "Vigencia de Derechos",
  ALTA_DESEMPLEO: "Alta para Desempleo con aportaciones",
  RETIRO: "Retiro Desempleo a Distancia",
  CONTRASENA: "Cambiar Contraseña AFORE Web",
  REGISTRO: "Registro a Distancia"
};

const LEGACY_SERVICE_NAMES = {
  SEMANAS_COTIZADAS: ["SEMANAS"],
  SEMANAS_SUBDELEGACION: ["SEMANAS SUBDELEGACION"],
  SINDO_ULTIMO_RETIRO: ["SINDO ULT RET"],
  SINDO_ALFANUMERICO: ["SINDO ALFANUMERICO"],
  TARJETA_NSS: ["TARJETA NSS"],
  VIGENCIA_DERECHOS: ["VIGENCIA DERECHOS"],
  INSCRIPCION_MODALIDAD_10: ["INSCRIPCION MODALIDAD 10"],
  ALTA_MENSUAL: ["ALTA MENSUAL"],
  ALTA_DESEMPLEO_LINEA_CAPTURA: ["ALTA DESEMPLEO LINEA CAPTURA"],
  ALTA_DESEMPLEO_APORTACIONES: ["ALTA DESEMPLEO APORTACIONES"],
  RFC_CLON: ["CLON RFC"],
  RFC_VERIFICABLE: ["RFC VER"],
  RFC_IDCIF: ["RFC IDCIF"],
  RFC_ORIGINAL: ["RFC ORIGINAL"],
  LOCALIZACION_IDCIF: ["LOCALIZACION IDCIF"],
  BURO_CREDITO: ["DPR BURÓ DE CREDITO"],
  ACTA_NACIMIENTO: ["ACTA"],
  ACTA_MATRIMONIO: ["ACTA MATRIMONIO"],
  ACTA_DIVORCIO: ["ACTA DIVORCIO"],
  ACTA_DEFUNCION: ["ACTA DEFUNCION"],
  ACTA_NACIMIENTO_FOLIO: ["ACTA NACIMIENTO CON FOLIO"],
  ACTA_MATRIMONIO_FOLIO: ["ACTA MATRIMONIO CON FOLIO"],
  ACTA_DIVORCIO_FOLIO: ["ACTA DIVORCIO CON FOLIO"],
  ACTA_DEFUNCION_FOLIO: ["ACTA DEFUNCION CON FOLIO"],
  LOCALIZACION_CONTRASENA_INFONAVIT: ["LOCALIZACION CONTRASENA INFONAVIT"],
  RESETEO_INFONAVIT: ["RESETEO INFONAVIT"],
  PRECALIFICACION_MEJORAVIT: ["PRECALIFICACION MEJORAVIT"],
  PRECALIFICACION_LINEA_II: ["PRECALIFICACION LINEA II"],
  CREAR_CUENTA_INFONAVIT: ["CREAR CUENTA INFONAVIT"],
  HISTORICO_INFONAVIT: ["HISTORICO INFONAVIT"],
  REGISTRO_AFORE_DISTANCIA: ["REGISTRO AFORE DISTANCIA"],
  RETIRO_DESEMPLEO_AFORE: ["RETIRO DESEMPLEO AFORE"],
  CAMBIO_CONTRASENA_AFORE: ["CAMBIO CONTRASENA AFORE"],
  ESTADO_CUENTA_AFORE_AZTECA: ["ESTADO CUENTA AFORE AZTECA"],
  ESTADO_CUENTA_AFORE_COPPEL: ["ESTADO CUENTA AFORE COPPEL"],
  ESTADO_CUENTA_AFORE_PROFUTURO: ["ESTADO CUENTA AFORE PROFUTURO"],
  ESTADO_CUENTA_AFORE_INVERCAP: ["ESTADO CUENTA AFORE INVERCAP"],
  ESTADO_CUENTA_AFORE_SURA: ["ESTADO CUENTA AFORE SURA"],
  ESTADO_CUENTA_AFORE_BANORTE: ["ESTADO CUENTA AFORE BANORTE"],
  ESTADO_CUENTA_AFORE_PRINCIPAL: ["ESTADO CUENTA AFORE PRINCIPAL"],
  ESTADO_CUENTA_AFORE_BANAMEX: ["ESTADO CUENTA AFORE BANAMEX"],
  CITA_AFORE_INVERCAP: ["CITA INVERCAP"],
  CITA_AFORE_BANAMEX: ["CITA BANAMEX"],
  CITA_AFORE_COPPEL: ["CITA COPPEL"],
  ANALISIS_RAPIDO_PENSION: ["ANALISIS RAPIDO PENSION"],
  ANALISIS_DETALLADO_PENSION: ["ANALISIS DETALLADO PENSION"],
  VIGENCIA: ["VIGENCIA DERECHOS"],
  ALTA_DESEMPLEO: ["ALTA DESEMPLEO APORTACIONES"],
  RETIRO: ["RETIRO DESEMPLEO AFORE"],
  CONTRASENA: ["CAMBIO CONTRASENA AFORE"],
  REGISTRO: ["REGISTRO AFORE DISTANCIA"]
};

const EXTRA_DEFAULTS = {
  referencia_externa: "N/A",
  nombre_cliente: "N/A",
  rfc: "N/A",
  idcif: "N/A",
  pass: "N/A",
  pass_nueva: "N/A",
  tipo_retiro_desempleo: "N/A",
  num_servicio: "N/A",
  fecha: "N/A",
  preferencia_fecha_cita: "N/A",
  fecha_cita_afore: "N/A",
  motivo_cita: "N/A",
  calle: "N/A",
  numero_exterior: "N/A",
  numero_interior: "N/A",
  colonia: "N/A",
  municipio: "N/A",
  estado: "N/A",
  cp: "N/A",
  ocupacion: "N/A",
  salario_mensual: "N/A",
  periodicidad_pago: "N/A",
  afore_tipo: "N/A",
  turno: "N/A",
  delegacion: "N/A",
  clinica: "N/A",
  consultorio: "N/A",
  patron: "N/A",
  puesto: "N/A",
  dias_incapacidad: "N/A",
  telefono: "N/A",
  telefono_contacto: "N/A",
  correo: "N/A",
  nota: "N/A",
  dia: "N/A",
  mes: "N/A",
  anio: "N/A",
  nivel_educativo: "N/A",
  promedio: "N/A",
  escuela: "N/A",
  direccion: "N/A",
  vacuna_covid: "N/A"
};

const DASHBOARD_SERVICE_PRICES = {
  get "SEMANAS COTIZADAS"(){return Date.now()>=Date.parse('2026-12-30T16:00:00-06:00')?17:Date.now()>=Date.parse('2026-12-28T00:00:00-06:00')?19:Date.now()>=Date.parse('2026-12-17T00:00:00-06:00')?20:22;},
  "SEMANAS DETALLADAS": 25,
  "SEMANAS DE SUBDELEGACION": 30,
  "SINDO ULTIMO RETIRO": 45,
  "SINDO ALFANUMERICO": 55,
  "SINDO COMPLETO": 190,
  "SINDO SALARIO PROMEDIO": 95,
  "SINDO VIGENCIA": 95,
  "TARJETA NSS": 15,
  "DESCARGA DE CARTILLA": 20,
  "VIGENCIA DE DERECHOS": 15,
  "INCAPACIDAD": 15,
  "RECETAS": 15,
  "INSCRIPCION MODALIDAD 10": 200,
  "ALTA MENSUAL": 480,
  "ALTA PARA DESEMPLEO CON LINEA DE CAPTURA": 200,
  "ALTA PARA DESEMPLEO CON APORTACIONES": 650,
  "RFC CLON": 15,
  "RFC VERIFICABLE": 95,
  "RFC CON IDCIF": 20,
  "RFC ORIGINAL": 180,
  "LOCALIZACION DE IDCIF": 60,
  "BURO DE CREDITO": 170,
  "CURP": 4,
  "RECIBO CFE": 10,
  "ACTA DE NACIMIENTO": 11,
  "ACTA DE MATRIMONIO": 11,
  "ACTA DE DIVORCIO": 11,
  "ACTA DE DEFUNCION": 11,
  "ACTA DE NACIMIENTO CON FOLIO": 15,
  "ACTA DE MATRIMONIO CON FOLIO": 15,
  "ACTA DE DIVORCIO CON FOLIO": 15,
  "ACTA DE DEFUNCION CON FOLIO": 15,
  "CERTIFICADO INEA": 30,
  "CERTIFICADO COVID": 20,
  "LOCALIZACION DE CONTRASENA": 90,
  "RESETEO CUENTA": 220,
  "PRECALIFICACION MEJORAVIT": 50,
  "PRECALIFICACION LINEA II": 80,
  "CREAR CUENTA EN MI CUENTAINFONAVIT": 100,
  "HISTORICO INFONAVIT": 100,
  "ESTADO DE CUENTA AFORE": 500,
  "LOCALIZAR CONTRASENA": 70,
  "RESUMEN DE SALDOS": 170,
  "LOCALIZA TU AFORE": 29,
  "CITA INVERCAP": 250,
  "CITA BANAMEX": 250,
  "CITA COPPEL": 250,
  "ANALISIS RAPIDO DE PENSION": 200,
  "ANALISIS DETALLADO DE PENSION": 3000,
  "AZTECA": 500,
  "COPPEL": 500,
  "INVERCAP": 1400,
  "SURA": 800,
  "BANORTE": 500,
  "PRINCIPAL": 500,
  "BANAMEX": 1200
};

const DASHBOARD_AFORE_OPTIONS = [
  { nombre: "Azteca", precio: 0 },
  { nombre: "Coppel", precio: 0 },
  { nombre: "Invercap", precio: 0 },
  { nombre: "SURA", precio: 0 },
  { nombre: "BANORTE", precio: 0 },
  { nombre: "Principal", precio: 0 },
  { nombre: "Banamex", precio: 0 }
];

const DASHBOARD_PREMIUM_PLANS = {
  premium: {
    key: "premium",
    nombre: "Premium mensual",
    precio: 800,
    solicitudes_limite: 20,
    infonavit_limite: 20,
    rfc_gratis_limite: 0
  },
  premium_plus: {
    key: "premium_plus",
    nombre: "Premium Plus",
    precio: 1500,
    solicitudes_limite: 40,
    infonavit_limite: 40,
    rfc_gratis_limite: 30
  }
};

const DASHBOARD_SERVICE_CATALOG = {
  IMSS: [
    { nombre: "SEMANAS COTIZADAS", precio: 0, curp: true },
    { nombre: "SEMANAS DETALLADAS", precio: 0, nss: true, curp: true },
    { nombre: "SEMANAS DE SUBDELEGACIÓN", precio: 0, curp: true, destacadoAmarillo: true, tiempoEstimado: "45 minutos", pausado: true, estadoServicio: "SERVICIO NO DISPONIBLE" },
    { nombre: "SINDO ULTIMO RETIRO", precio: 0, nss: true },
    { nombre: "SINDO ALFANUMERICO", precio: 0, nss: true, pideNombre: true, curp: true },
    { nombre: "SINDO COMPLETO", precio: 0, nss: true },
    { nombre: "SINDO SALARIO PROMEDIO", precio: 0, nss: true },
    { nombre: "SINDO VIGENCIA", precio: 0, nss: true },
    { nombre: "Tarjeta NSS", precio: 0, curp: true },
    { nombre: "Descarga de Cartilla", precio: 0, pideNombre: true, curp: true, nss: true },
    { nombre: "Vigencia de Derechos", precio: 0, curp: true },
    { nombre: "Incapacidad", precio: 0, curp: true, nss: true, pideNombre: true, pideTurno: true, pideDelegacion: true, pideClinica: true, pideConsultorio: true, pideFecha: true, pidePatron: true, pidePuesto: true, pideDiasIncapacidad: true },
    { nombre: "Recetas", precio: 0, curp: true, nss: true, pideNombre: true, pideDelegacion: true, pideClinica: true, pideConsultorio: true, pideFecha: true },
    { nombre: "Inscripcion Modalidad 10", precio: 0, nss: true, rfc: true, pideNombre: true, pideCalle: true, pideColonia: true, pideMunicipio: true, pideEstado: true, pideCP: true, pideTel: true, pideCorreo: true, pideOcupacion: true, pideSalarioMensual: true, pidePeriodicidadPago: true, notaLineaCaptura: true },
    { nombre: "Alta Mensual", precio: 0, nss: true, curp: true, pideNombre: true },
    { nombre: "Alta Para Desempleo con linea de captura", precio: 0, nss: true, curp: true, pideNombre: true },
    { nombre: "Alta para Desempleo con aportaciones", precio: 0, nss: true, curp: true, pideNombre: true }
  ],
  SAT: [
    { nombre: "RFC Clon", precio: 0, curp: true },
    { nombre: "RFC Verificable", precio: 0, curp: true },
    { nombre: "RFC con IDCIF", precio: 0, rfc: true, idcif: true },
    { nombre: "RFC Original", precio: 0, curp: true },
    { nombre: "Localizacion de IDcif", precio: 0, rfc: true }
  ],
  DOC: [
    { nombre: "Buro de Credito", precio: 0, curp: true, pideIneFrente: true },
    { nombre: "CURP", precio: 0, curp: true },
    { nombre: "Recibo CFE", precio: 0, pideNumServicio: true },
    { nombre: "Certificado INEA", precio: 0, pideNombre: true, curp: true, pideDia: true, pideMes: true, pideAnio: true, pideNivelEducativo: true, pidePromedio: true, pideEstado: true },
    { nombre: "Certificado COVID", precio: 0, pideNombre: true, curp: true, pideVacunaCovid: true }
  ],
  ACTAS: [
    { nombre: "Acta de Nacimiento", precio: 0, curp: true },
    { nombre: "Acta de Matrimonio", precio: 0, curp: true },
    { nombre: "Acta de Divorcio", precio: 0, curp: true },
    { nombre: "Acta de Defuncion", precio: 0, curp: true }
  ],
  ACTAS_FOLIO: [
    { nombre: "Acta de Nacimiento con Folio", precio: 0, curp: true },
    { nombre: "Acta de Matrimonio con Folio", precio: 0, curp: true },
    { nombre: "Acta de Divorcio con Folio", precio: 0, curp: true },
    { nombre: "Acta de Defuncion con Folio", precio: 0, curp: true }
  ],
  INF: [
    { nombre: "Localizacion de Contrasena", precio: 0, nss: true, pideFecha: true },
    { nombre: "Reseteo Cuenta", precio: 0, nss: true, pideFecha: true },
    { nombre: "Precalificacion Mejoravit", precio: 0, nss: true, pideFecha: true },
    { nombre: "Precalificacion Linea II", precio: 0, nss: true, pideFecha: true },
    { nombre: "CREAR CUENTA EN MI CUENTAINFONAVIT", precio: 0, curp: true, nss: true, pideFecha: true, pideTelContacto: true, pideCorreo: true, pideNota: true, rfc: true },
    { nombre: "Historico Infonavit", precio: 0, nss: true, pideFecha: true }
  ],
  AFORE: [
    { nombre: "Estado de cuenta AFORE", precio: 0, pideNombre: true, nss: true, curp: true, pideAforeTipo: true },
    { nombre: "Localizar Contraseña", precio: 0, curp: true, extraMsg: "El usuario debe estar registrado en AFORE Móvil o AFORE Web." },
    { nombre: "Resumen de Saldos", precio: 0, curp: true, extraMsg: "Si el cliente no cuenta con registro en AFORE Móvil o AFORE Web, se dará una contraseña genérica." },
    { nombre: "Localiza tu AFORE", precio: 0, curp: true }
  ],
  CITAS_AFORE: [
    { nombre: "Cita Invercap", precio: 0, pideNombre: true, curp: true, nss: true, pideCitaAfore: true, pideMotivoCita: true, pideCalle: true, pideNumeroExterior: true, pideNumeroInterior: true, pideColonia: true, pideMunicipio: true, pideEstado: true, pideCP: true },
    { nombre: "Cita Banamex", precio: 0, pideNombre: true, curp: true, nss: true, pideCitaAfore: true, pideMotivoCita: true, pideCalle: true, pideNumeroExterior: true, pideNumeroInterior: true, pideColonia: true, pideMunicipio: true, pideEstado: true, pideCP: true },
    { nombre: "Cita Coppel", precio: 0, pideNombre: true, curp: true, nss: true, pideCitaAfore: true, pideMotivoCita: true, pideCalle: true, pideNumeroExterior: true, pideNumeroInterior: true, pideColonia: true, pideMunicipio: true, pideEstado: true, pideCP: true }
  ],
  PENSIONES: [
    { nombre: "Analisis rapido de pension", precio: 0, curp: true, nss: true },
    { nombre: "Analisis Detallado de pension", precio: 0, pideCuestionarioPension: true }
  ]
};

function normalizeDateValue(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number") {
    const d = new Date(value > 9999999999 ? value : value * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toUpperCase() === "N/A") return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === "object") {
    if (typeof value.toDate === "function") {
      const d = value.toDate();
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const seconds = value.seconds ?? value._seconds;
    if (seconds !== undefined) {
      const nanos = value.nanoseconds ?? value._nanoseconds ?? 0;
      const d = new Date((Number(seconds) * 1000) + Math.floor(Number(nanos) / 1000000));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    for (const key of ["date", "iso", "value"]) {
      const normalized = normalizeDateValue(value[key]);
      if (normalized) return normalized;
    }
  }
  return null;
}

function firstValidDateValue(...values) {
  for (const value of values) {
    const normalized = normalizeDateValue(value);
    if (normalized) return normalized;
  }
  return null;
}
function normalizeString(value) {
  return String(value || "").trim();
}

function getRequestIp(req) {
  return (
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.ip ||
    null
  );
}

async function authenticateFirebaseUser(req) {
  const authHeader = req.headers["authorization"] || "";
  const idToken = authHeader.replace(/^Bearer\s+/i, "");

  if (!idToken) {
    const error = new Error("Falta token de sesión.");
    error.statusCode = 401;
    error.errorCode = "FIREBASE_TOKEN_REQUIRED";
    throw error;
  }

  let decoded = null;

  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch (error) {
    const authError = new Error("Token de sesión inválido.");
    authError.statusCode = 401;
    authError.errorCode = "INVALID_FIREBASE_TOKEN";
    throw authError;
  }

  const asesorUid = decoded.uid;
  const asesorRef = db.collection("asesores").doc(asesorUid);
  const asesorSnap = await asesorRef.get();

  if (!asesorSnap.exists) {
    const error = new Error("No existe el asesor autenticado.");
    error.statusCode = 404;
    error.errorCode = "ASESOR_NOT_FOUND";
    throw error;
  }

  return {
    uid: asesorUid,
    email: decoded.email || "",
    asesorRef,
    asesor: {
      id: asesorSnap.id,
      ...asesorSnap.data()
    }
  };
}

async function authenticateFirebaseUserToken(req) {
  const authHeader = req.headers["authorization"] || "";
  const idToken = authHeader.replace(/^Bearer\s+/i, "");

  if (!idToken) {
    const error = new Error("Falta token de sesion.");
    error.statusCode = 401;
    error.errorCode = "FIREBASE_TOKEN_REQUIRED";
    throw error;
  }

  try {
    return await admin.auth().verifyIdToken(idToken);
  } catch (error) {
    const authError = new Error("Token de sesion invalido.");
    authError.statusCode = 401;
    authError.errorCode = "INVALID_FIREBASE_TOKEN";
    throw authError;
  }
}

async function authenticateDashboardUser(req) {
  const authHeader = req.headers["authorization"] || "";
  const idToken = authHeader.replace(/^Bearer\s+/i, "");

  if (!idToken) {
    const error = new Error("Falta token de sesion.");
    error.statusCode = 401;
    error.errorCode = "FIREBASE_TOKEN_REQUIRED";
    throw error;
  }

  let decoded = null;

  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch (error) {
    const authError = new Error("Token de sesion invalido.");
    authError.statusCode = 401;
    authError.errorCode = "INVALID_FIREBASE_TOKEN";
    throw authError;
  }

  const asesorUid = decoded.uid;
  const email = decoded.email || "";
  const displayName = decoded.name || (email ? email.split("@")[0] : "Usuario");

  let asesor = await getSupabaseAsesorByUid(asesorUid);

  if (!asesor) {
    const inserted = await supabaseRequest("asesores?on_conflict=firebase_uid", {
      method: "POST",
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation"
      },
      body: JSON.stringify([{
        firebase_uid: asesorUid,
        email: email || `${asesorUid}@sin-correo.local`,
        nombre: displayName,
        role: "user",
        activo: true,
        saldo_actual: 0,
        raw_data: {
          creado_desde: "dashboard_backend",
          firebase_uid: asesorUid,
          email
        }
      }])
    });
    asesor = inserted?.[0] || await getSupabaseAsesorByUid(asesorUid);
  }

  if (asesor.activo === false || asesor.inhabilitado === true) {
    const error = new Error("Tu cuenta se encuentra inhabilitada. Contacta a soporte.");
    error.statusCode = 403;
    error.errorCode = "ASESOR_DISABLED";
    throw error;
  }

  return {
    uid: asesorUid,
    email,
    asesor
  };
}

async function findInventoryByServiceCode(serviceCode) {
  const normalizedCode = normalizeString(serviceCode).toUpperCase();
  const inventoryName = SERVICE_MAP[normalizedCode];

  if (!inventoryName) {
    const error = new Error("service_code no soportado.");
    error.statusCode = 400;
    error.errorCode = "UNSUPPORTED_SERVICE_CODE";
    throw error;
  }

  let snap = null;
  const candidateNames = [
    inventoryName,
    ...(LEGACY_SERVICE_NAMES[normalizedCode] || [])
  ].filter(Boolean);

  for (const candidateName of candidateNames) {
    snap = await db
      .collection("inventario_dpr")
      .where("nombre", "==", candidateName)
      .limit(1)
      .get();

    if (!snap.empty) break;
  }

  if (!snap || snap.empty) {
    const error = new Error(`No existe inventario_dpr para ${candidateNames.join(" / ")}.`);
    error.statusCode = 404;
    error.errorCode = "INVENTORY_SERVICE_NOT_FOUND";
    throw error;
  }

  const doc = snap.docs[0];
  const data = doc.data();

  const precioVenta = Number(data.precioVenta);
  const costoPropio = Number(data.costoPropio || 0);

  if (!Number.isFinite(precioVenta) || precioVenta < 0) {
    const error = new Error("El servicio no tiene precioVenta válido.");
    error.statusCode = 500;
    error.errorCode = "INVALID_SERVICE_PRICE";
    throw error;
  }

  return {
    id: doc.id,
    serviceCode: normalizedCode,
    serviceName: inventoryName,
    precioVenta,
    costoPropio,
    raw: data
  };
}

function configureCloudinary() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    const error = new Error("Cloudinary no está configurado en secretos de Functions.");
    error.statusCode = 500;
    error.errorCode = "CLOUDINARY_NOT_CONFIGURED";
    throw error;
  }

  if (!cloudinaryClient) {
    cloudinaryClient = require("cloudinary").v2;
  }

  cloudinaryClient.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret
  });
  return cloudinaryClient;
}

async function uploadBufferToCloudinary(file, folder) {
  if (!file) return "N/A";

  const cloudinary = configureCloudinary();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "auto"
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result?.secure_url || "N/A");
      }
    );

    stream.end(file.buffer);
  });
}

async function uploadRemoteUrlToCloudinary(fileUrl, folder) {
  const url = normalizeString(fileUrl);

  if (!/^https?:\/\//i.test(url)) {
    const error = new Error("La URL del documento no es valida.");
    error.statusCode = 400;
    error.errorCode = "INVALID_REMOTE_FILE_URL";
    throw error;
  }

  let response = null;

  try {
    response = await fetch(url);
  } catch (error) {
    const requestError = new Error(`No se pudo descargar el documento remoto: ${error.message}`);
    requestError.statusCode = 502;
    requestError.errorCode = "REMOTE_FILE_FETCH_FAILED";
    throw requestError;
  }

  if (!response.ok) {
    const error = new Error(`No se pudo descargar el documento remoto: ${response.status}`);
    error.statusCode = 502;
    error.errorCode = "REMOTE_FILE_FETCH_FAILED";
    throw error;
  }

  const contentLength = Number(response.headers.get("content-length") || 0);
  const maxBytes = 25 * 1024 * 1024;

  if (contentLength > maxBytes) {
    const error = new Error("El documento remoto excede el limite de 25 MB.");
    error.statusCode = 413;
    error.errorCode = "REMOTE_FILE_TOO_LARGE";
    throw error;
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (!buffer.length) {
    const error = new Error("El documento remoto esta vacio.");
    error.statusCode = 400;
    error.errorCode = "REMOTE_FILE_EMPTY";
    throw error;
  }

  if (buffer.length > maxBytes) {
    const error = new Error("El documento remoto excede el limite de 25 MB.");
    error.statusCode = 413;
    error.errorCode = "REMOTE_FILE_TOO_LARGE";
    throw error;
  }

  return uploadBufferToCloudinary({ buffer }, folder);
}

function parseJsonValue(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;

  if (typeof value === "object") return value;

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function getMultipartJsonField(req, name, fallback) {
  const raw = req.body?.[name];
  return parseJsonValue(raw, fallback);
}

function parseMultipartRequest(req) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers["content-type"] || "";

    if (!contentType.toLowerCase().includes("multipart/form-data")) {
      const error = new Error("Content-Type debe ser multipart/form-data.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CONTENT_TYPE";
      reject(error);
      return;
    }

    if (!req.rawBody || !Buffer.isBuffer(req.rawBody)) {
      const error = new Error("No se recibió rawBody para procesar multipart/form-data.");
      error.statusCode = 400;
      error.errorCode = "RAW_BODY_REQUIRED";
      reject(error);
      return;
    }

    const fields = {};
    const files = {};

    let busboy;

    try {
      busboy = require(busboy)({
        headers: req.headers,
        limits: {
          files: 10,
          fileSize: 15 * 1024 * 1024
        }
      });
    } catch (error) {
      error.statusCode = 400;
      error.errorCode = "BUSBOY_INIT_ERROR";
      reject(error);
      return;
    }

    busboy.on("field", (fieldname, value) => {
      fields[fieldname] = value;
    });

    busboy.on("file", (fieldname, file, info) => {
      let filename = "archivo";
      let mimeType = "application/octet-stream";

      if (info && typeof info === "object") {
        filename = info.filename || filename;
        mimeType = info.mimeType || mimeType;
      }

      const chunks = [];
      let size = 0;
      let fileLimitReached = false;

      file.on("data", (data) => {
        chunks.push(data);
        size += data.length;
      });

      file.on("limit", () => {
        fileLimitReached = true;
      });

      file.on("end", () => {
        if (fileLimitReached) {
          const error = new Error(`El archivo ${filename} excede el tamaño permitido.`);
          error.statusCode = 413;
          error.errorCode = "FILE_TOO_LARGE";
          reject(error);
          return;
        }

        const uploadedFile = {
          fieldname,
          originalname: filename,
          mimetype: mimeType,
          size,
          buffer: Buffer.concat(chunks)
        };

        if (!files[fieldname]) files[fieldname] = [];
        files[fieldname].push(uploadedFile);
      });
    });

    busboy.on("error", (error) => {
      error.statusCode = 400;
      error.errorCode = "MULTIPART_PARSE_ERROR";
      reject(error);
    });

    busboy.on("finish", () => {
      resolve({ fields, files });
    });

    busboy.end(req.rawBody);
  });
}

async function notifyN8n(payload) {
  try {
    const payloadCompleto = {
      ...payload,
      body: payload,
      source: "novyra-backend",
      sent_at: new Date().toISOString()
    };
    const response = await fetch(N8N_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadCompleto)
    });
    const responseText = await response.text().catch(() => "");

    return {
      ok: response.ok,
      status: response.status,
      response: responseText.slice(0, 1000)
    };
  } catch (error) {
    console.error("n8n webhook error:", error);

    return {
      ok: false,
      status: null,
      error: error.message
    };
  }
}

function normalizeN8nField(value, fallback = "N/A") {
  if (value && typeof value === "object") return value;
  const clean = normalizeString(value || "");
  return clean || fallback;
}

function normalizeN8nExtraFields(extra) {
  const source = extra && typeof extra === "object" && !Array.isArray(extra) ? extra : {};
  const merged = { ...EXTRA_DEFAULTS, ...source };
  const normalized = {};

  for (const [key, value] of Object.entries(merged)) {
    normalized[key] = normalizeN8nField(value);
  }

  return normalized;
}

function buildN8nSolicitudPayload(row, origen = "dashboard") {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const detallesExtra = normalizeN8nExtraFields(row?.detalles_extra || raw.detalles_extra || raw.extra || {});
  const cuestionario = row?.cuestionario || raw.cuestionario || raw.quest || "N/A";
  const curp = normalizeString(row?.curp || raw.curp || detallesExtra.curp || "N/A").toUpperCase() || "N/A";
  const nss = normalizeString(row?.nss || raw.nss || detallesExtra.nss || "N/A") || "N/A";
  const rfc = normalizeString(row?.rfc || raw.rfc || detallesExtra.rfc || "N/A").toUpperCase() || "N/A";
  const idcif = normalizeString(row?.idcif || raw.idcif || detallesExtra.idcif || "N/A") || "N/A";
  const numeroServicio = normalizeString(
    row?.num_servicio ||
    row?.numero_servicio ||
    raw.num_servicio ||
    raw.numero_servicio ||
    detallesExtra.num_servicio ||
    detallesExtra.numero_servicio ||
    "N/A"
  ) || "N/A";

  return {
    id_solicitud: row?.firebase_id || row?.id || raw.id_solicitud || "",
    asesor: row?.email || raw.email || raw.asesor || raw.nombre_asesor || "",
    tramite: row?.tipo || raw.tipo || "",
    curp,
    nss,
    rfc,
    idcif,
    id_cif: idcif,
    idCif: idcif,
    num_servicio: numeroServicio,
    numero_servicio: numeroServicio,
    servicio_numero: numeroServicio,
    nombre_cliente: detallesExtra.nombre_cliente,
    pass: detallesExtra.pass,
    pass_nueva: detallesExtra.pass_nueva,
    tipo_retiro_desempleo: detallesExtra.tipo_retiro_desempleo,
    fecha: detallesExtra.fecha,
    preferencia_fecha_cita: detallesExtra.preferencia_fecha_cita,
    fecha_cita_afore: detallesExtra.fecha_cita_afore,
    motivo_cita: detallesExtra.motivo_cita,
    calle: detallesExtra.calle,
    numero_exterior: detallesExtra.numero_exterior,
    numero_interior: detallesExtra.numero_interior,
    colonia: detallesExtra.colonia,
    municipio: detallesExtra.municipio,
    estado: detallesExtra.estado,
    cp: detallesExtra.cp,
    ocupacion: detallesExtra.ocupacion,
    salario_mensual: detallesExtra.salario_mensual,
    periodicidad_pago: detallesExtra.periodicidad_pago,
    afore_tipo: detallesExtra.afore_tipo,
    turno: detallesExtra.turno,
    delegacion: detallesExtra.delegacion,
    clinica: detallesExtra.clinica,
    consultorio: detallesExtra.consultorio,
    patron: detallesExtra.patron,
    puesto: detallesExtra.puesto,
    dias_incapacidad: detallesExtra.dias_incapacidad,
    telefono: detallesExtra.telefono,
    telefono_contacto: detallesExtra.telefono_contacto,
    correo: detallesExtra.correo,
    nota: detallesExtra.nota,
    dia: detallesExtra.dia,
    mes: detallesExtra.mes,
    anio: detallesExtra.anio,
    nivel_educativo: detallesExtra.nivel_educativo,
    promedio: detallesExtra.promedio,
    escuela: detallesExtra.escuela,
    direccion: detallesExtra.direccion,
    vacuna_covid: detallesExtra.vacuna_covid,
    extra: detallesExtra,
    detalles_extra: detallesExtra,
    quest: cuestionario,
    cuestionario,
    file_ine_f: normalizeString(raw.file_ine_f || "N/A") || "N/A",
    file_ine_r: normalizeString(raw.file_ine_r || "N/A") || "N/A",
    file_selfie: normalizeString(raw.file_selfie || "N/A") || "N/A",
    file_comp_domicilio: normalizeString(raw.file_comp_domicilio || "N/A") || "N/A",
    file_edocta: normalizeString(raw.file_edocta || "N/A") || "N/A",
    origen
  };
}

function sendError(res, error) {
  const statusCode = error.statusCode || 500;
  const payload = {
    success: false,
    error_code: error.errorCode || "INTERNAL_ERROR",
    message: error.message || "Error interno."
  };

  if (error.details) payload.details = error.details;
  return res.status(statusCode).json(payload);
}

function validateAdminToken(req) {
  const adminToken = req.headers["x-admin-token"];

  if (!process.env.DPR_ADMIN_TOKEN || adminToken !== process.env.DPR_ADMIN_TOKEN) {
    const error = new Error("Token admin invalido.");
    error.statusCode = 401;
    error.errorCode = "INVALID_ADMIN_TOKEN";
    throw error;
  }
}

function base64UrlEncode(value) {
  return Buffer.from(JSON.stringify(value))
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
}

function staffSessionSecret() {
  const secret = process.env.DPR_ADMIN_TOKEN || SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) {
    const error = new Error("No esta configurado el secreto de sesiones internas.");
    error.statusCode = 500;
    error.errorCode = "STAFF_SECRET_NOT_CONFIGURED";
    throw error;
  }
  return secret;
}

function signStaffSession(payload) {
  const header = base64UrlEncode({ alg: "HS256", typ: "JWT" });
  const body = base64UrlEncode(payload);
  const signature = crypto
    .createHmac("sha256", staffSessionSecret())
    .update(`${header}.${body}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${header}.${body}.${signature}`;
}

function verifyStaffSessionToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) {
    const error = new Error("Sesion interna invalida.");
    error.statusCode = 401;
    error.errorCode = "INVALID_STAFF_TOKEN";
    throw error;
  }

  const expected = crypto
    .createHmac("sha256", staffSessionSecret())
    .update(`${parts[0]}.${parts[1]}`)
    .digest("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(parts[2]);
  if (expectedBuffer.length !== receivedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)) {
    const error = new Error("Sesion interna invalida.");
    error.statusCode = 401;
    error.errorCode = "INVALID_STAFF_TOKEN";
    throw error;
  }

  const payload = base64UrlDecode(parts[1]);
  if (!payload.exp || Date.now() > Number(payload.exp)) {
    const error = new Error("Sesion interna expirada. Inicia sesion nuevamente.");
    error.statusCode = 401;
    error.errorCode = "STAFF_TOKEN_EXPIRED";
    throw error;
  }
  return payload;
}

function validateStaffOrAdmin(req) {
  const adminToken = req.headers["x-admin-token"];
  if (process.env.DPR_ADMIN_TOKEN && adminToken === process.env.DPR_ADMIN_TOKEN) {
    return { role: "admin", username: "admin", name: "Administrador" };
  }

  const authHeader = req.headers["authorization"] || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) {
    const error = new Error("Falta token interno.");
    error.statusCode = 401;
    error.errorCode = "STAFF_TOKEN_REQUIRED";
    throw error;
  }
  return verifyStaffSessionToken(token);
}

function normalizeForCompare(value) {
  return normalizeString(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getDashboardServicePrice(serviceName, details = {}) {
  const normalizedName = normalizeForCompare(serviceName).toUpperCase();

  if (normalizedName === "ESTADO DE CUENTA AFORE") {
    const aforeType = normalizeForCompare(details.afore_tipo || "").toUpperCase();
    if (DASHBOARD_SERVICE_PRICES[aforeType] !== undefined) {
      return DASHBOARD_SERVICE_PRICES[aforeType];
    }
  }

  return DASHBOARD_SERVICE_PRICES[normalizedName];
}

function getDashboardServiceCategory(serviceName) {
  const normalizedName = normalizeForCompare(serviceName).toUpperCase();

  for (const [category, services] of Object.entries(DASHBOARD_SERVICE_CATALOG || {})) {
    if (!Array.isArray(services)) continue;
    const found = services.some((service) => normalizeForCompare(service?.nombre || "").toUpperCase() === normalizedName);
    if (found) return category;
  }

  return "";
}

function getActivePremiumPlan(rawData, now = new Date()) {
  const raw = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
  const premium = raw.premium && typeof raw.premium === "object" && !Array.isArray(raw.premium) ? raw.premium : null;

  if (!premium || premium.activo !== true) return null;
  if (premium.fin) {
    const endDate = new Date(premium.fin);
    if (Number.isNaN(endDate.getTime()) || endDate.getTime() < now.getTime()) return null;
  }

  return premium;
}

function getPremiumStatusForClient(rawData, now = new Date()) {
  const premium = getActivePremiumPlan(rawData, now);
  if (!premium) return { activo: false };

  const infonavitLimite = Number(premium.infonavit_limite || premium.solicitudes_limite || 0);
  const infonavitUsadas = Number(premium.infonavit_usadas || 0);
  const rfcLimite = Number(premium.rfc_gratis_limite || 0);
  const rfcUsadas = Number(premium.rfc_gratis_usadas || 0);

  return {
    activo: true,
    plan: premium.plan || "",
    nombre: premium.nombre || "Premium",
    inicio: premium.inicio || null,
    fin: premium.fin || null,
    infonavit_limite: infonavitLimite,
    infonavit_usadas: infonavitUsadas,
    infonavit_restantes: Math.max(0, infonavitLimite - infonavitUsadas),
    rfc_gratis_limite: rfcLimite,
    rfc_gratis_usadas: rfcUsadas,
    rfc_gratis_restantes: Math.max(0, rfcLimite - rfcUsadas)
  };
}
function resolvePremiumBenefit(asesor, serviceName, now = new Date()) {
  const raw = asesor?.raw_data && typeof asesor.raw_data === "object" && !Array.isArray(asesor.raw_data)
    ? asesor.raw_data
    : {};
  const premium = getActivePremiumPlan(raw, now);

  if (!premium) {
    return { applies: false, raw_data: raw, premium: null };
  }

  const serviceCategory = getDashboardServiceCategory(serviceName);
  const normalizedName = normalizeForCompare(serviceName).toUpperCase();
  const nextPremium = { ...premium };

  if (serviceCategory === "INF") {
    const limit = Number(nextPremium.infonavit_limite || nextPremium.solicitudes_limite || 0);
    const used = Number(nextPremium.infonavit_usadas || 0);

    if (limit > used) {
      nextPremium.infonavit_usadas = used + 1;
      nextPremium.solicitudes_usadas = Number(nextPremium.solicitudes_usadas || 0) + 1;
      nextPremium.ultima_aplicacion = now.toISOString();
      return {
        applies: true,
        benefit: "infonavit_incluido",
        message: "Beneficio premium Infonavit " + nextPremium.infonavit_usadas + "/" + limit,
        raw_data: { ...raw, premium: nextPremium },
        premium: nextPremium
      };
    }
  }

  if (nextPremium.plan === "premium_plus" && ["RFC CLON", "RFC CON IDCIF"].includes(normalizedName)) {
    const limit = Number(nextPremium.rfc_gratis_limite || 0);
    const used = Number(nextPremium.rfc_gratis_usadas || 0);

    if (limit > used) {
      nextPremium.rfc_gratis_usadas = used + 1;
      nextPremium.ultima_aplicacion = now.toISOString();
      return {
        applies: true,
        benefit: "rfc_incluido_premium_plus",
        message: "Beneficio Premium Plus RFC " + nextPremium.rfc_gratis_usadas + "/" + limit,
        raw_data: { ...raw, premium: nextPremium },
        premium: nextPremium
      };
    }
  }

  return { applies: false, raw_data: raw, premium };
}
function isPremiumUsageReturnStatus(status) {
  const text = normalizeForCompare(status).toLowerCase();
  if (!text) return false;
  if (text.includes("terminado") || text.includes("finalizado") || text.includes("terminada")) return false;

  return text.includes("error") ||
    text.includes("err_") ||
    text.includes("incorrect") ||
    text.includes("inconsist") ||
    text.includes("ilegible") ||
    text.includes("foto") ||
    text.includes("no existe") ||
    text.includes("no fue encontrada") ||
    text.includes("soporte") ||
    text.includes("contrasena") ||
    text.includes("contrase") ||
    text.includes("limite") ||
    text.includes("imss") ||
    text.includes("rechaz") ||
    text.includes("cancel") ||
    text.includes("improcedente");
}

async function restorePremiumUsageForSolicitud(solicitud, reason = "") {
  const raw = solicitud?.raw_data && typeof solicitud.raw_data === "object" && !Array.isArray(solicitud.raw_data)
    ? solicitud.raw_data
    : {};

  if (raw.premium_aplicado !== true || raw.premium_uso_restaurado === true) {
    return { restored: false, reason: "not_applicable" };
  }

  const asesor = await getSupabaseAsesorByUid(solicitud.firebase_uid);
  if (!asesor) return { restored: false, reason: "asesor_not_found" };

  const asesorRaw = asesor.raw_data && typeof asesor.raw_data === "object" && !Array.isArray(asesor.raw_data)
    ? asesor.raw_data
    : {};
  const premium = asesorRaw.premium && typeof asesorRaw.premium === "object" && !Array.isArray(asesorRaw.premium)
    ? { ...asesorRaw.premium }
    : null;

  if (!premium) return { restored: false, reason: "premium_not_found" };

  const benefit = normalizeForCompare(raw.premium_beneficio || "").toLowerCase();
  const serviceCategory = getDashboardServiceCategory(solicitud.tipo || "");
  const now = new Date().toISOString();
  let restoredField = "";

  if (benefit.includes("rfc") || (premium.plan === "premium_plus" && ["RFC CLON", "RFC CON IDCIF"].includes(normalizeForCompare(solicitud.tipo || "").toUpperCase()))) {
    premium.rfc_gratis_usadas = Math.max(0, Number(premium.rfc_gratis_usadas || 0) - 1);
    restoredField = "rfc_gratis_usadas";
  } else if (benefit.includes("infonavit") || serviceCategory === "INF") {
    premium.infonavit_usadas = Math.max(0, Number(premium.infonavit_usadas || 0) - 1);
    premium.solicitudes_usadas = Math.max(0, Number(premium.solicitudes_usadas || 0) - 1);
    restoredField = "infonavit_usadas";
  }

  if (!restoredField) return { restored: false, reason: "unknown_benefit" };

  premium.ultima_restauracion_uso = now;
  await supabaseRequest("asesores?firebase_uid=eq." + supabaseEq(solicitud.firebase_uid), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      raw_data: {
        ...asesorRaw,
        premium
      }
    })
  });

  await supabaseRequest("solicitudes?" + supabaseSolicitudFilterByPanelId(solicitud.firebase_id || solicitud.id), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      raw_data: {
        ...raw,
        premium_uso_restaurado: true,
        premium_uso_restaurado_en: now,
        premium_uso_restaurado_motivo: reason || "estatus_error",
        premium_uso_restaurado_campo: restoredField
      }
    })
  });

  return { restored: true, field: restoredField };
}

function isApprovedRecharge(data) {
  const estatus = normalizeForCompare(data?.estatus || data?.status || "");
  return estatus.includes("aprob");
}

function isChargeableSolicitud(data) {
  const amount = Number(data?.costo ?? data?.precio ?? data?.monto ?? 0);
  if (!amount || amount <= 0) return false;

  const estatus = normalizeForCompare(data?.estatus || data?.status || "");
  const excluded = ["error", "rechaz", "cancel", "reembol", "devuelt"];
  if (excluded.some((item) => estatus.includes(item))) return false;

  if (Number(data?.monto_reembolsado || 0) > 0) return false;
  if (data?.saldo_devuelto === true || data?.devolucion_aplicada === true) return false;

  return true;
}

function isCompletedSaleSolicitud(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const estatus = normalizeForCompare(row?.estatus || raw.estatus || row?.status || raw.status || "");
  const excluded = ["error", "rechaz", "cancel", "reembol", "devuelt"];
  if (excluded.some((item) => estatus.includes(item))) return false;
  if (row?.reembolsado === true || raw.reembolsado === true) return false;
  if (Number(row?.monto_reembolsado || raw.monto_reembolsado || 0) > 0) return false;

  return row?.finalizado === true ||
    raw.finalizado === true ||
    estatus.includes("termin") ||
    estatus.includes("finaliz");
}

async function collectBalanceForAsesor(uid, asesor) {
  const email = normalizeForCompare(asesor.email || "");
  const rechargeDocs = new Map();
  const solicitudDocs = new Map();

  const rechargeByUid = await db
    .collection("notificaciones_pago")
    .where("uid", "==", uid)
    .get();

  rechargeByUid.forEach((doc) => rechargeDocs.set(doc.id, doc.data()));

  if (email) {
    const rechargeByEmail = await db
      .collection("notificaciones_pago")
      .where("asesorEmail", "==", asesor.email)
      .get();

    rechargeByEmail.forEach((doc) => rechargeDocs.set(doc.id, doc.data()));
  }

  const solicitudesByUid = await db
    .collection("solicitudes")
    .where("asesor_uid", "==", uid)
    .get();

  solicitudesByUid.forEach((doc) => solicitudDocs.set(doc.id, doc.data()));

  if (email) {
    const solicitudesByEmail = await db
      .collection("solicitudes")
      .where("nombre_asesor", "==", asesor.email)
      .get();

    solicitudesByEmail.forEach((doc) => solicitudDocs.set(doc.id, doc.data()));
  }

  let totalRecargasAprobadas = 0;
  let recargasAprobadas = 0;
  let recargasIgnoradas = 0;

  for (const data of rechargeDocs.values()) {
    if (isApprovedRecharge(data)) {
      totalRecargasAprobadas += Number(data.monto || 0);
      recargasAprobadas += 1;
    } else {
      recargasIgnoradas += 1;
    }
  }

  let totalGastado = 0;
  let solicitudesCobradas = 0;
  let solicitudesIgnoradas = 0;

  for (const data of solicitudDocs.values()) {
    if (isChargeableSolicitud(data)) {
      totalGastado += Number(data.costo ?? data.precio ?? data.monto ?? 0);
      solicitudesCobradas += 1;
    } else {
      solicitudesIgnoradas += 1;
    }
  }

  const saldoActual = Number(asesor.saldo || 0);
  const saldoCalculado = Number((totalRecargasAprobadas - totalGastado).toFixed(2));
  const saldoSugerido = Math.max(0, saldoCalculado);

  return {
    uid,
    email: asesor.email || "",
    nombre: asesor.nombre || "",
    saldo_actual: saldoActual,
    total_recargas_aprobadas: Number(totalRecargasAprobadas.toFixed(2)),
    total_gastado_tramites: Number(totalGastado.toFixed(2)),
    saldo_calculado: saldoCalculado,
    saldo_sugerido: saldoSugerido,
    diferencia: Number((saldoSugerido - saldoActual).toFixed(2)),
    recargas_aprobadas: recargasAprobadas,
    recargas_ignoradas: recargasIgnoradas,
    solicitudes_cobradas: solicitudesCobradas,
    solicitudes_ignoradas: solicitudesIgnoradas
  };
}

function getDateMillis(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();

  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function getMovimientoDate(data) {
  const fields = [
    "fecha",
    "fecha_creacion",
    "fechaRegistro",
    "createdAt",
    "fecha_solicitud",
    "timestamp",
    "fecha_aprobacion",
    "fechaAprobacion"
  ];

  for (const field of fields) {
    const millis = getDateMillis(data?.[field]);
    if (millis) return millis;
  }

  return null;
}

function getMovimientoAmount(data, fields) {
  for (const field of fields) {
    const value = Number(data?.[field]);
    if (Number.isFinite(value)) return value;
  }

  return 0;
}

async function addDocsByQuery(target, queryRef) {
  const snap = await queryRef.get();
  snap.forEach((doc) => target.set(doc.id, doc.data() || {}));
}

async function collectMovimientosDesde(uid, email, cutoffMillis) {
  const normalizedEmail = normalizeString(email || "");
  const rechargeDocs = new Map();
  const solicitudDocs = new Map();

  await addDocsByQuery(
    rechargeDocs,
    db.collection("notificaciones_pago").where("uid", "==", uid)
  );

  await addDocsByQuery(
    rechargeDocs,
    db.collection("notificaciones_pago").where("asesor_uid", "==", uid)
  );

  if (normalizedEmail) {
    await addDocsByQuery(
      rechargeDocs,
      db.collection("notificaciones_pago").where("asesorEmail", "==", email)
    );

    await addDocsByQuery(
      rechargeDocs,
      db.collection("notificaciones_pago").where("email", "==", email)
    );
  }

  await addDocsByQuery(
    solicitudDocs,
    db.collection("solicitudes").where("asesor_uid", "==", uid)
  );

  if (normalizedEmail) {
    await addDocsByQuery(
      solicitudDocs,
      db.collection("solicitudes").where("nombre_asesor", "==", email)
    );

    await addDocsByQuery(
      solicitudDocs,
      db.collection("solicitudes").where("email", "==", email)
    );
  }

  let totalRecargasDespues = 0;
  let recargasDespues = 0;
  let totalTramitesDespues = 0;
  let tramitesDespues = 0;

  for (const data of rechargeDocs.values()) {
    const fecha = getMovimientoDate(data);
    if (!fecha || fecha <= cutoffMillis || !isApprovedRecharge(data)) continue;

    totalRecargasDespues += getMovimientoAmount(data, [
      "monto",
      "cantidad",
      "importe",
      "saldo",
      "valor"
    ]);
    recargasDespues += 1;
  }

  for (const data of solicitudDocs.values()) {
    const fecha = getMovimientoDate(data);
    if (!fecha || fecha <= cutoffMillis || !isChargeableSolicitud(data)) continue;

    totalTramitesDespues += getMovimientoAmount(data, [
      "costo",
      "precio",
      "monto",
      "valor"
    ]);
    tramitesDespues += 1;
  }

  return {
    recargas_despues_count: recargasDespues,
    recargas_despues_total: Number(totalRecargasDespues.toFixed(2)),
    tramites_despues_count: tramitesDespues,
    tramites_despues_total: Number(totalTramitesDespues.toFixed(2))
  };
}

async function findAsesorByEmail(database, email) {
  const snap = await database
    .collection("asesores")
    .where("email", "==", email)
    .limit(1)
    .get();

  if (snap.empty) return null;

  const doc = snap.docs[0];
  return { id: doc.id, data: doc.data() || {} };
}

async function findBackupAsesor(currentId, email) {
  try {
    const backupById = await backupDb.collection("asesores").doc(currentId).get();
    if (backupById.exists) {
      return { id: backupById.id, data: backupById.data() || {} };
    }
  } catch (error) {
    console.error("backup by id error:", error);
  }

  return findAsesorByEmail(backupDb, email);
}

async function buildBackupSaldoComparison(currentId, currentData, cutoffMillis) {
  const email = normalizeString(currentData?.email || "");
  const backupDoc = await findBackupAsesor(currentId, email);
  const backupData = backupDoc?.data || null;
  const saldoBackup = backupData ? Number(backupData.saldo || 0) : null;
  const saldoActual = Number(currentData?.saldo || 0);
  const movimientos = await collectMovimientosDesde(currentId, email, cutoffMillis);
  const saldoEsperado = backupData
    ? Number((saldoBackup + movimientos.recargas_despues_total - movimientos.tramites_despues_total).toFixed(2))
    : null;
  const diferenciaActualMenosEsperado = saldoEsperado === null
    ? null
    : Number((saldoActual - saldoEsperado).toFixed(2));
  const montoARestaurar = saldoEsperado !== null && saldoEsperado > saldoActual
    ? Number((saldoEsperado - saldoActual).toFixed(2))
    : 0;

  return {
    email,
    uid: currentId,
    found_current: true,
    found_backup: Boolean(backupData),
    backup_uid: backupDoc?.id || null,
    saldo_backup: saldoBackup,
    saldo_actual: saldoActual,
    ...movimientos,
    saldo_esperado: saldoEsperado,
    diferencia_actual_menos_esperado: diferenciaActualMenosEsperado,
    monto_a_restaurar: montoARestaurar
  };
}

app.get("/health", (req, res) => {
  res.json({
    success: true,
    service: "DPR API",
    status: "ok"
  });
});

app.post("/api/v1/dashboard/bootstrap", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const now = new Date().toISOString();

    try {
      const raw = auth.asesor.raw_data && typeof auth.asesor.raw_data === "object" ? auth.asesor.raw_data : {};
      await supabaseRequest(`asesores?firebase_uid=eq.${supabaseEq(auth.uid)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        timeoutMs: 8000,
        body: JSON.stringify({
          fecha_actualizacion: now,
          raw_data: {
            ...raw,
            ultima_conexion_panel: now,
            ultima_actividad: now,
            terminos_version_vigente: "2026-07-14"
          }
        })
      });
    } catch (activityError) {
      console.warn("No se pudo actualizar ultima conexion", activityError.message);
    }

    res.json({
      success: true,
      asesor: {
        uid: auth.uid,
        email: auth.email || auth.asesor.email || "",
        nombre: auth.asesor.nombre || "",
        saldo: Number(auth.asesor.saldo_actual || 0)
      }
    });
  } catch (error) {
    sendError(res, error);
  }
});

async function getSupabaseRechargeByPanelId(id) {
  const encodedId = supabaseEq(id);
  const selectFields = "id,firebase_id,firebase_uid,email,monto,rastreo,estatus,comprobante_url,fecha,raw_data";
  let rows = await supabaseRequest(
    `notificaciones_pago?firebase_id=eq.${encodedId}&select=${selectFields}&limit=1`
  );
  if (rows?.[0]) return rows[0];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
    rows = await supabaseRequest(
      `notificaciones_pago?id=eq.${encodedId}&select=${selectFields}&limit=1`
    );
  }
  return rows?.[0] || null;
}

function supabaseRechargeFilterByPanelId(id) {
  const encodedId = supabaseEq(id);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
    return `or=(firebase_id.eq.${encodedId},id.eq.${encodedId})`;
  }
  return `firebase_id=eq.${encodedId}`;
}

app.get("/api/v1/admin/panel/recharges", async (req, res) => {
  try {
    validateAdminToken(req);
    const limitValue = Math.min(Math.max(Number(req.query.limit || 50), 1), 500);
    const selectFields = "id,firebase_id,firebase_uid,email,monto,rastreo,estatus,comprobante_url,fecha,raw_data";
    const rows = await supabaseRequest(
      `notificaciones_pago?select=${selectFields}&order=fecha.desc&limit=${limitValue}`,
      { timeoutMs: 18000 }
    );

    res.json({
      success: true,
      rows: (rows || []).filter(isMeaningfulRecharge).map(mapSupabaseRecharge)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/staff-login", async (req, res) => {
  try {
    const username = normalizeString(req.body?.username);
    const password = normalizeString(req.body?.password);

    if (!username || !password) {
      const error = new Error("Escribe usuario y contrasena.");
      error.statusCode = 400;
      error.errorCode = "STAFF_LOGIN_REQUIRED";
      throw error;
    }

    let staff = null;

    if (username === "admin" && password === "Admin2026*") {
      staff = {
        username: "admin",
        role: "admin",
        name: "Administrador DPR",
        tramitesPermitidos: ["TODO"]
      };
    } else {
      const snap = await db.collection("accesos_crm").where("username", "==", username).limit(1).get();
      if (!snap.empty) {
        const data = snap.docs[0].data() || {};
        if (String(data.password || "") === password && data.activo !== false) {
          staff = {
            uid: snap.docs[0].id,
            username: data.username || username,
            role: data.role || data.area || "asesor",
            name: data.nombre || data.name || data.username || username,
            tramitesPermitidos: Array.isArray(data.tramitesPermitidos) ? data.tramitesPermitidos : []
          };
        }
      }
    }

    if (!staff) {
      const error = new Error("Usuario o contrasena incorrectos.");
      error.statusCode = 401;
      error.errorCode = "INVALID_STAFF_LOGIN";
      throw error;
    }

    const expiresAt = Date.now() + (12 * 60 * 60 * 1000);
    const token = signStaffSession({
      ...staff,
      exp: expiresAt,
      iat: Date.now()
    });

    res.json({
      success: true,
      token,
      staff: {
        ...staff,
        loginAt: new Date().toISOString()
      }
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/v1/admin/panel/recharges/:id", async (req, res) => {
  try {
    validateAdminToken(req);
    const id = req.params.id;
    const recharge = await getSupabaseRechargeByPanelId(id);

    if (!recharge) {
      const error = new Error("Recarga no encontrada.");
      error.statusCode = 404;
      error.errorCode = "RECHARGE_NOT_FOUND";
      throw error;
    }

    if (normalizeForCompare(recharge.estatus).includes("aprob")) {
      const error = new Error("No se puede borrar una recarga aprobada.");
      error.statusCode = 400;
      error.errorCode = "APPROVED_RECHARGE_DELETE_BLOCKED";
      throw error;
    }

    await supabaseRequest(`notificaciones_pago?${supabaseRechargeFilterByPanelId(id)}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" }
    });

    res.json({ success: true });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/recharges/:id/approve", async (req, res) => {
  try {
    validateAdminToken(req);
    const id = req.params.id;

    const result = await supabaseRequest("rpc/aprobar_recarga_segura", {
      method: "POST",
      timeoutMs: 20000,
      body: JSON.stringify({
        p_panel_id: String(id),
        p_aprobado_por: "admin_panel"
      })
    });

    if (!result || result.success === false) {
      const error = new Error(result?.message || "No se pudo aprobar la recarga.");
      error.statusCode = result?.error_code === "DUPLICATE_APPROVED_TRACKING" ? 409 : 400;
      error.errorCode = result?.error_code || "RECHARGE_APPROVAL_FAILED";
      throw error;
    }

    res.json(result);
  } catch (error) {
    sendError(res, error);
  }
});
async function getSupabaseSolicitudByPanelId(id) {
  const encodedId = supabaseEq(id);
  let rows = await supabaseRequest(
    `solicitudes?firebase_id=eq.${encodedId}&select=*&limit=1`
  );
  if (rows?.[0]) return rows[0];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
    rows = await supabaseRequest(
      `solicitudes?id=eq.${encodedId}&select=*&limit=1`
    );
  }
  return rows?.[0] || null;
}

function supabaseSolicitudFilterByPanelId(id) {
  const encodedId = supabaseEq(id);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id))) {
    return `or=(firebase_id.eq.${encodedId},id.eq.${encodedId})`;
  }
  return `firebase_id=eq.${encodedId}`;
}

function chargedAmountForSolicitud(row) {
  const amount = Number(row?.costo ?? row?.precio ?? row?.monto ?? 0);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function completionDateForSolicitud(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const value = firstValidDateValue(
    row?.fecha_finalizacion,
    raw.fecha_finalizacion,
    raw.fecha_finalizado,
    raw.fecha_terminado,
    raw.fechaTerminado,
    raw.n8n_fecha_documento,
    raw.fecha_documento,
    raw.completed_at,
    raw.medicion_tiempo_fin
  );
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startDateForSolicitud(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const value = firstValidDateValue(
    row?.fecha,
    row?.fecha_creacion,
    raw.fecha,
    raw.fechaSolicitud,
    raw.fecha_solicitud,
    raw.fechaRegistro,
    raw.fecha_registro,
    raw.fechaCreacion,
    raw.fecha_creacion,
    raw.created_at,
    raw.medicion_tiempo_inicio
  );
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function deliverySecondsForSolicitud(row) {
  const start = startDateForSolicitud(row);
  const end = completionDateForSolicitud(row);
  if (!start || !end) return null;
  const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
  return seconds > 0 && seconds <= 30 * 24 * 60 * 60 ? seconds : null;
}

function formatActualDeliveryTime(seconds) {
  if (seconds < 60) return `${seconds} seg${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} h`;
}

function formatEstimatedMinutes(minutes) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) {
    const hours = Math.ceil((minutes / 60) * 2) / 2;
    return `${hours} h`;
  }
  const days = Math.ceil((minutes / (24 * 60)) * 2) / 2;
  return `${days} días`;
}

let dashboardEstimatedTimesCache = { expiresAt: 0, values: {} };

async function getDashboardEstimatedTimes() {
  if (Date.now() < dashboardEstimatedTimesCache.expiresAt) {
    return dashboardEstimatedTimesCache.values;
  }

  const rows = await supabaseRequest(
    "solicitudes?finalizado=eq.true&select=tipo,estatus,reembolsado,fecha,fecha_creacion,fecha_finalizacion,raw_data&order=fecha.desc&limit=3000",
    { timeoutMs: 20000 }
  );
  const grouped = {};

  for (const row of rows || []) {
    const status = normalizeForCompare(row.estatus || "");
    if (row.reembolsado === true || (!status.includes("termin") && !status.includes("complet") && !status.includes("entreg"))) continue;
    const seconds = deliverySecondsForSolicitud(row);
    if (seconds === null) continue;
    const key = normalizeForCompare(row.tipo || "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    if (!key) continue;
    (grouped[key] ||= []).push(seconds);
  }

  const values = {};
  for (const [key, samples] of Object.entries(grouped)) {
    const sorted = samples.slice().sort((a, b) => a - b);
    const trim = sorted.length >= 10 ? Math.floor(sorted.length * 0.1) : 0;
    const usable = trim ? sorted.slice(trim, sorted.length - trim) : sorted;
    const averageMinutes = usable.reduce((sum, value) => sum + value, 0) / usable.length / 60;
    // Dos minutos de margen y un mínimo de dos minutos para imprevistos manuales.
    const estimatedMinutes = Math.max(2, Math.ceil(averageMinutes + 2));
    values[key] = {
      text: formatEstimatedMinutes(estimatedMinutes),
      estimatedMinutes,
      averageSeconds: Math.round(averageMinutes * 60),
      samples: usable.length
    };
  }

  dashboardEstimatedTimesCache = { expiresAt: Date.now() + 10 * 60 * 1000, values };
  return values;
}

function catalogWithEstimatedTimes(estimatedTimes) {
  const calculatedMinutes = Object.values(estimatedTimes)
    .map((metric) => Number(metric?.estimatedMinutes))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  const fastLimit = calculatedMinutes.length
    ? calculatedMinutes[Math.floor((calculatedMinutes.length - 1) / 2)]
    : 0;

  return Object.fromEntries(Object.entries(DASHBOARD_SERVICE_CATALOG).map(([category, services]) => [
    category,
    services.map((service) => {
      const key = normalizeForCompare(service.nombre || "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
      const metric = estimatedTimes[key];
      return {
        ...service,
        tiempoEstimado: metric?.text || service.tiempoEstimado,
        muestrasTiempo: metric?.samples || 0,
        tiempoRapido: Boolean(metric && metric.estimatedMinutes <= fastLimit),
        tiempoLargo: Boolean(metric && metric.estimatedMinutes > fastLimit)
      };
    })
  ]));
}

function dateIsWithin(date, from, to) {
  return date instanceof Date && !Number.isNaN(date.getTime()) && date >= from && date < to;
}

function classifySalesLedgerMovement(row) {
  const tipo = normalizeForCompare(row?.tipo || "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const monto = Number(row?.monto || 0);
  if (tipo === "cargo tramite" && monto < 0) {
    return { kind: "charge", amount: Math.abs(monto) };
  }
  if (tipo.includes("reembolso") && monto > 0) {
    return { kind: "refund", amount: Math.abs(monto) };
  }
  return { kind: "other", amount: 0 };
}

function salesLedgerServiceName(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const rawName = normalizeString(raw.tramite || raw.tipo_tramite || "");
  if (rawName) return rawName;
  const description = normalizeString(row?.descripcion || "");
  const separator = description.indexOf(":");
  return separator >= 0
    ? normalizeString(description.slice(separator + 1)) || "Trámite"
    : "Trámite";
}

const PROVIDER_AUTOMATION = Object.freeze({
  "120363424712619825@g.us": "weeks",
  "120363427907217541@g.us": "detailed_weeks",
  "120363428469412881@g.us": "subdelegation_weeks",
  "120363409761981605@g.us": "civil_records",
  "120363409003681418@g.us": "idcif",
  "120363426493207414@g.us": "cfe",
  "120363425835293476@g.us": "rfc_document_primary",
  "120363429387260006@g.us": "rfc_document_fallback"
});
const IDCIF_PROVIDER_CHAT_ID = "120363409003681418@g.us";
const RFC_ADVISORS_CHAT_ID = "120363429387260006@g.us";
const RFC_DOCUMENT_FALLBACK_CHAT_ID = "120363429387260006@g.us";
const FINAL_DOCUMENT_PROVIDER_CHATS = new Set([
  "120363424712619825@g.us",
  "120363427907217541@g.us",
  "120363428469412881@g.us",
  "120363411286493569@g.us",
  "120363407805083311@g.us",
  "120363405950447774@g.us",
  "120363421354896501@g.us",
  "120363426493207414@g.us",
  "120363428182287786@g.us",
  "120363425835293476@g.us",
  "120363429387260006@g.us",
  "120363409761981605@g.us"
]);
const PROVIDER_CONTEXT_MINUTES = 10;

function providerWebhookPayload(body) {
  const source = body?.payload || body?.event || body?.body || body || {};
  return source?.body && source.body.typeWebhook ? source.body : source;
}

function providerChatId(payload) {
  return normalizeString(payload?.senderData?.chatId || payload?.chatId || "");
}

function providerMessageText(payload) {
  const data = payload?.messageData || {};
  return normalizeString(
    data.textMessageData?.textMessage ||
    data.extendedTextMessageData?.text ||
    data.captionMessageData?.caption ||
    data.fileMessageData?.caption ||
    payload?.textMessage ||
    payload?.caption ||
    ""
  );
}

function providerQuotedMessageText(payload) {
  const data = payload?.messageData || {};
  const quoted = data.quotedMessage
    || data.extendedTextMessageData?.quotedMessage
    || data.reactionMessageData?.quotedMessage
    || payload?.quotedMessage
    || payload?.reactionMessageData?.quotedMessage
    || {};
  return normalizeString(
    quoted.textMessage
      || quoted.textMessageData?.textMessage
      || quoted.extendedTextMessage?.text
      || quoted.extendedTextMessageData?.text
      || quoted.caption
      || quoted.fileName
      || ""
  );
}

function providerParticipantId(payload) {
  return normalizeString(
    payload?.senderData?.sender ||
    payload?.senderData?.senderId ||
    payload?.senderData?.participant ||
    payload?.participantData?.participant ||
    payload?.senderId ||
    ""
  );
}

function providerQuotedMessageId(payload) {
  const data = payload?.messageData || {};
  return normalizeString(
    data.quotedMessage?.stanzaId ||
    data.extendedTextMessageData?.quotedMessage?.stanzaId ||
    data.extendedTextMessageData?.stanzaId ||
    data.reactionMessageData?.quotedMessage?.stanzaId ||
    data.reactionMessageData?.stanzaId ||
    payload?.quotedMessage?.stanzaId ||
    payload?.reactionMessageData?.stanzaId ||
    ""
  );
}

function normalizeProviderValue(value) {
  return normalizeString(value)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function providerIdentifiers(text) {
  const source = normalizeString(text).toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const compact = source.replace(/[^A-Z0-9]/g, "");
  const curp = (source.match(/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/) || compact.match(/[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d/) || [])[0] || "";
  const rfc = (source.match(/\b[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}\b/) || [])[0] || "";
  const nss = (source.match(/\b\d{11}\b/) || [])[0] || "";
  const serviceNumber = !curp && !rfc && !nss && /^\s*\d{8,20}\s*$/.test(source)
    ? source.replace(/\D/g, "")
    : "";
  return { curp, rfc, nss, service_number: serviceNumber };
}

function isIdentifierOnlyProviderMessage(text) {
  const clean = normalizeProviderValue(text);
  const ids = providerIdentifiers(text);
  return Boolean(
    (ids.curp && clean === ids.curp) ||
    (ids.rfc && clean === ids.rfc) ||
    (ids.nss && clean === ids.nss) ||
    (ids.service_number && clean === ids.service_number)
  );
}

async function saveProviderContext(payload, identifiers) {
  const chatId = providerChatId(payload);
  const participantId = providerParticipantId(payload);
  const messageId = normalizeString(payload?.idMessage);
  const entries = [
    ["curp", identifiers.curp],
    ["rfc", identifiers.rfc],
    ["nss", identifiers.nss],
    ["service_number", identifiers.service_number]
  ].filter(([, value]) => value);
  if (!entries.length) return;

  for (const [contextType, contextValue] of entries) {
    try {
      await supabaseRequest("provider_message_context", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify([{
          provider_chat_id: chatId,
          participant_id: participantId,
          context_type: contextType,
          context_value: contextValue,
          source_message_id: messageId || null
        }])
      });
    } catch (error) {
      if (!String(error.message).toLowerCase().includes("duplicate")) throw error;
    }
  }
}

async function getLatestProviderContext(payload) {
  const chatId = providerChatId(payload);
  const participantId = providerParticipantId(payload);
  const since = new Date(Date.now() - PROVIDER_CONTEXT_MINUTES * 60 * 1000).toISOString();
  const rows = await supabaseRequest(
    `provider_message_context?provider_chat_id=eq.${supabaseEq(chatId)}&participant_id=eq.${supabaseEq(participantId)}&consumed_at=is.null&created_at=gte.${encodeURIComponent(since)}&select=*&order=created_at.desc&limit=1`
  );
  return rows?.[0] || null;
}

async function consumeProviderContext(context) {
  if (!context?.id) return;
  await supabaseRequest(`provider_message_context?id=eq.${supabaseEq(context.id)}&consumed_at=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ consumed_at: new Date().toISOString() })
  });
}

function classifyProviderError(chatId, text, reaction = "") {
  const emoji = normalizeString(reaction).replace(/\uFE0F/g, "");
  if (emoji === "⚠") return { code: "IMSS_INCONSISTENCIA", status: "Error: inconsistencias IMSS" };
  if (emoji === "🔓" || emoji === "🔒") return { code: "LIMITE_CONSULTAS", status: "Error: límite de consultas alcanzado" };
  if (emoji === "🚫" && PROVIDER_AUTOMATION[chatId] === "weeks") {
    return { code: "IMSS_REPORTE_BLOQUEADO", status: "Reporte de Semanas Cotizadas bloqueado por el IMSS" };
  }
  if (emoji === "❌") return { code: "CURP_INCORRECTA", status: "Error: CURP incorrecta" };
  if (emoji === "💤") return { code: "NSS_NO_ASIGNADO", status: "Error: sin NSS asignado" };

  // Algunos proveedores envían el candado como texto independiente en vez
  // de usarlo como reacción al mensaje solicitado.
  if (/[🔓🔒]/u.test(normalizeString(text).replace(/\uFE0F/g, ""))) {
    return { code: "LIMITE_CONSULTAS", status: "Error: límite de consultas alcanzado" };
  }

  const clean = normalizeForCompare(String(text || "").replace(/🆔/g, " ID ")).toLowerCase();
  if (!clean) return null;

  if (chatId === IDCIF_PROVIDER_CHAT_ID && /\b(?:sin|no)\s+(?:id|idcif)\b/.test(clean)) {
    return { code: "IDCIF_NO_LOCALIZADO", status: "Error: IDCIF no localizado" };
  }
  if (PROVIDER_AUTOMATION[chatId] === "cfe") {
    if (/numero de servicio no localizad/.test(clean)) {
      return { code: "CFE_SERVICIO_NO_LOCALIZADO", status: "Error: número de servicio CFE no localizado" };
    }
    if (/recibo aun no disponible/.test(clean)) {
      return { code: "CFE_RECIBO_NO_DISPONIBLE", status: "Error: recibo CFE aún no disponible" };
    }
  }
  if (PROVIDER_AUTOMATION[chatId] === "civil_records" && (
    /no se encontro el acta en (?:el )?sistema/.test(clean)
    || (/no hay registros disponibles/.test(clean) && /curp/.test(clean))
    || /\bcurp\s+sin\b/.test(clean)
  )) {
    return { code: "ACTA_NO_ENCONTRADA", status: "Error: documento no encontrado" };
  }
  if (PROVIDER_AUTOMATION[chatId] === "rfc_document_fallback"
    && /constancia no generada/.test(clean)) {
    return { code: "RFC_CONSTANCIA_NO_GENERADA", status: "Error: constancia RFC no generada" };
  }

  const rules = [
    [/\binconsistenc/, "IMSS_INCONSISTENCIA", "Error: inconsistencias IMSS"],
    [/\blimite de consultas/, "LIMITE_CONSULTAS", "Error: límite de consultas alcanzado"],
    [/\b(?:sin nss|nss (?:sin asignar|no asignado))\b/, "NSS_NO_ASIGNADO", "Error: sin NSS asignado"],
    [/\bcurp (?:incorrect|invalid|mal escrit)/, "CURP_INCORRECTA", "Error: CURP incorrecta"],
    [/\berror (?:en |de |del )?(?:el |la )?curp\b/, "CURP_INCORRECTA", "Error: CURP incorrecta"],
    [/\b(?:no encontrad|no localizad).*(?:renapo|curp)\b/, "CURP_NO_LOCALIZADA", "Error: CURP no localizada"],
    [/\botr[oa] curp registrad/, "CURP_IMSS_DIFERENTE", "Error: existe otra CURP registrada en IMSS"],
    [/\blos datos no coinciden\b/, "DATOS_NO_COINCIDEN", "Error: los datos no coinciden"],
    [/\bverificar (?:el )?curp\b/, "CURP_VERIFICAR", "Error: verificar CURP"],
    [/\bimprocedente\b/, "IMPROCEDENTE", "Error: solicitud improcedente"]
  ];
  const match = rules.find(([pattern]) => pattern.test(clean));
  return match ? { code: match[1], status: match[2] } : null;
}

async function pendingProviderSolicitudes() {
  return supabaseRequest(
    "solicitudes?select=*&or=(finalizado.eq.false,finalizado.is.null)&order=fecha.desc.nullslast&limit=1000",
    { timeoutMs: 22000 }
  );
}

function solicitudMatchesProviderIdentifier(row, type, value) {
  const target = normalizeProviderValue(value);
  if (!target) return false;
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const details = row?.detalles_extra && typeof row.detalles_extra === "object" ? row.detalles_extra : {};
  const values = collectLookupValues({ row, raw, details });
  if (type === "curp") return normalizeProviderValue(row.curp) === target || values.includes(target);
  if (type === "nss") return normalizeProviderValue(row.nss) === target || values.includes(target);
  if (type === "service_number") return values.includes(target);
  if (type === "rfc") {
    const typeName = normalizeForCompare(row.tipo || raw.tipo || "").toLowerCase();
    if (!typeName.includes("rfc verificable")) return false;
    const curp = normalizeProviderValue(row.curp || raw.curp || details.curp);
    return values.includes(target) || (curp.length >= 10 && target.length >= 10 && curp.slice(0, 10) === target.slice(0, 10));
  }
  return false;
}

async function findProviderSolicitud({ quotedMessageId = "", identifiers = {}, context = null }) {
  if (quotedMessageId) {
    const rows = await supabaseRequest(
      `solicitudes?green_message_id=eq.${supabaseEq(quotedMessageId)}&or=(finalizado.eq.false,finalizado.is.null)&select=*&order=fecha.desc&limit=2`
    );
    if (rows?.length === 1) return { request: rows[0], matchedBy: "green_message_id" };
    if (rows?.length > 1) return { request: null, ambiguous: true, matchedBy: "green_message_id" };
  }

  const candidates = await pendingProviderSolicitudes();
  const tests = [
    ["curp", identifiers.curp],
    ["rfc", identifiers.rfc],
    ["nss", identifiers.nss],
    ["service_number", identifiers.service_number]
  ].filter(([, value]) => value);
  if (!tests.length && context) tests.push([context.context_type, context.context_value]);
  if (!tests.length) return { request: null, matchedBy: "none" };

  const matches = candidates.filter((row) =>
    tests.some(([type, value]) => solicitudMatchesProviderIdentifier(row, type, value))
  );
  if (matches.length === 1) return { request: matches[0], matchedBy: context ? "context" : "identifier" };
  return { request: null, ambiguous: matches.length > 1, matchedBy: context ? "context" : "identifier", matches: matches.length };
}

async function refundProviderError(solicitud, classification, detail) {
  const result = await supabaseRequest("rpc/procesar_error_proveedor", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      p_solicitud_id: solicitud.id,
      p_estatus: classification.status,
      p_codigo_error: classification.code,
      p_detalle_error: normalizeString(detail).slice(0, 2000),
      p_origen: "green_provider"
    })
  });
  const updated = await getSupabaseSolicitudByPanelId(solicitud.id);
  const premium = updated
    ? await restorePremiumUsageForSolicitud(updated, classification.status)
    : { restored: false };
  return { result, premium_usage_restored: premium?.restored === true };
}

function parseIdcifLines(text) {
  const source = String(text || "");
  const parsedLines = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const normalized = line.toUpperCase().replace(/🆔/g, " ID ");
      const curp = (normalized.match(/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/) || [])[0] || "";
      const rfc = (normalized.match(/\b[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}\b/g) || [])
        .find((value) => !curp || value !== curp.slice(0, 13)) || "";
      if (!rfc) return null;
      const noId = /\b(?:SIN|NO)\s+(?:ID|IDCIF)\b/.test(normalized);
      const idcif = noId ? "" : ((normalized.match(/\b\d{11}\b/) || [])[0] || "");
      if (!noId && !idcif) return null;
      return { line, curp, rfc, idcif, noId };
    })
    .filter(Boolean);

  if (parsedLines.length) return parsedLines;

  // Algunos proveedores envían CURP, RFC e IDCIF en renglones separados.
  // En ese formato se procesa el mensaje completo como un solo resultado.
  const normalized = source.toUpperCase().replace(/🆔/g, " ID ");
  const curp = (normalized.match(/\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d\b/) || [])[0] || "";
  const rfc = (normalized.match(/\b[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}\b/g) || [])
    .find((value) => !curp || value !== curp.slice(0, 13)) || "";
  const noId = /\b(?:SIN|NO)\s+(?:ID|IDCIF)\b/.test(normalized);
  const idcif = noId ? "" : ((normalized.match(/\b\d{11}\b/) || [])[0] || "");
  return rfc && (noId || idcif)
    ? [{ line: source.trim(), curp, rfc, idcif, noId }]
    : [];
}

async function processIdcifBatch(text) {
  const parsed = parseIdcifLines(text);
  if (!parsed.length) return null;
  const forwards = [];
  const results = [];

  for (const item of parsed) {
    const found = await findProviderSolicitud({ identifiers: { curp: item.curp, rfc: item.rfc } });
    if (!found.request) {
      // No se reenvía un resultado sin relacionarlo con su solicitud. El mismo
      // proveedor atiende RFC verificable y Localización de IDcif, y ambos
      // responden con RFC + IDCIF.
      results.push({
        rfc: item.rfc,
        idcif: item.idcif,
        success: !item.noId,
        forwarded: false,
        request_linked: false,
        ambiguous: found.ambiguous === true
      });
      continue;
    }
    const solicitud = found.request;
    const solicitudTipo = normalizeForCompare(solicitud.tipo || "").toLowerCase();
    const isRfcVerificable = solicitudTipo.includes("rfc verificable");

    if (item.noId) {
      const classification = { code: "IDCIF_NO_LOCALIZADO", status: "Error: IDCIF no localizado" };
      const refunded = await refundProviderError(solicitud, classification, item.line);
      results.push({ rfc: item.rfc, success: true, error: true, refunded });
      continue;
    }

    const raw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const details = solicitud.detalles_extra && typeof solicitud.detalles_extra === "object" ? solicitud.detalles_extra : {};
    await supabaseRequest(`solicitudes?id=eq.${supabaseEq(solicitud.id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        detalles_extra: { ...details, rfc: item.rfc, idcif: item.idcif, id_cif: item.idcif },
        raw_data: {
          ...raw,
          rfc: item.rfc,
          idcif: item.idcif,
          id_cif: item.idcif,
          idcif_recibido_en: new Date().toISOString()
        }
      })
    });
    const curp = normalizeProviderValue(solicitud.curp || raw.curp || details.curp);
    if (isRfcVerificable) {
      forwards.push({
        chatId: RFC_ADVISORS_CHAT_ID,
        message: `RFC: ${item.rfc}\nIDCIF: ${item.idcif}`
      });
    }
    results.push({
      rfc: item.rfc,
      idcif: item.idcif,
      success: true,
      error: false,
      forwarded: isRfcVerificable,
      request_linked: true,
      request_type: solicitud.tipo || ""
    });
  }
  return { forwards, results };
}

app.post("/api/v1/n8n/green-message/link", async (req, res) => {
  try {
    validateAdminToken(req);
    const body = req.body || {};
    const requestId = normalizeString(getN8nBodyField(body, ["id_solicitud", "request_id", "solicitud_id"]));
    const greenMessageId = normalizeString(getN8nBodyField(body, ["green_message_id", "idMessage", "id_message"]));
    if (!requestId || !greenMessageId) {
      const error = new Error("Falta id_solicitud o green_message_id.");
      error.statusCode = 400;
      error.errorCode = "GREEN_MESSAGE_LINK_REQUIRED";
      throw error;
    }
    const solicitud = await getSupabaseSolicitudByPanelId(requestId);
    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }
    const raw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    await supabaseRequest(`solicitudes?id=eq.${supabaseEq(solicitud.id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        green_message_id: greenMessageId,
        raw_data: {
          ...raw,
          green_message_id: greenMessageId,
          green_message_linked_at: new Date().toISOString()
        }
      })
    });
    res.json({ success: true, solicitud_id: solicitud.id, green_message_id: greenMessageId });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/n8n/provider-response/import", async (req, res) => {
  try {
    validateAdminToken(req);
    const payload = providerWebhookPayload(req.body || {});
    const chatId = providerChatId(payload);
    if (!PROVIDER_AUTOMATION[chatId]) {
      res.json({ success: true, ignored: true, reason: "chat_not_authorized", forwards: [] });
      return;
    }

    const messageData = payload?.messageData || {};
    const typeMessage = normalizeString(messageData.typeMessage || payload?.typeMessage);
    const text = providerMessageText(payload);
    const reaction = typeMessage === "reactionMessage"
      ? normalizeString(
        messageData.extendedTextMessageData?.text
          || messageData.reactionMessageData?.text
          || payload?.reactionMessageData?.text
          || payload?.textMessage
      )
      : "";
    const quotedMessageId = providerQuotedMessageId(payload);

    if (PROVIDER_AUTOMATION[chatId] === "rfc_document_primary"
      && /documento no encontrado/.test(normalizeForCompare(text).toLowerCase())) {
      const quotedText = providerQuotedMessageText(payload);
      const quotedIdentifiers = providerIdentifiers(quotedText);
      if (!quotedIdentifiers.rfc || !quotedIdentifiers.nss) {
        res.json({
          success: true,
          ignored: true,
          reason: "quoted_rfc_idcif_not_found",
          forwards: []
        });
        return;
      }
      const curpLine = quotedIdentifiers.curp ? `CURP: ${quotedIdentifiers.curp}\n` : "";
      res.json({
        success: true,
        ignored: false,
        kind: "rfc_document_retry",
        forwards: [{
          chatId: RFC_DOCUMENT_FALLBACK_CHAT_ID,
          message: `${curpLine}RFC: ${quotedIdentifiers.rfc}\nIDCIF: ${quotedIdentifiers.nss}`
        }]
      });
      return;
    }

    if (chatId === IDCIF_PROVIDER_CHAT_ID && text) {
      const batch = await processIdcifBatch(text);
      if (batch) {
        res.json({ success: true, ignored: false, kind: "idcif_batch", ...batch });
        return;
      }
    }

    const quotedText = providerQuotedMessageText(payload);
    const directIdentifiers = providerIdentifiers(text);
    const quotedIdentifiers = providerIdentifiers(quotedText);
    // Las reacciones de Green API no siempre conservan el mismo stanzaId que
    // se guardó al enviar. En ese caso usamos el CURP/RFC/NSS contenido en el
    // mensaje citado para localizar la solicitud y no omitir el reembolso.
    const identifiers = {
      curp: directIdentifiers.curp || quotedIdentifiers.curp,
      rfc: directIdentifiers.rfc || quotedIdentifiers.rfc,
      nss: directIdentifiers.nss || quotedIdentifiers.nss,
      service_number: directIdentifiers.service_number || quotedIdentifiers.service_number
    };
    const classification = classifyProviderError(chatId, text, reaction);
    if (!classification) {
      if (text && Object.values(identifiers).some(Boolean)) {
        await saveProviderContext(payload, identifiers);
        res.json({ success: true, ignored: true, reason: "context_saved", forwards: [] });
        return;
      }
      res.json({ success: true, ignored: true, reason: "not_an_error", forwards: [] });
      return;
    }

    const context = Object.values(identifiers).some(Boolean) ? null : await getLatestProviderContext(payload);
    const found = await findProviderSolicitud({ quotedMessageId, identifiers, context });
    if (!found.request) {
      console.warn("Error de proveedor sin solicitud para reembolso", {
        chatId,
        code: classification.code,
        quotedMessageId,
        identifiers,
        ambiguous: found.ambiguous === true,
        matches: found.matches || 0
      });
      res.json({
        success: true,
        ignored: true,
        reason: found.ambiguous ? "ambiguous_request" : "request_not_found",
        matches: found.matches || 0,
        code: classification.code,
        forwards: []
      });
      return;
    }

    const refunded = await refundProviderError(found.request, classification, text || reaction);
    if (context) await consumeProviderContext(context);
    res.json({
      success: true,
      ignored: false,
      kind: "provider_error",
      code: classification.code,
      status: classification.status,
      matched_by: found.matchedBy,
      solicitud_id: found.request.id,
      refunded,
      forwards: []
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/admin/panel/requests", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const limitValue = Math.min(Math.max(Number(req.query.limit || 1000), 1), 5000);
    const statusFilter = normalizeForCompare(req.query.status || "");
    const dateFrom = req.query.date_from ? new Date(String(req.query.date_from)) : null;
    const dateTo = req.query.date_to ? new Date(String(req.query.date_to)) : null;
    if ((dateFrom && Number.isNaN(dateFrom.getTime())) || (dateTo && Number.isNaN(dateTo.getTime()))) {
      const error = new Error("Rango de fechas invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_DATE_RANGE";
      throw error;
    }
    const selectFields = [
      "id",
      "firebase_id",
      "firebase_uid",
      "email",
      "tipo",
      "costo",
      "estatus",
      "finalizado",
      "reembolsado",
      "monto_reembolsado",
      "green_message_id",
      "codigo_error",
      "detalle_error",
      "fecha_finalizacion",
      "curp",
      "nss",
      "archivo_final",
      "fecha",
      "fecha_creacion",
      "detalles_extra",
      "cuestionario",
      "raw_data"
    ].join(",");
    const queryParts = [
      `select=${selectFields}`,
      "order=fecha.desc",
      `limit=${limitValue}`
    ];

    if (dateFrom) queryParts.push(`fecha=gte.${encodeURIComponent(dateFrom.toISOString())}`);
    if (dateTo) queryParts.push(`fecha=lt.${encodeURIComponent(dateTo.toISOString())}`);
    if (["pending", "pendientes", "pendiente"].includes(statusFilter)) {
      queryParts.push("or=(estatus.ilike.*proceso*,estatus.ilike.*pendiente*,estatus.ilike.*procesando*)");
    }
    if (["completed", "terminadas", "terminado", "finalizadas", "finalizado"].includes(statusFilter)) {
      queryParts.push("or=(estatus.ilike.*termin*,estatus.ilike.*finaliz*,finalizado.eq.true)");
    }

    const rows = await supabaseRequest(
      `solicitudes?${queryParts.join("&")}`,
      { timeoutMs: 18000 }
    );

    res.json({
      success: true,
      requested_limit: limitValue,
      loaded_count: Array.isArray(rows) ? rows.length : 0,
      requests: (rows || []).filter(isMeaningfulAdminSolicitud).map(mapSupabaseAdminSolicitud)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/admin/panel/summary", async (req, res) => {
  try {
    validateStaffOrAdmin(req);

    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");

    const now = new Date();
    const dateFrom = req.query.date_from ? new Date(String(req.query.date_from)) : new Date(now);
    if (!req.query.date_from) dateFrom.setHours(0, 0, 0, 0);

    const dateTo = req.query.date_to ? new Date(String(req.query.date_to)) : new Date(dateFrom);
    if (!req.query.date_to) dateTo.setDate(dateTo.getDate() + 1);

    if (Number.isNaN(dateFrom.getTime()) || Number.isNaN(dateTo.getTime())) {
      const error = new Error("Rango de fechas invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_DATE_RANGE";
      throw error;
    }

    const selectFields = [
      "id",
      "costo",
      "estatus",
      "finalizado",
      "reembolsado",
      "monto_reembolsado",
      "fecha_finalizacion",
      "fecha",
      "raw_data"
    ].join(",");

    const summaryLimit = Math.min(Math.max(Number(req.query.limit || 20000), 1), 50000);
    const movementFields = "id,tipo,monto,descripcion,referencia,origen,fecha_movimiento,raw_data";
    const [rows, ledgerRows] = await Promise.all([
      supabaseRequestAll(
        `solicitudes?select=${selectFields}&finalizado=eq.true&order=fecha.desc`,
        { timeoutMs: 22000, maxRows: summaryLimit }
      ),
      supabaseRequestAll(
        `movimientos_saldo?select=${movementFields}&fecha_movimiento=gte.${encodeURIComponent(dateFrom.toISOString())}&fecha_movimiento=lt.${encodeURIComponent(dateTo.toISOString())}&order=fecha_movimiento.desc`,
        { timeoutMs: 22000, maxRows: summaryLimit }
      )
    ]);

    let totalVendido = 0;
    let totalReembolsado = 0;
    let terminadas = 0;
    let pendientes = 0;
    let errores = 0;
    let terminadasSinFecha = 0;

    for (const row of rows || []) {
      const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
      const estatus = normalizeForCompare(row.estatus || raw.estatus || "");
      if (isCompletedSaleSolicitud(row)) {
        const completionDate = completionDateForSolicitud(row);
        if (!completionDate) {
          terminadasSinFecha += 1;
        } else if (dateIsWithin(completionDate, dateFrom, dateTo)) {
          terminadas += 1;
          totalVendido += chargedAmountForSolicitud(row);
        }
      } else if (estatus.includes("error") || estatus.includes("rechaz") || estatus.includes("cancel")) {
        errores += 1;
      } else {
        pendientes += 1;
      }
    }

    for (const row of ledgerRows || []) {
      const movement = classifySalesLedgerMovement(row);
      if (movement.kind === "refund") totalReembolsado += movement.amount;
    }

    const ventaNeta = totalVendido;

    res.json({
      success: true,
      as_of: new Date().toISOString(),
      date_from: dateFrom.toISOString(),
      date_to: dateTo.toISOString(),
      limit: summaryLimit,
      loaded_count: Array.isArray(rows) ? rows.length : 0,
      movement_count: Array.isArray(ledgerRows) ? ledgerRows.length : 0,
      possibly_truncated: (Array.isArray(rows) && rows.length >= summaryLimit) ||
        (Array.isArray(ledgerRows) && ledgerRows.length >= summaryLimit),
      total_vendido: Number(totalVendido.toFixed(2)),
      venta_real: Number(ventaNeta.toFixed(2)),
      venta_neta: Number(ventaNeta.toFixed(2)),
      total_reembolsado: Number(totalReembolsado.toFixed(2)),
      terminadas,
      terminadas_sin_fecha: terminadasSinFecha,
      pendientes,
      errores
    });
  } catch (error) {
    sendError(res, error);
  }
});

const { portalActivity } = require('./portal-activity.cjs');

app.get("/api/v1/admin/panel/portal-activity", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    validateAdminToken(req);
    res.json(await portalActivity(supabaseRequest));
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/admin/panel/money-cut", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");
    validateAdminToken(req);

    const now = new Date();
    const dateFrom = req.query.date_from ? new Date(String(req.query.date_from)) : new Date(now);
    if (!req.query.date_from) dateFrom.setHours(0, 0, 0, 0);

    const dateTo = req.query.date_to ? new Date(String(req.query.date_to)) : new Date(dateFrom);
    if (!req.query.date_to) dateTo.setDate(dateTo.getDate() + 1);

    if (Number.isNaN(dateFrom.getTime()) || Number.isNaN(dateTo.getTime()) || dateTo <= dateFrom) {
      const error = new Error("Rango de fechas invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_DATE_RANGE";
      throw error;
    }

    const encodedFrom = encodeURIComponent(dateFrom.toISOString());
    const encodedTo = encodeURIComponent(dateTo.toISOString());
    const solicitudFields = "id,tipo,costo,estatus,finalizado,reembolsado,monto_reembolsado,fecha_finalizacion,fecha,detalles_extra,cuestionario,raw_data";
    const rechargeFields = "id,firebase_id,email,monto,rastreo,estatus,fecha,raw_data";
    const movementFields = "id,tipo,monto,descripcion,referencia,origen,fecha_movimiento,raw_data";

    const [solicitudes, recargas, asesores, ledgerRows] = await Promise.all([
      supabaseRequestAll(
        `solicitudes?select=${solicitudFields}&finalizado=eq.true&order=fecha.desc`,
        { timeoutMs: 22000, maxRows: 50000 }
      ),
      supabaseRequestAll(
        `notificaciones_pago?select=${rechargeFields}&fecha=gte.${encodedFrom}&fecha=lt.${encodedTo}&order=fecha.desc`,
        { timeoutMs: 22000, maxRows: 20000 }
      ),
      supabaseRequest(
        "asesores?select=saldo_actual,activo,raw_data&limit=5000",
        { timeoutMs: 22000 }
      ),
      supabaseRequestAll(
        `movimientos_saldo?select=${movementFields}&fecha_movimiento=gte.${encodedFrom}&fecha_movimiento=lt.${encodedTo}&order=fecha_movimiento.desc`,
        { timeoutMs: 22000, maxRows: 20000 }
      )
    ]);

    let totalVendido = 0;
    let totalReembolsado = 0;
    let solicitudesTerminadas = 0;
    let solicitudesCobradas = 0;
    let solicitudesPendientes = 0;
    let solicitudesError = 0;
    let solicitudesTerminadasSinFecha = 0;
    const porTramite = new Map();

    for (const row of solicitudes || []) {
      const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
      const estatus = normalizeForCompare(row.estatus || raw.estatus || "");
      if (isCompletedSaleSolicitud(row)) {
        const completionDate = completionDateForSolicitud(row);
        if (!completionDate) {
          solicitudesTerminadasSinFecha += 1;
        } else if (dateIsWithin(completionDate, dateFrom, dateTo)) {
          solicitudesTerminadas += 1;
          const chargedAmount = chargedAmountForSolicitud(row);
          if (chargedAmount > 0) {
            solicitudesCobradas += 1;
            totalVendido += chargedAmount;
            const tipo = normalizeString(row.tipo || raw.tipo || "Trámite") || "Trámite";
            const actual = porTramite.get(tipo) || { tipo, cantidad: 0, precio_unitario: chargedAmount, venta: 0 };
            actual.cantidad += 1;
            actual.precio_unitario = chargedAmount;
            actual.venta += chargedAmount;
            porTramite.set(tipo, actual);
          }
        }
      } else if (estatus.includes("error") || estatus.includes("rechaz") || estatus.includes("cancel")) {
        solicitudesError += 1;
      } else {
        solicitudesPendientes += 1;
      }
    }

    for (const row of ledgerRows || []) {
      const movement = classifySalesLedgerMovement(row);
      if (movement.kind === "refund") {
        totalReembolsado += movement.amount;
      }
    }

    let totalRecargasAprobadas = 0;
    let recargasAprobadas = 0;
    let recargasPendientes = 0;
    let recargasRechazadas = 0;
    for (const row of recargas || []) {
      const estatus = normalizeForCompare(row.estatus || row.raw_data?.estatus || "");
      if (estatus.includes("aprob")) {
        recargasAprobadas += 1;
        totalRecargasAprobadas += Number(row.monto || 0);
      } else if (estatus.includes("rechaz") || estatus.includes("cancel")) {
        recargasRechazadas += 1;
      } else {
        recargasPendientes += 1;
      }
    }

    let saldoClientesPositivo = 0;
    let clientesConSaldo = 0;
    let usuariosDashboardActivos = 0;
    const activeSince = Date.now() - (15 * 60 * 1000);
    for (const asesor of asesores || []) {
      const saldo = Number(asesor.saldo_actual || 0);
      if (saldo > 0) {
        saldoClientesPositivo += saldo;
        clientesConSaldo += 1;
      }
      const rawAsesor = asesor.raw_data && typeof asesor.raw_data === "object" ? asesor.raw_data : {};
      const lastConnection = rawAsesor.ultima_conexion_panel ? new Date(rawAsesor.ultima_conexion_panel).getTime() : 0;
      if (lastConnection && lastConnection >= activeSince) usuariosDashboardActivos += 1;
    }

    const ventaNeta = totalVendido;
    const flujoCajaDia = totalRecargasAprobadas - totalReembolsado;

    res.json({
      success: true,
      as_of: new Date().toISOString(),
      date_from: dateFrom.toISOString(),
      date_to: dateTo.toISOString(),
      solicitudes_cargadas: Array.isArray(solicitudes) ? solicitudes.length : 0,
      movimientos_cargados: Array.isArray(ledgerRows) ? ledgerRows.length : 0,
      recargas_cargadas: Array.isArray(recargas) ? recargas.length : 0,
      total_recargas_aprobadas: Number(totalRecargasAprobadas.toFixed(2)),
      recargas_aprobadas: recargasAprobadas,
      recargas_pendientes: recargasPendientes,
      recargas_rechazadas: recargasRechazadas,
      total_vendido: Number(totalVendido.toFixed(2)),
      total_reembolsado: Number(totalReembolsado.toFixed(2)),
      venta_real: Number(ventaNeta.toFixed(2)),
      venta_neta: Number(ventaNeta.toFixed(2)),
      flujo_caja_dia: Number(flujoCajaDia.toFixed(2)),
      solicitudes_terminadas: solicitudesTerminadas,
      solicitudes_terminadas_sin_fecha: solicitudesTerminadasSinFecha,
      solicitudes_cobradas: solicitudesCobradas,
      solicitudes_pendientes: solicitudesPendientes,
      solicitudes_error: solicitudesError,
      saldo_clientes_positivo: Number(saldoClientesPositivo.toFixed(2)),
      clientes_con_saldo: clientesConSaldo,
      usuarios_dashboard_activos: usuariosDashboardActivos,
      por_tramite: [...porTramite.values()].sort((a, b) => b.venta - a.venta).slice(0, 50)
    });
  } catch (error) {
    sendError(res, error);
  }
});
app.post("/api/v1/admin/panel/requests/:id/status", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const id = req.params.id;
    const solicitud = await getSupabaseSolicitudByPanelId(id);

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    const body = req.body || {};
    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const incomingRaw = body.raw_data && typeof body.raw_data === "object" ? body.raw_data : {};
    const now = new Date().toISOString();
    const finalizado = body.finalizado === true;

    const payload = {
      raw_data: {
        ...currentRaw,
        ...incomingRaw,
        actualizado_admin: now
      }
    };

    if (body.estatus !== undefined) payload.estatus = normalizeString(body.estatus);
    if (body.finalizado !== undefined) payload.finalizado = finalizado;
    const archivoFinalAdmin = normalizeString(getN8nBodyField(body, [
      "archivo_final",
      "archivoFinal",
      "archivoUrl",
      "document_url",
      "documentUrl",
      "url",
      "link"
    ]));
    if (archivoFinalAdmin) {
      payload.archivo_final = archivoFinalAdmin;
      payload.raw_data.archivoFinal = archivoFinalAdmin;
      payload.raw_data.archivo_final = archivoFinalAdmin;
    }
    if (finalizado) {
      payload.fecha_finalizacion = solicitud.fecha_finalizacion || now;
      payload.raw_data.fecha_terminado = payload.raw_data.fecha_terminado || now;
      payload.raw_data.fecha_finalizado = payload.raw_data.fecha_finalizado || now;
      payload.raw_data.medicion_tiempo_inicio = payload.raw_data.medicion_tiempo_inicio || startDateForSolicitud(solicitud)?.toISOString() || now;
      payload.raw_data.medicion_tiempo_fin = payload.raw_data.medicion_tiempo_fin || now;
    }

    await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(payload)
    });

    let premiumUsageRestored = null;
    if (payload.estatus && isPremiumUsageReturnStatus(payload.estatus)) {
      premiumUsageRestored = await restorePremiumUsageForSolicitud({
        ...solicitud,
        estatus: payload.estatus,
        finalizado: payload.finalizado ?? solicitud.finalizado,
        raw_data: payload.raw_data
      }, payload.estatus);
    }

    res.json({
      success: true,
      premium_usage_restored: premiumUsageRestored?.restored === true,
      premium_usage_restored_field: premiumUsageRestored?.field || null
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/requests/:id/resend-n8n", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const id = req.params.id;
    const solicitud = await getSupabaseSolicitudByPanelId(id);

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    const now = new Date().toISOString();
    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const n8nResult = await notifyN8n(buildN8nSolicitudPayload(solicitud, "admin_panel_resend"));

    await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
          raw_data: {
            ...currentRaw,
            n8n_ok: n8nResult.ok,
            n8n_status: n8nResult.status,
            n8n_error: n8nResult.error || null,
            n8n_response: n8nResult.response || "",
            n8n_reenviado_admin: true,
            n8n_ultimo_envio: now
          }
        })
    });

    res.json({
      success: true,
      n8n_ok: n8nResult.ok,
      n8n_status: n8nResult.status,
      n8n_error: n8nResult.error || null
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/requests/:id/refund", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const id = req.params.id;
    const solicitud = await getSupabaseSolicitudByPanelId(id);

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    if (solicitud.reembolsado === true) {
      res.json({
        success: true,
        already_refunded: true,
        monto_reembolsado: Number(solicitud.monto_reembolsado || solicitud.costo || 0)
      });
      return;
    }

    const monto = Math.abs(Number(solicitud.costo || 0));
    const asesor = await getSupabaseAsesorByUid(solicitud.firebase_uid);

    if (!asesor) {
      const error = new Error("No se encontr� el asesor para reembolsar.");
      error.statusCode = 404;
      error.errorCode = "ASESOR_NOT_FOUND";
      throw error;
    }

    const saldoAntes = Number(asesor.saldo_actual || 0);
    const saldoDespues = saldoAntes + monto;
    const now = new Date().toISOString();

    await supabaseRequest(`asesores?firebase_uid=eq.${supabaseEq(solicitud.firebase_uid)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ saldo_actual: saldoDespues })
    });

    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        reembolsado: true,
        monto_reembolsado: monto,
        raw_data: {
          ...currentRaw,
          reembolsado: true,
          monto_reembolsado: monto,
          fecha_reembolso: now,
          reembolso_origen: "admin_panel"
        }
      })
    });

    await insertSupabaseMovimientoSaldo({
      firebase_uid: solicitud.firebase_uid,
      email: solicitud.email || asesor.email || "",
      tipo: "reembolso",
      monto,
      saldo_antes: saldoAntes,
      saldo_despues: saldoDespues,
      descripcion: `Reembolso admin: ${solicitud.tipo || "tramite"}`,
      referencia_tipo: "solicitud",
      referencia_id: solicitud.firebase_id || solicitud.id,
      origen: "admin_panel",
      fecha_movimiento: now
    });

    res.json({
      success: true,
      monto_reembolsado: monto,
      saldo_anterior: saldoAntes,
      saldo_nuevo: saldoDespues
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/n8n/requests/:id/final-document", async (req, res) => {
  try {
    validateAdminToken(req);
    const id = req.params.id;
    const solicitud = await getSupabaseSolicitudByPanelId(id);

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    const body = req.body || {};
    const archivoFinal = normalizeString(
      getN8nBodyField(body, [
        "archivo_final",
        "archivoFinal",
        "archivoUrl",
        "document_url",
        "documentUrl",
        "url",
        "link"
      ])
    );

    if (!archivoFinal) {
      const error = new Error("Falta la URL del documento final.");
      error.statusCode = 400;
      error.errorCode = "FINAL_DOCUMENT_URL_REQUIRED";
      throw error;
    }

    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const estatus = normalizeString(body.estatus || "Terminado") || "Terminado";
    const now = new Date().toISOString();

    const updated = await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        archivo_final: archivoFinal,
        estatus,
        finalizado: true,
        fecha_finalizacion: now,
        raw_data: {
          ...currentRaw,
          archivoFinal,
          archivo_final: archivoFinal,
          n8n_documento_subido: true,
          n8n_fecha_documento: now,
          medicion_tiempo_inicio: currentRaw.medicion_tiempo_inicio || startDateForSolicitud(solicitud)?.toISOString() || now,
          medicion_tiempo_fin: now,
          n8n_origen: normalizeString(body.origen || "n8n")
        }
      })
    });

    res.json({
      success: true,
      request: mapSupabaseAdminSolicitud(updated?.[0] || solicitud)
    });
  } catch (error) {
    sendError(res, error);
  }
});

function normalizeLookupValue(value) {
  return normalizeString(value)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

function collectLookupValues(value, out = []) {
  if (value === null || value === undefined) return out;

  if (Array.isArray(value)) {
    value.forEach((item) => collectLookupValues(item, out));
    return out;
  }

  if (typeof value === "object") {
    Object.values(value).forEach((item) => collectLookupValues(item, out));
    return out;
  }

  const normalized = normalizeLookupValue(value);
  if (normalized && normalized !== "NA" && normalized !== "SN") out.push(normalized);
  return out;
}

function resolveArchivoFinal(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const candidatos = [
    row?.archivo_final,
    raw.archivoFinal,
    raw.archivo_final,
    raw.archivoUrl,
    raw.document_url,
    raw.documentUrl,
    raw.url,
    raw.link
  ];

  for (const candidato of candidatos) {
    const url = normalizeString(candidato);
    if (/^https?:\/\//i.test(url)) return url;
    if (/^\/\//.test(url)) return `https:${url}`;
  }

  return "";
}

function getN8nBodyField(body, names) {
  const sources = [
    body,
    body?.body,
    body?.json,
    body?.data,
    body?.payload
  ].filter((source) => source && typeof source === "object");

  for (const source of sources) {
    for (const name of names) {
      if (source[name] !== undefined && source[name] !== null && normalizeString(source[name])) {
        return source[name];
      }
    }
  }

  return "";
}

function solicitudCoincideConDocumentoN8n(solicitud, body) {
  const raw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
  const detalles = solicitud.detalles_extra && typeof solicitud.detalles_extra === "object" ? solicitud.detalles_extra : {};
  const cuestionario = solicitud.cuestionario && typeof solicitud.cuestionario === "object" ? solicitud.cuestionario : {};
  const bolsa = {
    ...raw,
    ...detalles,
    ...cuestionario,
    curp: solicitud.curp || raw.curp || detalles.curp || cuestionario.curp,
    nss: solicitud.nss || raw.nss || detalles.nss || cuestionario.nss,
    rfc: solicitud.rfc || raw.rfc || detalles.rfc || cuestionario.rfc
  };

  const curp = normalizeLookupValue(getN8nBodyField(body, ["curp", "CURP"]));
  const rfc = normalizeLookupValue(getN8nBodyField(body, ["rfc", "RFC"]));
  const nss = normalizeLookupValue(getN8nBodyField(body, ["nss", "NSS"]));
  const valorDetectado = normalizeLookupValue(getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"]));
  const idCorto = normalizeLookupValue(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]));
  const serviceNumber = normalizeLookupValue(getN8nBodyField(body, ["service_number", "numero_servicio", "num_servicio"]));
  const quotedMessageId = normalizeString(getN8nBodyField(body, ["quoted_message_id", "provider_message_id", "green_message_id"]));
  const linkedMessageId = normalizeString(solicitud.green_message_id || raw.green_message_id);

  const valoresSolicitud = collectLookupValues(bolsa);

  if (quotedMessageId && linkedMessageId === quotedMessageId) return true;
  if (curp && valoresSolicitud.includes(curp)) return true;
  if (rfc && valoresSolicitud.includes(rfc)) return true;
  if (nss && valoresSolicitud.includes(nss)) return true;
  if (serviceNumber && valoresSolicitud.includes(serviceNumber)) return true;
  if (valorDetectado && valoresSolicitud.includes(valorDetectado)) return true;
  if (idCorto && valoresSolicitud.some((value) => value.startsWith(idCorto) || value.includes(idCorto))) return true;
  return false;
}

async function getN8nDocumentCandidateRows(body) {
  const curp = normalizeLookupValue(getN8nBodyField(body, ["curp", "CURP"]));
  const nss = normalizeLookupValue(getN8nBodyField(body, ["nss", "NSS"]));
  const idCorto = normalizeLookupValue(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]));
  const quotedMessageId = normalizeString(getN8nBodyField(body, ["quoted_message_id", "provider_message_id", "green_message_id"]));
  const directQueries = [];

  if (quotedMessageId) {
    directQueries.push(`solicitudes?green_message_id=eq.${supabaseEq(quotedMessageId)}&select=*&order=fecha.desc.nullslast&limit=50`);
  }
  if (curp) {
    directQueries.push(`solicitudes?curp=eq.${supabaseEq(curp)}&select=*&order=fecha.desc.nullslast&limit=50`);
  }
  if (nss) {
    directQueries.push(`solicitudes?nss=eq.${supabaseEq(nss)}&select=*&order=fecha.desc.nullslast&limit=50`);
  }
  if (!curp && idCorto && /^[A-Z]{4}\d{6}$/.test(idCorto)) {
    directQueries.push(`solicitudes?curp=like.${supabaseEq(`${idCorto}*`)}&select=*&order=fecha.desc.nullslast&limit=50`);
  }

  const directRows = [];
  const seenIds = new Set();
  for (const query of directQueries) {
    const rows = await supabaseRequest(query);
    for (const row of rows || []) {
      const key = normalizeString(row.id || row.firebase_id);
      if (!key || seenIds.has(key)) continue;
      seenIds.add(key);
      directRows.push(row);
    }
  }

  // Una coincidencia directa puede ser una solicitud histórica ya terminada,
  // mientras la solicitud pendiente conserva el identificador dentro de
  // detalles_extra, cuestionario o raw_data. Incluimos también las pendientes
  // recientes y deduplicamos para no detener la búsqueda en el registro viejo.
  const fallbackRows = await supabaseRequest(
    "solicitudes?finalizado=eq.false&select=*&order=fecha.desc.nullslast&limit=1000",
    { timeoutMs: 22000 }
  );
  for (const row of fallbackRows || []) {
    const key = normalizeString(row.id || row.firebase_id);
    if (!key || seenIds.has(key)) continue;
    seenIds.add(key);
    directRows.push(row);
  }
  return directRows;
}

app.post("/api/v1/n8n/final-document/import", async (req, res) => {
  try {
    validateAdminToken(req);

    const body = req.body || {};
    const sourceChatId = normalizeString(getN8nBodyField(body, ["source_chat_id", "sourceChatId", "chat_id"]));
    if (sourceChatId && !FINAL_DOCUMENT_PROVIDER_CHATS.has(sourceChatId)) {
      const error = new Error("El documento proviene de un chat no autorizado.");
      error.statusCode = 403;
      error.errorCode = "N8N_SOURCE_CHAT_NOT_AUTHORIZED";
      error.details = { source_chat_id: sourceChatId };
      throw error;
    }
    const archivoTemporal = normalizeString(
      getN8nBodyField(body, [
        "archivoUrl",
        "archivo_url",
        "downloadUrl",
        "download_url",
        "document_url",
        "documentUrl",
        "url",
        "link"
      ])
    );

    if (!archivoTemporal) {
      const error = new Error("Falta la URL temporal del documento.");
      error.statusCode = 400;
      error.errorCode = "REMOTE_DOCUMENT_URL_REQUIRED";
      throw error;
    }

    const hasSearchKey = [
      getN8nBodyField(body, ["curp", "CURP"]),
      getN8nBodyField(body, ["rfc", "RFC"]),
      getN8nBodyField(body, ["nss", "NSS"]),
      getN8nBodyField(body, ["service_number", "numero_servicio", "num_servicio"]),
      getN8nBodyField(body, ["quoted_message_id", "provider_message_id", "green_message_id"]),
      getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"]),
      getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"])
    ].some((value) => Boolean(normalizeString(value)));

    if (!hasSearchKey) {
      const error = new Error("Falta CURP, RFC, NSS, número de servicio o mensaje citado para localizar la solicitud.");
      error.statusCode = 400;
      error.errorCode = "N8N_LOOKUP_KEY_REQUIRED";
      throw error;
    }

    const rows = await getN8nDocumentCandidateRows(body);

    const candidatos = (rows || [])
      .filter(isMeaningfulAdminSolicitud)
      .filter((row) => {
        if (sourceChatId !== RFC_DOCUMENT_FALLBACK_CHAT_ID) return true;
        const tipo = normalizeForCompare(row.tipo || row.raw_data?.tipo || "");
        if (tipo.includes("localizacion") && tipo.includes("idcif")) return false;
        return tipo.includes("rfc verificable") ||
          (tipo.includes("rfc") && tipo.includes("idcif")) ||
          (tipo.includes("rfc") && (tipo.includes("clon") || tipo.includes("clone")));
      })
      .filter((row) => {
        const estatus = normalizeForCompare(row.estatus || row.raw_data?.estatus || "");
        const archivoFinalColumna = normalizeString(row.archivo_final);
        const archivoFinalRaw = normalizeString(row.raw_data?.archivo_final || row.raw_data?.archivoFinal);
        const estaTerminada = row.finalizado === true || estatus.includes("termin") || estatus.includes("finaliz");
        // Un archivo dentro de raw_data no demuestra por sí solo que la
        // solicitud terminó: algunos trámites guardan ahí archivos de entrada.
        if (archivoFinalColumna) return false;
        if (archivoFinalRaw && estaTerminada) return false;
        if (estaTerminada) return false;
        return solicitudCoincideConDocumentoN8n(row, body);
      });

    if (!candidatos.length) {
      const error = new Error("No se encontro una solicitud pendiente que coincida con el documento.");
      error.statusCode = 404;
      error.errorCode = "N8N_REQUEST_NOT_FOUND";
      error.details = {
        received: {
          curp: normalizeString(getN8nBodyField(body, ["curp", "CURP"])),
          rfc: normalizeString(getN8nBodyField(body, ["rfc", "RFC"])),
          nss: normalizeString(getN8nBodyField(body, ["nss", "NSS"])),
          service_number: normalizeString(getN8nBodyField(body, ["service_number", "numero_servicio", "num_servicio"])),
          quoted_message_id: normalizeString(getN8nBodyField(body, ["quoted_message_id", "provider_message_id", "green_message_id"])),
          source_chat_id: sourceChatId,
          file_name: normalizeString(getN8nBodyField(body, ["file_name", "archivo_nombre", "archivoNombreOriginal"])),
          valorDetectado: normalizeString(getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"])),
          idCorto: normalizeString(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]))
        },
        scanned: (rows || []).length
      };
      throw error;
    }

    if (candidatos.length > 1) {
      const error = new Error("Se encontraron varias solicitudes pendientes para el documento; no se modificó ninguna.");
      error.statusCode = 409;
      error.errorCode = "N8N_REQUEST_AMBIGUOUS";
      error.details = {
        source_chat_id: sourceChatId,
        file_name: normalizeString(getN8nBodyField(body, ["file_name", "archivo_nombre", "archivoNombreOriginal"])),
        matched_count: candidatos.length,
        candidate_ids: candidatos.slice(0, 10).map((row) => row.firebase_id || row.id)
      };
      throw error;
    }

    const archivoFinal = await uploadRemoteUrlToCloudinary(archivoTemporal, "novyra/documentos-finales");
    const solicitud = candidatos[0];
    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const estatus = normalizeString(body.estatus || "Terminado") || "Terminado";
    const now = new Date().toISOString();
    const id = solicitud.firebase_id || solicitud.id;

    const updated = await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        archivo_final: archivoFinal,
        estatus,
        finalizado: true,
        fecha_finalizacion: now,
        raw_data: {
          ...currentRaw,
          archivoFinal,
          archivo_final: archivoFinal,
          archivo_url_temporal: archivoTemporal,
          n8n_documento_subido: true,
          n8n_cloudinary_import: true,
          n8n_fecha_documento: now,
          medicion_tiempo_inicio: currentRaw.medicion_tiempo_inicio || startDateForSolicitud(solicitud)?.toISOString() || now,
          medicion_tiempo_fin: now,
          n8n_origen: normalizeString(body.origen || "n8n"),
          n8n_resuelto_por: {
            curp: normalizeString(getN8nBodyField(body, ["curp", "CURP"])),
            rfc: normalizeString(getN8nBodyField(body, ["rfc", "RFC"])),
            nss: normalizeString(getN8nBodyField(body, ["nss", "NSS"])),
            service_number: normalizeString(getN8nBodyField(body, ["service_number", "numero_servicio", "num_servicio"])),
            quoted_message_id: normalizeString(getN8nBodyField(body, ["quoted_message_id", "provider_message_id", "green_message_id"])),
            source_chat_id: sourceChatId,
            valorDetectado: normalizeString(getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"])),
            idCorto: normalizeString(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]))
          }
        }
      })
    });

    res.json({
      success: true,
      resolved_id: id,
      matched_count: candidatos.length,
      archivo_final: archivoFinal,
      request: mapSupabaseAdminSolicitud(updated?.[0] || solicitud)
    });
  } catch (error) {
    sendError(res, error);
  }
});

function getRemoteFinalDocumentCandidate(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const candidatos = [
    raw.archivo_url_temporal,
    raw.archivoUrl,
    raw.downloadUrl,
    raw.download_url,
    raw.document_url,
    raw.documentUrl,
    raw.url,
    raw.link,
    row?.archivo_final,
    raw.archivoFinal,
    raw.archivo_final
  ];

  for (const candidato of candidatos) {
    const url = normalizeString(candidato);
    if (/^https?:\/\//i.test(url) && !/res\.cloudinary\.com/i.test(url)) return url;
  }

  return "";
}

app.post("/api/v1/admin/backfill-cloudinary-final-documents", async (req, res) => {
  try {
    validateAdminToken(req);

    const body = req.body || {};
    const dryRun = body.dry_run !== false;
    const limit = Math.min(Math.max(Number(body.limit || 25), 1), 100);
    const startAfter = normalizeString(body.start_after || "");
    const dateFrom = normalizeString(body.date_from || "");
    const dateTo = normalizeString(body.date_to || "");
    const filter = [
      "select=*",
      "order=fecha.asc",
      `limit=${limit}`
    ];

    if (dateFrom) {
      filter.push(`fecha=gte.${encodeURIComponent(dateFrom)}`);
    }

    if (dateTo) {
      filter.push(`fecha=lt.${encodeURIComponent(dateTo)}`);
    }

    if (startAfter) {
      filter.push(`fecha=gt.${encodeURIComponent(startAfter)}`);
    }

    const rows = await supabaseRequest(`solicitudes?${filter.join("&")}`);
    const processed = [];
    const skipped = [];
    const errors = [];

    for (const row of rows || []) {
      const id = row.firebase_id || row.id;
      const currentFinal = resolveArchivoFinal(row);
      const remoteUrl = getRemoteFinalDocumentCandidate(row);
      const isCloudinary = /res\.cloudinary\.com/i.test(currentFinal);

      if (isCloudinary) {
        skipped.push({ id, email: row.email || "", reason: "ya_cloudinary", archivo_final: currentFinal });
        continue;
      }

      if (!remoteUrl) {
        skipped.push({ id, email: row.email || "", reason: "sin_url_remota" });
        continue;
      }

      if (dryRun) {
        processed.push({
          id,
          email: row.email || "",
          tipo: row.tipo || "",
          archivo_actual: currentFinal || "",
          archivo_remoto: remoteUrl,
          archivo_nuevo: null
        });
        continue;
      }

      try {
        const archivoFinal = await uploadRemoteUrlToCloudinary(remoteUrl, "novyra/documentos-finales");
        const currentRaw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
        const now = new Date().toISOString();

        await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({
            archivo_final: archivoFinal,
            raw_data: {
              ...currentRaw,
              archivoFinal,
              archivo_final: archivoFinal,
              archivo_url_temporal: remoteUrl,
              cloudinary_backfill: true,
              cloudinary_backfill_fecha: now
            }
          })
        });

        processed.push({
          id,
          email: row.email || "",
          tipo: row.tipo || "",
          archivo_actual: currentFinal || "",
          archivo_remoto: remoteUrl,
          archivo_nuevo: archivoFinal
        });
      } catch (error) {
        errors.push({
          id,
          email: row.email || "",
          tipo: row.tipo || "",
          archivo_remoto: remoteUrl,
          error: error.message,
          error_code: error.errorCode || "BACKFILL_UPLOAD_FAILED"
        });
      }
    }

    res.json({
      success: true,
      dry_run: dryRun,
      processed_count: processed.length,
      skipped_count: skipped.length,
      error_count: errors.length,
      limit,
      start_after: startAfter || null,
      date_from: dateFrom || null,
      date_to: dateTo || null,
      next_start_after: rows?.length ? rows[rows.length - 1].fecha || null : null,
      processed,
      skipped,
      errors
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/n8n/final-document/resolve", async (req, res) => {
  try {
    validateAdminToken(req);

    const body = req.body || {};
    const archivoFinal = normalizeString(
      getN8nBodyField(body, [
        "archivo_final",
        "archivoFinal",
        "archivoUrl",
        "document_url",
        "documentUrl",
        "url",
        "link"
      ])
    );

    if (!archivoFinal) {
      const error = new Error("Falta la URL del documento final.");
      error.statusCode = 400;
      error.errorCode = "FINAL_DOCUMENT_URL_REQUIRED";
      throw error;
    }

    const hasSearchKey = [
      getN8nBodyField(body, ["curp", "CURP"]),
      getN8nBodyField(body, ["rfc", "RFC"]),
      getN8nBodyField(body, ["nss", "NSS"]),
      getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"]),
      getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"])
    ].some((value) => Boolean(normalizeString(value)));

    if (!hasSearchKey) {
      const error = new Error("Falta CURP, RFC, NSS o idCorto para localizar la solicitud.");
      error.statusCode = 400;
      error.errorCode = "N8N_LOOKUP_KEY_REQUIRED";
      throw error;
    }

    const rows = await supabaseRequest(
      "solicitudes?select=*&order=fecha.desc&limit=5000"
    );

    const candidatos = (rows || [])
      .filter(isMeaningfulAdminSolicitud)
      .filter((row) => {
        const estatus = normalizeForCompare(row.estatus || row.raw_data?.estatus || "");
        const archivoActual = normalizeString(row.archivo_final || row.raw_data?.archivo_final || row.raw_data?.archivoFinal);
        if (archivoActual) return false;
        if (row.finalizado === true && estatus.includes("termin")) return false;
        return solicitudCoincideConDocumentoN8n(row, body);
      });

    if (!candidatos.length) {
      const error = new Error("No se encontro una solicitud pendiente que coincida con el documento.");
      error.statusCode = 404;
      error.errorCode = "N8N_REQUEST_NOT_FOUND";
      error.details = {
        received: {
          curp: normalizeString(getN8nBodyField(body, ["curp", "CURP"])),
          rfc: normalizeString(getN8nBodyField(body, ["rfc", "RFC"])),
          nss: normalizeString(getN8nBodyField(body, ["nss", "NSS"])),
          valorDetectado: normalizeString(getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"])),
          idCorto: normalizeString(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]))
        },
        scanned: (rows || []).length
      };
      throw error;
    }

    if (candidatos.length > 1) {
      console.warn("n8n final-document resolve encontro multiples candidatos; se usara el mas reciente", {
        total: candidatos.length,
        ids: candidatos.slice(0, 5).map((row) => row.firebase_id || row.id)
      });
    }

    const solicitud = candidatos[0];
    const currentRaw = solicitud.raw_data && typeof solicitud.raw_data === "object" ? solicitud.raw_data : {};
    const estatus = normalizeString(body.estatus || "Terminado") || "Terminado";
    const now = new Date().toISOString();
    const id = solicitud.firebase_id || solicitud.id;

    const updated = await supabaseRequest(`solicitudes?${supabaseSolicitudFilterByPanelId(id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        archivo_final: archivoFinal,
        estatus,
        finalizado: true,
        fecha_finalizacion: now,
        raw_data: {
          ...currentRaw,
          archivoFinal,
          archivo_final: archivoFinal,
          n8n_documento_subido: true,
          n8n_fecha_documento: now,
          medicion_tiempo_inicio: currentRaw.medicion_tiempo_inicio || startDateForSolicitud(solicitud)?.toISOString() || now,
          medicion_tiempo_fin: now,
          n8n_origen: normalizeString(body.origen || "n8n"),
          n8n_resuelto_por: {
            curp: normalizeString(getN8nBodyField(body, ["curp", "CURP"])),
            rfc: normalizeString(getN8nBodyField(body, ["rfc", "RFC"])),
            nss: normalizeString(getN8nBodyField(body, ["nss", "NSS"])),
            valorDetectado: normalizeString(getN8nBodyField(body, ["valorDetectado", "valor_detectado", "VALOR_DETECTADO"])),
            idCorto: normalizeString(getN8nBodyField(body, ["idCorto", "id_corto", "IDCORTO"]))
          }
        }
      })
    });

    res.json({
      success: true,
      resolved_id: id,
      matched_count: candidatos.length,
      request: mapSupabaseAdminSolicitud(updated?.[0] || solicitud)
    });
  } catch (error) {
    sendError(res, error);
  }
});

async function getInactiveBalanceCandidates(days = 29, limit = 1000) {
  const safeDays = Math.min(Math.max(Number(days || 29), 1), 365);
  const safeLimit = Math.min(Math.max(Number(limit || 1000), 1), 5000);
  const cutoffMs = Date.now() - (safeDays * 24 * 60 * 60 * 1000);
  const rows = await supabaseRequest(
    `asesores?select=id,firebase_uid,email,nombre,saldo_actual,activo,fecha_actualizacion,fecha_registro,raw_data&saldo_actual=gt.0&limit=${safeLimit}`,
    { timeoutMs: 22000 }
  );

  return (rows || []).map((row) => {
    const raw = row.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
    const lastValue = raw.ultima_conexion_panel || raw.ultima_actividad || row.fecha_actualizacion || row.fecha_registro || raw.fechaRegistro || raw.fecha_registro;
    const lastDate = lastValue ? new Date(lastValue) : null;
    const lastMs = lastDate && !Number.isNaN(lastDate.getTime()) ? lastDate.getTime() : 0;
    return {
      id: row.id,
      firebase_uid: row.firebase_uid || "",
      email: row.email || raw.email || "",
      nombre: row.nombre || raw.nombre || "",
      saldo_actual: Number(row.saldo_actual || 0),
      activo: row.activo !== false,
      ultima_actividad: lastDate && !Number.isNaN(lastDate.getTime()) ? lastDate.toISOString() : null,
      dias_inactivo: lastMs ? Math.floor((Date.now() - lastMs) / (24 * 60 * 60 * 1000)) : null,
      raw_data: raw,
      caducable: !lastMs || lastMs < cutoffMs
    };
  }).filter((row) => row.caducable && row.saldo_actual > 0);
}

app.get("/api/v1/admin/panel/inactive-users", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const days = Number(req.query.days || 29);
    const limit = Number(req.query.limit || 1000);
    const rows = await getInactiveBalanceCandidates(days, limit);
    res.json({
      success: true,
      days: Math.min(Math.max(days || 29, 1), 365),
      count: rows.length,
      total_saldo_caducable: Number(rows.reduce((sum, row) => sum + Number(row.saldo_actual || 0), 0).toFixed(2)),
      rows: rows.map(({ raw_data, ...row }) => row)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/inactive-users/expire-balances", async (req, res) => {
  try {
    validateAdminToken(req);
    const dryRun = req.body?.dry_run !== false;
    const days = Number(req.body?.days || 29);
    const limit = Number(req.body?.limit || 200);
    const confirmText = normalizeString(req.body?.confirm_text || "").toUpperCase();
    const rows = await getInactiveBalanceCandidates(days, limit);

    if (!dryRun && confirmText !== "CADUCAR SALDOS") {
      const error = new Error("Para aplicar caducidad escribe confirm_text: CADUCAR SALDOS.");
      error.statusCode = 400;
      error.errorCode = "EXPIRE_BALANCE_CONFIRMATION_REQUIRED";
      throw error;
    }

    const applied = [];
    for (const row of rows) {
      if (!dryRun) {
        await supabaseRequest(`asesores?id=eq.${supabaseEq(row.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          timeoutMs: 12000,
          body: JSON.stringify({
            saldo_actual: 0,
            fecha_actualizacion: new Date().toISOString(),
            raw_data: {
              ...row.raw_data,
              saldo_caducado: true,
              saldo_caducado_monto: row.saldo_actual,
              saldo_caducado_fecha: new Date().toISOString(),
              saldo_caducado_motivo: `Sin uso del panel por ${Math.min(Math.max(days || 29, 1), 365)} dias o mas`
            }
          })
        });
      }
      applied.push({
        firebase_uid: row.firebase_uid,
        email: row.email,
        nombre: row.nombre,
        saldo_caducado: row.saldo_actual,
        ultima_actividad: row.ultima_actividad,
        dias_inactivo: row.dias_inactivo
      });
    }

    res.json({
      success: true,
      dry_run: dryRun,
      days: Math.min(Math.max(days || 29, 1), 365),
      applied_count: applied.length,
      total_saldo_caducado: Number(applied.reduce((sum, row) => sum + Number(row.saldo_caducado || 0), 0).toFixed(2)),
      applied
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/admin/panel/notices", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const rows = await supabaseRequest("avisos?select=*&limit=300", { timeoutMs: 12000 });
    res.json({ success: true, rows: sortNotices(rows) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/notices", async (req, res) => {
  try {
    const staff = validateStaffOrAdmin(req);
    if (staff.role !== "admin") {
      const error = new Error("No autorizado.");
      error.statusCode = 403;
      error.errorCode = "ADMIN_ONLY";
      throw error;
    }

    const titulo = normalizeString(req.body?.titulo || req.body?.title || "");
    const mensaje = normalizeString(req.body?.mensaje || req.body?.texto || req.body?.message || "");
    const tipo = normalizeString(req.body?.tipo || "info").toLowerCase();
    const fijado = req.body?.fijado === true;
    const now = new Date().toISOString();
    const firebaseId = crypto.randomUUID();

    if (!titulo || !mensaje) {
      const error = new Error("Completa titulo y mensaje del aviso.");
      error.statusCode = 400;
      error.errorCode = "NOTICE_REQUIRED_FIELDS";
      throw error;
    }

    const row = {
      firebase_id: firebaseId,
      titulo,
      mensaje,
      tipo,
      activo: true,
      fijado,
      creado: now,
      raw_data: {
        titulo,
        mensaje,
        tipo,
        activo: true,
        fijado,
        creado: now,
        origen: "admin_backend"
      }
    };

    const rows = await supabaseRequest("avisos?select=*", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify([row]),
      timeoutMs: 12000
    });

    res.status(201).json({ success: true, notice: mapSupabaseNotice(rows?.[0] || row) });
  } catch (error) {
    sendError(res, error);
  }
});

app.patch("/api/v1/admin/panel/notices/:id", async (req, res) => {
  try {
    const staff = validateStaffOrAdmin(req);
    if (staff.role !== "admin") {
      const error = new Error("No autorizado.");
      error.statusCode = 403;
      error.errorCode = "ADMIN_ONLY";
      throw error;
    }

    const rawPatch = { actualizado: new Date().toISOString() };
    const patch = {};
    if (typeof req.body?.activo === "boolean") { patch.activo = req.body.activo; rawPatch.activo = req.body.activo; }
    if (typeof req.body?.fijado === "boolean") { patch.fijado = req.body.fijado; rawPatch.fijado = req.body.fijado; }
    if (req.body?.titulo !== undefined) { patch.titulo = normalizeString(req.body.titulo); rawPatch.titulo = patch.titulo; }
    if (req.body?.mensaje !== undefined) { patch.mensaje = normalizeString(req.body.mensaje); rawPatch.mensaje = patch.mensaje; }
    if (req.body?.tipo !== undefined) { patch.tipo = normalizeString(req.body.tipo).toLowerCase(); rawPatch.tipo = patch.tipo; }
    patch.raw_data = rawPatch;

    const rows = await updateSupabaseNoticeByAnyId(req.params.id, patch);
    if (!rows.length) {
      const error = new Error("No se encontro el aviso.");
      error.statusCode = 404;
      error.errorCode = "NOTICE_NOT_FOUND";
      throw error;
    }
    res.json({ success: true, notice: mapSupabaseNotice(rows[0]) });
  } catch (error) {
    sendError(res, error);
  }
});

app.delete("/api/v1/admin/panel/notices/:id", async (req, res) => {
  try {
    const staff = validateStaffOrAdmin(req);
    if (staff.role !== "admin") {
      const error = new Error("No autorizado.");
      error.statusCode = 403;
      error.errorCode = "ADMIN_ONLY";
      throw error;
    }
    await deleteSupabaseNoticeByAnyId(req.params.id);
    res.json({ success: true });
  } catch (error) {
    sendError(res, error);
  }
});
app.get("/api/v1/admin/panel/chat", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const rows = await supabaseRequest(
      "chat_soporte?select=*&order=fecha.desc&limit=500",
      { timeoutMs: 18000 }
    );
    res.json({ success: true, rows: (rows || []).map(mapSupabaseChat) });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/admin/panel/chat/:uid", async (req, res) => {
  try {
    validateStaffOrAdmin(req);
    const uid = normalizeString(req.params.uid);
    if (!uid) {
      const error = new Error("Falta UID de usuario.");
      error.statusCode = 400;
      error.errorCode = "CHAT_UID_REQUIRED";
      throw error;
    }
    const rows = await supabaseRequest(
      `chat_soporte?firebase_uid=eq.${supabaseEq(uid)}&select=*&order=fecha.asc&limit=200`,
      { timeoutMs: 18000 }
    );
    res.json({ success: true, rows: (rows || []).map(mapSupabaseChat) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/panel/chat/:uid/reply", async (req, res) => {
  try {
    const staff = validateStaffOrAdmin(req);
    const uid = normalizeString(req.params.uid);
    const texto = normalizeString(req.body?.texto || req.body?.nota_admin || "");
    const estado = normalizeString(req.body?.estado_aclaracion || req.body?.estado || "atendida").toLowerCase();
    const estadosPermitidos = new Set(["atendida", "reembolsada", "improcedente", "en_revision"]);

    if (!uid) {
      const error = new Error("Falta UID de usuario.");
      error.statusCode = 400;
      error.errorCode = "CHAT_UID_REQUIRED";
      throw error;
    }
    if (!estadosPermitidos.has(estado)) {
      const error = new Error("Estado de aclaracion invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CLARIFICATION_STATUS";
      throw error;
    }
    if (!texto || texto.length > 2000) {
      const error = new Error("Escribe una nota para el usuario.");
      error.statusCode = 400;
      error.errorCode = "ADMIN_REPLY_REQUIRED";
      throw error;
    }

    const prevRows = await supabaseRequest(
      `chat_soporte?firebase_uid=eq.${supabaseEq(uid)}&select=*&order=fecha.desc&limit=1`,
      { timeoutMs: 12000 }
    );
    const last = prevRows?.[0] || null;
    const lastRaw = last?.raw_data && typeof last.raw_data === "object" ? last.raw_data : {};
    const now = new Date().toISOString();
    const email = normalizeString(req.body?.email || last?.email || lastRaw.email || "");

    if (last) {
      await supabaseRequest(`chat_soporte?id=eq.${supabaseEq(last.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        timeoutMs: 12000,
        body: JSON.stringify({
          respondido: estado !== "en_revision",
          raw_data: {
            ...lastRaw,
            estado_aclaracion: estado,
            nota_admin: texto,
            fecha_respuesta: now,
            atendido_por: staff.name || staff.username || "admin"
          }
        })
      });
    }

    await supabaseRequest("chat_soporte", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      timeoutMs: 12000,
      body: JSON.stringify([{
        firebase_id: crypto.randomUUID(),
        firebase_uid: uid,
        email,
        remitente: staff.name || staff.username || "admin",
        texto,
        respondido: true,
        fecha: now,
        raw_data: {
          tipo: "respuesta_aclaracion",
          origen: "admin_panel",
          estado_aclaracion: estado,
          nota_admin: texto,
          fecha_respuesta: now,
          atendido_por: staff.name || staff.username || "admin",
          email
        }
      }])
    });

    res.json({ success: true, estado_aclaracion: estado });
  } catch (error) {
    sendError(res, error);
  }
});
app.get("/api/v1/dashboard/balance", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const asesor = await getSupabaseAsesorByUid(auth.uid);

    if (!asesor) {
      const error = new Error("No existe el expediente del asesor.");
      error.statusCode = 404;
      error.errorCode = "ASESOR_NOT_FOUND";
      throw error;
    }

    res.json({
      success: true,
      saldo: Number(asesor.saldo_actual || 0),
      asesor: {
        uid: auth.uid,
        email: auth.email || asesor.email || "",
        nombre: asesor.nombre || ""
      }
    });
  } catch (error) {
    sendError(res, error);
  }
});


app.post("/api/v1/dashboard/premium/activate", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const asesor = await getSupabaseAsesorByUid(auth.uid);

    if (!asesor) {
      const error = new Error("No existe el expediente del asesor.");
      error.statusCode = 404;
      error.errorCode = "ASESOR_NOT_FOUND";
      throw error;
    }

    if (asesor.activo === false) {
      const error = new Error("La cuenta se encuentra inhabilitada.");
      error.statusCode = 403;
      error.errorCode = "ASESOR_DISABLED";
      throw error;
    }

    const planKey = normalizeString(req.body?.plan || req.body?.plan_key || "").toLowerCase();
    const plan = DASHBOARD_PREMIUM_PLANS[planKey];

    if (!plan) {
      const error = new Error("Plan premium no valido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_PREMIUM_PLAN";
      throw error;
    }

    const balanceBefore = Number(asesor.saldo_actual || 0);
    if (balanceBefore < plan.precio) {
      const error = new Error("Saldo insuficiente para activar " + plan.nombre + ".");
      error.statusCode = 402;
      error.errorCode = "INSUFFICIENT_BALANCE";
      throw error;
    }

    const now = new Date();
    const inicio = now.toISOString();
    const fin = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const balanceAfter = Number((balanceBefore - plan.precio).toFixed(2));
    let currentRaw = {};

    if (asesor.raw_data && typeof asesor.raw_data === "object" && !Array.isArray(asesor.raw_data)) {
      currentRaw = asesor.raw_data;
    }

    const premium = {
      activo: true,
      plan: plan.key,
      nombre: plan.nombre,
      precio: plan.precio,
      inicio,
      fin,
      solicitudes_limite: plan.solicitudes_limite,
      solicitudes_usadas: 0,
      infonavit_limite: plan.infonavit_limite,
      infonavit_usadas: 0,
      rfc_gratis_limite: plan.rfc_gratis_limite,
      rfc_gratis_usadas: 0,
      fecha_activacion: inicio
    };

    await supabaseRequest("asesores?id=eq." + supabaseEq(asesor.id), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        saldo_actual: balanceAfter,
        raw_data: {
          ...currentRaw,
          premium
        }
      }),
      timeoutMs: 12000
    });

    await insertSupabaseMovimientoSaldo({
      firebase_uid: auth.uid,
      email: auth.email || asesor.email || "",
      tipo: "cargo_premium",
      monto: -Math.abs(plan.precio),
      saldo_antes: balanceBefore,
      saldo_despues: balanceAfter,
      descripcion: "Activacion de " + plan.nombre,
      referencia: "premium_" + plan.key + "_" + Date.now(),
      origen: "dashboard",
      fecha_movimiento: inicio
    });

    res.json({
      success: true,
      plan: premium,
      saldo_anterior: balanceBefore,
      saldo_nuevo: balanceAfter
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/debug-data", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const asesor = await getSupabaseAsesorByUid(auth.uid);
    const solicitudes = await supabaseRequest(
      `solicitudes?firebase_uid=eq.${supabaseEq(auth.uid)}&select=id&limit=500`
    );

    res.json({
      success: true,
      uid: auth.uid,
      email_token: auth.email || "",
      supabase_schema: SUPABASE_SCHEMA,
      supabase_configurada: Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY),
      asesor_encontrado: Boolean(asesor),
      asesor_email: asesor?.email || "",
      asesor_nombre: asesor?.nombre || "",
      saldo_actual: asesor ? Number(asesor.saldo_actual || 0) : null,
      solicitudes_encontradas: Array.isArray(solicitudes) ? solicitudes.length : 0
    });
  } catch (error) {
    sendError(res, error);
  }
});

function financeSolicitudIdentifier(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const details = row?.detalles_extra && typeof row.detalles_extra === "object" ? row.detalles_extra : {};
  const questionnaire = row?.cuestionario && typeof row.cuestionario === "object" ? row.cuestionario : {};
  const sources = [row || {}, details, questionnaire, raw];
  const fields = [
    ["CURP", ["curp"]],
    ["NSS", ["nss", "numero_nss"]],
    ["RFC", ["rfc"]],
    ["IDCIF", ["idcif", "id_cif"]],
    ["NÚM. SERVICIO", ["service_number", "numero_servicio", "numero_de_servicio"]],
    ["FOLIO", ["folio", "folio_solicitud"]]
  ];
  for (const [label, keys] of fields) {
    for (const source of sources) {
      for (const key of keys) {
        const value = normalizeString(source?.[key]);
        if (value) return `${label}: ${value}`;
      }
    }
  }
  return "";
}

function financeDeliveryTime(row) {
  const raw = row?.raw_data && typeof row.raw_data === "object" ? row.raw_data : {};
  const startedValue = firstValidDateValue(
    row?.fecha,
    row?.fecha_creacion,
    raw.fecha,
    raw.fecha_creacion,
    raw.fechaSolicitud,
    raw.created_at
  );
  const completed = completionDateForSolicitud(row);
  if (!startedValue || !completed) return "";
  const started = new Date(startedValue);
  if (Number.isNaN(started.getTime())) return "";
  const seconds = Math.round((completed.getTime() - started.getTime()) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  if (seconds < 60) return `${Math.max(1, seconds)} seg`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ${seconds % 60} seg`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours} h${minutes ? ` ${minutes} min` : ""}`;
}

function financeMovementDetail(row, { includeDeliveryTime = false } = {}) {
  if (!row) return "";
  const parts = [];
  const identifier = financeSolicitudIdentifier(row);
  const service = normalizeString(row.tipo || row.raw_data?.tipo);
  if (identifier) parts.push(identifier);
  if (service) parts.push(`Trámite: ${service}`);
  if (includeDeliveryTime) {
    const deliveryTime = financeDeliveryTime(row);
    if (deliveryTime) parts.push(`Entregado en: ${deliveryTime}`);
  }
  return parts.join(" • ");
}

app.get("/api/v1/dashboard/finance", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const asesor = await getSupabaseAsesorByUid(auth.uid);

    if (!asesor) {
      const error = new Error("No existe el expediente del asesor.");
      error.statusCode = 404;
      error.errorCode = "ASESOR_NOT_FOUND";
      throw error;
    }

    const uid = supabaseEq(auth.uid);
    const [ledgerRows, solicitudRows, pagoRows] = await Promise.all([
      supabaseRequest(`movimientos_saldo?firebase_uid=eq.${uid}&select=id,tipo,monto,saldo_antes,saldo_despues,descripcion,referencia,origen,fecha_movimiento&order=fecha_movimiento.desc&limit=80`),
      supabaseRequest(`solicitudes?firebase_uid=eq.${uid}&select=id,firebase_id,tipo,costo,monto_reembolsado,reembolsado,estatus,finalizado,curp,nss,fecha,fecha_creacion,fecha_finalizacion,detalles_extra,cuestionario,raw_data&order=fecha.desc&limit=80`),
      supabaseRequest(`notificaciones_pago?firebase_uid=eq.${uid}&select=id,firebase_id,monto,rastreo,estatus,fecha,raw_data&order=fecha.desc&limit=50`)
    ]);

    const ledgerRefs = new Set((ledgerRows || []).map((row) => String(row.referencia || "")).filter(Boolean));

    const solicitudByReference = new Map();
    for (const row of solicitudRows || []) {
      if (row.id) solicitudByReference.set(String(row.id), row);
      if (row.firebase_id) solicitudByReference.set(String(row.firebase_id), row);
    }

    const ledgerMovements = (ledgerRows || []).map((row) => {
      const solicitud = solicitudByReference.get(String(row.referencia || ""));
      const isCharge = Number(row.monto || 0) < 0 || normalizeForCompare(row.tipo).includes("cargo");
      return {
        id: row.id || row.referencia || crypto.randomUUID(),
        tipo_movimiento: row.tipo || "movimiento",
        titulo: row.descripcion || row.tipo || "Movimiento de saldo",
        detalle: financeMovementDetail(solicitud, { includeDeliveryTime: isCharge }),
        monto: Number(row.monto || 0),
        saldo_antes: row.saldo_antes === null || row.saldo_antes === undefined ? null : Number(row.saldo_antes || 0),
        saldo_despues: row.saldo_despues === null || row.saldo_despues === undefined ? null : Number(row.saldo_despues || 0),
        estatus: row.tipo || "",
        origen: row.origen || "Sistema",
        fecha: row.fecha_movimiento || null
      };
    });

    const solicitudMovements = (solicitudRows || []).filter((row) => {
      const ref = String(row.firebase_id || row.id || "");
      return !ref || !ledgerRefs.has(ref);
    }).map((row) => {
      const costo = Number(row.costo || 0);
      const reembolso = Number(row.monto_reembolsado || 0);
      const esReembolso = row.reembolsado === true || reembolso > 0 || String(row.estatus || "").toLowerCase().includes("error");

      return {
        id: row.firebase_id || row.id,
        tipo_movimiento: esReembolso ? "reembolso_tramite" : "cargo_tramite",
        titulo: esReembolso ? `Reembolso: ${row.tipo || "tramite"}` : row.tipo || "Tramite",
        detalle: financeMovementDetail(row, { includeDeliveryTime: !esReembolso }),
        monto: esReembolso ? Math.abs(reembolso || costo) : -Math.abs(costo),
        saldo_antes: null,
        saldo_despues: null,
        estatus: row.estatus || "",
        origen: row.raw_data?.origen || "Dashboard",
        fecha: row.fecha || row.raw_data?.fecha || row.raw_data?.createdAt || null
      };
    });

    const pagoMovements = (pagoRows || []).filter((row) => {
      const ref = String(row.firebase_id || row.id || "");
      return !ref || !ledgerRefs.has(ref);
    }).map((row) => ({
      id: row.firebase_id || row.id,
      tipo_movimiento: "recarga",
      titulo: `Recarga ${row.estatus || "reportada"}`,
      detalle: row.rastreo ? `Rastreo: ${row.rastreo}` : "",
      monto: Math.abs(Number(row.monto || 0)),
      saldo_antes: null,
      saldo_despues: null,
      estatus: row.estatus || "pendiente",
      origen: "Recarga",
      fecha: row.fecha || row.raw_data?.fecha || null
    }));

    const movimientos = [
      ...ledgerMovements,
      ...solicitudMovements,
      ...pagoMovements
    ]
      .filter((m) => m.fecha)
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime())
      .slice(0, 100);

    res.json({
      success: true,
      asesor: {
        uid: auth.uid,
        email: auth.email || asesor.email || "",
        nombre: asesor.nombre || ""
      },
      saldo: Number(asesor.saldo_actual || 0),
      movimientos
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/services", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const asesor = auth.asesor || await getSupabaseAsesorByUid(auth.uid);
    const estimatedTimes = await getDashboardEstimatedTimes();

    res.json({
      success: true,
      prices: DASHBOARD_SERVICE_PRICES,
      catalog: catalogWithEstimatedTimes(estimatedTimes),
      aforeOptions: DASHBOARD_AFORE_OPTIONS,
      premium: getPremiumStatusForClient(asesor?.raw_data)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/requests", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const rows = await supabaseRequest(
      `solicitudes?firebase_uid=eq.${supabaseEq(auth.uid)}&select=id,firebase_id,firebase_uid,email,tipo,costo,estatus,finalizado,reembolsado,monto_reembolsado,curp,nss,archivo_final,fecha,fecha_creacion,fecha_finalizacion,detalles_extra,cuestionario,raw_data&order=fecha.desc&limit=100`
    );

    res.json({
      success: true,
      requests: (rows || []).map(mapSupabaseSolicitud)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/dashboard/requests", async (req, res) => {
  let auth = null;
  let solicitudId = null;

  try {
    auth = await authenticateDashboardUser(req);

    const body = req.body || {};
    const serviceName = normalizeString(body.service_name || body.tipo);
    const serviceDisplayName = normalizeString(body.service_display_name || serviceName);
    const costoSolicitado = Number(body.costo || 0);

    if (!serviceName) {
      const error = new Error("El tramite es obligatorio.");
      error.statusCode = 400;
      error.errorCode = "SERVICE_REQUIRED";
      throw error;
    }

    if (!Number.isFinite(costoSolicitado) || costoSolicitado <= 0 || costoSolicitado > 10000) {
      const error = new Error("Costo de tramite invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_SERVICE_COST";
      throw error;
    }

    const curp = normalizeString(body.curp || "N/A").toUpperCase() || "N/A";
    const nss = normalizeString(body.nss || "N/A") || "N/A";
    const detallesExtra = body.detalles_extra && typeof body.detalles_extra === "object" ? { ...body.detalles_extra } : {};
    const cuestionario = body.cuestionario || "N/A";
    const costoServidor = getDashboardServicePrice(serviceName, detallesExtra);

    const normalizedServiceName = normalizeForCompare(serviceName).toUpperCase();
    const isCitaAfore = ["CITA INVERCAP", "CITA BANAMEX", "CITA COPPEL"].includes(normalizedServiceName);
    if (isCitaAfore) {
      const requiredExtraFields = [
        ["nombre_cliente", "nombre completo"],
        ["motivo_cita", "motivo de la cita"],
        ["calle", "calle"],
        ["numero_exterior", "numero exterior"],
        ["colonia", "colonia"],
        ["municipio", "municipio"],
        ["estado", "estado"],
        ["cp", "codigo postal"]
      ];
      const missingField = requiredExtraFields.find(([key]) => {
        const value = normalizeString(detallesExtra[key]);
        return !value || value.toUpperCase() === "N/A";
      });
      if (missingField) {
        const error = new Error(`Falta el campo ${missingField[1]} para solicitar la cita AFORE.`);
        error.statusCode = 400;
        error.errorCode = "AFORE_APPOINTMENT_FIELD_REQUIRED";
        throw error;
      }
      if (!/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curp)) {
        const error = new Error("La CURP de la cita AFORE no tiene un formato valido.");
        error.statusCode = 400;
        error.errorCode = "AFORE_APPOINTMENT_CURP_INVALID";
        throw error;
      }
      if (!/^\d{11}$/.test(nss)) {
        const error = new Error("El NSS de la cita AFORE debe contener 11 digitos.");
        error.statusCode = 400;
        error.errorCode = "AFORE_APPOINTMENT_NSS_INVALID";
        throw error;
      }
      if (!/^\d{5}$/.test(normalizeString(detallesExtra.cp))) {
        const error = new Error("El codigo postal de la AFORE debe contener 5 digitos.");
        error.statusCode = 400;
        error.errorCode = "AFORE_APPOINTMENT_ZIP_INVALID";
        throw error;
      }

      const preference = normalizeForCompare(detallesExtra.preferencia_fecha_cita).replace(/_/g, " ").toUpperCase();
      if (!["FECHA ESPECIFICA", "LO MAS PRONTO POSIBLE"].includes(preference)) {
        const error = new Error("Selecciona una fecha o la opcion lo mas pronto posible.");
        error.statusCode = 400;
        error.errorCode = "AFORE_APPOINTMENT_DATE_PREFERENCE_REQUIRED";
        throw error;
      }
      detallesExtra.preferencia_fecha_cita = preference === "FECHA ESPECIFICA"
        ? "FECHA_ESPECIFICA"
        : "LO_MAS_PRONTO_POSIBLE";
      if (preference === "FECHA ESPECIFICA") {
        const requestedDate = normalizeString(detallesExtra.fecha_cita_afore);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) || Number.isNaN(new Date(`${requestedDate}T12:00:00`).getTime())) {
          const error = new Error("La fecha solicitada para la cita AFORE no es valida.");
          error.statusCode = 400;
          error.errorCode = "AFORE_APPOINTMENT_DATE_INVALID";
          throw error;
        }
      } else {
        detallesExtra.fecha_cita_afore = "LO MAS PRONTO POSIBLE";
      }
      detallesExtra.numero_interior = normalizeString(detallesExtra.numero_interior) || "NO APLICA";
    }

    if (!Number.isFinite(costoServidor) || costoServidor <= 0) {
      const error = new Error("Tramite no soportado por el catalogo seguro.");
      error.statusCode = 400;
      error.errorCode = "UNSUPPORTED_DASHBOARD_SERVICE";
      throw error;
    }

    if (costoSolicitado !== costoServidor) {
      console.warn("dashboard cost mismatch", {
        uid: auth.uid,
        email: auth.email || auth.asesor.email || "",
        serviceName,
        serviceDisplayName,
        costoSolicitado,
        costoServidor
      });
    }

    const asesor = await getSupabaseAsesorByUid(auth.uid);

    if (!asesor) {
      const error = new Error("No existe el expediente del asesor.");
      error.statusCode = 404;
      error.errorCode = "ASESOR_NOT_FOUND";
      throw error;
    }

    if (asesor.activo === false || asesor.inhabilitado === true) {
      const error = new Error("Tu cuenta se encuentra inhabilitada. Contacta a soporte.");
      error.statusCode = 403;
      error.errorCode = "ASESOR_DISABLED";
      throw error;
    }

    const balanceBefore = Number(asesor.saldo_actual || 0);
    const nowDate = new Date();
    const premiumBenefit = resolvePremiumBenefit(asesor, serviceName, nowDate);
    const costoAplicado = premiumBenefit.applies ? 0 : costoServidor;

    if (balanceBefore < costoAplicado) {
      const error = new Error("Saldo insuficiente.");
      error.statusCode = 402;
      error.errorCode = "INSUFFICIENT_BALANCE";
      throw error;
    }

    const balanceAfter = Number((balanceBefore - costoAplicado).toFixed(2));
    solicitudId = crypto.randomUUID();
    const now = nowDate.toISOString();
    const asesorEmail = auth.email || asesor.email || "";
    const rawSolicitud = {
      origen: "dashboard",
      created_via: "dashboard_backend",
      medicion_tiempo_inicio: now,
      costo_catalogo: costoServidor,
      costo_cobrado: costoAplicado,
      premium_aplicado: premiumBenefit.applies === true,
      premium_beneficio: premiumBenefit.benefit || null,
      premium_mensaje: premiumBenefit.message || null,
      file_ine_f: normalizeString(body.file_ine_f || "N/A") || "N/A",
      file_ine_r: normalizeString(body.file_ine_r || "N/A") || "N/A",
      file_selfie: normalizeString(body.file_selfie || "N/A") || "N/A",
      file_comp_domicilio: normalizeString(body.file_comp_domicilio || "N/A") || "N/A",
      file_edocta: normalizeString(body.file_edocta || "N/A") || "N/A"
    };

    const asesorPatch = { saldo_actual: balanceAfter };
    if (premiumBenefit.applies) {
      asesorPatch.raw_data = premiumBenefit.raw_data;
    }

    await supabaseRequest(`asesores?firebase_uid=eq.${supabaseEq(auth.uid)}`, {
      method: "PATCH",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify(asesorPatch)
    });

    try {
      await supabaseRequest("solicitudes", {
        method: "POST",
        headers: {
          Prefer: "return=minimal"
        },
        body: JSON.stringify([{
          firebase_id: solicitudId,
          firebase_uid: auth.uid,
          email: asesorEmail,
          tipo: serviceDisplayName,
          costo: costoAplicado,
          estatus: "En Proceso",
          finalizado: false,
          reembolsado: false,
          monto_reembolsado: 0,
          fecha: now,
          curp,
          nss,
          detalles_extra: detallesExtra,
          cuestionario,
          raw_data: rawSolicitud
        }])
      });
    } catch (error) {
      await supabaseRequest(`asesores?firebase_uid=eq.${supabaseEq(auth.uid)}`, {
        method: "PATCH",
        headers: {
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          saldo_actual: balanceBefore,
          raw_data: asesor.raw_data || {}
        })
      });
      throw error;
    }

    await insertSupabaseMovimientoSaldo({
      firebase_uid: auth.uid,
      email: asesorEmail,
      tipo: premiumBenefit.applies ? "beneficio_premium" : "cargo_tramite",
      monto: premiumBenefit.applies ? 0 : -costoAplicado,
      saldo_antes: balanceBefore,
      saldo_despues: balanceAfter,
      referencia_id: solicitudId,
      referencia_tipo: "solicitudes",
      descripcion: premiumBenefit.applies ? `Beneficio premium aplicado: ${serviceDisplayName}` : `Cargo por tramite: ${serviceDisplayName}`,
      origen: "dashboard",
      fecha_movimiento: now,
      raw_data: {
        tramite: serviceDisplayName,
        costo_catalogo: costoServidor,
        costo_cobrado: costoAplicado,
        premium_aplicado: premiumBenefit.applies === true,
        premium_beneficio: premiumBenefit.benefit || null
      }
    });

    const n8nResult = await notifyN8n(buildN8nSolicitudPayload({
      firebase_id: solicitudId,
      firebase_uid: auth.uid,
      email: asesorEmail,
      tipo: serviceDisplayName,
      curp,
      nss,
      detalles_extra: detallesExtra,
      cuestionario,
      raw_data: rawSolicitud
    }));

    try {
      await supabaseRequest(`solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          raw_data: {
            ...rawSolicitud,
            n8n_ok: n8nResult.ok,
            n8n_status: n8nResult.status,
            n8n_error: n8nResult.error || null,
            n8n_response: n8nResult.response || "",
            n8n_ultimo_envio: new Date().toISOString()
          }
        })
      });
    } catch (n8nAuditError) {
      console.error("n8n audit patch error", n8nAuditError);
    }

    res.status(201).json({
      success: true,
      solicitud_id: solicitudId,
      saldo_anterior: balanceBefore,
      saldo_nuevo: balanceAfter,
      costo: costoServidor,
      n8n_ok: n8nResult.ok
    });
  } catch (error) {
    console.error("dashboard request error", error);
    sendError(res, error);
  }
});

app.post("/api/v1/dashboard/payment-notifications", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const body = req.body || {};
    const monto = Number(body.monto || 0);
    const rastreo = normalizeString(body.rastreo).toUpperCase();
    const comprobante = normalizeString(body.comprobante);

    if (!Number.isFinite(monto) || monto < 200) {
      const error = new Error("El monto minimo de recarga es $200.");
      error.statusCode = 400;
      error.errorCode = "INVALID_RECHARGE_AMOUNT";
      throw error;
    }

    if (!rastreo || !comprobante) {
      const error = new Error("Falta clave de rastreo o comprobante.");
      error.statusCode = 400;
      error.errorCode = "PAYMENT_DATA_REQUIRED";
      throw error;
    }

    const notificacionId = crypto.randomUUID();

    await supabaseRequest("notificaciones_pago", {
      method: "POST",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify([{
        firebase_id: notificacionId,
        firebase_uid: auth.uid,
        email: auth.email || auth.asesor.email || "",
        monto,
        rastreo,
        comprobante_url: comprobante,
        estatus: "pendiente",
        fecha: new Date().toISOString(),
        raw_data: {
          uid: auth.uid,
          asesor_uid: auth.uid,
          asesorEmail: auth.email || auth.asesor.email || "",
          comprobante,
          origen: "dashboard_backend"
        }
      }])
    });

    console.log("Recarga reportada", {
      notificacion_id: notificacionId,
      firebase_uid: auth.uid,
      monto,
      fecha: new Date().toISOString()
    });

    res.status(201).json({
      success: true,
      notificacion_id: notificacionId
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/notices", async (req, res) => {
  try {
    await authenticateDashboardUser(req);
    const rows = await supabaseRequest("avisos?select=*&activo=eq.true&limit=100", { timeoutMs: 12000 });
    res.json({ success: true, notices: sortNotices(rows).filter(a => a.activo !== false) });
  } catch (error) {
    sendError(res, error);
  }
});
app.get("/api/v1/dashboard/chat", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const rows = await supabaseRequest(
      `chat_soporte?firebase_uid=eq.${supabaseEq(auth.uid)}&select=*&order=fecha.asc&limit=200`
    );

    res.json({
      success: true,
      messages: (rows || []).map(mapSupabaseChat)
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/dashboard/chat", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const servicio = normalizeString(req.body?.servicio || req.body?.tipo || "Aclaracion general");
    const datosServicio = normalizeString(req.body?.datos_servicio || req.body?.datos || "");
    const notaUsuario = normalizeString(req.body?.nota || req.body?.texto || "");

    if (!servicio || servicio.length > 160) {
      const error = new Error("Servicio invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CLARIFICATION_SERVICE";
      throw error;
    }

    if ((!datosServicio && !notaUsuario) || datosServicio.length > 2000 || notaUsuario.length > 2000) {
      const error = new Error("Escribe los datos del servicio o una nota de aclaracion.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CLARIFICATION_MESSAGE";
      throw error;
    }

    const mensajeId = crypto.randomUUID();
    const email = auth.email || auth.asesor.email || "";
    const texto = `ACLARACION: ${servicio}\nDATOS: ${datosServicio || "N/A"}\nNOTA: ${notaUsuario || "N/A"}`;

    await supabaseRequest("chat_soporte", {
      method: "POST",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify([{
        firebase_id: mensajeId,
        firebase_uid: auth.uid,
        email,
        remitente: email,
        texto,
        respondido: false,
        fecha: new Date().toISOString(),
        raw_data: {
          origen: "dashboard_backend",
          tipo: "aclaracion",
          servicio,
          datos_servicio: datosServicio,
          nota_usuario: notaUsuario,
          estado_aclaracion: "en_revision",
          email,
          terminos_aceptados_por_uso: true,
          terminos_version: "2026-07-14"
        }
      }])
    });

    res.status(201).json({
      success: true,
      mensaje_id: mensajeId
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/dashboard/requests/:id/downloaded", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const solicitudId = normalizeString(req.params.id);

    if (!solicitudId) {
      const error = new Error("Solicitud invalida.");
      error.statusCode = 400;
      error.errorCode = "INVALID_REQUEST_ID";
      throw error;
    }

    const rows = await supabaseRequest(
      `solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}&select=*&limit=1`
    );
    const solicitud = rows?.[0] || null;

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    if (solicitud.firebase_uid !== auth.uid) {
      const error = new Error("No tienes permiso para modificar esta solicitud.");
      error.statusCode = 403;
      error.errorCode = "REQUEST_FORBIDDEN";
      throw error;
    }

    await supabaseRequest(`solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}`, {
      method: "PATCH",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        raw_data: {
          ...(solicitud.raw_data || {}),
          descargado_cliente: true,
          fecha_descarga_cliente: new Date().toISOString()
        }
      })
    });

    res.json({
      success: true
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/requests/:id/file", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const solicitudId = normalizeString(req.params.id);

    if (!solicitudId) {
      const error = new Error("Solicitud invalida.");
      error.statusCode = 400;
      error.errorCode = "INVALID_REQUEST_ID";
      throw error;
    }

    const rows = await supabaseRequest(
      `solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}&select=*&limit=1`
    );
    const solicitud = rows?.[0] || null;

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    if (solicitud.firebase_uid !== auth.uid) {
      const error = new Error("No tienes permiso para descargar esta solicitud.");
      error.statusCode = 403;
      error.errorCode = "REQUEST_FORBIDDEN";
      throw error;
    }

    const archivoFinal = resolveArchivoFinal(solicitud);
    if (!archivoFinal) {
      const error = new Error("El documento final aun no tiene enlace de descarga.");
      error.statusCode = 404;
      error.errorCode = "FINAL_DOCUMENT_NOT_READY";
      throw error;
    }

    await supabaseRequest(`solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}`, {
      method: "PATCH",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        archivo_final: archivoFinal,
        raw_data: {
          ...(solicitud.raw_data || {}),
          archivoFinal,
          archivo_final: archivoFinal,
          descargado_cliente: true,
          fecha_descarga_cliente: new Date().toISOString()
        }
      })
    });

    res.redirect(302, archivoFinal);
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/v1/dashboard/requests/:id/file-url", async (req, res) => {
  try {
    const auth = await authenticateDashboardUser(req);
    const solicitudId = normalizeString(req.params.id);

    if (!solicitudId) {
      const error = new Error("Solicitud invalida.");
      error.statusCode = 400;
      error.errorCode = "INVALID_REQUEST_ID";
      throw error;
    }

    const rows = await supabaseRequest(
      `solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}&select=*&limit=1`
    );
    const solicitud = rows?.[0] || null;

    if (!solicitud) {
      const error = new Error("Solicitud no encontrada.");
      error.statusCode = 404;
      error.errorCode = "REQUEST_NOT_FOUND";
      throw error;
    }

    if (solicitud.firebase_uid !== auth.uid) {
      const error = new Error("No tienes permiso para descargar esta solicitud.");
      error.statusCode = 403;
      error.errorCode = "REQUEST_FORBIDDEN";
      throw error;
    }

    const archivoFinal = resolveArchivoFinal(solicitud);
    if (!archivoFinal) {
      const error = new Error("El documento final aun no tiene enlace de descarga.");
      error.statusCode = 404;
      error.errorCode = "FINAL_DOCUMENT_NOT_READY";
      throw error;
    }

    await supabaseRequest(`solicitudes?firebase_id=eq.${supabaseEq(solicitudId)}`, {
      method: "PATCH",
      headers: {
        Prefer: "return=minimal"
      },
      body: JSON.stringify({
        archivo_final: archivoFinal,
        raw_data: {
          ...(solicitud.raw_data || {}),
          archivoFinal,
          archivo_final: archivoFinal,
          descargado_cliente: true,
          fecha_descarga_cliente: new Date().toISOString()
        }
      })
    });

    res.json({
      success: true,
      url: archivoFinal
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/v1/admin/rebuild-asesores-from-auth", async (req, res) => {
  try {
    validateAdminToken(req);

    const dryRun = req.body?.dry_run !== false;
    const limit = Math.max(1, Math.min(Number(req.body?.limit || 100), 1000));
    const pageToken = normalizeString(req.body?.page_token || "");

    const result = await admin.auth().listUsers(limit, pageToken || undefined);
    const batch = db.batch();
    const created = [];
    const completed = [];
    const skipped = [];

    for (const user of result.users) {
      if (!user.uid) continue;

      const asesorRef = db.collection("asesores").doc(user.uid);
      const asesorSnap = await asesorRef.get();
      const data = asesorSnap.exists ? asesorSnap.data() : {};
      const email = data.email || user.email || "";
      const nombre = data.nombre || user.displayName || (email ? email.split("@")[0] : "Usuario");

      const patch = {};
      if (!data.email && email) patch.email = email;
      if (!data.nombre && nombre) patch.nombre = nombre;
      if (!data.role) patch.role = "user";
      if (data.saldo === undefined) patch.saldo = 0;
      if (data.activo === undefined) patch.activo = true;
      if (!data.fechaRegistro) patch.fechaRegistro = FieldValue.serverTimestamp();

      if (!asesorSnap.exists) {
        created.push({ uid: user.uid, email, nombre });
      } else if (Object.keys(patch).length) {
        completed.push({ uid: user.uid, email, campos: Object.keys(patch) });
      } else {
        skipped.push({ uid: user.uid, email });
      }

      if (!dryRun && Object.keys(patch).length) {
        batch.set(asesorRef, patch, { merge: true });
      }
    }

    if (!dryRun) {
      await batch.commit();
    }

    res.json({
      success: true,
      dry_run: dryRun,
      processed: result.users.length,
      created_count: created.length,
      completed_count: completed.length,
      skipped_count: skipped.length,
      next_page_token: result.pageToken || null,
      created,
      completed,
      skipped: skipped.slice(0, 25)
    });
  } catch (error) {
    console.error(error);
    sendError(res, error);
  }
});

app.post("/api/v1/admin/preview-saldos", async (req, res) => {
  try {
    validateAdminToken(req);

    const limit = Math.max(1, Math.min(Number(req.body?.limit || 25), 300));
    const startAfter = normalizeString(req.body?.start_after || "");
    const onlyDifferences = req.body?.only_differences !== false;
    const minDifference = Number(req.body?.min_difference ?? 0);

    let queryRef = db
      .collection("asesores")
      .orderBy(FieldPath.documentId())
      .limit(limit);

    if (startAfter) {
      queryRef = queryRef.startAfter(startAfter);
    }

    const snap = await queryRef.get();
    const rows = [];
    let lastDocId = null;

    for (const doc of snap.docs) {
      lastDocId = doc.id;
      const row = await collectBalanceForAsesor(doc.id, doc.data() || {});
      const absoluteDifference = Math.abs(Number(row.diferencia || 0));

      if (!onlyDifferences || absoluteDifference > minDifference) {
        rows.push(row);
      }
    }

    res.json({
      success: true,
      processed: snap.size,
      returned: rows.length,
      limit,
      start_after: startAfter || null,
      next_start_after: snap.size === limit ? lastDocId : null,
      only_differences: onlyDifferences,
      min_difference: minDifference,
      rows
    });
  } catch (error) {
    console.error(error);
    sendError(res, error);
  }
});

app.post("/api/v1/admin/compare-saldos-backup", async (req, res) => {
  try {
    validateAdminToken(req);

    const emails = Array.isArray(req.body?.emails)
      ? req.body.emails.map((email) => normalizeString(email)).filter(Boolean)
      : [];
    const cutoffInput = normalizeString(req.body?.cutoff || "2026-06-17T16:24:40.000Z");
    const cutoffMillis = new Date(cutoffInput).getTime();
    const limit = Math.max(1, Math.min(Number(req.body?.limit || 25), 300));
    const startAfter = normalizeString(req.body?.start_after || "");
    const onlyRestoreCandidates = req.body?.only_restore_candidates === true;

    if (!Number.isFinite(cutoffMillis)) {
      const error = new Error("cutoff invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CUTOFF";
      throw error;
    }

    let processed = 0;
    let nextStartAfter = null;
    const rows = [];

    if (emails.length) {
      for (const email of emails) {
        const current = await findAsesorByEmail(db, email);

        if (!current) {
          rows.push({
            email,
            found_current: false,
            found_backup: false,
            message: "No encontrado en base actual."
          });
          continue;
        }

        processed += 1;
        const row = await buildBackupSaldoComparison(current.id, current.data || {}, cutoffMillis);
        if (!onlyRestoreCandidates || Number(row.monto_a_restaurar || 0) > 0) rows.push(row);
      }
    } else {
      let queryRef = db
        .collection("asesores")
        .orderBy(FieldPath.documentId())
        .limit(limit);

      if (startAfter) {
        queryRef = queryRef.startAfter(startAfter);
      }

      const snap = await queryRef.get();
      processed = snap.size;
      nextStartAfter = snap.size === limit ? snap.docs[snap.docs.length - 1]?.id || null : null;

      for (const doc of snap.docs) {
        const row = await buildBackupSaldoComparison(doc.id, doc.data() || {}, cutoffMillis);
        if (!onlyRestoreCandidates || Number(row.monto_a_restaurar || 0) > 0) rows.push(row);
      }
    }

    res.json({
      success: true,
      backup_database: "revert-saldos",
      cutoff: new Date(cutoffMillis).toISOString(),
      processed,
      returned: rows.length,
      limit: emails.length ? null : limit,
      start_after: startAfter || null,
      next_start_after: nextStartAfter,
      only_restore_candidates: onlyRestoreCandidates,
      rows
    });
  } catch (error) {
    console.error(error);
    sendError(res, error);
  }
});

app.post("/api/v1/admin/apply-saldos-backup", async (req, res) => {
  try {
    validateAdminToken(req);

    const dryRun = req.body?.dry_run !== false;
    const cutoffInput = normalizeString(req.body?.cutoff || "2026-06-17T16:24:40.000Z");
    const cutoffMillis = new Date(cutoffInput).getTime();
    const limit = Math.max(1, Math.min(Number(req.body?.limit || 25), 300));
    const startAfter = normalizeString(req.body?.start_after || "");
    const minRestore = Number(req.body?.min_restore ?? 0);

    if (!Number.isFinite(cutoffMillis)) {
      const error = new Error("cutoff invalido.");
      error.statusCode = 400;
      error.errorCode = "INVALID_CUTOFF";
      throw error;
    }

    let queryRef = db
      .collection("asesores")
      .orderBy(FieldPath.documentId())
      .limit(limit);

    if (startAfter) {
      queryRef = queryRef.startAfter(startAfter);
    }

    const snap = await queryRef.get();
    const batch = db.batch();
    const applied = [];
    const skipped = [];
    const nextStartAfter = snap.size === limit ? snap.docs[snap.docs.length - 1]?.id || null : null;
    let totalRestored = 0;

    for (const doc of snap.docs) {
      const row = await buildBackupSaldoComparison(doc.id, doc.data() || {}, cutoffMillis);
      const amountToRestore = Number(row.monto_a_restaurar || 0);

      if (row.found_backup && amountToRestore > minRestore) {
        totalRestored += amountToRestore;
        applied.push({
          ...row,
          saldo_anterior: row.saldo_actual,
          saldo_nuevo: row.saldo_esperado
        });

        if (!dryRun) {
          batch.set(doc.ref, {
            saldo: row.saldo_esperado,
            ultimoAjusteSaldo: FieldValue.serverTimestamp(),
            ajusteManualSaldo: {
              realizado_por: "codex_admin",
              motivo: "Restauracion desde backup revert-saldos y movimientos posteriores",
              saldo_anterior: row.saldo_actual,
              saldo_nuevo: row.saldo_esperado,
              monto: amountToRestore,
              saldo_backup: row.saldo_backup,
              recargas_despues_total: row.recargas_despues_total,
              tramites_despues_total: row.tramites_despues_total,
              cutoff: new Date(cutoffMillis).toISOString(),
              endpoint: "apply-saldos-backup",
              fecha: FieldValue.serverTimestamp()
            }
          }, { merge: true });
        }
      } else {
        skipped.push({
          uid: row.uid,
          email: row.email,
          found_backup: row.found_backup,
          saldo_actual: row.saldo_actual,
          saldo_esperado: row.saldo_esperado,
          monto_a_restaurar: amountToRestore
        });
      }
    }

    if (!dryRun && applied.length) {
      await batch.commit();
    }

    res.json({
      success: true,
      dry_run: dryRun,
      backup_database: "revert-saldos",
      cutoff: new Date(cutoffMillis).toISOString(),
      processed: snap.size,
      applied_count: applied.length,
      skipped_count: skipped.length,
      total_restored: Number(totalRestored.toFixed(2)),
      limit,
      start_after: startAfter || null,
      next_start_after: nextStartAfter,
      applied,
      skipped: skipped.slice(0, 25)
    });
  } catch (error) {
    console.error(error);
    sendError(res, error);
  }
});

app.post("/api/v1/admin/apply-saldos", async (req, res) => {
  try {
    validateAdminToken(req);

    const dryRun = req.body?.dry_run !== false;
    const limit = Math.max(1, Math.min(Number(req.body?.limit || 25), 100));
    const startAfter = normalizeString(req.body?.start_after || "");
    const minDifference = Number(req.body?.min_difference ?? 0);

    let queryRef = db
      .collection("asesores")
      .orderBy(FieldPath.documentId())
      .limit(limit);

    if (startAfter) {
      queryRef = queryRef.startAfter(startAfter);
    }

    const snap = await queryRef.get();
    const batch = db.batch();
    const applied = [];
    const skipped = [];
    let lastDocId = null;
    let totalRestored = 0;

    for (const doc of snap.docs) {
      lastDocId = doc.id;
      const asesor = doc.data() || {};
      const row = await collectBalanceForAsesor(doc.id, asesor);
      const currentBalance = Number(row.saldo_actual || 0);
      const suggestedBalance = Number(row.saldo_sugerido || 0);
      const difference = Number((suggestedBalance - currentBalance).toFixed(2));

      if (suggestedBalance > currentBalance && difference > minDifference) {
        totalRestored += difference;
        applied.push({
          ...row,
          saldo_anterior: currentBalance,
          saldo_nuevo: suggestedBalance,
          monto_a_restaurar: difference
        });

        if (!dryRun) {
          batch.set(doc.ref, {
            saldo: suggestedBalance,
            saldoRestauradoAutomatico: true,
            fechaRestauracionSaldo: FieldValue.serverTimestamp(),
            restauracionSaldoDetalle: {
              saldo_anterior: currentBalance,
              saldo_nuevo: suggestedBalance,
              monto_restaurado: difference,
              total_recargas_aprobadas: row.total_recargas_aprobadas,
              total_gastado_tramites: row.total_gastado_tramites,
              recargas_aprobadas: row.recargas_aprobadas,
              solicitudes_cobradas: row.solicitudes_cobradas,
              endpoint: "apply-saldos"
            }
          }, { merge: true });
        }
      } else {
        skipped.push({
          uid: doc.id,
          email: asesor.email || "",
          saldo_actual: currentBalance,
          saldo_sugerido: suggestedBalance,
          diferencia: difference
        });
      }
    }

    if (!dryRun && applied.length) {
      await batch.commit();
    }

    res.json({
      success: true,
      dry_run: dryRun,
      processed: snap.size,
      applied_count: applied.length,
      skipped_count: skipped.length,
      total_restored: Number(totalRestored.toFixed(2)),
      limit,
      start_after: startAfter || null,
      next_start_after: snap.size === limit ? lastDocId : null,
      min_difference: minDifference,
      applied,
      skipped: skipped.slice(0, 25)
    });
  } catch (error) {
    console.error(error);
    sendError(res, error);
  }
});

exports.api = onRequest(
  {
    region: "us-central1",
    secrets: [
      "DPR_ADMIN_TOKEN",
      "CLOUDINARY_CLOUD_NAME",
      "CLOUDINARY_API_KEY",
      "CLOUDINARY_API_SECRET",
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY"
    ],
    timeoutSeconds: 120,
    memory: "512MiB"
  },
  app
);
