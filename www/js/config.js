/* =========================================================================
   SDRT · Configuración, catálogo de variables y rangos de tiempo
   ========================================================================= */
window.SDRT = window.SDRT || {};
(function (S) {
  "use strict";

  S.VERSION = "3.1.0";
  /* Servidor del proyecto (carpeta servidor-ia/, publicado gratis en Render).
     Resguarda la clave de Gemini y las Read API Keys de ThingSpeak: nunca van en el frontend. */
  S.API_BASE = "https://sdrt-asistente-laguna.onrender.com";
  S.ASISTENTE_URL = `${S.API_BASE}/api/chat`;
  S.PROYECTO = "Laguna de las Ilusiones";
  S.TITULO = "Sistema de monitoreo de calidad del agua";

  /* Quien continúe o mejore el sistema puede añadir aquí su nombre.
     Aparecerá en el PDF junto a los autores originales. */
  S.COLABORADORES = [];

  /* Valores por defecto alineados con firmware/Codigo_General_Maestro/Codigo_General_Maestro.ino:
     - ThingSpeak (3 sensores + batería 2×18650):
       Field 1 = Turbidez (NTU), Field 2 = Batería (%), Field 3 = CE (µS/cm), Field 4 = pH, Field 5 = Voltaje batería (V)
     - Envío cada 20 s · Turbidez máx. 100 NTU · Batería 2S 18650: alerta ≤ 20 %, crítico ≤ 10 %
     Solo el canal (ID/API Key/nombre) se personaliza en localStorage. */
  S.SISTEMA_ID = 2;
  S.CONFIG_BASE = {
    canales: {
      2: { nombre: "Sistema Multisensor", id: "3594101", clave: "" },
    },
    intervaloS: 20,     // el ESP32 envía cada 20 s (INTERVALO_ENVIO = 20000 ms)
    huecoS: 60,         // interrupción si no llega nada en 60 s
    enLineaS: 60,       // en línea si el último envío tiene < 60 s
    rssiDebil: -80,     // referencia de señal WiFi débil
    ce: { amarillo: 10, rojo: 25, refModo: "auto", refFija: 250, minValida: 5 },
    ph: { verdeMin: 6.5, verdeMax: 8.5, amarilloMin: 6.0, amarilloMax: 9.0 },
    turb: { amarillo: 75, rojo: 100, alerta: true },
    bat: { amarillo: 20, rojo: 10, vMin: 6.0, vMax: 8.4 },
    temp: { alfa: 2, vigenciaH: 12 },
  };

  const CLAVE_CFG = "sdrt2_config";

  function mezclar(base, extra) {
    const out = Array.isArray(base) ? base.slice() : { ...base };
    for (const [k, v] of Object.entries(extra || {})) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object"
        ? mezclar(base[k], v) : v;
    }
    return out;
  }

  S.config = function () {
    let guardada = {};
    try { guardada = JSON.parse(localStorage.getItem(CLAVE_CFG) || "{}"); } catch (_) { /* nada */ }
    // Mantiene siempre los umbrales y parámetros técnicos por defecto del sistema;
    // solo toma de localStorage la personalización de canales si el usuario la guardó.
    const soloCanales = guardada && guardada.canales ? { canales: guardada.canales } : {};
    return mezclar(S.CONFIG_BASE, soloCanales);
  };
  S.guardarConfig = function (cfg) {
    try {
      const soloCanales = cfg && cfg.canales ? { canales: cfg.canales } : {};
      localStorage.setItem(CLAVE_CFG, JSON.stringify(soloCanales));
    } catch (_) { /* nada */ }
  };
  S.restaurarConfig = function () { try { localStorage.removeItem(CLAVE_CFG); } catch (_) { /* nada */ } };

  /* Mapeo de campos del código general del maestro (3 sensores + monitor de batería 2×18650) */
  S.VARS = {
    turb:  { campo: 1, nombre: "Turbidez", corto: "Turbidez", unidad: "NTU", dec: 1 },
    bat:   { campo: 2, nombre: "Batería (2×18650)", corto: "Batería", unidad: "%", dec: 0 },
    ce:    { campo: 3, nombre: "Conductividad eléctrica", corto: "CE", unidad: "µS/cm", dec: 1 },
    ph:    { campo: 4, nombre: "pH", corto: "pH", unidad: "", dec: 2 },
    vbat:  { campo: 5, nombre: "Voltaje batería", corto: "V Pila", unidad: "V", dec: 2 },
    est:   { campo: null, nombre: "Estado global", corto: "Estado", unidad: "", dec: 0 },
    ce25:  { campo: null, nombre: "CE a 25 °C", corto: "CE 25 °C", unidad: "µS/cm", dec: 1 },
  };
  /* Variables que se grafican y se resumen, en orden de lectura */
  S.VARS_MEDIDAS = ["ce", "ph", "turb", "bat"];
  S.ESTADOS = {
    0: { nombre: "Normal", color: "Verde" },
    1: { nombre: "Alerta", color: "Amarillo" },
    2: { nombre: "Crítico", color: "Rojo" },
  };

  /* Temporadas climáticas de Tabasco (para comparar el agua entre épocas del año) */
  S.TEMPORADAS = [
    { k: "secas", nombre: "Secas", meses: [2, 3, 4], txt: "marzo a mayo" },
    { k: "lluvias", nombre: "Lluvias", meses: [5, 6, 7, 8, 9], txt: "junio a octubre" },
    { k: "nortes", nombre: "Nortes", meses: [10, 11, 0, 1], txt: "noviembre a febrero" },
  ];
  S.temporadaDe = (t) => { const m = new Date(t).getMonth(); return S.TEMPORADAS.find((x) => x.meses.includes(m)); };
  /* Mantenimiento: cada cuántos días se recomienda recalibrar y limpiar (igual que en el nodo, Mantenimiento.h) */
  S.MANT = { diasRecal: 30, diasLimpieza: 14 };

  /* ---------------- Rangos de tiempo ---------------- */
  S.RANGOS = [
    { grupo: "Minutos", items: [["15m", "15 min"], ["30m", "30 min"], ["60m", "60 min"]] },
    { grupo: "Horas", items: [["5h", "5 h"], ["12h", "12 h"], ["24h", "24 h"]] },
    { grupo: "Días", items: [["hoy", "Hoy"], ["ayer", "Ayer"], ["7d", "7 días"]] },
    { grupo: "Semanas", items: [["2s", "2 sem"], ["4s", "4 sem"]] },
    { grupo: "Meses", items: [["mes", "Mes actual"], ["3M", "3 meses"], ["6M", "6 meses"]] },
    { grupo: "Año", items: [["1a", "1 año"]] },
  ];
  const ETIQUETAS = {
    "15m": "Últimos 15 minutos", "30m": "Últimos 30 minutos", "60m": "Últimos 60 minutos",
    "5h": "Últimas 5 horas", "12h": "Últimas 12 horas", "24h": "Últimas 24 horas",
    hoy: "Hoy", ayer: "Ayer", "7d": "Últimos 7 días", "2s": "Últimas 2 semanas", "4s": "Últimas 4 semanas",
    mes: "Mes actual", "3M": "Últimos 3 meses", "6M": "Últimos 6 meses", "1a": "Último año", pers: "Rango personalizado",
  };

  /** Devuelve {inicio, fin, vivo, etiqueta} en milisegundos. */
  S.calcularRango = function (r, ahora = Date.now()) {
    const H = 3600e3, D = 24 * H;
    const medianoche = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const restarMeses = (n) => { const d = new Date(ahora); d.setMonth(d.getMonth() - n); return d.getTime(); };
    let inicio, fin = ahora, vivo = true;
    switch (r.k) {
      case "15m": inicio = ahora - 15 * 60e3; break;
      case "30m": inicio = ahora - 30 * 60e3; break;
      case "60m": inicio = ahora - H; break;
      case "5h": inicio = ahora - 5 * H; break;
      case "12h": inicio = ahora - 12 * H; break;
      case "24h": inicio = ahora - D; break;
      case "hoy": inicio = medianoche(ahora); break;
      case "ayer": fin = medianoche(ahora); inicio = medianoche(fin - H); vivo = false; break;
      case "7d": inicio = ahora - 7 * D; break;
      case "2s": inicio = ahora - 14 * D; break;
      case "4s": inicio = ahora - 28 * D; break;
      case "mes": { const d = new Date(ahora); d.setDate(1); d.setHours(0, 0, 0, 0); inicio = d.getTime(); break; }
      case "3M": inicio = restarMeses(3); break;
      case "6M": inicio = restarMeses(6); break;
      case "1a": { const d = new Date(ahora); d.setFullYear(d.getFullYear() - 1); inicio = d.getTime(); break; }
      case "pers":
        inicio = r.inicio; fin = Math.min(r.fin, ahora); vivo = r.fin >= ahora - 60e3; break;
      default: inicio = ahora - 5 * H;
    }
    return { inicio, fin, vivo, etiqueta: ETIQUETAS[r.k] || "Rango" };
  };

  /* ---------------- Resolución ----------------
     crudo: cada envío (16 s) · p10 / p60: promedio que calcula ThingSpeak
     (parámetro average) por bloques de un día, para no rebasar 8 000 registros. */
  S.RESOLUCIONES = {
    auto: "Automática",
    crudo: "Cada envío (crudo)",
    p10: "Promedio 10 min",
    p60: "Promedio 1 hora",
  };
  S.LIMITE_CRUDO_DIAS = 31;
  S.resolverModo = function (pedida, inicio, fin) {
    const dias = (fin - inicio) / 864e5;
    if (pedida === "crudo") return dias <= 62 ? "crudo" : "p10";
    if (pedida === "p10" || pedida === "p60") return pedida;
    if (dias <= S.LIMITE_CRUDO_DIAS) return "crudo";
    if (dias <= 100) return "p10";
    return "p60";
  };
  S.MINUTOS_MODO = { crudo: 0, p10: 10, p60: 60 };
})(window.SDRT);
