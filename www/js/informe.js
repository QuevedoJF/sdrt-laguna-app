/* =========================================================================
   SDRT · Informe técnico en PDF (jsPDF + autoTable)
   Documento extenso tipo informe de laboratorio, pensado para una docente
   de Química: portada, índice, método, estadística completa por parámetro,
   histogramas, tendencia, excursiones, interpretación química, relaciones
   entre variables, comparación de sistemas, calidad de datos, conclusiones
   y anexos (glosario, eventos, todas las lecturas, configuración).
   ========================================================================= */
(function (S) {
  "use strict";
  const U = S.u;
  const I = (S.informe = {});

  /* ---------------- Texto compatible con las fuentes estándar del PDF ---------------- */
  const pt = (s) => String(s ?? "")
    .replace(/→/g, "->").replace(/↔/g, "<->").replace(/−/g, "-").replace(/≥/g, ">=").replace(/≤/g, "<=")
    .replace(/≈/g, "aprox.").replace(/[✓✔]/g, "").replace(/[–—]/g, "-").replace(/[“”]/g, '"').replace(/₂₅/g, "25")
    .replace(/⁺/g, "+").replace(/⁻/g, "-").replace(/²/g, "2").replace(/³/g, "3").replace(/√/g, "raíz de ")
    .replace(/[ΩΩ]/g, "Ohm").replace(/ρ/g, "r").replace(/[^\x09\x0a\x0d\x20-\xff]/g, "");

  const VERDE = [23, 77, 56], TINTA = [7, 29, 22], GRIS = [88, 122, 108], FILETE = [205, 224, 214], SUAVE = [243, 249, 246];
  const ROJO = [153, 27, 27], AMBAR = [146, 64, 14];
  const VARS = ["ce", "ph", "turb", "bat"];
  const NOMBRE = { ce: "Conductividad eléctrica", ph: "pH", turb: "Turbidez", bat: "Batería (2×18650)" };
  const nomMin = (k) => (k === "ph" ? "pH" : NOMBRE[k].toLowerCase());
  const ART = { ce: "La conductividad", ph: "El pH", turb: "La turbidez", bat: "La batería" };

  /* ======================= Estadística ======================= */
  const media = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  function percentil(ord, p) {
    if (!ord.length) return null;
    const i = (ord.length - 1) * p, b = Math.floor(i), r = i - b;
    return ord[b + 1] !== undefined ? ord[b] + r * (ord[b + 1] - ord[b]) : ord[b];
  }
  function descriptiva(vals) {
    const n = vals.length;
    if (!n) return null;
    const ord = [...vals].sort((a, b) => a - b);
    const m = media(vals);
    let s2 = 0, s3 = 0, s4 = 0;
    for (const v of vals) { const d = v - m; s2 += d * d; s3 += d * d * d; s4 += d * d * d * d; }
    const varz = n > 1 ? s2 / (n - 1) : 0, de = Math.sqrt(varz);
    const m2 = s2 / n;
    const asim = m2 > 0 ? (s3 / n) / Math.pow(m2, 1.5) : 0;
    const curt = m2 > 0 ? (s4 / n) / (m2 * m2) - 3 : 0;
    const ee = n > 0 ? de / Math.sqrt(n) : 0;
    const q1 = percentil(ord, 0.25), q3 = percentil(ord, 0.75);
    return {
      n, min: ord[0], max: ord[n - 1], rango: ord[n - 1] - ord[0], media: m, mediana: percentil(ord, 0.5),
      varz, de, cv: m ? Math.abs((100 * de) / m) : null, ee, ic: [m - 1.96 * ee, m + 1.96 * ee],
      p5: percentil(ord, 0.05), q1, q3, p95: percentil(ord, 0.95), iqr: q3 - q1, asim, curt,
    };
  }
  // Regresión lineal valor vs. tiempo (horas)
  function regresion(pts, k) {
    const n = pts.length;
    if (n < 3) return null;
    const t0 = pts[0].t;
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) { const x = (p.t - t0) / 3600e3, y = p[k]; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y; }
    const den = n * sxx - sx * sx;
    if (!den) return null;
    const b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
    const r = (n * sxy - sx * sy) / Math.sqrt(den * (n * syy - sy * sy) || 1);
    return { pendiente: b, intercepto: a, r2: r * r, horas: (pts[n - 1].t - t0) / 3600e3 };
  }
  function pearson(xs, ys) {
    const n = xs.length;
    if (n < 5) return null;
    const mx = media(xs), my = media(ys);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  }
  const fuerzaR = (r) => { const a = Math.abs(r); return a < 0.2 ? "muy débil o nula" : a < 0.4 ? "débil" : a < 0.6 ? "moderada" : a < 0.8 ? "fuerte" : "muy fuerte"; };

  /* ======================= Análisis por variable ======================= */
  function analizarVar(A, k, cfg) {
    const pts = A.F.filter((f) => S.esValida(f, k));   // sin lecturas anómalas
    if (!pts.length) return null;
    const vals = pts.map((f) => f[k]);
    const d = descriptiva(vals);
    let iMin = 0, iMax = 0;
    pts.forEach((f, i) => { if (f[k] < pts[iMin][k]) iMin = i; if (f[k] > pts[iMax][k]) iMax = i; });
    // estado de cada lectura según los umbrales del sistema
    const est = pts.map((f) => S.estadoVariable(k, f[k], A, cfg).e);
    const conUmbral = est.filter((e) => e >= 0).length, n1 = est.filter((e) => e === 1).length, n2 = est.filter((e) => e === 2).length;
    // excursiones: tramos seguidos fuera del rango normal
    const exc = [];
    let cur = null;
    pts.forEach((f, i) => {
      const e = est[i];
      if (e >= 1) {
        if (cur && f.t - cur.fin <= A.umbralHueco) { cur.fin = f.t; cur.n++; cur.peor = Math.max(cur.peor, e); if (Math.abs(f[k] - d.mediana) > Math.abs(cur.extremo - d.mediana)) cur.extremo = f[k]; }
        else { if (cur) exc.push(cur); cur = { ini: f.t, fin: f.t, n: 1, peor: e, extremo: f[k] }; }
      } else if (cur) { exc.push(cur); cur = null; }
    });
    if (cur) exc.push(cur);
    // valores atípicos (criterio de Tukey 1.5·IQR)
    const li = d.q1 - 1.5 * d.iqr, ls = d.q3 + 1.5 * d.iqr;
    const atip = d.iqr > 0 ? pts.filter((f) => f[k] < li || f[k] > ls) : [];
    // cambios bruscos entre lecturas consecutivas (> 5 desviaciones robustas de las diferencias)
    const difs = [];
    for (let i = 1; i < pts.length; i++) if (pts[i].t - pts[i - 1].t <= A.umbralHueco) difs.push({ t: pts[i].t, d: pts[i][k] - pts[i - 1][k], de: pts[i - 1][k], a: pts[i][k] });
    const absd = difs.map((x) => Math.abs(x.d)).sort((a, b) => a - b);
    const mad = percentil(absd, 0.5) || 0;
    const umbralSalto = Math.max(mad * 1.4826 * 5, d.de * 0.5, 1e-9);
    const saltos = difs.filter((x) => Math.abs(x.d) > umbralSalto).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    // inicio vs. final (10 % de las lecturas de cada extremo)
    const m = Math.max(3, Math.floor(pts.length * 0.1));
    const ini = media(vals.slice(0, m)), fin = media(vals.slice(-m));
    return { pts, vals, d, tMin: pts[iMin].t, tMax: pts[iMax].t, conUmbral, n1, n2, exc, atip, li, ls, saltos, umbralSalto, ini, fin, reg: regresion(pts, k) };
  }

  // Intervalos de la tabla temporal (máx. ~24 filas)
  function pasoIntervalo(span) {
    const P = [15 * 60e3, 30 * 60e3, 3600e3, 2 * 3600e3, 3 * 3600e3, 6 * 3600e3, 12 * 3600e3, 864e5, 7 * 864e5];
    return P.find((p) => span / p <= 24) || 30 * 864e5;
  }
  function intervalos(F, inicio, fin) {
    const paso = pasoIntervalo(fin - inicio);
    const off = new Date(inicio).getTimezoneOffset() * 60e3;
    let t0;
    if (paso < 864e5) t0 = Math.floor((inicio - off) / paso) * paso + off;
    else { const d = new Date(inicio); d.setHours(0, 0, 0, 0); t0 = d.getTime(); }
    const out = [];
    let j = 0;
    for (let t = t0; t < fin; t += paso) {
      const b = [];
      while (j < F.length && F[j].t < t + paso) { if (F[j].t >= t) b.push(F[j]); j++; }
      out.push({ t, t2: Math.min(t + paso, fin), filas: b });
    }
    return { paso, out };
  }

  /* ======================= Imágenes (histograma y dispersión) ======================= */
  function lienzo(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#ffffff"; x.fillRect(0, 0, w, h); return [c, x]; }
  const FUENTE_IMG = '"Segoe UI", Arial, sans-serif';
  function ejes(x, a, yMax, etqY) {
    x.strokeStyle = "#d2e6dc"; x.lineWidth = 1; x.fillStyle = "#35574a"; x.font = `15px ${FUENTE_IMG}`; x.textAlign = "right"; x.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const yy = a.b - ((a.b - a.t) * i) / 4;
      x.beginPath(); x.setLineDash([3, 4]); x.moveTo(a.l, yy); x.lineTo(a.r, yy); x.stroke(); x.setLineDash([]);
      x.fillText(etqY((yMax * i) / 4), a.l - 8, yy);
    }
  }
  function histograma(vals, dec, unidad, banda) {
    const W = 960, Hh = 380, [c, x] = lienzo(W, Hh);
    const a = { l: 70, r: W - 20, t: 20, b: Hh - 62 };
    const min = Math.min(...vals), max = Math.max(...vals);
    const k = Math.min(30, Math.max(6, Math.ceil(Math.log2(vals.length) + 1))); // Sturges
    const ancho = (max - min) / k || 1;
    const cuenta = new Array(k).fill(0);
    for (const v of vals) cuenta[Math.min(k - 1, Math.floor((v - min) / ancho))]++;
    const yMax = Math.max(...cuenta) * 1.1 || 1;
    ejes(x, a, yMax, (v) => Math.round(v));
    const px = (v) => a.l + ((v - min) / (max - min || 1)) * (a.r - a.l);
    if (banda) { const b0 = Math.max(a.l, px(banda.a)), b1 = Math.min(a.r, px(banda.b)); if (b1 > b0) { x.fillStyle = "rgba(16,185,129,.10)"; x.fillRect(b0, a.t, b1 - b0, a.b - a.t); } }
    const bw = (a.r - a.l) / k;
    cuenta.forEach((n, i) => {
      const h = ((a.b - a.t) * n) / yMax;
      x.fillStyle = "#2e7d5b"; x.fillRect(a.l + i * bw + 1.5, a.b - h, bw - 3, h);
    });
    // media
    const m = media(vals), xm = px(m);
    x.strokeStyle = "#071d16"; x.lineWidth = 2; x.setLineDash([6, 4]); x.beginPath(); x.moveTo(xm, a.t); x.lineTo(xm, a.b); x.stroke(); x.setLineDash([]);
    x.fillStyle = "#071d16"; x.font = `600 15px ${FUENTE_IMG}`; x.textAlign = xm > a.r - 120 ? "right" : "left";
    x.fillText(`media ${U.fmt(m, dec)}`, xm + (xm > a.r - 120 ? -6 : 6), a.t + 10);
    // eje x
    x.strokeStyle = "#b2d2c3"; x.beginPath(); x.moveTo(a.l, a.b); x.lineTo(a.r, a.b); x.stroke();
    x.fillStyle = "#35574a"; x.font = `15px ${FUENTE_IMG}`; x.textAlign = "center"; x.textBaseline = "top";
    for (let i = 0; i <= 5; i++) { const v = min + ((max - min) * i) / 5; x.fillText(U.fmt(v, dec), a.l + ((a.r - a.l) * i) / 5, a.b + 8); }
    x.fillText(`Valor${unidad ? " (" + unidad + ")" : ""}`, (a.l + a.r) / 2, a.b + 34);
    x.save(); x.translate(18, (a.t + a.b) / 2); x.rotate(-Math.PI / 2); x.textAlign = "center"; x.fillText("Número de lecturas", 0, 0); x.restore();
    return { img: c.toDataURL("image/png"), k, ancho, min, cuenta };
  }
  function dispersion(xs, ys, nx, ny, dx, dy) {
    const W = 960, Hh = 420, [c, x] = lienzo(W, Hh);
    const a = { l: 80, r: W - 20, t: 20, b: Hh - 62 };
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const px = (v) => a.l + ((v - x0) / (x1 - x0 || 1)) * (a.r - a.l), py = (v) => a.b - ((v - y0) / (y1 - y0 || 1)) * (a.b - a.t);
    x.strokeStyle = "#d2e6dc"; x.setLineDash([3, 4]);
    x.fillStyle = "#35574a"; x.font = `15px ${FUENTE_IMG}`;
    for (let i = 0; i <= 4; i++) {
      const yy = a.t + ((a.b - a.t) * i) / 4; x.beginPath(); x.moveTo(a.l, yy); x.lineTo(a.r, yy); x.stroke();
      x.textAlign = "right"; x.textBaseline = "middle"; x.fillText(U.fmt(y1 - ((y1 - y0) * i) / 4, dy), a.l - 8, yy);
      const xx = a.l + ((a.r - a.l) * i) / 4; x.textAlign = "center"; x.textBaseline = "top"; x.fillText(U.fmt(x0 + ((x1 - x0) * i) / 4, dx), xx, a.b + 8);
    }
    x.setLineDash([]);
    x.fillStyle = "rgba(46,125,91,.35)";
    const paso = Math.max(1, Math.floor(xs.length / 3000));
    for (let i = 0; i < xs.length; i += paso) { x.beginPath(); x.arc(px(xs[i]), py(ys[i]), 2.6, 0, Math.PI * 2); x.fill(); }
    // recta de mínimos cuadrados
    const mx = media(xs), my = media(ys);
    let sxy = 0, sxx = 0; for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
    if (sxx) { const b = sxy / sxx, a0 = my - b * mx; x.strokeStyle = "#071d16"; x.lineWidth = 2; x.beginPath(); x.moveTo(px(x0), py(a0 + b * x0)); x.lineTo(px(x1), py(a0 + b * x1)); x.stroke(); }
    x.fillStyle = "#35574a"; x.textAlign = "center"; x.textBaseline = "top"; x.fillText(nx, (a.l + a.r) / 2, a.b + 34);
    x.save(); x.translate(18, (a.t + a.b) / 2); x.rotate(-Math.PI / 2); x.fillText(ny, 0, 0); x.restore();
    return c.toDataURL("image/png");
  }

  /* ======================= Textos de fundamento ======================= */
  const FUNDAMENTO = {
    ce: [
      "La conductividad eléctrica (CE) es la capacidad de una solución para conducir la corriente eléctrica. En el agua, la corriente la transportan los iones disueltos (por ejemplo Na+, K+, Ca2+, Mg2+, Cl-, SO4 2-, HCO3-), por lo que la CE es una medida indirecta de la concentración total de sales disueltas. El agua pura tiene una CE muy baja (aprox. 0.055 µS/cm a 25 °C), y cada ion aporta según su carga, su concentración y su conductividad molar iónica.",
      "La CE depende fuertemente de la temperatura: al calentarse el agua disminuye su viscosidad y los iones se mueven con mayor facilidad, de modo que la CE aumenta aproximadamente 2 % por cada grado Celsius. Por eso los valores se refieren a 25 °C (CE25) cuando se quiere comparar mediciones hechas a temperaturas distintas.",
      "A partir de la CE pueden estimarse otras magnitudes: los sólidos disueltos totales (SDT aprox. k × CE, con k entre 0.55 y 0.75 según la composición iónica) y la fuerza iónica de la solución (I aprox. 1.6 × 10^-5 × CE, relación empírica de Russell, con I en mol/L y CE en µS/cm).",
    ],
    ph: [
      "El pH se define como el logaritmo negativo de la actividad de los iones hidrógeno: pH = -log a(H+), que en soluciones diluidas se aproxima a -log[H+]. Como es una escala logarítmica, una diferencia de una unidad de pH equivale a un cambio de diez veces en la concentración de H+.",
      "En el agua se cumple el equilibrio de autoionización H2O <-> H+ + OH-, con Kw = [H+][OH-] = 1.0 × 10^-14 a 25 °C; por lo tanto pH + pOH = 14 a esa temperatura. En cuerpos de agua naturales el pH está regulado principalmente por el sistema de carbonatos (CO2 / HCO3- / CO3 2-), que actúa como amortiguador.",
      "La actividad biológica modifica el pH a lo largo del día: la fotosíntesis consume CO2 y tiende a elevarlo durante las horas de luz, mientras que la respiración y la descomposición de materia orgánica liberan CO2 y tienden a bajarlo, sobre todo de noche. Valores entre 6.5 y 8.5 se consideran habituales y adecuados para la vida acuática.",
    ],
    turb: [
      "La turbidez es la pérdida de transparencia del agua causada por partículas en suspensión (arcillas, limos, materia orgánica, microorganismos y algas). Estas partículas dispersan y absorben la luz.",
      "El sensor óptico TS-300B emite luz y estima la turbidez en unidades NTU (0 a 1000 NTU): valores más altos indican agua más turbia. El sistema marca alerta a partir de 75 NTU y estado crítico a partir de 100 NTU.",
    ],
    bat: [
      "El nodo se alimenta de forma autónoma mediante dos baterías de ion-litio 18650 en serie (2S: 6.0 V descargadas a 8.4 V completamente cargadas) reguladas a 5.0 V mediante un convertidor Buck LM2596.",
      "El voltaje del paquete se mide en el pin GPIO 35 del ESP32 a través de un divisor resistivo de factor 3 (R1 = 20 kΩ, R2 = 10 kΩ, máximo 2.80 V en el ADC) y se convierte a porcentaje usando la curva de descarga Li-ion 2S. Se marca alerta con ≤ 20 % y estado crítico con ≤ 10 % para recargar a tiempo sin dañar las celdas.",
    ],
  };
  const METODO = [
    ["Conductividad eléctrica", "Sensor de conductividad TDS Meter V1.0 de DFRobot conectado al ADC del ESP32", "Mide el voltaje proporcional a los sólidos disueltos y estima la conductividad eléctrica en µS/cm (rango 0–2000 µS/cm).", "µS/cm"],
    ["pH", "Electrodo combinado de vidrio con módulo acondicionador PH-4502C", "La membrana de vidrio genera un potencial proporcional al pH (rango 0–14).", "unidades de pH"],
    ["Turbidez", "Sensor óptico TS-300B (emisor y fotodetector)", "Mide la atenuación de luz en el agua y la convierte a NTU (0–1000 NTU); valores más altos indican mayor turbidez.", "NTU"],
    ["Batería (2×18650)", "Divisor resistivo 20 kΩ / 10 kΩ en GPIO 35 + Buck LM2596", "Mide el voltaje del paquete 2S 18650 (6.0–8.4 V) reducido a ≤ 2.80 V en el ADC y calcula la carga restante (%).", "% / V"],
    ["Temperatura del agua", "Termómetro (registro manual)", "Se usa para corregir la CE a 25 °C con un coeficiente lineal.", "°C"],
  ];
  const GLOSARIO = [
    ["Media (promedio)", "Suma de todos los valores dividida entre el número de lecturas."],
    ["Mediana", "Valor central de los datos ordenados; no se ve afectada por valores extremos."],
    ["Desviación estándar (DE)", "Medida de la dispersión de los datos alrededor de la media, en las mismas unidades de la variable."],
    ["Varianza", "Cuadrado de la desviación estándar."],
    ["Coeficiente de variación (CV)", "DE expresada como porcentaje de la media; permite comparar la variabilidad de magnitudes distintas."],
    ["Error estándar de la media (EE)", "DE dividida entre la raíz de n; estima la incertidumbre de la media."],
    ["Intervalo de confianza 95 %", "Intervalo que, con 95 % de confianza, contiene a la media verdadera (media ± 1.96·EE). Supone lecturas independientes."],
    ["Percentil (P5, P95)", "Valor por debajo del cual queda ese porcentaje de las lecturas."],
    ["Cuartiles (Q1, Q3) e IQR", "Percentiles 25 y 75; el rango intercuartílico IQR = Q3 - Q1 contiene el 50 % central de los datos."],
    ["Asimetría", "Indica si la distribución tiene una cola más larga hacia valores altos (positiva) o bajos (negativa). Cerca de 0: simétrica."],
    ["Curtosis (exceso)", "Indica si la distribución es más puntiaguda (positiva) o más plana (negativa) que una distribución normal."],
    ["Valor atípico", "Lectura fuera del intervalo [Q1 - 1.5·IQR, Q3 + 1.5·IQR] (criterio de Tukey)."],
    ["Pendiente de tendencia", "Cambio promedio por hora obtenido por regresión lineal de mínimos cuadrados."],
    ["Coeficiente de determinación (R²)", "Fracción de la variación explicada por la tendencia lineal (0 a 1)."],
    ["Coeficiente de correlación de Pearson (r)", "Mide la relación lineal entre dos variables (-1 a 1). No implica causalidad."],
    ["Excursión", "Periodo continuo en que una variable estuvo fuera de su rango normal."],
    ["Lectura anómala", "Lectura que no representa al agua: valor imposible (sensor fuera del agua, seco o desconectado) o pico aislado. Se conserva en los datos, pero no se usa en la estadística."],
    ["Filtro de Hampel", "Método para detectar picos aislados: compara cada lectura con la mediana de sus vecinas y la marca si se aparta más de 3 desviaciones robustas."],
    ["MAD", "Desviación absoluta mediana: mediana de las distancias de cada dato a la mediana. 1.4826·MAD estima la desviación estándar sin dejarse afectar por valores extremos."],
    ["Episodio de falla de sensor", "Cuatro o más lecturas imposibles seguidas de un mismo parámetro."],
    ["n efectivo", "Número de lecturas independientes equivalente cuando las lecturas están autocorrelacionadas: n·(1 - ρ1)/(1 + ρ1)."],
    ["Prueba t de Welch", "Prueba para comparar dos medias sin suponer varianzas iguales; p* < 0.05 indica diferencia significativa."],
    ["Temporadas (Tabasco)", "Secas: marzo a mayo; lluvias: junio a octubre; nortes: noviembre a febrero."],
    ["Conductividad eléctrica (CE)", "Capacidad del agua para conducir corriente, proporcional a los iones disueltos (µS/cm)."],
    ["CE25", "Conductividad corregida a la temperatura de referencia de 25 °C."],
    ["SDT", "Sólidos disueltos totales: masa de sustancias disueltas por litro (mg/L)."],
    ["Fuerza iónica (I)", "I = 1/2 · suma de (ci · zi^2), donde ci es la concentración molar de cada ion y zi su carga; mide la concentración total de carga iónica en solución (mol/L)."],
    ["pH / pOH", "pH = -log[H+]; pOH = -log[OH-]; a 25 °C pH + pOH = 14."],
    ["Kw", "Producto iónico del agua, 1.0 × 10^-14 a 25 °C."],
    ["NTU", "Unidad nefelométrica de turbidez, obtenida con calibración por formazina."],
    ["RSSI", "Intensidad de la señal WiFi recibida por el equipo (dBm); valores más cercanos a 0 indican mejor señal."],
    ["Cobertura", "Porcentaje de lecturas recibidas respecto de las esperadas (una cada 16 s)."],
  ];

  /* ======================= Generación del documento ======================= */
  I.pdf = async function (ctx, opciones, ayudas) {
    const { observaciones = "", graficas = true, alertas = true, devolver = false } = opciones || {};
    const { LIB, NOMBRE_MODO, resumenSistema, pctEstado } = ayudas;
    await U.cargarScript(LIB.jspdf);
    await U.cargarScript(LIB.autotable);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "mm", format: "letter", orientation: "portrait", compress: true });
    if (U.firma() !== 0x3d6f24d5) throw new Error("Registro interno del sistema alterado: no se puede generar el informe.");
    const AUT = U.autoria();
    const AUTORES = [...AUT.autores, ...(S.COLABORADORES || [])];
    doc.setProperties({ title: `Informe técnico de monitoreo · ${S.PROYECTO}`, subject: S.TITULO, author: AUTORES.join(", "), creator: `${S.TITULO} · ${AUT.proyecto}` });
    const W = 215.9, HP = 279.4, M = 20, ANCHO = W - 2 * M, LIMITE = HP - 22;
    const cfg = ctx.cfg, r0 = ctx.rango;
    const finReal = Math.min(r0.fin, Date.now());
    const mismoDia = new Date(r0.inicio).toDateString() === new Date(finReal).toDateString();
    const periodoTxt = mismoDia ? `${U.fecha(r0.inicio)}, de ${U.hora(r0.inicio)} a ${U.hora(finReal)} h` : `del ${U.fechaHora(r0.inicio)} al ${U.fechaHora(finReal)}`;
    const nomS = (s) => cfg.canales[s].nombre || `Sistema ${s}`;
    const varios = ctx.sistemas.length > 1;
    const H = (t) => (mismoDia ? U.hora(t, true) : `${U.fechaCorta(t)} ${U.hora(t, true)}`);
    const Hc = (t) => (mismoDia ? U.hora(t) : `${U.fechaCorta(t)} ${U.hora(t)}`);
    let y = 0;
    const indice = [];
    let nSec = 0, nSub = 0, nSub3 = 0, nFig = 0, nTab = 0, anexo = false, letraAnexo = 64;

    /* ---- maquetación ---- */
    const nueva = () => { doc.addPage(); y = 22; };
    const asegurar = (h) => { if (y + h > LIMITE) nueva(); };
    const fuente = (f, est, tam, col = TINTA) => { doc.setFont(f, est); doc.setFontSize(tam); doc.setTextColor(...col); };
    function seccion(texto, { pagina = false } = {}) {
      nSub = 0; nSub3 = 0;
      if (pagina) nueva(); else { asegurar(24); y += 4; }
      const num = anexo ? `Anexo ${String.fromCharCode(++letraAnexo)}.` : `${++nSec}.`;
      fuente("times", "bold", 14, VERDE);
      doc.text(pt(`${num} ${texto}`), M, y);
      doc.setDrawColor(...VERDE); doc.setLineWidth(0.35); doc.line(M, y + 1.8, W - M, y + 1.8);
      indice.push({ nivel: 1, texto: `${num} ${texto}`, pag: doc.getNumberOfPages(), y });
      y += 8.5;
    }
    function subseccion(texto) {
      nSub++; nSub3 = 0;
      asegurar(18); y += 2;
      const num = anexo ? `${String.fromCharCode(letraAnexo)}.${nSub}` : `${nSec}.${nSub}`;
      fuente("times", "bold", 12, TINTA);
      doc.text(pt(`${num} ${texto}`), M, y);
      indice.push({ nivel: 2, texto: `${num} ${texto}`, pag: doc.getNumberOfPages(), y });
      y += 6;
    }
    function apartado(texto) {
      nSub3++;
      asegurar(14); y += 1;
      fuente("times", "bolditalic", 10.8, VERDE);
      doc.text(pt(`${nSec}.${nSub}.${nSub3} ${texto}`), M, y);
      y += 5.2;
    }
    function parrafo(texto, { tam = 10.5, estilo = "normal", col = TINTA, sangria = 0, despues = 2.4 } = {}) {
      if (!texto) return;
      fuente("times", estilo, tam, col);
      const lineas = doc.splitTextToSize(pt(texto), ANCHO - sangria);
      const alto = tam * 0.47;
      for (const l of lineas) { asegurar(alto); doc.text(l, M + sangria, y); y += alto; }
      y += despues;
    }
    function vinetas(items, tam = 10.5) {
      for (const it of items) {
        fuente("times", "normal", tam, TINTA);
        const lineas = doc.splitTextToSize(pt(it), ANCHO - 6), alto = tam * 0.47;
        asegurar(alto * Math.min(2, lineas.length));
        doc.setFillColor(...VERDE); doc.circle(M + 1.6, y - 1.3, 0.65, "F");
        for (const l of lineas) { asegurar(alto); doc.text(l, M + 5, y); y += alto; }
        y += 1.3;
      }
      y += 1.5;
    }
    function leyenda(tipo, texto) {
      fuente("times", "italic", 9, GRIS);
      const n = tipo === "Figura" ? ++nFig : ++nTab;
      const ls = doc.splitTextToSize(pt(`${tipo} ${n}. ${texto}`), ANCHO);
      for (const l of ls) { asegurar(4.2); doc.text(l, M, y); y += 4.2; }
      y += 3;
    }
    const base = {
      margin: { left: M, right: M, bottom: 24 }, theme: "plain",
      styles: { font: "helvetica", fontSize: 8.6, cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 }, textColor: TINTA, lineColor: FILETE, lineWidth: 0, overflow: "linebreak" },
      headStyles: { font: "helvetica", fontStyle: "bold", textColor: VERDE, fillColor: false, lineWidth: { bottom: 0.4 }, lineColor: VERDE },
      bodyStyles: { lineWidth: { bottom: 0.15 } },
      alternateRowStyles: { fillColor: SUAVE },
    };
    function tabla(op, titulo) {
      const filas = (op.body || []).length;
      if (titulo) { asegurar(16 + Math.min(filas, 6) * 6.5); leyenda("Tabla", titulo); y -= 1.5; }
      else if (filas <= 12) asegurar(10 + filas * 6.8);
      const der = new Set(Object.entries(op.columnStyles || {}).filter(([, v]) => v.halign === "right").map(([i]) => +i));
      const previo = op.didParseCell;
      doc.autoTable({ ...base, startY: y, ...op, styles: { ...base.styles, ...(op.styles || {}) },
        didParseCell: (c) => { if (c.section === "head" && der.has(c.column.index)) c.cell.styles.halign = "right"; if (previo) previo(c); } });
      y = doc.lastAutoTable.finalY + 6;
    }
    const der = (...idx) => Object.fromEntries(idx.map((i) => [i, { halign: "right" }]));
    function imagen(url, alto, pie) {
      asegurar(alto + 12);
      doc.setDrawColor(...FILETE); doc.setLineWidth(0.2); doc.rect(M, y, ANCHO, alto);
      doc.addImage(url, "PNG", M + 0.3, y + 0.3, ANCHO - 0.6, alto - 0.6, undefined, "FAST");
      y += alto + 3.5;
      leyenda("Figura", pie);
    }

    /* ---- datos de trabajo ---- */
    const sistemas = ctx.sistemas.filter((s) => ctx.analisis[s] && ctx.analisis[s].F.length);
    const R = {}; // R[s][k] = análisis de la variable
    for (const s of sistemas) { R[s] = {}; for (const k of VARS) if (ctx.analisis[s].presentes[k]) R[s][k] = analizarVar(ctx.analisis[s], k, cfg); }
    const eventos = ctx.sistemas.flatMap((s) => (ctx.analisis[s] ? ctx.analisis[s].eventos : [])).sort((a, b) => a.t - b.t);
    const lineasEv = S.tablas && S.tablas.agrupar ? S.tablas.agrupar([...eventos].reverse()).reverse() : eventos.map((e) => ({ t: e.t, e }));
    const causaTxt = (c) => String(c || "").toLowerCase().replace(/\bce25\b/g, "CE25").replace(/\bce\b/g, "CE").replace(/\bph\b/g, "pH").trim();
    const sisTxt = (s) => (varios ? ` (${nomS(s)})` : "");
    const defsG = graficas && !S.sinGraficas ? ctx.defsGraficas() : [];
    const temps = sistemas.flatMap((s) => (S.temps ? S.temps.lista(s) : [])).filter((r) => r.t >= r0.inicio - 12 * 3600e3 && r.t <= finReal);

    /* ======================= PORTADA ======================= */
    y = 48;
    fuente("helvetica", "bold", 9, GRIS);
    doc.text(pt("INFORME TÉCNICO"), W / 2, y, { align: "center", charSpace: 1.2 });
    y += 12;
    fuente("times", "bold", 24, TINTA);
    doc.text(pt("Monitoreo de calidad del agua"), W / 2, y, { align: "center" });
    y += 11;
    fuente("times", "normal", 18, VERDE);
    doc.text(pt(S.PROYECTO), W / 2, y, { align: "center" });
    y += 10;
    doc.setDrawColor(...TINTA); doc.setLineWidth(0.5); doc.line(W / 2 - 30, y, W / 2 + 30, y);
    y += 12;
    fuente("times", "italic", 12.5, GRIS);
    doc.text(pt(`Periodo analizado: ${periodoTxt}`), W / 2, y, { align: "center" });
    y += 7;
    doc.text(pt(`Duración: ${U.duracion(finReal - r0.inicio)} · ${NOMBRE_MODO[ctx.modo]}`), W / 2, y, { align: "center" });
    y += 18;
    doc.autoTable({
      ...base, startY: y, margin: { left: M + 18, right: M + 18 },
      body: [
        ["Sitio", S.PROYECTO],
        ["Equipo", ctx.sistemas.map((s) => `${nomS(s)} (canal ThingSpeak ${cfg.canales[s].id})`).join("\n")],
        ["Parámetros", [...new Set(sistemas.flatMap((s) => Object.keys(R[s])))].map((k) => NOMBRE[k]).join(", ") || "—"],
        ["Lecturas analizadas", ctx.sistemas.map((s) => `${(ctx.analisis[s] ? ctx.analisis[s].recibidos : 0).toLocaleString("es-MX")}${varios ? " (" + nomS(s) + ")" : ""}`).join("\n")],
        ["Fecha de elaboración", U.fechaHora(Date.now())],
      ].map((f) => f.map(pt)),
      showHead: false, alternateRowStyles: {}, styles: { ...base.styles, fontSize: 10 },
      columnStyles: { 0: { cellWidth: 48, fontStyle: "bold", textColor: GRIS } },
    });
    y = doc.lastAutoTable.finalY + 14;
    if (ctx.demo) {
      doc.setFillColor(254, 242, 242); doc.setDrawColor(239, 68, 68); doc.setLineWidth(0.3);
      doc.rect(M + 18, y, ANCHO - 36, 11, "FD");
      fuente("helvetica", "bold", 9, ROJO);
      doc.text(pt("DATOS DE EJEMPLO: generados por el sistema para pruebas; no son mediciones reales."), W / 2, y + 6.8, { align: "center" });
    }
    fuente("times", "normal", 10, GRIS);
    doc.text(pt("Elaboró: ______________________________"), M + 18, HP - 48);
    doc.text(pt("Revisó: ______________________________"), M + 18, HP - 38);
    { // crédito discreto
      fuente("helvetica", "normal", 6.5, [160, 180, 170]);
      doc.text(pt(`${AUT.proyecto} · ${AUT.autores.join(" · ")}${(S.COLABORADORES || []).length ? " · Mejoras: " + S.COLABORADORES.join(", ") : ""}`), W / 2, HP - 12, { align: "center" });
    }

    /* ======================= 1. INTRODUCCIÓN ======================= */
    seccion("Introducción y objetivo", { pagina: true });
    parrafo(`Este informe documenta el comportamiento de la calidad del agua de la ${S.PROYECTO} durante el periodo ${periodoTxt}, a partir de las lecturas que el sistema de monitoreo en tiempo real (Nodo SDRT) envió a la plataforma ThingSpeak.`);
    parrafo("El objetivo es describir con detalle qué ocurrió con cada parámetro medido —sus valores típicos, extremos, variabilidad y tendencia—, identificar los momentos en que se salió de los rangos normales, interpretar los resultados desde el punto de vista químico y evaluar la confiabilidad de los datos (continuidad de la transmisión y funcionamiento del equipo).");
    parrafo("El documento está organizado así: primero se describe el método de medición; después se presenta un resumen de lo observado; incluido el resumen por semana y la comparación entre temporadas del año; luego se analiza cada parámetro por separado (estadística descriptiva, distribución, evolución en el tiempo, excursiones, valores atípicos, control de calidad de las lecturas e interpretación química); a continuación se estudian las relaciones entre variables y, si aplica, la comparación entre los dos equipos; finalmente se evalúa la calidad de los datos, el mantenimiento y los cambios en los sensores, y se presentan conclusiones. Los anexos contienen un glosario, el registro completo de eventos y todas las lecturas.");

    function dibujarMapaLagunaPdf(nodo) {
      if (typeof document === "undefined") return null;
      const cv = document.createElement("canvas");
      cv.width = 920; cv.height = 420;
      const g = cv.getContext("2d");
      if (!g) return null;
      const minLat = 17.999, maxLat = 18.019, minLng = -92.943, maxLng = -92.918;
      const px = (lng) => 56 + ((lng - minLng) / (maxLng - minLng)) * (cv.width - 96);
      const py = (lat) => (cv.height - 46) - ((lat - minLat) / (maxLat - minLat)) * (cv.height - 76);

      // Fondo y cuadrícula geográfica
      g.fillStyle = "#f4faf7"; g.fillRect(0, 0, cv.width, cv.height);
      g.strokeStyle = "#d5e7de"; g.lineWidth = 1;
      g.font = "12px sans-serif"; g.fillStyle = "#4d6b5e";
      for (let lat = 18.000; lat <= 18.0181; lat += 0.004) {
        const y = py(lat);
        g.beginPath(); g.moveTo(56, y); g.lineTo(cv.width - 40, y); g.stroke();
        g.fillText(`${lat.toFixed(3)}°N`, 6, y + 4);
      }
      for (let lng = -92.940; lng <= -92.919; lng += 0.005) {
        const x = px(lng);
        g.beginPath(); g.moveTo(x, 30); g.lineTo(x, cv.height - 46); g.stroke();
        g.fillText(`${Math.abs(lng).toFixed(3)}°O`, x - 22, cv.height - 24);
      }

      // Silueta esquemática del espejo de agua de la Laguna de las Ilusiones
      const poli = [
        [18.0014, -92.9362], [18.0038, -92.9378], [18.0072, -92.9395], [18.0102, -92.9392],
        [18.0106, -92.9355], [18.0082, -92.9332], [18.0124, -92.9295], [18.0168, -92.9248],
        [18.0162, -92.9212], [18.0122, -92.9230], [18.0092, -92.9265], [18.0060, -92.9278],
        [18.0030, -92.9288], [18.0012, -92.9318],
      ];
      g.beginPath();
      poli.forEach(([la, lo], i) => (i ? g.lineTo(px(lo), py(la)) : g.moveTo(px(lo), py(la))));
      g.closePath();
      g.fillStyle = "rgba(46, 125, 91, 0.22)"; g.fill();
      g.strokeStyle = "#174d38"; g.lineWidth = 2; g.stroke();

      // Puntos de referencia
      const pois = (S.mapa && S.mapa.PUNTOS_LAGUNA) || [
        { nombre: "Parque Tomás Garrido", lat: 18.0029, lng: -92.9316 },
        { nombre: "Mirador de las Águilas", lat: 18.0020, lng: -92.9344 },
        { nombre: "Museo La Venta", lat: 18.0017, lng: -92.9355 },
        { nombre: "Vaso Cencali", lat: 18.0086, lng: -92.9383 },
        { nombre: "Vaso Bonanza (ITVH)", lat: 18.0152, lng: -92.9225 },
      ];
      g.font = "12px sans-serif";
      for (const p of pois) {
        const x = px(p.lng), y = py(p.lat);
        g.fillStyle = "#174d38"; g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#1e3a2f";
        if (/La Venta/i.test(p.nombre)) {
          g.textAlign = "right"; g.fillText(p.nombre, x - 8, y + 4); g.textAlign = "left";
        } else if (/Mirador/i.test(p.nombre)) {
          g.fillText(p.nombre, x + 8, y - 4);
        } else {
          g.fillText(p.nombre, x + 8, y + 4);
        }
      }

      // Marcador del Nodo SDRT
      const nx = Math.max(66, Math.min(cv.width - 50, px(nodo.lng)));
      const ny = Math.max(40, Math.min(cv.height - 56, py(nodo.lat)));
      g.fillStyle = "rgba(220, 38, 38, 0.2)"; g.beginPath(); g.arc(nx, ny, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#dc2626"; g.beginPath(); g.arc(nx, ny, 7, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#ffffff"; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = "#0b211a"; g.font = "bold 13px sans-serif";
      g.fillText(`Nodo SDRT (${nodo.lat.toFixed(5)}°N, ${Math.abs(nodo.lng).toFixed(5)}°O)`, Math.min(nx + 12, cv.width - 280), ny - 10);

      // Rosa de los vientos simple (Norte)
      g.fillStyle = "#174d38"; g.font = "bold 13px sans-serif";
      g.fillText("N ↑", cv.width - 66, 24);
      g.fillStyle = "#35574a"; g.font = "11px sans-serif";
      g.fillText("Reserva Ecológica Laguna de las Ilusiones · Villahermosa, Tabasco", 56, 20);
      return cv.toDataURL("image/png");
    }

    /* ======================= 2. MÉTODO ======================= */
    seccion("Sitio, equipo y método de medición");
    subseccion("Ubicación geográfica (GPS) del sitio");
    const nodoGps = (() => {
      const g = U.leer ? U.leer("sdrt2_mapa_nodo", null) : null;
      if (g && isFinite(+g.lat) && isFinite(+g.lng)) return { lat: +g.lat, lng: +g.lng, origen: g.origen || "GPS guardado" };
      return { lat: 18.0065, lng: -92.9308, origen: "Laguna de las Ilusiones (referencia)" };
    })();
    tabla({
      head: [["Dato geográfico", "Valor"]],
      body: [
        ["Sitio de monitoreo", "Reserva Ecológica Laguna de las Ilusiones, Villahermosa, Tabasco"],
        ["Coordenadas del Nodo SDRT", `${nodoGps.lat.toFixed(5)}° N, ${Math.abs(nodoGps.lng).toFixed(5)}° O (${nodoGps.origen})`],
        ["Enlace Google Maps", `https://maps.google.com/?q=${nodoGps.lat.toFixed(6)},${nodoGps.lng.toFixed(6)}`],
      ].map((f) => f.map(pt)),
      columnStyles: { 0: { cellWidth: 50, fontStyle: "bold" } },
    }, "Ubicación GPS registrada para el Nodo SDRT.");
    const imgMapa = dibujarMapaLagunaPdf(nodoGps);
    if (imgMapa) {
      imagen(imgMapa, 68, `Ubicación geográfica del Nodo SDRT (${nodoGps.lat.toFixed(5)}° N, ${Math.abs(nodoGps.lng).toFixed(5)}° O) y sectores principales de la Laguna de las Ilusiones.`);
    }

    subseccion("Sistema de medición");
    parrafo(`Cada equipo (nodo) está basado en un microcontrolador ESP32 que lee sus sensores, calcula un estado de alerta (Normal, Alerta o Crítico) y envía los datos por WiFi a ThingSpeak cada ${cfg.intervaloS} segundos. En el periodo se analizaron ${ctx.sistemas.map((s) => nomS(s)).join(" y ")}.`);
    tabla({
      head: [["Parámetro", "Sensor", "Principio de medición", "Unidad"]],
      body: METODO.map((f) => f.map(pt)),
      columnStyles: { 0: { cellWidth: 30, fontStyle: "bold" }, 1: { cellWidth: 42 }, 3: { cellWidth: 24 } },
      styles: { valign: "top", fontSize: 8.3 },
    }, "Sensores y principio de medición de cada parámetro.");
    subseccion("Tratamiento de los datos");
    vinetas([
      `Resolución temporal usada en este informe: ${NOMBRE_MODO[ctx.modo]}.`,
      "Se consideran interrupciones los lapsos en los que no llegó ninguna lectura durante más del triple del intervalo esperado; en esos lapsos las gráficas se cortan y no se interpolan valores.",
      `La referencia de CE es la mediana de las primeras lecturas válidas (valor habitual del sitio). Si no hay suficientes lecturas se usa ${cfg.ce.refFija} µS/cm.`,
      `La CE se corrige a 25 °C con CE25 = CE / [1 + ${cfg.temp.alfa / 100}·(T - 25)], usando la temperatura del agua medida con termómetro (vigente ${cfg.temp.vigenciaH} h).`,
      "Control de calidad: se excluyen de las estadísticas las lecturas imposibles (CE menor a " + cfg.ce.minValida + " µS/cm, pH fuera de 1 a 13, turbidez fuera de 0 a 1000 NTU), que indican sensor fuera del agua, seco o desconectado, y, con lecturas crudas, los picos aislados detectados con el filtro de Hampel (lectura que se aparta de la mediana de sus 7 vecinas de cada lado más de 3 desviaciones robustas, 1.4826·MAD). Un cambio real que se sostiene no se excluye. Las lecturas excluidas se conservan en el anexo de lecturas.",
      "Las estadísticas se calculan sobre todas las lecturas válidas del periodo. El intervalo de confianza de la media supone lecturas independientes; como las lecturas consecutivas están correlacionadas, debe tomarse como una estimación optimista.",
    ]);
    subseccion("Criterios de clasificación");
    tabla({
      head: [["Parámetro", "Normal", "Alerta", "Crítico"]],
      body: [
        ["CE", `Dentro de ±${cfg.ce.amarillo} % de la referencia`, `Entre ±${cfg.ce.amarillo} % y ±${cfg.ce.rojo} %`, `Más de ±${cfg.ce.rojo} %`],
        ["pH", `${cfg.ph.verdeMin} a ${cfg.ph.verdeMax}`, `${cfg.ph.amarilloMin}-${cfg.ph.verdeMin} o ${cfg.ph.verdeMax}-${cfg.ph.amarilloMax}`, `< ${cfg.ph.amarilloMin} o > ${cfg.ph.amarilloMax}`],
        ["Turbidez", `< ${cfg.turb.amarillo} NTU`, `${cfg.turb.amarillo} a ${cfg.turb.rojo} NTU`, `≥ ${cfg.turb.rojo} NTU`],
        ["Batería (2×18650)", `> ${cfg.bat.amarillo} %`, `${cfg.bat.rojo} a ${cfg.bat.amarillo} %`, `≤ ${cfg.bat.rojo} % (recargar)`],
      ].map((f) => f.map(pt)),
      columnStyles: { 0: { cellWidth: 26, fontStyle: "bold" } },
    }, "Rangos usados para clasificar cada lectura.");

    /* ======================= 3. RESUMEN ======================= */
    seccion("Resumen de resultados");
    for (const s of ctx.sistemas) {
      const A = ctx.analisis[s];
      if (!A || !A.F.length) { parrafo(`${nomS(s)}: no se recibieron lecturas en el periodo.`); continue; }
      const pe = A.porEstado, pN = pctEstado(pe, 0);
      const fr = [];
      fr.push(`${varios ? `En ${nomS(s)} se` : "Se"} registraron ${A.recibidos.toLocaleString("es-MX")} lecturas${A.pct != null ? ` (${U.fmt(A.pct, 1)} % de las esperadas)` : ""}.`);
      if (pN != null) fr.push(pN >= 99.5 ? "El equipo reportó condiciones normales durante todo el periodo." : `El equipo reportó condiciones normales el ${U.fmt(pN, 1)} % del tiempo, alerta el ${U.fmt(pctEstado(pe, 1), 1)} % y estado crítico el ${U.fmt(pctEstado(pe, 2), 1)} %.`);
      for (const k of VARS) {
        const r = R[s][k]; if (!r) continue;
        const v = S.VARS[k], u = v.unidad ? " " + v.unidad : "";
        const tend = Math.abs(r.fin - r.ini) <= Math.max(r.d.de * 0.5, Math.abs(r.d.media) * 0.01) ? "sin tendencia apreciable" : r.fin > r.ini ? "con tendencia al alza" : "con tendencia a la baja";
        fr.push(`${ART[k]} promedió ${U.fmt(r.d.media, v.dec)}${u} (de ${U.fmt(r.d.min, v.dec)} a ${U.fmt(r.d.max, v.dec)}${u}), ${tend}.`);
      }
      parrafo(fr.join(" "));
    }
    const filasSem = [];
    for (const s of sistemas) for (const k of VARS) {
      const r = R[s][k]; if (!r) continue;
      const v = S.VARS[k];
      const pFuera = r.conUmbral ? (100 * (r.n1 + r.n2)) / r.conUmbral : null;
      const tend = Math.abs(r.fin - r.ini) <= Math.max(r.d.de * 0.5, Math.abs(r.d.media) * 0.01) ? "Estable" : r.fin > r.ini ? "Al alza" : "A la baja";
      filasSem.push([...(varios ? [nomS(s)] : []), NOMBRE[k], `${U.fmt(r.d.media, v.dec)} ${v.unidad}`, `${U.fmt(r.d.min, v.dec)} - ${U.fmt(r.d.max, v.dec)}`, tend, pFuera == null ? "Sin criterio" : pFuera === 0 ? "Siempre normal" : `${U.fmt(pFuera, 1)} % fuera de rango`]);
    }
    if (filasSem.length) tabla({
      head: [[...(varios ? ["Equipo"] : []), "Parámetro", "Promedio", "Intervalo", "Tendencia", "Condición"]],
      body: filasSem.map((f) => f.map(pt)),
      didParseCell: (c) => { if (c.section === "body" && /fuera de rango/.test(String(c.cell.raw))) { c.cell.styles.textColor = AMBAR; c.cell.styles.fontStyle = "bold"; } },
    }, "Resumen por parámetro.");
    // hechos relevantes
    const hechos = [];
    for (const l of lineasEv.filter((l) => l.grupo).slice(0, 6)) {
      const pri = l.evs[l.evs.length - 1], ult = l.evs[0];
      const causa = (/Causa: (.+)$/.exec(ult.detalle || "") || [])[1];
      hechos.push(`Entre ${Hc(pri.t)} y ${Hc(ult.t)} el estado cambió ${l.evs.length} veces entre Normal y ${S.ESTADOS[Math.max(...l.evs.map((e) => e.nivel))].nombre}${sisTxt(ult.sistema)}${causa ? ` (causa reportada: ${causaTxt(causa)})` : ""}; la variable estuvo oscilando alrededor del límite de alerta.`);
    }
    for (const s of sistemas) for (const k of VARS) {
      const r = R[s][k]; if (!r) continue;
      const larga = [...r.exc].sort((a, b) => b.fin - b.ini - (a.fin - a.ini))[0];
      if (larga) hechos.push(`${ART[k]}${sisTxt(s)} estuvo fuera del rango normal ${r.exc.length} ${r.exc.length === 1 ? "vez" : "veces"}; la más larga fue de ${Hc(larga.ini)} a ${Hc(larga.fin)} (${U.duracion(larga.fin - larga.ini || A0(s))}).`);
      if (r.saltos.length) hechos.push(`Se detectaron ${r.saltos.length} cambios bruscos en ${nomMin(k)}${sisTxt(s)}; el mayor fue a las ${H(r.saltos[0].t)} (${r.saltos[0].d > 0 ? "+" : ""}${U.fmt(r.saltos[0].d, S.VARS[k].dec)} ${S.VARS[k].unidad}).`);
    }
    const cortes = eventos.filter((e) => e.tipo === "corte" || e.tipo === "wifi"), reinicios = eventos.filter((e) => e.tipo === "reinicio");
    if (cortes.length) hechos.push(`Hubo ${cortes.length} ${cortes.length === 1 ? "interrupción" : "interrupciones"} en la transmisión (${U.duracion(cortes.reduce((x, e) => x + (e.dur || 0), 0))} en total sin datos).`);
    if (reinicios.length) hechos.push(`El equipo se reinició ${reinicios.length} ${reinicios.length === 1 ? "vez" : "veces"}.`);
    for (const s of sistemas) {
      const an = ctx.analisis[s].anomalas || {};
      for (const [k, x] of Object.entries(an)) {
        const fallas = x.rachas.filter((r) => r.n >= 4);
        if (fallas.length) hechos.push(`El sensor de ${nomMin(k)}${sisTxt(s)} dio lecturas imposibles en ${fallas.length} ${fallas.length === 1 ? "ocasión" : "ocasiones"} (posible falla de sensor); la primera a las ${H(fallas[0].ini)}.`);
      }
      for (const m of ctx.analisis[s].mantenimiento || []) hechos.push(`${Hc(m.t)}: ${m.titulo.toLowerCase().replace(/^./, (c) => c.toUpperCase())}${sisTxt(s)}. ${m.detalle}`);
    }
    subseccion("Hechos relevantes del periodo");
    if (hechos.length) vinetas(hechos); else parrafo("No se registraron excursiones fuera de rango, cambios bruscos, interrupciones ni reinicios.", { estilo: "italic", col: GRIS });
    function A0(s) { return ctx.analisis[s].pasoMs || cfg.intervaloS * 1000; }

    // Resumen por semana (lunes a domingo): el mismo que el nodo envía por Telegram cada lunes
    subseccion("Resumen por semana");
    {
      const lunes = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
      const semanas = [];
      for (let a = lunes(r0.inicio); a < finReal; ) { const d = new Date(a); d.setDate(d.getDate() + 7); semanas.push([a, d.getTime()]); a = d.getTime(); }
      if (finReal - r0.inicio < 7 * 864e5) parrafo(`El periodo dura ${U.duracion(finReal - r0.inicio)}, menos de una semana; el resumen corresponde a ${semanas.length === 1 ? "una semana parcial" : "semanas parciales"}.`, { tam: 10, col: GRIS });
      else parrafo("Promedio, mínimo y máximo de cada parámetro por semana (lunes a domingo), sin lecturas anómalas, con el porcentaje de lecturas de pH fuera de 6.5 a 8.5 (intervalo de la NOM-127-SSA1-2021) y la distribución del estado del equipo. Es el mismo resumen que el nodo envía por Telegram cada lunes.", { tam: 10, col: GRIS });
      for (const s of sistemas) {
        const A = ctx.analisis[s], F = A.F, filasW = [];
        for (const [a, b] of semanas) {
          const fs = F.filter((f) => f.t >= Math.max(a, r0.inicio) && f.t < Math.min(b, finReal + 1));
          const etq = `${U.fechaCorta(Math.max(a, r0.inicio))} - ${U.fechaCorta(Math.min(b - 1, finReal))}`;
          const est = fs.filter((f) => f.est != null), pe = (e) => (est.length ? `${U.fmt((100 * est.filter((f) => f.est === e).length) / est.length, 1)} %` : "—");
          let primera = true;
          for (const k of VARS) {
            if (!R[s][k]) continue;
            const v = S.VARS[k], vals = fs.filter((f) => S.esValida(f, k)).map((f) => f[k]), anom = fs.filter((f) => f[k] != null && !S.esValida(f, k)).length;
            const dd = vals.length ? descriptiva(vals) : null;
            const fuera = k === "ph" && vals.length ? `${U.fmt((100 * vals.filter((x) => x < 6.5 || x > 8.5).length) / vals.length, 1)} %` : "—";
            filasW.push([primera ? etq : "", NOMBRE[k], vals.length.toLocaleString("es-MX"), dd ? U.fmt(dd.media, v.dec) : "sin datos", dd ? U.fmt(dd.min, v.dec) : "", dd ? U.fmt(dd.max, v.dec) : "", anom ? anom.toLocaleString("es-MX") : "0", fuera, primera ? `${pe(0)} / ${pe(1)} / ${pe(2)}` : ""]);
            primera = false;
          }
        }
        if (filasW.length) tabla({
          head: [["Semana", "Parámetro", "n", "Promedio", "Mín.", "Máx.", "Anómalas", "pH fuera de norma", "Normal / Alerta / Crítico"]],
          body: filasW.map((f) => f.map(pt)),
          columnStyles: { ...der(2, 3, 4, 5, 6, 7), 0: { cellWidth: 24, fontStyle: "bold" } },
          styles: { fontSize: 7.8, valign: "top" },
        }, `Resumen semanal${sisTxt(s)}.`);
      }
    }

    // Comparación entre temporadas (secas, lluvias, nortes) presentes en el periodo
    subseccion("Comparación por temporada");
    {
      const MIN_DIAS = 3;
      let hubo = false;
      parrafo(`Temporadas de Tabasco usadas: ${S.TEMPORADAS.map((x) => `${x.nombre.toLowerCase()} (${x.txt})`).join(", ")}. Se comparan solo las temporadas con al menos ${MIN_DIAS} días de datos en el periodo, con la prueba t de Welch usando el número efectivo de lecturas independientes, n·(1 - ρ1)/(1 + ρ1), porque las lecturas consecutivas están autocorrelacionadas (p* < 0.05: diferencia significativa).`, { tam: 10, col: GRIS });
      for (const s of sistemas) {
        const F = ctx.analisis[s].F;
        const grupos = S.TEMPORADAS.map((tp) => { const fs = F.filter((f) => S.temporadaDe(f.t).k === tp.k); return { tp, fs, dias: fs.length ? (fs[fs.length - 1].t - fs[0].t) / 864e5 : 0 }; }).filter((g) => g.dias >= MIN_DIAS);
        if (grupos.length < 2 || !S.herramientas || !S.herramientas.compararSeries) continue;
        const filasT = [], textos = [];
        for (let i = 0; i < grupos.length; i++) for (let j = i + 1; j < grupos.length; j++) {
          const ga = grupos[i], gb = grupos[j];
          for (const k of VARS) {
            if (!R[s][k]) continue;
            const va = ga.fs.filter((f) => S.esValida(f, k)).map((f) => f[k]), vb = gb.fs.filter((f) => S.esValida(f, k)).map((f) => f[k]);
            const c = S.herramientas.compararSeries(k, va, vb);
            if (!c) continue;
            const dec = S.VARS[k].dec;
            filasT.push([`${ga.tp.nombre} vs ${gb.tp.nombre}`, NOMBRE[k], `${U.fmt(c.da.media, dec + 1)} ± ${U.fmt(c.da.de, dec + 1)}`, `${U.fmt(c.db.media, dec + 1)} ± ${U.fmt(c.db.de, dec + 1)}`, `${c.dif > 0 ? "+" : ""}${U.fmt(c.dif, dec + 1)}`, S.herramientas.fmtP(c.wEf.p), c.sig ? "Sí" : "No"]);
            textos.push(S.herramientas.interpretar(c, ga.tp.nombre.toLowerCase(), gb.tp.nombre.toLowerCase()));
          }
        }
        if (!filasT.length) continue;
        hubo = true;
        tabla({ head: [["Temporadas", "Parámetro", "Media A ± DE", "Media B ± DE", "Diferencia (B - A)", "p*", "Significativa"]], body: filasT.map((f) => f.map(pt)), columnStyles: der(2, 3, 4, 5), styles: { fontSize: 8 } }, `Comparación entre temporadas${sisTxt(s)}.`);
        for (const t of textos) parrafo(t, { tam: 10 });
      }
      if (!hubo) parrafo(`El periodo ${(() => { const ts = [...new Set(sistemas.flatMap((s) => ctx.analisis[s].F.map((f) => S.temporadaDe(f.t).nombre.toLowerCase())))]; return ts.length ? `corresponde a la temporada de ${ts.join(" y ")}` : "no tiene lecturas"; })()} y no abarca dos temporadas con al menos ${MIN_DIAS} días de datos cada una, por lo que no se hace comparación entre temporadas. Para obtenerla, genere el informe con un periodo más largo (por ejemplo 6 meses o 1 año) o use Herramientas → Comparar periodos → Secas vs lluvias.`, { tam: 10 });
    }

    /* ======================= 4. RESULTADOS POR PARÁMETRO ======================= */
    seccion("Resultados por parámetro", { pagina: true });
    parrafo("Para cada parámetro se presenta su fundamento químico, la estadística descriptiva completa, la distribución de las lecturas, su evolución durante el periodo, los momentos en que salió del rango normal y una interpretación de los resultados.", { col: GRIS, tam: 10 });
    for (const k of VARS) {
      const conK = sistemas.filter((s) => R[s][k]);
      if (!conK.length) continue;
      const v = S.VARS[k], u = v.unidad ? " " + v.unidad : "", dec = v.dec;
      subseccion(`${NOMBRE[k]}${v.unidad ? ` (${v.unidad})` : ""}`);

      apartado("Fundamento");
      for (const p of FUNDAMENTO[k]) parrafo(p);

      apartado("Estadística descriptiva");
      const filasE = [
        ["Número de lecturas (n)", (r) => r.d.n.toLocaleString("es-MX")],
        ["Mínimo", (r) => `${U.fmt(r.d.min, dec)} (${H(r.tMin)})`],
        ["Máximo", (r) => `${U.fmt(r.d.max, dec)} (${H(r.tMax)})`],
        ["Rango (máx. - mín.)", (r) => U.fmt(r.d.rango, dec)],
        ["Media", (r) => U.fmt(r.d.media, dec + 1)],
        ["Mediana", (r) => U.fmt(r.d.mediana, dec)],
        ["Desviación estándar", (r) => U.fmt(r.d.de, Math.max(2, dec + 1))],
        ["Varianza", (r) => U.fmt(r.d.varz, Math.max(3, dec + 2))],
        ["Coeficiente de variación", (r) => (r.d.cv == null ? "—" : `${U.fmt(r.d.cv, 2)} %`)],
        ["Error estándar de la media", (r) => U.fmt(r.d.ee, Math.max(3, dec + 2))],
        ["IC 95 % de la media", (r) => `${U.fmt(r.d.ic[0], dec + 1)} a ${U.fmt(r.d.ic[1], dec + 1)}`],
        ["Percentil 5", (r) => U.fmt(r.d.p5, dec)],
        ["Cuartil 1 (P25)", (r) => U.fmt(r.d.q1, dec)],
        ["Cuartil 3 (P75)", (r) => U.fmt(r.d.q3, dec)],
        ["Percentil 95", (r) => U.fmt(r.d.p95, dec)],
        ["Rango intercuartílico", (r) => U.fmt(r.d.iqr, dec)],
        ["Asimetría", (r) => U.fmt(r.d.asim, 2)],
        ["Curtosis (exceso)", (r) => U.fmt(r.d.curt, 2)],
      ];
      tabla({
        head: [["Estadístico", ...conK.map((s) => (varios ? nomS(s) : `Valor${u ? " (" + v.unidad + ")" : ""}`))]],
        body: filasE.map(([t, f]) => [t, ...conK.map((s) => f(R[s][k]))].map(pt)),
        columnStyles: { 0: { cellWidth: 62, fontStyle: "bold" }, ...der(...conK.map((_, i) => i + 1)) },
      }, `Estadística descriptiva de ${nomMin(k)}.`);
      for (const s of conK) {
        const r = R[s][k], pre = varios ? `${nomS(s)}: ` : "";
        const asimT = Math.abs(r.d.asim) < 0.5 ? "prácticamente simétrica" : r.d.asim > 0 ? "con cola hacia valores altos (asimetría positiva)" : "con cola hacia valores bajos (asimetría negativa)";
        const cvT = r.d.cv == null ? "" : r.d.cv < 2 ? "muy baja" : r.d.cv < 5 ? "baja" : r.d.cv < 15 ? "moderada" : "alta";
        parrafo(`${pre}La media (${U.fmt(r.d.media, dec + 1)}${u}) y la mediana (${U.fmt(r.d.mediana, dec)}${u}) ${Math.abs(r.d.media - r.d.mediana) <= r.d.de * 0.1 ? "son prácticamente iguales, lo que indica que los valores extremos no desplazan el promedio" : "difieren, lo que indica que algunos valores extremos desplazan el promedio"}. La variabilidad fue ${cvT} (CV = ${U.fmt(r.d.cv, 2)} %). El 90 % central de las lecturas estuvo entre ${U.fmt(r.d.p5, dec)} y ${U.fmt(r.d.p95, dec)}${u}, y la mitad central entre ${U.fmt(r.d.q1, dec)} y ${U.fmt(r.d.q3, dec)}${u}. La distribución es ${asimT}.`);
      }

      apartado("Distribución de las lecturas");
      for (const s of conK) {
        const r = R[s][k];
        const A = ctx.analisis[s];
        const banda = k === "ph" ? { a: cfg.ph.verdeMin, b: cfg.ph.verdeMax } : k === "ce" && A.refs.ce ? { a: A.refs.ce * (1 - cfg.ce.amarillo / 100), b: A.refs.ce * (1 + cfg.ce.amarillo / 100) } : k === "bat" ? { a: cfg.bat.amarillo, b: 100 } : null;
        const hg = histograma(r.vals, dec, v.unidad, banda);
        imagen(hg.img, 64, `Histograma de ${nomMin(k)}${sisTxt(s)} (${hg.k} clases, regla de Sturges). Línea punteada: media${banda ? "; zona verde: rango normal" : ""}.`);
        const modal = hg.cuenta.indexOf(Math.max(...hg.cuenta));
        parrafo(`La clase con más lecturas fue de ${U.fmt(hg.min + modal * hg.ancho, dec)} a ${U.fmt(hg.min + (modal + 1) * hg.ancho, dec)}${u}, con ${hg.cuenta[modal]} lecturas (${U.fmt((100 * hg.cuenta[modal]) / r.d.n, 1)} % del total).`);
      }

      apartado("Evolución durante el periodo");
      const d = defsG.find((x) => x.k === k);
      if (d) {
        const img = S.graficas.imagen(d, 960, Math.round((960 * 66) / ANCHO));
        const claves = [];
        if (d.banda) claves.push("franja verde: rango normal");
        if ((d.umbrales || []).some((q) => !q.ref)) claves.push("líneas punteadas: límites de alerta");
        if ((d.umbrales || []).some((q) => q.ref)) claves.push("línea continua: referencia");
        if ((d.huecos || []).length) claves.push("zonas grises: sin datos");
        if (d.filasEstado) claves.push("franja inferior: estado reportado por el equipo");
        imagen(img, 66, `${NOMBRE[k]} durante el periodo${varios && conK.length > 1 ? " (verde: " + nomS(conK[0]) + "; rosa: " + nomS(conK[1]) + ")" : ""}.${claves.length ? " " + claves.join("; ").replace(/^./, (c) => c.toUpperCase()) + "." : ""}`);
      }
      for (const s of conK) {
        const r = R[s][k], pre = varios ? `${nomS(s)}: ` : "";
        const dif = r.fin - r.ini;
        let t = `${pre}Al inicio del periodo el valor promedio era ${U.fmt(r.ini, dec)}${u} y al final ${U.fmt(r.fin, dec)}${u} (${dif >= 0 ? "+" : "-"}${U.fmt(Math.abs(dif), dec)}${u}).`;
        if (r.reg) {
          const sig = r.reg.r2 >= 0.5 ? "La tendencia lineal explica buena parte de la variación" : r.reg.r2 >= 0.2 ? "La tendencia lineal explica una parte moderada de la variación" : "La tendencia lineal explica poco de la variación, por lo que el comportamiento es más bien oscilante o estable";
          t += ` El ajuste por mínimos cuadrados da una pendiente de ${r.reg.pendiente >= 0 ? "+" : ""}${U.fmt(r.reg.pendiente, Math.max(3, dec + 2))}${u} por hora (R² = ${U.fmt(r.reg.r2, 3)}). ${sig}.`;
        }
        parrafo(t);
        const { paso, out } = intervalos(r.pts, r0.inicio, finReal);
        tabla({
          head: [["Intervalo", "n", "Media", "Mín.", "Máx.", "DE"]],
          body: out.map((b) => {
            const vs = b.filas.map((f) => f[k]);
            const dd = descriptiva(vs);
            const etq = paso >= 864e5 ? U.fecha(b.t) : `${Hc(b.t)} - ${U.hora(b.t2)}`;
            return dd ? [etq, dd.n, U.fmt(dd.media, dec), U.fmt(dd.min, dec), U.fmt(dd.max, dec), U.fmt(dd.de, Math.max(2, dec + 1))] : [etq, 0, "sin datos", "", "", ""];
          }).map((f) => f.map(pt)),
          columnStyles: der(1, 2, 3, 4, 5),
          didParseCell: (c) => { if (c.section === "body" && c.row.raw[1] === "0") c.cell.styles.textColor = GRIS; },
        }, `${NOMBRE[k]}${sisTxt(s)} por intervalos de ${U.duracion(paso)}${u ? " (" + v.unidad + ")" : ""}.`);
      }

      apartado("Excursiones, valores atípicos y cambios bruscos");
      for (const s of conK) {
        const r = R[s][k], pre = varios ? `${nomS(s)}. ` : "";
        if (!r.conUmbral) parrafo(`${pre}Este parámetro no tiene rango normal definido, por lo que no se evalúan excursiones.`);
        else if (!r.exc.length) parrafo(`${pre}Todas las lecturas estuvieron dentro del rango normal; no hubo excursiones.`);
        else {
          parrafo(`${pre}Se identificaron ${r.exc.length} ${r.exc.length === 1 ? "periodo" : "periodos"} fuera del rango normal, que suman ${r.n1 + r.n2} lecturas (${U.fmt((100 * (r.n1 + r.n2)) / r.conUmbral, 1)} % del total)${r.n2 ? `, de las cuales ${r.n2} fueron de nivel crítico` : ""}.`);
          tabla({
            head: [["Inicio", "Fin", "Duración", "Lecturas", "Valor más alejado", "Nivel"]],
            body: r.exc.slice(0, 60).map((e) => [H(e.ini), H(e.fin), U.duracion(Math.max(e.fin - e.ini, A0(s))), e.n, `${U.fmt(e.extremo, dec)}${u}`, S.ESTADOS[e.peor].nombre].map(pt)),
            columnStyles: der(3, 4),
            didParseCell: (c) => { if (c.section === "body" && c.column.index === 5) { c.cell.styles.textColor = c.cell.raw === "Crítico" ? ROJO : AMBAR; c.cell.styles.fontStyle = "bold"; } },
          }, `Periodos de ${nomMin(k)}${sisTxt(s)} fuera del rango normal${r.exc.length > 60 ? " (primeros 60)" : ""}.`);
        }
        if (r.d.iqr > 0) parrafo(`Con el criterio de Tukey (fuera de ${U.fmt(r.li, dec)} a ${U.fmt(r.ls, dec)}${u}) se encontraron ${r.atip.length} valores atípicos (${U.fmt((100 * r.atip.length) / r.d.n, 2)} % de las lecturas).${r.atip.length ? " Pueden deberse a cambios reales y rápidos del agua o a lecturas espurias del sensor (burbujas, interferencia eléctrica, suciedad en los electrodos)." : ""}`);
        if (r.saltos.length) {
          parrafo(`Se consideró cambio brusco una diferencia entre lecturas consecutivas mayor a ${U.fmt(r.umbralSalto, Math.max(2, dec))}${u}. Se encontraron ${r.saltos.length}; los mayores fueron:`);
          tabla({
            head: [["Hora", "Valor anterior", "Valor nuevo", "Cambio"]],
            body: r.saltos.slice(0, 10).map((x) => [H(x.t), U.fmt(x.de, dec), U.fmt(x.a, dec), `${x.d > 0 ? "+" : ""}${U.fmt(x.d, dec)}`].map(pt)),
            columnStyles: der(1, 2, 3),
          });
        } else parrafo("No se detectaron cambios bruscos entre lecturas consecutivas.");
      }

      apartado("Control de calidad de las lecturas");
      for (const s of conK) {
        const A = ctx.analisis[s], x = (A.anomalas || {})[k], pre = varios ? `${nomS(s)}. ` : "";
        const todas = A.F.filter((f) => f[k] != null), malas = todas.filter((f) => !S.esValida(f, k));
        if (!x || !malas.length) { parrafo(`${pre}Las ${todas.length.toLocaleString("es-MX")} lecturas pasaron el control de calidad: ninguna fue imposible ni pico aislado, así que todas se usaron en la estadística.`); continue; }
        const dTodas = descriptiva(todas.map((f) => f[k])), r = R[s][k];
        parrafo(`${pre}Se excluyeron ${malas.length.toLocaleString("es-MX")} de ${todas.length.toLocaleString("es-MX")} lecturas (${U.fmt((100 * malas.length) / todas.length, 2)} %): ${x.imposibles.toLocaleString("es-MX")} imposibles y ${x.picos.toLocaleString("es-MX")} picos aislados. Con todas las lecturas la media sería ${U.fmt(dTodas.media, dec + 1)}${u} (DE ${U.fmt(dTodas.de, Math.max(2, dec + 1))}); sin las anómalas es ${U.fmt(r.d.media, dec + 1)}${u} (DE ${U.fmt(r.d.de, Math.max(2, dec + 1))}), una diferencia de ${U.fmt(r.d.media - dTodas.media, dec + 1)}${u}. ${Math.abs(r.d.media - dTodas.media) > Math.max(r.d.de * 0.1, 1e-9) ? "La exclusión cambia apreciablemente el resultado, por lo que era necesaria." : "La exclusión casi no cambia el promedio; las lecturas anómalas fueron pocas o cercanas al valor típico."}`);
        const fallas = x.rachas.filter((q) => q.n >= 4);
        if (fallas.length) tabla({
          head: [["Inicio", "Fin", "Duración", "Lecturas", "Causa probable"]],
          body: fallas.slice(0, 40).map((q) => [H(q.ini), H(q.fin), U.duracion(Math.max(q.fin - q.ini, A0(s))), q.n, q.motivo].map(pt)),
          columnStyles: { ...der(3), 4: { cellWidth: 70 } }, styles: { valign: "top" },
        }, `Episodios de posible falla del sensor de ${nomMin(k)}${sisTxt(s)}${fallas.length > 40 ? " (primeros 40)" : ""}.`);
        const picos = A.F.filter((f) => f.raro && f.raro[k] && /^pico/.test(f.raro[k]));
        if (picos.length) tabla({
          head: [["Hora", "Valor", "Motivo"]],
          body: picos.slice(0, 15).map((f) => [H(f.t), `${U.fmt(f[k], dec)}${u}`, f.raro[k]].map(pt)),
          columnStyles: der(1),
        }, `Picos aislados excluidos de ${nomMin(k)}${sisTxt(s)}${picos.length > 15 ? ` (15 de ${picos.length})` : ""}.`);
      }

      apartado("Interpretación química");
      for (const s of conK) {
        const r = R[s][k], A = ctx.analisis[s], pre = varios ? `${nomS(s)}: ` : "", m = r.d.media;
        if (k === "ce") {
          const filas = [
            ["CE promedio", `${U.fmt(m, 1)} µS/cm = ${U.fmt(m / 1000, 3)} mS/cm`],
            ["SDT estimados (k = 0.64)", `${U.fmt(m * 0.64, 0)} mg/L (intervalo con k de 0.55 a 0.75: ${U.fmt(m * 0.55, 0)} a ${U.fmt(m * 0.75, 0)} mg/L)`],
            ["Fuerza iónica estimada (Russell)", `${U.fmt(m * 1.6e-5 * 1000, 2)} mmol/L`],
            ["SDT en el mínimo y el máximo", `${U.fmt(r.d.min * 0.64, 0)} a ${U.fmt(r.d.max * 0.64, 0)} mg/L`],
          ];
          if (A.refs.ce) filas.push(["Referencia del sitio", `${U.fmt(A.refs.ce, 1)} µS/cm; la media difiere ${U.fmt((100 * (m - A.refs.ce)) / A.refs.ce, 1)} %`]);
          const c25 = A.stats.ce25;
          if (c25 && c25.n) filas.push(["CE corregida a 25 °C (media)", `${U.fmt(c25.prom, 1)} µS/cm (${c25.n} lecturas con temperatura registrada)`]);
          tabla({ body: filas.map((f) => f.map(pt)), showHead: false, columnStyles: { 0: { cellWidth: 64, fontStyle: "bold" } } }, `Magnitudes derivadas de la conductividad${sisTxt(s)}.`);
          const clase = m < 100 ? "muy baja mineralización, típica de aguas de lluvia o de deshielo" : m < 500 ? "baja a moderada mineralización, propia de agua dulce superficial" : m < 1500 ? "mineralización media a alta para agua dulce" : "mineralización alta; abundancia de sales disueltas";
          parrafo(`${pre}Una CE media de ${U.fmt(m, 0)} µS/cm corresponde a un agua de ${clase}. ${r.d.cv < 5 ? "La baja variabilidad sugiere que la composición iónica se mantuvo constante durante el periodo." : "La variabilidad observada indica que la concentración de iones cambió durante el periodo; conviene relacionarlo con lluvia, escurrimientos, evaporación o descargas."} ${!(c25 && c25.n) ? "No hubo temperatura registrada en el periodo, por lo que no fue posible corregir a 25 °C: parte de la variación podría deberse a cambios de temperatura del agua (aprox. 2 % por °C)." : ""}`);
        } else if (k === "ph") {
          const hMed = media(r.vals.map((p) => Math.pow(10, -p)));
          const phH = -Math.log10(hMed);
          const sci = (x) => { const e = Math.floor(Math.log10(x)); return `${U.fmt(x / Math.pow(10, e), 2)} × 10^${e}`; };
          const filas = [
            ["pH medio (promedio aritmético)", U.fmt(m, 3)],
            ["pH a partir de la [H+] media", U.fmt(phH, 3)],
            ["[H+] a pH medio", `${sci(Math.pow(10, -m))} mol/L`],
            ["[OH-] a pH medio (Kw = 10^-14)", `${sci(Math.pow(10, m - 14))} mol/L`],
            ["pOH medio", U.fmt(14 - m, 3)],
            ["[H+] en el mínimo de pH", `${sci(Math.pow(10, -r.d.min))} mol/L (pH ${U.fmt(r.d.min, 2)})`],
            ["[H+] en el máximo de pH", `${sci(Math.pow(10, -r.d.max))} mol/L (pH ${U.fmt(r.d.max, 2)})`],
            ["Variación de [H+] en el periodo", `${U.fmt(Math.pow(10, r.d.max - r.d.min), 2)} veces`],
          ];
          tabla({ body: filas.map((f) => f.map(pt)), showHead: false, columnStyles: { 0: { cellWidth: 70, fontStyle: "bold" } } }, `Magnitudes derivadas del pH${sisTxt(s)}.`);
          const clase = m < 6.5 ? "ligeramente ácida" : m <= 7.2 ? "prácticamente neutra" : m <= 8.5 ? "ligeramente alcalina" : "alcalina";
          parrafo(`${pre}El agua fue ${clase}. Como el pH es logarítmico, el promedio aritmético de los valores de pH (${U.fmt(m, 3)}) no es exactamente igual al pH que corresponde a la concentración media de H+ (${U.fmt(phH, 3)}); la diferencia es ${Math.abs(m - phH) < 0.01 ? "despreciable aquí porque el pH varió poco" : "apreciable, ya que los valores más ácidos pesan más en la concentración de H+"}. ${m > 7.5 ? "Un pH ligeramente alcalino es común en lagunas con actividad fotosintética y presencia de bicarbonatos." : m < 6.5 ? "Un pH ácido puede relacionarse con materia orgánica en descomposición o con aporte de CO2." : ""}`);
          parrafo(r.reg && r.reg.horas >= 3 ? `En el periodo, el pH ${r.reg.pendiente > 0.005 ? "tendió a subir, compatible con fotosíntesis activa (consumo de CO2) durante las horas de luz" : r.reg.pendiente < -0.005 ? "tendió a bajar, compatible con predominio de respiración o con aporte de CO2" : "se mantuvo prácticamente constante, lo que sugiere buena capacidad amortiguadora del sistema de carbonatos"}.` : "");
        } else if (k === "turb") {
          parrafo(`${pre}La turbidez ${Math.abs(r.fin - r.ini) <= r.d.de * 0.5 ? "se mantuvo estable" : r.fin > r.ini ? "aumentó (el agua se enturbió)" : "disminuyó (el agua se aclaró)"} durante el periodo, con media de ${U.fmt(r.d.media, 1)} NTU y máximo de ${U.fmt(r.d.max, 1)} NTU (umbral crítico del sistema: ${cfg.turb.rojo} NTU).`);
        } else if (k === "bat") {
          const consumo = r.ini - r.fin;
          parrafo(`${pre}La batería 2×18650 pasó de ${U.fmt(r.ini, 0)} % al inicio a ${U.fmt(r.fin, 0)} % al cierre (${consumo >= 0 ? `descarga de ${U.fmt(consumo, 1)} %` : `recarga de ${U.fmt(-consumo, 1)} %`}), con un mínimo de ${U.fmt(r.d.min, 0)} %. ${r.d.min <= cfg.bat.rojo ? "Alcanzó nivel crítico (≤ 10 %); se recomienda recargar las celdas 18650 antes de la siguiente jornada." : r.d.min <= cfg.bat.amarillo ? "Descendió a zona de alerta (≤ 20 %); programe recarga pronto." : "Se mantuvo dentro del rango seguro de operación (> 20 %)."}`);
        }
      }

      if (S.extras && (S.REFERENCIAS || {})[k]) {
        apartado("Comparación con valores de referencia");
        parrafo(k === "ph"
          ? "Se compara el pH medido con los intervalos de dos normas mexicanas. La NOM-127-SSA1-2021 aplica al agua para uso y consumo humano y la NOM-001-SEMARNAT-2021 a las descargas de aguas residuales; ninguna es un límite legal para una laguna, pero sirven como referencia de calidad."
          : "Se clasifica la conductividad según la guía de la FAO para agua de riego (Ayers y Westcot, 1985), que relaciona la salinidad con el riesgo para los cultivos. En México no hay un límite oficial de conductividad para cuerpos de agua naturales.", { tam: 10 });
        const filasRef = [];
        for (const s of conK) {
          const vals = ctx.analisis[s].F.filter((f) => S.esValida(f, k)).map((f) => f[k]);
          for (const c of S.extras.compararReferencias(k, vals)) {
            c.filas.forEach((f, i) => filasRef.push([varios && i === 0 ? nomS(s) : varios ? "" : null, i === 0 ? c.ref.nombre : "", f.t, f.c.toLocaleString("es-MX"), `${U.fmt(f.pct, 1)} %`].filter((x) => x !== null).map(pt)));
          }
        }
        if (filasRef.length) {
          const cab = [...(varios ? ["Equipo"] : []), "Referencia", "Clase", "Lecturas", "% del periodo"];
          tabla({ head: [cab], body: filasRef, columnStyles: { [cab.length - 2]: { halign: "right" }, [cab.length - 1]: { halign: "right" } } },
            `${NOMBRE[k]} frente a valores de referencia.`);
        }
        parrafo("Nota: verifique la versión vigente de cada norma antes de usar esta comparación en un dictamen.", { tam: 9, col: GRIS });
      }
    }

    /* ======================= 5. RELACIÓN ENTRE VARIABLES ======================= */
    // [a, b, signo esperado (+1 directa, -1 inversa, 0 sin expectativa), explicación]
    const pares = [
      ["ce", "ph", 1, "La disolución de carbonatos y bicarbonatos aumenta a la vez la CE y el pH (relación directa)."],
      ["ce", "turb", 1, "Un aporte de sedimentos suele traer también sales disueltas: mayor turbidez (NTU) junto con mayor CE (relación directa)."],
      ["ph", "turb", 1, "La proliferación de algas enturbia el agua (más NTU) y eleva el pH por fotosíntesis (relación directa)."],
    ];
    const sisCorr = sistemas.filter((s) => Object.keys(R[s]).length >= 2);
    if (sisCorr.length) {
      seccion("Relación entre variables");
      parrafo("Se calculó el coeficiente de correlación de Pearson (r) entre cada par de parámetros medidos por un mismo equipo, usando las lecturas simultáneas. Un valor cercano a +1 indica que ambas variables suben juntas; cercano a -1, que una sube mientras la otra baja; cercano a 0, que no hay relación lineal. La correlación no demuestra causa y efecto.");
      for (const s of sisCorr) {
        const ks = VARS.filter((k) => R[s][k]);
        const F = ctx.analisis[s].F;
        const res = [];
        for (const [a, b, esperado, nota] of pares) {
          if (!ks.includes(a) || !ks.includes(b)) continue;
          const fil = F.filter((f) => S.esValida(f, a) && S.esValida(f, b));
          const r = pearson(fil.map((f) => f[a]), fil.map((f) => f[b]));
          if (r != null) res.push({ a, b, r, n: fil.length, nota, esperado, fil });
        }
        if (!res.length) continue;
        tabla({
          head: [["Par de variables", "r", "Fuerza", "Sentido", "n"]],
          body: res.map((x) => [`${NOMBRE[x.a]} - ${NOMBRE[x.b]}`, U.fmt(x.r, 3), fuerzaR(x.r), x.r > 0 ? "Directa" : "Inversa", x.n.toLocaleString("es-MX")].map(pt)),
          columnStyles: der(1, 4),
        }, `Correlaciones entre parámetros${sisTxt(s)}.`);
        for (const x of res) {
          let juicio = "";
          if (Math.abs(x.r) < 0.2) juicio = "Con una correlación tan débil no puede afirmarse que exista relación en este periodo.";
          else if (x.esperado === 0) juicio = "";
          else if (Math.sign(x.r) === x.esperado) juicio = "El sentido observado coincide con lo esperado químicamente.";
          else juicio = "El sentido observado es contrario a lo esperado; puede deberse a otro proceso dominante en el periodo o a que ambas variables responden a un tercer factor (por ejemplo, la temperatura o la hora del día).";
          parrafo(`${NOMBRE[x.a]} y ${nomMin(x.b)}: correlación ${fuerzaR(x.r)} ${x.r > 0 ? "directa" : "inversa"} (r = ${U.fmt(x.r, 3)}). ${x.nota} ${juicio}`, { tam: 10 });
        }
        const fuerte = [...res].sort((p, q) => Math.abs(q.r) - Math.abs(p.r))[0];
        if (fuerte && Math.abs(fuerte.r) >= 0.3) {
          const va = S.VARS[fuerte.a], vb = S.VARS[fuerte.b];
          imagen(dispersion(fuerte.fil.map((f) => f[fuerte.a]), fuerte.fil.map((f) => f[fuerte.b]), `${NOMBRE[fuerte.a]}${va.unidad ? " (" + va.unidad + ")" : ""}`, `${NOMBRE[fuerte.b]}${vb.unidad ? " (" + vb.unidad + ")" : ""}`, va.dec, vb.dec), 70,
            `Diagrama de dispersión de ${nomMin(fuerte.a)} contra ${nomMin(fuerte.b)}${sisTxt(s)}, con recta de mínimos cuadrados (r = ${U.fmt(fuerte.r, 3)}).`);
        }
      }
    }

    /* ======================= 6. COMPARACIÓN ENTRE SISTEMAS ======================= */
    if (sistemas.length > 1) {
      const comunes = VARS.filter((k) => sistemas.every((s) => R[s][k]));
      seccion("Comparación entre equipos");
      if (!comunes.length) parrafo("Los equipos no midieron parámetros en común durante el periodo, por lo que no se pueden comparar directamente.");
      else {
        parrafo("Para los parámetros que midieron ambos equipos se compararon las medias con la prueba t de Welch (no supone varianzas iguales). Un valor |t| mayor a 2 indica, de manera aproximada, que la diferencia entre equipos es estadísticamente significativa; con muchas lecturas incluso diferencias pequeñas resultan significativas, por lo que también debe valorarse si la diferencia es relevante en la práctica.");
        const [s1, s2] = sistemas;
        tabla({
          head: [["Parámetro", `Media ${nomS(s1)}`, `Media ${nomS(s2)}`, "Diferencia", "Diferencia %", "t de Welch"]],
          body: comunes.map((k) => {
            const a = R[s1][k].d, b = R[s2][k].d, dec = S.VARS[k].dec;
            const t = (a.media - b.media) / Math.sqrt(a.varz / a.n + b.varz / b.n || 1e-12);
            return [NOMBRE[k], U.fmt(a.media, dec), U.fmt(b.media, dec), U.fmt(b.media - a.media, dec), a.media ? `${U.fmt((100 * (b.media - a.media)) / a.media, 1)} %` : "—", U.fmt(t, 1)].map(pt);
          }),
          columnStyles: der(1, 2, 3, 4, 5),
        }, "Comparación de medias entre equipos.");
        for (const k of comunes) {
          const a = R[s1][k].d, b = R[s2][k].d, dec = S.VARS[k].dec;
          const rel = a.media ? Math.abs((100 * (b.media - a.media)) / a.media) : 0;
          parrafo(`${NOMBRE[k]}: ${nomS(s2)} registró en promedio ${U.fmt(Math.abs(b.media - a.media), dec)} ${S.VARS[k].unidad} ${b.media > a.media ? "más" : "menos"} que ${nomS(s1)} (${U.fmt(rel, 1)} %). ${rel < 5 ? "La diferencia es pequeña y puede atribuirse a la calibración de cada sensor." : "La diferencia es considerable; puede deberse a que los equipos miden en puntos distintos de la laguna o a diferencias de calibración. Se recomienda medir un mismo patrón con ambos equipos para distinguir ambas causas."}`, { tam: 10 });
        }
      }
    }

    /* ======================= 7. CRONOLOGÍA ======================= */
    if (alertas) {
      seccion("Cronología de eventos");
      if (!lineasEv.length) parrafo("No hubo cambios de estado, interrupciones ni reinicios en el periodo.", { estilo: "italic", col: GRIS });
      else {
        parrafo("Eventos en orden cronológico. Cuando el estado cambió varias veces seguidas se resume en una sola línea; el detalle completo está en el Anexo B.", { tam: 10, col: GRIS });
        const filasC = lineasEv.map((l) => {
          if (l.grupo) {
            const pri = l.evs[l.evs.length - 1], ult = l.evs[0], peor = Math.max(...l.evs.map((e) => e.nivel));
            const causa = (/Causa: (.+)$/.exec(ult.detalle || "") || [])[1];
            return [`${H(pri.t)} - ${H(ult.t)}`, `Cambió ${l.evs.length} veces entre Normal y ${S.ESTADOS[peor].nombre}${sisTxt(ult.sistema)}`, `${causa ? "Causa reportada: " + causaTxt(causa) + ". " : ""}Terminó en ${S.ESTADOS[ult.nivel].nombre}.`, peor];
          }
          const e = l.e;
          return [H(e.t), `${e.titulo}${sisTxt(e.sistema)}`, String(e.detalle || "").replace(/Causa: (.+)$/, (_, c) => "Causa: " + causaTxt(c)), e.nivel];
        });
        tabla({
          head: [["Hora", "Evento", "Detalle"]],
          body: filasC.map((f) => f.slice(0, 3).map(pt)),
          columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 60, fontStyle: "bold" } },
          styles: { valign: "top" },
          didParseCell: (c) => { if (c.section === "body" && c.column.index === 1 && filasC[c.row.index][3] === 2) c.cell.styles.textColor = ROJO; },
        }, "Cronología de eventos del periodo.");
      }
    }

    /* ======================= 8. CALIDAD DE LOS DATOS ======================= */
    seccion("Funcionamiento del equipo y calidad de los datos");
    for (const s of ctx.sistemas) {
      const A = ctx.analisis[s], r = resumenSistema(ctx, s);
      if (!A) continue;
      if (varios) subseccion(nomS(s));
      parrafo(`Se recibió el ${r.pct == null ? "—" : U.fmt(r.pct, 1)} % de las lecturas esperadas${r.esperados ? ` (${r.lecturas.toLocaleString("es-MX")} de ${r.esperados.toLocaleString("es-MX")})` : ""}. ${r.huecos ? `Hubo ${r.huecos} ${r.huecos === 1 ? "interrupción" : "interrupciones"} con ${U.fmt(r.minHuecos, 0)} minutos sin datos en total` : "No hubo interrupciones en la transmisión"}${r.reinicios ? ` y ${r.reinicios} ${r.reinicios === 1 ? "reinicio" : "reinicios"} del equipo` : ""}. ${r.perdidos ? `Por el número de secuencia se sabe que se perdieron ${r.perdidos} envíos.` : "No se detectaron envíos perdidos por número de secuencia."} ${r.pct != null && r.pct >= 95 ? "La continuidad de los datos es buena y los resultados son representativos del periodo." : r.pct != null && r.pct >= 80 ? "La continuidad es aceptable; los huecos deben considerarse al interpretar." : "La continuidad es baja; los resultados podrían no representar todo el periodo."}`);
      const rs = A.F.filter((f) => f.rssi != null).map((f) => f.rssi);
      if (rs.length) {
        const dr = descriptiva(rs), deb = rs.filter((x) => x <= cfg.rssiDebil).length;
        parrafo(`La señal WiFi (RSSI) promedió ${U.fmt(dr.media, 1)} dBm (de ${dr.min} a ${dr.max} dBm). ${deb ? `El ${U.fmt((100 * deb) / rs.length, 1)} % de las lecturas tuvo señal débil (≤ ${cfg.rssiDebil} dBm).` : "En ninguna lectura la señal fue débil."} ${dr.media > -67 ? "Es una señal buena." : dr.media > -80 ? "Es una señal aceptable." : "Es una señal débil; conviene acercar el punto de acceso o usar una antena externa."}`);
      }
      const { paso, out } = intervalos(A.F, r0.inicio, finReal);
      tabla({
        head: [["Intervalo", "Lecturas", "Esperadas", "Cobertura", "Condición reportada"]],
        body: out.map((b) => {
          const est = b.filas.filter((f) => f.est != null).map((f) => f.est), peor = est.length ? Math.max(...est) : null;
          const esp = Math.max(1, Math.round((b.t2 - b.t) / (cfg.intervaloS * 1000)));
          return [paso >= 864e5 ? U.fecha(b.t) : `${Hc(b.t)} - ${U.hora(b.t2)}`, b.filas.length, ctx.modo === "crudo" ? esp : "—", ctx.modo === "crudo" ? `${U.fmt(Math.min(100, (100 * b.filas.length) / esp), 0)} %` : "—", peor == null ? "—" : S.ESTADOS[peor].nombre].map(pt);
        }),
        columnStyles: der(1, 2, 3),
        didParseCell: (c) => { if (c.section === "body" && c.column.index === 4 && c.cell.raw !== "Normal" && c.cell.raw !== "—") { c.cell.styles.textColor = c.cell.raw === "Crítico" ? ROJO : AMBAR; c.cell.styles.fontStyle = "bold"; } },
      }, `Continuidad de los datos por intervalos de ${U.duracion(paso)}${sisTxt(s)}.`);
      if (A.huecos.length) tabla({
        head: [["Inicio", "Fin", "Duración"]],
        body: A.huecos.slice(0, 80).map((g) => [H(g.a), g.abierto ? "(en curso)" : H(g.b), U.duracion(g.dur)].map(pt)),
      }, `Interrupciones de la transmisión${sisTxt(s)}.`);
    }

    // Control de calidad de las lecturas (resumen de todos los parámetros)
    subseccion("Control de calidad de las lecturas");
    {
      const filasQ = [];
      for (const s of sistemas) {
        const A = ctx.analisis[s];
        for (const k of VARS) {
          const x = (A.anomalas || {})[k]; if (!x) continue;
          const tot = A.F.filter((f) => f[k] != null).length; if (!tot) continue;
          const exc = x.imposibles + x.picos, fallas = x.rachas.filter((q) => q.n >= 4);
          filasQ.push([...(varios ? [nomS(s)] : []), NOMBRE[k], tot.toLocaleString("es-MX"), x.imposibles.toLocaleString("es-MX"), x.picos.toLocaleString("es-MX"), `${U.fmt((100 * exc) / tot, 2)} %`, String(fallas.length), fallas.length ? U.duracion(fallas.reduce((a, q) => a + Math.max(q.fin - q.ini, A0(s)), 0)) : "—"]);
        }
      }
      parrafo(`Criterios: lectura imposible si la CE es menor a ${cfg.ce.minValida} µS/cm, el pH está fuera de 1 a 13, la turbidez está fuera de 0 a 1000 NTU o la batería está fuera de 0 a 100 %; pico aislado si, con lecturas crudas, se aparta de la mediana de sus 7 vecinas de cada lado más de 3 desviaciones robustas (1.4826·MAD) y de un mínimo por parámetro (CE: 10 µS/cm o 5 %; pH: 0.3; turbidez: 25 NTU; batería: 10 %). Se considera episodio de posible falla de sensor cuando hay 4 o más lecturas imposibles seguidas.${ctx.modo !== "crudo" ? " Este informe usa promedios, por lo que no se buscaron picos aislados." : ""}`, { tam: 10 });
      if (filasQ.length) tabla({
        head: [[...(varios ? ["Equipo"] : []), "Parámetro", "Lecturas", "Imposibles", "Picos aislados", "Excluidas", "Episodios de falla", "Tiempo en falla"]],
        body: filasQ.map((f) => f.map(pt)),
        columnStyles: der(...(varios ? [2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5, 6])),
      }, "Lecturas anómalas por parámetro.");
      const totalFallas = sistemas.reduce((a, s) => a + Object.values(ctx.analisis[s].anomalas || {}).reduce((b, x) => b + x.rachas.filter((q) => q.n >= 4).length, 0), 0);
      const pctMax = Math.max(0, ...filasQ.map((f) => parseFloat(String(f[f.length - 3]).replace(",", "."))));
      parrafo(!filasQ.length ? "No hay lecturas para evaluar." : totalFallas ? `Hubo ${totalFallas} ${totalFallas === 1 ? "episodio" : "episodios"} de posible falla de sensor. Los valores imposibles sostenidos suelen deberse a que la sonda quedó fuera del agua, a un electrodo seco o sucio, o a un cable flojo; durante esos lapsos el parámetro no se midió realmente.` : pctMax > 1 ? "No hubo episodios de falla, pero más del 1 % de las lecturas de algún parámetro fueron anómalas: conviene revisar la limpieza de los electrodos y posibles fuentes de interferencia eléctrica." : "Las lecturas anómalas fueron escasas y aisladas; los sensores funcionaron de manera confiable durante el periodo.");
    }

    // Calibración y verificación de sensores (historial guardado en este navegador)
    if (S.herramientas) {
      const regs = S.herramientas.registros().filter((r) => ctx.sistemas.includes(r.s) && sistemas.some((s) => R[s] && R[s][r.var]));
      subseccion("Calibración y verificación de sensores");
      if (!regs.length) parrafo("No hay calibraciones ni verificaciones con patrón registradas para los sensores de este informe. Se recomienda verificar la conductividad con un patrón de KCl 0.01 M (1413 µS/cm a 25 °C) y registrar el resultado, para documentar la trazabilidad de las mediciones.", { tam: 10 });
      else {
        const filasC = [];
        for (const s of ctx.sistemas) for (const v of ["ce", "ph"]) {
          if (!regs.some((r) => r.s === s && r.var === v)) continue;
          const e = S.herramientas.estadoCal(s, v);
          filasC.push([`${nomS(s)} · ${v === "ce" ? "Conductividad" : "pH"}`, e.ultimaCal ? `${U.fecha(e.ultimaCal.t)} (valor = ${U.fmt(e.ultimaCal.m, 4)}·V ${e.ultimaCal.b < 0 ? "−" : "+"} ${U.fmt(Math.abs(e.ultimaCal.b), 4)})` : "Sin registro",
            String(e.verifs.length), e.deriva != null ? `${e.deriva > 0 ? "+" : ""}${U.fmt(e.deriva, 3)} ${v === "ce" ? "%" : "pH"}/día` : "—", e.motivo].map(pt));
        }
        tabla({ head: [["Sensor", "Última calibración", "Verificaciones desde entonces", "Deriva", "Estado"]], body: filasC, columnStyles: { 2: { halign: "right" } } }, "Estado de calibración de los sensores.");
        const ver = regs.filter((r) => r.tipo === "verificacion" && r.t >= ctx.rango.inicio - 30 * 864e5 && r.t <= ctx.rango.fin);
        if (ver.length) tabla({ head: [["Fecha", "Sensor", "Patrón", "Medido", "Error"]],
          body: ver.map((r) => { const err = r.var === "ce" ? (100 * (r.medido - r.patron)) / r.patron : r.medido - r.patron;
            return [`${U.fecha(r.t)} ${U.hora(r.t)}`, `${nomS(r.s)} · ${r.var === "ce" ? "CE" : "pH"}`, U.fmt(r.patron, r.var === "ce" ? 0 : 2), U.fmt(r.medido, r.var === "ce" ? 1 : 2), `${err > 0 ? "+" : ""}${U.fmt(err, r.var === "ce" ? 2 : 3)} ${r.var === "ce" ? "%" : "pH"}`].map(pt); }),
          columnStyles: der(2, 3, 4) }, "Verificaciones con solución patrón (periodo y 30 días previos).");
        parrafo("Tolerancias de aceptación: ±5 % para conductividad y ±0.1 unidades para pH. La deriva se estima por mínimos cuadrados con las verificaciones posteriores a la última calibración.", { tam: 9, col: GRIS });
      }
    }

    // Mantenimiento y cambios en los sensores: lo que registró el nodo en ThingSpeak (limpiezas y
    // calibraciones) junto con las calibraciones guardadas en este navegador
    subseccion("Mantenimiento y cambios en los sensores");
    {
      const filasM = [];
      for (const s of sistemas) for (const m of ctx.analisis[s].mantenimiento || []) filasM.push({ t: m.t, s, txt: m.titulo, det: m.detalle, origen: "Nodo", var: m.var, tipo: m.tipo });
      if (S.herramientas) for (const r of S.herramientas.registros()) {
        if (!ctx.sistemas.includes(r.s) || r.t < r0.inicio || r.t > finReal) continue;
        if (r.tipo === "calibracion" && filasM.some((x) => x.s === r.s && x.var === r.var && x.tipo === "calibracion" && Math.abs(x.t - r.t) < 30 * 60e3)) continue;   // ya la registró el nodo
        const nom = r.var === "ce" ? "conductividad" : "pH";
        filasM.push({ t: r.t, s: r.s, origen: "Página", tipo: r.tipo, var: r.var,
          txt: r.tipo === "calibracion" ? `Calibración de ${nom}` : `Verificación de ${nom} con patrón`,
          det: r.tipo === "calibracion" ? `valor = ${U.fmt(r.m, 4)}·V ${r.b < 0 ? "−" : "+"} ${U.fmt(Math.abs(r.b), 4)}${r.r2 != null ? ` (R² ${U.fmt(r.r2, 4)})` : ""}` : `patrón ${U.fmt(r.patron, r.var === "ce" ? 0 : 2)}, medido ${U.fmt(r.medido, r.var === "ce" ? 1 : 2)}` });
      }
      for (const s of sistemas) for (const [k, x] of Object.entries(ctx.analisis[s].anomalas || {}))
        for (const q of x.rachas.filter((z) => z.n >= 4)) filasM.push({ t: q.ini, s, origen: "Datos", tipo: "falla", txt: `Posible falla del sensor de ${nomMin(k)}`, det: `${q.n} lecturas imposibles durante ${U.duracion(Math.max(q.fin - q.ini, A0(s)))}: ${q.motivo}` });
      filasM.sort((a, b) => a.t - b.t);
      parrafo(`Se reúnen las intervenciones y cambios de los sensores en el periodo: limpiezas de electrodos (registradas con el comando /limpio del bot de Telegram) y calibraciones hechas desde la página, que el nodo deja anotadas en ThingSpeak; verificaciones con patrón guardadas en este dispositivo; y los episodios de falla detectados en los datos. Se recomienda recalibrar cada ${S.MANT.diasRecal} días y limpiar los electrodos cada ${S.MANT.diasLimpieza} días.${ctx.modo !== "crudo" ? " Nota: con promedios, ThingSpeak no entrega las anotaciones del nodo; para verlas genere el informe con lecturas crudas (periodos de hasta 31 días)." : ""}`, { tam: 10 });
      if (filasM.length) tabla({
        head: [["Fecha y hora", ...(varios ? ["Equipo"] : []), "Evento", "Detalle", "Origen"]],
        body: filasM.slice(0, 120).map((x) => [U.fechaHora(x.t), ...(varios ? [nomS(x.s)] : []), x.txt, x.det, x.origen].map(pt)),
        columnStyles: { 0: { cellWidth: 30 } }, styles: { valign: "top", fontSize: 8 },
        didParseCell: (c) => { if (c.section === "body" && filasM[c.row.index] && filasM[c.row.index].tipo === "falla") c.cell.styles.textColor = AMBAR; },
      }, "Mantenimiento y cambios en los sensores.");
      else parrafo("No se registraron limpiezas, calibraciones, verificaciones ni fallas de sensor en el periodo.", { estilo: "italic", col: GRIS });
      for (const s of sistemas) {
        const lim = (ctx.analisis[s].mantenimiento || []).filter((m) => m.tipo === "limpieza").pop();
        parrafo(`${varios ? nomS(s) + ": " : ""}${lim ? `la última limpieza de electrodos registrada fue el ${U.fechaHora(lim.t)}, ${U.duracion(finReal - lim.t)} antes del cierre del periodo${finReal - lim.t > S.MANT.diasLimpieza * 864e5 ? "; ya superó el plazo recomendado" : ""}.` : "no se registró limpieza de electrodos durante el periodo."}`, { tam: 10 });
      }
    }

    /* ======================= 9. CONCLUSIONES ======================= */
    seccion("Conclusiones y recomendaciones");
    const conc = [];
    for (const s of sistemas) for (const k of VARS) {
      const r = R[s][k]; if (!r) continue;
      const v = S.VARS[k], u = v.unidad ? " " + v.unidad : "";
      const pf = r.conUmbral ? (100 * (r.n1 + r.n2)) / r.conUmbral : null;
      conc.push(`${NOMBRE[k]}${sisTxt(s)}: media ${U.fmt(r.d.media, v.dec)}${u} ± ${U.fmt(r.d.de, Math.max(2, v.dec))}${u} (CV ${U.fmt(r.d.cv, 1)} %); ${pf == null ? "sin criterio de alerta" : pf === 0 ? "siempre dentro del rango normal" : `${U.fmt(pf, 1)} % de las lecturas fuera del rango normal`}; ${Math.abs(r.fin - r.ini) <= Math.max(r.d.de * 0.5, Math.abs(r.d.media) * 0.01) ? "sin tendencia apreciable" : r.fin > r.ini ? "tendencia al alza" : "tendencia a la baja"}.`);
    }
    for (const s of sistemas) {
      const an = Object.entries(ctx.analisis[s].anomalas || {}).map(([k, x]) => ({ k, n: x.imposibles + x.picos, tot: ctx.analisis[s].F.filter((f) => f[k] != null).length, fallas: x.rachas.filter((q) => q.n >= 4).length })).filter((x) => x.tot);
      if (!an.length) continue;
      const exc = an.reduce((a, x) => a + x.n, 0), tot = an.reduce((a, x) => a + x.tot, 0), fallas = an.reduce((a, x) => a + x.fallas, 0);
      conc.push(`Control de calidad${sisTxt(s)}: ${exc ? `se excluyó el ${U.fmt((100 * exc) / tot, 2)} % de las lecturas por ser anómalas${fallas ? ` y hubo ${fallas} ${fallas === 1 ? "episodio" : "episodios"} de posible falla de sensor` : ""}` : "todas las lecturas fueron válidas"}; los resultados anteriores se calcularon solo con lecturas válidas.`);
      const mant = ctx.analisis[s].mantenimiento || [];
      if (mant.length) conc.push(`Mantenimiento${sisTxt(s)}: ${mant.length} ${mant.length === 1 ? "intervención registrada" : "intervenciones registradas"} en el periodo (${[...new Set(mant.map((m) => m.titulo.toLowerCase()))].join(", ")}).`);
    }
    vinetas(conc);
    const rec = [];
    if (sistemas.some((s) => Object.values(ctx.analisis[s].anomalas || {}).some((x) => x.rachas.some((q) => q.n >= 4)))) rec.push("Revisar los sensores que presentaron episodios de lecturas imposibles (sonda fuera del agua, electrodo seco o sucio, cable flojo) antes del siguiente periodo de monitoreo.");
    if (sistemas.some((s) => !(ctx.analisis[s].mantenimiento || []).some((m) => m.tipo === "limpieza")) && finReal - r0.inicio > S.MANT.diasLimpieza * 864e5) rec.push(`Limpiar los electrodos al menos cada ${S.MANT.diasLimpieza} días y registrarlo con /limpio en el bot de Telegram, para que quede documentado; en este periodo no se registró ninguna limpieza en al menos un equipo.`);
    if (sistemas.some((s) => R[s].ce) && !temps.length) rec.push("Registrar la temperatura del agua durante el monitoreo para poder corregir la conductividad a 25 °C.");
    if (sistemas.some((s) => R[s].turb)) rec.push("Verificar periódicamente la calibración del sensor de turbidez TS-300B con agua limpia y patrones de formazina.");
    if (lineasEv.some((l) => l.grupo)) rec.push("Revisar los umbrales de las variables que oscilaron alrededor del límite de alerta; podría añadirse una histéresis o un tiempo mínimo antes de cambiar de estado.");
    if (sistemas.some((s) => Object.values(R[s]).some((r) => r && r.atip.length > r.d.n * 0.01))) rec.push("Revisar la limpieza de los electrodos y la instalación de los sensores, ya que se encontraron valores atípicos en más del 1 % de las lecturas.");
    if (ctx.sistemas.some((s) => { const r = resumenSistema(ctx, s); return r.pct != null && r.pct < 95; })) rec.push("Mejorar la continuidad de la transmisión (alimentación eléctrica estable y señal WiFi), ya que se perdieron lecturas.");
    rec.push("Verificar periódicamente la calibración del sensor de CE con la solución patrón de 1413 µS/cm y la del pH con soluciones amortiguadoras.");
    rec.push("Complementar con análisis de laboratorio (alcalinidad, dureza, iones mayoritarios) para confirmar las estimaciones de SDT y la interpretación del pH.");
    subseccion("Recomendaciones");
    vinetas(rec);

    /* ======================= 10. OBSERVACIONES ======================= */
    seccion("Observaciones");
    if (observaciones.trim()) parrafo(observaciones.trim());
    const notasCampo = S.extras ? S.extras.notasEn(ctx.rango.inicio, ctx.rango.fin, sistemas) : [];
    if (notasCampo.length) {
      subseccion("Notas de campo");
      parrafo("Anotaciones registradas en la bitácora durante el periodo (también se marcan con una N en las gráficas):", { tam: 10, col: GRIS });
      vinetas(notasCampo.map((n) => pt(`${U.fecha(n.t)} ${U.hora(n.t)}${n.s && varios ? ` (${nomS(n.s)})` : ""}: ${n.texto}`)), 10);
    }
    parrafo("Espacio para anotar condiciones del muestreo, clima, incidencias y conclusiones adicionales:", { tam: 10, col: GRIS });
    doc.setDrawColor(...FILETE); doc.setLineWidth(0.25);
    for (let i = 0; i < (observaciones.trim() ? 4 : 8); i++) { asegurar(9); y += 7.5; doc.line(M, y, W - M, y); }
    y += 6;
    subseccion("Limitaciones");
    vinetas([
      "Las estimaciones de SDT y de fuerza iónica son aproximaciones empíricas; no sustituyen la determinación gravimétrica ni el análisis de iones.",
      "La conversión a NTU del sensor óptico TS-300B es una aproximación lineal; para fines normativos conviene validarla contra un turbidímetro de laboratorio.",
      "Los sensores de bajo costo pueden desviarse con el tiempo (deriva) y con la acumulación de suciedad; los resultados dependen de la última calibración.",
      "Las lecturas consecutivas no son independientes, por lo que los intervalos de confianza y las pruebas t son orientativos.",
      "El control de calidad excluye valores imposibles y picos aislados, pero no detecta una deriva lenta del sensor ni un error de calibración constante; para eso se requieren las verificaciones con patrón.",
      "La comparación entre temporadas refleja solo los años con datos disponibles; con un solo año no puede separarse el efecto de la temporada del de otros cambios ocurridos en la laguna.",
      "El estado de alerta lo calcula el equipo en campo con sus propios umbrales; puede diferir ligeramente de la clasificación hecha en este informe.",
    ], 10);
    asegurar(30); y += 16;
    doc.setDrawColor(...TINTA); doc.setLineWidth(0.3);
    const wf = 70;
    doc.line(M, y, M + wf, y); doc.line(W - M - wf, y, W - M, y);
    fuente("times", "normal", 10, GRIS);
    doc.text("Elaboró", M + wf / 2, y + 5, { align: "center" });
    doc.text("Revisó", W - M - wf / 2, y + 5, { align: "center" });

    /* ======================= ANEXOS ======================= */
    anexo = true;
    seccion("Glosario", { pagina: true });
    tabla({ head: [["Término", "Significado"]], body: GLOSARIO.map((f) => f.map(pt)), columnStyles: { 0: { cellWidth: 55, fontStyle: "bold" } }, styles: { valign: "top", fontSize: 8.8 } });

    seccion("Registro completo de eventos", { pagina: true });
    if (!eventos.length) parrafo("Sin eventos en el periodo.", { estilo: "italic", col: GRIS });
    else tabla({
      head: [["Fecha y hora", ...(varios ? ["Equipo"] : []), "Evento", "Detalle"]],
      body: eventos.map((e) => [U.fechaHora(e.t), ...(varios ? [nomS(e.sistema)] : []), e.titulo, String(e.detalle || "").replace(/Causa: (.+)$/, (_, c) => "Causa: " + causaTxt(c))].map(pt)),
      columnStyles: { 0: { cellWidth: 32 } }, styles: { valign: "top", fontSize: 8 },
    });

    seccion("Lecturas registradas", { pagina: true });
    const MAXF = 3000;
    for (const s of sistemas) {
      const A = ctx.analisis[s], F = A.F;
      const paso = Math.max(1, Math.ceil(F.length / MAXF));
      if (varios) subseccion(nomS(s));
      parrafo(`${paso > 1 ? `Por su extensión se incluye una de cada ${paso} lecturas (${Math.ceil(F.length / paso).toLocaleString("es-MX")} de ${F.length.toLocaleString("es-MX")}). El archivo de Excel contiene todas.` : `Se incluyen las ${F.length.toLocaleString("es-MX")} lecturas del periodo.`} Los valores marcados con * son lecturas anómalas, excluidas de la estadística.`, { tam: 9.5, col: GRIS });
      const cols = [["t", "Fecha y hora"], ...[["ce", "CE (µS/cm)"], ["ce25", "CE25 (µS/cm)"], ["ph", "pH"], ["turb", "Turb. (NTU)"], ["bat", "Batería (%)"], ["vbat", "V Pila (V)"]].filter(([k]) => A.presentes[k]), ["est", "Estado"]];
      const filas = [];
      for (let i = 0; i < F.length; i += paso) {
        const f = F[i];
        filas.push(cols.map(([k]) => (k === "t" ? (mismoDia ? U.hora(f.t, true) : U.fechaHora(f.t)) : k === "est" ? (f.est == null ? "—" : S.ESTADOS[f.est].nombre) : f[k] == null ? "—" : U.fmt(f[k], S.VARS[k] ? S.VARS[k].dec : 1) + (S.esValida(f, k) ? "" : "*"))));
      }
      // Con pocas columnas se ponen varios bloques lado a lado (se lee hacia abajo y luego al siguiente bloque).
      const bloques = cols.length <= 3 ? 3 : cols.length <= 4 ? 2 : 1;
      const numCol = (j) => j > 0 && j < cols.length - 1;
      const ALTO_FILA = 4.7; // mm por fila con fuente 7.4 y relleno 0.8
      for (let p0 = 0; p0 < filas.length; ) {
        if (p0 > 0) nueva();
        const cabe = Math.max(4, Math.floor((HP - 24 - y - 8) / ALTO_FILA));
        const trozo = filas.slice(p0, p0 + cabe * bloques);
        p0 += trozo.length;
        const alto = Math.ceil(trozo.length / bloques);
        const cuerpo = [];
        for (let i = 0; i < alto; i++) {
          const fila = [];
          for (let b = 0; b < bloques; b++) { const f = trozo[b * alto + i]; fila.push(...(f ? f.map(pt) : cols.map(() => ""))); if (b < bloques - 1) fila.push(""); }
          cuerpo.push(fila);
        }
        const cab = [];
        for (let b = 0; b < bloques; b++) { cab.push(...cols.map(([, t]) => pt(t))); if (b < bloques - 1) cab.push(""); }
        const ancho = cols.length + 1;
        const estilos = {};
        cab.forEach((_, j) => { const jj = j % ancho; if (jj === cols.length) estilos[j] = { cellWidth: 4 }; else if (numCol(jj)) estilos[j] = { halign: "right" }; });
        tabla({
          head: [cab], body: cuerpo,
          styles: { fontSize: 7.4, minCellHeight: ALTO_FILA, cellPadding: { top: 0.8, bottom: 0.8, left: 1.5, right: 1.5 } },
          columnStyles: estilos,
          didParseCell: (c) => {
            const jj = c.column.index % ancho;
            if (jj === cols.length) { c.cell.styles.fillColor = false; c.cell.styles.lineWidth = 0; }
            if (c.section === "body" && jj === cols.length - 1 && c.cell.raw && c.cell.raw !== "Normal" && c.cell.raw !== "—") { c.cell.styles.textColor = c.cell.raw === "Crítico" ? ROJO : AMBAR; c.cell.styles.fontStyle = "bold"; }
          },
        });
      }
    }

    seccion("Configuración del sistema", { pagina: true });
    tabla({
      head: [["Parámetro de configuración", "Valor"]],
      body: [
        ...ctx.sistemas.map((s) => [`Canal de ${nomS(s)}`, cfg.canales[s].id]),
        ["Intervalo de envío", `${cfg.intervaloS} s`],
        ["Equipo en línea si el último envío es menor a", `${cfg.enLineaS} s`],
        ["Señal WiFi débil", `≤ ${cfg.rssiDebil} dBm`],
        ["CE: alerta / crítico", `±${cfg.ce.amarillo} % / ±${cfg.ce.rojo} % de la referencia`],
        ["CE: referencia de respaldo / mínima válida", `${cfg.ce.refFija} µS/cm / ${cfg.ce.minValida} µS/cm`],
        ["pH: normal / alerta", `${cfg.ph.verdeMin}-${cfg.ph.verdeMax} / ${cfg.ph.amarilloMin}-${cfg.ph.amarilloMax}`],
        ["Turbidez: alerta / crítico", `≥ ${cfg.turb.amarillo} NTU / ≥ ${cfg.turb.rojo} NTU`],
        ["Batería (2×18650): alerta / crítico", `≤ ${cfg.bat.amarillo} % / ≤ ${cfg.bat.rojo} % (${cfg.bat.vMin}–${cfg.bat.vMax} V)`],
        ["Coeficiente de temperatura de la CE", `${cfg.temp.alfa} %/°C (vigencia de la temperatura ${cfg.temp.vigenciaH} h)`],
        ["Control de calidad: lecturas imposibles", `CE < ${cfg.ce.minValida} µS/cm · pH < 1 o > 13 · turbidez < 0 o > 1000 NTU · batería < 0 o > 100 %`],
        ["Control de calidad: picos aislados", "Hampel, ventana ±7 lecturas, 3·1.4826·MAD (mín. CE 10 µS/cm o 5 %, pH 0.3, turbidez 25 NTU, batería 10 %)"],
        ["Mantenimiento recomendado", `Recalibrar cada ${S.MANT.diasRecal} días · limpiar electrodos cada ${S.MANT.diasLimpieza} días`],
        ["Temporadas", S.TEMPORADAS.map((x) => `${x.nombre}: ${x.txt}`).join(" · ")],
        ["Resolución del informe", NOMBRE_MODO[ctx.modo]],
        ["Versión del sistema", S.VERSION || "—"],
        ["Desarrollado por", `${AUT.autores.join(", ")} (${AUT.proyecto.toLowerCase()}, ${AUT.anio})`],
        ["Registro de autoría en los datos", ctx.sistemas.map((s) => { const A = ctx.analisis[s]; return `${nomS(s)}: ${A ? A.firmadas.toLocaleString("es-MX") : 0} de ${A ? A.F.length.toLocaleString("es-MX") : 0} lecturas`; }).join(" · ")],
        ...((S.COLABORADORES || []).length ? [["Mejoras posteriores", S.COLABORADORES.join(", ")]] : []),
      ].map((f) => f.map((x) => pt(String(x)))),
      columnStyles: { 0: { cellWidth: 90, fontStyle: "bold" } },
    });

    /* ======================= ÍNDICE (página 2) ======================= */
    doc.insertPage(2);
    doc.setPage(2);
    y = 26;
    fuente("times", "bold", 16, VERDE);
    doc.text(pt("Contenido"), M, y);
    doc.setDrawColor(...VERDE); doc.setLineWidth(0.35); doc.line(M, y + 2, W - M, y + 2);
    y += 11;
    for (const e of indice) {
      if (y > LIMITE) break;
      const pag = e.pag + 1;
      fuente("times", e.nivel === 1 ? "bold" : "normal", e.nivel === 1 ? 11 : 10, e.nivel === 1 ? TINTA : GRIS);
      const x0 = M + (e.nivel === 1 ? 0 : 7), txt = pt(e.texto);
      doc.text(txt, x0, y);
      doc.text(String(pag), W - M, y, { align: "right" });
      const tw = doc.getTextWidth(txt);
      doc.setDrawColor(...FILETE); doc.setLineDashPattern([0.4, 1.2], 0); doc.line(x0 + tw + 2, y - 0.6, W - M - 8, y - 0.6); doc.setLineDashPattern([], 0);
      doc.link(x0, y - 4, ANCHO, 5.5, { pageNumber: pag });
      y += e.nivel === 1 ? 6.6 : 5.4;
      if (e.nivel === 1) y += 0.6;
    }

    /* ---- pie de página (excepto portada) ---- */
    const n = doc.getNumberOfPages();
    for (let i = 2; i <= n; i++) {
      doc.setPage(i);
      doc.setDrawColor(...FILETE); doc.setLineWidth(0.2); doc.line(M, HP - 14, W - M, HP - 14);
      fuente("times", "italic", 8.5, GRIS);
      doc.text(pt(`${S.PROYECTO} · Informe técnico de monitoreo · ${mismoDia ? U.fecha(r0.inicio) : U.fecha(r0.inicio) + " - " + U.fecha(finReal)}${ctx.demo ? " · DATOS DE EJEMPLO" : ""}`), M, HP - 9.5);
      doc.text(`${i} / ${n}`, W - M, HP - 9.5, { align: "right" });
    }
    if (devolver) return doc;
    U.descargar(U.nombreArchivo(`Informe_${S.PROYECTO.replace(/\s+/g, "_")}${ctx.demo ? "_EJEMPLO" : ""}`) + ".pdf", doc.output("blob"), "application/pdf");
  };
})(window.SDRT);
