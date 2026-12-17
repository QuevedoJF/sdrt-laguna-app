/* =========================================================================
   SDRT · Tabla de historial y bitácora de eventos
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u, h = U.h;
  const T = (S.tablas = {});

  /* ======================= HISTORIAL ======================= */
  const hist = {
    filtros: { estado: "todos", sistema: "todos" },
    orden: { col: "t", dir: -1 },
    pagina: 1, porPagina: 50,
    datos: null, montado: null,
  };

  // En el celular: fecha corta ("09/12 23:26:20") y sin la columna "Entrada" (número interno de ThingSpeak)
  const esCel = () => window.matchMedia && matchMedia("(max-width: 640px)").matches;
  const fechaCorta = (t) => { const d = new Date(t), p = (n) => String(n).padStart(2, "0"); return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const COLS = [
    { k: "t", t: "Fecha y hora", fmt: (f) => (esCel() ? fechaCorta(f.t) : U.iso(f.t)), izq: true },
    { k: "sis", t: "Sistema", fmt: (f) => `Sistema ${f.sis}`, html: (f) => `<span class="marca-s s${f.sis}" role="img" aria-label="Sistema ${f.sis}" title="Sistema ${f.sis}"></span>`, izq: true, soloComp: true },
    { k: "id", t: "Entrada", fmt: (f) => (f.id == null ? "—" : f.id) },
    { k: "ce", t: "CE (µS/cm)", fmt: (f) => U.fmt(f.ce, 1) },
    { k: "ce25", t: "CE 25 °C", fmt: (f) => U.fmt(f.ce25, 1) },
    { k: "cev", t: "V CE (V)", fmt: (f) => U.fmt(f.cev, 3) },
    { k: "turb", t: "Turbidez (NTU)", fmt: (f) => U.fmt(f.turb, 1) },
    { k: "ph", t: "pH", fmt: (f) => U.fmt(f.ph, 2) },
    { k: "bat", t: "Batería (%)", fmt: (f) => U.fmt(f.bat, 0) },
    { k: "vbat", t: "V Pila (V)", fmt: (f) => (f.vbat != null && f.vbat >= 0 && f.vbat <= 10 ? U.fmt(f.vbat, 2) : "—") },
    { k: "est", t: "Estado", html: (f) => chipEstado(f.est), izq: true },
    { k: "rssi", t: "RSSI (dBm)", fmt: (f) => (f.rssi == null ? "—" : f.rssi) },
    { k: "seq", t: "Seq", fmt: (f) => (f.seq == null ? "—" : f.seq) },
  ];

  function chipEstado(e) {
    if (e == null) return `<span class="chip chico">${U.icono(-1)}<span>Sin estado</span></span>`;
    return `<span class="chip chico e${e}">${U.icono(e)}<span>${S.ESTADOS[e].nombre}</span></span>`;
  }
  T.chipEstado = chipEstado;

  function montarHistorial(cont) {
    const f = hist.filtros;
    const cambia = (k) => (ev) => { f[k] = ev.target.value; hist.pagina = 1; pintarHistorial(); };
    // El periodo ya lo define el selector general: aquí solo se filtra por estado (y sistema en la comparativa).
    const resumen = h("p", { class: "tabla-resumen num", "aria-live": "polite" });
    const barra = h("div", { class: "filtros-linea" },
      resumen,
      h("label", { class: "filtro-mini" }, "Estado",
        h("select", { onchange: cambia("estado") },
          ...[["todos", "Todos"], ["alerta", "Solo alertas"], ["0", "Normal"], ["1", "Alerta"], ["2", "Crítico"]]
            .map(([v, t]) => h("option", { value: v, selected: f.estado === v }, t)))),
      h("label", { class: "filtro-mini campo-sis oculto" }, "Sistema",
        h("select", { onchange: cambia("sistema") },
          ...[["2", "Sistema Multisensor"]].map(([v, t]) => h("option", { value: v, selected: true }, t)))));
    const tabla = h("div", { class: "tabla-scroll" });
    const pie = h("div", { class: "paginador" });
    cont.append(barra, tabla, pie);
    hist.montado = { cont, barra, resumen, tabla, pie };
  }

  function filtrar() {
    const d = hist.datos, f = hist.filtros;
    let filas = [];
    for (const s of d.sistemas) {
      if (d.comparar && f.sistema !== "todos" && String(s) !== f.sistema) continue;
      for (const r of d.filas[s] || []) filas.push(d.comparar ? { ...r, sis: s } : r);
    }
    filas = filas.filter((r) => {
      if (f.estado === "alerta") return r.est >= 1;
      if (f.estado !== "todos") return r.est === +f.estado;
      return true;
    });
    const { col, dir } = hist.orden;
    filas.sort((a, b) => {
      const x = a[col], y = b[col];
      if (x == null && y == null) return (a.t - b.t) * dir;
      if (x == null) return 1;
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : a.t - b.t) * dir;
    });
    return filas;
  }

  function columnasVisibles() {
    const d = hist.datos;
    const hay = (k) => d.sistemas.some((s) => (d.filas[s] || []).some((r) => r[k] != null));
    return COLS.filter((c) => {
      if (c.k === "id" && esCel()) return false;
      if (c.soloComp) return d.comparar;
      if (c.k === "t" || c.k === "est") return true;
      return hay(c.k);
    });
  }

  function pintarHistorial() {
    const m = hist.montado;
    if (!m || !hist.datos) return;
    m.barra.querySelector(".campo-sis").classList.toggle("oculto", !hist.datos.comparar);
    const filas = filtrar();
    hist.filtradas = filas;
    const cols = columnasVisibles();
    const porPag = esCel() ? 20 : hist.porPagina;
    const total = filas.length, paginas = Math.max(1, Math.ceil(total / porPag));
    hist.pagina = Math.min(hist.pagina, paginas);
    const ini = (hist.pagina - 1) * porPag;
    const vista = filas.slice(ini, ini + porPag);
    m.resumen.textContent = total
      ? `${total.toLocaleString("es-MX")} lecturas${hist.datos.agregado ? " (promedios)" : ""} · mostrando ${(ini + 1).toLocaleString("es-MX")}–${Math.min(total, ini + porPag).toLocaleString("es-MX")}`
      : "Ninguna lectura coincide con los filtros.";

    const thead = h("thead", {}, h("tr", {}, ...cols.map((c) => {
      const act = hist.orden.col === c.k;
      return h("th", { class: c.izq ? "izq" : "", "aria-sort": act ? (hist.orden.dir > 0 ? "ascending" : "descending") : "none" },
        h("button", { class: "orden" + (act ? " activo" : ""), type: "button", onclick: () => {
          hist.orden = { col: c.k, dir: act ? -hist.orden.dir : c.k === "t" ? -1 : 1 }; pintarHistorial();
        } }, c.t, h("span", { class: "flecha", "aria-hidden": "true", html: `<svg viewBox="0 0 16 16"><use href="#i-${act ? (hist.orden.dir > 0 ? "sube" : "baja") : "orden"}"/></svg>` })));
    })));
    const tbody = h("tbody");
    const trozos = [];
    for (const r of vista) {
      trozos.push("<tr>" + cols.map((c) => `<td class="${c.izq ? "izq" : ""} td-${c.k}" data-etq="${U.esc(c.t)}">${c.html ? c.html(r) : U.esc(c.fmt(r))}</td>`).join("") + "</tr>");
    }
    tbody.innerHTML = trozos.join("");
    m.tabla.replaceChildren(h("table", { class: "tabla-hist num" }, thead, tbody));

    const ir = (p) => () => { hist.pagina = p; pintarHistorial(); m.tabla.scrollTop = 0; };
    m.pie.classList.toggle("oculto", paginas <= 1);
    m.pie.replaceChildren(
      h("button", { class: "btn chico", type: "button", disabled: hist.pagina <= 1, onclick: ir(hist.pagina - 1) }, "Anterior"),
      h("span", { class: "num" }, `Página ${hist.pagina} de ${paginas.toLocaleString("es-MX")}`),
      h("button", { class: "btn chico", type: "button", disabled: hist.pagina >= paginas, onclick: ir(hist.pagina + 1) }, "Siguiente"));
  }

  /** datos: {sistemas:[1]|[1,2], filas:{1:[...],2:[...]}, comparar, agregado} */
  T.historial = function (cont, datos) {
    hist.datos = datos;
    if (!hist.montado || hist.montado.cont !== cont || !cont.contains(hist.montado.barra)) { cont.innerHTML = ""; montarHistorial(cont); }
    pintarHistorial();
  };
  T.filasFiltradas = () => hist.filtradas || [];

  /* ======================= BITÁCORA ======================= */
  const CLAVE_REV = "sdrt2_revisadas";
  let revisadas = new Set(U.leer(CLAVE_REV, []));
  const guardarRev = () => { const a = [...revisadas]; U.guardar(CLAVE_REV, a.slice(-8000)); };
  T.revisada = (id) => revisadas.has(id);

  const bit = { datos: null, montado: null, alCambiar: null };
  const TIPOS = { estado: "Cambio de estado", corte: "Corte de transmisión", wifi: "WiFi", reinicio: "Reinicio", senal: "Señal WiFi", sensor: "Sensor", mant: "Mantenimiento" };

  // Lista simple, sin filtros ni un botón por evento: los nuevos llevan un punto azul
  // y un solo control en la cabecera ("Marcar revisadas") los da por vistos.
  function montarBitacora(cont) {
    const lista = h("ol", { class: "bitacora" });
    cont.append(lista);
    bit.montado = { cont, lista };
  }

  T.marcarTodasRevisadas = function () {
    if (!bit.datos) return;
    for (const e of bit.datos.eventos) revisadas.add(e.id);
    guardarRev(); pintarBitacora(); if (bit.alCambiar) bit.alCambiar();
  };

  function pintarBitacora() {
    const m = bit.montado;
    if (!m || !bit.datos) return;
    const evs = bit.datos.eventos;
    if (!evs.length) {
      m.lista.replaceChildren(h("li", { class: "vacio-txt" }, "Sin alertas, cortes ni reinicios en este periodo."));
      return;
    }
    // Agrupadas por día (Hoy / Ayer / fecha): cada fila solo lleva la hora.
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const nombreDia = (d) => (d === hoy.getTime() ? "Hoy" : d === hoy.getTime() - 864e5 ? "Ayer" : U.fecha(d));
    const items = [];
    let diaAnt = null;
    const lineas = agrupar(evs.slice(0, 300));
    for (const l of lineas) {
      const dia = diaDe(l.t);
      if (dia !== diaAnt) { items.push(h("li", { class: "bit-dia" }, nombreDia(dia))); diaAnt = dia; }
      items.push(...(l.grupo ? filaGrupo(l) : [filaEvento(l.e)]));
    }
    if (evs.length > 300) items.push(h("li", { class: "vacio-txt" }, `Se muestran los 300 más recientes de ${evs.length}. Elija un periodo menor para ver el resto.`));
    m.lista.replaceChildren(...items);
  }

  const diaDe = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const marcaSis = (s) => h("span", { class: "marca-s s" + s, role: "img", "aria-label": `Sistema ${s}`, title: `Sistema ${s}` });

  function filaEvento(e, anidada = false) {
    const rev = revisadas.has(e.id);
    const nivel = e.nivel >= 0 ? e.nivel : -1;
    return h("li", { class: "bit-ev" + (anidada ? " bit-sub" : "") + (rev ? " revisada" : " nuevo"), title: TIPOS[e.tipo] || e.tipo },
      h("span", { class: "bit-ico e" + nivel, html: U.icono(nivel) }),
      h("div", { class: "bit-txt" },
        h("div", { class: "bit-l1" },
          bit.datos.comparar && !anidada ? marcaSis(e.sistema) : null,
          h("b", {}, e.titulo),
          !rev ? h("span", { class: "sr-only" }, "(sin revisar)") : null),
        e.detalle ? h("p", { class: "det" }, e.detalle) : null),
      h("span", { class: "hora num" }, U.hora(e.t, true)));
  }

  // Cambios de estado que se repiten seguido (mismo sistema, mismo día, ≤ 15 min entre uno y otro)
  // se muestran en una sola línea: "Cambió 12 veces · Normal ↔ Alerta". Se pueden desplegar.
  const MIN_GRUPO = 3, HUECO_GRUPO = 15 * 60e3;
  const abiertos = new Set();
  function agrupar(evs) {
    const lineas = [], abierto = {};
    for (const e of evs) {
      const g = abierto[e.sistema];
      if (e.tipo === "estado" && g && g.ult.t - e.t <= HUECO_GRUPO && diaDe(g.ult.t) === diaDe(e.t)) { g.evs.push(e); g.ult = e; continue; }
      delete abierto[e.sistema];
      if (e.tipo === "estado") { const ng = { grupo: true, t: e.t, evs: [e], ult: e }; abierto[e.sistema] = ng; lineas.push(ng); }
      else lineas.push({ t: e.t, e });
    }
    // Los grupos cortos vuelven a ser filas sueltas.
    return lineas.flatMap((l) => (l.grupo && l.evs.length < MIN_GRUPO ? l.evs.map((e) => ({ t: e.t, e })) : [l]));
  }
  T.agrupar = agrupar;

  function filaGrupo(g) {
    const evs = g.evs, ult = evs[0], pri = evs[evs.length - 1];
    const clave = pri.id;
    const abierto = abiertos.has(clave);
    const pend = evs.filter((e) => !revisadas.has(e.id)).length;
    const peor = Math.max(...evs.map((e) => e.nivel));
    const estados = [...new Set(evs.flatMap((e) => [e.nivel, ...(e.antes != null ? [e.antes] : [])]))].sort();
    const nombres = estados.map((n) => S.ESTADOS[n].nombre).join(" ↔ ");
    const causas = [...new Set(evs.map((e) => (/Causa: (.+)$/.exec(e.detalle || "") || [])[1]).filter(Boolean))];
    const detalle = `${U.hora(pri.t)}–${U.hora(ult.t)} · Ahora: ${S.ESTADOS[ult.nivel].nombre}${causas.length ? ` · Causa: ${causas.join(", ")}` : ""}`;
    const fila = h("li", { class: "bit-ev bit-grupo" + (pend ? " nuevo" : " revisada"), title: "Cambios de estado repetidos" },
      h("span", { class: "bit-ico e" + peor, html: U.icono(peor) }),
      h("div", { class: "bit-txt" },
        h("div", { class: "bit-l1" },
          bit.datos.comparar ? marcaSis(ult.sistema) : null,
          h("b", {}, `Cambió ${evs.length} veces`),
          h("span", { class: "bit-estados" }, nombres),
          pend ? h("span", { class: "sr-only" }, `(${pend} sin revisar)`) : null),
        h("p", { class: "det" }, detalle),
        h("button", { type: "button", class: "bit-ver", "aria-expanded": String(abierto), onclick: () => {
          if (abiertos.has(clave)) abiertos.delete(clave); else abiertos.add(clave);
          pintarBitacora();
        } }, h("span", {}, abierto ? "Ocultar cada cambio" : "Ver cada cambio"), h("span", { class: "bit-ver-ic", html: U.ic("chev") }))),
      h("span", { class: "hora num" }, U.hora(ult.t, true)));
    return abierto ? [fila, ...evs.map((e) => filaEvento(e, true))] : [fila];
  }

  /** datos: {eventos:[...], comparar} */
  T.bitacora = function (cont, datos, alCambiar) {
    bit.datos = datos; bit.alCambiar = alCambiar;
    if (!bit.montado || bit.montado.cont !== cont || !cont.contains(bit.montado.lista)) { cont.innerHTML = ""; montarBitacora(cont); }
    pintarBitacora();
  };
  // Cuenta LÍNEAS pendientes (un grupo de cambios repetidos cuenta como 1), igual que lo que se ve en la lista.
  T.contarPendientes = (eventos) => agrupar(eventos).filter((l) => (l.grupo
    ? l.evs.some((e) => !revisadas.has(e.id))
    : !revisadas.has(l.e.id) && !(l.e.tipo === "senal" && l.e.nivel === 0))).length;
})(window.SDRT);
