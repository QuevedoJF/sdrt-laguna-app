/* =========================================================================
   SDRT · Análisis: transmisión, huecos, reinicios, eventos, estados,
   estadísticas, tendencias y compensación de temperatura.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;

  /* ---------------- Temperatura (registro manual) ---------------- */
  const CLAVE_T = (s) => "sdrt2_temp_" + s;
  S.temps = {
    lista(s) { return U.leer(CLAVE_T(s), []).sort((a, b) => a.t - b.t); },
    agregar(s, reg) { const l = this.lista(s); l.push(reg); U.guardar(CLAVE_T(s), l.sort((a, b) => a.t - b.t)); },
    borrar(s, t) { U.guardar(CLAVE_T(s), this.lista(s).filter((r) => r.t !== t)); },
    /** Temperatura vigente para el instante t: la más cercana dentro de la vigencia */
    para(lista, t, vigenciaMs) {
      if (!lista.length) return null;
      const i = U.buscar(lista, t);
      let mejor = null, dist = Infinity;
      for (const j of [i - 1, i]) {
        const r = lista[j];
        if (!r) continue;
        const d = Math.abs(r.t - t);
        if (d < dist) { dist = d; mejor = r; }
      }
      return mejor && dist <= vigenciaMs ? mejor : null;
    },
  };
  /** CE compensada a 25 °C: CE25 = CE / (1 + α (T − 25)) */
  S.compensar = (ce, T, alfaPct) => (ce == null || T == null ? null : ce / (1 + (alfaPct / 100) * (T - 25)));

  /* ---------------- Lecturas anómalas (control de calidad) ----------------
     1. Imposibles: valores que el agua no puede dar y que indican falla del sensor.
     2. Picos aislados (filtro de Hampel, solo con lecturas crudas): una lectura que se
        aparta de la mediana de sus 7 vecinas de cada lado más de 3 desviaciones robustas
        (1.4826·MAD) y de un mínimo por parámetro. Un cambio real que se sostiene
        (lluvia, descarga) no se marca, porque al cabo de unas lecturas la mediana lo sigue.
     Las lecturas anómalas se conservan y se grafican, pero no entran en estadísticas,
     referencias, tendencias ni informe. */
  S.motivoImposible = function (k, v, cfg) {
    if (v == null) return null;
    if ((k === "ce" || k === "ce25") && v < cfg.ce.minValida) return "sonda fuera del agua o desconectada";
    if (k === "ph" && (v < 1 || v > 13)) return "pH fuera de 1–13: electrodo seco, sucio o desconectado";
    if (k === "turb" && (v < 0 || v > 1000)) return "turbidez fuera de 0–1000 NTU: sensor desconectado o falla";
    if (k === "nivel" && (v < 0 || v > ((cfg.nivel && cfg.nivel.maxFondo) || 800))) return "nivel fuera de rango del sensor ultrasónico";
    return null;
  };
  const VARS_QC = ["ce", "ph", "turb", "nivel"];
  const PICO_MIN = { ce: (m) => Math.max(10, Math.abs(m) * 0.05), ph: () => 0.3, turb: () => 25, nivel: () => 5 };
  const VENTANA_HAMPEL = 7;
  function marcarAnomalas(F, cfg, crudo) {
    const res = {};
    for (const f of F) if (f.raro) delete f.raro;
    for (const k of VARS_QC) {
      const r = { imposibles: 0, picos: 0, rachas: [] };
      const idx = [];
      let racha = null;
      for (let i = 0; i < F.length; i++) {
        const v = F[i][k];
        if (v == null) continue;
        const m = S.motivoImposible(k, v, cfg);
        if (m) {
          (F[i].raro || (F[i].raro = {}))[k] = m; r.imposibles++;
          if (racha) { racha.fin = F[i].t; racha.n++; } else racha = { ini: F[i].t, fin: F[i].t, n: 1, motivo: m };
        } else {
          idx.push(i);
          if (racha) { r.rachas.push(racha); racha = null; }
        }
      }
      if (racha) r.rachas.push(racha);
      if (crudo && idx.length >= 2 * VENTANA_HAMPEL + 1 && idx.length <= 250000) {
        const vals = idx.map((i) => F[i][k]);
        for (let j = 0; j < vals.length; j++) {
          const lo = Math.max(0, j - VENTANA_HAMPEL), hi = Math.min(vals.length - 1, j + VENTANA_HAMPEL);
          const win = vals.slice(lo, hi + 1);
          const med = U.mediana(win), mad = U.mediana(win.map((x) => Math.abs(x - med)));
          if (Math.abs(vals[j] - med) > Math.max(3 * 1.4826 * mad, PICO_MIN[k](med))) {
            (F[idx[j]].raro || (F[idx[j]].raro = {}))[k] = `pico aislado (la mediana local era ${U.fmt(med, S.VARS[k].dec)})`;
            r.picos++;
          }
        }
      }
      res[k] = r;
    }
    return res;
  }
  /** Marca de mantenimiento del nodo → {tipo, var, m, b, titulo, detalle} */
  S.leerMarcaMant = function (m) {
    if (m === "limpieza") return { tipo: "limpieza", titulo: "Limpieza de electrodos", detalle: "Registrada en el nodo (comando /limpio)." };
    const c = /^cal (ce|ph) (?:m=(-?[\d.]+) b=(-?[\d.]+)|fabrica)$/.exec(m);
    if (!c) return m ? { tipo: "otro", titulo: "Mantenimiento", detalle: m } : null;
    const nom = c[1] === "ce" ? "conductividad" : "pH";
    if (!c[2]) return { tipo: "calibracion", var: c[1], fabrica: true, titulo: `Calibración de ${nom}`, detalle: "Se regresó a la calibración de fábrica." };
    const mm = +c[2], b = +c[3];
    return { tipo: "calibracion", var: c[1], m: mm, b, titulo: `Calibración de ${nom}`, detalle: `Nueva ecuación: ${c[1] === "ce" ? "CE" : "pH"} = ${U.fmt(mm, 4)}·V ${b < 0 ? "−" : "+"} ${U.fmt(Math.abs(b), 4)}.` };
  };
  /** ¿La lectura f de la variable k es válida (no anómala)? */
  S.esValida = (f, k) => f[k] != null && !(f.raro && (f.raro[k] || (k === "ce25" && f.raro.ce)));

  /* ---------------- Estado por variable (semáforo) ---------------- */
  S.estadoVariable = function (k, v, A, cfg) {
    if (v == null) return { e: -1, txt: "Sin lectura" };
    const signo = (x) => (Math.abs(x) < 0.05 ? "±" : x > 0 ? "+" : "−");
    const imp = S.motivoImposible(k, v, cfg);
    if (imp && k !== "ce" && k !== "ce25") return { e: -1, txt: "Lectura anómala: " + imp };
    if (k === "ce" || k === "ce25") {
      if (v < cfg.ce.minValida) return { e: -1, txt: "Sonda fuera del agua" };
      const ref = A.refs.ce;
      if (!ref) return { e: -1, txt: "Sin referencia" };
      const p = (100 * (v - ref)) / ref, a = Math.abs(p);
      return { e: a > cfg.ce.rojo ? 2 : a > cfg.ce.amarillo ? 1 : 0, txt: `${signo(p)}${U.fmt(a, 1)} % vs. ref.` };
    }
    if (k === "ph") {
      const c = cfg.ph;
      const e = v >= c.verdeMin && v <= c.verdeMax ? 0 : v >= c.amarilloMin && v <= c.amarilloMax ? 1 : 2;
      return { e, txt: e === 0 ? `Entre ${c.verdeMin} y ${c.verdeMax}` : v < 7 ? "Ácido" : "Alcalino" };
    }
    if (k === "nivel") {
      const c = cfg.nivel;
      const fondo = c.maxFondo || 800;
      const pct = Math.max(0, Math.min(100, (100 * v) / fondo));
      const e = v >= c.rojo ? 2 : v >= c.amarillo ? 1 : 0;
      return { e, txt: `${U.fmt(pct, 1)} % del fondo (${fondo} cm)` };
    }
    if (k === "turb") {
      const c = cfg.turb;
      const e = v >= c.rojo ? 2 : v >= c.amarillo ? 1 : 0;
      return { e, txt: e === 2 ? `≥ ${c.rojo} NTU` : e === 1 ? `≥ ${c.amarillo} NTU` : `< ${c.amarillo} NTU` };
    }
    if (k === "rssi") {
      const e = v >= -70 ? 0 : v >= cfg.rssiDebil ? 1 : 2;
      return { e, txt: e === 0 ? "Señal buena" : e === 1 ? "Señal regular" : "Señal débil" };
    }
    return { e: -1, txt: "Sin umbral de alerta" };
  };

  /* Tolerancia para decir "estable" en la tendencia */
  const TOL = { ce: (v) => Math.max(2, Math.abs(v) * 0.01), ce25: (v) => Math.max(2, Math.abs(v) * 0.01), ph: () => 0.05, nivel: () => 1.0, turb: () => 5, cev: () => 0.004, rssi: () => 3 };

  /**
   * @param filas lecturas ordenadas por tiempo
   * @param ctx {sistema, inicio, fin, vivo, modo, creado, cfg}
   */
  S.analizar = function (filas, ctx) {
    const { sistema, inicio, fin, vivo, modo, cfg } = ctx;
    const ahora = Date.now();
    const F = filas;
    const agregado = modo !== "crudo";
    const pasoMs = agregado ? S.MINUTOS_MODO[modo] * 60e3 : cfg.intervaloS * 1000;
    const umbralHueco = agregado ? 2.5 * pasoMs : Math.max(cfg.huecoS * 1000, 2 * cfg.intervaloS * 1000);

    /* --- compensación de temperatura --- */
    const temps = S.temps.lista(sistema);
    const vig = cfg.temp.vigenciaH * 3600e3;
    let conTemp = 0;
    for (const f of F) {
      const r = f.ce != null && f.ce >= cfg.ce.minValida ? S.temps.para(temps, f.t, vig) : null;
      f.temp = r ? r.T : null;
      f.ce25 = r ? S.compensar(f.ce, r.T, cfg.temp.alfa) : null;
      if (r) conTemp++;
    }

    const presentes = {};
    for (const k of [...S.VARS_MEDIDAS, "est", "seq", "ce25"]) presentes[k] = F.some((f) => f[k] != null);

    /* --- lecturas anómalas --- */
    const anomalas = marcarAnomalas(F, cfg, !agregado);

    const ultimoCon = (k) => { for (let i = F.length - 1; i >= 0; i--) if (F[i][k] != null) return F[i]; return null; };
    const valoresDe = (k) => {
      const v = [];
      for (const f of F) if (S.esValida(f, k)) v.push(f[k]);
      return v;
    };

    /* --- referencias --- */
    const primeros = (k, n = 10) => valoresDe(k).slice(0, n);
    const refs = {
      ce: cfg.ce.refModo === "fija" && cfg.ce.refFija > 0 ? +cfg.ce.refFija : U.mediana(primeros("ce")),
      nivel: cfg.nivel.refModo === "fija" ? +cfg.nivel.refFija : U.mediana(primeros("nivel")),
      turb: U.mediana(primeros("turb")),
      ceModo: cfg.ce.refModo === "fija" && cfg.ce.refFija > 0 ? "fija" : "auto",
      nivelModo: cfg.nivel.refModo,
    };

    /* --- huecos de transmisión --- */
    const huecos = [];
    const base = Math.max(inicio, ctx.creado || -Infinity);
    if (F.length && ctx.creado && F[0].t - base > umbralHueco)
      huecos.push({ a: base, b: F[0].t, dur: F[0].t - base, inicial: true });
    for (let i = 1; i < F.length; i++) {
      const dt = F[i].t - F[i - 1].t;
      if (dt > umbralHueco) huecos.push({ a: F[i - 1].t, b: F[i].t, dur: dt, i });
    }
    const ultima = F[F.length - 1] || null;
    if (ultima && vivo && ahora - ultima.t > umbralHueco)
      huecos.push({ a: ultima.t, b: ahora, dur: ahora - ultima.t, abierto: true });

    /* --- reinicios y envíos perdidos (número de lectura) --- */
    const reinicios = [];
    let perdidos = 0;
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1].seq, b = F[i].seq;
      if (a == null || b == null) continue;
      if (b < a) reinicios.push({ t: F[i].t, de: a, a: b, i });
      else if (b - a > 1) perdidos += b - a - 1;
    }

    /* --- paquetes recibidos --- */
    const recibidos = F.length;
    let esperados = null, pct = null;
    const t0 = Math.max(inicio, ctx.creado || (F[0] ? F[0].t : inicio));
    const t1 = vivo ? ahora : Math.min(fin, ahora);
    if (F.length && t1 > t0) {
      esperados = Math.max(1, Math.floor((t1 - t0) / pasoMs));
      pct = Math.min(100, (100 * recibidos) / esperados);
    }

    /* --- bitácora de eventos --- */
    const eventos = [];
    const ev = (o) => eventos.push({ ...o, sistema, id: `${sistema}|${o.tipo}|${o.t}` });
    let prev = null;
    for (const f of F) {
      if (f.est == null) continue;
      if (prev != null && f.est !== prev) {
        // Lenguaje sencillo: "Pasó a Alerta" / "Volvió a Normal", y debajo de dónde venía y la causa.
        const causa = f.st ? String(f.st).replace(/:/g, " ").trim() : "";
        ev({
          t: f.t, tipo: "estado", nivel: f.est, antes: prev,
          titulo: f.est === 0 ? "Volvió a Normal" : `Pasó a ${S.ESTADOS[f.est].nombre}`,
          detalle: `Antes: ${S.ESTADOS[prev].nombre}${causa ? ` · Causa: ${causa.charAt(0).toUpperCase() + causa.slice(1)}` : ""}`,
        });
      }
      prev = f.est;
    }
    const reiniciosEnHueco = new Set();
    for (const g of huecos) {
      if (g.inicial) continue;
      const antes = F[g.i - 1] || ultima, despues = g.abierto ? null : F[g.i];
      let tipo = "corte", titulo = "Corte de transmisión", detalle = `${U.duracion(g.dur)} sin recibir datos`;
      if (g.abierto) { titulo = "Interrupción en curso"; detalle = `Último envío hace ${U.duracion(g.dur)}`; }
      else if (antes && despues && antes.seq != null && despues.seq != null) {
        if (despues.seq < antes.seq) {
          tipo = "reinicio"; titulo = "Reinicio del nodo tras un corte";
          detalle = `${U.duracion(g.dur)} sin datos; el número de lectura volvió a empezar (${antes.seq} → ${despues.seq}). Probable corte de energía.`;
          reiniciosEnHueco.add(despues.t);
        } else if (despues.seq - antes.seq > 1) {
          tipo = "wifi"; titulo = "Caída de WiFi / envíos perdidos";
          detalle = `${U.duracion(g.dur)} sin recibir; el nodo siguió midiendo y se perdieron ${despues.seq - antes.seq - 1} envíos.`;
        }
      }
      if (tipo === "corte" && antes && antes.rssi != null && antes.rssi <= cfg.rssiDebil) {
        tipo = "wifi"; titulo = "Caída de WiFi probable"; detalle += ` · la señal previa era débil (${antes.rssi} dBm)`;
      }
      if (!g.abierto) detalle += ` · de ${U.hora(g.a, true)} a ${U.hora(g.b, true)}`;
      ev({ t: g.a, tipo, nivel: tipo === "reinicio" ? 1 : 2, titulo, detalle, fin: g.b, dur: g.dur, abierto: !!g.abierto });
    }
    for (const r of reinicios) {
      if (reiniciosEnHueco.has(r.t)) continue;
      ev({ t: r.t, tipo: "reinicio", nivel: 1, titulo: "Reinicio del nodo", detalle: `El número de lectura volvió a empezar (${r.de} → ${r.a}).` });
    }
    // señal WiFi débil sostenida (3 lecturas seguidas)
    let debil = false, racha = 0;
    for (const f of F) {
      if (f.rssi == null) continue;
      const esDebil = f.rssi <= cfg.rssiDebil;
      if (esDebil !== debil) { racha++; if (racha >= 3) { debil = esDebil; racha = 0;
        ev({ t: f.t, tipo: "senal", nivel: debil ? 1 : 0, titulo: debil ? "Señal WiFi débil" : "Señal WiFi recuperada",
          detalle: debil ? `RSSI ${f.rssi} dBm (umbral ${cfg.rssiDebil} dBm)` : `RSSI ${f.rssi} dBm` }); } }
      else racha = 0;
    }
    // mantenimiento registrado en el nodo (limpieza de electrodos, calibraciones)
    const mantenimiento = [];
    for (const f of F) {
      if (!f.mant) continue;
      for (const m of String(f.mant).split(";")) {
        const x = S.leerMarcaMant(m.trim());
        if (!x) continue;
        mantenimiento.push({ t: f.t, ...x });
        ev({ t: f.t, tipo: "mant", nivel: 0, titulo: x.titulo, detalle: x.detalle });
      }
    }
    // posible falla de sensor: 4 o más lecturas imposibles seguidas (≈ 1 min)
    for (const k of VARS_QC) for (const r of anomalas[k].rachas) {
      if (r.n < 4) continue;
      ev({ t: r.ini, tipo: "sensor", nivel: 1, titulo: `Lecturas anómalas de ${k === "ph" ? "pH" : S.VARS[k].nombre.toLowerCase()}`,
        detalle: `${r.n.toLocaleString("es-MX")} lecturas seguidas: ${r.motivo}. De ${U.hora(r.ini, true)} a ${U.hora(r.fin, true)} (${U.duracion(r.fin - r.ini)}). No se usaron en las estadísticas.`, fin: r.fin, dur: r.fin - r.ini });
    }
    eventos.sort((a, b) => b.t - a.t);

    /* --- estadísticas por variable --- */
    const stats = {};
    for (const k of [...S.VARS_MEDIDAS, "ce25"]) stats[k] = U.estadisticas(valoresDe(k));
    const porEstado = { 0: 0, 1: 0, 2: 0, n: 0 };
    for (const f of F) if (f.est != null) { porEstado[f.est] = (porEstado[f.est] || 0) + 1; porEstado.n++; }

    /* --- tendencia --- */
    const tendencias = {};
    for (const k of [...S.VARS_MEDIDAS, "ce25"]) {
      const u = ultimoCon(k);
      if (!u) { tendencias[k] = null; continue; }
      const ventana = agregado ? 6 * pasoMs : 15 * 60e3;
      const pts = [];
      for (let i = F.length - 1; i >= 0 && F[i].t >= u.t - ventana; i--) if (S.esValida(F[i], k)) pts.push({ t: F[i].t, v: F[i][k] });
      pts.reverse();
      const m = U.pendiente(pts);
      if (m == null) { tendencias[k] = { dir: "na", delta: null }; continue; }
      const delta = m * (pts[pts.length - 1].t - pts[0].t);
      const tol = TOL[k](u[k]);
      tendencias[k] = { dir: Math.abs(delta) <= tol ? "estable" : delta > 0 ? "sube" : "baja", delta, ventana: pts[pts.length - 1].t - pts[0].t };
    }

    return {
      sistema, modo, agregado, pasoMs, umbralHueco, inicio, fin, vivo,
      F, presentes, ultima, ultimoCon, valoresDe, refs,
      huecos, reinicios, perdidos, recibidos, esperados, pct,
      eventos, stats, porEstado, tendencias, conTemp, temps, anomalas, mantenimiento,
      firmadas: F.filter((f) => f.aut).length,
    };
  };
})(window.SDRT);
