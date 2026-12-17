/* =========================================================================
   SDRT · Curvas de calibración por sensor (buffers / soluciones patrón)
   Alineado con firmware/Codigo_General_Maestro/Codigo_General_Maestro.ino:
     - pH (PH-4502C, GPIO 39)
     - Conductividad / CE (TDS DFRobot V1.0, GPIO 36)
     - Turbidez (TS-300B, GPIO 34)
     - Nivel ultrasónico (AJ-SR04M, TRIG 25 / ECHO 35)
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u || {};
  const h = U.h;
  const C = (S.curvas = {});
  const $ = (q) => (typeof document !== "undefined" ? document.querySelector(q) : null);
  const CLAVE = "sdrt2_curvas_cal";
  const MAX_JSON_BYTES = 2 * 1024 * 1024;

  const SENSORES = {
    ph: {
      id: "ph",
      nombre: "pH",
      modelo: "PH-4502C · GPIO 39 (divisor 10k/15k)",
      unidadY: "pH",
      decY: 2,
      decX: 3,
      modos: [
        { id: "voltaje", nombre: "Voltaje del sensor (V)", uX: "V", decX: 3, teorica: (x) => 7.0 + (2.5 - x) / 0.18, etqTeo: "Fórmula actual ESP32 (2.50 V / 0.18)" },
        { id: "lectura", nombre: "Lectura del ESP32 (pH)", uX: "pH", decX: 2, teorica: (x) => x, etqTeo: "Recta ideal 1:1 (y = x)" },
      ],
      buffers: [
        { etiqueta: "Buffer ácido", y: 4.00, x: "" },
        { etiqueta: "Buffer neutro", y: 7.00, x: "" },
        { etiqueta: "Buffer alcalino", y: 10.00, x: "" },
      ],
      ejemplo: [
        { etiqueta: "Buffer pH 4.00", y: 4.00, x: 3.04 },
        { etiqueta: "Buffer pH 7.00", y: 7.00, x: 2.50 },
        { etiqueta: "Buffer pH 10.00", y: 10.00, x: 1.96 },
      ],
      varVivo: "ph",
      rango: [0, 14],
      codigo: (m, b, modo) => modo === "voltaje"
        ? `// PH-4502C calibrado con buffers (en medirPH() usando voltajeSensor):\nfloat ph = (${m.toFixed(4)}f * voltajeSensor) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(ph, 0.0, 14.0);`
        : `// Corrección sobre lectura de pH en medirPH():\nfloat phCal = (${m.toFixed(4)}f * ph) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(phCal, 0.0, 14.0);`,
    },
    ce: {
      id: "ce",
      nombre: "Conductividad (CE)",
      modelo: "TDS DFRobot V1.0 · GPIO 36",
      unidadY: "µS/cm",
      decY: 1,
      decX: 3,
      modos: [
        { id: "voltaje", nombre: "Voltaje ADC (V)", uX: "V", decX: 3, teorica: (x) => x * (2000.0 / 2.3), etqTeo: "Fórmula actual ESP32 (V × 2000/2.3)" },
        { id: "lectura", nombre: "Lectura del ESP32 (µS/cm)", uX: "µS/cm", decX: 1, teorica: (x) => x, etqTeo: "Recta ideal 1:1 (y = x)" },
      ],
      buffers: [
        { etiqueta: "Agua destilada", y: 0, x: "" },
        { etiqueta: "Patrón 84 µS/cm", y: 84, x: "" },
        { etiqueta: "Patrón KCl 1413 µS/cm", y: 1413, x: "" },
        { etiqueta: "Patrón 2764 µS/cm", y: 2764, x: "" },
      ],
      ejemplo: [
        { etiqueta: "Agua destilada", y: 0, x: 0.01 },
        { etiqueta: "Patrón 84 µS/cm", y: 84, x: 0.095 },
        { etiqueta: "Patrón KCl 1413 µS/cm", y: 1413, x: 1.59 },
        { etiqueta: "Patrón 2764 µS/cm", y: 2764, x: 3.05 },
      ],
      varVivo: "ce",
      rango: [0, 5000],
      codigo: (m, b, modo) => modo === "voltaje"
        ? `// TDS DFRobot V1.0 calibrado con soluciones patrón (en medirEC() usando voltaje):\nfloat ec = (${m.toFixed(4)}f * voltaje) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(ec, 0.0, 2000.0);`
        : `// Corrección sobre lectura de CE en medirEC():\nfloat ecCal = (${m.toFixed(4)}f * ec) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(ecCal, 0.0, 2000.0);`,
    },
    turb: {
      id: "turb",
      nombre: "Turbidez",
      modelo: "TS-300B · GPIO 34 (divisor 10k/5.1k)",
      unidadY: "NTU",
      decY: 1,
      decX: 3,
      modos: [
        { id: "voltaje", nombre: "Voltaje pin GPIO 34 (V)", uX: "V", decX: 3, teorica: (x) => Math.max(0, Math.min(1000, (2.9 - x) * (1000.0 / 2.9))), etqTeo: "Fórmula actual ESP32 ((2.9 − V) × 1000/2.9)" },
        { id: "lectura", nombre: "Lectura del ESP32 (NTU)", uX: "NTU", decX: 1, teorica: (x) => x, etqTeo: "Recta ideal 1:1 (y = x)" },
      ],
      buffers: [
        { etiqueta: "Agua clara (0 NTU)", y: 0, x: "" },
        { etiqueta: "Patrón 20 NTU", y: 20, x: "" },
        { etiqueta: "Patrón 100 NTU", y: 100, x: "" },
        { etiqueta: "Patrón 400 NTU", y: 400, x: "" },
      ],
      ejemplo: [
        { etiqueta: "Agua clara (0 NTU)", y: 0, x: 2.88 },
        { etiqueta: "Patrón 20 NTU", y: 20, x: 2.81 },
        { etiqueta: "Patrón 100 NTU", y: 100, x: 2.58 },
        { etiqueta: "Patrón 400 NTU", y: 400, x: 1.72 },
      ],
      varVivo: "turb",
      rango: [0, 1000],
      codigo: (m, b, modo) => modo === "voltaje"
        ? `// TS-300B calibrado con patrones de turbidez (en medirTurbidez() usando voltaje):\nfloat ntu = (${m.toFixed(4)}f * voltaje) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(ntu, 0.0, 1000.0);`
        : `// Corrección sobre lectura de turbidez en medirTurbidez():\nfloat ntuCal = (${m.toFixed(4)}f * ntu) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn constrain(ntuCal, 0.0, 1000.0);`,
    },
    nivel: {
      id: "nivel",
      nombre: "Nivel del agua",
      modelo: "AJ-SR04M · TRIG 25 / ECHO 35 (divisor 10k/15k)",
      unidadY: "cm",
      decY: 1,
      decX: 1,
      modos: [
        { id: "lectura", nombre: "Nivel reportado por ESP32 (cm)", uX: "cm", decX: 1, teorica: (x) => x, etqTeo: "Recta ideal 1:1 (y = x)" },
        { id: "distancia", nombre: "Distancia medida al agua (cm)", uX: "cm", decX: 1, teorica: (x) => Math.max(0, 800 - x), etqTeo: "Fórmula actual ESP32 (800 − dist)" },
      ],
      buffers: [
        { etiqueta: "Referencia 50 cm", y: 50, x: "" },
        { etiqueta: "Referencia 100 cm", y: 100, x: "" },
        { etiqueta: "Referencia 200 cm", y: 200, x: "" },
        { etiqueta: "Referencia 400 cm", y: 400, x: "" },
      ],
      ejemplo: [
        { etiqueta: "Referencia 50 cm", y: 50, x: 49.2 },
        { etiqueta: "Referencia 100 cm", y: 100, x: 99.6 },
        { etiqueta: "Referencia 200 cm", y: 200, x: 201.1 },
        { etiqueta: "Referencia 400 cm", y: 400, x: 401.8 },
      ],
      varVivo: "nivel",
      rango: [0, 800],
      codigo: (m, b, modo) => modo === "distancia"
        ? `// AJ-SR04M calibrado desde distancia (en calcularNivel(distancia)):\nfloat nivel = (${m.toFixed(4)}f * distancia) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn max(0.0f, nivel);`
        : `// Corrección sobre nivel calculado en calcularNivel():\nfloat nivelCal = (${m.toFixed(4)}f * nivel) ${b >= 0 ? "+" : "-"} ${Math.abs(b).toFixed(4)}f;\nreturn max(0.0f, nivelCal);`,
    },
  };
  const ORDEN = ["ph", "ce", "turb", "nivel"];
  C.SENSORES = SENSORES;

  /* ======================= Matemática: mínimos cuadrados ======================= */
  /**
   * Ajusta y = m*x + b sobre pares [{x, y}] válidos.
   * Devuelve { m, b, r2, rmse, maxErr, n, xmin, xmax, residuos } o null si hay < 2 puntos válidos o varianza en X nula.
   */
  function regresionLineal(puntos) {
    const validos = [];
    for (let i = 0; i < (puntos || []).length; i++) {
      const p = puntos[i];
      const x = Number(p.x), y = Number(p.y);
      if (p.x !== "" && p.x != null && p.y !== "" && p.y != null && isFinite(x) && isFinite(y)) {
        validos.push({ i, x, y, etiqueta: p.etiqueta || "" });
      }
    }
    const n = validos.length;
    if (n < 2) return null;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    let xmin = Infinity, xmax = -Infinity;
    for (const p of validos) {
      sx += p.x; sy += p.y; sxx += p.x * p.x; sxy += p.x * p.y;
      if (p.x < xmin) xmin = p.x;
      if (p.x > xmax) xmax = p.x;
    }
    const den = n * sxx - sx * sx;
    if (Math.abs(den) < 1e-12) return null;
    const m = (n * sxy - sx * sy) / den;
    const b = (sy - m * sx) / n;
    const yBar = sy / n;
    let ssRes = 0, ssTot = 0, maxErr = 0;
    const residuos = validos.map((p) => {
      const pred = m * p.x + b;
      const err = pred - p.y;
      const errPct = Math.abs(p.y) > 1e-9 ? (100 * err) / p.y : null;
      ssRes += err * err;
      ssTot += (p.y - yBar) ** 2;
      if (Math.abs(err) > maxErr) maxErr = Math.abs(err);
      return { ...p, pred, err, errPct };
    });
    const r2 = ssTot < 1e-12 ? (ssRes < 1e-12 ? 1 : 0) : Math.max(0, 1 - ssRes / ssTot);
    const rmse = Math.sqrt(ssRes / n);
    return { m, b, r2, rmse, maxErr, n, xmin, xmax, residuos };
  }
  C.regresionLineal = regresionLineal;

  function calidadR2(r2) {
    if (r2 == null) return { clase: "sin", texto: "Sin puntos", e: -1 };
    if (r2 >= 0.99) return { clase: "ok", texto: "Excelente", e: 0 };
    if (r2 >= 0.95) return { clase: "pronto", texto: "Aceptable", e: 1 };
    return { clase: "mal", texto: "Revisar sensor/buffers", e: 2 };
  }
  C.calidadR2 = calidadR2;

  /* ======================= Estado y persistencia ======================= */
  function estadoDefecto() {
    const out = {};
    for (const k of ORDEN) {
      out[k] = {
        modo: SENSORES[k].modos[0].id,
        nota: "",
        puntos: SENSORES[k].buffers.map((p) => ({ ...p })),
      };
    }
    return out;
  }

  function cargarEstado() {
    const def = estadoDefecto();
    if (typeof localStorage === "undefined") return def;
    try {
      const raw = JSON.parse(localStorage.getItem(CLAVE) || "null");
      if (!raw || typeof raw !== "object") return def;
      for (const k of ORDEN) {
        const s = raw[k];
        if (!s || typeof s !== "object") continue;
        const modoOk = SENSORES[k].modos.some((m) => m.id === s.modo) ? s.modo : def[k].modo;
        const pts = Array.isArray(s.puntos) && s.puntos.length
          ? s.puntos.slice(0, 50).map((p) => ({
            etiqueta: String((p && p.etiqueta) || "").slice(0, 60),
            y: p && p.y !== "" && p.y != null && isFinite(Number(p.y)) ? Number(p.y) : "",
            x: p && p.x !== "" && p.x != null && isFinite(Number(p.x)) ? Number(p.x) : "",
          }))
          : def[k].puntos;
        def[k] = { modo: modoOk, nota: String(s.nota || "").slice(0, 200), puntos: pts };
      }
    } catch (_) { /* usar defecto */ }
    return def;
  }

  let estado = cargarEstado();
  let sensorActivo = "ph";
  let chartCurva = null;

  function guardarEstado() {
    try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch (_) { /* nada */ }
  }
  const modoActual = (k) => {
    const def = SENSORES[k];
    return def.modos.find((m) => m.id === estado[k].modo) || def.modos[0];
  };
  const fmt = (v, d = 2) => (U.fmt ? U.fmt(v, d) : Number(v).toFixed(d));

  /* ======================= Pintado de la interfaz ======================= */
  function pintarResumen4() {
    const cont = $("#curva-resumen4");
    if (!cont || !h) return;
    cont.replaceChildren(...ORDEN.map((k) => {
      const def = SENSORES[k], st = estado[k], reg = regresionLineal(st.puntos);
      const cal = calidadR2(reg ? reg.r2 : null);
      const eq = reg
        ? `y = ${fmt(reg.m, 3)}·x ${reg.b >= 0 ? "+" : "−"} ${fmt(Math.abs(reg.b), 3)}`
        : "Agrega al menos 2 buffers";
      return h("button", {
        type: "button",
        class: `curva-card ${cal.clase}${sensorActivo === k ? " activa" : ""}`,
        "aria-pressed": String(sensorActivo === k),
        onclick: () => { sensorActivo = k; pintarTodo(); },
      },
        h("div", { class: "curva-card-cab" },
          h("b", {}, def.nombre),
          h("span", { class: "chip chico" + (cal.e >= 0 ? " e" + cal.e : "") }, h("span", {}, reg ? `R² ${fmt(reg.r2, 4)}` : "Pendiente"))),
        h("span", { class: "curva-card-eq num" }, eq),
        h("small", { class: "curva-card-sub" }, reg ? `${reg.n} buffers · RMSE ${fmt(reg.rmse, def.decY)} ${def.unidadY}` : def.modelo));
    }));
  }

  function pintarTabla() {
    const tb = $("#curva-tbody");
    if (!tb || !h) return;
    const def = SENSORES[sensorActivo], st = estado[sensorActivo], md = modoActual(sensorActivo);
    const reg = regresionLineal(st.puntos);
    const mapRes = new Map((reg ? reg.residuos : []).map((r) => [r.i, r]));

    $("#curva-th-y").textContent = `Buffer / Patrón (${def.unidadY})`;
    $("#curva-th-x").textContent = `Medición del sensor (${md.uX})`;

    tb.replaceChildren(...st.puntos.map((p, idx) => {
      const res = mapRes.get(idx);
      const inpEtq = h("input", { type: "text", value: p.etiqueta || "", placeholder: "Ej. Buffer 7.00", maxlength: 60, "aria-label": `Nombre del punto ${idx + 1}` });
      const inpY = h("input", { type: "number", step: "any", value: p.y === "" ? "" : String(p.y), placeholder: def.unidadY, "aria-label": `Valor patrón ${idx + 1}` });
      const inpX = h("input", { type: "number", step: "any", value: p.x === "" ? "" : String(p.x), placeholder: md.uX, "aria-label": `Medición sensor ${idx + 1}` });
      inpEtq.addEventListener("input", () => { st.puntos[idx].etiqueta = inpEtq.value; guardarEstado(); });
      const alNum = () => {
        st.puntos[idx].y = inpY.value.trim() === "" ? "" : Number(inpY.value);
        st.puntos[idx].x = inpX.value.trim() === "" ? "" : Number(inpX.value);
        guardarEstado();
        actualizarAnalisisYGrafica();
      };
      inpY.addEventListener("input", alNum);
      inpX.addEventListener("input", alNum);

      const btnDel = h("button", {
        type: "button", class: "btn-ico", title: "Quitar punto", "aria-label": "Quitar punto", html: U.ic ? U.ic("borrar") : "×",
        onclick: () => { st.puntos.splice(idx, 1); guardarEstado(); pintarTodo(); },
      });
      const tdPred = h("td", { class: "num", "data-pred": idx }, res ? fmt(res.pred, def.decY) : "—");
      const tdErr = h("td", { class: "num", "data-err": idx },
        res ? `${res.err >= 0 ? "+" : "−"}${fmt(Math.abs(res.err), def.decY)}${res.errPct != null ? ` (${fmt(Math.abs(res.errPct), 1)}%)` : ""}` : "—");
      return h("tr", {},
        h("td", { class: "izq" }, inpEtq),
        h("td", {}, inpY),
        h("td", {}, inpX),
        tdPred,
        tdErr,
        h("td", {}, btnDel));
    }));
  }

  function actualizarCeldasResiduos(reg) {
    const def = SENSORES[sensorActivo];
    const mapRes = new Map((reg ? reg.residuos : []).map((r) => [r.i, r]));
    estado[sensorActivo].puntos.forEach((_, idx) => {
      const res = mapRes.get(idx);
      const pEl = $(`[data-pred="${idx}"]`), eEl = $(`[data-err="${idx}"]`);
      if (pEl) pEl.textContent = res ? fmt(res.pred, def.decY) : "—";
      if (eEl) eEl.textContent = res ? `${res.err >= 0 ? "+" : "−"}${fmt(Math.abs(res.err), def.decY)}${res.errPct != null ? ` (${fmt(Math.abs(res.errPct), 1)}%)` : ""}` : "—";
    });
  }

  function pintarGrafica(reg) {
    const canvas = $("#curva-canvas");
    if (!canvas) return;
    if (chartCurva) { chartCurva.destroy(); chartCurva = null; }
    if (!window.Chart) return;
    const def = SENSORES[sensorActivo], st = estado[sensorActivo], md = modoActual(sensorActivo);
    const pts = (reg ? reg.residuos : st.puntos.filter((p) => p.x !== "" && p.y !== "" && isFinite(Number(p.x)) && isFinite(Number(p.y))).map((p) => ({ x: Number(p.x), y: Number(p.y), etiqueta: p.etiqueta || "" })));

    const osc = document.documentElement.getAttribute("data-tema") === "oscuro";
    const tinta = osc ? "#e4f2eb" : "#071d16";
    const rejilla = osc ? "rgba(228,242,235,0.12)" : "#d2e6dc";
    const datasets = [];

    if (reg) {
      const span = Math.max((reg.xmax - reg.xmin) * 0.08, 0.05);
      const x0 = reg.xmin - span, x1 = reg.xmax + span;
      datasets.push({
        type: "line",
        label: `Curva calibrada: y = ${fmt(reg.m, 4)}x ${reg.b >= 0 ? "+" : "−"} ${fmt(Math.abs(reg.b), 4)} (R² = ${fmt(reg.r2, 4)})`,
        data: [{ x: x0, y: reg.m * x0 + reg.b }, { x: x1, y: reg.m * x1 + reg.b }],
        borderColor: "#174d38",
        backgroundColor: "#174d38",
        borderWidth: 2.4,
        pointRadius: 0,
        tension: 0,
      });
      if (typeof md.teorica === "function") {
        datasets.push({
          type: "line",
          label: md.etqTeo,
          data: [{ x: x0, y: md.teorica(x0) }, { x: x1, y: md.teorica(x1) }],
          borderColor: "#64748b",
          borderDash: [6, 4],
          borderWidth: 1.5,
          pointRadius: 0,
          tension: 0,
        });
      }
    }

    datasets.push({
      type: "scatter",
      label: "Buffers / patrones medidos",
      data: pts.map((p) => ({ x: p.x, y: p.y, etiqueta: p.etiqueta })),
      backgroundColor: "#0ea5e9",
      borderColor: "#ffffff",
      borderWidth: 2,
      pointRadius: 6,
      pointHoverRadius: 8,
    });

    const fondoBlanco = {
      id: "curvaFondo",
      beforeDraw(chart) {
        const { ctx, width, height } = chart;
        ctx.save();
        ctx.fillStyle = osc ? "#0c221b" : "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      },
    };

    chartCurva = new Chart(canvas, {
      type: "scatter",
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          x: {
            type: "linear",
            title: { display: true, text: md.nombre, color: tinta, font: { weight: "600" } },
            ticks: { color: tinta },
            grid: { color: rejilla },
          },
          y: {
            type: "linear",
            title: { display: true, text: `${def.nombre} real (${def.unidadY})`, color: tinta, font: { weight: "600" } },
            ticks: { color: tinta },
            grid: { color: rejilla },
          },
        },
        plugins: {
          legend: { position: "top", labels: { color: tinta, usePointStyle: true, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label(ctx) {
                const raw = ctx.raw || {};
                const etq = raw.etiqueta ? `${raw.etiqueta}: ` : "";
                return `${etq}X = ${fmt(raw.x, md.decX)} ${md.uX} → Y = ${fmt(raw.y, def.decY)} ${def.unidadY}`;
              },
            },
          },
        },
      },
      plugins: [fondoBlanco],
    });
  }

  function actualizarAnalisisYGrafica() {
    const def = SENSORES[sensorActivo], st = estado[sensorActivo], md = modoActual(sensorActivo);
    const reg = regresionLineal(st.puntos);
    actualizarCeldasResiduos(reg);
    pintarResumen4();
    pintarGrafica(reg);

    const panel = $("#curva-metricas");
    const pre = $("#curva-codigo");
    const btnPng = $("#curva-png");
    const btnCopiar = $("#curva-copiar-cod");
    if (btnPng) btnPng.disabled = !reg;
    if (btnCopiar) btnCopiar.disabled = !reg;

    if (!reg) {
      if (panel && h) panel.replaceChildren(h("p", { class: "nota" }, "Ingresa al menos 2 puntos con valor del buffer y medición del sensor (con lecturas distintas en X) para calcular la curva de calibración."));
      if (pre) pre.textContent = "// Ingresa al menos 2 buffers medidos para generar el código listo para Codigo_General_Maestro.ino";
      return;
    }
    const cal = calidadR2(reg.r2);
    if (panel && h) {
      panel.replaceChildren(
        h("div", { class: "curva-m" }, h("span", {}, "Ecuación calibrada"), h("b", { class: "num" }, `y = ${fmt(reg.m, 4)}·x ${reg.b >= 0 ? "+" : "−"} ${fmt(Math.abs(reg.b), 4)}`)),
        h("div", { class: "curva-m" }, h("span", {}, "Ajuste (R²)"), h("b", { class: "num" }, fmt(reg.r2, 5), " ", h("span", { class: "chip chico e" + cal.e }, h("span", {}, cal.texto)))),
        h("div", { class: "curva-m" }, h("span", {}, "Error RMSE / Máx."), h("b", { class: "num" }, `${fmt(reg.rmse, def.decY)} / ${fmt(reg.maxErr, def.decY)} ${def.unidadY}`)),
        h("div", { class: "curva-m" }, h("span", {}, "Puntos / Rango X"), h("b", { class: "num" }, `${reg.n} pts · ${fmt(reg.xmin, md.decX)}–${fmt(reg.xmax, md.decX)} ${md.uX}`)));
    }
    if (pre) pre.textContent = def.codigo(reg.m, reg.b, md.id);
  }

  function pintarTodo() {
    const def = SENSORES[sensorActivo], st = estado[sensorActivo];
    const tit = $("#curva-sensor-tit");
    if (tit) tit.textContent = `${def.nombre} · ${def.modelo}`;
    const selModo = $("#curva-modo");
    if (selModo && h) {
      selModo.replaceChildren(...def.modos.map((m) => h("option", { value: m.id, selected: m.id === st.modo }, m.nombre)));
    }
    const inpNota = $("#curva-nota");
    if (inpNota) inpNota.value = st.nota || "";
    pintarTabla();
    actualizarAnalisisYGrafica();
  }

  /* ======================= Acciones ======================= */
  function msg(txt, tipo = "") {
    const el = $("#curva-msg");
    if (!el) return;
    el.textContent = txt;
    el.className = "resultado " + tipo;
  }

  function usarLecturaActual() {
    const def = SENSORES[sensorActivo], st = estado[sensorActivo], md = modoActual(sensorActivo);
    if (md.id === "voltaje") {
      msg("El código puro del maestro envía a ThingSpeak el valor ya convertido (pH, µS/cm, NTU, cm). Cambia el eje X a «Lectura del ESP32» para rellenar desde ThingSpeak, o anota el voltaje del Monitor Serie.", "mal");
      return;
    }
    const E = S.app && S.app.estado;
    const A = E && E.analisis && E.analisis[2];
    const ult = A && A.ultimoCon ? A.ultimoCon(def.varVivo) : null;
    if (!ult || ult[def.varVivo] == null) {
      msg("No hay lecturas en vivo disponibles para este sensor.", "mal");
      return;
    }
    const val = Number(ult[def.varVivo].toFixed(md.decX));
    const vacio = st.puntos.find((p) => p.x === "" || p.x == null);
    if (vacio) vacio.x = val;
    else st.puntos.push({ etiqueta: `Buffer ${st.puntos.length + 1}`, y: "", x: val });
    guardarEstado();
    pintarTodo();
    msg(`Lectura actual cargada: ${fmt(val, md.decX)} ${md.uX}.`, "ok");
  }

  function descargarPng() {
    const canvas = $("#curva-canvas");
    if (!canvas) return;
    const url = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `Curva_Calibracion_${sensorActivo}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    msg(`Gráfica descargada: Curva_Calibracion_${sensorActivo}.png`, "ok");
  }

  async function descargarPdfCurvas() {
    if (!S.exportar || !S.exportar.LIB || !U.cargarScript) return;
    const conDatos = ORDEN.filter((k) => regresionLineal(estado[k].puntos));
    if (!conDatos.length) {
      msg("Calibra al menos un sensor (mínimo 2 puntos de buffer) antes de generar el PDF.", "mal");
      return;
    }
    msg("Generando PDF de curvas de calibración…");
    try {
      await U.cargarScript(S.exportar.LIB.jspdf);
      await U.cargarScript(S.exportar.LIB.autotable);
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: "mm", format: "letter" });
      const M = 16, W = doc.internal.pageSize.getWidth();
      let y = 18;
      doc.setFont("helvetica", "bold"); doc.setFontSize(15);
      doc.text("Curvas de Calibración · Sistema Multisensor ESP32", M, y); y += 6;
      doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
      doc.text(`Laguna de las Ilusiones · Generado: ${U.fecha ? U.fecha(Date.now()) : ""} ${U.hora ? U.hora(Date.now()) : ""}`, M, y); y += 8;

      const resumen = conDatos.map((k) => {
        const def = SENSORES[k], reg = regresionLineal(estado[k].puntos), cal = calidadR2(reg.r2);
        return [def.nombre, def.modelo, `y = ${fmt(reg.m, 4)}x ${reg.b >= 0 ? "+" : "-"} ${fmt(Math.abs(reg.b), 4)}`, fmt(reg.r2, 5), `${fmt(reg.rmse, def.decY)} ${def.unidadY}`, String(reg.n), cal.texto];
      });
      doc.autoTable({
        startY: y, margin: { left: M, right: M },
        headStyles: { fillColor: [23, 77, 56] },
        styles: { fontSize: 8 },
        head: [["Sensor", "Hardware", "Ecuación", "R²", "RMSE", "n", "Calidad"]],
        body: resumen,
      });
      y = doc.lastAutoTable.finalY + 8;

      for (const k of conDatos) {
        const def = SENSORES[k], st = estado[k], md = modoActual(k), reg = regresionLineal(st.puntos);
        if (y > 215) { doc.addPage(); y = 18; }
        doc.setFont("helvetica", "bold"); doc.setFontSize(11.5);
        doc.text(`${def.nombre} (${def.modelo})`, M, y); y += 5;
        doc.setFont("helvetica", "normal"); doc.setFontSize(9);
        doc.text(`Eje X: ${md.nombre} · Ecuación: y = ${fmt(reg.m, 4)}x ${reg.b >= 0 ? "+" : "-"} ${fmt(Math.abs(reg.b), 4)} · R² = ${fmt(reg.r2, 5)} · RMSE = ${fmt(reg.rmse, def.decY)} ${def.unidadY}`, M, y); y += 4;
        if (st.nota) { doc.text(`Nota: ${st.nota}`, M, y); y += 4; }
        doc.autoTable({
          startY: y, margin: { left: M, right: M },
          headStyles: { fillColor: [46, 125, 91] },
          styles: { fontSize: 8 },
          head: [["Buffer / Patrón", `Valor real (${def.unidadY})`, `Medición (${md.uX})`, `Curva (${def.unidadY})`, "Error"]],
          body: reg.residuos.map((r) => [
            r.etiqueta || "—",
            fmt(r.y, def.decY),
            fmt(r.x, md.decX),
            fmt(r.pred, def.decY),
            `${r.err >= 0 ? "+" : "-"}${fmt(Math.abs(r.err), def.decY)}${r.errPct != null ? ` (${fmt(Math.abs(r.errPct), 1)}%)` : ""}`,
          ]),
        });
        y = doc.lastAutoTable.finalY + 8;
      }
      U.descargar(U.nombreArchivo ? U.nombreArchivo("SDRT_curvas_calibracion") + ".pdf" : "SDRT_curvas_calibracion.pdf", doc.output("blob"), "application/pdf");
      msg("Reporte PDF de curvas descargado.", "ok");
    } catch (e) {
      msg(`No se pudo generar el PDF: ${e.message || e}`, "mal");
    }
  }

  function exportarJson() {
    const payload = JSON.stringify({ tipo: "sdrt-curvas-calibracion", version: 1, fecha: new Date().toISOString(), sensores: estado }, null, 2);
    if (U.descargar) U.descargar(U.nombreArchivo("SDRT_curvas_calibracion") + ".json", payload, "application/json");
    msg("Curvas exportadas en JSON.", "ok");
  }

  function importarJson(archivo) {
    if (!archivo || !/\.json$/i.test(archivo.name || "")) { msg("Seleccione un archivo .json.", "mal"); return; }
    if (archivo.size > MAX_JSON_BYTES) { msg("El archivo supera el límite permitido (2 MB).", "mal"); return; }
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(String(r.result || ""));
        if (!j || typeof j !== "object" || !j.sensores || typeof j.sensores !== "object") throw new Error("formato");
        for (const k of ORDEN) {
          const s = j.sensores[k];
          if (!s || typeof s !== "object" || !Array.isArray(s.puntos)) continue;
          const modoOk = SENSORES[k].modos.some((m) => m.id === s.modo) ? s.modo : SENSORES[k].modos[0].id;
          estado[k] = {
            modo: modoOk,
            nota: String(s.nota || "").replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E]/g, "").trim().slice(0, 200),
            puntos: s.puntos.slice(0, 50).map((p) => ({
              etiqueta: String((p && p.etiqueta) || "").replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E]/g, "").trim().slice(0, 60),
              y: p && p.y !== "" && p.y != null && isFinite(Number(p.y)) ? Number(p.y) : "",
              x: p && p.x !== "" && p.x != null && isFinite(Number(p.x)) ? Number(p.x) : "",
            })),
          };
        }
        guardarEstado();
        pintarTodo();
        msg("Curvas importadas correctamente.", "ok");
      } catch (_) {
        msg("El archivo no es un respaldo de curvas válido.", "mal");
      }
    };
    r.readAsText(archivo);
  }

  C.abrir = function (k) {
    if (k && SENSORES[k]) sensorActivo = k;
    const dlg = $("#dlg-curvas");
    if (!dlg) return;
    msg("");
    pintarTodo();
    if (!dlg.open) dlg.showModal();
  };

  function iniciar() {
    if (!$("#dlg-curvas")) return;
    const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
    on("#curva-modo", "change", (e) => {
      estado[sensorActivo].modo = e.target.value;
      guardarEstado();
      pintarTodo();
    });
    on("#curva-nota", "input", (e) => {
      estado[sensorActivo].nota = e.target.value.slice(0, 200);
      guardarEstado();
    });
    on("#curva-add", "click", () => {
      estado[sensorActivo].puntos.push({ etiqueta: `Buffer ${estado[sensorActivo].puntos.length + 1}`, y: "", x: "" });
      guardarEstado();
      pintarTodo();
    });
    on("#curva-std", "click", () => {
      estado[sensorActivo].puntos = SENSORES[sensorActivo].buffers.map((p) => ({ ...p }));
      guardarEstado();
      pintarTodo();
      msg("Buffers estándar cargados. Ingresa la medición del sensor en cada solución.", "ok");
    });
    on("#curva-ejemplo", "click", () => {
      estado[sensorActivo].modo = SENSORES[sensorActivo].modos[0].id;
      estado[sensorActivo].puntos = SENSORES[sensorActivo].ejemplo.map((p) => ({ ...p }));
      guardarEstado();
      pintarTodo();
      msg("Ejemplo cargado para visualizar la curva (sustituye con tus mediciones reales de laboratorio).", "ok");
    });
    on("#curva-vivo", "click", usarLecturaActual);
    on("#curva-png", "click", descargarPng);
    on("#curva-pdf", "click", descargarPdfCurvas);
    on("#curva-exp", "click", exportarJson);
    on("#curva-imp", "change", (e) => { if (e.target.files[0]) importarJson(e.target.files[0]); e.target.value = ""; });
    on("#curva-copiar-cod", "click", async () => {
      const pre = $("#curva-codigo");
      if (!pre || !pre.textContent) return;
      try {
        await navigator.clipboard.writeText(pre.textContent);
        msg("Código copiado al portapapeles para pegar en Codigo_General_Maestro.ino.", "ok");
      } catch (_) {
        msg("Selecciona el código y cópialo manualmente (Ctrl+C).", "mal");
      }
    });
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
    else iniciar();
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { SENSORES, regresionLineal, calidadR2 };
  }
})(window.SDRT = window.SDRT || {});
