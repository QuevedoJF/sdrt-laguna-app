/* =========================================================================
   SDRT · Exportación: CSV, Excel (.xlsx, SheetJS) y PDF (jsPDF + autoTable)
   Las librerías de Excel y PDF se cargan solo cuando se usan.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const X = (S.exportar = {});

  const LIB = {
    xlsx: ["vendor/xlsx.full.min.js"],
    jspdf: ["vendor/jspdf.umd.min.js"],
    autotable: ["vendor/jspdf.plugin.autotable.min.js"],
  };

  X.LIB = LIB;   // también la usan otras herramientas (comparación de periodos)
  const NOMBRE_MODO = { crudo: "Cada envío (datos crudos)", p10: "Promedios de 10 minutos (ThingSpeak average=10)", p60: "Promedios de 1 hora (ThingSpeak average=60)" };
  const TIPO_EV = { estado: "Cambio de estado", corte: "Corte de transmisión", wifi: "Caída de WiFi", reinicio: "Reinicio del nodo", senal: "Señal WiFi", sensor: "Lecturas anómalas", mant: "Mantenimiento" };

  /* ---------------- Datos comunes ---------------- */
  function encabezadoFilas() {
    return ["Sistema", "Fecha y hora (local)", "Fecha UTC", "Entrada", "Turbidez (NTU)", "Batería (%)", "Voltaje batería (V)", "CE (µS/cm)", "CE 25 °C (µS/cm)", "Temp. agua (°C)",
      "pH", "Estado (0/1/2)", "Estado", "Causa"];
  }
  function valoresFila(s, f) {
    const r = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
    return [s, U.iso(f.t), new Date(f.t).toISOString(), f.id, r(f.turb, 2), r(f.bat, 1), r(f.vbat, 2), r(f.ce, 2), r(f.ce25, 2), f.temp, r(f.ph, 3),
      f.est, f.est == null ? "" : S.ESTADOS[f.est].nombre, f.st || ""];
  }
  function filasEstadisticas(ctx) {
    const out = [];
    for (const s of ctx.sistemas) {
      const A = ctx.analisis[s];
      if (!A) continue;
      for (const k of [...S.VARS_MEDIDAS, "ce25"]) {
        const st = A.stats[k];
        if (!st || !st.n) continue;
        const v = S.VARS[k];
        out.push({ s, k, nombre: v.nombre, unidad: v.unidad || "—", dec: v.dec, ...st });
      }
    }
    return out;
  }
  function resumenSistema(ctx, s) {
    const A = ctx.analisis[s], cfg = ctx.cfg, canal = cfg.canales[s];
    const ult = A && A.ultima;
    return {
      nombre: canal.nombre, id: canal.id,
      lecturas: A ? A.recibidos : 0,
      pct: A ? A.pct : null,
      esperados: A ? A.esperados : null,
      huecos: A ? A.huecos.length : 0,
      minHuecos: A ? A.huecos.reduce((x, g) => x + g.dur, 0) / 60e3 : 0,
      reinicios: A ? A.eventos.filter((e) => e.tipo === "reinicio").length : 0,
      perdidos: A ? A.perdidos : 0,
      ultimo: ult ? ult.t : null,
      estado: ult && ult.est != null ? S.ESTADOS[ult.est].nombre : "Sin dato",
      refCE: A ? A.refs.ce : null,
      batUlt: A && A.ultimoCon && A.ultimoCon("bat") ? A.ultimoCon("bat").bat : null,
      porEstado: A ? A.porEstado : null,
    };
  }
  const pctEstado = (pe, e) => (pe && pe.n ? (100 * (pe[e] || 0)) / pe.n : null);

  /* ======================= CSV ======================= */
  X.csv = function (ctx) {
    const sep = ",";
    const q = (v) => {
      if (v == null) return "";
      let s = String(v);
      if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lineas = [];
    if (ctx.demo) lineas.push("# DATOS DE EJEMPLO generados por el sistema; no son mediciones reales");
    lineas.push(`# ${S.TITULO} - ${S.PROYECTO}`);
    { const A = U.autoria(); lineas.push(`# ${A.proyecto}: ${A.autores.join(", ")} (${A.anio})`); }
    lineas.push(`# Rango: ${U.iso(ctx.rango.inicio)} a ${U.iso(ctx.rango.fin)} | Resolución: ${NOMBRE_MODO[ctx.modo]}`);
    lineas.push(encabezadoFilas().map(q).join(sep));
    for (const s of ctx.sistemas) for (const f of (ctx.analisis[s] || { F: [] }).F) lineas.push(valoresFila(s, f).map(q).join(sep));
    U.descargar(U.nombreArchivo(`SDRT_${ctx.sistemas.length > 1 ? "comparativa" : "sistema" + ctx.sistemas[0]}`) + ".csv", "﻿" + lineas.join("\r\n"), "text/csv;charset=utf-8");
  };

  /* ======================= EXCEL ======================= */
  X.xlsx = async function (ctx) {
    await U.cargarScript(LIB.xlsx);
    const XL = window.XLSX;
    const wb = XL.utils.book_new();
    const AUT = U.autoria();
    wb.Props = { Title: `${S.TITULO} - ${S.PROYECTO}`, Author: AUT.autores.join(", "), Company: AUT.proyecto, CreatedDate: new Date() };
    const serial = (t) => (t - new Date(t).getTimezoneOffset() * 60e3) / 864e5 + 25569;

    /* Hoja 1: resumen ejecutivo */
    const R = [];
    R.push([`${S.TITULO} · ${S.PROYECTO}`]);
    R.push(["Reporte generado", U.iso(Date.now())]);
    R.push(["Rango consultado", `${ctx.rango.etiqueta}: ${U.iso(ctx.rango.inicio)} a ${U.iso(ctx.rango.fin)}`]);
    R.push(["Resolución", NOMBRE_MODO[ctx.modo]]);
    R.push(["Desarrollado por", `${AUT.autores.join(", ")} (${AUT.proyecto.toLowerCase()}, ${AUT.anio})`]);
    if (ctx.demo) R.push(["AVISO", "DATOS DE EJEMPLO generados por el sistema; no son mediciones reales."]);
    R.push([]);
    R.push(["Resumen por sistema", ...ctx.sistemas.map((s) => `Sistema ${s}`)]);
    const res = ctx.sistemas.map((s) => resumenSistema(ctx, s));
    const filaR = (t, fn) => R.push([t, ...res.map(fn)]);
    filaR("Nombre", (r) => r.nombre);
    filaR("Channel ID", (r) => r.id);
    filaR(ctx.modo === "crudo" ? "Lecturas recibidas" : "Intervalos con datos", (r) => r.lecturas);
    filaR(ctx.modo === "crudo" ? "Lecturas esperadas (cada 20 s)" : "Intervalos esperados", (r) => r.esperados);
    filaR(ctx.modo === "crudo" ? "% de paquetes recibidos" : "% de cobertura", (r) => (r.pct == null ? null : +r.pct.toFixed(1)));
    filaR("Interrupciones de transmisión", (r) => r.huecos);
    filaR("Minutos sin datos", (r) => +r.minHuecos.toFixed(1));
    filaR("Reinicios del nodo", (r) => r.reinicios);
    filaR("Envíos perdidos (por número de lectura)", (r) => r.perdidos);
    filaR("Último envío", (r) => (r.ultimo ? U.iso(r.ultimo) : "—"));
    filaR("Estado del nodo al final", (r) => r.estado);
    filaR("Referencia CE (µS/cm)", (r) => (r.refCE == null ? null : +r.refCE.toFixed(1)));
    filaR("Batería al final (%)", (r) => (r.batUlt == null ? null : +r.batUlt.toFixed(0)));
    filaR("% del tiempo en Normal", (r) => (pctEstado(r.porEstado, 0) == null ? null : +pctEstado(r.porEstado, 0).toFixed(1)));
    filaR("% del tiempo en Alerta", (r) => (pctEstado(r.porEstado, 1) == null ? null : +pctEstado(r.porEstado, 1).toFixed(1)));
    filaR("% del tiempo en Crítico", (r) => (pctEstado(r.porEstado, 2) == null ? null : +pctEstado(r.porEstado, 2).toFixed(1)));
    R.push([]);
    R.push(["Estadísticas del periodo"]);
    R.push(["Sistema", "Variable", "Unidad", "Mínimo", "Máximo", "Promedio", "Mediana", "Desv. estándar", "Muestras válidas"]);
    for (const e of filasEstadisticas(ctx)) {
      const r = (v) => (v == null ? null : +v.toFixed(Math.max(e.dec, 2)));
      R.push([`Sistema ${e.s}`, e.nombre, e.unidad, r(e.min), r(e.max), r(e.prom), r(e.med), r(e.de), e.n]);
    }
    R.push([]);
    R.push(["Umbrales de alerta vigentes"]);
    const c = ctx.cfg;
    R.push(["CE", `Amarillo > ${c.ce.amarillo} %, Rojo > ${c.ce.rojo} % respecto a la referencia (${c.ce.refModo === "fija" ? "fija " + c.ce.refFija + " µS/cm" : "automática"})`]);
    R.push(["pH", `Verde ${c.ph.verdeMin}–${c.ph.verdeMax}; Amarillo ${c.ph.amarilloMin}–${c.ph.amarilloMax}; Rojo fuera`]);
    R.push(["Batería (2×18650)", `Alerta ≤ ${(c.bat && c.bat.amarillo) || 20} %, Crítico ≤ ${(c.bat && c.bat.rojo) || 10} % (pack 6.0–8.4 V)`]);
    R.push(["Turbidez", `Alerta ≥ ${c.turb.amarillo} NTU, Crítico ≥ ${c.turb.rojo} NTU`]);
    R.push(["Compensación de temperatura", `CE25 = CE / (1 + ${c.temp.alfa / 100}·(T − 25))`]);
    const wsR = XL.utils.aoa_to_sheet(R);
    wsR["!cols"] = [{ wch: 40 }, { wch: 28 }, { wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];
    XL.utils.book_append_sheet(wb, wsR, "Resumen");

    /* Hoja 2: datos del sistema multisensor */
    for (const s of [2]) {
      const A = ctx.analisis[s];
      const enc = encabezadoFilas().slice(1);
      const aoa = [enc];
      if (A) for (const f of A.F) aoa.push(valoresFila(s, f).slice(1));
      const ws = XL.utils.aoa_to_sheet(aoa);
      // fecha local como fecha de Excel
      for (let i = 1; i < aoa.length; i++) {
        const ref = XL.utils.encode_cell({ r: i, c: 0 });
        ws[ref] = { t: "n", v: serial(A.F[i - 1].t), z: "yyyy-mm-dd hh:mm:ss" };
      }
      ws["!cols"] = [{ wch: 20 }, { wch: 24 }, { wch: 9 }, ...enc.slice(3).map(() => ({ wch: 13 }))];
      if (!A || !A.F.length) XL.utils.sheet_add_aoa(ws, [[ctx.sistemas.includes(s) ? "Sin lecturas en el rango" : "Sistema no incluido en esta vista"]], { origin: "A2" });
      XL.utils.book_append_sheet(wb, ws, `Sistema ${s}${ctx.modo !== "crudo" ? " (prom.)" : ""}`);
    }

    /* Hoja 4: alertas e interrupciones */
    const E = [["Fecha y hora", "Sistema", "Tipo", "Evento", "Detalle", "Duración (min)", "Revisada"]];
    const eventos = ctx.sistemas.flatMap((s) => (ctx.analisis[s] ? ctx.analisis[s].eventos : [])).sort((a, b) => a.t - b.t);
    for (const e of eventos) E.push([U.iso(e.t), `Sistema ${e.sistema}`, TIPO_EV[e.tipo] || e.tipo, e.titulo, e.detalle, e.dur ? +(e.dur / 60e3).toFixed(1) : null, S.tablas.revisada(e.id) ? "Sí" : "No"]);
    if (eventos.length === 0) E.push(["Sin eventos en el rango"]);
    const wsE = XL.utils.aoa_to_sheet(E);
    wsE["!cols"] = [{ wch: 20 }, { wch: 10 }, { wch: 22 }, { wch: 32 }, { wch: 80 }, { wch: 14 }, { wch: 10 }];
    XL.utils.book_append_sheet(wb, wsE, "Alertas e interrupciones");

    /* Hoja 5: registro de temperatura */
    const Tm = [["Sistema", "Fecha y hora", "Temperatura (°C)", "Nota"]];
    for (const s of ctx.sistemas) for (const r of S.temps.lista(s)) Tm.push([`Sistema ${s}`, U.iso(r.t), r.T, r.nota || ""]);
    const wsT = XL.utils.aoa_to_sheet(Tm);
    wsT["!cols"] = [{ wch: 10 }, { wch: 20 }, { wch: 16 }, { wch: 40 }];
    XL.utils.book_append_sheet(wb, wsT, "Temperatura");

    const XLSX_TIPO = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    U.descargar(U.nombreArchivo(`SDRT_reporte${ctx.demo ? "_EJEMPLO" : ""}`) + ".xlsx",
      new Blob([XL.write(wb, { bookType: "xlsx", type: "array", compression: true })], { type: XLSX_TIPO }), XLSX_TIPO);
  };

  /* ======================= PDF ======================= */
  // El informe técnico completo vive en js/informe.js.
  X.pdf = (ctx, opciones = {}) => S.informe.pdf(ctx, opciones, { LIB, NOMBRE_MODO, resumenSistema, filasEstadisticas, pctEstado });

  /* ======================= WHATSAPP / COMPARTIR RÁPIDO ======================= */
  X.textoWhatsapp = function (ctx) {
    const s = ctx.sistemas[0] || 2;
    const A = ctx.analisis && ctx.analisis[s];
    const ult = A && A.ultima;
    const uVal = (k, d) => {
      const f = (A && A.ultimoCon && A.ultimoCon(k)) || ult;
      return f && f[k] != null ? U.fmt(f[k], d) : "—";
    };
    const est = ult && ult.est != null && S.ESTADOS[ult.est] ? S.ESTADOS[ult.est].nombre : "Sin dato";
    const gps = U.leer ? U.leer("sdrt2_mapa_nodo", null) : null;
    const lat = gps && isFinite(+gps.lat) ? +gps.lat : 18.0065;
    const lng = gps && isFinite(+gps.lng) ? +gps.lng : -92.9308;
    const fecha = ult ? `${U.fecha(ult.t)} ${U.hora(ult.t)}` : U.fechaHora(Date.now());
    const vbatF = (A && A.ultimoCon && A.ultimoCon("vbat")) || ult;
    const vbatTxt = vbatF && vbatF.vbat != null && vbatF.vbat >= 0 && vbatF.vbat <= 10 ? ` (${U.fmt(vbatF.vbat, 2)} V)` : "";
    return [
      `*Nodo SDRT · Laguna de las Ilusiones*${ctx.demo ? " (Ejemplo)" : ""}`,
      `Fecha: ${fecha}`,
      `Estado: *${est}*`,
      `• Turbidez: ${uVal("turb", 1)} NTU`,
      `• Conductividad: ${uVal("ce", 1)} µS/cm`,
      `• pH: ${uVal("ph", 2)}`,
      `• Batería: ${uVal("bat", 0)} %${vbatTxt}`,
      `GPS: ${lat.toFixed(5)}° N, ${Math.abs(lng).toFixed(5)}° O`,
      `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`,
    ].join("\n");
  };

  X.whatsapp = async function (ctx) {
    const texto = X.textoWhatsapp(ctx);
    const CAP = window.Capacitor;
    const SH = CAP && ((CAP.Plugins && CAP.Plugins.Share) || (CAP.registerPlugin && CAP.registerPlugin("Share")));
    if (CAP && CAP.isNativePlatform && CAP.isNativePlatform() && SH && SH.share) {
      try {
        await SH.share({ title: "Reporte rápido · Nodo SDRT", text: texto, dialogTitle: "Compartir reporte por WhatsApp" });
        return "compartido";
      } catch (e) {
        if (/cancel/i.test(String(e && (e.message || e)))) return "cancelado";
      }
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: "Reporte rápido · Nodo SDRT", text: texto });
        return "compartido";
      } catch (e) {
        if (e && e.name === "AbortError") return "cancelado";
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(texto);
        return "copiado";
      } catch (_) { /* fallback */ }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
    return "abierto";
  };
})(window.SDRT);
