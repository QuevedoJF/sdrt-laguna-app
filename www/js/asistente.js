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
  const DIAS_HISTORIAL = 60;
  const CLAVE_CHAT = "sdrt2_chat_ia";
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
  const DEC = { ce: 1, ce25: 1, cev: 3, turb: 3, ph: 2, nivel: 1, rssi: 0 };
  function lectura(f) {
    if (!f) return null;
    const o = { hora: hora(f.t) };
    for (const k of ["ce", "ce25", "ph", "nivel", "turb", "cev", "rssi"]) if (f[k] != null) o[k] = r1(f[k], DEC[k]);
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
      for (const v of ["ce", "ph", "nivel", "turb"]) {
        if (f[v] == null || !isFinite(f[v])) continue;
        const a = d[v] || (d[v] = { min: Infinity, max: -Infinity, suma: 0, n: 0 });
        a.min = Math.min(a.min, f[v]); a.max = Math.max(a.max, f[v]); a.suma += f[v]; a.n++;
      }
    }
    return [...dias.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([dia, d]) => {
      const o = { dia, horasConDatos: d.n };
      for (const v of ["ce", "ph", "nivel", "turb"]) if (d[v]) o[v] = { min: r1(d[v].min, DEC[v]), prom: r1(d[v].suma / d[v].n, DEC[v]), max: r1(d[v].max, DEC[v]) };
      if (d.alertas) o.horasConAlerta = d.alertas;
      return o;
    });
  }
  async function historialLargo(avisar) {
    if (historialCache && Date.now() - historialCache.t < 30 * 60e3) return historialCache.datos;
    avisar("Preparando el historial de los últimos " + DIAS_HISTORIAL + " días…");
    const fin = Date.now(), inicio = fin - DIAS_HISTORIAL * 864e5, datos = {};
    for (const s of [1, 2]) {
      const c = S.config().canales[s];
      if (!S.demo.activo && !String(c.id || "").trim()) continue;
      try {
        const r = await S.ts.obtener(s, inicio, fin, "p60");   // promedios por hora (se guardan en caché)
        datos[s] = resumenDiario(r.filas);
      } catch (e) { datos[s] = { error: "No se pudo descargar el historial: " + (e.message || e) }; }
    }
    historialCache = { t: Date.now(), datos };
    return datos;
  }
  async function contextoSensores(avisar) {
    const E = (S.app && S.app.estado) || {};
    const c = S.config();
    const largo = await historialLargo(avisar);
    const sistemas = {};
    for (const s of [1, 2]) {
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
      unidades: { ce: "µS/cm", ce25: "µS/cm a 25 °C", ph: "", nivel: "cm", turb: "V (señal sin calibrar: más voltaje = agua más clara)", cev: "V", rssi: "dBm" },
      sistemas,
    };
  }

  /* ---------------- Interfaz ---------------- */
  // Texto de la IA: negritas **así**, listas con "- " o "1. " y párrafos; todo escapado (nunca HTML del servidor)
  function formatear(texto) {
    const esc = (s) => U.esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    const bloques = [];
    let lista = null;
    for (const linea of String(texto).split(/\n/)) {
      const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(linea);
      if (m) { if (!lista) { lista = []; bloques.push({ lista }); } lista.push(esc(m[1])); continue; }
      lista = null;
      if (linea.trim()) bloques.push({ p: esc(linea.replace(/^#+\s*/, "")) });
    }
    return bloques.map((b) => (b.lista ? `<ul>${b.lista.map((i) => `<li>${i}</li>`).join("")}</ul>` : `<p>${b.p}</p>`)).join("");
  }
  function pintar() {
    const cont = $("#ia-mensajes");
    if (!cont) return;
    cont.replaceChildren();
    if (!mensajes.length) {
      cont.append(h("div", { class: "ia-bienvenida" },
        h("p", {}, "Pregúnteme sobre la Laguna de las Ilusiones: su calidad del agua, fauna, eventos y estudios publicados. También leo las mediciones del nodo para compararlas con lo que se sabe."),
        h("div", { class: "ia-sugerencias" }, ...SUGERENCIAS.map((s) => h("button", { type: "button", class: "chip-sug", onclick: () => enviar(s) }, s)))));
    }
    for (const m of mensajes) {
      cont.append(m.rol === "usuario"
        ? h("div", { class: "ia-msg yo" }, h("div", { class: "ia-burbuja" }, m.texto))
        : h("div", { class: "ia-msg ia" + (m.error ? " error" : "") }, h("div", { class: "ia-burbuja", html: m.error ? U.esc(m.texto) : formatear(m.texto) })));
    }
    if (ocupado) cont.append(h("div", { class: "ia-msg ia" }, h("div", { class: "ia-burbuja ia-pensando", id: "ia-estado" }, "Pensando…")));
    cont.scrollTop = cont.scrollHeight;
    const b = $("#ia-enviar"); if (b) b.disabled = ocupado;
    const borrar = $("#ia-borrar"); if (borrar) borrar.hidden = !mensajes.length;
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
      const sensores = await contextoSensores(avisoEstado);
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

  S.asistente = {
    abrir() {
      const d = $("#dlg-ia");
      if (!d) return;
      pintar();
      if (!d.open) d.showModal();
      // Despierta el servidor mientras el usuario escribe
      if (URL_IA() && navigator.onLine) fetch(URL_IA().replace(/\/api\/chat$/, "/salud"), { cache: "no-store" }).catch(() => {});
    },
    contexto: contextoSensores,   // para pruebas
  };

  function iniciar() {
    const d = $("#dlg-ia");
    if (!d) return;
    $("#ia-form").addEventListener("submit", (e) => { e.preventDefault(); enviar($("#ia-texto").value); });
    $("#ia-texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(e.target.value); } });
    $("#ia-borrar").addEventListener("click", () => { mensajes = []; guardarChat(); pintar(); });
    document.querySelectorAll("[data-ia]").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll(".pop-panel").forEach((x) => x.classList.add("oculto"));
      document.querySelectorAll("[aria-haspopup='menu']").forEach((m) => m.setAttribute("aria-expanded", "false"));
      S.asistente.abrir();
    }));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
