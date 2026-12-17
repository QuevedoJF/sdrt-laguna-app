/* =========================================================================
   SDRT · Aplicación v5: vista unificada, limpia y automática para ESP32
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h, $ = U.$, $$ = U.$$;

  /* ---------------- Estado ---------------- */
  const E = {
    vista: "2",
    rango: U.leer("sdrt2_rango", { k: "5h" }),
    resolucion: U.leer("sdrt2_resolucion", "auto"),
    ocultas: new Set(U.leer("sdrt2_ocultas_v6", [])),
    pestDatos: U.leer("sdrt2_pest_datos", "est"),
    tipoAlerta: U.leer("sdrt2_tipo_alerta", "todos"),
    enVivo: true,
    modo: "crudo",
    r: null,
    datos: { 2: null },
    analisis: { 2: null },
    errores: { 2: null },
    pulso: { 2: null },
    meta: { 2: {} },
    cargando: false,
    ctrl: null,
    ultimaCarga: 0,
    claveGraf: "",
  };
  if (E.rango.k === "pers" && !(E.rango.inicio < E.rango.fin)) E.rango = { k: "5h" };
  S.demo.activo = U.leer("sdrt2_demo", false);

  const sistemasVista = () => [2];
  // Tarjetas principales: 3 sensores de calidad del agua + batería del pack 2x18650.
  const VARS_KPI = ["ce", "ph", "turb", "bat"];
  const cfg = () => S.config();
  const hayLecturas = () => sistemasVista().some((s) => E.analisis[s] && E.analisis[s].F.length > 0);

  /* ---------------- Avisos y toast ---------------- */
  let toastT;
  function toast(msg, ms = 3200) {
    const t = $("#toast");
    t.textContent = msg; t.classList.add("visible");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("visible"), ms);
  }
  function aviso(tipo, titulo, texto, acciones = []) {
    const e = tipo === "err" ? 2 : tipo === "adv" || tipo === "demo" ? 1 : -1;
    return h("div", { class: "aviso " + tipo, role: tipo === "err" ? "alert" : null },
      h("span", { html: U.icono(e) }),
      h("div", {}, h("b", {}, titulo), texto ? h("span", {}, texto) : null,
        acciones.length ? h("div", { class: "acciones" }, ...acciones) : null));
  }
  function pintarAvisos() {
    const cont = $("#avisos");
    const lista = [];
    // El aviso de ejemplo se puede cerrar con la X; el encabezado del nodo sigue diciendo "ejemplo".
    if (S.demo.activo && !U.leer("sdrt2_demo_aviso_oculto", false)) {
      lista.push(aviso("demo", "Mostrando datos de ejemplo simulados.",
        " No son mediciones reales del ESP32.",
        [h("button", { class: "btn chico", onclick: () => cambiarDemo(false) }, "Volver a canales reales"),
          h("button", { class: "btn-ico", type: "button", title: "Cerrar aviso", "aria-label": "Cerrar aviso", html: U.ic("cerrar"),
            onclick: () => { U.guardar("sdrt2_demo_aviso_oculto", true); pintarAvisos(); } })]));
    }
    if (S.sinGraficas) lista.push(aviso("err", "No se pudo cargar la librería de gráficas.", " Revise la carpeta vendor/ o su conexión."));
    // Sin internet en este equipo: un solo aviso claro (no un error por sistema)
    const sinRed = !navigator.onLine;
    if (sinRed) {
      const ult = E.ultimaCarga ? ` Se muestran los últimos datos que se descargaron (${U.hora(E.ultimaCarga)}).` : "";
      lista.push(aviso("adv", "Este equipo no tiene internet.", `${ult} Todo se actualiza solo cuando vuelva la conexión.`));
    }
    for (const s of sistemasVista()) {
      const err = sinRed ? null : E.errores[s];
      if (err) {
        lista.push(aviso("err", `Sistema ${s}: ${err.message}`,
          err.tipo === "red" ? " Se reintentará automáticamente." : "",
          [h("button", { class: "btn chico", onclick: () => cargar() }, "Reintentar"),
            err.tipo === "clave" || err.tipo === "canal" ? h("button", { class: "btn chico", onclick: abrirConfig }, "Revisar canales") : null].filter(Boolean)));
      }
      const d = E.datos[s];
      if (d && d.fallidos) lista.push(aviso("adv", `Sistema ${s}: faltan ${d.fallidos} de ${d.total} días del rango.`, " ThingSpeak no respondió para algunos bloques.", [h("button", { class: "btn chico", onclick: () => cargar() }, "Reintentar")]));
    }
    if (S.extras && E.r) lista.push(...S.extras.avisos(E, aviso));
    cont.replaceChildren(...lista);
  }

  /* ---------------- Ayuda: botón ⓘ con explicación en lenguaje sencillo ---------------- */
  // Cada entrada: t = título, p = qué es / para qué sirve, l = lista [término, explicación].
  const AYUDA = {
    periodo: () => ({ t: "Periodo: cuánto tiempo ver",
      p: "Define qué tanto tiempo hacia atrás se muestra. Todas las tarjetas, gráficas, alertas y tablas usan este mismo periodo.",
      l: [["Minutos / Horas", "Lo más reciente (ej. «5 h» = las últimas 5 horas hasta ahora). Ideal para vigilar en vivo."],
        ["Hoy / Ayer", "El día completo, desde las 00:00."],
        ["Semanas / Meses / Año", "Para ver tendencias largas o preparar un reporte."],
        ["Fechas exactas", "Elija un inicio y un fin, por ejemplo el día de una prueba de campo."]] }),
    resolucion: () => ({ t: "Resolución: qué tan detallado",
      p: "Indica cuántos puntos se dibujan. Más detalle muestra cada cambio pequeño; menos detalle hace más clara una tendencia larga y carga más rápido.",
      l: [["Auto", "Recomendado. Elige la mejor opción según el periodo."],
        ["20 s", `Cada envío del ESP32, sin promediar. Disponible hasta ${S.LIMITE_CRUDO_DIAS} días.`],
        ["10 min", "Promedio de cada 10 minutos. Bueno para semanas."],
        ["1 h", "Promedio de cada hora. Bueno para meses o un año."]] }),
    exportar: () => ({ t: "Exportar datos",
      p: "Descarga la información del periodo y la vista actuales para guardarla o entregarla.",
      l: [["Excel", "Hojas con resumen, todas las lecturas y las alertas. Para analizar o graficar por su cuenta."],
        ["PDF", "Reporte listo para imprimir: estadísticas, gráficas, alertas y sus observaciones."],
        ["CSV", "Solo la tabla de lecturas en texto simple; lo abre cualquier programa."]] }),
    nodo: (c) => ({ t: "Estado del nodo",
      p: "Dice si el equipo en la laguna (ESP32) está enviando datos y qué tan bien llegan. No mide el agua: mide la comunicación.",
      l: [["En línea", `Llegó un envío en los últimos ${c.enLineaS} s. «Interrupción» = dejó de enviar.`],
        ["Nodo", "Estado general que calcula el propio ESP32 con sus sensores (Normal, Alerta o Crítico)."],
        ["Último envío / Hace", "Hora del último dato recibido y cuánto tiempo ha pasado."],
        ["WiFi", `Fuerza de la señal en dBm: más cerca de 0 es mejor. Por debajo de ${c.rssiDebil} dBm es débil.`],
        ["Cobertura", `Porcentaje de envíos que llegaron de los esperados (uno cada ${c.intervaloS} s). 100 % = no se perdió nada.`],
        ["Huecos", "Tramos en que no llegó ningún dato (corte de luz, WiFi caído…)."],
        ["Reinicios", "Veces que el ESP32 se reinició en el periodo."],
        ["Seq", "Contador de envíos del ESP32. Si salta números, se perdieron envíos."]] }),
    ce: (c) => ({ t: "Conductividad eléctrica (CE)",
      p: "Mide cuántas sales y minerales disueltos tiene el agua, en µS/cm. Un cambio brusco puede indicar una descarga o contaminación.",
      l: [["Referencia", `Valor «normal» de la laguna: la mediana de las primeras lecturas (respaldo ${c.ce.refFija} µS/cm). Es la marca negra de la barra.`],
        ["Colores", `Verde = cerca de la referencia. Amarillo = se aleja más de ±${c.ce.amarillo} %. Rojo = más de ±${c.ce.rojo} %.`],
        ["CE a 25 °C", "La misma medición corregida por temperatura, para comparar días fríos y cálidos."],
        ["Voltaje del sensor", "Dato técnico: si pasa de 1.45 V el sensor está fuera de su rango calibrado."]] }),
    ph: (c) => ({ t: "pH",
      p: "Qué tan ácida o alcalina está el agua, de 0 a 14. 7 es neutro; menos es ácido y más es alcalino.",
      l: [["Normal", `Entre ${c.ph.verdeMin} y ${c.ph.verdeMax}: adecuado para la vida acuática.`],
        ["Alerta", `Entre ${c.ph.amarilloMin}–${c.ph.verdeMin} o ${c.ph.verdeMax}–${c.ph.amarilloMax}.`],
        ["Crítico", `Menor a ${c.ph.amarilloMin} o mayor a ${c.ph.amarilloMax}.`]] }),
    bat: (c) => ({ t: "Batería (2×18650)",
      p: "Carga restante del paquete de 2 baterías 18650 en serie (6.0 V descargadas a 8.4 V cargadas), medida en GPIO 35 mediante divisor 20 kΩ / 10 kΩ.",
      l: [["Normal", `Mayor a ${(c.bat && c.bat.amarillo) || 20} % (> 7.1 V).`],
        ["Alerta", `Entre ${(c.bat && c.bat.rojo) || 10} % y ${(c.bat && c.bat.amarillo) || 20} % (conviene recargar pronto).`],
        ["Crítico", `Menor o igual a ${(c.bat && c.bat.rojo) || 10} % (< 6.8 V): recargar para proteger las celdas 18650.`]] }),
    turb: (c) => ({ t: "Turbidez",
      p: "Qué tan turbia o transparente está el agua, expresada en NTU (sensor TS-300B, rango 0–1000 NTU). Menos NTU = agua más clara.",
      l: [["Normal", `Menor a ${c.turb.amarillo} NTU.`],
        ["Alerta", `Entre ${c.turb.amarillo} y ${c.turb.rojo} NTU.`],
        ["Crítico", `Igual o mayor a ${c.turb.rojo} NTU.`]] }),
    alertas: () => ({ t: "Alertas",
      p: "Lista de lo que pasó en el periodo, de lo más reciente a lo más antiguo.",
      l: [["Cambios de estado", "Cuando una medición pasa de verde a amarillo o rojo, o regresa a la normalidad."],
        ["Cortes", "Tramos sin datos del ESP32."],
        ["WiFi", "Señal débil o recuperada."],
        ["Reinicios", "Cuando el ESP32 se reinició."],
        ["Sin revisar / número rojo", "Las alertas sin revisar tienen fondo resaltado y título en negrita; las revisadas se ven en gris. El número rojo dice cuántas faltan. «Marcar revisadas» las da por vistas."]] }),
    graficas: () => ({ t: "Cómo leer las gráficas",
      p: "Cada gráfica muestra cómo cambió una medición durante el periodo elegido.",
      l: [["Botones de arriba", "Muestran u ocultan cada medición (CE, pH, Nivel…)."],
        ["Franja verde", "Rango normal de esa medición. Si la línea sale de la franja, hay alerta."],
        ["Líneas punteadas", "Límites de alerta; la línea continua es la referencia."],
        ["Punto al final", "El valor más reciente (también se muestra arriba a la derecha)."],
        ["Zonas grises", "Tramos sin datos (cortes)."],
        ["Franja inferior", "Color del estado del nodo en cada momento."],
        ["Acercar", window.SDRT_MOVIL ? "Pellizque con dos dedos para acercar o alejar y arrastre para moverse. «Restablecer zoom» regresa a la vista completa." : "Ctrl + rueda del ratón para acercar o alejar. «Restablecer zoom» regresa a la vista completa."]] }),
    datos: () => ({ t: "Datos del periodo",
      p: "Los números detrás de las gráficas.",
      l: [["Estadísticas", "Resumen de cada medición: mínimo, máximo, promedio y mediana (valor de en medio)."],
        ["DE", "Desviación estándar: qué tanto varió. Un número bajo = medición estable."],
        ["N", "Cuántas lecturas se usaron."],
        ["Barra de colores", "Porcentaje del tiempo que el nodo estuvo Normal, en Alerta o Crítico."],
        ["Historial", "Tabla con cada lectura recibida; se puede filtrar y ordenar."]] }),
  };
  const NOTA_COMP = ["Nodo activo", "Mediciones del Sistema Multisensor."];

  function ayudaBtn(clave, etiqueta) {
    return h("button", { type: "button", class: "ayuda-btn", "data-ayuda": clave, "aria-label": `¿Qué es ${etiqueta}?`, title: "¿Qué es esto?", "aria-expanded": "false", html: U.ic("info") });
  }
  let ayudaAbierta = null;
  function cerrarAyuda() {
    const b = $("#ayuda");
    if (b) b.classList.add("oculto");
    if (ayudaAbierta) ayudaAbierta.setAttribute("aria-expanded", "false");
    ayudaAbierta = null;
  }
  function abrirAyuda(btn) {
    // Las tarjetas se repintan en cada actualización: un botón nuevo con la misma clave cuenta como el mismo.
    const mismo = ayudaAbierta && (ayudaAbierta === btn || (!ayudaAbierta.isConnected && ayudaAbierta.dataset.ayuda === btn.dataset.ayuda));
    if (mismo) { cerrarAyuda(); return; }
    cerrarAyuda();
    const def = AYUDA[btn.dataset.ayuda];
    if (!def) return;
    const d = def(cfg());
    const l = d.l.slice();
    if (E.vista === "comp" && btn.closest(".tarjeta.kpi")) l.push(NOTA_COMP);
    const b = $("#ayuda");
    b.replaceChildren(
      h("div", { class: "ayuda-cab" },
        h("span", { class: "ayuda-ico", html: U.ic("info") }),
        h("h3", { id: "ayuda-t" }, d.t),
        h("button", { type: "button", class: "btn-ico", "aria-label": "Cerrar explicación", html: U.ic("cerrar"), onclick: cerrarAyuda })),
      h("p", { class: "ayuda-p" }, d.p),
      l.length ? h("dl", { class: "ayuda-l" }, ...l.flatMap(([a, z]) => [h("dt", {}, a), h("dd", {}, z)])) : null);
    b.classList.remove("oculto");
    btn.setAttribute("aria-expanded", "true");
    ayudaAbierta = btn;
    // Posición: debajo del botón, sin salirse de la pantalla (en celular se usa hoja inferior por CSS).
    if (window.matchMedia("(max-width: 640px)").matches) { b.style.left = b.style.top = ""; return; }
    // Se abre a la DERECHA del botón (o del menú que lo contiene); si no cabe, a la izquierda; si tampoco, debajo.
    const r = btn.getBoundingClientRect(), w = b.offsetWidth, hb = b.offsetHeight;
    const panel = btn.closest(".pop-panel");
    const ancla = panel ? panel.getBoundingClientRect() : r;
    let x, y = Math.min(Math.max(12, r.top - 14), innerHeight - hb - 12);
    if (ancla.right + 10 + w <= innerWidth - 12) x = ancla.right + 10;
    else if (ancla.left - 10 - w >= 12) x = ancla.left - 10 - w;
    else {
      x = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), innerWidth - w - 12);
      y = r.bottom + 8;
      if (y + hb > innerHeight - 12 && r.top - hb - 8 > 12) y = r.top - hb - 8;
    }
    b.classList.toggle("a-izq", x < r.left);
    b.style.left = `${x + scrollX}px`; b.style.top = `${y + scrollY}px`;
  }

  /* ---------------- Periodo y popovers ---------------- */
  const RES_CORTA = { auto: "Auto", crudo: "20 s", p10: "10 min", p60: "1 h" };
  const ETIQ_RANGO_CORTO = {};
  for (const g of S.RANGOS) for (const [k, t] of g.items) ETIQ_RANGO_CORTO[k] = t;

  function cerrarPopovers(excepto = null, devolverFoco = false) {
    if (ayudaAbierta && ayudaAbierta.closest(".pop-panel")) cerrarAyuda();
    let disparador = null;
    for (const [panelId, btnId] of [["#pop-rangos", "#btn-rango"], ["#menu-exportar-lista", "#btn-exportar"], ["#menu-herr", "#btn-herr"]]) {
      if (panelId === excepto) continue;
      const p = $(panelId), b = $(btnId);
      const estabaAbierto = p && !p.classList.contains("oculto");
      if (p) p.classList.add("oculto");
      if (b) b.setAttribute("aria-expanded", "false");
      if (estabaAbierto && devolverFoco && b) disparador = b;
    }
    if (disparador) disparador.focus();
  }
  function alternarPopover(panelId, btnId) {
    const p = $(panelId), b = $(btnId);
    if (!p || !b) return;
    const abrir = p.classList.contains("oculto");
    cerrarPopovers(abrir ? panelId : null);
    p.classList.toggle("oculto", !abrir);
    b.setAttribute("aria-expanded", String(abrir));
  }

  const RES_DESC = { auto: "recomendado", crudo: "cada envío", p10: "promedio", p60: "promedio" };
  function construirRangos() {
    const listaR = $("#pop-rangos-lista");
    if (listaR) {
      listaR.replaceChildren(...S.RANGOS.map((g) => h("div", { class: "pop-grupo" },
        h("span", { class: "pop-grupo-t" }, g.grupo),
        h("div", { class: "pop-grupo-opc" }, ...g.items.map(([k, t]) =>
          h("button", { type: "button", class: "pop-chip", "data-rango-pop": k, "aria-pressed": "false", onclick: () => { cerrarPopovers(); elegirRango({ k }); } }, t))))));
    }
    const listaRes = $("#pop-res-lista");
    if (listaRes) {
      listaRes.replaceChildren(...Object.entries(S.RESOLUCIONES).map(([k, t]) =>
        h("button", { type: "button", class: "pop-res-op", "data-res": k, title: t, "aria-pressed": String(k === E.resolucion), onclick: () => {
          E.resolucion = k; U.guardar("sdrt2_resolucion", k);
          marcarResolucion(); cerrarPopovers(); cargar();
        } }, h("b", {}, RES_CORTA[k] || t), h("small", {}, RES_DESC[k] || ""))));
    }
    marcarResolucion();
  }
  function marcarResolucion() {
    $$("[data-res]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.res === E.resolucion)));
    notaResolucion();
  }
  function notaResolucion() {
    const n = $("#pop-res-nota");
    if (!n) return;
    const modo = E.r ? E.modo : null;
    const txt = { crudo: "cada envío del ESP32 (20 s)", p10: "promedios de 10 minutos", p60: "promedios de 1 hora" }[modo];
    n.textContent = txt ? `Ahora se muestran ${txt}.` : "";
  }
  function marcarRango() {
    const k = E.rango.k;
    $$("[data-rango-pop]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.rangoPop === k)));
    const txt = $("#txt-rango");
    if (txt) txt.textContent = k === "pers" ? "Fechas" : (ETIQ_RANGO_CORTO[k] || "5 h");
  }
  function elegirRango(r) {
    E.rango = r; U.guardar("sdrt2_rango", r);
    S.graficas.destruirTodas(); E.claveGraf = "";
    marcarRango(); cargar();
  }
  function describirRango() {
    const r = E.r;
    const modo = { crudo: "cada envío (20 s)", p10: "promedios de 10 min", p60: "promedios de 1 h" }[E.modo];
    const el = $("#rango-desc");
    if (el) el.innerHTML = `<b>${U.esc(r.etiqueta)}</b> · ${U.esc(U.fechaHora(r.inicio))} → ${r.vivo ? "ahora" : U.esc(U.fechaHora(r.fin))} · ${U.duracion(r.fin - r.inicio)} · ${modo}`;
  }

  /* ---------------- Carga de datos ---------------- */
  function progreso(hecho, total) {
    const p = $("#progreso");
    if (!p) return;
    if (total <= 1 || hecho >= total) { p.classList.add("oculto"); return; }
    p.classList.remove("oculto");
    p.setAttribute("aria-valuenow", String(Math.round((100 * hecho) / total)));
    p.firstElementChild.style.width = `${(100 * hecho) / total}%`;
  }

  async function cargar({ silencioso = false } = {}) {
    if (E.ctrl) E.ctrl.abort();
    const ctrl = (E.ctrl = new AbortController());
    E.r = S.calcularRango(E.rango);
    E.modo = S.resolverModo(E.resolucion, E.r.inicio, E.r.fin);
    describirRango();
    notaResolucion();
    const sistemas = sistemasVista();
    E.cargando = true;
    if (!silencioso) pintarCargando();
    const avance = {};
    // Hidratación instantánea desde IndexedDB si es la primera carga (Stale-While-Revalidate)
    if (!silencioso && S.ts.leerInstantanea && !E.datos[2]) {
      const snaps = await Promise.all(sistemas.map((s) => S.ts.leerInstantanea(s).catch(() => null)));
      let hidrato = false;
      sistemas.forEach((s, i) => {
        const sn = snaps[i];
        if (sn && sn.pulso && !E.pulso[s]) {
          E.pulso[s] = { ...sn.pulso, error: null, cuando: sn.pulso.guardado || Date.now() };
          if (sn.pulso.canal) E.meta[s] = { creado: sn.pulso.canal.creado, nombre: sn.pulso.canal.nombre };
          hidrato = true;
        }
        if (sn && sn.snap && sn.snap.filas && !E.datos[s]) {
          const fl = sn.snap.filas.filter((f) => f.t >= E.r.inicio && f.t <= E.r.fin);
          if (fl.length) { E.datos[s] = { filas: fl, modo: E.modo, fallidos: 0, total: 1, desdeCache: 1 }; hidrato = true; }
        }
      });
      if (hidrato) { analizarTodo(); pintarTodo(); }
    }
    try {
      // Ejecutar pulso y descarga de datos en PARALELO (reduce la latencia inicial a la mitad)
      await Promise.all(sistemas.map(async (s) => {
        const pProm = !E.pulso[s] ? pulsar(s, ctrl.signal) : Promise.resolve();
        const dProm = (async () => {
          const c = cfg().canales[s];
          if (!S.demo.activo && !String(c.id || "").trim()) { E.errores[s] = new S.ErrorTS("canal", "No hay Channel ID configurado."); E.datos[s] = null; return; }
          try {
            const d = await S.ts.obtener(s, E.r.inicio, E.r.fin, E.modo, {
              signal: ctrl.signal, creado: E.meta[s].creado,
              progreso: (a, t) => { avance[s] = [a, t]; const v = Object.values(avance); progreso(v.reduce((x, y) => x + y[0], 0), v.reduce((x, y) => x + y[1], 0)); },
            });
            E.datos[s] = d; E.errores[s] = null;
          } catch (e) {
            if (e.name === "AbortError") throw e;
            E.errores[s] = e;
            if (!silencioso && !E.datos[s]) E.datos[s] = null;
          }
        })();
        await Promise.all([pProm, dProm]);
      }));
    } catch (e) {
      if (e.name === "AbortError") return;
      throw e;
    } finally {
      if (E.ctrl === ctrl) { E.cargando = false; progreso(1, 1); }
    }
    if (ctrl.signal.aborted) return;
    E.ultimaCarga = Date.now();
    analizarTodo();
    pintarTodo();
  }

  function analizarTodo() {
    for (const s of [2]) {
      const d = E.datos[s];
      E.analisis[s] = d && sistemasVista().includes(s)
        ? S.analizar(d.filas, { sistema: s, inicio: E.r.inicio, fin: E.r.fin, vivo: E.r.vivo, modo: d.modo, creado: E.meta[s].creado, cfg: cfg() })
        : null;
    }
  }

  async function pulsar(s, signal) {
    try {
      const p = await S.ts.pulso(s, signal);
      E.pulso[s] = { ...p, error: null, cuando: Date.now() };
      if (p.canal.ultimoId != null) ultimoVisto[s] = p.canal.ultimoId;
      E.meta[s] = { creado: p.canal.creado, nombre: p.canal.nombre };
    } catch (e) {
      if (e.name === "AbortError") throw e;
      E.pulso[s] = { ...(E.pulso[s] || { filas: [], canal: {} }), error: e, cuando: Date.now() };
    }
  }

  /* ---------------- Pintado unificado (todo de una en pantalla) ---------------- */
  function pintarCargando() {
    $("#kpis").replaceChildren(...Array.from({ length: E.vista === "1" ? 1 : 4 }, () => h("div", { class: "esqueleto esq-tarjeta" })));
  }

  function pintarTodo() {
    pintarAvisos();
    pintarVivoGlobal();
    pintarPanelVivo();
    pintarKPIs();
    const conDatos = hayLecturas();
    for (const id of ["#p-graficas", "#lateral", "#p-datos"]) $(id).classList.toggle("oculto", !conDatos);
    if (conDatos) {
      pintarGraficas();
      pintarEstadisticas();
      pintarBitacora();
      pintarHistorial();
    } else {
      S.graficas.destruirTodas();
      E.claveGraf = "";
    }
    if (S.extras) S.extras.alPintar(E);
  }

  /* ---------------- Estado en vivo ---------------- */
  function conexion(s) {
    const p = E.pulso[s], c = cfg();
    if (!p) return { e: -1, txt: "Conectando…", clase: "" };
    // Sin internet en ESTE equipo: no se sabe cómo está el nodo (no confundir con nodo desconectado)
    if (p.error && p.error.tipo === "red" && !navigator.onLine) return { e: -1, txt: "Sin internet en este equipo", clase: "", detalle: "Cuando vuelva la conexión se verá el estado del nodo.", sinRed: true, ultima: p.filas && p.filas.length ? p.filas[p.filas.length - 1] : null };
    if (p.error) return { e: 2, txt: p.error.tipo === "red" ? "Sin conexión" : "Error", clase: "caido", detalle: p.error.message };
    const u = p.filas[p.filas.length - 1];
    if (!u) return { e: -1, txt: "Esperando lecturas", clase: "", detalle: "El canal aún no recibe datos del ESP32." };
    const edad = Date.now() - u.t;
    if (edad <= c.enLineaS * 1000) return { e: 0, txt: "En línea", clase: "ok", ultima: u };
    return { e: edad > 10 * 60e3 ? 2 : 1, txt: "Interrupción", clase: edad > 10 * 60e3 ? "caido" : "lento", ultima: u, detalle: `Sin envíos desde hace ${U.duracion(edad)}` };
  }

  function pintarVivoGlobal() {
    const pausa = !E.enVivo;
    const segs = Math.max(15, cfg().intervaloS || 20);
    const pt = $("#vivo-punto"), txt = $("#vivo-txt");
    if (pt) pt.className = "punto " + (pausa ? "lento" : "ok");
    if (txt) txt.textContent = pausa ? (window.SDRT_MOVIL ? "Actualización en pausa (toque para reanudar)" : "Actualización en pausa (clic para reanudar)") : `En vivo · lecturas cada ${segs} s`;
    for (const s of [2]) {
      const dot = $("#dot-s" + s);
      if (dot) dot.className = "punto " + (pausa ? "pausa" : conexion(s).clase);
    }
  }

  function pintarPanelVivo() {
    const cont = $("#vivo-panel");
    cont.classList.toggle("comp", E.vista === "comp");
    cont.replaceChildren(...sistemasVista().map((s) => tarjetaNodo(s)));
  }

  // Muestra de color del sistema activo.
  const marcaSis = (s) => h("span", { class: "marca-s s" + s, role: "img", "aria-label": `Sistema ${s}`, title: `Sistema ${s}` });

  // Cuenta regresiva hasta el siguiente envío del ESP32 (para que se note que el sistema sigue vivo)
  function textoProxima(t) {
    const falta = Math.ceil(cfg().intervaloS - (Date.now() - t) / 1000);
    return falta > 0 ? `en ${falta} s` : "llegando…";
  }

  function tarjetaNodo(s) {
    const c = cfg(), canal = c.canales[s], A = E.analisis[s], p = E.pulso[s];
    const con = conexion(s);
    const u = con.ultima || (A && A.ultima);
    const rssi = p && p.filas.length ? [...p.filas].reverse().find((f) => f.rssi != null) : null;
    const uBat = p && p.filas.length ? [...p.filas].reverse().find((f) => f.bat != null) : (A && A.ultimoCon ? A.ultimoCon("bat") : null);
    const vbValido = uBat && uBat.vbat != null && uBat.vbat >= 0 && uBat.vbat <= 10 ? uBat.vbat : null;
    const txtBat = uBat && uBat.bat != null
      ? (vbValido != null && vbValido < 4.5 ? "USB / sin divisor" : `${U.fmt(uBat.bat, 0)} %${vbValido != null ? ` (${U.fmt(vbValido, 2)} V)` : ""}`)
      : "—";
    const estBat = uBat && uBat.bat != null && (vbValido == null || vbValido >= 4.5)
      ? (uBat.bat <= ((c.bat && c.bat.rojo) || 10) ? 2 : uBat.bat <= ((c.bat && c.bat.amarillo) || 20) ? 1 : 0)
      : -1;
    const estNodo = u && u.est != null ? u.est : null;
    const hue = A ? A.huecos : [];
    const reinicios = A ? A.eventos.filter((e) => e.tipo === "reinicio").length : 0;
    const pctVal = A && A.pct != null ? Math.max(0, Math.min(100, A.pct)) : null;

    const item = (etq, val, attrs = {}) => h("div", { class: "nodo-m", title: `${etq}: ${val}` }, h("span", {}, etq), h("b", attrs, val));
    const comp = E.vista === "comp";
    const etqEstado = con.e === 2 ? `Último: ${estNodo != null ? S.ESTADOS[estNodo].nombre : ""}` : `Nodo: ${estNodo != null ? S.ESTADOS[estNodo].nombre : ""}`;
    return h("article", { class: "nodo-card" + (comp ? " s" + s : ""), "aria-label": `Estado de ${canal.nombre || "Sistema " + s}` },
      h("div", { class: "nodo-cab" },
        h("div", { class: "nodo-id" },
          comp ? marcaSis(s) : null,
          h("div", { class: "nodo-tit" },
            h(comp ? "h2" : "h1", {}, canal.nombre || `Sistema ${s}`),
            h("span", { class: "nodo-ch num" }, `Canal ${canal.id}${S.demo.activo ? " · ejemplo" : ""}`))),
        h("div", { class: "nodo-pills" },
          h("span", { class: "conexion " + (con.e >= 0 ? "e" + con.e : "") }, h("span", { class: "punto " + con.clase }), con.txt),
          estNodo != null && !con.sinRed ? h("span", { class: "chip chico e" + estNodo + (con.e === 2 ? " historico" : ""), title: con.e === 2 ? "Estado reportado en la última lectura antes de la interrupción" : "", html: `${U.icono(estNodo)}<span>${etqEstado}</span>` }) : null,
          ayudaBtn("nodo", "el estado del nodo"))),
      u ? h("div", { class: "nodo-metrics num" },
        item("Último envío", U.hora(u.t, true)),
        item("Hace", U.duracion(Date.now() - u.t), { "data-hace": u.t }),
        con.e === 0 ? item("Próxima lectura", textoProxima(u.t), { "data-proxima": u.t, class: "proxima" }) : null,
        item("Batería", txtBat, estBat >= 1 ? { class: "bat-baja e" + estBat } : {}),
        item("WiFi", rssi ? `${rssi.rssi} dBm` : "—"),
        item("Cobertura", pctVal != null ? `${U.fmt(pctVal, 1)} %` : "—"),
        item("Huecos", String(hue.length)),
        item("Reinicios", String(reinicios)),
        item("Seq", u.seq != null ? u.seq.toLocaleString("es-MX") : "—"))
        : h("p", { class: "nodo-espera" }, con.detalle || "Esperando conexión del ESP32…"),
      (con.e === 2 || (con.e === -1 && p)) && !con.sinRed && navigator.onLine && S.conectar && !S.demo.activo
        ? h("button", { type: "button", class: "btn chico prim nodo-conectar", onclick: () => S.conectar.abrir(s) }, "Conectar el nodo a internet")
        : null);
  }

  /* ---------------- KPIs ("La carta del indicador") ---------------- */
  function escala(k, valores, A, extraTramo) {
    const c = cfg();
    const rg = A && A.stats[k] && A.stats[k].n ? [A.stats[k].min, A.stats[k].max] : extraTramo;
    const todos = valores.filter((v) => v != null).concat(rg || []);
    const maxV = todos.length ? Math.max(...todos) : null, minV = todos.length ? Math.min(...todos) : null;
    let min, max, muescas = [], txt = [];
    if (k === "ce" || k === "ce25") {
      const ref = A && A.refs.ce;
      min = 0;
      if (ref && valores.length === 1) {
        max = Math.max(ref * 1.6, maxV ? maxV * 1.08 : 0, 50);
        const a = c.ce.amarillo / 100, r = c.ce.rojo / 100;
        muescas = [{ x: ref * (1 - r) }, { x: ref * (1 - a) }, { x: ref, ref: 1 }, { x: ref * (1 + a) }, { x: ref * (1 + r) }];
        txt = [{ x: 0, t: "0", c: "ini" }, { x: ref * (1 - r), t: `−${c.ce.rojo}%` }, { x: ref, t: `ref ${U.fmt(ref, 0)}`, arriba: 1 }, { x: ref * (1 + r), t: `+${c.ce.rojo}%` }, { x: max, t: U.fmt(max, 0), c: "fin" }];
      } else {
        max = Math.max(50, (maxV || 500) * 1.15);
        txt = [{ x: 0, t: "0", c: "ini" }, { x: max, t: `${U.fmt(max, 0)} µS/cm`, c: "fin" }];
      }
    } else if (k === "ph") {
      min = Math.min(4, minV != null ? Math.floor(minV) : 4); max = Math.max(10, maxV != null ? Math.ceil(maxV) : 10);
      muescas = [{ x: c.ph.amarilloMin }, { x: c.ph.verdeMin, ref: 1 }, { x: c.ph.verdeMax, ref: 1 }, { x: c.ph.amarilloMax }];
      txt = [{ x: min, t: String(min), c: "ini" }, { x: c.ph.verdeMin, t: String(c.ph.verdeMin) }, { x: c.ph.verdeMax, t: String(c.ph.verdeMax) }, { x: max, t: String(max), c: "fin" }];
    } else if (k === "bat") {
      const cb = c.bat || { amarillo: 20, rojo: 10 };
      min = 0; max = 100;
      muescas = [{ x: cb.rojo, ref: 1 }, { x: cb.amarillo }];
      txt = [{ x: 0, t: "0%", c: "ini" }, { x: cb.rojo, t: `${cb.rojo}%`, arriba: 1 }, { x: cb.amarillo, t: `${cb.amarillo}%` }, { x: 100, t: "100 %", c: "fin" }];
    } else if (k === "turb") {
      min = 0; max = Math.max(150, maxV ? Math.ceil(maxV * 1.15) : 150);
      muescas = [{ x: c.turb.amarillo }, { x: c.turb.rojo, ref: 1 }];
      txt = [{ x: 0, t: "0", c: "ini" }, { x: c.turb.amarillo, t: String(c.turb.amarillo) }, { x: c.turb.rojo, t: `máx. ${c.turb.rojo}`, arriba: 1 }, { x: max, t: `${U.fmt(max, 0)} NTU`, c: "fin" }];
    } else if (k === "cev") {
      min = 0; max = Math.max(2, (maxV || 0) * 1.1);
      muescas = [{ x: 1.45, ref: 1 }];
      txt = [{ x: 0, t: "0 V", c: "ini" }, { x: 1.45, t: "máx. calib. 1.45 V", arriba: 1 }, { x: max, t: `${U.fmt(max, 1)} V`, c: "fin" }];
    } else if (k === "rssi") {
      min = -100; max = -30;
      muescas = [{ x: c.rssiDebil, ref: 1 }, { x: -70 }];
      txt = [{ x: -100, t: "−100", c: "ini" }, { x: c.rssiDebil, t: `débil ${c.rssiDebil}`, arriba: 1 }, { x: -30, t: "−30 dBm", c: "fin" }];
    }
    const pos = (x) => Math.max(0, Math.min(100, (100 * (x - min)) / (max - min || 1)));
    const e = h("div", { class: "escala", role: "img", "aria-label": `Escala de ${U.fmt(min, 1)} a ${U.fmt(max, 1)}` });
    e.append(h("div", { class: "escala-franja" }));
    for (const m of muescas) e.append(h("div", { class: "escala-muesca" + (m.ref ? " ref" : ""), style: `left:${pos(m.x)}%` }));
    if (rg && valores.length === 1) e.append(h("div", { class: "escala-tramo", style: `left:${pos(rg[0])}%;width:${Math.max(0.8, pos(rg[1]) - pos(rg[0]))}%` }));
    valores.forEach((v, i) => { if (v != null) e.append(h("div", { class: "escala-marca" + (valores.length > 1 ? " s" + (i + 1) : ""), style: `left:${pos(v)}%` })); });
    const marcas = valores.filter((v) => v != null).map(pos);
    const puestos = [];
    for (const t of txt.filter((t) => t.arriba)) e.append(h("span", { class: "escala-txt arriba num", style: `left:${pos(t.x)}%` }, t.t));
    for (const t of txt.filter((t) => !t.arriba).sort((a, b) => (b.c ? 1 : 0) - (a.c ? 1 : 0))) {
      const x = pos(t.x), ancho = Math.max(6, t.t.length * 1.9);
      if (!t.c && marcas.some((mx) => Math.abs(mx - x) < 4)) continue;
      if (puestos.some((q) => Math.abs(q - x) < ancho)) continue;
      puestos.push(x);
      e.append(h("span", { class: "escala-txt num" + (t.c ? " " + t.c : ""), style: `left:${x}%` }, t.t));
    }
    return e;
  }

  function tendenciaTxt(td, k) {
    if (!td || td.dir === "na") return null;
    const v = S.VARS[k];
    const flecha = { sube: "sube", baja: "baja", estable: "estable" }[td.dir];
    const nom = { sube: "Sube", baja: "Baja", estable: "Estable" }[td.dir];
    const d = td.delta;
    const delta = td.dir === "estable" ? "" : ` ${d > 0 ? "+" : "−"}${U.fmt(Math.abs(d), v.dec)}${v.unidad ? " " + v.unidad : ""}`;
    return h("span", { class: "tendencia num t-" + td.dir }, h("span", { html: `<svg class="ic-t" viewBox="0 0 16 16" aria-hidden="true"><use href="#i-${flecha}"/></svg>` }), `${nom}${delta}`);
  }

  function pintarKPIs() {
    const cont = $("#kpis");
    const sis = sistemasVista();
    const c = cfg();
    if (!hayLecturas()) { cont.replaceChildren(estadoVacio()); return; }
    const tarjetas = [];
    if (sis.length === 1) {
      const s = sis[0], A = E.analisis[s];
      for (const k of VARS_KPI) {
        if (!A.presentes[k]) continue;
        const v = S.VARS[k], u = A.ultimoCon(k), val = u[k];
        const st = S.estadoVariable(k, val, A, c), stt = A.stats[k];
        const extra = [];
        if (k === "ce") {
          if (A.presentes.cev && u.cev != null) extra.push(h("p", { class: "extra-kpi num" }, "Voltaje del sensor: ", h("b", {}, `${U.fmt(u.cev, 3)} V`), u.cev > 1.45 ? " · fuera de calibración" : ""));
          const ult25 = A.ultimoCon("ce25");
          if (ult25 && ult25.t === u.t) extra.push(h("p", { class: "extra-kpi num" }, "CE a 25 °C: ", h("b", {}, `${U.fmt(ult25.ce25, 1)} µS/cm`), ` (${U.fmt(ult25.temp, 1)} °C)`));
        }
        if (k === "turb") extra.push(h("p", { class: "extra-kpi" }, `Umbral crítico: ≥ ${c.turb.rojo} NTU (sensor TS-300B).`));
        if (k === "bat") {
          const vb = u.vbat != null && u.vbat >= 0 && u.vbat <= 10 ? u.vbat : null;
          extra.push(h("p", { class: "extra-kpi num" },
            vb != null && vb < 4.5
              ? "Voltaje bajo (< 4.5 V): alimentado por USB o divisor GPIO 35 sin conectar."
              : vb != null
                ? `Voltaje del pack 2×18650: ${U.fmt(vb, 2)} V (rango 6.0–8.4 V).`
                : "Pack 2×18650 (6.0 V = 0 % · 8.4 V = 100 %)."));
        }
        tarjetas.push(h("article", { class: "tarjeta kpi" },
          h("div", { class: "kpi-cab" },
            h("div", { class: "kpi-titulo" },
              h("span", { class: "kpi-ico kpi-ico-" + k, "aria-hidden": "true", html: U.ic("v-" + k) }),
              h("h3", {}, v.nombre)),
            ayudaBtn(k, v.nombre)),
          h("div", { class: "valor num" }, U.fmt(val, v.dec), v.unidad ? h("small", {}, v.unidad) : null),
          h("div", { class: "estado-fila" },
            h("span", { class: "chip" + (st.e >= 0 ? " e" + st.e : ""), html: `${U.icono(st.e)}<span>${st.e >= 0 ? `${S.ESTADOS[st.e].nombre} · ` : ""}${U.esc(st.txt)}</span>` }),
            tendenciaTxt(A.tendencias[k], k)),
          escala(k, [val], A),
          ...extra,
          h("div", { class: "pie-tarjeta num" },
            h("span", {}, stt.n ? `Mín ${U.fmt(stt.min, v.dec)} · Máx ${U.fmt(stt.max, v.dec)}` : "Sin datos"),
            h("span", {}, U.hora(u.t, true)))));
      }
    } else {
      for (const k of VARS_KPI) {
        const As = sis.map((s) => E.analisis[s]);
        if (!As.some((A) => A && A.presentes[k])) continue;
        const v = S.VARS[k];
        const vals = As.map((A) => (A && A.presentes[k] ? A.ultimoCon(k)[k] : null));
        tarjetas.push(h("article", { class: "tarjeta kpi" },
          h("div", { class: "kpi-cab" },
            h("div", { class: "kpi-titulo" },
              h("span", { class: "kpi-ico kpi-ico-" + k, "aria-hidden": "true", html: U.ic("v-" + k) }),
              h("h3", {}, v.nombre)),
            ayudaBtn(k, v.nombre)),
          h("div", { class: "valores-comp num" }, ...sis.map((s, i) => {
            const A = As[i];
            if (!A || vals[i] == null) return h("div", { class: "fila fila-vacia" }, marcaSis(s), h("span", { class: "nota" }, "Sin lectura"));
            const st = S.estadoVariable(k, vals[i], A, c);
            return h("div", { class: "fila" },
              marcaSis(s),
              h("span", { class: "v" }, U.fmt(vals[i], v.dec), v.unidad ? h("small", {}, v.unidad) : null),
              h("span", { class: "chip chico" + (st.e >= 0 ? " e" + st.e : ""), html: `${U.icono(st.e)}<span>${st.e >= 0 ? S.ESTADOS[st.e].nombre : "sin umbral"}</span>` }));
          })),
          escala(k, vals, null),
          h("div", { class: "pie-tarjeta num" },
            ...sis.map((s, i) => { const st = As[i] && As[i].stats[k]; return h("span", { class: "pie-sis" }, marcaSis(s), st && st.n ? `${U.fmt(st.min, v.dec)}–${U.fmt(st.max, v.dec)}` : "—"); }))));
      }
    }
    cont.replaceChildren(...tarjetas);
  }

  function estadoVacio() {
    const sis = sistemasVista();
    let ultimo = null;
    const msgs = [];
    for (const s of sis) {
      const p = E.pulso[s];
      if (E.errores[s]) msgs.push(`Sistema ${s}: ${E.errores[s].message}`);
      else if (p && p.filas.length) { const u = p.filas[p.filas.length - 1].t; ultimo = Math.max(ultimo || 0, u); msgs.push(`Sistema ${s}: sin lecturas en este rango (último envío ${U.fechaHora(u)}).`); }
      else msgs.push(`Sistema ${s} (canal ${cfg().canales[s].id}) está listo y esperando datos del ESP32.`);
    }
    return h("div", { class: "vacio" },
      h("div", { class: "vacio-ico", "aria-hidden": "true", html: U.ic("pulso") }),
      h("h2", {}, ultimo ? "Sin lecturas en este rango" : "Listo para recibir datos del ESP32"),
      h("p", {}, msgs.join(" ")),
      h("p", { class: "nota" }, "Los umbrales de alerta (Turbidez ≥ 75/100 NTU, Batería ≤ 20/10 %, CE ±10/25 %, pH 6.5–8.5) y la compensación CE₂₅ se aplican automáticamente en cuanto lleguen lecturas."),
      h("div", { class: "acciones vacio-acc" },
        ultimo ? h("button", { class: "btn prim", onclick: () => elegirRango({ k: "pers", inicio: ultimo - 5 * 3600e3, fin: ultimo + 60e3 }) }, "Ver las últimas 5 h con datos") : null,
        !S.demo.activo ? h("button", { class: "btn" + (ultimo ? "" : " prim"), onclick: () => cambiarDemo(true) }, "Ver con datos de ejemplo") : null,
        h("button", { class: "btn", onclick: abrirConfig }, "Ajustar canales")));
  }

  /* ---------------- Gráficas ---------------- */
  const TITULOS = { ce: "Conductividad eléctrica", ph: "pH", turb: "Turbidez", bat: "Batería (2×18650)", cev: "Voltaje CE", rssi: "Señal WiFi (RSSI)" };

  function defsGraficas() {
    const c = cfg(), sis = sistemasVista(), defs = [];
    const x0 = E.r.inicio, x1 = E.r.vivo ? Math.max(E.r.fin, Date.now()) : E.r.fin;
    for (const k of S.VARS_MEDIDAS) {
      const v = S.VARS[k];
      if (sis.length === 1) {
        const A = E.analisis[sis[0]];
        if (!A || !A.presentes[k]) continue;
        const series = [{ nombre: v.nombre, pts: S.graficas.puntos(A.F, k), color: "serie" }];
        const umbrales = [];
        if (k === "ce") {
          if (A.presentes.ce25) series.push({ nombre: "CE a 25 °C", pts: S.graficas.puntos(A.F, "ce25"), color: "tinta", punteada: true, ancho: 1.6 });
          const ref = A.refs.ce;
          if (ref) umbrales.push({ v: ref, t: `ref ${U.fmt(ref, 0)}`, ref: 1 }, { v: ref * (1 + c.ce.amarillo / 100), t: `+${c.ce.amarillo}%` }, { v: ref * (1 + c.ce.rojo / 100), t: `+${c.ce.rojo}%` }, { v: ref * (1 - c.ce.amarillo / 100), t: `−${c.ce.amarillo}%` }, { v: ref * (1 - c.ce.rojo / 100), t: `−${c.ce.rojo}%` });
        }
        if (k === "ph") umbrales.push({ v: c.ph.amarilloMin, t: String(c.ph.amarilloMin) }, { v: c.ph.verdeMin, t: String(c.ph.verdeMin) }, { v: c.ph.verdeMax, t: String(c.ph.verdeMax) }, { v: c.ph.amarilloMax, t: String(c.ph.amarilloMax) });
        if (k === "bat") { const cb = c.bat || { amarillo: 20, rojo: 10 }; umbrales.push({ v: cb.amarillo, t: `baja ${cb.amarillo}%` }, { v: cb.rojo, t: `crítica ${cb.rojo}%`, ref: 1 }); }
        if (k === "turb") umbrales.push({ v: c.turb.amarillo, t: `alerta ${c.turb.amarillo} NTU` }, { v: c.turb.rojo, t: `máx. ${c.turb.rojo} NTU`, ref: 1 });
        let banda = null;
        if (k === "ce" && A.refs.ce) banda = { a: A.refs.ce * (1 - c.ce.amarillo / 100), b: A.refs.ce * (1 + c.ce.amarillo / 100) };
        if (k === "ph") banda = { a: c.ph.verdeMin, b: c.ph.verdeMax };
        if (k === "bat") banda = { a: (c.bat && c.bat.amarillo) || 20, b: 100 };
        if (k === "turb") banda = { a: 0, b: c.turb.amarillo };
        if (k === "cev") umbrales.push({ v: 1.45, t: "límite 1.45 V" });
        if (k === "rssi") umbrales.push({ v: c.rssiDebil, t: `débil ${c.rssiDebil} dBm` }, { v: -70, t: "−70" });
        if (S.extras) umbrales.push(...S.extras.lineasReferencia(k));
        defs.push({ k, sistemas: sis, titulo: TITULOS[k], sub: `${A.stats[k].n.toLocaleString("es-MX")} ${A.agregado ? "promedios" : "lecturas"}`,
          unidad: v.unidad, dec: v.dec, series, umbrales, banda, huecos: A.huecos, filasEstado: A.presentes.est ? A.F : null, x0, x1, umbralHueco: A.umbralHueco,
          yMin: k === "ph" ? 6 : k === "bat" ? 0 : k === "rssi" ? -90 : undefined, yMax: k === "ph" ? 9 : k === "bat" ? 100 : undefined });
      } else {
        const As = sis.map((s) => E.analisis[s]);
        if (!As.some((A) => A && A.presentes[k])) continue;
        const series = sis.map((s, i) => ({ s, nombre: `Sistema ${s}`, pts: As[i] ? S.graficas.puntos(As[i].F, k) : [], color: i === 0 ? "serie" : "serie2" }));
        const umbrales = [];
        if (k === "ph") umbrales.push({ v: c.ph.verdeMin, t: String(c.ph.verdeMin) }, { v: c.ph.verdeMax, t: String(c.ph.verdeMax) });
        if (k === "rssi") umbrales.push({ v: c.rssiDebil, t: `débil ${c.rssiDebil} dBm` });
        const umbralHueco = Math.max(...As.filter(Boolean).map((A) => A.umbralHueco));
        defs.push({ k, sistemas: sis, titulo: TITULOS[k], sub: "",
          unidad: v.unidad, dec: v.dec, series, umbrales, huecos: [], filasEstado: null, x0, x1, umbralHueco,
          banda: k === "ph" ? { a: c.ph.verdeMin, b: c.ph.verdeMax } : null });
      }
    }
    return defs;
  }

  // Valor más reciente de cada serie (el punto destacado al final de la línea).
  function valoresGraf(d) {
    const v = S.VARS[d.k];
    const comp = E.vista === "comp";
    // Solo series con datos: si un sistema no mide esa variable, no se muestra "—".
    return d.series.filter((x) => !x.punteada && x.pts.length).map((x) => {
      let k = x.pts.length - 1;
      while (k >= 0 && x.pts[k].y == null) k--;
      const val = k >= 0 ? x.pts[k].y : null;
      return h("div", { class: "graf-val" + (comp ? " comp" : "") },
        comp ? marcaSis(x.s) : null,
        h("b", {}, U.fmt(val, v.dec)),
        v.unidad ? h("small", {}, v.unidad) : null,
        !comp ? h("span", { class: "graf-ahora" }, "último") : null);
    });
  }

  function pintarGraficas() {
    const cont = $("#graficas"), chips = $("#chips-var");
    if (S.sinGraficas) return;
    const defs = defsGraficas();
    chips.replaceChildren(...defs.map((d) => h("button", { class: "chip-var", type: "button", "aria-pressed": String(!E.ocultas.has(d.k)), onclick: () => {
      if (E.ocultas.has(d.k)) E.ocultas.delete(d.k); else E.ocultas.add(d.k);
      U.guardar("sdrt2_ocultas_v6", [...E.ocultas]); E.claveGraf = ""; pintarGraficas();
    } }, S.VARS[d.k].corto)));
    const visibles = defs.filter((d) => !E.ocultas.has(d.k));
    if (!visibles.length) { S.graficas.destruirTodas(); E.claveGraf = ""; cont.replaceChildren(h("p", { class: "nota" }, "Active al menos una variable arriba para ver su gráfica.")); return; }
    const zoom = S.graficas.zoomActual();
    const clave = E.vista + "|" + visibles.map((d) => d.k + d.series.length).join(",");
    S.graficas.destruirTodas();
    let lienzos;
    if (clave === E.claveGraf && cont.querySelectorAll("canvas").length === visibles.length) {
      lienzos = [...cont.querySelectorAll(".grafica")];
    } else {
      // CE ocupa toda la fila; si las demás quedan impares, la última también, para no dejar un hueco.
      const impar = visibles.filter((d) => d.k !== "ce").length % 2 === 1;
      lienzos = visibles.map((d, i) => h("article", { class: "grafica" + (d.k === "ce" || (impar && i === visibles.length - 1) ? " graf-ancha" : "") },
        h("div", { class: "grafica-cab" },
          h("div", { class: "graf-tit" },
            h("span", { class: "kpi-ico kpi-ico-" + d.k, "aria-hidden": "true", html: U.ic("v-" + d.k) }),
            h("div", {}, h("h3", {}), h("span", { class: "sub num" }))),
          h("div", { class: "graf-vals num" })),
        h("div", { class: "lienzo" + (d.k === "ce" ? " alto" : "") }, h("canvas", { role: "img", "aria-label": `Gráfica de ${d.titulo}` }))));
      cont.replaceChildren(...lienzos);
      E.claveGraf = clave;
    }
    visibles.forEach((d, i) => {
      lienzos[i].querySelector("h3").textContent = d.titulo;
      lienzos[i].querySelector(".sub").textContent = d.sub;
      lienzos[i].querySelector(".graf-vals").replaceChildren(...valoresGraf(d));
    });
    visibles.forEach((d, i) => S.graficas.crear(lienzos[i].querySelector("canvas"), { ...d, animar: false }));
    if (zoom && zoom.min >= E.r.inicio - 1000) S.graficas.aplicarZoom(zoom);
    $("#btn-zoom-reset").classList.toggle("oculto", !S.graficas.zoomActual());
  }

  /* ---------------- Estadísticas ---------------- */
  function pintarEstadisticas() {
    const cont = $("#p-estadisticas");
    const sis = sistemasVista();
    const filas = [];
    for (const s of sis) {
      const A = E.analisis[s];
      if (!A) continue;
      for (const k of [...S.VARS_MEDIDAS, "ce25"]) {
        const st = A.stats[k];
        if (!st || !st.n) continue;
        const v = S.VARS[k];
        filas.push(h("tr", {},
          sis.length > 1 ? h("td", { class: "izq td-sis" }, marcaSis(s)) : null,
          h("td", { class: "izq td-var" }, v.corto),
          h("td", { "data-etq": "Mín" }, U.fmt(st.min, v.dec)),
          h("td", { "data-etq": "Máx" }, U.fmt(st.max, v.dec)),
          h("td", { "data-etq": "Prom" }, U.fmt(st.prom, v.dec)),
          h("td", { "data-etq": "Mediana" }, U.fmt(st.med, v.dec)),
          h("td", { "data-etq": "DE" }, U.fmt(st.de, Math.max(2, v.dec))),
          h("td", { "data-etq": "N" }, st.n.toLocaleString("es-MX"))));
      }
    }
    const barrasEstado = sis.map((s) => {
      const A = E.analisis[s], pe = A && A.porEstado;
      if (!pe || !pe.n) return null;
      const p = (e) => (100 * (pe[e] || 0)) / pe.n;
      return h("div", { class: "est-distrib" },
        sis.length > 1 ? h("span", { class: "est-sis-lbl" }, marcaSis(s)) : null,
        h("div", { class: "barra-estados", role: "img" }, ...[0, 1, 2].filter((e) => p(e) > 0).map((e) => h("i", { class: "b" + e, style: `width:${p(e)}%` }))),
        h("div", { class: "leyenda-estados num" }, ...[0, 1, 2].map((e) => h("span", { html: `${U.icono(e)} ${S.ESTADOS[e].nombre} ${U.fmt(p(e), 1)}%` }))));
    }).filter(Boolean);

    cont.replaceChildren(
      h("div", { class: "tarjeta tarjeta-tabla" },
        h("div", { class: "tabla-scroll" }, h("table", { class: "tabla-stats" + (sis.length > 1 ? " con-sis" : "") },
          h("thead", {}, h("tr", {}, sis.length > 1 ? h("th", { class: "izq", "aria-label": "Sistema" }, "") : null, h("th", { class: "izq" }, "Variable"),
            h("th", {}, "Mín"), h("th", {}, "Máx"), h("th", {}, "Prom"), h("th", {}, "Mediana"), h("th", {}, "DE"), h("th", {}, "N"))),
          h("tbody", {}, ...filas))),
        notaAnomalas(sis),
        barrasEstado.length ? h("div", { class: "distrib-pie" }, ...barrasEstado) : null));
  }
  // Cuántas lecturas anómalas se dejaron fuera de las estadísticas (control de calidad)
  function notaAnomalas(sis) {
    const partes = [];
    for (const s of sis) {
      const A = E.analisis[s];
      if (!A || !A.anomalas) continue;
      for (const [k, r] of Object.entries(A.anomalas)) {
        const n = r.imposibles + r.picos;
        if (!n) continue;
        const det = [r.imposibles ? `${r.imposibles.toLocaleString("es-MX")} imposibles` : "", r.picos ? `${r.picos.toLocaleString("es-MX")} picos aislados` : ""].filter(Boolean).join(" y ");
        partes.push(`${sis.length > 1 ? `S${s} · ` : ""}${S.VARS[k].corto}: ${det}`);
      }
    }
    if (!partes.length) return null;
    return h("p", { class: "nota nota-anomalas", title: "Imposible: valor que el agua no puede dar (sensor fuera del agua, seco o desconectado). Pico aislado: lectura que se aparta mucho de sus vecinas y no se sostiene (filtro de Hampel). Se conservan en las gráficas y en las descargas." },
      `Lecturas anómalas excluidas de estas estadísticas — ${partes.join(" · ")}.`);
  }

  /* ---------------- Bitácora ---------------- */
  const todosEventos = () => sistemasVista().flatMap((s) => (E.analisis[s] ? E.analisis[s].eventos : [])).sort((a, b) => b.t - a.t);
  const TIPOS_ALERTA = [["todos", "Todas"], ["estado", "Cambios de estado"], ["corte", "Cortes"], ["wifi", "WiFi"], ["reinicio", "Reinicios"], ["sensor", "Sensores"], ["mant", "Mantenimiento"]];
  const deTipo = (e, t) => t === "todos" || (t === "wifi" ? e.tipo === "wifi" || e.tipo === "senal" : e.tipo === t);
  function pintarBitacora() {
    const cont = $("#p-bitacora");
    const evs = todosEventos().filter((e) => deTipo(e, E.tipoAlerta));
    const pend = S.tablas.contarPendientes(evs);
    cont.innerHTML = "";
    // Selector pequeño de tipo en la cabecera: no ocupa una fila propia.
    const selTipo = h("select", { class: "sel-mini", "aria-label": "Tipo de alerta", onchange: (e) => {
      E.tipoAlerta = e.target.value; U.guardar("sdrt2_tipo_alerta", E.tipoAlerta); pintarBitacora();
    } }, ...TIPOS_ALERTA.map(([v, t]) => h("option", { value: v, selected: v === E.tipoAlerta }, t)));
    const cab = h("div", { class: "panel-cab bit-cab" },
      h("div", { class: "bit-fila" },
        h("div", { class: "bit-tit" }, h("h2", {}, "Alertas"), ayudaBtn("alertas", "la lista de alertas"),
          pend ? h("span", { class: "insignia", title: `${pend} sin revisar` }, pend > 999 ? "999+" : String(pend)) : null),
        pend ? h("button", { type: "button", class: "link", onclick: () => S.tablas.marcarTodasRevisadas() }, "Marcar revisadas") : null),
      selTipo);
    const cuerpo = h("div", { class: "bit-cuerpo" });
    cont.append(cab, cuerpo);
    S.tablas.bitacora(cuerpo, { eventos: evs, comparar: E.vista === "comp" }, () => pintarBitacora());
  }

  /* ---------------- Historial ---------------- */
  function pintarHistorial() {
    const cont = $("#p-historial");
    let cuerpo = cont.querySelector(".hist-cuerpo");
    if (!cuerpo) cont.replaceChildren(cuerpo = h("div", { class: "hist-cuerpo" }));
    S.tablas.historial(cuerpo, {
      sistemas: sistemasVista(),
      filas: { 2: E.analisis[2] ? E.analisis[2].F : [] },
      comparar: false,
      agregado: E.modo !== "crudo",
    });
  }

  /* ---------------- Ajustes simplificados ---------------- */
  async function abrirConfig() {
    const dlg = $("#dlg-config"), f = $("#form-config"), c = cfg();
    for (const k of ["nombre", "id", "clave"]) f[`c2_${k}`].value = c.canales[2][k] || "";
    f.demo.checked = S.demo.activo;
    $("#config-error").textContent = ""; $("#probar-2").textContent = "";
    dlg.showModal();
    const r = await S.cache.resumen();
    $("#cache-info").textContent = `Caché local: ${r.bloques} bloques guardados${r.usado != null ? ` · ${(r.usado / 1048576).toFixed(1)} MB` : ""}`;
  }

  function leerFormConfig() {
    const f = $("#form-config"), c = cfg();
    for (const k of ["nombre", "id", "clave"]) c.canales[2][k] = f[`c2_${k}`].value.trim();
    if (c.canales[2].id && !/^\d+$/.test(c.canales[2].id)) throw new Error("El Channel ID del sistema debe ser numérico.");
    return c;
  }

  function cambiarDemo(on) {
    S.demo.activo = on; U.guardar("sdrt2_demo", on);
    if (on) U.guardar("sdrt2_demo_aviso_oculto", false);
    E.pulso = { 2: null }; E.meta = { 2: {} }; E.errores = { 2: null };
    S.ts.olvidarAbiertos(); S.graficas.destruirTodas(); E.claveGraf = "";
    toast(on ? "Datos de ejemplo activados" : "Conectado al canal real");
    cargar();
  }

  /* ---------------- Exportación ---------------- */
  function ctxExportar() {
    return { sistemas: sistemasVista(), analisis: E.analisis, rango: E.r, modo: E.modo, cfg: cfg(), demo: S.demo.activo, defsGraficas };
  }
  async function exportar(tipo) {
    cerrarPopovers();
    if (!E.r || !hayLecturas()) { toast("No hay lecturas en el rango para exportar."); return; }
    try {
      if (tipo === "csv") { S.exportar.csv(ctxExportar()); toast("CSV descargado"); }
      else if (tipo === "whatsapp") {
        const res = await S.exportar.whatsapp(ctxExportar());
        if (res === "copiado") toast("Resumen copiado al portapapeles para WhatsApp");
        else if (res === "compartido") toast("Reporte compartido");
      }
      else if (tipo === "xlsx") { toast("Generando Excel…", 8000); await S.exportar.xlsx(ctxExportar()); toast("Excel descargado"); }
      else if (tipo === "pdf") {
        const dlg = $("#dlg-pdf"); dlg.returnValue = ""; dlg.showModal();
        dlg.addEventListener("close", async () => {
          if (dlg.returnValue !== "ok") return;
          toast("Generando PDF…", 10000);
          try {
            await S.exportar.pdf(ctxExportar(), { observaciones: $("#pdf-obs").value, graficas: $("#pdf-graficas").checked && !S.sinGraficas, alertas: $("#pdf-alertas").checked });
            toast("PDF descargado");
          } catch (e) { console.error(e); toast("Error al generar PDF: " + e.message, 6000); }
        }, { once: true });
      }
    } catch (e) { console.error(e); toast("No se pudo exportar: " + e.message, 6000); }
  }

  /* ---------------- Ciclo en vivo (automático) ---------------- */
  let timer = null;
  async function tic() {
    if (!E.enVivo || document.hidden) return;
    try { await Promise.all([2].map((s) => pulsar(s))); } catch (_) { /* nada */ }
    const agregado = E.modo !== "crudo";
    if (E.r && S.calcularRango(E.rango).vivo && !E.cargando && (!agregado || Date.now() - E.ultimaCarga > 5 * 60e3)) await cargar({ silencioso: true });
    else { pintarVivoGlobal(); pintarPanelVivo(); }
  }
  function reiniciarTimer() { clearInterval(timer); timer = setInterval(tic, Math.max(15, cfg().intervaloS) * 1000); }

  /* Cada 2 s se pregunta a ThingSpeak (consulta ligera) si llegó una lectura nueva;
     en cuanto llega, se actualiza toda la pantalla sin esperar al ciclo completo. */
  const ultimoVisto = {};
  let revisando = false;
  // Cadencia alineada con el ESP32 (envía cada 16 s): evita saturar red/batería con polling cada 2 s
  let ultimaRevision = 0;
  const pausaRevision = () => {
    const c = navigator.connection;
    if (c && c.saveData) return 20000;
    return (window.matchMedia && matchMedia("(pointer: coarse)").matches) || (S.extras && S.extras.esAppNativa) ? 15000 : 12000;
  };
  async function revisarNuevos() {
    if (!E.enVivo || document.hidden || revisando || E.cargando || S.demo.activo || !navigator.onLine) return;
    if (Date.now() - ultimaRevision < pausaRevision() - 100) return;
    ultimaRevision = Date.now();
    revisando = true;
    try {
      const ids = await Promise.all(sistemasVista().map(async (s) => [s, await S.ts.ultimoId(s).catch(() => null)]));
      const nuevo = ids.some(([s, id]) => id != null && id !== ultimoVisto[s]);
      if (nuevo) { await tic(); reiniciarTimer(); destello(); }
    } finally { revisando = false; }
  }
  setInterval(revisarNuevos, 6000);
  // Destello breve en tarjetas y panel cuando llega una lectura nueva
  function destello() {
    for (const el of [$("#kpis"), $("#vivo-panel")]) {
      if (!el) continue;
      el.classList.remove("recien"); void el.offsetWidth; el.classList.add("recien");
    }
  }
  setInterval(() => {
    for (const b of $$("[data-hace]")) { const t = +b.dataset.hace; if (t) b.textContent = U.duracion(Date.now() - t); }
    for (const b of $$("[data-proxima]")) { const t = +b.dataset.proxima; if (t) b.textContent = textoProxima(t); }
  }, 1000);

  /* ---------------- Eventos ---------------- */
  // Botón junto a Ajustes: muestra la luna en modo claro y el sol en modo oscuro
  function botonTema() {
    const osc = document.documentElement.getAttribute("data-tema") === "oscuro", b = $("#btn-tema");
    if (!b) return;
    const txt = osc ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
    b.title = txt; b.setAttribute("aria-label", txt);
    b.querySelector("use").setAttribute("href", osc ? "#i-sol" : "#i-luna");
  }
  // t: "claro", "oscuro" o "auto" (sigue el tema del celular o la computadora)
  const temaSistema = () => (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro");
  function ponerTema(t) {
    U.guardar("sdrt2_tema", t);
    if (t === "auto") t = temaSistema();
    if (document.documentElement.getAttribute("data-tema") === t) { botonTema(); return; }
    document.documentElement.setAttribute("data-tema", t);
    botonTema();
    S.graficas.destruirTodas(); E.claveGraf = "";
    if (hayLecturas()) pintarGraficas();
  }

  function mostrarPestDatos() {
    $$("[data-datos]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.datos === E.pestDatos)));
    $("#p-estadisticas").classList.toggle("oculto", E.pestDatos !== "est");
    $("#p-historial").classList.toggle("oculto", E.pestDatos !== "hist");
    $("#p-diario").classList.toggle("oculto", E.pestDatos !== "dia");
  }

  function enlazar() {
    $$("[data-datos]").forEach((b) => b.addEventListener("click", () => {
      E.pestDatos = b.dataset.datos; U.guardar("sdrt2_pest_datos", E.pestDatos); mostrarPestDatos();
    }));
    mostrarPestDatos();

    $$("[data-vista]").forEach((b) => b.addEventListener("click", () => {
      E.vista = b.dataset.vista; U.guardar("sdrt2_vista", E.vista);
      $$("[data-vista]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.vista === E.vista)));
      S.graficas.destruirTodas(); E.claveGraf = "";
      cargar();
    }));
    $$("[data-vista]").forEach((x) => x.setAttribute("aria-selected", String(x.dataset.vista === E.vista)));

    $("#btn-rango").addEventListener("click", (e) => { e.stopPropagation(); alternarPopover("#pop-rangos", "#btn-rango"); });
    $("#btn-exportar").addEventListener("click", (e) => { e.stopPropagation(); alternarPopover("#menu-exportar-lista", "#btn-exportar"); });
    $$("[data-cerrar-pop]").forEach((b) => b.addEventListener("click", () => cerrarPopovers()));
    $$("[data-exportar]").forEach((b) => b.addEventListener("click", () => exportar(b.dataset.exportar)));
    document.addEventListener("click", (e) => {
      const ba = e.target.closest("[data-ayuda]");
      if (ba) { e.stopPropagation(); abrirAyuda(ba); return; }
      if (!e.target.closest(".ayuda-burbuja")) cerrarAyuda();
      if (!e.target.closest(".pop-wrap") && !e.target.closest(".ayuda-burbuja")) cerrarPopovers();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (ayudaAbierta) { const b = ayudaAbierta; cerrarAyuda(); b.focus(); }
        else cerrarPopovers(null, true);
        return;
      }
      // Navegación con flechas en tablist (WCAG / ARIA Authoring Practices)
      const tab = e.target.closest && e.target.closest('[role="tab"]');
      if (tab && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
        const list = tab.closest('[role="tablist"]');
        if (list) {
          const tabs = [...list.querySelectorAll('[role="tab"]:not([disabled]):not([hidden])')];
          const idx = tabs.indexOf(tab);
          if (idx >= 0 && tabs.length > 1) {
            e.preventDefault();
            const sig = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            tabs[sig].focus();
            tabs[sig].click();
          }
        }
        return;
      }
      // Navegación con flechas en menús desplegables
      const item = e.target.closest && e.target.closest('[role="menuitem"]');
      if (item && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        const menu = item.closest('[role="menu"]');
        if (menu) {
          const items = [...menu.querySelectorAll('[role="menuitem"]:not([disabled]):not([hidden])')];
          const idx = items.indexOf(item);
          if (idx >= 0 && items.length > 1) {
            e.preventDefault();
            const sig = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (idx + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
            items[sig].focus();
          }
        }
      }
    });
    window.addEventListener("resize", cerrarAyuda);

    $("#btn-vivo").addEventListener("click", () => {
      E.enVivo = !E.enVivo;
      $("#btn-vivo").setAttribute("aria-pressed", String(E.enVivo));
      pintarVivoGlobal();
      toast(E.enVivo ? "Actualización automática reanudada: cada lectura nueva aparece en unos segundos" : "Actualización automática pausada");
      if (E.enVivo) tic();
    });

    // El tema se aplica al instante desde Ajustes (no necesita botón propio en la barra).
    $("#btn-tema").addEventListener("click", () => ponerTema(document.documentElement.getAttribute("data-tema") === "oscuro" ? "claro" : "oscuro"));
    botonTema();

    $("#btn-pers").addEventListener("click", () => {
      cerrarPopovers();
      const r = E.r || S.calcularRango(E.rango);
      $("#pers-desde").value = U.inputFecha(E.rango.k === "pers" ? E.rango.inicio : r.inicio);
      $("#pers-hasta").value = U.inputFecha(E.rango.k === "pers" ? E.rango.fin : r.fin);
      $("#pers-error").textContent = "";
      $("#dlg-rango").showModal();
    });
    $("#pers-aplicar").addEventListener("click", (e) => {
      const a = new Date($("#pers-desde").value).getTime(), b = new Date($("#pers-hasta").value).getTime();
      if (!isFinite(a) || !isFinite(b)) return;
      if (b <= a) { e.preventDefault(); $("#pers-error").textContent = "El fin debe ser posterior al inicio."; return; }
      if (b - a > 366 * 864e5 * 2) { e.preventDefault(); $("#pers-error").textContent = "El rango máximo es de 2 años."; return; }
      if (a > Date.now()) { e.preventDefault(); $("#pers-error").textContent = "El inicio no puede ser futuro."; return; }
      elegirRango({ k: "pers", inicio: a, fin: b });
    });

    $("#btn-zoom-reset").addEventListener("click", () => S.graficas.restablecerZoom && S.graficas.restablecerZoom());
    S.graficas.alCambiarZoom = (min) => { $("#btn-zoom-reset").classList.toggle("oculto", min == null); };

    $("#btn-config").addEventListener("click", abrirConfig);
    $$("[data-probar]").forEach((b) => b.addEventListener("click", async () => {
      const s = b.dataset.probar, f = $("#form-config"), out = $("#probar-" + s);
      out.className = "resultado"; out.textContent = "Probando…";
      try {
        const r = await S.ts.probar(f[`c${s}_id`].value.trim(), f[`c${s}_clave`].value.trim());
        out.className = "resultado ok";
        out.textContent = `Conectado: "${r.nombre}" · ${r.ultimo ? `último envío ${U.fechaHora(r.ultimo)}` : "sin lecturas"}`;
      } catch (e) { out.className = "resultado mal"; out.textContent = e.message; }
    }));
    $("#cfg-guardar").addEventListener("click", (e) => {
      let c;
      try { c = leerFormConfig(); } catch (err) { e.preventDefault(); $("#config-error").textContent = err.message; return; }
      const demo = $("#form-config").demo.checked;
      S.guardarConfig(c);
      reiniciarTimer();
      if (demo !== S.demo.activo) cambiarDemo(demo);
      else { E.pulso = { 2: null }; S.ts.olvidarAbiertos(); toast("Canal guardado"); cargar(); }
    });
    $("#cfg-restaurar").addEventListener("click", () => {
      S.restaurarConfig();
      $("#dlg-config").close();
      abrirConfig();
      toast("Canales restaurados (presione Guardar para aplicar)");
    });
    $("#btn-vaciar-cache").addEventListener("click", async () => {
      await S.cache.limpiar(); S.ts.olvidarAbiertos();
      $("#cache-info").textContent = "Caché local vacía.";
      toast("Caché vaciada");
    });
    const btnBorrarTodo = $("#btn-borrar-todo");
    if (btnBorrarTodo) {
      btnBorrarTodo.addEventListener("click", async () => {
        if (!window.confirm("¿Seguro que desea borrar todos los datos locales (caché, notas, calibraciones, historial del chat y preferencias)? Esta acción no se puede deshacer.")) return;
        if (typeof S.borrarDatosLocales === "function") await S.borrarDatosLocales();
        S.ts.olvidarAbiertos();
        toast("Todos los datos locales fueron borrados. Recargando…");
        setTimeout(() => location.reload(), 900);
      });
    }

    document.addEventListener("visibilitychange", () => { if (!document.hidden && E.enVivo) tic(); });
    window.addEventListener("online", () => { toast("Conexión recuperada: actualizando…"); pintarAvisos(); cargar({ silencioso: true }); tic(); });
    window.addEventListener("offline", () => { pintarAvisos(); pintarPanelVivo(); });
    window.addEventListener("resize", U.debounce(() => { if (hayLecturas()) { E.claveGraf = ""; pintarGraficas(); pintarHistorial(); } }, 300));
  }

  /* Integridad: si el registro interno fue alterado o eliminado, la aplicación no arranca. */
  const _ok = () => { try { return U.firma() === 0x3d6f24d5; } catch (e) { return false; } };
  function bloquear() {
    document.body.replaceChildren(h("main", { style: "max-width:560px;margin:15vh auto;padding:24px;font:15px system-ui,sans-serif;color:#071d16" },
      h("h1", { style: "font-size:20px;margin:0 0 10px" }, "No se puede iniciar el sistema"),
      h("p", {}, "Los archivos de la aplicación fueron modificados y su registro interno no es válido. Restaure la versión original del sistema.")));
  }
  function creditos() {
    const a = U.autoria();
    const autores = [...a.autores, ...(S.COLABORADORES || [])];
    const firmaEsperada = autores.join("|");
    let restaurando = false;
    const asegurar = () => {
      if (restaurando) return;
      if (!_ok()) { bloquear(); return; }
      restaurando = true;
      try {
        let el = document.getElementById("cr-sdrt");
        const pie = U.$(".pie-in") || document.body;
        if (!el || !pie.contains(el)) {
          el = h("div", { id: "cr-sdrt", class: "creditos" });
          pie.appendChild(el);
        }
        const actuales = Array.from(el.querySelectorAll("li")).map((li) => li.textContent.trim()).join("|");
        if (actuales !== firmaEsperada) {
          el.replaceChildren(
            h("span", { class: "creditos-tit" }, `${a.proyecto} (${a.anio})`),
            h("ul", { class: "creditos-lista" }, ...autores.map((nom) => h("li", {}, nom)))
          );
        }
        el.title = `${a.proyecto}, ${a.anio}`;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity < 0.4 || parseFloat(cs.fontSize) < 9) {
          el.setAttribute("style", "display:flex!important;visibility:visible!important;opacity:.88!important;font-size:11.5px!important");
        }
      } finally {
        restaurando = false;
      }
    };
    asegurar();
    if (typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => asegurar());
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden"] });
    }
    setInterval(asegurar, 15000);
    let m = U.$('meta[name="author"]');
    if (!m) { m = h("meta", { name: "author" }); document.head.appendChild(m); }
    m.content = a.autores.join(", ");
  }

  function iniciar() {
    if (!_ok()) { bloquear(); return; }
    creditos();
    construirRangos();
    marcarRango();
    enlazar();
    reiniciarTimer();
    cargar();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();

  S.app = { estado: E, cargar, tic, ponerTema: (t) => ponerTema(t), exportar, defs: defsGraficas, ctx: ctxExportar, repintar: () => { if (E.r) { pintarAvisos(); pintarTodo(); } } };
})(window.SDRT);
