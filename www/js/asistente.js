/* =========================================================================
   SDRT · Asistente de la Laguna de las Ilusiones (IA)
   La pregunta va al servidor del proyecto (servidor-ia/, en Render), que
   guarda la clave de Gemini y la base de conocimiento investigada.
   Con cada pregunta se mandan las lecturas del nodo:
     - actuales (última lectura de cada sistema),
     - del periodo que se ve en pantalla (estadísticas, estados, alertas),
     - historial largo (resumen diario de los últimos 60 días).
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const $ = (q) => document.querySelector(q);
  const URL_IA = () => S.ASISTENTE_URL || "";
  const DIAS_HISTORIAL = 14;
  const CLAVE_CHAT = "sdrt2_chat_ia";
  const NECESITA_HISTORIAL = /\b(semana|semanas|mes|meses|d[ií]a|d[ií]as|hist[oó]ric|cambiado|tendencia|evoluci[oó]n|compar|sensor|sensores|nodo|lectura|lecturas|ph|conductividad|ce\b|nivel|turbidez|alerta|alertas)\b/i;
  const SUGERENCIAS = [
    "¿Cómo está el agua ahora comparada con lo que dicen los estudios?",
    "¿Qué ha cambiado en las últimas semanas según los sensores?",
    "¿Es normal el pH que marca el nodo?",
    "¿Por qué mueren peces en la laguna?",
    "¿Cuántos manatíes y cocodrilos hay?",
    "¿Es seguro tocar el agua o pescar?",
  ];

  let mensajes = [];            // [{rol:'usuario'|'ia', texto}]
  let ocupado = false;
  let historialCache = null;    // {t, datos}
  try { mensajes = JSON.parse(sessionStorage.getItem(CLAVE_CHAT) || "[]"); } catch (e) { mensajes = []; }
  const guardarChat = () => { try { sessionStorage.setItem(CLAVE_CHAT, JSON.stringify(mensajes.slice(-30))); } catch (e) { /* nada */ } };

  /* ---------------- Datos de los sensores para la IA ---------------- */
  const r1 = (x, d = 1) => (x == null || !isFinite(x) ? null : Number(x.toFixed(d)));
  const hora = (t) => (t ? new Date(t).toLocaleString("es-MX", { timeZone: "America/Mexico_City", dateStyle: "short", timeStyle: "short" }) : null);
  const DEC = { ce: 1, ce25: 1, turb: 1, ph: 2, bat: 0, vbat: 2 };
  function lectura(f) {
    if (!f) return null;
    const o = { hora: hora(f.t) };
    for (const k of ["ce", "ce25", "ph", "turb", "bat", "vbat"]) if (f[k] != null) o[k] = r1(f[k], DEC[k]);
    if (f.est != null) o.estado = (S.ESTADOS[f.est] || {}).nombre;
    if (f.st) o.causa = f.st;
    return o;
  }
  function estadisticas(st) {
    const o = {};
    for (const [k, v] of Object.entries(st || {})) {
      if (!v || !v.n) continue;
      const d = DEC[k] ?? 2;
      o[k] = { min: r1(v.min, d), prom: r1(v.prom, d), max: r1(v.max, d), mediana: r1(v.med, d), n: v.n };
    }
    return o;
  }
  function resumenDiario(filas) {
    const dias = new Map();
    const clave = (t) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Mexico_City" });
    for (const f of filas) {
      const k = clave(f.t);
      let d = dias.get(k);
      if (!d) dias.set(k, (d = { n: 0, alertas: 0 }));
      d.n++;
      if (f.est >= 1) d.alertas++;
      for (const v of ["ce", "ph", "turb", "bat"]) {
        if (f[v] == null || !isFinite(f[v])) continue;
        const a = d[v] || (d[v] = { min: Infinity, max: -Infinity, suma: 0, n: 0 });
        a.min = Math.min(a.min, f[v]); a.max = Math.max(a.max, f[v]); a.suma += f[v]; a.n++;
      }
    }
    return [...dias.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([dia, d]) => {
      const o = { dia, horasConDatos: d.n };
      for (const v of ["ce", "ph", "turb", "bat"]) if (d[v]) o[v] = { min: r1(d[v].min, DEC[v]), prom: r1(d[v].suma / d[v].n, DEC[v]), max: r1(d[v].max, DEC[v]) };
      if (d.alertas) o.horasConAlerta = d.alertas;
      return o;
    });
  }
  async function historialLargo(avisar) {
    if (historialCache && Date.now() - historialCache.t < 30 * 60e3) return historialCache.datos;
    avisar("Consultando historial reciente…");
    const fin = Date.now(), inicio = fin - DIAS_HISTORIAL * 864e5, datos = {};
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
    try {
      await Promise.all([2].map(async (s) => {
        const c = S.config().canales[s];
        if (!c || (!S.demo.activo && !String(c.id || "").trim())) return;
        try {
          const r = await S.ts.obtener(s, inicio, fin, "p60", { signal: ctrl ? ctrl.signal : undefined });
          datos[s] = resumenDiario(r.filas);
        } catch (e) { /* si tarda o falla, respondemos con los datos ya cargados en pantalla */ }
      }));
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (Object.keys(datos).length) historialCache = { t: Date.now(), datos };
    return datos;
  }
  async function contextoSensores(avisar, pregunta = "") {
    const E = (S.app && S.app.estado) || {};
    const c = S.config();
    const largo = NECESITA_HISTORIAL.test(pregunta)
      ? await historialLargo(avisar)
      : (historialCache && Date.now() - historialCache.t < 30 * 60e3 ? historialCache.datos : {});
    const sistemas = {};
    for (const s of [2]) {
      const canal = c.canales[s] || {};
      const p = E.pulso && E.pulso[s], A = E.analisis && E.analisis[s];
      const ult = p && p.filas && p.filas.length ? p.filas[p.filas.length - 1] : null;
      const o = { nombre: canal.nombre || `Sistema ${s}`, canalThingSpeak: canal.id };
      if (ult) { o.ultimaLectura = lectura(ult); o.minutosDesdeUltimaLectura = Math.round((Date.now() - ult.t) / 60e3); }
      else if (p && p.error) o.ultimaLectura = { error: p.error.message };
      if (A) {
        o.periodoEnPantalla = {
          estadisticas: estadisticas(A.stats),
          porcentajeEstados: A.porEstado && A.porEstado.n ? { normal: r1(100 * (A.porEstado[0] || 0) / A.porEstado.n), alerta: r1(100 * (A.porEstado[1] || 0) / A.porEstado.n), critico: r1(100 * (A.porEstado[2] || 0) / A.porEstado.n) } : null,
          alertasYEventos: (A.eventos || []).slice(0, 25).map((e) => ({ hora: hora(e.t), tipo: e.tipo, titulo: e.titulo, detalle: e.detalle })),
        };
        if (S.extras && S.extras.tendencias) {
          try { o.periodoEnPantalla.tendencias = S.extras.tendencias(E).filter((t) => t.s === s).map((t) => t.texto); } catch (e) { /* opcional */ }
        }
      }
      if (largo[s]) o.resumenDiarioUltimos60Dias = largo[s];
      sistemas[s] = o;
    }
    return {
      tipoDeDatos: S.demo.activo ? "DATOS DE EJEMPLO SIMULADOS (no son mediciones reales)" : "mediciones reales del Nodo SDRT",
      generado: hora(Date.now()),
      periodoEnPantalla: ($("#rango-desc") || {}).textContent || null,
      unidades: { ce: "µS/cm", ce25: "µS/cm a 25 °C", ph: "", turb: "NTU (más NTU = agua más turbia; crítico ≥ 100 NTU)", bat: "% (pack 2×18650: alerta ≤ 20 %, crítico ≤ 10 %)", vbat: "V (pack 2×18650: 6.0–8.4 V)" },
      sistemas,
    };
  }

  /* ---------------- Interfaz ---------------- */
  let graficasActivas = [];
  const PALETA_IA = ["#2e7d5b", "#38bdf8", "#f59e0b", "#ef4444", "#a78bfa", "#14b8a6", "#f97316", "#ec4899"];

  function formatearEnLinea(s) {
    const enlaces = [];
    const guardarEnlace = (url, etiqueta) => {
      const i = enlaces.length;
      enlaces.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${etiqueta}</a>`);
      return `\u0000L${i}\u0000`;
    };
    const out = U.esc(s)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, texto, url) => guardarEnlace(url, texto))
      .replace(/(^|[\s(>])(https?:\/\/[^\s<)]+)/g, (_, pre, url) => {
        const limpio = url.replace(/[.,;:!?]+$/, "");
        const cola = url.slice(limpio.length);
        return pre + guardarEnlace(limpio, limpio) + cola;
      })
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>");
    return out.replace(/\u0000L(\d+)\u0000/g, (_, idx) => enlaces[Number(idx)] || "");
  }

  function dividirFilaTabla(linea) {
    let s = linea.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    return s.split("|").map((c) => c.trim());
  }
  const esSeparadorTabla = (linea) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(linea);

  function parsearBloques(texto) {
    const lineas = String(texto || "").replace(/\r\n?/g, "\n").split("\n");
    const bloques = [];
    let i = 0;
    while (i < lineas.length) {
      const linea = lineas[i];
      // Bloque cercado ```tipo ... ```
      const mFence = /^\s*```([a-zA-Z0-9_-]*)\s*$/.exec(linea);
      if (mFence) {
        const lang = (mFence[1] || "").toLowerCase();
        const cuerpo = [];
        i++;
        while (i < lineas.length && !/^\s*```\s*$/.test(lineas[i])) {
          cuerpo.push(lineas[i]);
          i++;
        }
        if (i < lineas.length) i++;
        const raw = cuerpo.join("\n").trim();
        if (raw) {
          if (lang === "grafica" || lang === "chart" || lang === "chartjs") bloques.push({ tipo: "grafica", raw });
          else if (lang === "diagrama") bloques.push({ tipo: "diagrama", raw });
          else bloques.push({ tipo: "codigo", lang, raw });
        }
        continue;
      }
      // Tabla Markdown: encabezado + separador |---|---|
      if (linea.includes("|") && i + 1 < lineas.length && esSeparadorTabla(lineas[i + 1])) {
        const cab = dividirFilaTabla(linea);
        const filas = [];
        i += 2;
        while (i < lineas.length && lineas[i].includes("|") && lineas[i].trim()) {
          filas.push(dividirFilaTabla(lineas[i]));
          i++;
        }
        bloques.push({ tipo: "tabla", cab, filas });
        continue;
      }
      // Encabezado
      const mH = /^\s*#{1,4}\s+(.+)$/.exec(linea);
      if (mH) { bloques.push({ tipo: "titulo", texto: mH[1].trim() }); i++; continue; }
      // Lista no ordenada
      const mUl = /^\s*[-*•]\s+(.*)$/.exec(linea);
      if (mUl) {
        const items = [];
        while (i < lineas.length) {
          const m = /^\s*[-*•]\s+(.*)$/.exec(lineas[i]);
          if (!m) break;
          items.push(m[1]);
          i++;
        }
        bloques.push({ tipo: "ul", items });
        continue;
      }
      // Lista ordenada
      const mOl = /^\s*\d+[.)]\s+(.*)$/.exec(linea);
      if (mOl) {
        const items = [];
        while (i < lineas.length) {
          const m = /^\s*\d+[.)]\s+(.*)$/.exec(lineas[i]);
          if (!m) break;
          items.push(m[1]);
          i++;
        }
        bloques.push({ tipo: "ol", items });
        continue;
      }
      if (linea.trim()) bloques.push({ tipo: "p", texto: linea.trim() });
      i++;
    }
    return bloques;
  }

  function construirGrafica(raw) {
    let spec;
    try { spec = JSON.parse(raw); } catch (e) { return h("pre", { class: "ia-pre" }, h("code", {}, raw)); }
    if (!spec || !Array.isArray(spec.etiquetas) || !Array.isArray(spec.series) || !spec.series.length || typeof window.Chart !== "function") {
      return h("pre", { class: "ia-pre" }, h("code", {}, raw));
    }
    const tipoValido = ["bar", "line", "pie", "doughnut"].includes(spec.tipo) ? spec.tipo : "bar";
    const esCircular = tipoValido === "pie" || tipoValido === "doughnut";
    const oscuro = document.documentElement.dataset.tema === "oscuro";
    const colorTexto = oscuro ? "#d7e7df" : "#1f342b";
    const colorRejilla = oscuro ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.08)";
    const unidad = spec.unidad ? String(spec.unidad) : "";
    const canvas = h("canvas", { "aria-label": spec.titulo || "Gráfica generada por la IA" });
    const wrap = h("div", { class: "ia-grafica" },
      spec.titulo ? h("div", { class: "ia-grafica-titulo" }, spec.titulo) : null,
      h("div", { class: "ia-grafica-canvas" + (esCircular ? " circular" : "") }, canvas)
    );
    const datasets = spec.series.map((s, idx) => {
      const color = PALETA_IA[idx % PALETA_IA.length];
      const datos = Array.isArray(s.datos) ? s.datos.map((v) => (v == null || v === "" ? null : Number(v))) : [];
      if (esCircular) {
        return {
          label: s.nombre || `Serie ${idx + 1}`,
          data: datos,
          backgroundColor: datos.map((_, j) => PALETA_IA[j % PALETA_IA.length]),
          borderColor: oscuro ? "#0f221b" : "#ffffff",
          borderWidth: 2,
        };
      }
      return {
        label: s.nombre || `Serie ${idx + 1}`,
        data: datos,
        backgroundColor: tipoValido === "line" ? color + "33" : color + "cc",
        borderColor: color,
        borderWidth: 2,
        borderRadius: tipoValido === "bar" ? 5 : 0,
        tension: 0.25,
        spanGaps: true,
        fill: false,
      };
    });
    const chart = new window.Chart(canvas, {
      type: tipoValido,
      data: { labels: spec.etiquetas.map(String), datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: esCircular || datasets.length > 1, labels: { color: colorTexto, boxWidth: 12, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const v = ctx.parsed && typeof ctx.parsed === "object" ? ctx.parsed.y : ctx.parsed;
                const num = v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("es-MX");
                return `${ctx.dataset.label ? ctx.dataset.label + ": " : ""}${num}${unidad ? " " + unidad : ""}`;
              },
            },
          },
        },
        scales: esCircular ? {} : {
          x: { ticks: { color: colorTexto, font: { size: 11 }, maxRotation: 45 }, grid: { color: colorRejilla } },
          y: {
            ticks: { color: colorTexto, font: { size: 11 } },
            grid: { color: colorRejilla },
            title: unidad ? { display: true, text: unidad, color: colorTexto, font: { size: 11 } } : { display: false },
          },
        },
      },
    });
    graficasActivas.push(chart);
    return wrap;
  }

  function construirDiagrama(raw) {
    let spec;
    try { spec = JSON.parse(raw); } catch (e) { return h("pre", { class: "ia-pre" }, h("code", {}, raw)); }
    if (!spec || typeof spec !== "object") return h("pre", { class: "ia-pre" }, h("code", {}, raw));
    const eventos = Array.isArray(spec.eventos) ? spec.eventos : null;
    const pasos = Array.isArray(spec.pasos) ? spec.pasos : (Array.isArray(spec.nodos) ? spec.nodos : null);
    if (spec.tipo === "linea_tiempo" || (eventos && eventos.length)) {
      return h("div", { class: "ia-diag" },
        spec.titulo ? h("div", { class: "ia-diag-titulo" }, spec.titulo) : null,
        h("div", { class: "ia-timeline" },
          ...(eventos || []).map((ev) => h("div", { class: "ia-tl-item" },
            h("div", { class: "ia-tl-punto", "aria-hidden": "true" }),
            h("div", { class: "ia-tl-cuerpo" },
              h("div", { class: "ia-tl-cab" },
                ev.fecha ? h("span", { class: "ia-tl-fecha" }, String(ev.fecha)) : null,
                ev.valor ? h("span", { class: "ia-tl-valor" }, String(ev.valor)) : null
              ),
              ev.titulo ? h("div", { class: "ia-tl-titulo" }, String(ev.titulo)) : null,
              ev.detalle ? h("div", { class: "ia-tl-detalle" }, String(ev.detalle)) : null
            )
          ))
        )
      );
    }
    if (spec.tipo === "flujo" || (pasos && pasos.length)) {
      const lista = pasos || [];
      return h("div", { class: "ia-diag" },
        spec.titulo ? h("div", { class: "ia-diag-titulo" }, spec.titulo) : null,
        h("div", { class: "ia-flujo" },
          ...lista.flatMap((p, idx) => {
            const tarjeta = h("div", { class: "ia-flujo-paso" },
              h("div", { class: "ia-flujo-cab" },
                h("span", { class: "ia-flujo-num" }, String(idx + 1)),
                h("span", { class: "ia-flujo-titulo" }, String(p.titulo || p.nombre || "")),
                p.etiqueta ? h("span", { class: "ia-tl-valor" }, String(p.etiqueta)) : null
              ),
              p.detalle ? h("div", { class: "ia-flujo-detalle" }, String(p.detalle)) : null
            );
            return idx < lista.length - 1 ? [tarjeta, h("div", { class: "ia-flujo-flecha", "aria-hidden": "true" }, "↓")] : [tarjeta];
          })
        )
      );
    }
    return h("pre", { class: "ia-pre" }, h("code", {}, raw));
  }

  function construirBurbujaIA(texto) {
    const bloques = parsearBloques(texto);
    let ancho = false;
    const burbuja = h("div", { class: "ia-burbuja" });
    for (const b of bloques) {
      if (b.tipo === "p") {
        burbuja.append(h("p", { html: formatearEnLinea(b.texto) }));
      } else if (b.tipo === "titulo") {
        burbuja.append(h("h4", { class: "ia-h", html: formatearEnLinea(b.texto) }));
      } else if (b.tipo === "ul" || b.tipo === "ol") {
        burbuja.append(h(b.tipo, {}, ...b.items.map((it) => h("li", { html: formatearEnLinea(it) }))));
      } else if (b.tipo === "tabla") {
        ancho = true;
        const thead = h("thead", {}, h("tr", {}, ...b.cab.map((c) => h("th", { html: formatearEnLinea(c) }))));
        const tbody = h("tbody", {}, ...b.filas.map((f) => h("tr", {}, ...b.cab.map((_, idx) => h("td", { html: formatearEnLinea(f[idx] ?? "") })))));
        burbuja.append(h("div", { class: "ia-tabla-wrap" }, h("table", { class: "ia-tabla" }, thead, tbody)));
      } else if (b.tipo === "grafica") {
        ancho = true;
        burbuja.append(construirGrafica(b.raw));
      } else if (b.tipo === "diagrama") {
        ancho = true;
        burbuja.append(construirDiagrama(b.raw));
      } else if (b.tipo === "codigo") {
        ancho = true;
        burbuja.append(h("pre", { class: "ia-pre" }, h("code", {}, b.raw)));
      }
    }
    if (ancho) burbuja.classList.add("ia-burbuja-ancha");
    return burbuja;
  }

  function pintar() {
    const cont = $("#ia-mensajes");
    if (!cont) return;
    for (const c of graficasActivas) { try { c.destroy(); } catch (e) { /* nada */ } }
    graficasActivas = [];
    cont.replaceChildren();
    if (!mensajes.length) {
      cont.append(h("div", { class: "ia-bienvenida" },
        h("p", {}, "Pregúnteme sobre la Laguna de las Ilusiones: su calidad del agua, fauna, eventos y estudios publicados. También leo las mediciones del nodo para compararlas con lo que se sabe."),
        h("div", { class: "ia-sugerencias" }, ...SUGERENCIAS.map((s) => h("button", { type: "button", class: "chip-sug", onclick: () => enviar(s) }, s)))));
    }
    for (const m of mensajes) {
      cont.append(m.rol === "usuario"
        ? h("div", { class: "ia-msg yo" }, h("div", { class: "ia-burbuja" }, m.texto))
        : h("div", { class: "ia-msg ia" + (m.error ? " error" : "") }, m.error ? h("div", { class: "ia-burbuja" }, m.texto) : construirBurbujaIA(m.texto)));
    }
    if (ocupado) cont.append(h("div", { class: "ia-msg ia" }, h("div", { class: "ia-burbuja ia-pensando", id: "ia-estado" }, "Pensando…")));
    cont.scrollTop = cont.scrollHeight;
    const b = $("#ia-enviar"); if (b) b.disabled = ocupado;
    const borrar = $("#ia-borrar"); if (borrar) borrar.hidden = !mensajes.length;
    const expBtn = $("#ia-exportar"); if (expBtn) expBtn.hidden = !mensajes.length;
    const nota = $("#ia-nota"); if (nota) nota.hidden = mensajes.length > 0;
  }
  const avisoEstado = (t) => { const el = $("#ia-estado"); if (el) el.textContent = t; };

  async function enviar(texto) {
    texto = String(texto || "").trim();
    if (!texto || ocupado) return;
    if (!URL_IA()) { mensajes.push({ rol: "usuario", texto }, { rol: "ia", texto: "El asistente todavía no está conectado a su servidor.", error: true }); pintar(); return; }
    if (!navigator.onLine) { mensajes.push({ rol: "usuario", texto }, { rol: "ia", texto: "Este equipo no tiene internet. El asistente necesita conexión.", error: true }); pintar(); return; }
    mensajes.push({ rol: "usuario", texto });
    ocupado = true; pintar(); guardarChat();
    const entrada = $("#ia-texto"); if (entrada) entrada.value = "";
    let lento = null;
    try {
      const sensores = await contextoSensores(avisoEstado, texto);
      avisoEstado("Pensando…");
      // Render (plan gratuito) duerme el servidor tras 15 min sin uso: despertarlo tarda ~1 min
      lento = setTimeout(() => avisoEstado("Despertando el servidor del asistente (puede tardar hasta un minuto la primera vez)…"), 6000);
      const r = await fetch(URL_IA(), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensajes: mensajes.filter((m) => !m.error).slice(-12).map((m) => ({ rol: m.rol, texto: m.texto })), sensores }),
        signal: AbortSignal.timeout ? AbortSignal.timeout(100000) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.texto) throw new Error(j.error || `El servidor respondió ${r.status}.`);
      mensajes.push({ rol: "ia", texto: j.texto });
    } catch (e) {
      const msg = e && e.name === "TimeoutError" ? "El asistente tardó demasiado en responder. Intente de nuevo." : (e && e.message) || "No se pudo consultar al asistente.";
      mensajes.push({ rol: "ia", texto: /Failed to fetch|NetworkError|Load failed/i.test(msg) ? "No se pudo conectar con el servidor del asistente. Revise su internet e intente de nuevo." : msg, error: true });
    } finally {
      clearTimeout(lento); ocupado = false; guardarChat(); pintar();
    }
  }

  const limpiarMd = (s) => String(s || "")
    .replace(/`([^`]+)`/g, "$1").replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1$2")
    .replace(/→/g, "->").replace(/↔/g, "<->").replace(/−/g, "-").replace(/≥/g, ">=").replace(/≤/g, "<=")
    .replace(/≈/g, "aprox.").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/²/g, "2").replace(/³/g, "3")
    .replace(/[ΩΩ]/g, "Ohm").replace(/ρ/g, "r").replace(/[^\x09\x0a\x0d\x20-\xff]/g, "");

  async function exportarChatPdf() {
    if (!mensajes.length) return;
    const btn = $("#ia-exportar");
    if (btn) { btn.disabled = true; btn.textContent = "Generando…"; }
    try {
      const LIB = (S.exportar && S.exportar.LIB) || { jspdf: ["vendor/jspdf.umd.min.js"], autotable: ["vendor/jspdf.plugin.autotable.min.js"] };
      if (!window.jspdf) await U.cargarScript(LIB.jspdf);
      if (!window.jspdf.jsPDF.API.autoTable) await U.cargarScript(LIB.autotable);
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const W = 210, H = 297, M = 16, ANCHO = W - 2 * M;
      let y = 20;

      const asegurar = (hNec) => { if (y + hNec > H - 18) { doc.addPage(); y = 20; } };
      const textoPdf = (t, { tam = 10, bold = false, col = [15, 35, 28], indent = 0, sp = 4.6 } = {}) => {
        doc.setFont("helvetica", bold ? "bold" : "normal");
        doc.setFontSize(tam);
        doc.setTextColor(...col);
        const lineas = doc.splitTextToSize(limpiarMd(t), ANCHO - indent);
        for (const l of lineas) {
          asegurar(sp + 1);
          doc.text(l, M + indent, y);
          y += sp;
        }
      };

      // Encabezado del documento
      doc.setFillColor(20, 82, 59);
      doc.rect(0, 0, W, 14, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(255, 255, 255);
      doc.text("Consulta a la IA · Laguna de las Ilusiones (Nodo SDRT)", M, 9.2);
      y = 22;
      textoPdf(`Generado: ${U.fechaHora(Date.now())} · Instituto Tecnológico de Villahermosa`, { tam: 8.5, col: [80, 105, 95], sp: 4.5 });
      y += 2;

      const canvases = Array.from(document.querySelectorAll("#ia-mensajes .ia-grafica canvas"));
      let idxCanvas = 0;

      for (const m of mensajes) {
        if (m.error) continue;
        asegurar(14);
        if (m.rol === "usuario") {
          doc.setFillColor(226, 245, 236);
          doc.setFont("helvetica", "normal"); doc.setFontSize(9.8);
          const lns = doc.splitTextToSize(limpiarMd(m.texto), ANCHO - 8);
          const alto = Math.max(12, lns.length * 4.6 + 9.5);
          asegurar(alto + 4);
          doc.roundedRect(M, y - 3.5, ANCHO, alto, 2, 2, "F");
          textoPdf("Pregunta:", { tam: 8.5, bold: true, col: [20, 82, 59], indent: 3, sp: 4.2 });
          textoPdf(m.texto, { tam: 9.8, bold: false, col: [11, 33, 26], indent: 3, sp: 4.6 });
          y += 5;
          continue;
        }

        textoPdf("Respuesta de la IA:", { tam: 8.8, bold: true, col: [20, 82, 59], sp: 4.5 });
        const bloques = parsearBloques(m.texto);
        for (const b of bloques) {
          if (b.tipo === "titulo") {
            y += 1.5;
            textoPdf(b.texto, { tam: 10.5, bold: true, col: [11, 33, 26], sp: 5 });
          } else if (b.tipo === "p") {
            textoPdf(b.texto, { tam: 9.5, sp: 4.5 });
            y += 1.5;
          } else if (b.tipo === "ul" || b.tipo === "ol") {
            b.items.forEach((it, k) => textoPdf(`${b.tipo === "ol" ? `${k + 1}.` : "•"} ${it}`, { tam: 9.3, indent: 3, sp: 4.4 }));
            y += 1.5;
          } else if (b.tipo === "tabla") {
            asegurar(18);
            doc.autoTable({
              startY: y,
              margin: { left: M, right: M },
              head: [b.cab.map(limpiarMd)],
              body: b.filas.map((f) => f.map(limpiarMd)),
              styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [15, 35, 28] },
              headStyles: { fillColor: [20, 82, 59], textColor: [255, 255, 255], fontStyle: "bold" },
              alternateRowStyles: { fillColor: [243, 248, 245] },
            });
            y = doc.lastAutoTable.finalY + 5;
          } else if (b.tipo === "grafica") {
            const cv = canvases[idxCanvas++];
            try {
              const specG = JSON.parse(b.raw);
              if (specG && specG.titulo) textoPdf(specG.titulo, { tam: 9.5, bold: true, col: [20, 82, 59], sp: 4.5 });
            } catch (_) { /* sin título */ }
            if (cv) {
              try {
                const tmp = document.createElement("canvas");
                tmp.width = cv.width || 640;
                tmp.height = cv.height || 360;
                const tctx = tmp.getContext("2d");
                const oscuro = document.documentElement.getAttribute("data-tema") === "oscuro";
                tctx.fillStyle = oscuro ? "#0f241c" : "#ffffff";
                tctx.fillRect(0, 0, tmp.width, tmp.height);
                tctx.drawImage(cv, 0, 0);
                const img = tmp.toDataURL("image/png");
                const ratio = (tmp.width || 1) / (tmp.height || 1);
                let wImg = ANCHO;
                let altoImg = wImg / ratio;
                if (altoImg > 86) { altoImg = 86; wImg = Math.min(ANCHO, altoImg * ratio); }
                const xImg = M + (ANCHO - wImg) / 2;
                asegurar(altoImg + 6);
                doc.setDrawColor(207, 228, 217);
                doc.rect(xImg, y, wImg, altoImg);
                doc.addImage(img, "PNG", xImg + 0.5, y + 0.5, wImg - 1, altoImg - 1, undefined, "FAST");
                y += altoImg + 5;
              } catch (_) { /* ignorar si falla canvas */ }
            }
          } else if (b.tipo === "diagrama") {
            try {
              const spec = JSON.parse(b.raw);
              const filas = (spec.eventos || spec.pasos || []).map((it, idx) => [
                it.fecha || `Paso ${idx + 1}`,
                limpiarMd(it.titulo || ""),
                limpiarMd([it.valor, it.etiqueta, it.detalle].filter(Boolean).join(" · ")),
              ]);
              if (spec.titulo) textoPdf(spec.titulo, { tam: 9.8, bold: true, col: [20, 82, 59], sp: 4.8 });
              if (filas.length) {
                asegurar(18);
                doc.autoTable({
                  startY: y,
                  margin: { left: M, right: M },
                  head: [[spec.tipo === "linea_tiempo" ? "Fecha" : "Paso", "Elemento", "Detalle"]],
                  body: filas,
                  styles: { fontSize: 8.5, cellPadding: 2.2 },
                  headStyles: { fillColor: [34, 111, 84], textColor: [255, 255, 255] },
                });
                y = doc.lastAutoTable.finalY + 5;
              }
            } catch (_) {
              textoPdf(b.raw, { tam: 8.2, indent: 2, sp: 4 });
            }
          } else if (b.tipo === "codigo") {
            asegurar(12);
            doc.setFont("courier", "normal"); doc.setFontSize(8.2); doc.setTextColor(30, 41, 59);
            const lns = doc.splitTextToSize(b.raw, ANCHO - 6);
            for (const l of lns) { asegurar(4.2); doc.text(l, M + 3, y); y += 3.9; }
            y += 2;
          }
        }
        y += 3;
      }

      const totalPags = doc.getNumberOfPages();
      for (let p = 1; p <= totalPags; p++) {
        doc.setPage(p);
        doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110, 130, 120);
        doc.text(`Nodo SDRT · Laguna de las Ilusiones · Página ${p} de ${totalPags}`, W / 2, H - 8, { align: "center" });
      }
      U.descargar(U.nombreArchivo("SDRT_chat_IA") + ".pdf", doc.output("blob"), "application/pdf");
    } catch (e) {
      mensajes.push({ rol: "ia", texto: `No se pudo exportar el chat a PDF: ${(e && e.message) || e}`, error: true });
      pintar();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Exportar PDF"; }
    }
  }

  S.asistente = {
    abrir() {
      const d = $("#dlg-ia");
      if (!d) return;
      pintar();
      if (!d.open) d.showModal();
      // Despierta el servidor mientras el usuario escribe
      if (URL_IA() && navigator.onLine) fetch(URL_IA().replace(/\/api\/chat$/, "/salud"), { cache: "no-store" }).catch(() => {});
    },
    exportarPdf: exportarChatPdf,
    contexto: contextoSensores,   // para pruebas
  };

  function iniciar() {
    const d = $("#dlg-ia");
    if (!d) return;
    $("#ia-form").addEventListener("submit", (e) => { e.preventDefault(); enviar($("#ia-texto").value); });
    $("#ia-texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(e.target.value); } });
    $("#ia-borrar").addEventListener("click", () => { mensajes = []; guardarChat(); pintar(); });
    const expBtn = $("#ia-exportar");
    if (expBtn) expBtn.addEventListener("click", exportarChatPdf);
    document.querySelectorAll("[data-ia]").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll(".pop-panel").forEach((x) => x.classList.add("oculto"));
      document.querySelectorAll("[aria-haspopup='menu']").forEach((m) => m.setAttribute("aria-expanded", "false"));
      S.asistente.abrir();
    }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
