/* =========================================================================
   SDRT · Gráficas (Chart.js 4 + chartjs-plugin-zoom)
   - Todas las gráficas de una vista comparten eje X: zoom, desplazamiento
     y cursor sincronizados.
   - Las interrupciones cortan la línea y se pintan como banda "hueco".
   - Franja escalonada de estado del nodo (5/10/14 px) bajo el eje y,
     opcionalmente, fondo tenue amarillo/rojo en los tramos de alerta.
   - Reducción min/máx por píxel para series largas: al hacer zoom se
     recalcula con más detalle.
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const G = (S.graficas = {});
  if (!window.Chart) { S.sinGraficas = true; G.destruirTodas = () => {}; G.grupo = () => []; G.zoomActual = () => null; G.leerOpciones = () => ({}); return; }
  if (window.ChartZoom && !Chart.registry.plugins.get("zoom")) Chart.register(window.ChartZoom);
  let grupo = [];               // gráficas sincronizadas de la vista actual
  let cursorX = null;
  let opciones = { franjas: true, modoZoom: "pan" };

  /* ---------------- Paleta desde CSS (claro/oscuro) ---------------- */
  function paleta(tema) {
    if (tema === "claro") return {
      papel: "#ffffff", tinta: "#071d16", tinta2: "#35574a", rejilla: "#d2e6dc", eje: "#b2d2c3",
      serie: "#2e7d5b", serie2: "#db2777", hueco: "rgba(148,163,184,.22)", franjaFondo: "#e8f3ed",
      bien: "#10b981", aviso: "#f59e0b", alerta: "#ef4444", ref: "#071d16", norma: "#7c3aed",
    };
    const v = U.cssVar;
    return {
      papel: v("--papel"), tinta: v("--tinta"), tinta2: v("--tinta-2"), rejilla: v("--rejilla"), eje: v("--eje"),
      serie: v("--serie"), serie2: v("--serie-2"), hueco: v("--hueco-graf"), franjaFondo: v("--franja-fondo"),
      bien: v("--bien"), aviso: v("--aviso"), alerta: v("--alerta"), ref: v("--tinta"), norma: v("--norma") || "#7c3aed",
    };
  }

  // "#2e7d5b" o "rgb(...)" → rgba con alfa (para rellenos y halos)
  function conAlfa(c, a) {
    c = String(c || "").trim();
    if (c[0] === "#") {
      let h = c.slice(1); if (h.length === 3) h = [...h].map((x) => x + x).join("");
      const n = parseInt(h.slice(0, 6), 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    const m = c.match(/[\d.]+/g);
    return m && m.length >= 3 ? `rgba(${m[0]},${m[1]},${m[2]},${a})` : c;
  }

  /* ---------------- Reducción de puntos ----------------
     Conserva mínimo y máximo de cada cubeta (no suaviza picos) y deja
     null donde hay un hueco, para que la línea se corte. */
  function reducir(pts, x0, x1, max, umbralHueco) {
    let i0 = U.buscar(pts, x0, "x"), i1 = U.buscar(pts, x1, "x");
    i0 = Math.max(0, i0 - 1); i1 = Math.min(pts.length, i1 + 1);
    const out = [];
    const corte = (a, b) => out.push({ x: (a.x + b.x) / 2, y: null });
    let prev = null;
    if (i1 - i0 <= max) {
      for (let i = i0; i < i1; i++) {
        const p = pts[i];
        if (p.y == null) continue;
        if (prev && p.x - prev.x > umbralHueco) corte(prev, p);
        out.push(p); prev = p;
      }
      return out;
    }
    // el hueco se decide con los datos originales, no con la distancia entre cubetas
    const ancho = (x1 - x0) / (max / 2);
    let cub = null;
    const vaciar = () => {
      if (!cub) return;
      const a = cub.min, b = cub.max;
      if (a === b) out.push(a); else if (a.x < b.x) out.push(a, b); else out.push(b, a);
      cub = null;
    };
    for (let i = i0; i < i1; i++) {
      const p = pts[i];
      if (p.y == null) continue;
      if (prev && p.x - prev.x > umbralHueco) { vaciar(); corte(prev, p); }
      prev = p;
      const k = Math.floor((p.x - x0) / ancho);
      if (!cub || cub.k !== k) { vaciar(); cub = { k, min: p, max: p }; }
      else { if (p.y < cub.min.y) cub.min = p; if (p.y > cub.max.y) cub.max = p; }
    }
    vaciar();
    return out;
  }

  /* ---------------- Interacción: punto más cercano por serie en X ---------------- */
  function cercanos(chart, x) {
    const res = [];
    if (!chart.$sdrt) return res;
    const tol = chart.$sdrt.tol;
    chart.data.datasets.forEach((ds, di) => {
      if (!chart.isDatasetVisible(di) || ds.$sinCursor) return;
      const d = ds.data;
      if (!d.length) return;
      const i = U.buscar(d, x, "x");
      let mejor = -1, dist = Infinity;
      for (const j of [i - 1, i]) {
        if (j < 0 || j >= d.length || d[j].y == null) continue;
        const dd = Math.abs(d[j].x - x);
        if (dd < dist) { dist = dd; mejor = j; }
      }
      if (mejor >= 0 && dist <= tol) {
        const el = chart.getDatasetMeta(di).data[mejor];
        if (el) res.push({ element: el, datasetIndex: di, index: mejor });
      }
    });
    return res;
  }

  let cuadroPendiente = false;
  function moverCursor(x) {
    cursorX = x;
    if (cuadroPendiente) return;
    cuadroPendiente = true;
    requestAnimationFrame(() => {
      cuadroPendiente = false;
      const xv = cursorX;
      for (const c of grupo) {
        if (!c.canvas || !c.canvas.isConnected || !c.$sdrt) continue;
        const act = xv == null ? [] : cercanos(c, xv);
        c.setActiveElements(act);
        if (act.length) c.tooltip.setActiveElements(act, { x: c.scales.x.getPixelForValue(xv), y: c.chartArea.top + 10 });
        else c.tooltip.setActiveElements([], { x: 0, y: 0 });
        c.draw();
      }
    });
  }

  /* ---------------- Plugins propios ---------------- */
  const pluginFondo = {
    id: "sdrtFondo",
    beforeDraw(c) {
      if (!c.$sdrt) return;
      const { ctx, width, height } = c;
      ctx.save(); ctx.fillStyle = c.$sdrt.pal.papel; ctx.fillRect(0, 0, width, height); ctx.restore();
    },
  };

  const pluginFranjas = {
    id: "sdrtFranjas",
    beforeDatasetsDraw(c) {
      const m = c.$sdrt;
      if (!m) return;
      const { ctx, chartArea: a, scales: { x } } = c;
      ctx.save();
      ctx.beginPath(); ctx.rect(a.left, a.top, a.right - a.left, a.bottom - a.top); ctx.clip();
      // fondo tenue de alerta
      if (m.opciones.franjas && m.tramos) {
        for (const tr of m.tramos) {
          if (tr.e < 1) continue;
          const x0 = x.getPixelForValue(tr.a), x1 = x.getPixelForValue(tr.b);
          if (x1 < a.left || x0 > a.right) continue;
          ctx.fillStyle = tr.e === 2 ? m.pal.alerta : m.pal.aviso;
          ctx.globalAlpha = tr.e === 2 ? 0.1 : 0.12;
          ctx.fillRect(x0, a.top, Math.max(1, x1 - x0), a.bottom - a.top);
        }
        ctx.globalAlpha = 1;
      }
      // franja verde del rango normal (detrás de todo)
      if (m.banda) {
        const ya = c.scales.y.getPixelForValue(m.banda.b), yb = c.scales.y.getPixelForValue(m.banda.a);
        const t = Math.max(a.top, Math.min(ya, yb)), b = Math.min(a.bottom, Math.max(ya, yb));
        if (b > t) { ctx.fillStyle = conAlfa(m.pal.bien, 0.08); ctx.fillRect(a.left, t, a.right - a.left, b - t); }
      }
      // huecos de transmisión
      for (const g of m.huecos || []) {
        const x0 = x.getPixelForValue(g.a), x1 = x.getPixelForValue(g.b);
        if (x1 < a.left || x0 > a.right) continue;
        ctx.fillStyle = m.pal.hueco;
        ctx.fillRect(x0, a.top, Math.max(2, x1 - x0), a.bottom - a.top);
      }
      // líneas de umbral
      for (const u of m.umbrales || []) {
        const y = c.scales.y.getPixelForValue(u.v);
        if (y < a.top || y > a.bottom) continue;
        ctx.strokeStyle = u.norma ? m.pal.norma : m.pal.tinta; ctx.globalAlpha = u.norma ? 0.75 : u.ref ? 0.6 : 0.28;
        ctx.lineWidth = u.norma ? 1.3 : 1; ctx.setLineDash(u.norma ? [8, 3, 2, 3] : u.ref ? [] : [4, 4]);
        ctx.beginPath(); ctx.moveTo(a.left, y); ctx.lineTo(a.right, y); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      ctx.restore();
    },
    afterDatasetsDraw(c) {
      const m = c.$sdrt;
      if (!m) return;
      const { ctx, chartArea: a } = c;
      // punto final de cada serie (el valor más reciente), con halo
      c.data.datasets.forEach((ds, di) => {
        if (!c.isDatasetVisible(di) || ds.$sinCursor || ds.borderDash) return;
        const pts = ds.data;
        let k = pts.length - 1;
        while (k >= 0 && pts[k].y == null) k--;
        if (k < 0) return;
        const px = c.scales.x.getPixelForValue(pts[k].x), py = c.scales.y.getPixelForValue(pts[k].y);
        if (px < a.left - 1 || px > a.right + 1 || py < a.top || py > a.bottom) return;
        ctx.save();
        ctx.fillStyle = conAlfa(ds.borderColor, 0.18); ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ds.borderColor; ctx.strokeStyle = m.pal.papel; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      });
    },
    afterDraw(c) {
      const m = c.$sdrt;
      if (!m) return;
      const { ctx, chartArea: a, scales: { x } } = c;
      // etiquetas de umbral FUERA del área de datos (a la derecha), sin tapar la línea ni el último punto
      if (m.umbrales && m.umbrales.length) {
        ctx.save();
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        const usados = [];
        for (const u of [...m.umbrales].sort((p, q) => (q.ref ? 1 : 0) - (p.ref ? 1 : 0))) {
          const y = c.scales.y.getPixelForValue(u.v);
          if (y < a.top - 1 || y > a.bottom + 1 || usados.some((q) => Math.abs(q - y) < 13)) continue;
          usados.push(y);
          ctx.font = `${u.ref ? 700 : 500} 10.5px ${m.fuente}`;
          ctx.fillStyle = u.norma ? m.pal.norma : u.ref ? m.pal.tinta : m.pal.tinta2;
          ctx.fillText(u.t, a.right + 6, y);
        }
        ctx.restore();
      }
      // franja escalonada de estado del nodo, bajo el eje
      if (m.tramos && m.tramos.length) {
        const yb = c.height - 3, alto = 14;
        ctx.save();
        ctx.font = `600 10.5px ${m.fuente}`; ctx.fillStyle = m.pal.tinta2; ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.fillText("Estado", a.left - 8, yb - alto / 2);
        ctx.fillStyle = m.pal.franjaFondo;
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(a.left, yb - alto, a.right - a.left, alto, 4); else ctx.rect(a.left, yb - alto, a.right - a.left, alto);
        ctx.fill(); ctx.clip();
        for (const tr of m.tramos) {
          let x0 = Math.max(a.left, x.getPixelForValue(tr.a)), x1 = Math.min(a.right, x.getPixelForValue(tr.b));
          if (x1 < a.left || x0 > a.right) continue;
          if (tr.e > 0 && x1 - x0 < 4) { const c0 = (x0 + x1) / 2; x0 = c0 - 2; x1 = c0 + 2; }
          const h = tr.e === 2 ? 14 : tr.e === 1 ? 10 : 5;
          ctx.fillStyle = tr.e === 2 ? m.pal.alerta : tr.e === 1 ? m.pal.aviso : m.pal.bien;
          ctx.fillRect(x0, yb - h, Math.max(1, x1 - x0), h);
        }
        ctx.restore();
      }
      // notas de campo: línea vertical con su marca arriba
      for (const n of m.notas || []) {
        const px = x.getPixelForValue(n.t);
        if (px < a.left || px > a.right) continue;
        ctx.save();
        ctx.strokeStyle = m.pal.norma; ctx.globalAlpha = 0.7; ctx.lineWidth = 1.2; ctx.setLineDash([2, 3]);
        ctx.beginPath(); ctx.moveTo(px, a.top + 8); ctx.lineTo(px, a.bottom); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = m.pal.norma;
        ctx.beginPath(); ctx.arc(px, a.top + 5, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.font = `700 8px ${m.fuente}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("N", px, a.top + 5.5);
        ctx.restore();
      }
      // cursor sincronizado
      if (cursorX != null) {
        const px = x.getPixelForValue(cursorX);
        if (px >= a.left && px <= a.right) {
          ctx.save(); ctx.strokeStyle = m.pal.tinta; ctx.globalAlpha = 0.4; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke(); ctx.restore();
        }
      }
    },
    afterEvent(c, args) {
      if (!c.$sdrt) return;
      const e = args.event;
      if (e.type === "mouseout") { moverCursor(null); return; }
      if (!["mousemove", "click", "touchstart", "touchmove"].includes(e.type)) return;
      const a = c.chartArea;
      if (e.x < a.left || e.x > a.right || e.y < a.top || e.y > a.bottom) { if (cursorX != null) moverCursor(null); return; }
      moverCursor(c.scales.x.getValueForPixel(e.x));
    },
  };

  /* ---------------- Formato de ejes y tooltip ---------------- */
  function etiquetaX(v, rango) {
    const d = new Date(v);
    if (rango <= 36 * 3600e3) return U.hora(v);
    if (rango <= 10 * 864e5) return d.getHours() === 0 && d.getMinutes() === 0 ? U.fechaCorta(v) : `${U.fechaCorta(v)} ${U.hora(v)}`;
    if (rango <= 200 * 864e5) return U.fechaCorta(v);
    return d.toLocaleDateString("es-MX", { month: "short", year: "2-digit" });
  }

  /* Marcas del eje X en instantes redondos (hora local) */
  const MIN = 60e3, HR = 3600e3, DIA = 864e5;
  const PASOS = [MIN, 2 * MIN, 5 * MIN, 10 * MIN, 15 * MIN, 30 * MIN, HR, 2 * HR, 3 * HR, 6 * HR, 12 * HR, DIA, 2 * DIA, 7 * DIA, 14 * DIA];
  function marcasTiempo(min, max, anchoPx) {
    const objetivo = Math.max(4, Math.floor(anchoPx / 85));
    const span = max - min;
    const out = [];
    const paso = PASOS.find((p) => span / p <= objetivo);
    if (paso) {
      if (paso < DIA) {
        const off = new Date(min).getTimezoneOffset() * MIN;
        for (let t = Math.ceil((min - off) / paso) * paso + off; t <= max; t += paso) out.push({ value: t });
      } else {
        const d = new Date(min); d.setHours(0, 0, 0, 0);
        if (d.getTime() < min) d.setDate(d.getDate() + 1);
        const nd = paso / DIA;
        if (nd === 7 || nd === 14) while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
        for (; d.getTime() <= max; d.setDate(d.getDate() + nd)) out.push({ value: d.getTime() });
      }
      return out;
    }
    const meses = [1, 2, 3, 6, 12].find((m) => span / (m * 30.4 * DIA) <= objetivo) || 12;
    const d = new Date(min); d.setDate(1); d.setHours(0, 0, 0, 0);
    if (d.getTime() < min) d.setMonth(d.getMonth() + 1);
    while (d.getMonth() % meses) d.setMonth(d.getMonth() + 1);
    for (; d.getTime() <= max; d.setMonth(d.getMonth() + meses)) out.push({ value: d.getTime() });
    return out;
  }

  function tramosEstado(filas, umbralHueco) {
    const out = [];
    let cur = null;
    for (const f of filas) {
      if (f.est == null) continue;
      if (cur && cur.e === f.est && f.t - cur.b <= umbralHueco) { cur.b = f.t; continue; }
      if (cur) { if (f.t - cur.b <= umbralHueco) cur.b = f.t; out.push(cur); }
      cur = { e: f.est, a: f.t, b: f.t };
    }
    if (cur) out.push(cur);
    return out;
  }

  /**
   * Crea una gráfica.
   * @param canvas  elemento <canvas>
   * @param def {k, unidad, dec, series:[{nombre, pts:[{x,y}], color, punteada, ancho}], huecos, filasEstado,
   *             umbrales:[{v,t,ref}], x0, x1, umbralHueco, sincronizar, tema, animar}
   */
  G.crear = function (canvas, def) {
    const pal = paleta(def.tema);
    const ancho = Math.max(300, canvas.parentElement ? canvas.parentElement.clientWidth : 800);
    const maxPts = Math.min(4000, Math.round(ancho * 2));
    const series = def.series.filter((s) => s.pts.length);
    const unaSerie = series.filter((s) => !s.punteada).length === 1;
    const datasets = series.map((s) => ({
      label: s.nombre,
      data: reducir(s.pts, def.x0, def.x1, maxPts, def.umbralHueco),
      $completa: s.pts,
      $sinCursor: !!s.sinCursor,
      borderColor: s.color === "serie2" ? pal.serie2 : s.color === "tinta" ? pal.tinta2 : pal.serie,
      backgroundColor: (() => {
        const col = s.color === "serie2" ? pal.serie2 : s.color === "tinta" ? pal.tinta2 : pal.serie;
        if (s.punteada || !unaSerie) return col;
        // degradado suave bajo la línea principal
        return (ctx) => {
          const a = ctx.chart.chartArea;
          if (!a) return conAlfa(col, 0.1);
          const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
          g.addColorStop(0, conAlfa(col, 0.2)); g.addColorStop(1, conAlfa(col, 0));
          return g;
        };
      })(),
      fill: !s.punteada && unaSerie ? "start" : false,
      borderWidth: s.ancho || 1.75,
      borderJoinStyle: "round", borderCapStyle: "round",
      borderDash: s.punteada ? [6, 4] : undefined,
      pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2, pointHoverBorderColor: pal.papel,
      pointHoverBackgroundColor: s.color === "serie2" ? pal.serie2 : s.color === "tinta" ? pal.tinta2 : pal.serie,
      pointHitRadius: 6, spanGaps: false, tension: 0, parsing: false, normalized: true,
      hidden: !!s.oculta,
    }));
    const tramos = def.filasEstado ? tramosEstado(def.filasEstado, def.umbralHueco) : null;
    const tieneLeyenda = series.length > 1;
    const fuente = U.cssVar("--fuente") || "system-ui";
    const rango = def.x1 - def.x0;

    const chart = new Chart(canvas, {
      type: "line",
      data: { datasets },
      plugins: [pluginFondo, pluginFranjas],
      options: {
        animation: def.animar === false ? false : { duration: 250 },
        maintainAspectRatio: false,
        responsive: def.responsive !== false,
        devicePixelRatio: def.dpr || window.devicePixelRatio,
        events: ["mousemove", "mouseout", "click", "touchstart", "touchmove"],
        hover: { mode: "sdrtX", intersect: false },
        interaction: { mode: "sdrtX", intersect: false },
        layout: { padding: { top: 4, bottom: tramos ? 18 : 0, right: (def.umbrales || []).length ? Math.min(78, 14 + 6 * Math.max(...def.umbrales.map((u) => String(u.t).length))) : 8 } },
        scales: {
          x: {
            type: "time", min: def.x0, max: def.x1,
            grid: { display: false }, border: { color: pal.eje },
            afterBuildTicks: (sc) => { sc.ticks = marcasTiempo(sc.min, sc.max, sc.width || ancho); },
            ticks: { color: pal.tinta2, font: { family: fuente, size: 11.5 }, maxRotation: 0, autoSkip: false, padding: 6,
              callback: function (v) { return etiquetaX(v, this.max - this.min || rango); } },
          },
          y: {
            grid: { color: pal.rejilla, drawTicks: false }, border: { display: false, dash: [3, 4] },
            suggestedMin: def.yMin, suggestedMax: def.yMax,
            afterFit: (sc) => { sc.width = 54; },
            ticks: { color: pal.tinta2, font: { family: fuente, size: 11.5 }, padding: 6, maxTicksLimit: 6,
              // decimales según la separación entre marcas: evita "50 50 50" en rangos pequeños
              callback: (v, i, t) => {
                const paso = t.length > 1 ? Math.abs(t[1].value - t[0].value) : 1;
                const dec = def.decEje ?? Math.max(0, Math.min(3, Math.ceil(-Math.log10(paso || 1) + 0.0001)));
                return U.fmt(v, dec);
              } },
          },
        },
        plugins: {
          legend: {
            // La leyenda va en la cabecera HTML de la tarjeta; aquí solo para la imagen del PDF.
            display: !!def.leyenda && tieneLeyenda, position: "top", align: "end",
            labels: { color: pal.tinta2, font: { family: fuente, size: 12.5 }, usePointStyle: true, pointStyle: "line", boxWidth: 22, padding: 12 },
          },
          tooltip: {
            enabled: true, backgroundColor: "rgba(7,29,22,.94)", titleColor: "#fff", bodyColor: "#d6f7e8",
            borderColor: "rgba(255,255,255,.08)", borderWidth: 1, cornerRadius: 10, padding: { x: 12, y: 10 },
            displayColors: true, usePointStyle: true, boxPadding: 6,
            titleFont: { family: fuente, size: 12.5, weight: "600" }, bodyFont: { family: fuente, size: 13 },
            caretSize: 0, yAlign: "top",
            callbacks: {
              title: (it) => (it.length ? `${U.fecha(it[0].raw.x)} · ${U.hora(it[0].raw.x, true)}` : ""),
              label: (it) => ` ${it.dataset.label}: ${U.fmt(it.raw.y, def.dec)}${def.unidad ? " " + def.unidad : ""}`,
              afterBody: (it) => {
                if (!it.length) return "";
                const x = it[0].raw.x, tol = (def.x1 - def.x0) / 120;
                const nota = (S.extras ? S.extras.notasEn(x - tol, x + tol, def.sistemas || [1, 2]) : [])[0];
                const txtNota = nota ? `Nota: ${nota.texto.length > 80 ? nota.texto.slice(0, 80) + "…" : nota.texto}` : "";
                if (!tramos) return txtNota;
                const tr = tramos.find((r) => x >= r.a && x <= r.b);
                return [tr ? `Estado del nodo: ${S.ESTADOS[tr.e].nombre}` : "", txtNota].filter(Boolean);
              },
            },
          },
          decimation: { enabled: false },
          zoom: def.sincronizar === false ? undefined : {
            limits: { x: { min: def.x0, max: def.x1, minRange: 60e3 } },
            // En pantallas solo táctiles se desactiva el paneo con un dedo para no bloquear el scroll vertical
            pan: { enabled: !window.SDRT_TACTIL && opciones.modoZoom === "pan", mode: "x", onPanComplete: ({ chart: c }) => alterarRango(c) },
            zoom: {
              wheel: { enabled: true, modifierKey: "ctrl" },
              pinch: { enabled: true },
              drag: { enabled: !window.SDRT_TACTIL && opciones.modoZoom === "caja", backgroundColor: "rgba(42,120,214,.12)", borderColor: pal.serie, borderWidth: 1 },
              mode: "x",
              onZoomComplete: ({ chart: c }) => alterarRango(c),
            },
          },
        },
      },
    });
    const notas = S.extras ? S.extras.notasEn(def.x0, def.x1, def.sistemas || [1, 2]) : [];
    chart.$sdrt = { notas, pal, tramos, banda: def.banda || null, fuente, huecos: def.huecos || [], umbrales: def.umbrales || [], opciones, x0: def.x0, x1: def.x1,
      umbralHueco: def.umbralHueco, maxPts, tol: Math.max(def.umbralHueco * 0.6, (rango / maxPts) * 3) };
    if (def.sincronizar !== false) grupo.push(chart);
    chart.update("none");
    return chart;
  };

  Chart.Interaction.modes.sdrtX = function (chart, e) {
    if (!chart.$sdrt) return [];
    const x = chart.scales.x.getValueForPixel(e.x);
    return cercanos(chart, x);
  };

  /* --- zoom/desplazamiento sincronizado + más detalle al acercarse --- */
  let sincronizando = false;
  function alterarRango(origen) {
    if (sincronizando) return;
    sincronizando = true;
    const { min, max } = origen.scales.x;
    for (const c of grupo) {
      if (c !== origen) { c.options.scales.x.min = min; c.options.scales.x.max = max; }
      redetallar(c, min, max);
      c.update("none");
    }
    sincronizando = false;
    if (G.alCambiarZoom) G.alCambiarZoom(min, max);
  }
  function redetallar(c, min, max) {
    const m = c.$sdrt;
    c.data.datasets.forEach((ds) => { ds.data = reducir(ds.$completa, min, max, m.maxPts, m.umbralHueco); });
    m.tol = Math.max(m.umbralHueco * 0.6, ((max - min) / m.maxPts) * 3);
  }

  G.restablecerZoom = function () {
    for (const c of grupo) {
      c.options.scales.x.min = c.$sdrt.x0; c.options.scales.x.max = c.$sdrt.x1;
      redetallar(c, c.$sdrt.x0, c.$sdrt.x1);
      c.update("none");
    }
    if (G.alCambiarZoom) G.alCambiarZoom(null, null);
  };
  G.zoomActual = function () {
    const c = grupo[0];
    if (!c) return null;
    const { min, max } = c.scales.x;
    return Math.abs(min - c.$sdrt.x0) > 1000 || Math.abs(max - c.$sdrt.x1) > 1000 ? { min, max } : null;
  };
  G.aplicarZoom = function (z) {
    if (!z) return;
    for (const c of grupo) { c.options.scales.x.min = z.min; c.options.scales.x.max = z.max; redetallar(c, z.min, z.max); c.update("none"); }
  };
  G.opciones = function (o) {
    Object.assign(opciones, o);
    for (const c of grupo) {
      const z = c.options.plugins.zoom;
      if (z) { z.pan.enabled = opciones.modoZoom === "pan"; z.zoom.drag.enabled = opciones.modoZoom === "caja"; }
      c.update("none");
    }
  };
  G.leerOpciones = () => ({ ...opciones });
  G.destruirTodas = function () {
    for (const c of grupo) try { c.destroy(); } catch (_) { /* nada */ }
    grupo = []; cursorX = null;
  };
  G.grupo = () => grupo;

  /** Imagen PNG de una gráfica en tema claro (para el PDF) */
  G.imagen = function (def, ancho = 1400, alto = 420) {
    const cont = document.createElement("div");
    cont.style.cssText = `position:fixed;left:-99999px;top:0;width:${ancho}px;height:${alto}px`;
    const cv = document.createElement("canvas");
    cv.width = ancho; cv.height = alto;
    cont.append(cv); document.body.append(cont);
    const c = G.crear(cv, { ...def, tema: "claro", animar: false, responsive: false, sincronizar: false, dpr: 1 });
    c.options.plugins.legend.display = def.series.filter((s) => s.pts.length).length > 1;
    c.options.scales.y.title = { display: !!def.unidad, text: def.unidad, color: "#35574a" };
    c.update("none");
    const url = c.toBase64Image("image/png", 1);
    c.destroy(); cont.remove();
    return url;
  };

  G.puntos = (filas, k) => {
    const out = [];
    for (const f of filas) if (f[k] != null) out.push({ x: f.t, y: f[k] });
    return out;
  };
})(window.SDRT);
