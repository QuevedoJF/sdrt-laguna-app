/* =========================================================================
   SDRT · Funciones adicionales de la página
   1. Valores de referencia (NOM / FAO) en gráficas e informe
   2. Bitácora de notas de campo (se guardan en este navegador)
   3. Resumen diario
   4. Aviso de tendencia (antes de llegar a la alerta)
   5. Notificaciones del navegador
   6. Modo pantalla grande (proyector)
   7. Ayuda, preguntas frecuentes, acerca de e historial de versiones
   8. Instalación como app (PWA)
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const X = (S.extras = {});
  const $ = (s) => document.querySelector(s);
  const app = () => S.app;
  const cfg = () => S.config();
  const vistaSistemas = () => [2];
  const nomS = (s) => (cfg().canales[s] && cfg().canales[s].nombre) || "Sistema Multisensor";

  /* ======================= 1. Valores de referencia ======================= */
  // Verifique la versión vigente de cada norma antes de usar los resultados en un dictamen.
  S.REFERENCIAS = {
    ph: [
      { id: "nom127", corto: "NOM-127", nombre: "NOM-127-SSA1-2021 (agua para uso y consumo humano)", min: 6.5, max: 8.5 },
      { id: "nom001", corto: "NOM-001", nombre: "NOM-001-SEMARNAT-2021 (descargas de aguas residuales a cuerpos receptores)", min: 6.0, max: 9.0 },
    ],
    ce: [
      { id: "fao", corto: "FAO", nombre: "FAO, calidad del agua para riego (Ayers y Westcot, 1985)", cortes: [700, 3000],
        clases: ["Sin restricción (menor a 700 µS/cm)", "Restricción ligera a moderada (700 a 3 000 µS/cm)", "Restricción severa (mayor a 3 000 µS/cm)"] },
    ],
  };
  X.refsActivas = () => U.leer("sdrt2_refs", true);
  X.lineasReferencia = (k) => {
    if (!X.refsActivas()) return [];
    const out = [];
    for (const r of S.REFERENCIAS[k] || []) {
      if (r.min != null) out.push({ v: r.min, t: `${r.corto} ${r.min}`, norma: 1 }, { v: r.max, t: `${r.corto} ${r.max}`, norma: 1 });
      for (const c of r.cortes || []) out.push({ v: c, t: `${r.corto} ${c}`, norma: 1 });
    }
    return out;
  };
  /** Clasifica los valores frente a cada referencia: [{ref, filas:[{t, c, pct}]}] */
  X.compararReferencias = (k, valores) => {
    const n = valores.length;
    if (!n) return [];
    return (S.REFERENCIAS[k] || []).map((r) => {
      let filas;
      if (r.min != null) {
        filas = [[`Dentro del intervalo ${r.min} a ${r.max}`, (v) => v >= r.min && v <= r.max],
          [`Por debajo de ${r.min}`, (v) => v < r.min], [`Por encima de ${r.max}`, (v) => v > r.max]]
          .map(([t, f]) => ({ t, c: valores.filter(f).length }));
      } else {
        filas = r.clases.map((t, i) => ({ t, c: valores.filter((v) => (i === 0 || v >= r.cortes[i - 1]) && (i === r.cortes.length || v < r.cortes[i])).length }));
      }
      return { ref: r, filas: filas.map((f) => ({ ...f, pct: (f.c / n) * 100 })) };
    });
  };

  /* ======================= 2. Notas de campo ======================= */
  const CLAVE_NOTAS = "sdrt2_notas";
  X.notas = () => U.leer(CLAVE_NOTAS, []);
  X.notasEn = (a, b, sistemas) => X.notas().filter((n) => n.t >= a && n.t <= b && (!n.s || sistemas.includes(n.s)));
  function guardarNotas(lista) {
    U.guardar(CLAVE_NOTAS, lista.sort((a, b) => a.t - b.t));
    pintarListaNotas();
    if (app() && app().estado.r && app().repintar) { app().estado.claveGraf = ""; app().repintar(); }
  }
  const aLocal = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60e3); return d.toISOString().slice(0, 16); };
  function abrirNotas() {
    const dlg = $("#dlg-notas");
    $("#nota-fecha").value = aLocal(Date.now());
    $("#nota-texto").value = "";
    $("#nota-sis").value = app() && app().estado.vista !== "comp" ? app().estado.vista : "0";
    $("#nota-msg").textContent = "";
    pintarListaNotas();
    dlg.showModal();
    $("#nota-texto").focus();
  }
  function agregarNota() {
    const texto = $("#nota-texto").value.trim();
    const t = Date.parse($("#nota-fecha").value);
    if (!texto) { $("#nota-msg").textContent = "Escriba la nota."; return; }
    if (!isFinite(t)) { $("#nota-msg").textContent = "La fecha no es válida."; return; }
    const lista = X.notas();
    lista.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t, s: Number($("#nota-sis").value) || 0, texto: texto.slice(0, 500) });
    guardarNotas(lista);
    $("#nota-texto").value = "";
    $("#nota-msg").textContent = "Nota guardada.";
  }
  function pintarListaNotas() {
    const ul = $("#notas-lista");
    if (!ul) return;
    const lista = X.notas().slice().reverse();
    if (!lista.length) { ul.replaceChildren(h("li", { class: "vacio" }, "Todavía no hay notas.")); return; }
    ul.replaceChildren(...lista.map((n) => {
      const b = h("button", { class: "btn-ico", type: "button", title: "Borrar nota", "aria-label": "Borrar nota", html: U.ic("borrar") });
      b.addEventListener("click", () => {
        if (b.dataset.c !== "1") { b.dataset.c = "1"; b.title = "Clic otra vez para borrar"; b.classList.add("confirmar"); return; }
        guardarNotas(X.notas().filter((x) => x.id !== n.id));
      });
      return h("li", {}, h("div", {}, h("b", { class: "num" }, `${U.fecha(n.t)} · ${U.hora(n.t)}`), h("span", { class: "nota-sis" }, n.s ? `Sistema ${n.s}` : "Ambos sistemas"), h("p", {}, n.texto)), b);
    }));
  }
  function exportarNotas() {
    U.descargar(U.nombreArchivo("SDRT_notas") + ".json", JSON.stringify({ tipo: "sdrt-notas", version: 1, notas: X.notas() }, null, 2), "application/json");
  }
  const MAX_JSON_BYTES = 2 * 1024 * 1024;
  function importarNotas(archivo) {
    if (!archivo || !/\.json$/i.test(archivo.name || "")) {
      $("#nota-msg").textContent = "Seleccione un archivo con extensión .json.";
      return;
    }
    if (archivo.size > MAX_JSON_BYTES) {
      $("#nota-msg").textContent = "El archivo supera el límite permitido (2 MB).";
      return;
    }
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(String(r.result || ""));
        if (!j || typeof j !== "object" || !Array.isArray(j.notas)) throw new Error("formato");
        const nuevas = j.notas.slice(0, 2000).filter((n) => n && typeof n === "object" && isFinite(Number(n.t)) && typeof n.texto === "string" && n.texto.trim().length > 0);
        const actuales = X.notas(), ids = new Set(actuales.map((n) => n.id));
        const sumar = nuevas.filter((n) => !ids.has(String(n.id || ""))).map((n, idx) => ({
          id: typeof n.id === "string" && n.id.trim() ? n.id.slice(0, 40) : `${Date.now().toString(36)}_${idx}`,
          t: Number(n.t),
          s: [0, 1, 2].includes(Number(n.s)) ? Number(n.s) : 0,
          texto: n.texto.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B-\u200F\u202A-\u202E]/g, "").trim().slice(0, 500),
        })).filter((n) => n.texto);
        guardarNotas(actuales.concat(sumar));
        $("#nota-msg").textContent = `Se agregaron ${sumar.length} notas.`;
      } catch (e) { $("#nota-msg").textContent = "El archivo no es un respaldo de notas válido."; }
    };
    r.readAsText(archivo);
  }
  // Panel de notas en la columna de alertas
  function pintarPanelNotas(E) {
    const cont = $("#p-notas");
    if (!cont || !E.r) return;
    const lista = X.notasEn(E.r.inicio, Math.max(E.r.fin, Date.now()), vistaSistemas(E)).slice(-6).reverse();
    cont.replaceChildren(
      h("div", { class: "panel-cab" }, h("h2", {}, "Notas de campo"), h("button", { class: "btn chico", type: "button", onclick: abrirNotas }, "Agregar nota")),
      lista.length
        ? h("ul", { class: "notas-mini" }, ...lista.map((n) => h("li", {}, h("b", { class: "num" }, `${U.fecha(n.t)} ${U.hora(n.t)}`), n.s && E.vista === "comp" ? h("span", { class: "nota-sis" }, `S${n.s}`) : null, h("span", {}, n.texto))))
        : h("p", { class: "nota" }, "Anote lo que pasó (lluvia, calibración, limpieza de la sonda…) para entender los datos después. Las notas aparecen en las gráficas y en el informe PDF."));
  }

  /* ======================= 3. Resumen diario ======================= */
  const claveDia = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  function pintarDiario(E) {
    const cont = $("#p-diario");
    if (!cont) return;
    const sis = vistaSistemas(E).filter((s) => E.analisis[s]);
    if (!sis.length) { cont.replaceChildren(); return; }
    const cuerpo = [];
    for (const s of sis) {
      const A = E.analisis[s];
      const dias = new Map();
      for (const f of A.F) { const k = claveDia(f.t); if (!dias.has(k)) dias.set(k, []); dias.get(k).push(f); }
      for (const [dia, filas] of [...dias.entries()].sort((a, b) => b[0] - a[0])) {
        const ini = Math.max(dia, A.inicio), fin = Math.min(dia + 864e5, Math.max(A.fin, Date.now()), dia + 864e5);
        const esperadas = Math.max(1, (fin - ini) / A.pasoMs);
        const cob = Math.min(100, (filas.length / esperadas) * 100);
        const est = filas.filter((f) => f.est != null);
        const alerta = est.length ? (est.filter((f) => f.est >= 1).length / est.length) * 100 : null;
        const peor = est.length ? Math.max(...est.map((f) => f.est)) : null;
        const res = (k) => {
          const v = filas.map((f) => f[k]).filter((x) => x != null);
          if (!v.length) return "—";
          const m = v.reduce((a, b) => a + b, 0) / v.length, d = S.VARS[k].dec;
          return `${U.fmt(m, d)} (${U.fmt(Math.min(...v), d)}–${U.fmt(Math.max(...v), d)})`;
        };
        cuerpo.push({ s, dia, n: filas.length, cob, ce: res("ce"), ph: res("ph"), turb: res("turb"), bat: res("bat"), alerta, peor,
          hay: { ce: A.presentes.ce, ph: A.presentes.ph, turb: A.presentes.turb, bat: A.presentes.bat } });
      }
    }
    const hay = (k) => cuerpo.some((r) => r.hay[k]);
    const cols = [["ce", "CE media (mín–máx), µS/cm"], ["ph", "pH medio (mín–máx)"], ["turb", "Turbidez media, NTU"], ["bat", "Batería media, %"]].filter(([k]) => hay(k));
    const varios = sis.length > 1;
    const tabla = h("table", { class: "tabla tabla-diaria" },
      h("thead", {}, h("tr", {}, h("th", {}, "Día"), varios ? h("th", {}, "Sistema") : null, h("th", {}, "Estado"), h("th", { class: "num" }, "Lecturas"), h("th", { class: "num" }, "Cobertura"),
        h("th", { class: "num" }, "Tiempo en alerta"), ...cols.map(([, t]) => h("th", { class: "num" }, t)))),
      h("tbody", {}, ...cuerpo.map((r) => h("tr", {},
        h("td", { class: "td-t", "data-etq": "Día" }, new Date(r.dia).toLocaleDateString("es-MX", { weekday: "short", day: "numeric", month: "short", year: "numeric" })),
        varios ? h("td", { "data-etq": "Sistema" }, `Sistema ${r.s}`) : null,
        h("td", { class: "td-est", "data-etq": "Estado" }, r.peor == null ? "—" : h("span", { class: "chip chico e" + r.peor, html: `${U.icono(r.peor)}<span>${S.ESTADOS[r.peor].nombre}</span>` })),
        h("td", { class: "num", "data-etq": "Lecturas" }, r.n.toLocaleString("es-MX")),
        h("td", { class: "num", "data-etq": "Cobertura" }, `${U.fmt(r.cob, 0)} %`),
        h("td", { class: "num", "data-etq": "Tiempo en alerta" }, r.alerta == null ? "—" : `${U.fmt(r.alerta, 1)} %`),
        ...cols.map(([k, t]) => h("td", { class: "num", "data-etq": t }, r[k]))))));
    cont.replaceChildren(
      h("p", { class: "nota" }, "Un renglón por día del periodo elegido. “Estado” es el peor que se registró ese día. Para ver varios días, elija 7 días, 4 semanas o un mes en el selector de periodo."),
      h("div", { class: "tabla-scroll" }, tabla));
  }

  /* ======================= 4. Tendencia ======================= */
  function regresion(pts) {
    const n = pts.length, sx = pts.reduce((a, p) => a + p[0], 0), sy = pts.reduce((a, p) => a + p[1], 0);
    const sxx = pts.reduce((a, p) => a + p[0] * p[0], 0), sxy = pts.reduce((a, p) => a + p[0] * p[1], 0), syy = pts.reduce((a, p) => a + p[1] * p[1], 0);
    const den = n * sxx - sx * sx;
    if (!den) return null;
    const m = (n * sxy - sx * sy) / den, b = (sy - m * sx) / n;
    const r = (n * sxy - sx * sy) / Math.sqrt(den * (n * syy - sy * sy) || 1);
    return { m, b, r2: r * r };
  }
  X.tendencias = (E) => {
    const out = [], c = cfg(), ahora = Date.now();
    for (const s of vistaSistemas(E)) {
      const A = E.analisis[s];
      if (!A || A.agregado) continue;
      const rec = A.F.filter((f) => f.t >= ahora - 2 * 3600e3);
      if (rec.length < 20) continue;
      const span = (rec[rec.length - 1].t - rec[0].t) / 3600e3;
      if (span < 0.75) continue;
      const vars = [
        { k: "ce", nombre: "la conductividad", u: "µS/cm", dec: 0, umbral: (m) => 0.05 * m },
        { k: "ph", nombre: "el pH", u: "", dec: 2, umbral: () => 0.2 },
        { k: "turb", nombre: "la turbidez", u: "NTU", dec: 1, umbral: () => 15 },
      ];
      for (const v of vars) {
        const pts = rec.filter((f) => f[v.k] != null).map((f) => [(f.t - rec[0].t) / 3600e3, f[v.k]]);
        if (pts.length < 20) continue;
        const r = regresion(pts);
        if (!r || r.r2 < 0.6) continue;
        const media = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        const cambio = r.m * span;
        if (Math.abs(cambio) < v.umbral(media)) continue;
        const sube = r.m > 0, actual = pts[pts.length - 1][1];
        let falta = "";
        let limite = null;
        if (v.k === "ce" && A.refs.ce) limite = A.refs.ce * (1 + (sube ? 1 : -1) * c.ce.amarillo / 100);
        if (v.k === "ph") limite = sube ? c.ph.verdeMax : c.ph.verdeMin;
        if (v.k === "turb" && sube) limite = c.turb.rojo;
        if (limite != null && (sube ? actual < limite : actual > limite)) {
          const min = ((limite - actual) / r.m) * 60;
          if (min > 0 && min < 6 * 60) falta = ` A este ritmo pasaría a Alerta en unos ${U.duracion(min * 60e3)}.`;
        }
        const extra = v.k === "turb" ? (sube ? " (el agua se está enturbiando)" : " (el agua se está aclarando)") : "";
        out.push({ s, texto: `${nomS(s)}: ${v.nombre} lleva ${U.duracion(span * 3600e3)} ${sube ? "subiendo" : "bajando"}${extra}, ${sube ? "+" : "−"}${U.fmt(Math.abs(r.m), v.dec)}${v.u ? " " + v.u : ""} por hora.`, falta });
      }
    }
    return out;
  };
  X.avisos = (E, aviso) => X.tendencias(E).map((t) => { const a = aviso("tend", "Tendencia: ", t.texto + t.falta); a.classList.add("tend"); return a; });

  /* ======================= 5. Notificaciones (navegador y app Android) ======================= */
  const CLAVE_NOTIF = "sdrt2_notificar";
  const memoria = {};
  // Dentro de la app Android (Capacitor) se usan las notificaciones del sistema en lugar de las del navegador.
  const CAP = window.Capacitor;
  const NATIVA = !!(CAP && (CAP.isNativePlatform ? CAP.isNativePlatform() : CAP.platform && CAP.platform !== "web"));
  X.esAppNativa = NATIVA;
  const plugin = (n) => (CAP && ((CAP.Plugins && CAP.Plugins[n]) || (CAP.registerPlugin && CAP.registerPlugin(n)))) || null;
  const LN = NATIVA ? plugin("LocalNotifications") : null;
  const BR = NATIVA ? plugin("BackgroundRunner") : null;
  const ETQ_RUNNER = "com.sdrt.lagunailusiones.alertas";
  let permisoNativo = false;
  async function pedirPermisoNativo(preguntar) {
    if (!LN) return false;
    try {
      let r = await LN.checkPermissions();
      if (r.display !== "granted" && preguntar) r = await LN.requestPermissions();
      permisoNativo = r.display === "granted";
      if (permisoNativo && BR) { try { await BR.requestPermissions({ apis: ["notifications"] }); } catch (e) { /* opcional */ } }
    } catch (e) { permisoNativo = false; }
    return permisoNativo;
  }
  // Avisa al revisor de segundo plano que la app está abierta (para no repetir avisos) y le pasa los canales.
  function avisarRunner() {
    if (!BR) return;
    try { BR.dispatchEvent({ label: ETQ_RUNNER, event: "configurar", details: { canales: cfg().canales, activo: !!U.leer(CLAVE_NOTIF, true) } }).catch(() => {}); } catch (e) { /* nada */ }
  }
  X.notificarActivo = () => NATIVA
    ? U.leer(CLAVE_NOTIF, true) && permisoNativo
    : U.leer(CLAVE_NOTIF, false) && "Notification" in window && Notification.permission === "granted";
  async function activarNotificaciones(si) {
    if (!si) { U.guardar(CLAVE_NOTIF, false); avisarRunner(); return true; }
    if (NATIVA) {
      if (!(await pedirPermisoNativo(true))) { alerta("Android no dio permiso para notificaciones. Actívelo en Ajustes del teléfono → Apps → Calidad del Agua SDRT → Notificaciones."); return false; }
      U.guardar(CLAVE_NOTIF, true); avisarRunner();
      notificar("Notificaciones activadas", "Le avisaremos cuando un sistema pase a Alerta o Crítico, vuelva a Normal o se desconecte. Con la app cerrada se revisa cada 15 min.", "sdrt-prueba");
      return true;
    }
    if (!("Notification" in window)) { alerta("Este navegador no permite notificaciones."); return false; }
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (p !== "granted") { alerta("El navegador no dio permiso para mostrar notificaciones. Actívelo en el candado junto a la dirección de la página."); return false; }
    U.guardar(CLAVE_NOTIF, true);
    notificar("Notificaciones activadas", "Le avisaremos aquí cuando un sistema pase a Alerta, a Crítico o se desconecte.", "sdrt-prueba");
    return true;
  }
  function alerta(t) { const el = $("#notif-msg"); if (el) el.textContent = t; }
  // Mismo número para el mismo tipo de aviso: el nuevo reemplaza al anterior en la barra de notificaciones.
  function idDe(tag) { let x = 7; for (const ch of String(tag)) x = (x * 31 + ch.charCodeAt(0)) | 0; return Math.abs(x) % 100000 + 1000; }
  function notificar(titulo, cuerpo, tag) {
    if (NATIVA) {
      if (LN) LN.schedule({ notifications: [{ id: idDe(tag), title: titulo, body: cuerpo, autoCancel: true }] }).catch(() => {});
      return;
    }
    try { new Notification(titulo, { body: cuerpo, tag, icon: "icons/icono-192.png" }); } catch (e) { /* algunos navegadores solo desde el service worker */ }
  }
  if (NATIVA) {
    // En la app los avisos vienen activados: al abrirla por primera vez Android pregunta si se permiten.
    pedirPermisoNativo(U.leer(CLAVE_NOTIF, true)).then(() => { const n = $("#cfg-notif"); if (n) n.checked = X.notificarActivo(); });
    avisarRunner();
    setInterval(avisarRunner, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) avisarRunner(); });
  }
  const LECTURA_FRESCA_MS = 10 * 60e3;
  const SIN_DATOS_MS = 10 * 60e3;
  const MAX_EDAD_SIN_DATOS_MS = 45 * 60e3;
  const RECONECTA_MS = 5 * 60e3;
  async function vigilar() {
    if (!X.notificarActivo() || S.demo.activo) return;
    for (const s of [2]) {
      const c = cfg().canales[s];
      if (!c || !String(c.id || "").trim()) continue;
      let p;
      try { p = await S.ts.pulso(s); } catch (e) { continue; }
      const u = p.filas[p.filas.length - 1];
      if (!u) continue;
      const edad = Date.now() - u.t;
      const m = memoria[s] || (memoria[s] = { est: u.est, t: u.t, caido: edad > SIN_DATOS_MS, inicio: true });
      const nombre = nomS(s);
      if (!m.inicio) {
        if (edad <= LECTURA_FRESCA_MS && u.est != null && u.est !== m.est && u.t !== m.t) {
          if (u.est >= 1) notificar(`${nombre}: ${S.ESTADOS[u.est].nombre}`, `${u.ce != null ? `CE ${U.fmt(u.ce, 0)} µS/cm. ` : ""}${u.ph != null ? `pH ${U.fmt(u.ph, 2)}. ` : ""}${u.st ? "Causa: " + u.st : ""}`, `sdrt-est-${s}`);
          else if (m.est >= 1) notificar(`${nombre}: volvió a Normal`, "Las mediciones regresaron al rango normal.", `sdrt-est-${s}`);
        }
        if (edad > SIN_DATOS_MS && edad <= MAX_EDAD_SIN_DATOS_MS && !m.caido) {
          notificar(`${nombre}: sin datos`, `No llegan lecturas desde hace ${U.duracion(edad)}. Revise la alimentación y el internet del nodo.`, `sdrt-red-${s}`);
        }
        if (edad <= RECONECTA_MS && m.caido && u.t !== m.t) {
          notificar(`${nombre}: volvió a enviar datos`, "El nodo se reconectó.", `sdrt-red-${s}`);
        }
      }
      m.inicio = false;
      m.t = u.t;
      if (u.est != null) m.est = u.est;
      m.caido = edad > SIN_DATOS_MS ? true : edad <= RECONECTA_MS ? false : m.caido;
    }
  }
  setInterval(vigilar, 30000);

  /* ======================= 6. Pantalla grande ======================= */
  const VARS_GRANDES = [["ce", "Conductividad", "µS/cm", 0], ["ph", "pH", "", 2], ["turb", "Turbidez", "NTU", 1], ["bat", "Batería", "%", 0]];
  function pintarPantalla() {
    const cont = $("#pantalla");
    if (!cont || cont.hidden) return;
    const E = app().estado;
    const cuerpo = $("#pantalla-cuerpo");
    // Siempre los dos sistemas configurados, aunque la página esté mostrando solo uno
    const sis = sistemasPantalla();
    cuerpo.dataset.n = String(sis.length || 1);
    if (!sis.length) { cuerpo.replaceChildren(h("p", { class: "pg-vacio" }, "Esperando lecturas…")); return; }
    cuerpo.replaceChildren(...sis.map((s) => {
      const filas = filasPantalla(s);
      if (!filas.length) {
        return h("section", { class: "pg-sis e-1" },
          h("header", {}, h("h2", {}, nomS(s)), h("span", { class: "pg-estado" }, h("span", {}, "Sin lecturas"))),
          h("p", { class: "pg-vacio" }, "Esperando lecturas de este sistema…"),
          h("footer", {}, "Revise la alimentación y el internet del nodo."));
      }
      const u = filas[filas.length - 1], edad = Date.now() - u.t;
      const enLinea = edad <= cfg().enLineaS * 1000;
      const A = E.analisis && E.analisis[s];
      // Último valor válido de cada parámetro (igual que las tarjetas): una lectura puede llegar sin turbidez
      const ultimo = (k) => { if (A && A.ultimoCon) { const f = A.ultimoCon(k); if (f && f[k] != null) return f[k]; }
        for (let i = filas.length - 1; i >= 0; i--) if (filas[i][k] != null) return filas[i][k]; return null; };
      const valores = VARS_GRANDES.map(([k, t, un, d]) => [k, t, un, d, ultimo(k)]).filter((x) => x[4] != null);
      let est = u.est != null ? u.est : -1;
      let motivo = "Sin estado";
      if (est < 0 && A) for (const [k, , , , v] of valores) { try { const r = S.estadoVariable(k, v, A, cfg()); est = Math.max(est, r.e); if (r.e < 0 && k === "ce" && r.txt) motivo = r.txt; } catch (e) { /* sin referencia */ } }
      return h("section", { class: `pg-sis e${est}` },
        h("header", {}, h("h2", {}, nomS(s)),
          h("span", { class: "pg-estado", html: est >= 0 ? `${U.icono(est)}<span>${S.ESTADOS[est].nombre}</span>` : `<span>${U.esc ? U.esc(motivo) : motivo}</span>` })),
        h("div", { class: "pg-valores" }, ...valores.map(([k, t, un, d, v]) => h("div", { class: "pg-valor" }, h("span", { class: "pg-etq" }, t), h("b", { class: "num" }, U.fmt(v, d)), h("span", { class: "pg-un" }, un)))),
        h("footer", { class: "num" }, enLinea ? `En línea · última lectura hace ${U.duracion(edad)}` : `Sin datos desde hace ${U.duracion(edad)}`));
    }));
    $("#pantalla-hora").textContent = new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  }
  // Lecturas propias de la pantalla grande para el sistema que la página no está cargando
  const pulsoPG = { 2: null };
  let pidiendoPG = false, ultimaPeticionPG = 0;
  function sistemasPantalla() {
    const c = cfg();
    return [2].filter((s) => S.demo.activo || String((c.canales[s] && c.canales[s].id) || "").trim() || filasPantalla(s).length);
  }
  function filasPantalla(s) {
    const E = app().estado, a = E.pulso[s] && E.pulso[s].filas, b = pulsoPG[s] && pulsoPG[s].filas;
    if (a && a.length && (!b || !b.length || a[a.length - 1].t >= b[b.length - 1].t)) return a;
    return b || [];
  }
  async function refrescarPantalla() {
    if (pidiendoPG || Date.now() - ultimaPeticionPG < 15000) return;
    pidiendoPG = true; ultimaPeticionPG = Date.now();
    try {
      const E = app().estado;
      for (const s of sistemasPantalla()) {
        if (vistaSistemas(E).includes(s) && E.pulso[s] && E.pulso[s].filas && E.pulso[s].filas.length) continue; // ya lo actualiza la página
        try { pulsoPG[s] = await S.ts.pulso(s); } catch (e) { /* se reintenta en 15 s */ }
      }
    } finally { pidiendoPG = false; pintarPantalla(); }
  }
  let pantallaPusoFS = false; // la pantalla completa la activó "Solo valores" (al salir se quita también)
  function abrirPantalla() {
    const p = $("#pantalla");
    p.hidden = false;
    document.body.classList.add("con-pantalla");
    ultimaPeticionPG = 0;
    pintarPantalla();
    refrescarPantalla();
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      pantallaPusoFS = true;
      document.documentElement.requestFullscreen().catch(() => { pantallaPusoFS = false; });
    }
    $("#pantalla-salir").focus();
    pintarBotonPantalla();
  }
  function cerrarPantalla() {
    const p = $("#pantalla");
    if (p.hidden) return;
    p.hidden = true;
    document.body.classList.remove("con-pantalla");
    if (pantallaPusoFS && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    pantallaPusoFS = false;
    pintarBotonPantalla();
  }
  // El navegador se "come" la primera tecla Esc para salir de pantalla completa y no avisa a la página:
  // por eso, al salir de pantalla completa con la vista abierta, se cierra también la vista (un solo Esc).
  function alCambiarPantallaCompleta() {
    if (!document.fullscreenElement && !$("#pantalla").hidden) { pantallaPusoFS = false; cerrarPantalla(); }
    pintarBotonPantalla();
  }
  setInterval(() => { if (!$("#pantalla").hidden) { pintarPantalla(); refrescarPantalla(); } }, 1000);

  // Pantalla completa de TODA la página (como F11). El botón vuelve a salir.
  function alternarPantallaCompleta() {
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
    const r = document.documentElement;
    (r.requestFullscreen ? r.requestFullscreen() : Promise.reject()).catch(() => {});
  }
  function pintarBotonPantalla() {
    const b = $("#btn-pantalla"), dentro = !!document.fullscreenElement && $("#pantalla").hidden;
    if (!b) return;
    const t = dentro ? "Salir de pantalla completa" : "Pantalla completa";
    b.title = t; b.setAttribute("aria-label", t); b.setAttribute("aria-pressed", String(dentro));
  }

  /* ======================= 7. Ayuda y acerca de ======================= */
  // Historial de versiones (agregue una línea por cada cambio importante)
  X.CAMBIOS = [
    ["2.6.0", "dic 2026", "Actualizaciones instantáneas dentro de la app Android (OTA sin instalador ni Play Protect); aviso de privacidad, términos de uso y licencias (Instituto Tecnológico de Villahermosa); proxy seguro de ThingSpeak sin claves en el frontend; mejoras de accesibilidad WCAG AA y diálogos adaptados a la barra de estado del celular."],
    ["2.5.0", "dic 2026", "IA de la Laguna de las Ilusiones: responde con una base de conocimiento investigada (artículos científicos, tesis, dictamen técnico, programa de manejo y noticias, con fuentes) y con las lecturas del nodo: actuales, del periodo en pantalla y resumen diario de 60 días."],
    ["2.4.1", "dic 2026", "Mejoras para el celular: aviso claro cuando el celular no tiene internet (sin confundirlo con el nodo desconectado) y actualización sola al volver; deslizar hacia abajo para actualizar; botón Atrás de Android que cierra ventanas y menús; Excel y PDF se guardan o se comparten desde la app; tema automático; menos consumo de datos; Ajustes simplificados e historial más compacto."],
    ["2.4.0", "dic 2026", "Vista para celular, app Android con notificaciones de alertas (al instante con la app abierta; cada 15 min con la app cerrada) y aviso de actualización, enlaces de descarga, asistente para conectar el nodo a internet (hotspot SDRT-Internet o código QR de la etiqueta) y configuración de Telegram y limpieza desde la página del nodo."],
    ["2.3.0", "dic 2026", "Control de calidad: detección de lecturas anómalas (valores imposibles y picos aislados por filtro de Hampel), excluidas de estadísticas e informe y registradas en Alertas. Nodo: aviso por Telegram de posible falla de sensor, resumen semanal cada lunes, recordatorio de recalibración y limpieza de electrodos, y comandos /limpio y /resumen. Comparación de periodos: mes anterior, mismo mes del año pasado y secas contra lluvias. Informe PDF: resumen por semana, comparación por temporada, control de calidad por parámetro y mantenimiento y cambios en los sensores (limpiezas y calibraciones que el nodo anota en ThingSpeak)."],
    ["2.2.1", "dic 2026", "Vista “Solo valores”: muestra siempre los dos sistemas (aunque la página esté en uno solo), nuevo acomodo de los valores en cuadros y se cierra con una sola tecla Esc."],
    ["2.2.0", "dic 2026", "Herramientas de laboratorio: calculadora química general (masa molar, preparación de soluciones, conversión de concentraciones, diluciones, balanceo y estequiometría, pH y amortiguadores, gases ideales, titulación, Beer-Lambert, unidades y conductividad), comparación estadística de dos periodos (Welch con corrección por autocorrelación y Mann-Whitney) con interpretación química, e historial de calibraciones y verificaciones con patrón (deriva y aviso de recalibración); pantalla completa de toda la página; corregida la vista “Solo valores”."],
    ["2.1.0", "dic 2026", "Avisos al celular por Telegram, calibración desde la página, actualización del programa del nodo por USB, lecturas guardadas sin internet, notas de campo, valores de referencia (NOM/FAO), resumen diario, aviso de tendencia, notificaciones, pantalla grande, ayuda y modo app."],
    ["2.0.3", "dic 2026", "Redes WiFi guardadas (hasta 6) con conexión automática; registro de autoría en cada lectura de ThingSpeak; actualización en vivo cada pocos segundos; botón de modo claro/oscuro."],
    ["2.0.2", "dic 2026", "Configuración del internet del nodo desde Ajustes por cable USB; actualización del nodo por WiFi (OTA)."],
    ["2.0.1", "dic 2026", "Informe técnico en PDF con estructura de informe de laboratorio (portada, índice, 10 secciones y anexos)."],
    ["2.0.0", "2026", "Versión original: monitoreo en vivo e histórico, alertas y exportación a CSV y Excel."],
  ];
  function pintarAcerca() {
    const cont = $("#ayuda-acerca");
    if (!cont) return;
    const A = U.autoria();
    const L = S.LEGAL || {};
    cont.replaceChildren(
      h("p", {}, h("b", {}, `${S.TITULO}`), ` · versión ${S.VERSION}`),
      h("p", {}, `${A.proyecto} (${A.anio}).`),
      h("p", {}, h("b", {}, "Institución responsable: "), L.responsable || "Instituto Tecnológico de Villahermosa", "."),
      h("p", {}, h("b", {}, "Desarrollado por:")),
      h("ul", { class: "creditos-lista acerca-autores" }, ...[...A.autores, ...(S.COLABORADORES || [])].map((nom) => h("li", {}, nom))),
      h("p", { class: "nota" }, L.deslindeTecnico || "Uso académico e informativo; no sustituye dictámenes oficiales."),
      h("p", {},
        h("a", { href: "privacidad.html" }, "Aviso de privacidad"), " · ",
        h("a", { href: "terminos.html" }, "Términos de uso"), " · ",
        h("span", {}, "Licencia MIT")),
      h("h3", {}, "Historial de versiones"),
      h("table", { class: "tabla" }, h("thead", {}, h("tr", {}, h("th", {}, "Versión"), h("th", {}, "Fecha"), h("th", {}, "Cambios"))),
        h("tbody", {}, ...X.CAMBIOS.map(([v, f, t]) => h("tr", {}, h("td", { class: "num" }, v), h("td", {}, f), h("td", {}, t))))));
  }
  function abrirAyuda(pest = "guia") {
    pintarAcerca();
    mostrarPestAyuda(pest);
    $("#dlg-ayuda").showModal();
  }
  function mostrarPestAyuda(p) {
    document.querySelectorAll("[data-ayuda-pest]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.ayudaPest === p)));
    document.querySelectorAll("[data-ayuda-panel]").forEach((d) => { d.hidden = d.dataset.ayudaPanel !== p; });
  }

  /* ======================= 8. App instalable (PWA) ======================= */
  let promptInstalar = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); promptInstalar = e; ["#btn-instalar", "#btn-instalar-pie"].forEach((q) => { const b = $(q); if (b) b.hidden = false; }); });
  window.addEventListener("appinstalled", () => { promptInstalar = null; ["#btn-instalar", "#btn-instalar-pie"].forEach((q) => { const b = $(q); if (b) b.hidden = true; }); });
  // Enlaces de instalación del pie: dentro de la app Android o PWA ya instalada no se muestran.
  (function enlacesApp() {
    const caja = $("#pie-app");
    if (!caja) return;
    const nativa = !!(window.Capacitor && (window.Capacitor.isNativePlatform ? window.Capacitor.isNativePlatform() : window.Capacitor.platform !== "web"));
    const instalada = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
    if (nativa) { caja.hidden = true; return; }
    if (instalada) { const b = $("#btn-instalar-pie"); if (b) b.hidden = true; }
  })();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    if (NATIVA) {
      // En la app Android los archivos ya son locales (APK u OTA); un Service Worker viejo congela actualizaciones.
      window.addEventListener("load", () => {
        navigator.serviceWorker.getRegistrations()
          .then((regs) => Promise.all(regs.map((r) => r.unregister())))
          .catch(() => {});
        if ("caches" in window) {
          caches.keys()
            .then((ks) => Promise.all(ks.filter((k) => k.startsWith("sdrt-")).map((k) => caches.delete(k))))
            .catch(() => {});
        }
      });
    } else {
      window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
    }
  }

  /* ======================= 9. Novedades y aviso de actualización ======================= */
  // Lo que se muestra una sola vez al abrir una versión nueva (a quien ya usaba la página o la app).
  X.NOVEDADES = {
    "2.5.0": [
      ["Pregúntele a la IA de la laguna", "Botón \"Preguntar\": responde sobre la calidad del agua, la fauna, los eventos y los estudios publicados de la Laguna de las Ilusiones, citando sus fuentes."],
      ["Compara con sus sensores", "La IA lee las mediciones del nodo (ahora, del periodo en pantalla y de los últimos 60 días) y las compara con lo que dicen los estudios."],
    ],
    "2.4.1": [
      ["Sin internet, sin confusiones", "Si su celular se queda sin internet, la app lo dice claramente, muestra los últimos datos y se actualiza sola al volver la conexión."],
      ["Deslice hacia abajo para actualizar", "Como en otras apps: jale la pantalla hacia abajo desde arriba."],
      ["Botón Atrás", "Cierra la ventana o el menú abierto en lugar de salirse de la app."],
      ["Guardar y compartir reportes", "El Excel y el PDF se pueden guardar en el celular o mandar por WhatsApp, correo o Drive."],
      ["Menos datos y batería", "La app consulta menos seguido en el celular y nada cuando está en segundo plano."],
      ["Ajustes más simples", "Tema claro u oscuro automático; lo técnico quedó en Opciones avanzadas."],
    ],
    "2.4.0": [
      ["Hecha para el celular", "Botones y datos acomodados para pantalla chica y ventanas con la X arriba."],
      ["Notificaciones en la app", "Le avisa cuando un sistema pasa a Alerta o Crítico, vuelve a Normal o se desconecta. Con la app cerrada se revisa cada 15 minutos."],
      ["Conectar el nodo a internet", "Asistente paso a paso: basta un hotspot llamado SDRT-Internet o escanear el código QR de la etiqueta del nodo."],
      ["Avisos por Telegram", "Ahora también se configuran desde el celular, en la página del nodo. Están en Herramientas."],
      ["Aviso de actualizaciones", "Cuando salga una versión nueva de la app, aquí mismo aparecerá un aviso para descargarla."],
    ],
  };
  const CLAVE_VISTA = "sdrt2_version_vista";
  // Se revisa al cargar este archivo, antes de que el resto de la página guarde sus ajustes:
  // si no había nada guardado, es la primera vez que se abre y no hay "novedades" que contar.
  const VISTA_ANTES = U.leer(CLAVE_VISTA, null);
  let USO_PREVIO = VISTA_ANTES !== null;
  try { if (!USO_PREVIO) for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("sdrt2_") && k !== CLAVE_VISTA && k !== "sdrt2_demo" && k !== "sdrt2_demo_aviso_oculto") { USO_PREVIO = true; break; } } } catch (e) { /* nada */ }
  function mostrarNovedades() {
    const vista = VISTA_ANTES;
    U.guardar(CLAVE_VISTA, S.VERSION);
    if (vista === S.VERSION) return;
    const usoPrevio = USO_PREVIO;
    const lista = X.NOVEDADES[S.VERSION];
    const d = $("#dlg-novedades");
    if (!usoPrevio || !lista || !d) return;
    $("#nov-version").textContent = S.VERSION;
    $("#nov-lista").replaceChildren(...lista.map(([t, x]) => h("li", {}, h("b", {}, t), h("span", {}, x))));
    setTimeout(() => { if (!document.querySelector("dialog[open]")) d.showModal(); }, 1200);
  }

  // Solo en la app Android: ¿ya hay una versión nueva publicada?
  // Prioriza actualización web OTA (www-bundle.zip) en segundos sin instalador ni Play Protect;
  // si el APK instalado es anterior al soporte OTA, usa instalarApk como respaldo una última vez.
  const APK_URL = "https://quevedojf.github.io/sdrt-laguna-app/SDRT-Laguna-Ilusiones.apk";
  const OTA_JSON_URL = "https://quevedojf.github.io/sdrt-laguna-app/ota.json";
  const RELEASE_API = "https://api.github.com/repos/QuevedoJF/sdrt-laguna-app/releases/tags/v2.3.0";
  const CLAVE_POSPUESTO = "sdrt2_actualizacion_pospuesta";
  async function revisarActualizacion() {
    if (!NATIVA) return;
    try {
      const propio = await (await fetch("build.json", { cache: "no-store" })).json();
      if (!propio || !propio.sha) return;

      let sha = null, ota = null;
      try {
        const ro = await fetch(`${OTA_JSON_URL}?t=${Date.now()}`, { cache: "no-store" });
        if (ro.ok) {
          const j = await ro.json();
          if (j && j.sha && j.url) { sha = j.sha; ota = j; }
        }
      } catch (_) { /* fallback a Release API */ }

      if (!sha) {
        const r = await fetch(RELEASE_API, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
        if (!r.ok) return;
        const rel = await r.json();
        const m = /build:\s*([0-9a-f]{7,40})/i.exec(rel.body || "");
        if (m) sha = m[1];
      }

      if (!sha || sha.startsWith(propio.sha.slice(0, 7)) || propio.sha.startsWith(sha.slice(0, 7))) return;
      const pospuesto = U.leer(CLAVE_POSPUESTO, null);
      if (pospuesto && pospuesto.sha === sha && Date.now() - pospuesto.t < 24 * 3600e3) return;
      await mostrarBannerActualizacion(sha, ota);
    } catch (e) { /* sin internet: se revisa la próxima vez */ }
  }
  async function mostrarBannerActualizacion(sha, ota) {
    if ($("#banner-act")) return;
    const cap = window.Capacitor;
    const tieneAct = !!(NATIVA && cap && cap.isPluginAvailable && cap.isPluginAvailable("Actualizador"));
    const Act = tieneAct ? ((cap.Plugins && cap.Plugins.Actualizador) || (cap.registerPlugin && cap.registerPlugin("Actualizador"))) : null;
    let usaOta = false;
    if (Act && ota && typeof Act.soportaOta === "function") {
      try { const r = await Act.soportaOta(); usaOta = !!(r && r.ok); } catch (_) { usaOta = false; }
    }
    const sub = h("span", {}, usaOta
      ? "Toque Actualizar ahora: se actualiza aquí mismo en segundos, sin salir de la app ni abrir instaladores. Sus datos se conservan."
      : Act
        ? "Toque Actualizar ahora: se descarga aquí mismo y se abre el instalador. Sus datos y ajustes se conservan."
        : "Descárguela e instálela encima de esta: sus datos y ajustes se conservan.");
    let accion;
    if (Act) {
      const btn = h("button", { type: "button", class: "btn chico prim" }, "Actualizar ahora");
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Descargando…";
        let oyente = null;
        try {
          if (Act.addListener) {
            oyente = await Act.addListener("progreso", (ev) => {
              if (ev && typeof ev.porcentaje === "number") btn.textContent = `Descargando ${ev.porcentaje}%…`;
            });
          }
          if (usaOta) {
            await Act.aplicarOta({ url: `${ota.url}?v=${encodeURIComponent(ota.sha256 || sha)}`, sha, sha256: ota.sha256 || "" });
            btn.textContent = "Aplicando…";
          } else {
            await Act.instalarApk({ url: `${APK_URL}?v=${encodeURIComponent(sha)}` });
            btn.textContent = "Abriendo instalador…";
            setTimeout(() => { btn.disabled = false; btn.textContent = "Actualizar ahora"; }, 4000);
          }
        } catch (e) {
          sub.textContent = `No se pudo actualizar directo (${(e && e.message) || "error de red"}). Puede descargarla manualmente.`;
          btn.replaceWith(h("a", { class: "btn chico prim", href: APK_URL, download: "SDRT-Laguna-Ilusiones.apk", target: "_blank", rel: "noopener" }, "Descargar"));
        } finally {
          if (oyente && oyente.remove) oyente.remove();
        }
      });
      accion = btn;
    } else {
      accion = h("a", { class: "btn chico prim", href: APK_URL, download: "SDRT-Laguna-Ilusiones.apk", target: "_blank", rel: "noopener" }, "Descargar");
    }
    const ban = h("div", { class: "banner-act", id: "banner-act", role: "status" },
      h("div", { class: "banner-act-txt" }, h("b", {}, "Hay una versión nueva de la app"), sub),
      h("div", { class: "banner-act-btns" },
        accion,
        h("button", { type: "button", class: "btn chico", onclick: () => { U.guardar(CLAVE_POSPUESTO, { sha, t: Date.now() }); ban.remove(); } }, "Después")));
    const main = $("#principal");
    if (main) main.prepend(ban);
  }
  X.revisarActualizacion = revisarActualizacion;
  function iniciarVersiones() {
    mostrarNovedades();
    revisarActualizacion();
    setInterval(revisarActualizacion, 6 * 3600e3);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarVersiones); else iniciarVersiones();

  /* ======================= Enlace con la página ======================= */
  X.alPintar = (E) => {
    if (!U.firma || U.firma() !== 0x3d6f24d5) return;
    pintarPanelNotas(E);
    pintarDiario(E);
    pintarPantalla();
    if (S.mapa && S.mapa.alPintar) S.mapa.alPintar(E);
  };

  function iniciar() {
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
    on("#btn-nota", "click", abrirNotas);
    on("#nota-agregar", "click", agregarNota);
    on("#nota-exportar", "click", exportarNotas);
    on("#nota-importar", "change", (e) => { if (e.target.files[0]) importarNotas(e.target.files[0]); e.target.value = ""; });
    on("#btn-pantalla", "click", alternarPantallaCompleta);
    on("#btn-proyector", "click", abrirPantalla);
    document.addEventListener("fullscreenchange", alCambiarPantallaCompleta);
    on("#pantalla-salir", "click", cerrarPantalla);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarPantalla(); });
    on("#btn-ayuda", "click", () => abrirAyuda("guia"));
    document.querySelectorAll("[data-ayuda-pest]").forEach((b) => b.addEventListener("click", () => mostrarPestAyuda(b.dataset.ayudaPest)));
    const instalar = async () => {
      if (promptInstalar) {
        promptInstalar.prompt();
        const r = await promptInstalar.userChoice;
        promptInstalar = null;
        if (r && r.outcome === "accepted") ["#btn-instalar", "#btn-instalar-pie"].forEach((q) => { const b = $(q); if (b) b.hidden = true; });
        return;
      }
      const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const msg = esIOS
        ? "Para instalar en iPhone/iPad: toca el botón Compartir (cuadro con flecha) → «Agregar a pantalla de inicio»."
        : "Para instalar esta app aquí: abre el menú del navegador (⋮) y elige «Instalar aplicación» o «Agregar a pantalla principal».";
      window.alert(msg);
    };
    on("#btn-instalar", "click", instalar);
    on("#btn-instalar-pie", "click", instalar);
    // Ajustes
    if (NATIVA) { const t = $("#cfg-notif-txt"); if (t) t.textContent = "Avisarme en este celular cuando un sistema pase a Alerta o Crítico, vuelva a Normal o se desconecte (con la app cerrada se revisa cada 15 min; para avisos al instante use Telegram)"; }
    // Avisos por Telegram (los manda el nodo; se configuran conectándolo por USB)
    on("#tg-ir-usb", "click", () => {
      const d = $("#dlg-telegram"); if (d && d.open) d.close();
      const b = $("#btn-config"); if (b) b.click();
      setTimeout(() => { const f = $(".usb-nodo"); if (f) f.scrollIntoView({ behavior: "smooth", block: "start" }); }, 250);
    });
    const esMovil = !!window.SDRT_MOVIL || NATIVA;
    const usb = !esMovil && ("serial" in navigator);
    const tgUsb = $("#tg-usb-ok"), tgSinUsb = $("#tg-usb-no");
    if (tgUsb && tgSinUsb) { tgUsb.hidden = !usb; tgSinUsb.hidden = usb; }
    const usbCel = $("#usb-cel"); if (usbCel) usbCel.hidden = usb;
    // Sin USB (celular, tableta, app o navegador sin Web Serial): solo queda la explicación por WiFi
    const usbF = $("fieldset.usb-nodo");
    if (usbF && !usb) { usbF.classList.add("sin-usb"); const lg = usbF.querySelector("legend"); if (lg) lg.textContent = "Configurar el nodo (WiFi, Telegram y limpieza)"; }
    const notif = $("#cfg-notif");
    if (notif) {
      notif.checked = X.notificarActivo();
      notif.addEventListener("change", async () => { alerta(""); const ok = await activarNotificaciones(notif.checked); if (!ok) notif.checked = false; });
    }
    const refs = $("#cfg-refs");
    if (refs) {
      refs.checked = X.refsActivas();
      refs.addEventListener("change", () => { U.guardar("sdrt2_refs", refs.checked); if (app() && app().repintar) { app().estado.claveGraf = ""; app().repintar(); } });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})(window.SDRT);
